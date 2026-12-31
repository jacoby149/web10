import '@fontsource-variable/fredoka'
import '@fontsource/andika/400.css'
import '@fontsource/andika/700.css'
import './styles.css'
import './coach.css'
import { createHistory, pushHistory, redoHistory, undoHistory, type HistoryStack } from '../../art/painter-studio/engine.ts'
import { SIDES, sheetId, type SheetRef, type Side, type UnitInfo } from './course.ts'
import { answerInk } from './answer.ts'
import { drawAnswerCover, drawPacketCover, span, WIDE, type Contents } from './cover.ts'
import { drawAptitude, drawPath, type UnitProgress } from './curriculum.ts'
import { PAGE, type Rect } from './frame.ts'
import { PEN_WIDTH, erase, strokePath, type Stroke } from './ink.ts'
import { PASS, place } from './placement.ts'
import { byDay, nameOf, openWeeks, planFor, shaky, upcoming, weekLeft, type Packet } from './plan.ts'
import { finishCheck, load, newWork, questionKey, save, totalQuestions, type Attempt, type Work } from './progress.ts'
import { DOWNLOAD, canRead, chooseReader, readNumbers, readerChoice, stopReader } from './reader.ts'
import { canSpeak, hush, say } from './speech.ts'
import { startCloud, sync } from './cloud.ts'
import { addToLog, newId, readLog, type Entry } from './record.ts'
import { doneOn } from './stats.ts'
import { chooseStudent, currentStudent, escapeHtml, students, type Student } from './students.ts'
import type { Subject } from './subject.ts'

const root = document.querySelector<HTMLElement>('#root')!
const trace = (...args: unknown[]) => console.log('[sheets]', ...args)
const PENS: Array<[string, string]> = [['Pencil', '#27272a'], ['Blue', '#1d4ed8'], ['Red', '#c81e1e'], ['Green', '#15803d']]

const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`
const ICONS = {
  back: icon('M15 5l-7 7 7 7'),
  hear: icon('M5 9v6h4l5 4V5L9 9zM17 9a4 4 0 0 1 0 6'),
  undo: icon('M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3'),
  redo: icon('M15 6l5 5-5 5M20 11H10a5 5 0 0 0 0 10h3'),
  eraser: icon('M4 15l9-10 7 6-8 9H8zM9 10l7 6'),
  print: icon('M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z'),
}

let subject: Subject
let leave: () => void = () => undefined

function go(search: string, replace = false): void {
  history[replace ? 'replaceState' : 'pushState'](null, '', `${location.pathname}${search}`)
  route()
}

function route(): void {
  leave()
  leave = () => undefined
  const params = new URLSearchParams(location.search)
  const asked = params.get('student')
  if (asked && students().some((s) => s.id === asked)) chooseStudent(asked)
  const packets = packetsFor(params)
  const print = packets?.[0]?.refs[0] ?? subject.course.parseSheet(params.get('print'))
  const sheet = subject.course.parseSheet(params.get('sheet'))
  document.body.dataset.view = print ? 'print' : sheet ? 'sheet' : 'home'
  if (print) showPrint(print, params, packets)
  else if (sheet) showSheet(sheet, params)
  else if (params.get('view') === 'students') location.replace('../?view=students')
  else if (params.get('view') === 'progress') location.replace(homeOf(currentStudent()))
  else showHome(params)
}

document.addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-go]')
  if (!link) return
  event.preventDefault()
  go(link.search)
  window.scrollTo(0, 0)
})
window.addEventListener('popstate', route)

// ── Choosing a sheet ─────────────────────────────────────────────────────

const testedSets = (ref: SheetRef) => SIDES.flatMap((side) => subject.layout(ref, side).map((_, i) => subject.sourceOf(ref, side, i)))

/** Everything this student has done, in this subject and the other. */
const log = () => readLog(currentStudent()?.id ?? '')
const planNow = () => planFor(subject.course, subject.key, log())
const homeOf = (student: Student | null) => (student ? `../?student=${student.id}&subject=${subject.key}` : '../')

/** Records something and saves it to web10 if this device does that. */
function record(entry: Entry): void {
  addToLog(currentStudent()?.id ?? '', [entry])
  void sync()
}

type State = 'again' | 'done' | 'started' | 'new'
const STATE_LABEL: Record<State, string> = { again: 'was tricky', done: 'finished', started: 'started', new: 'not started' }

function stateOf(ref: SheetRef, last = latest()): State {
  const set = subject.course.setOf(ref)!
  const entry = last.get(sheetId(ref))
  if (entry) return shaky(entry, set) ? 'again' : 'done'
  const work = load(subject, ref)
  return work && (work.ink.p1.length || work.ink.p2.length) ? 'started' : 'new'
}

/** The last result of every sheet, from any device. */
const latest = () => new Map(log().flatMap((e) => (e.kind === 'result' && e.subject === subject.key ? [[e.sheet, e] as const] : [])))

const progressFrom = (last: ReturnType<typeof latest>) => (unitId: string): UnitProgress => {
  const { sets } = subject.course.units.find((u) => u.id === unitId)!
  const states = (test: boolean) => sets.filter((s) => Boolean(s.test) === test)
    .flatMap((set) => Array.from({ length: set.sheets }, (_, i) => stateOf({ unit: unitId, set: set.code, sheet: i + 1 }, last)))
  return { done: states(false).filter((s) => s === 'done').length, passed: states(true).includes('done') }
}

/** The whole path, with this student's place on it. */
function showHome(params: URLSearchParams): void {
  const unit = subject.course.units.find((u) => u.id === params.get('unit'))
  if (unit) return showUnit(unit)
  document.title = subject.name
  const student = currentStudent()
  const { now } = planNow()
  root.innerHTML = `
    <main class="home">
      <header class="home-head">
        <div><a class="up" href="${homeOf(student)}">${student ? escapeHtml(student.name) : 'web10 Learning'}</a><h1>${subject.name}</h1><p>${now ? `Now on ${sheetId(now)}, ${nameOf(subject.course, now)}` : subject.tagline}</p></div>
        <nav class="home-nav" aria-label="Student">${now ? `<a class="button primary" data-go href="?sheet=${sheetId(now)}&go=1" data-testid="continue">Continue ${sheetId(now)}</a>` : `<a class="button primary" href="${student ? `../?student=${student.id}&find=${subject.key}` : '../'}" data-testid="continue">Find where to start</a>`}</nav>
      </header>
      <section><h2>The whole curriculum</h2>${drawPath(subject.course, '', progressFrom(latest()), now?.unit)}</section>
      <section class="find"><h2>Check a level</h2><p>Each test covers a range of units and moves the student to a comfortable first sheet.</p>${drawAptitude(subject.course)}</section>
    </main>`
}

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`

