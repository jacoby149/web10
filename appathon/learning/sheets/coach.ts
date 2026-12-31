/** The front of the app: who is learning, what to do today, and where it is leading. */

import { accountChanged, initAccountButton, notifyListeners, signOutAccount } from '../../shared/account.ts'
import { readTokenFromCookie } from '../../shared/web10-sdk.ts'
import { drawProjection } from './chart.ts'
import { accountName, cloudStatus, connect, disconnect, eraseStudent, onCloud, startCloud, sync, warmUp } from './cloud.ts'
import { sheetId, type Course } from './course.ts'
import { packetsOf, pct, REPEATING, rulesFor, type Repeating, type Rule } from './heuristics.ts'
import { DAYS, EASIER, nameOf, NO_REPEATS, openWeeks, PACKETS, planFor, reason, shaky, WEEKS, type Pace, type Plan, type Review } from './plan.ts'
import { addToLog, newId, readLog, type Entry } from './record.ts'
import { accuracy, dayKey, doneOn, lastDays, project, results, skills, streak, unitProgress } from './stats.ts'
import { addStudent, chooseStudent, cleanName, escapeHtml, putStudent, students, type Student } from './students.ts'

export interface Track { key: string; name: string; course: Course; firstLine: string }

let tracks: Track[] = []
let root: HTMLElement

const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`
const ICONS = {
  print: icon('M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z'),
  paper: icon('M6 3h9l4 4v14H6zM9 12l2 2 4-4M9 18h7'),
  back: icon('M4 9h11a5 5 0 0 1 0 10H9M8 5L4 9l4 4'),
  check: icon('M5 12.5l4.5 4.5L19 7.5'),
  cloud: icon('M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9.500a4.300 4.300 0 0 1-.5 8.500z'),
  lock: icon('M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3'),
  person: icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0'),
  map: icon('M9 4L3 7v13l6-3 6 3 6-3V4l-6 3zM9 4v13M15 7v13'),
}
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const longDate = (d: Date) => d.toLocaleDateString(undefined, d.getTime() - Date.now() > 300 * 86_400_000 ? { month: 'long', year: 'numeric' } : { month: 'long', day: 'numeric' })
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`
const initial = (s: Student) => escapeHtml([...s.name][0]!.toUpperCase())
const tone = (s: Student) => students().findIndex((other) => other.id === s.id) % 5
const avatar = (s: Student) => `<span class="face" data-tone="${tone(s)}" aria-hidden="true">${initial(s)}</span>`

function go(search: string, replace = false): void {
  history[replace ? 'replaceState' : 'pushState'](null, '', `${location.pathname}${search}`)
  route()
  window.scrollTo(0, 0)
}

// ── Saving ───────────────────────────────────────────────────────────────

/** Work is safe once someone has signed in here, even while a save is still on its way. */
const keeping = () => Boolean(accountName()) && cloudStatus().kind !== 'signin'

const saveState = () => {
  const { kind } = cloudStatus()
  return !keeping() ? '' : kind === 'saving' ? 'Saving…' : kind === 'offline' ? 'Offline' : 'Saved'
}

/** Shown while a student's work could be lost. */
function keepLine(): string {
  const list = students()
  if (!list.length || keeping()) return ''
  const paused = cloudStatus().kind === 'signin'
  const whose = list.length === 1 ? `${escapeHtml(list[0]!.name)}’s work` : 'Your students’ work'
  return `<div class="keep">${ICONS.cloud}<p><b>${paused ? 'Saving is paused.' : `${whose} is only on this device.`}</b> ${paused ? 'Sign in again and it catches up.' : 'Sign in to keep it safe and use it anywhere.'}</p>
    <button class="button primary" data-connect>${readTokenFromCookie() ? 'Turn on saving' : 'Sign in'}</button></div>`
}

const topBar = () => `
  <header class="top"><a class="brand" data-go href="?"><img src="icon.svg" alt="" /><span>web10 Learning</span></a><div class="account-slot"><span class="saved" data-testid="save">${saveState()}</span></div></header>
  <p class="notice-line" id="notice" role="status" hidden></p>`

/** The account button outlives each redraw of the page. */
const accountHost = document.createElement('div')

async function signIn(): Promise<string | null> {
  const problem = await connect()
  accountChanged()
  route()
  return problem
}

function leave(): void {
  disconnect()
  go('?')
}

/** From a button on the page, where a problem is shown on the page too. */
async function signInHere(): Promise<void> {
  const problem = await signIn()
  const notice = root.querySelector<HTMLElement>('#notice')
  if (problem && notice) { notice.textContent = problem; notice.hidden = false }
}

const startAccount = () => initAccountButton({
  mount: accountHost,
  onSignOut: leave,
  extraActions: [{ label: 'Students', onClick: () => go('?view=students') }],
  app: {
    personalOnly: true,
    signIn,
    onOpen: warmUp,
    signedOut: {
      kicker: 'web10 Learning',
      title: 'Keep their progress safe',
      badgeSvg: ICONS.person,
      perks: [
        { svg: ICONS.cloud, title: 'Never lose their place', sub: 'Finished sheets are saved, on any device you use.' },
        { svg: ICONS.lock, title: 'Private to you', sub: 'Nothing shows on your profile or on Social.' },
        { svg: ICONS.person, title: 'One web10 account', sub: 'The same one you use for Social, Games and Drive.' },
      ],
    },
    state: () => {
      if (!keeping()) return { text: 'Learning is not saving yet.', action: { label: 'Turn on saving', onClick: () => void signInHere() } }
      const { kind } = cloudStatus()
      return { text: kind === 'saving' ? 'Saving…' : kind === 'offline' ? 'Saved on this device. It will catch up when you’re back online.' : 'All progress is saved.' }
    },
  },
})

