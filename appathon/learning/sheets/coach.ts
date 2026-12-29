/** The front of the app: who is learning, what to do today, and where it is leading. */

import { drawProjection } from './chart.ts'
import { accountName, cloudStatus, connect, disconnect, eraseStudent, onCloud, startCloud, sync, warmUp } from './cloud.ts'
import { sheetId, type Course } from './course.ts'
import { DAILY, nameOf, planFor, reason, shaky, span, WEEKS, type Pace, type Plan } from './plan.ts'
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

function saveLine(): string {
  const status = cloudStatus()
  const name = accountName()
  if (!name) return `<button class="button quiet" data-connect data-testid="save">${ICONS.cloud}<span>Save on web10</span></button>`
  const text = { off: 'Saved on this device', saving: 'Saving…', saved: `Saved to @${escapeHtml(name)}`, signin: 'Sign in to keep saving', offline: 'Saved here. Will sync later' }[status.kind]
  return status.kind === 'signin'
    ? `<button class="button quiet" data-connect data-testid="save">${ICONS.cloud}<span>${text}</span></button>`
    : `<a class="button quiet" data-go href="?view=students" data-testid="save" data-state="${status.kind}">${ICONS.cloud}<span>${text}</span></a>`
}

const topBar = () => `
  <header class="top"><a class="brand" data-go href="?"><img src="icon.svg" alt="" /><span>web10 Learning</span></a><div class="save-slot">${saveLine()}</div></header>
  <p class="notice-line" id="notice" role="status" hidden></p>`

// ── Today ────────────────────────────────────────────────────────────────

const sheetLink = (track: Track, student: Student, extra: string) => `${track.key}/?student=${student.id}${extra}`