function showUnit(unit: UnitInfo): void {
  document.title = `${unit.id} · ${subject.name}`
  const last = latest()
  const now = planNow().now
  const student = currentStudent()
  root.innerHTML = `
    <main class="home">
      <header class="home-head">
        <div><a class="up" data-go href="?">${subject.name}</a><h1>${unit.id} · ${unit.name}</h1></div>
      </header>
      <ol class="blocks">${unit.sets.map((set) => {
        const first = { unit: unit.id, set: set.code, sheet: 1 }
        const link = (ref: SheetRef, text: string) => {
          const state = stateOf(ref, last)
          return `<a data-go data-state="${state}" ${now && sheetId(now) === sheetId(ref) ? 'aria-current="step"' : ''} href="?sheet=${sheetId(ref)}" aria-label="${set.test ? 'Unit test' : 'Sheet'} ${sheetId(ref)}, ${STATE_LABEL[state]}" title="${STATE_LABEL[state]}">${text}</a>`
        }
        const print = `<a class="button quiet" data-go href="?print=${sheetId(first)}&n=${Math.min(4, set.sheets)}" aria-label="Print ${set.name}, ${set.detail}">${ICONS.print}<span>Print</span></a>`
        if (set.test) {
          return `<li class="unit-test"><div class="block-name"><h2>Unit test</h2><p>A little of everything in ${unit.id} · ${PASS * 100}% to pass</p></div>
            <div class="sheets">${link(first, 'Take the test')}</div>${print}</li>`
        }
        return `<li>
          <div class="block-name"><h2>${set.code} · ${set.name}</h2><p>${set.detail} · ${set.sheets} sheets${set.minutes ? ` · ${set.minutes.join('–')} min each` : ''}</p></div>
          <div class="sheets">${Array.from({ length: set.sheets }, (_, i) => link({ ...first, sheet: i + 1 }, String(i + 1))).join('')}</div>
          <div class="set-actions">${student && now?.set !== set.code ? `<button class="button quiet" data-place="${sheetId(first)}" aria-label="Move ${escapeHtml(student.name)} to ${set.code}">Move here</button>` : ''}${print}</div>
        </li>`
      }).join('')}</ol>
    </main>`
  root.querySelectorAll<HTMLElement>('[data-place]').forEach((b) => b.addEventListener('click', () => {
    record({ id: newId(), kind: 'place', subject: subject.key, sheet: b.dataset.place!, at: new Date().toISOString() })
    showUnit(unit)
  }))
}

// ── Printing ─────────────────────────────────────────────────────────────

const pageSvg = (ref: SheetRef, side: Side, filled = false) =>
  `<svg class="page" viewBox="0 0 ${PAGE.width} ${PAGE.height}" role="img" aria-label="Sheet ${sheetId(ref)}, ${side === 'p1' ? 'front' : 'back'}${filled ? ', answers' : ''}">${subject.drawPage(ref, side, { filled })}${filled ? '' : nameOnPaper()}</svg>`

/** Fills in the name line, so a stack of sheets sorts itself. */
const nameOnPaper = () => {
  const student = currentStudent()
  return student ? `<text x="25" y="22.6" font-size="5.6">${escapeHtml(student.name)}</text>` : ''
}

const COUNTS = [1, 2, 4, 6, 8, 10]
/** Pages of the answer book, eight sides of sheets to each. */
const PER_KEY = 8

/** The plan's sheets to print, one packet a day. Null when printing from a set instead. */
function packetsFor(params: URLSearchParams): Packet[] | null {
  const what = params.get('print')
  if (what !== 'today' && what !== 'week') return null
  const plan = planNow()
  if (what === 'today' || plan.testing) return byDay(plan, upcoming(plan, Number(params.get('n')) || 1, subject.course))
  return weekLeft(plan, Number(params.get('week')) || openWeeks(plan)[0] || 1)
}

/** Two half-pages share a paper. Their backs swap places, so each lands behind its own front. */
interface Half { front: string; back: string }
const NOTHING: Half = { front: '<span></span>', back: '<span></span>' }
const sheetHalf = (ref: SheetRef): Half => ({ front: pageSvg(ref, 'p1'), back: pageSvg(ref, 'p2') })
const paper = (left: Half, right = NOTHING) => `<section class="paper-sheet" aria-label="Front of the paper">${left.front}${right.front}</section>
    <section class="paper-sheet" aria-label="Back of the paper">${right.back}${left.back}</section>`

/** Laid out so that once cut, the left pile on top of the right one is in order, cover first. */
function packetPapers(packet: Packet): string[] {
  const cover = `<svg class="page" viewBox="0 0 ${PAGE.width} ${PAGE.height}" role="img" aria-label="Cover, day ${packet.day}">${drawPacketCover(subject, packet, currentStudent()?.name ?? null)}</svg>`
  const halves = [{ front: cover, back: '<span></span>' }, ...packet.refs.map(sheetHalf)]
  const papers = Math.ceil(halves.length / 2)
  return Array.from({ length: papers }, (_, i) => paper(halves[i]!, halves[papers + i]))
}