// ── Today ────────────────────────────────────────────────────────────────

const sheetLink = (track: Track, student: Student, extra: string) => `${track.key}/?student=${student.id}${extra}`

function dots(done: number, daily: number): string {
  const total = Math.max(done, daily)
  return `<span class="dots" role="img" aria-label="${done} of ${daily} done today">${Array.from({ length: Math.min(total, 10) }, (_, i) => `<i ${i < done ? 'data-done' : ''}></i>`).join('')}</span>`
}

/** Prints a packet with a cover for each day left in the week, and the answer book. */
function weekPrints(track: Track, student: Student, plan: Plan, main = false): string {
  const weeks = openWeeks(plan)
  // The front page only offers the week the student is in.
  return (main ? weeks : weeks.slice(0, 1)).map((week) => `<a class="button ${main ? 'primary' : 'quiet'}" href="${sheetLink(track, student, `&print=week${plan.pace.weeks > 1 ? `&week=${week}` : ''}`)}">${ICONS.print}<span>Print ${plan.pace.weeks > 1 ? `week ${week}` : 'the week'}</span></a>`).join('')
}

interface Today { plan: Plan; done: number; daily: number; finishedToday: boolean }
function today(track: Track, log: Entry[]): Today {
  const plan = planFor(track.course, track.key, log)
  const done = doneOn(log, track.key)
  const { daily } = plan.pace
  return { plan, done, daily, finishedToday: done >= daily }
}

/** One subject for one student: the only choice is to start. */
function todayCard(track: Track, student: Student, log: Entry[], full: boolean): string {
  const { plan, done, daily, finishedToday } = today(track, log)
  const head = `<span class="subject-name"><img src="${track.key}/icon.svg" alt="" />${track.name}</span>`
  if (!plan.now && !plan.finished) {
    return `<article class="today" data-state="new">${head}
      <h3>Find ${escapeHtml(student.name)}’s starting point</h3><p>${track.firstLine}</p>
      <div class="actions"><a class="button ${full || track.key === 'math' ? 'primary' : 'quiet'}" data-go href="?student=${student.id}&find=${track.key}">Start ${track.name}</a></div></article>`
  }
  if (!plan.now) return `<article class="today" data-state="done">${head}<h3>All caught up</h3><p>${reason(plan)}. More units are on the way.</p></article>`
  const test = track.course.setOf(plan.now)!.test
  const left = Math.max(1, daily - done)
  const start = sheetLink(track, student, `&sheet=${sheetId(plan.now)}&go=1`)
  const extras = full ? `<a class="button quiet" href="${sheetLink(track, student, `&print=today&n=${left}`)}">${ICONS.print}<span>Print ${test ? 'the test' : finishedToday ? 'more' : 'today’s packet'}</span></a>
    <a class="button quiet" href="${sheetLink(track, student, `&sheet=${sheetId(plan.now)}&go=1&paper=1`)}">${ICONS.paper}<span>Enter paper results</span></a>` : weekPrints(track, student, plan)
  if (finishedToday) {
    return `<article class="today" data-state="done">${head}${dots(done, daily)}
      <h3>${ICONS.check}Done for today</h3><p>Up next: ${nameOf(track.course, plan.now)}</p>
      <div class="actions"><a class="button quiet" href="${start}">Do one more</a>${extras}</div></article>`
  }
  return `<article class="today" data-state="ready">${head}${dots(done, daily)}
    <h3>${nameOf(track.course, plan.now)}</h3><p>${reason(plan)} · ${sheetId(plan.now)}</p>
    <div class="actions"><a class="button primary" href="${start}" data-testid="start-${track.key}">${done ? 'Keep going' : test ? 'Start the test' : 'Start'}</a>${extras}</div></article>`
}

const week = (log: Entry[]) => `<ol class="week" aria-label="This week">${lastDays(log, 7).map(({ day, sheets }) =>
  `<li ${sheets ? 'data-done' : ''} ${dayKey(day) === dayKey(new Date()) ? 'data-today' : ''} aria-label="${day.toLocaleDateString(undefined, { weekday: 'long' })}: ${plural(sheets, 'sheet')}"><span>${day.toLocaleDateString(undefined, { weekday: 'narrow' })}</span></li>`).join('')}</ol>`

// ── Home ─────────────────────────────────────────────────────────────────

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }

const TRAIL = `<svg class="trail" viewBox="0 0 440 300" aria-hidden="true">
  <path d="M30 262C120 262 128 206 78 184S70 116 168 122s150 62 200 18S356 44 404 34" class="trail-line"/>
  <path d="M30 262C120 262 128 206 78 184S70 116 168 122" class="trail-done"/>
  ${[[30, 262], [104, 232], [72, 180], [92, 130]].map(([x, y]) => `<g><circle cx="${x}" cy="${y}" r="13" class="stop-done"/><path d="M${x! - 5} ${y}l4 4 7-8" class="tick"/></g>`).join('')}
  <circle cx="168" cy="122" r="20" class="stop-here"/><circle cx="168" cy="122" r="7" class="stop-dot"/>
  ${[[262, 152], [346, 156], [384, 98]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="13" class="stop-next"/>`).join('')}
  <path d="M404 34V-2l30 11-30 11" class="flag"/>
  <g class="bubble"><rect x="118" y="44" width="122" height="42" rx="14"/><path d="M160 85l8 11 8-11z"/><text x="179" y="71" text-anchor="middle">You are here</text></g>