function dots(done: number, daily: number): string {
  const total = Math.max(done, daily)
  return `<span class="dots" role="img" aria-label="${done} of ${daily} done today">${Array.from({ length: Math.min(total, 10) }, (_, i) => `<i ${i < done ? 'data-done' : ''}></i>`).join('')}</span>`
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
  const extras = full ? `<a class="button quiet" href="${sheetLink(track, student, `&print=today&n=${left}`)}">${ICONS.print}<span>Print ${test ? 'the test' : finishedToday ? 'more' : 'today’s sheets'}</span></a>
    <a class="button quiet" href="${sheetLink(track, student, `&sheet=${sheetId(plan.now)}&go=1&paper=1`)}">${ICONS.paper}<span>Enter paper results</span></a>` : ''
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

function showWelcome(): void {
  document.title = 'web10 Learning'
  root.innerHTML = `${topBar()}<main class="home front">
    <section class="welcome"><div>
      <h1>A few minutes a day adds up</h1>
      <p class="lead">Short math and reading sheets. We find the right level, choose what comes next, and show you where it leads.</p>
      ${addForm('Get started')}
      <p class="small">Already saved students on web10? <button class="link" data-connect>Sign in</button></p>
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
  if (!list.length) return showWelcome()
  document.title = 'web10 Learning'
  const logs = new Map(list.map((s) => [s.id, readLog(s.id)]))
  const waiting = list.filter((s) => tracks.some((t) => { const d = today(t, logs.get(s.id)!); return d.plan.now && !d.finishedToday }))
  const fresh = list.every((s) => !results(logs.get(s.id)!).length)
  const line = fresh ? 'Let’s find a good place to start.' : !waiting.length ? 'Everyone is done for today.' : waiting.length === 1 ? `${escapeHtml(waiting[0]!.name)} has sheets to do today.` : `${waiting.length} students have sheets to do today.`
  root.innerHTML = `${topBar()}<main class="home front">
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

/** The fixed plan, what the last one showed, and how the next one is sized. */
function weekPlan(track: Track, student: Student, log: Entry[]): string {
  const plan = planFor(track.course, track.key, log)
  if (!plan.items.length) return ''
  const name = escapeHtml(student.name)
  const left = plan.items.filter((i) => !i.done).length
  const last = plan.ends && new Date(plan.ends.getTime() - 1)
  const back = plan.items.filter((i) => i.repeat).length
  const { review } = plan
  const pace = plan.nextPace ?? plan.pace
  const before = new Set(results(log, track.key).map((e) => e.sheet))
  const good = (text: string) => `<li>${ICONS.check}<span>${text}</span></li>`
  const redo = (text: string) => `<li data-kind="weak">${ICONS.back}<span>${text}</span></li>`
  const words = !review ? '' : review.failed ? redo(`The ${review.failed} test needs another try. First, practice on ${review.missed.length ? setNames(track, review.missed) : 'what was missed'}.`)
    : review.easier ? redo(`Day ${review.slipped!.day} was still shaky after a repeat, so this plan starts with easier work.`)
      : review.slipped ? redo(`It got shaky on <b>day ${review.slipped.day}</b> (${sheetId(review.slipped.ref)}), so this plan starts there and goes forward from it.`)
        : good('That went well. No repeats.')
  return `<section class="panel-card plan-card"><div class="panel-head"><h2>${plan.pace.weeks === 1 ? 'This week’s plan' : 'This two-week plan'}</h2><span class="small">${last ? `Until ${dayOf(last)}` : 'Starts with the first sheet'}</span></div>
    ${review ? `<div class="look-back"><h3>From the last plan: ${review.done} of ${review.of} done</h3><ul>${words}</ul>
      ${back && !plan.began && !review.failed ? `<button class="button quiet" data-skip>Skip the repeats</button>` : ''}</div>` : ''}
    <ol class="plan-items">${plan.items.map((i) => `<li ${i.done ? 'data-done' : ''} ${i.repeat ? 'data-repeat' : ''} ${plan.now && sheetId(plan.now) === sheetId(i.ref) ? 'aria-current="step"' : ''}><b>${sheetId(i.ref)}</b><span>${i.done ? 'Done' : i.repeat || before.has(sheetId(i.ref)) ? 'Again' : track.course.setOf(i.ref)!.test ? 'Test' : 'New'}</span></li>`).join('')}</ol>
    <p>The plan stays the same until it ends. Tricky sheets are corrected, then the next plan goes back to where it got shaky.</p>
    <div class="actions"><a class="button quiet" href="${sheetLink(track, student, `&print=today&n=${left}`)}">${ICONS.print}<span>Print ${left === plan.items.length ? 'the whole plan' : `the ${left} left`}</span></a></div>
    <div class="pace"><span id="pace-day">Sheets a day</span><div class="segmented" role="group" aria-labelledby="pace-day">${DAILY.map((n) => `<button data-daily="${n}" aria-pressed="${n === pace.daily}">${n}</button>`).join('')}</div>
      <span id="pace-weeks">Plan for</span><div class="segmented" role="group" aria-labelledby="pace-weeks">${WEEKS.map((n) => `<button data-weeks="${n}" aria-pressed="${n === pace.weeks}">${n === 1 ? '1 week' : `${n} weeks`}</button>`).join('')}</div></div>
    ${plan.nextPace ? `<p class="small" role="status">The next plan will be ${plural(pace.daily, 'sheet')} a day for ${span(pace) === 'week' ? 'a week' : 'two weeks'}. This one stays as it is.</p>` : ''}</section>`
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
    <div class="student-head">${avatar(student)}<div><h1>${name}</h1><p class="lead">${run > 1 ? `${run} days in a row. Keep it up!` : track ? 'Here’s what’s next.' : 'Pick a subject to begin.'}</p></div>${week(log)}</div>
    <div class="todays">${tracks.map((t) => todayCard(t, student, log, true)).join('')}</div>
    ${track ? `${placed.length > 1 ? `<div class="segmented tabs" role="group" aria-label="Subject">${placed.map((t) => `<a data-go href="?student=${student.id}&subject=${t.key}" ${t === track ? 'aria-current="true"' : ''}>${t.name}</a>`).join('')}</div>` : ''}
      <div class="panels">${weekPlan(track, student, log)}${journey(track, student, log)}${ahead(track, student, log)}${going(track, student, log)}${recentWork(track, student, log, params.get('all') === '1')}</div>` : ''}
  </main>`
  const record = (entry: Entry, focus?: string) => {
    addToLog(student.id, [entry])
    void sync()
    route()
    if (focus) root.querySelector<HTMLElement>(focus)?.focus()
  }
  const stamp = () => ({ id: newId(), subject: track!.key, at: new Date().toISOString() })
  const resize = (change: Partial<Pace>, focus: string) => {
    const plan = planFor(track!.course, track!.key, readLog(student.id))
    record({ ...stamp(), kind: 'pace', ...(plan.nextPace ?? plan.pace), ...change }, focus)
  }
  root.querySelectorAll<HTMLElement>('[data-daily]').forEach((b) => b.addEventListener('click', () => resize({ daily: Number(b.dataset.daily) }, `[data-daily="${b.dataset.daily}"]`)))
  root.querySelectorAll<HTMLElement>('[data-weeks]').forEach((b) => b.addEventListener('click', () => resize({ weeks: Number(b.dataset.weeks) }, `[data-weeks="${b.dataset.weeks}"]`)))
  root.querySelector('[data-skip]')?.addEventListener('click', () => {
    const { at } = planFor(track!.course, track!.key, readLog(student.id))
    if (at) record({ ...stamp(), kind: 'place', sheet: sheetId(at) })
  })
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
    <section class="panel-card"><h2>${name ? `Saving to @${escapeHtml(name)}` : 'Save on web10'}</h2>
      <p>${name ? 'Students, results and progress follow you to any device you sign in on. Unfinished handwriting stays on this one.' : 'Sign in to keep students and progress safe, and pick up on another device. Right now they are only in this browser.'}</p>
      <p class="small">Each student is private to your account. Whoever runs your web10 node can technically read what is stored there, so a first name or nickname is all you need.</p>
      <div class="actions">${name ? '<button class="button quiet" id="disconnect">Stop saving on this device</button>' : `<button class="button primary" data-connect>${ICONS.cloud}<span>Save on web10</span></button>`}</div></section>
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
  root.querySelector('#disconnect')?.addEventListener('click', () => { disconnect(); go('?') })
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
  if (student && track) showFind(student, track)
  else if (student) showStudent(student, params)
  else if (params.get('view') === 'students') showStudents()
  else if (params.get('view') === 'curriculum') showCurriculum()
  else showHome()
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
      void connect().then((problem) => {
        route()
        const notice = root.querySelector<HTMLElement>('#notice')
        if (problem && notice) { notice.textContent = problem; notice.hidden = false }
      })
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
    const slot = root.querySelector('.save-slot')
    if (slot) slot.innerHTML = saveLine()
    // New work from another device redraws the page, unless someone is typing or deciding.
    const now = JSON.stringify(students().map((s) => [s.id, s.name, readLog(s.id).length]))
    if (cloudStatus().kind === 'saved' && now !== before && !root.querySelector('dialog[open]') && !root.contains(document.activeElement?.closest('input') ?? null)) route()
    before = now
  })
  route()
  startCloud()
}