/** Its pages are printed but not previewed, so opening this page on a screen gives nothing away. */
function answerBook(packets: Array<{ label: string; refs: SheetRef[] }>): { html: string; pages: number } {
  const sides = packets.flatMap(({ refs }) => refs.flatMap((ref) => SIDES.map((side) => [ref, side] as const)))
  const pages = Array.from({ length: Math.ceil(sides.length / PER_KEY) }, (_, i) => sides.slice(i * PER_KEY, (i + 1) * PER_KEY))
  let before = 0
  const contents = packets.map(({ label, refs }): Contents => {
    const first = Math.floor(before / PER_KEY) + 1
    before += refs.length * 2
    return { label, sheets: span(refs), first, last: Math.ceil(before / PER_KEY) }
  })
  return {
    pages: pages.length,
    html: `<section class="key-cover" aria-label="Answer book cover"><svg class="page" viewBox="0 0 ${WIDE.width} ${WIDE.height}" role="img" aria-label="Answer book">${drawAnswerCover(subject, contents, currentStudent()?.name ?? null)}</svg></section>
      <p class="key-note">${pages.length === 1 ? 'The page of answers prints' : `${pages.length} pages of answers print`} after this cover. Answers are not shown on screen.</p>
      ${pages.map((page, i) => `<section class="key-page" aria-label="Answers, page ${i + 1}">${page.map(([ref, side]) => pageSvg(ref, side, true)).join('')}<span>Answers · page ${i + 1}</span></section>`).join('')}`,
  }
}

function showPrint(start: SheetRef, params: URLSearchParams, packets: Packet[] | null = null): void {
  const what = params.get('print')!
  const plan = packets && planNow()
  // A level test comes before any plan, so it has no day.
  const covered = plan && !plan.testing ? packets : null
  const week = what === 'week' && covered ? Number(params.get('week')) || 0 : null
  const wanted = Number(params.get('n'))
  const count = COUNTS.includes(wanted) || packets ? wanted || 1 : 4
  const wantedKey = params.get('key')
  const key = wantedKey === '0' || wantedKey === 'only' ? wantedKey : 'with'
  const test = subject.course.setOf(start)!.test
  const refs: SheetRef[] = packets ? packets.flatMap((p) => p.refs) : []
  for (let ref: SheetRef | null = packets ? null : start; ref && refs.length < (test ? 1 : count); ref = subject.course.nextSheet(ref)) refs.push(ref)
  const papers = covered ? covered.flatMap(packetPapers)
    : Array.from({ length: Math.ceil(refs.length / 2) }, (_, i) => paper(...refs.slice(i * 2, i * 2 + 2).map(sheetHalf) as [Half, Half?]))
  const book = answerBook(covered?.map(({ day, refs }) => ({ label: `Day ${day}`, refs })) ?? [{ label: test ? 'Test' : refs.length === 1 ? 'Sheet' : 'Sheets', refs }])
  const id = packets ? what : sheetId(start)
  const student = currentStudent()
  const who = student ? escapeHtml(student.name) : ''
  const title = week !== null ? `${week ? `Week ${week}` : 'The week'}${who ? ` for ${who}` : ''}` : packets ? `Sheets for ${who || 'today'}` : `Print ${test ? '' : 'from '}${id}`
  const link = (n: number, keys: string) => `?print=${id}${week === null ? `&n=${n}` : week ? `&week=${week}` : ''}${keys === 'with' ? '' : `&key=${keys}`}`
  const amount = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  // The book's cover takes a side of its own.
  const sheetsOfPaper = (key === 'only' ? 0 : papers.length) + (key === '0' ? 0 : Math.ceil((book.pages + 1) / 2))
  document.title = `${subject.name} ${packets ? `for ${student?.name ?? what}` : id}`
  root.innerHTML = `
    <header class="bar">
      <a class="icon-button" ${packets ? `href="${homeOf(student)}"` : `data-go href="${test?.kind === 'aptitude' ? '?' : `?unit=${start.unit}`}"`} aria-label="Back to sheets">${ICONS.back}</a>
      <h1>${title}</h1>
      <div class="segmented" role="group" aria-label="How many sheets" ${test || week !== null ? 'hidden' : ''}>${COUNTS.map((n) => `
        <a data-go href="${link(n, key)}" ${n === count ? 'aria-current="true"' : ''}>${n}</a>`).join('')}<span>sheets</span></div>
      <div class="segmented" role="group" aria-label="What to print">${[['with', 'Both'], ['0', covered ? 'Packets' : 'Sheets'], ['only', 'Answer book']].map(([value, label]) => `
        <a data-go href="${link(count, value!)}" ${value === key ? 'aria-current="true"' : ''}>${label}</a>`).join('')}</div>
      <button class="button primary" id="print">${ICONS.print}<span>Print</span></button>
    </header>
    <p class="print-note">${covered && key !== 'only' ? `<b>${amount(covered.length, 'packet')}</b>, ` : ''}${amount(sheetsOfPaper, 'piece')} of 8.5 × 11 paper, landscape, both sides, <b>flip on short edge</b>.${key === 'only' ? '' : ` ${covered ? 'Cut one packet at a time along the dashed line, then put the left pile on top of the right.' : 'Cut along the dashed line.'}${subject.printNote ? ` ${subject.printNote}` : ''}`}</p>
    <main class="pages">
      ${key === 'only' ? '' : papers.join('')}
      ${key === '0' ? '' : book.html}
    </main>`
  // The answers are not on screen, so nothing else would fetch their type before printing.
  for (const weight of [400, 700]) void document.fonts.load(`${weight} 1em Andika`)
  root.querySelector('#print')!.addEventListener('click', () => { trace('print', { from: id, sheets: refs.length, packets: covered?.length ?? 0, key }); window.print() })
}

/** Shown on screen only; paper has no speaker. */
const drawSpeaker = ({ x, y }: Rect) =>
  `<g class="speaker" transform="translate(${x + 1} ${y + 1})"><circle cx="3.5" cy="3.5" r="3.5"/><path d="M1.7 2.7v1.6h1l1.3 1.1V1.6L2.7 2.7zM4.9 2.6a1.3 1.3 0 0 1 0 1.8"/></g>`

// ── Writing on a sheet ───────────────────────────────────────────────────

interface Step { side: Side; index: number }

/** Offering the reader once per visit is enough; the button stays for later. */
let offered = false