</svg>`

const addForm = (label: string) => `
  <form class="add-student"><label for="student-name">Student’s first name</label>
    <div><input id="student-name" name="name" maxlength="30" autocomplete="off" required /><button class="button primary">${label}</button></div></form>`

function onAdd(): void {
  root.querySelector('form.add-student')?.addEventListener('submit', (event) => {
    event.preventDefault()
    const name = cleanName(root.querySelector<HTMLInputElement>('#student-name')!.value)
    if (!name) return
    const student = addStudent(name)
    void sync()
    go(`?student=${student.id}`)
  })
}

function showWelcome(adding: boolean): void {
  document.title = 'web10 Learning'
  root.innerHTML = `${topBar()}<main class="home front">
    <section class="welcome"><div>${adding ? `
      <h1>Who’s learning?</h1>
      <p class="lead">Start with one student. You can add more anytime.</p>
      ${addForm('Get started')}
      ${keeping() ? '' : '<p class="small">This stays on this device until you <button class="link" data-connect>sign in</button>.</p>'}` : `
      <h1>A few minutes a day adds up</h1>
      <p class="lead">Short math and reading sheets. We find the right level, choose what comes next, and show you where it leads.</p>
      <div class="actions"><button class="button primary" data-connect>Sign in to start</button><a class="button quiet" data-go href="?view=try">Try it first</a></div>
      <p class="small">New to web10? You can make an account in the same window. Students are private to you.</p>`}
    </div>${TRAIL}</section>
    <ol class="how">
      <li><b>1</b><h2>Find their level</h2><p>A short test finds a comfortable place to begin.</p></li>
      <li><b>2</b><h2>Do today’s sheets</h2><p>Write on the screen, or print them. Fix mistakes until it’s all right.</p></li>
      <li><b>3</b><h2>Watch them move</h2><p>Each week has a plan. When it ends, the next one goes back to where it got shaky. You see where they’re headed.</p></li>
    </ol>
    <p class="center"><a class="button quiet" data-go href="?view=curriculum">${ICONS.map}<span>See everything we teach</span></a></p>
  </main>`
  onAdd()
}

function showHome(): void {
  const list = students()
  if (!list.length) return showWelcome(keeping() || new URLSearchParams(location.search).get('view') === 'try')
  document.title = 'web10 Learning'
  const logs = new Map(list.map((s) => [s.id, readLog(s.id)]))
  const waiting = list.filter((s) => tracks.some((t) => { const d = today(t, logs.get(s.id)!); return d.plan.now && !d.finishedToday }))
  const fresh = list.every((s) => !results(logs.get(s.id)!).length)
  const line = fresh ? 'Let’s find a good place to start.' : !waiting.length ? 'Everyone is done for today.' : waiting.length === 1 ? `${escapeHtml(waiting[0]!.name)} has sheets to do today.` : `${waiting.length} students have sheets to do today.`
  root.innerHTML = `${topBar()}<main class="home front">
    <div class="keep-slot">${keepLine()}</div>
    <div class="hello"><h1>${greeting()}</h1><p class="lead">${line}</p></div>
    ${list.map((s) => {
      const log = logs.get(s.id)!
      const run = streak(log)
      return `<section class="student-row" aria-label="${escapeHtml(s.name)}">
        <header><a class="who" data-go href="?student=${s.id}">${avatar(s)}<span><strong>${escapeHtml(s.name)}</strong><small>${run ? `${plural(run, 'day')} in a row` : results(log).length ? 'Ready when you are' : 'Just getting started'}</small></span></a>
          ${week(log)}<a class="button quiet" data-go href="?student=${s.id}">See progress</a></header>
        <div class="todays">${tracks.map((t) => todayCard(t, s, log, false)).join('')}</div></section>`
    }).join('')}
    <nav class="foot" aria-label="More"><a class="button quiet" data-go href="?view=students">Add or manage students</a><a class="button quiet" data-go href="?view=curriculum">${ICONS.map}<span>See everything we teach</span></a></nav>
  </main>`
}

// ── One student ──────────────────────────────────────────────────────────

const setNames = (track: Track, codes: string[]) => codes.map((code) => `<b>${track.course.units.flatMap((u) => u.sets).find((s) => s.code === code)?.name ?? code}</b> (${code})`).join(', ')
const dayOf = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

/** What was decided, in a sentence. */
function outcome(track: Track, review: Review): string {
  const start = review.chosen ?? review.suggested
  const by = review.chosen === null ? '' : 'You chose this. '
  if (start === null) return `The ${review.failed} test needs another try. First, practice on ${review.missed.length ? setNames(track, review.missed) : 'what was missed'}.`
  if (start === NO_REPEATS) return `${by}No repeats, so this plan moves on.`
  if (start === EASIER) return `${by}This plan starts with easier work.`
  return `${by}This plan starts again from <b>day ${start}</b> and goes forward from there.`
}

/** One packet for each day of the plan. */
function packets(track: Track, plan: Plan, before: Set<string>): string {
  const { daily } = plan.pace
  return Array.from({ length: Math.ceil(plan.items.length / daily) }, (_, d) => {
    const items = plan.items.slice(d * daily, (d + 1) * daily)
    const done = items.filter((i) => i.done).length
    const again = items.filter((i) => i.repeat || before.has(sheetId(i.ref)) && !i.done).length
    const test = items.some((i) => track.course.setOf(i.ref)!.test)
    const here = items.some((i) => plan.now && sheetId(i.ref) === sheetId(plan.now))
    const [first, last] = [items[0]!, items.at(-1)!].map((i) => sheetId(i.ref))
    const kind = done === items.length ? 'Done' : done ? `${done} of ${items.length} done` : `${again === items.length ? 'Again' : again ? 'Again, then new' : 'New'}${test ? ', with a test' : ''}`
    return `<li ${done === items.length ? 'data-done' : ''} ${items.some((i) => i.repeat) ? 'data-repeat' : ''} ${here ? 'aria-current="step"' : ''}><small>Day ${d + 1}</small><b>${first}</b>${first === last ? '' : `<b>to ${last}</b>`}<span>${kind}</span></li>`
  }).join('')
}

/** About how long a day's packet takes, from the student's own times when there are some. */
function dayMinutes(track: Track, plan: Plan, log: Entry[], daily: number, name: string): string {
  const timed = results(log, track.key).filter((e) => e.ms && !track.course.setOf(track.course.parseSheet(e.sheet) ?? { unit: '', set: '', sheet: 0 })?.test).slice(-10)
  if (timed.length >= 3) return `About <b>${plural(Math.max(1, Math.round((timed.reduce((n, e) => n + e.ms, 0) / timed.length / 60_000) * daily)), 'minute')} a day</b>, going by ${name}’s last ${timed.length} sheets.`
  const goals = plan.items.slice(0, daily).flatMap((i) => { const m = track.course.setOf(i.ref)!.minutes; return m ? [m] : [] })
  if (!goals.length) return ''
  const [fast, slow] = [0, 1].map((k) => Math.round((goals.reduce((n, m) => n + m[k]!, 0) / goals.length) * daily))
  return `About <b>${fast} to ${slow} minutes a day</b>. This will use ${name}’s own times after a few sheets.`
}

/** The fixed plan, and in a line, what it was made from. */
function weekPlan(track: Track, student: Student, log: Entry[]): string {
  const plan = planFor(track.course, track.key, log)
  if (!plan.items.length) return ''
  const last = plan.ends && new Date(plan.ends.getTime() - 1)
  const { review } = plan
  const before = new Set(results(log, track.key).map((e) => e.sheet))
  const here = `?student=${student.id}&subject=${track.key}`
  const seen = review ? rulesFor(review.repeating).filter((rule) => review.findings.some((f) => f.rule === rule.id) && (rule.id !== 'still-hard' || review.suggested === EASIER)) : []
  return `<section class="panel-card plan-card"><div class="panel-head"><h2>${plan.pace.weeks === 1 ? 'This week’s plan' : 'This two-week plan'}</h2><span class="small">${last ? `Until ${dayOf(last)}` : 'Starts with the first sheet'}</span></div>
    ${review ? `<div class="look-back" data-kind="${(review.chosen ?? review.suggested) === NO_REPEATS ? 'on' : 'back'}">${(review.chosen ?? review.suggested) === NO_REPEATS ? ICONS.check : ICONS.back}<div><p>${outcome(track, review)}</p>
      ${seen.length ? `<ul class="tags">${seen.map((rule) => `<li>${rule.name}</li>`).join('')}</ul>` : ''}</div>
      <a class="button quiet" data-go href="${here}&view=why">See why</a></div>` : ''}
    <ol class="plan-items">${packets(track, plan, before)}</ol>
    <div class="actions">${weekPrints(track, student, plan, true)}
      <a class="button plain" data-go href="${here}&view=settings">Plan settings</a></div>
    <p class="small">A packet with its own cover for each day left, and an answer book for you.</p></section>`
}

const stamp = (track: Track) => ({ id: newId(), subject: track.key, at: new Date().toISOString() })
function record(student: Student, entry: Entry): void {
  addToLog(student.id, [entry])
  void sync()
}

const LEVELS: Array<[Repeating, string]> = [['less', 'Less'], ['usual', 'Usual'], ['more', 'More']]

/** How big each plan is, and how readily work comes back. */
function showSettings(student: Student, track: Track): void {
  const plan = planFor(track.course, track.key, readLog(student.id))
  const pace = plan.nextPace ?? plan.pace
  const { repeating } = plan
  const line = REPEATING[repeating]
  /** One choice out of a few, with the one in use marked. */
  const choices = (id: string, options: Array<[number | string, string]>, chosen: number | string) => `<div class="segmented" role="group" aria-labelledby="pace-${id}">${options.map(([value, label]) => `<button data-${id}="${value}" aria-pressed="${value === chosen}">${label}</button>`).join('')}</div>`
  const name = escapeHtml(student.name)
  document.title = `${student.name}’s ${track.name} plan · web10 Learning`
  root.innerHTML = `${topBar()}<main class="home front narrow">
    <div class="hello"><a class="up" data-go href="?student=${student.id}&subject=${track.key}">${name}</a><h1>${track.name} plan settings</h1><p class="lead">A plan is set at the start and stays the same until it ends.</p></div>
    <section class="panel-card">
      <h2 id="pace-daily">Double-sided sheets a day</h2>
      <div class="packet-sizes" role="group" aria-labelledby="pace-daily">${PACKETS.map(([label, sizes]) => `<div role="group" aria-label="${label}" ${sizes.includes(pace.daily) ? 'data-chosen' : ''}><span aria-hidden="true">${label}</span>
        <div class="segmented">${sizes.map((n) => `<button data-daily="${n}" aria-pressed="${n === pace.daily}">${n}</button>`).join('')}</div></div>`).join('')}</div>
      <p>${dayMinutes(track, plan, readLog(student.id), pace.daily, name)} Fewer if it’s a struggle, more if it’s over too soon.</p>
      <h2 id="pace-weeks">How long a plan lasts</h2>${choices('weeks', WEEKS.map((n) => [n, n === 1 ? '1 week' : `${n} weeks`]), pace.weeks)}
      <p>That makes ${pace.daily * DAYS * pace.weeks} sheets in a plan, with room for ${pace.weeks === 1 ? 'two days' : 'four days'} off.</p>
      <h2 id="pace-repeating">How much repeating</h2>${choices('repeating', LEVELS, repeating)}
      <p>Work comes back after a day under <b>${pct(line.low)}</b>, or two days in a row under <b>${pct(line.good)}</b> or mostly slow. Less if repeats wear ${name} down, more if ${name} moves on too soon.</p>
      <p role="status" class="small">${plan.nextPace ? 'This starts with the next plan. The one running now stays as it is.' : plan.began ? 'Changes start with the next plan.' : ''}</p></section>
  </main>`
  const change = (part: Partial<Pace & { repeating: Repeating }>, focus: string) => {
    record(student, { ...stamp(track), kind: 'pace', ...pace, repeating, ...part })
    route()
    root.querySelector<HTMLElement>(focus)?.focus()
  }
  root.querySelectorAll<HTMLElement>('[data-daily]').forEach((b) => b.addEventListener('click', () => change({ daily: Number(b.dataset.daily) }, `[data-daily="${b.dataset.daily}"]`)))
  root.querySelectorAll<HTMLElement>('[data-weeks]').forEach((b) => b.addEventListener('click', () => change({ weeks: Number(b.dataset.weeks) }, `[data-weeks="${b.dataset.weeks}"]`)))
  root.querySelectorAll<HTMLElement>('[data-repeating]').forEach((b) => b.addEventListener('click', () => change({ repeating: b.dataset.repeating as Repeating }, `[data-repeating="${b.dataset.repeating}"]`)))
}

const ruleSeen = (rule: Rule, because: string) => `<li data-hit><h3>${rule.name}</h3><p class="because">${because}</p><p class="small">${rule.why} <b>${rule.does}</b></p></li>`
const ruleLine = (rule: Rule) => `<li><h3>${rule.name}</h3><p>${rule.looks} <span class="small">${rule.does}</span></p></li>`

/** The last plan day by day, which rules it set off, and a way to disagree. */
function showWhy(student: Student, track: Track): void {
  const plan = planFor(track.course, track.key, readLog(student.id))
  const { review } = plan
  const name = escapeHtml(student.name)
  const back = `?student=${student.id}&subject=${track.key}`
  if (!review) return go(back, true)
  const start = review.chosen ?? review.suggested
  const hits = new Map(review.findings.map((f) => [f.rule, f.because]))
  const rules = rulesFor(review.repeating)
  const setBack = review.findings.filter((f) => f.from !== undefined)
  const noted = new Set(setBack.flatMap((f) => f.sheets))
  const notedDays = new Set(setBack.flatMap((f) => f.days))
  const packetOn = new Map(packetsOf(review.sheets, review.repeating).map((p) => [p.day, p]))
  const sheet = (s: Review['sheets'][number]) => `<a href="${sheetLink(track, student, `&sheet=${s.id}`)}" ${noted.has(s.id) ? 'data-noted' : ''} aria-label="${s.id}, ${s.right} of ${s.total}${s.slow ? ', slow' : ''}"><b>${Math.round((s.right / s.total) * 100)}%</b><small>${s.id}${s.slow ? ' · slow' : ''}</small></a>`
  const option = (value: number, title: string, note: string) => `<li><button data-start="${value}" aria-pressed="${start === value}"><strong>${title}</strong><span>${note}</span>${review.suggested === value ? '<em>Suggested</em>' : ''}</button></li>`
  const daysDone = [...new Set(review.sheets.map((s) => s.day))]
  document.title = `Why this plan · ${student.name}`
  root.innerHTML = `${topBar()}<main class="home front narrow">
    <div class="hello"><a class="up" data-go href="${back}">${name}</a><h1>Why this plan</h1><p class="lead">${outcome(track, review)}</p></div>
    <section class="panel-card"><div class="panel-head"><h2>The last plan</h2><span class="small">${review.done} of ${review.of} done · right first time</span></div>
      <ol class="days">${Array.from({ length: review.days }, (_, i) => i + 1).map((day) => {
        const packet = packetOn.get(day)
        return `<li ${start === day ? 'data-start-here' : ''} ${notedDays.has(day) ? 'data-noted' : ''}><span>Day ${day}${packet ? `<strong>${Math.round(packet.score * 100)}%</strong>` : ''}${start === day ? '<small>Starts here</small>' : ''}</span><div>${(packet?.sheets ?? []).map(sheet).join('') || '<small>Nothing done</small>'}</div></li>`
      }).join('')}</ol></section>
    <section class="panel-card"><h2>${hits.size ? 'What we noticed' : 'Nothing to worry about'}</h2>
      ${hits.size ? `<ul class="checks">${rules.filter((rule) => hits.has(rule.id)).map((rule) => ruleSeen(rule, hits.get(rule.id)!)).join('')}</ul>` : `<p>No day was hard, and no two in a row were so-so. ${name} moves on.</p>`}
      ${start !== null && start > 0 ? '<p class="small">Days after the starting day come back even if they went well, because they lean on the shaky part.</p>' : ''}</section>
    <details class="panel-card override" ${review.chosen !== null ? 'open' : ''}><summary>Choose something else</summary>
      <p>You know ${name} better than our rules do.${plan.began ? ' <b>This plan has already started, so changing it starts it over.</b> Finished sheets stay in the record.' : ''}</p>
      <ul class="levels">${option(NO_REPEATS, 'No repeats', 'Move on to new sheets')}${daysDone.map((day) => option(day, `Start from day ${day}`, (() => { const p = packetOn.get(day)!; return `${Math.round(p.score * 100)}% · ${p.sheets[0]!.id}${p.sheets.length > 1 ? ` to ${p.sheets.at(-1)!.id}` : ''}` })())).join('')}${option(EASIER, 'Easier work', 'Go back to the start of the set, or the one before')}</ul>
      <p class="small">Or <a href="${sheetLink(track, student, '')}">open the whole path</a> and move ${name} anywhere.</p></details>
    <section class="panel-card"><h2>${hits.size ? 'The other rules' : 'The rules'}</h2><ul class="checks">${rules.filter((rule) => !hits.has(rule.id)).map(ruleLine).join('')}</ul>
      <p class="small">Repeating was set to ${LEVELS.find(([id]) => id === review.repeating)![1]}. <a data-go href="${back}&view=settings">Change it for ${name}</a></p></section>
  </main>`
  root.querySelectorAll<HTMLElement>('[data-start]').forEach((b) => b.addEventListener('click', () => {
    if (Number(b.dataset.start) === start) return
    record(student, { ...stamp(track), kind: 'choose', start: Number(b.dataset.start) })
    route()
    root.querySelector<HTMLElement>(`[data-start="${b.dataset.start}"]`)?.focus()
  }))
}

function journey(track: Track, student: Student, log: Entry[]): string {
  const now = unitProgress(track.course, track.key, log)
  if (!now) return ''
  const at = track.course.units.indexOf(now.unit)
  const plan = planFor(track.course, track.key, log)
  return `<section class="panel-card"><div class="panel-head"><h2>Where ${escapeHtml(student.name)} is</h2><a href="${sheetLink(track, student, '')}">See the whole path</a></div>
    <ol class="journey">${track.course.units.map((u, i) => `
      <li data-state="${i < at ? 'done' : i === at ? 'here' : 'next'}" ${i === at ? 'aria-current="step"' : ''}><i style="--part:${i < at ? 1 : i === at ? now.at / now.of : 0}"></i><b>${u.id}</b><span>${u.name}</span></li>`).join('')}</ol>
    <p><b>${now.unit.name}</b>: ${now.at} of ${now.of} sheets, up to ${nameOf(track.course, plan.at!)}.</p></section>`
}

function ahead(track: Track, student: Student, log: Entry[]): string {
  const p = project(track.course, track.key, log)
  if (!p || !p.milestones.length) return ''
  const [next, ...later] = p.milestones
  const end = later.at(-1)
  const name = escapeHtml(student.name)
  return `<section class="panel-card"><div class="panel-head"><h2>Where ${name} is going</h2></div>
    <p class="big">Finishes <b>${next!.name}</b> around <b>${longDate(next!.date)}</b></p>
    <div class="chart" data-chart="${track.key}"></div>
    <p class="small">${p.measured ? `Based on how fast ${name} has moved lately, repeats and days off included.` : `An estimate from the plan above. It switches to ${name}’s own pace after about a week.`}${end ? ` ${end.name}, the last unit we have built: ${longDate(end.date)}.` : ''}</p></section>`
}

function going(track: Track, student: Student, log: Entry[]): string {
  const list = results(log, track.key).filter((e) => !track.course.aptitude.some((t) => t.code === e.sheet))
  if (!list.length) return `<section class="panel-card"><h2>How it’s going</h2><p>Charts fill in after ${escapeHtml(student.name)}’s first sheet.</p></section>`
  const recent = list.slice(-14)
  const right = Math.round(accuracy(recent)! * 100)
  const timed = recent.filter((e) => e.ms)
  const { sticky, strong } = skills(track.course, track.key, log)
  const days = lastDays(results(log, track.key), 35)
  const most = Math.max(1, ...days.map((d) => d.sheets))
  const skill = (title: string, items: typeof sticky, note: (s: (typeof sticky)[number]) => string) => items.length
    ? `<div><h3>${title}</h3><ul class="skills">${items.map((s) => `<li><span>${s.name} · ${s.code}</span><small>${note(s)}</small></li>`).join('')}</ul></div>` : ''
  return `<section class="panel-card"><h2>How it’s going</h2>
    <dl class="tiles">
      <div><dt>Right first time</dt><dd>${right}%</dd></div>
      <div><dt>Sheets finished</dt><dd>${list.length}</dd></div>
      <div><dt>Time per sheet</dt><dd>${timed.length ? clock(timed.reduce((n, e) => n + e.ms, 0) / timed.length) : '–'}</dd></div>
    </dl>
    <h3>Last ${recent.length === 1 ? 'sheet' : `${recent.length} sheets`}, right first time</h3>
    <div class="bars">${recent.map((e) => `<i style="--h:${e.right / e.total}" data-good="${e.right / e.total >= 0.9}" title="${e.sheet}: ${e.right} of ${e.total}"></i>`).join('')}</div>
    <h3>Last five weeks</h3>
    <div class="heat" role="img" aria-label="${plural(days.filter((d) => d.sheets).length, 'day')} with practice in the last five weeks">${days.map((d) => `<i style="--n:${d.sheets / most}" ${d.sheets ? 'data-done' : ''} title="${d.day.toLocaleDateString()}: ${plural(d.sheets, 'sheet')}"></i>`).join('')}</div>
    <div class="skill-lists">${skill('Needs more time', sticky, (s) => (s.tries >= 1.5 ? `${s.tries.toFixed(1)} tries a sheet` : `${Math.round(s.right * 100)}% right`))}${skill('Comes easily', strong, (s) => `${Math.round(s.right * 100)}% right`)}</div>
  </section>`
}

function recentWork(track: Track, student: Student, log: Entry[], all: boolean): string {
  const list = results(log, track.key).reverse()
  if (!list.length) return ''
  const shown = all ? list : list.slice(0, 6)
  return `<section class="panel-card"><div class="panel-head"><h2>Finished sheets</h2>${list.length > 6 ? `<a data-go href="?student=${student.id}&subject=${track.key}${all ? '' : '&all=1'}">${all ? 'Show fewer' : `See all ${list.length}`}</a>` : ''}</div>
    <table class="results"><thead><tr><th>Day</th><th>Sheet</th><th>Right</th><th>Time</th><th>How</th></tr></thead><tbody>${shown.map((e) => {
      const ref = track.course.parseSheet(e.sheet)
      if (!ref) return ''
      const set = track.course.setOf(ref)!
      const hard = shaky(e, set)
      const said = set.test?.kind === 'aptitude' ? 'Placed' : set.test ? (hard ? 'Practice' : 'Passed') : hard ? 'Shaky' : 'Solid'
      return `<tr><td>${new Date(e.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</td><td><a href="${sheetLink(track, student, `&sheet=${e.sheet}`)}">${e.sheet}</a> <span>${nameOf(track.course, ref)}${e.paper ? ' · paper' : ''}</span></td><td>${e.right}/${e.total}</td><td>${e.ms ? clock(e.ms) : '–'}</td><td data-said="${said}">${said}</td></tr>`
    }).join('')}</tbody></table></section>`
}

function showStudent(student: Student, params: URLSearchParams): void {
  chooseStudent(student.id)
  const log = readLog(student.id)
  const placed = tracks.filter((t) => { const p = planFor(t.course, t.key, log); return p.now || p.finished })
  const track = placed.find((t) => t.key === params.get('subject')) ?? placed[0]
  const run = streak(log)
  const name = escapeHtml(student.name)
  document.title = `${student.name} · web10 Learning`
  root.innerHTML = `${topBar()}<main class="home front">
    <div class="keep-slot">${keepLine()}</div>
    <div class="student-head">${avatar(student)}<div><h1>${name}</h1><p class="lead">${run > 1 ? `${run} days in a row. Keep it up!` : track ? 'Here’s what’s next.' : 'Pick a subject to begin.'}</p></div>${week(log)}</div>
    <div class="todays">${tracks.map((t) => todayCard(t, student, log, true)).join('')}</div>
    ${track ? `${placed.length > 1 ? `<div class="segmented tabs" role="group" aria-label="Subject">${placed.map((t) => `<a data-go href="?student=${student.id}&subject=${t.key}" ${t === track ? 'aria-current="true"' : ''}>${t.name}</a>`).join('')}</div>` : ''}
      <div class="panels">${weekPlan(track, student, log)}${journey(track, student, log)}${ahead(track, student, log)}${going(track, student, log)}${recentWork(track, student, log, params.get('all') === '1')}</div>` : ''}
  </main>`
  drawCharts()
}

function drawCharts(): void {
  const student = students().find((s) => s.id === new URLSearchParams(location.search).get('student'))
  const box = root.querySelector<HTMLElement>('[data-chart]')
  const track = tracks.find((t) => t.key === box?.dataset.chart)
  if (!student || !box || !track) return
  const p = project(track.course, track.key, readLog(student.id))
  if (p) box.innerHTML = drawProjection(p, Math.max(260, box.clientWidth), escapeHtml(student.name))
}

// ── Finding a level ──────────────────────────────────────────────────────

function showFind(student: Student, track: Track): void {
  const name = escapeHtml(student.name)
  const first = track.course.units[0]!.sets[0]!
  document.title = `${student.name}’s ${track.name} level · web10 Learning`
  root.innerHTML = `${topBar()}<main class="home front narrow">
    <div class="hello"><a class="up" data-go href="?student=${student.id}">${name}</a><h1>What feels comfortable for ${name}?</h1>
      <p class="lead">Pick the closest one. If it turns out too easy or too hard, we’ll offer another.</p></div>
    <ul class="levels">
      <li><button data-begin><strong>${track.key === 'math' ? 'Just learning to count' : 'Just learning letters'}</strong><span>No test. Begin at the first sheet.</span></button></li>
      ${track.course.aptitude.map((t) => `<li><a href="${sheetLink(track, student, `&sheet=${t.code}&go=1`)}"><strong>${t.detail}</strong><span>Short test · not timed</span></a></li>`).join('')}
    </ul></main>`
  root.querySelector('[data-begin]')!.addEventListener('click', () => {
    addToLog(student.id, [{ id: newId(), kind: 'place', subject: track.key, sheet: sheetId({ unit: first.unit, set: first.code, sheet: 1 }), at: new Date().toISOString() }])
    void sync()
    go(`?student=${student.id}`)
  })
}

// ── Students and the account ─────────────────────────────────────────────

function showStudents(): void {
  const list = students()
  const name = accountName()
  document.title = 'Students · web10 Learning'
  root.innerHTML = `${topBar()}<main class="home front narrow">
    <div class="hello"><a class="up" data-go href="?">Home</a><h1>Students</h1></div>
    <ul class="students">${list.map((s) => `<li>${avatar(s)}<input aria-label="Name" value="${escapeHtml(s.name)}" maxlength="30" data-rename="${s.id}" />
      <button class="button quiet" data-remove="${s.id}" aria-label="Remove ${escapeHtml(s.name)}">Remove</button></li>`).join('')}</ul>
    ${addForm('Add student')}
    <section class="panel-card"><h2>${keeping() ? `Saved to @${escapeHtml(name!)}` : 'Keep their progress safe'}</h2>
      <p>${keeping() ? 'Students, results and progress follow you to any device you sign in on. Unfinished handwriting stays on this one.' : 'Sign in to keep students and progress safe, and pick up on another device. Right now they are only in this browser.'}</p>
      <p class="small">Each student is private to your account. Whoever runs your web10 node can technically read what is stored there, so a first name or nickname is all you need.</p>
      <div class="actions">${keeping() ? '<button class="button quiet" id="disconnect">Sign out</button>' : '<button class="button primary" data-connect>Sign in</button>'}</div></section>
    </main>
    <dialog id="remove-dialog"><form method="dialog"><h2></h2><p>This erases all of their sheets and progress${name ? ', here and on web10' : ''}. It cannot be undone.</p>
      <menu><button class="button quiet" value="remove">Remove</button><button class="button primary" value="keep">Keep</button></menu></form></dialog>`
  onAdd()
  root.querySelectorAll<HTMLInputElement>('[data-rename]').forEach((input) => input.addEventListener('change', () => {
    const student = students().find((s) => s.id === input.dataset.rename)
    const wanted = cleanName(input.value)
    if (!student || !wanted) { input.value = student?.name ?? ''; return }
    putStudent({ ...student, name: wanted, at: Date.now() })
    void sync()
  }))
  root.querySelector('#disconnect')?.addEventListener('click', () => void signOutAccount().then(leave))
  const dialog = root.querySelector<HTMLDialogElement>('dialog')!
  let leaving: Student | undefined
  root.querySelectorAll<HTMLElement>('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    leaving = students().find((s) => s.id === b.dataset.remove)
    if (!leaving) return
    dialog.querySelector('h2')!.textContent = `Remove ${leaving.name}?`
    dialog.returnValue = ''
    dialog.showModal()
  }))
  dialog.addEventListener('close', () => { if (dialog.returnValue === 'remove' && leaving) { void eraseStudent(leaving); route() } })
}

function showCurriculum(): void {
  document.title = 'Everything we teach · web10 Learning'
  root.innerHTML = `${topBar()}<main class="home front"><div class="hello"><a class="up" data-go href="?">Home</a><h1>Everything we teach</h1><p class="lead">Open any unit to look at its sheets or print them.</p></div>
    <div class="subjects">${tracks.map((t) => `<section aria-labelledby="${t.key}"><h2 id="${t.key}">${t.name}</h2><div data-subject="${t.key}">${curriculum(t)}</div></section>`).join('')}</div></main>`
}

let curriculum: (track: Track) => string

function route(): void {
  const params = new URLSearchParams(location.search)
  const student = students().find((s) => s.id === params.get('student'))
  const track = tracks.find((t) => t.key === params.get('find'))
  const about = tracks.find((t) => t.key === params.get('subject'))
  if (student && track) showFind(student, track)
  else if (student && about && params.get('view') === 'why') showWhy(student, about)
  else if (student && about && params.get('view') === 'settings') showSettings(student, about)
  else if (student) showStudent(student, params)
  else if (params.get('view') === 'students') showStudents()
  else if (params.get('view') === 'curriculum') showCurriculum()
  else showHome()
  root.querySelector('.account-slot')?.append(accountHost)
}

export function startCoach(into: HTMLElement, list: Track[], drawCurriculum: (track: Track) => string): void {
  root = into
  tracks = list
  curriculum = drawCurriculum
  document.addEventListener('click', (event) => {
    const target = event.target as Element
    const button = target.closest<HTMLButtonElement>('[data-connect]')
    if (button) {
      button.disabled = true
      void signInHere()
      return
    }
    const link = target.closest<HTMLAnchorElement>('a[data-go]')
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    go(link.search)
  })
  // Fetched when someone reaches for the button, so the sign-in window is not blocked.
  for (const kind of ['pointerover', 'focusin'] as const) document.addEventListener(kind, (event) => { if ((event.target as Element).closest?.('[data-connect]')) warmUp() })
  window.addEventListener('popstate', route)
  let width = window.innerWidth
  window.addEventListener('resize', () => { if (window.innerWidth !== width) { width = window.innerWidth; drawCharts() } })
  let before = ''
  onCloud(() => {
    const saved = root.querySelector('.saved')
    if (saved) saved.textContent = saveState()
    const keep = root.querySelector('.keep-slot')
    if (keep && keep.innerHTML !== keepLine()) keep.innerHTML = keepLine()
    notifyListeners()
    // New work from another device redraws the page, unless someone is typing or deciding.
    const now = JSON.stringify(students().map((s) => [s.id, s.name, readLog(s.id).length]))
    if (cloudStatus().kind === 'saved' && now !== before && !root.querySelector('dialog[open]') && !root.contains(document.activeElement?.closest('input') ?? null)) route()
    before = now
  })
  startAccount()
  route()
  startCloud()
}