function showSheet(ref: SheetRef, params: URLSearchParams): void {
  const set = subject.course.setOf(ref)!
  const id = sheetId(ref)
  const cells = { p1: subject.layout(ref, 'p1'), p2: subject.layout(ref, 'p2') }
  const total = totalQuestions(subject, ref)
  let work: Work = load(subject, ref) ?? newWork(subject.generator)
  // Sent here to do it, so a finished copy starts clean.
  if (params.has('go') && work.phase === 'done') { work = newWork(subject.generator, work.history); save(subject, ref, work) }
  const byPaper = params.has('paper')
  const student = currentStudent()
  /** Why this student is where they are, worked out once this sheet is finished. */
  const guided = () => planNow()
  let side: Side = params.get('side') === 'p2' ? 'p2' : 'p1'
  // Phones show one question at a time so there is room to write.
  let zoomed = params.has('q') || (params.get('view') !== 'page' && matchMedia('(max-width: 700px)').matches)
  let index = Math.min(cells[side].length, Math.max(1, Number(params.get('q')) || 1)) - 1
  let pen = PENS[0]![1]
  let erasing = false
  // Nothing on this screen shows an answer until the sheet is finished.
  let answersShown = params.get('answers') === '1' && work.phase === 'done'
  /** A grown-up has the answers open and is going over the marks. */
  let reviewing = work.phase === 'check' && (Boolean(work.paper) || params.get('review') === '1')
  let penSeen = false
  /** Set while the device is marking: what to tell the person waiting. */
  let reading = ''
  /** Set when the marking did not work out. */
  let readerNote = ''
  const marks = Boolean(subject.numbers) && canRead()
  const talks = Boolean(subject.speech) && canSpeak()
  let histories: Record<Side, HistoryStack<Stroke[]>> = { p1: createHistory(work.ink.p1, 60), p2: createHistory(work.ink.p2, 60) }
  document.title = `${id} · ${subject.name}`

  root.innerHTML = `
    <header class="bar">
      <a class="icon-button" href="${homeOf(student)}" aria-label="${student ? `Back to ${escapeHtml(student.name)}` : 'Back to web10 Learning'}">${ICONS.back}</a>
      <h1>${id}<span>${set.name}</span></h1>
      <div class="segmented" role="group" aria-label="Side of the sheet">
        <button data-side="p1">Front</button><button data-side="p2">Back</button>
      </div>
      <button class="button quiet" id="zoom"></button>
      <a class="icon-button" data-go href="?print=${id}&n=1&key=0" aria-label="Print this sheet">${ICONS.print}</a>
    </header>
    <main class="desk">
      <p class="coach" id="coach" role="status"></p>
      <svg id="aside" class="page aside" aria-hidden="true" hidden></svg>
      <div class="paper-area"><svg id="page" class="page" data-testid="page">
        <g id="print-layer"></g><g id="mark-layer"></g><g id="ink-layer"></g>
      </svg></div>
      <footer class="tray">
        <div class="tools" role="toolbar" aria-label="Writing tools">
          ${PENS.map(([name, color]) => `<button class="pen" data-pen="${color}" style="--pen:${color}" aria-label="${name}" title="${name}"></button>`).join('')}
          <button class="icon-button" id="eraser" aria-label="Eraser" title="Eraser">${ICONS.eraser}</button>
          <button class="icon-button" id="undo" aria-label="Undo" title="Undo">${ICONS.undo}</button>
          <button class="icon-button" id="redo" aria-label="Redo" title="Redo">${ICONS.redo}</button>
        </div>
        <button class="button quiet" id="hear">${ICONS.hear}<span>Hear it</span></button>
        <div class="extras"><button class="button quiet" id="paper">Done on paper</button><button class="button quiet" id="mark" data-testid="mark"></button><button class="button quiet" id="review" data-testid="review"></button></div>
        <div class="steps"><button class="button quiet" id="previous">Back</button><button class="button primary" id="next" data-testid="next"></button></div>
      </footer>
      <section class="result" id="result" hidden></section>
    </main>
    <dialog id="paper-dialog"><form method="dialog">
      <h2>Enter a paper sheet</h2><p>This part is for a grown-up. The right answers come up next: tap every one that was wrong on paper.</p>
      ${set.minutes ? '<label for="paper-minutes">Minutes it took</label><input id="paper-minutes" type="number" inputmode="decimal" min="0.5" max="180" step="0.5" />' : ''}
      <menu><button class="button quiet" type="button" id="paper-cancel">Cancel</button><button class="button primary" value="mark">Mark it</button></menu>
    </form></dialog>
    <dialog id="review-dialog"><form method="dialog">
      <h2>Hand this to a grown-up</h2><p>Next you’ll see the right answers. ${marks ? 'Look over the marks and change any that are wrong.' : 'Tap any that need another try.'}</p>
      <menu><button class="button quiet" value="no">Not yet</button><button class="button primary" value="yes">I’m the grown-up</button></menu>
    </form></dialog>
    <dialog id="reader-dialog"><form method="dialog">
      <h2>Let this device mark it?</h2>
      <p>This downloads a handwriting reader once, about ${(DOWNLOAD / 1e9).toFixed(1)} GB, so use Wi-Fi. The writing never leaves this device.</p>
      <p>It can misread, so a grown-up can check its marks and change them.</p>
      <menu><button class="button quiet" value="no">Not now</button><button class="button primary" value="yes">Download</button></menu>
    </form></dialog>
    <dialog id="blank-dialog"><form method="dialog">
      <h2 id="blank-title"></h2><p>You can go back and finish, or check the sheet as it is.</p>
      <menu><button class="button quiet" value="check">Check anyway</button><button class="button primary" value="back">Go back</button></menu>
    </form></dialog>`

  const $ = <T extends Element = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const svg = $<SVGSVGElement>('#page')
  const inkLayer = $<SVGGElement>('#ink-layer')
  const markLayer = $<SVGGElement>('#mark-layer')
  const nextButton = $<HTMLButtonElement>('#next')
  const previousButton = $<HTMLButtonElement>('#previous')

  /** The device has marked this. Its marks stand unless a person changes them. */
  const graded = () => work.misread !== undefined
  const writing = () => work.phase === 'write' || work.phase === 'fix'
  const close = () => zoomed && writing()
  const steps = (): Step[] => {
    const all = SIDES.flatMap((s) => cells[s].map((_, i) => ({ side: s, index: i })))
    return work.phase === 'fix' ? all.filter((s) => work.wrong.includes(questionKey(s.side, s.index))) : all
  }

  function persist(): void {
    if (!save(subject, ref, work)) $('#coach').textContent = 'This browser is out of space, so new writing is not being saved.'
  }

  function syncUrl(replace = true): void {
    const query = new URLSearchParams({ sheet: id, side })
    if (close()) query.set('q', String(index + 1))
    else if (!zoomed) query.set('view', 'page')
    if (answersShown) query.set('answers', '1')
    if (reviewing && !work.paper) query.set('review', '1')
    if (byPaper) query.set('paper', '1')
    history[replace ? 'replaceState' : 'pushState'](null, '', `?${query}`)
  }

  function drawInk(): void {
    inkLayer.innerHTML = work.ink[side].map((stroke) => `<path d="${strokePath(stroke)}" stroke="${stroke.color}" stroke-width="${PEN_WIDTH}"/>`).join('')
  }

  const boxKey = (question: string, box: number) => `${question}.${box}`

  /** Says what the device saw, so a person can tell a wrong answer from a misreading. */
  function readAs(key: string): string {
    const seen = work.misread?.[key]
    return seen === undefined ? '' : `<tspan class="read-as">${reviewing ? ' · ' : ''}${seen === null ? 'can’t read' : `read ${seen}`}</tspan>`
  }

  function drawMarks(): void {
    const speakers = talks ? cells[side].map(({ hear }) => hear ? drawSpeaker(hear) : '').join('') : ''
    if (work.phase === 'write') { markLayer.innerHTML = speakers; return }
    const answers: string[] = []
    markLayer.innerHTML = speakers + cells[side].map((cell, i) => {
      const wrong = work.wrong.includes(questionKey(side, i))
      const last = cell.boxes.at(-1)!
      if (work.phase === 'check') cell.boxes.forEach((box, nth) => {
        const label = (reviewing ? box.answer ?? '' : '') + (wrong ? readAs(boxKey(questionKey(side, i), nth)) : '')
        if (label) answers.push(`<text x="${box.x + box.w / 2}" y="${box.below ? box.y + box.h + 4.6 : box.y - 1.4}" class="answer" text-anchor="middle">${label}</text>`)
      })
      // Until something has marked the sheet, only what was left undone is known.
      const mark = !wrong && work.phase === 'check' && !graded() && !reviewing ? '' : wrong
        ? `<rect x="${cell.x - 2}" y="${cell.y + 1}" width="${cell.w - 2}" height="${cell.h - 2}" rx="5" class="wrong-ring"/><path d="M${last.x + last.w - 6} ${last.y + 2}l4 4m0-4l-4 4" class="wrong-mark"/>`
        : `<path d="M${last.x + last.w - 6.5} ${last.y + 4}l1.8 2 3-4" class="right-mark"/>`
      const tap = reviewing && !reading
        ? `<rect x="${cell.x - 2}" y="${cell.y + 1}" width="${cell.w - 2}" height="${cell.h - 2}" rx="5" class="tap" data-question="${i}" role="checkbox" tabindex="0" aria-checked="${!wrong}" aria-label="Question ${i + 1} is right"/>` : ''
      return mark + tap
    }).join('') + answers.join('')
  }

  function view(): Rect {
    if (!close()) return { x: 0, y: 0, w: PAGE.width, h: PAGE.height }
    const cell = cells[side][index]!
    const last = cell.boxes.at(-1)!
    if (cell.aside) return { x: cell.contentX - 2, y: last.y - 2, w: last.x + last.w - cell.contentX + 4, h: last.h + 4 }
    const right = cell.contentRight ?? last.x + last.w + 5
    return { x: cell.contentX, y: cell.y + 1, w: right - cell.contentX, h: cell.h }
  }

  function draw(): void {
    const { x, y, w, h } = view()
    const phase = work.phase
    svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`)
    svg.style.setProperty('--ratio', String(w / h))
    svg.dataset.phase = phase
    svg.setAttribute('aria-label', `Sheet ${id}, ${side === 'p1' ? 'front' : 'back'}`)
    const print = subject.drawPage(ref, side, { filled: answersShown })
    inkLayer.toggleAttribute('hidden', answersShown)
    $('#print-layer').innerHTML = print
    const aside = close() ? cells[side][index]!.aside : undefined
    const above = $<SVGSVGElement>('#aside')
    above.toggleAttribute('hidden', !aside)
    if (aside) {
      above.setAttribute('viewBox', `${aside.x} ${aside.y} ${aside.w} ${aside.h}`)
      above.style.setProperty('--ratio', String(aside.w / aside.h))
      above.innerHTML = print
    }
    drawMarks()
    drawInk()
    root.querySelectorAll<HTMLElement>('[data-side]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === side)))
    const zoom = $('#zoom')
    zoom.textContent = zoomed ? 'Whole page' : 'One at a time'
    zoom.hidden = !writing()
    $('.tools').hidden = !writing()
    $('.tray').hidden = phase === 'done'
    $('#paper').hidden = phase !== 'write' || work.ink.p1.length + work.ink.p2.length > 0
    $('#mark').hidden = phase !== 'check' || Boolean(work.paper || work.misread) || !marks
    $('#mark').textContent = reading ? 'Mark it myself' : 'Mark it for me'
    const needsPerson = phase === 'check' && !graded() && !reviewing
    $('#review').hidden = phase !== 'check' || Boolean(work.paper || reading) || needsPerson
    $('#review').textContent = reviewing ? 'Hide answers' : 'Check the marks'
    nextButton.disabled = Boolean(reading)
    $('#hear').hidden = !talks || !close() || !cells[side][index]!.hear
    syncTools()

    const list = steps()
    const here = list.findIndex((s) => s.side === side && (!close() || s.index === index))
    const last = close() ? here === list.length - 1 : side === 'p2' || (phase === 'fix' && !list.some((s) => s.side === 'p2'))
    const finished = reviewing ? 'Finished checking' : work.wrong.length && !set.test ? 'Fix mistakes' : 'Finish'
    nextButton.textContent = needsPerson ? 'Grown-up check' : last ? { write: 'I’m done', fix: 'Check again', check: finished, done: '' }[phase] : close() ? 'Next' : 'Turn over'
    previousButton.hidden = close() ? here <= 0 : side === 'p1'
    $('#coach').textContent = {
      write: close() ? `Question ${here + 1} of ${list.length}` : set.test ? 'Do what you can. Leave out anything you don’t know.' : subject.coach.write,
      check: work.paper ? 'Tap every answer that was wrong on paper.' : reading || (reviewing ? (graded() ? 'Grown-ups: tap any mark that is wrong to change it.' : subject.coach.check)
        : graded() ? (work.wrong.length ? `${work.wrong.length} to look at. If a mark seems wrong, ask a grown-up to check it.` : 'All marked right!') : readerNote || subject.coach.hand),
      fix: subject.coach.fix(work.wrong.length),
      done: '',
    }[phase]
    $('#coach').hidden = phase === 'done'
    drawResult()
  }

  function syncTools(): void {
    root.querySelectorAll<HTMLElement>('[data-pen]').forEach((b) => b.setAttribute('aria-pressed', String(!erasing && b.dataset.pen === pen)))
    $('#eraser').setAttribute('aria-pressed', String(erasing))
    $<HTMLButtonElement>('#undo').disabled = !histories[side].past.length
    $<HTMLButtonElement>('#redo').disabled = !histories[side].future.length
  }

  function drawResult(): void {
    const panel = $('#result')
    panel.hidden = work.phase !== 'done'
    if (work.phase !== 'done') return
    const attempt = work.history.at(-1)!
    if (set.test) return drawTestResult(panel, attempt)
    const plan = guided()
    const target = plan.now
    const { daily } = plan.pace
    const done = doneOn(log(), subject.key)
    const enough = student && done >= daily
    const inPlan = plan.items.some((i) => i.done)
    const tricky = shaky({ ...attempt, id: '', kind: 'result', subject: subject.key, sheet: id }, set)
    // The last sheet of a plan opens the next one straight away.
    const ended = !inPlan && !plan.testing && plan.review !== null
    const nextLink = target ? `<a class="button ${enough ? 'quiet' : 'primary'}" data-go href="?sheet=${sheetId(target)}&go=1${byPaper ? '&paper=1' : ''}">${enough ? 'One more' : 'Next sheet'}</a>` : ''
    panel.innerHTML = `
      <div><h2>${ended ? 'That’s the whole plan done!' : enough ? `Done for today${student ? `, ${escapeHtml(student.name)}` : ''}!` : 'Nice work!'}</h2>
      <p><b>${attempt.right} of ${attempt.total}</b> right first time${set.minutes && attempt.ms ? ` · <b>${clock(attempt.ms)}</b> · goal ${set.minutes.join('–')} min` : ''}</p>
      <p>${ended ? 'The next plan is ready, starting from wherever it got shaky.' : tricky ? 'A tricky one, and now it’s all correct. We’ll look at it again when this plan ends.' : target ? `Next: ${nameOf(subject.course, target)}.` : ''}${student ? ` ${Math.min(done, daily)} of ${daily} done today.` : ''}</p></div>
      <div class="steps">${answersButton()}<button class="button quiet" id="again">Do it again</button>${ended ? '' : nextLink}
        ${ended || enough ? `<a class="button primary" href="${homeOf(student)}">${ended ? 'See the next plan' : 'See progress'}</a>` : ''}</div>`
    panel.dataset.done = String(Boolean(ended || enough))
    panel.querySelector('#again')!.addEventListener('click', startOver)
  }

  const answersButton = () => `<button class="button quiet" data-answers aria-pressed="${answersShown}">${answersShown ? 'Hide answers' : 'Answers'}</button>`

  function startOver(): void {
    answersShown = false
    work = newWork(subject.generator, work.history)
    histories = { p1: createHistory([], 60), p2: createHistory([], 60) }
    persist()
    moveTo({ side: 'p1', index: 0 })
  }

  function drawTestResult(panel: HTMLElement, attempt: Attempt): void {
    const { practice } = place(subject.course, testedSets(ref), attempt.missed ?? [])
    const passed = attempt.right / attempt.total >= PASS
    const plan = guided()
    const target = plan.now && sheetId(plan.now) !== id ? plan.now : null
    const setName = (code: string) => subject.course.setOf({ unit: code.split('.')[0]!, set: code, sheet: 1 })!.name
    const links = practice.map((code) => `<a data-go href="?sheet=${code}-01">${code} ${setName(code)}</a>`).join('')
    const aptitude = set.test!.kind === 'aptitude'
    const another = target && subject.course.setOf(target)!.test?.kind === 'aptitude'
    const title = another ? (practice.length ? 'Let’s try an easier one' : 'That was easy! Try a harder one')
      : aptitude ? (target ? `Start at ${sheetId(target)}` : 'Ready for more than we have built') : passed ? 'Unit passed!' : 'A little more practice first'
    const label = another ? 'Take the next test' : aptitude ? `Go to ${target ? sheetId(target) : ''}` : passed ? 'Next unit' : 'Start practicing'
    panel.innerHTML = `
      <div><h2>${title}</h2><p><b>${attempt.right} of ${attempt.total}</b> right${aptitude && target && !another ? `. ${nameOf(subject.course, target)}, a comfortable place to begin` : ''}</p>
      ${links && !another ? `<p class="practice"><span>Practice:</span>${links}</p>` : ''}</div>
      <div class="steps">${answersButton()}<button class="button quiet" id="again">Take it again</button>${student ? `<a class="button quiet" href="${homeOf(student)}">See the plan</a>` : ''}${target ? `<a class="button primary" data-go href="?sheet=${sheetId(target)}&go=1">${label}</a>` : ''}</div>`
    panel.dataset.done = String(!aptitude && passed)
    panel.querySelector('#again')!.addEventListener('click', startOver)
  }

  function moveTo(step: Step, replace = false): void {
    side = step.side
    index = step.index
    syncUrl(replace)
    draw()
  }

  function setInk(strokes: Stroke[], record = true): void {
    work = { ...work, ink: { ...work.ink, [side]: strokes } }
    if (record) histories[side] = pushHistory(histories[side], strokes)
    drawInk()
    syncTools()
  }

  // ── Pointer ──

  let live: { id: number; stroke: Stroke; path: SVGPathElement | null; before: Stroke[] } | null = null

  function point(event: PointerEvent): [number, number] {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    return [Math.round(p.x * 10), Math.round(p.y * 10)]
  }

  /** The question whose picture is under the pointer, or -1. */
  function hearAt(event: PointerEvent): number {
    if (!talks) return -1
    const [px, py] = point(event).map((n) => n / 10) as [number, number]
    return cells[side].findIndex(({ hear }) => hear && px >= hear.x && px <= hear.x + hear.w && py >= hear.y && py <= hear.y + hear.h)
  }

  function rub([x, y]: [number, number]): void {
    const kept = erase(work.ink[side], x / 10, y / 10)
    if (kept !== work.ink[side]) setInk(kept, false)
  }

  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || live) return
    const heard = hearAt(event)
    if (heard >= 0) { say(subject.speech!(ref, side, heard)); return }
    if (!writing()) return
    if (event.pointerType === 'pen') penSeen = true
    // Once a stylus is in use, a resting palm is not writing.
    if (penSeen && event.pointerType === 'touch') return
    event.preventDefault()
    svg.setPointerCapture(event.pointerId)
    if (!running) startClock()
    const at = point(event)
    const stroke: Stroke = { color: pen, points: [...at] }
    let path: SVGPathElement | null = null
    if (erasing) rub(at)
    else {
      path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('stroke', pen)
      path.setAttribute('stroke-width', String(PEN_WIDTH))
      path.setAttribute('d', strokePath(stroke))
    }
    live = { id: event.pointerId, stroke, path, before: histories[side].present }
    if (path) inkLayer.append(path)
  })

  svg.addEventListener('pointermove', (event) => {
    if (!live || event.pointerId !== live.id) return
    const parts = event.getCoalescedEvents?.() ?? []
    for (const part of parts.length ? parts : [event]) {
      const at = point(part)
      if (!live.path) { rub(at); continue }
      const { points } = live.stroke
      if (Math.hypot(at[0] - points.at(-2)!, at[1] - points.at(-1)!) >= 3) points.push(...at)
    }
    live.path?.setAttribute('d', strokePath(live.stroke))
  })

  const lift = (event: PointerEvent) => {
    if (!live || event.pointerId !== live.id) return
    const { path, stroke, before } = live
    live = null
    if (path) setInk([...work.ink[side], stroke])
    else if (work.ink[side] !== before) setInk(work.ink[side])
    persist()
  }
  svg.addEventListener('pointerup', lift)
  svg.addEventListener('pointercancel', lift)

  const toggleMark = (target: Element | null) => {
    const question = target?.closest<SVGElement>('[data-question]')?.dataset.question
    if (!reviewing || reading || question === undefined) return
    const key = questionKey(side, Number(question))
    work = { ...work, wrong: work.wrong.includes(key) ? work.wrong.filter((k) => k !== key) : [...work.wrong, key] }
    persist()
    drawMarks()
    markLayer.querySelector<SVGElement>(`[data-question="${question}"]`)?.focus()
  }
  svg.addEventListener('click', (event) => { if (hearAt(event as PointerEvent) < 0) toggleMark(event.target as Element) })

  // ── Buttons ──

  root.querySelectorAll<HTMLElement>('[data-pen]').forEach((b) => b.addEventListener('click', () => { pen = b.dataset.pen!; erasing = false; syncTools() }))
  $('#eraser').addEventListener('click', () => { erasing = !erasing; syncTools() })
  const travel = (move: typeof undoHistory) => {
    if (live || !writing()) return
    histories[side] = move(histories[side])
    setInk(histories[side].present, false)
    persist()
  }
  $('#undo').addEventListener('click', () => travel(undoHistory))
  $('#redo').addEventListener('click', () => travel(redoHistory))
  root.querySelectorAll<HTMLElement>('[data-side]').forEach((b) => b.addEventListener('click', () => {
    const to = b.dataset.side as Side
    moveTo(steps().find((s) => s.side === to) ?? { side: to, index: 0 })
  }))
  $('#hear').addEventListener('click', () => say(subject.speech!(ref, side, index)))
  const toggleAnswers = () => { answersShown = !answersShown; syncUrl(false); draw() }
  // The result panel is redrawn, so its button is caught here.
  $('#result').addEventListener('click', (event) => { if ((event.target as Element).closest('[data-answers]')) toggleAnswers() })
  $('#zoom').addEventListener('click', () => { zoomed = !zoomed; syncUrl(false); draw() })

  const blanks = (): Step[] => steps().filter((s) => !subject.finished(cells[s.side][s.index]!, work.ink[s.side]))

  /** Reads the given questions and marks them. A person can still change any mark. */
  async function markForMe(asked: Step[]): Promise<void> {
    const todo = asked.filter((s) => subject.finished(cells[s.side][s.index]!, work.ink[s.side]))
    const boxes = todo.flatMap((s) => cells[s.side][s.index]!.boxes.map((box, nth) => ({ key: questionKey(s.side, s.index), nth, answer: Number(box.answer), ink: answerInk(work.ink[s.side], box) })))
    const tell = (note: string) => { reading = note; $('#coach').textContent = note }
    trace('marking', { sheet: id, questions: todo.length, boxes: boxes.length })
    readerNote = ''
    reading = 'Getting the reader ready…'
    draw()
    try {
      const seen = await readNumbers(boxes.map((b) => b.ink), (step) => tell('loading' in step
        ? `Getting the reader ready: ${Math.round(step.loading * 100)}%`
        : `Reading answer ${Math.min(step.done + 1, boxes.length)} of ${boxes.length}`))
      const misread: NonNullable<Work['misread']> = {}
      const wrong = new Set<string>()
      boxes.forEach(({ key, nth, answer }, i) => {
        if (seen[i] === answer) return
        misread[boxKey(key, nth)] = seen[i]!
        wrong.add(key)
      })
      const keys = new Set(todo.map((s) => questionKey(s.side, s.index)))
      work = { ...work, misread, wrong: [...work.wrong.filter((key) => !keys.has(key)), ...wrong] }
      trace('marked', { sheet: id, misread })
      persist()
    } catch (error) {
      console.error('[sheets] could not mark', error)
      chooseReader('off')
      readerNote = 'This device could not mark it. Ask a grown-up to check it.'
    }
    reading = ''
    draw()
  }

  const written = () => SIDES.flatMap((s) => cells[s].map((_, i) => ({ side: s, index: i })))
  const readerDialog = $<HTMLDialogElement>('#reader-dialog')
  readerDialog.addEventListener('close', () => {
    if (readerDialog.returnValue !== 'yes') return
    chooseReader('on')
    void markForMe(written())
  })
  $('#mark').addEventListener('click', () => {
    if (reading) {
      stopReader()
      chooseReader('off')
      reading = ''
      draw()
    } else if (readerChoice()) {
      chooseReader('on')
      void markForMe(written())
    } else offerReader()
  })
  function offerReader(): void {
    offered = true
    readerDialog.returnValue = ''
    readerDialog.showModal()
  }

  const reviewDialog = $<HTMLDialogElement>('#review-dialog')
  const askForGrownUp = () => { reviewDialog.returnValue = ''; reviewDialog.showModal() }
  function review(open: boolean): void {
    reviewing = open
    trace(open ? 'review opened' : 'review closed', { sheet: id, graded: graded() })
    moveTo(open ? { side: 'p1', index: 0 } : { side, index }, true)
  }
  reviewDialog.addEventListener('close', () => { if (reviewDialog.returnValue === 'yes') review(true) })
  $('#review').addEventListener('click', () => (reviewing ? review(false) : askForGrownUp()))

  function sendToCheck(): void {
    stopClock()
    const redone = steps()
    readerNote = ''
    work = { ...work, phase: 'check', misread: undefined, wrong: blanks().map((s) => questionKey(s.side, s.index)) }
    trace('ready to check', { sheet: id, ms: work.ms, unfinished: work.wrong.length })
    persist()
    moveTo({ side: 'p1', index: 0 })
    // After a correction, only what was redone is read again, so a person's marks stand.
    if (!marks) return
    if (readerChoice() === 'on') void markForMe(redone)
    else if (!readerChoice() && !offered) offerReader()
  }

  const paperDialog = $<HTMLDialogElement>('#paper-dialog')
  $('#paper').addEventListener('click', () => { paperDialog.returnValue = ''; paperDialog.showModal() })
  $('#paper-cancel').addEventListener('click', () => paperDialog.close())
  paperDialog.addEventListener('close', () => {
    if (paperDialog.returnValue !== 'mark') return
    const minutes = Number(paperDialog.querySelector('input')?.value) || 0
    work = { ...newWork(subject.generator, work.history), phase: 'check', ms: minutes * 60_000, paper: true }
    reviewing = true
    trace('marking from paper', { sheet: id, minutes })
    persist()
    moveTo({ side: 'p1', index: 0 })
  })

  const dialog = $<HTMLDialogElement>('#blank-dialog')
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'check') sendToCheck()
    else if (blanks()[0]) moveTo(blanks()[0]!)
  })

  nextButton.addEventListener('click', () => {
    if (work.phase === 'check' && !graded() && !reviewing) return askForGrownUp()
    const list = steps()
    if (close()) {
      const following = list[list.findIndex((s) => s.side === side && s.index === index) + 1]
      if (following) return moveTo(following)
    } else if (side === 'p1' && list.some((s) => s.side === 'p2')) {
      return moveTo(list.find((s) => s.side === 'p2')!)
    }
    if (work.phase === 'check') {
      const missed = set.test && [...new Set(SIDES.flatMap((s) => cells[s].flatMap((_, i) => (work.wrong.includes(questionKey(s, i)) ? [subject.sourceOf(ref, s, i)] : []))))]
      work = finishCheck(work, total, undefined, missed)
      if (work.phase === 'done') {
        const attempt = work.history.at(-1)!
        record({ ...attempt, id: newId(), kind: 'result', subject: subject.key, sheet: id, ...(set.test?.kind === 'aptitude' ? { tested: testedSets(ref) } : {}) })
      }
      trace('checked', { sheet: id, phase: work.phase, first: work.first, wrong: work.wrong })
      persist()
      reviewing = false
      return moveTo(work.phase === 'fix' ? steps()[0]! : { side: 'p1', index: 0 })
    }
    const empty = blanks().length
    if (!empty) return sendToCheck()
    $('#blank-title').textContent = subject.unfinished(empty)
    dialog.returnValue = ''
    dialog.showModal()
  })
  previousButton.addEventListener('click', () => {
    if (!close()) return moveTo({ side: 'p1', index: 0 })
    const list = steps()
    const before = list[list.findIndex((s) => s.side === side && s.index === index) - 1]
    if (before) moveTo(before)
  })

  const onKey = (event: KeyboardEvent) => {
    if (root.querySelector('dialog[open]')) return
    if ((event.key === ' ' || event.key === 'Enter') && (event.target as Element).matches?.('[data-question]')) {
      event.preventDefault()
      toggleMark(event.target as Element)
    } else if (event.key.toLowerCase() === 'z' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      travel(event.shiftKey ? redoHistory : undoHistory)
    }
  }
  window.addEventListener('keydown', onKey)

  // ── Clock: starts with the first pencil mark, pauses while hidden or being checked ──

  let running = 0
  let tick = 0
  function startClock(): void {
    tick = performance.now()
    running = window.setInterval(() => {
      const now = performance.now()
      if (!document.hidden) work = { ...work, ms: work.ms + Math.min(now - tick, 1000) }
      tick = now
    }, 250)
  }
  function stopClock(): void {
    window.clearInterval(running)
    running = 0
  }

  const onHide = () => { if (running) persist() }
  document.addEventListener('visibilitychange', onHide)
  leave = () => {
    hush()
    if (reading) stopReader()
    onHide()
    stopClock()
    window.removeEventListener('keydown', onKey)
    document.removeEventListener('visibilitychange', onHide)
  }

  if (work.phase === 'fix' && !steps().some((s) => s.side === side && (!zoomed || s.index === index))) ({ side, index } = steps()[0]!)
  syncUrl()
  draw()
  if (byPaper && work.phase === 'write') { paperDialog.returnValue = ''; paperDialog.showModal() }
  trace('sheet', { id, phase: work.phase, side, zoomed })
}

export function start(chosen: Subject): void {
  subject = chosen
  route()
  startCloud()
}
