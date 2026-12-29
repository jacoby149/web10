import '@fontsource-variable/fredoka'
import '@fontsource/andika/400.css'
import '@fontsource/andika/700.css'
import './styles.css'
import { createHistory, pushHistory, redoHistory, undoHistory, type HistoryStack } from '../../art/painter-studio/engine.ts'
import { SIDES, sheetId, type SheetRef, type Side, type UnitInfo } from './course.ts'
import { answerInk } from './answer.ts'
import { drawAptitude, drawPath, type UnitProgress } from './curriculum.ts'
import { PAGE, type Rect } from './frame.ts'
import { PEN_WIDTH, erase, strokePath, type Stroke } from './ink.ts'
import { PASS, place } from './placement.ts'
import { advise, finishCheck, load, newWork, questionKey, save, totalQuestions, type Attempt, type Work } from './progress.ts'
import { DOWNLOAD, canRead, chooseReader, readNumbers, readerChoice, stopReader } from './reader.ts'
import { canSpeak, hush, say } from './speech.ts'
import { addStudent, chooseStudent, currentStudent, escapeHtml, removeStudent, students } from './students.ts'
import type { Subject } from './subject.ts'

const root = document.querySelector<HTMLElement>('#root')!
const log = (...args: unknown[]) => console.log('[sheets]', ...args)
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
  const print = subject.course.parseSheet(params.get('print'))
  const sheet = subject.course.parseSheet(params.get('sheet'))
  document.body.dataset.view = print ? 'print' : sheet ? 'sheet' : 'home'
  if (print) showPrint(print, params)
  else if (sheet) showSheet(sheet, params)
  else if (params.get('view') === 'students') showStudents()
  else if (params.get('view') === 'progress') showProgress()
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

/** Where a finished sheet or test leads. */
function onward(ref: SheetRef, attempt: Attempt): SheetRef {
  const set = subject.course.setOf(ref)!
  if (set.test?.kind === 'aptitude') return place(subject.course, testedSets(ref), attempt.missed ?? []).start ?? ref
  const again = set.test ? attempt.right / attempt.total < PASS : advise(attempt, set.minutes) === 'again'
  return again ? ref : subject.course.nextSheet(ref) ?? ref
}

const testedSets = (ref: SheetRef) => SIDES.flatMap((side) => subject.layout(ref, side).map((_, i) => subject.sourceOf(ref, side, i)))

function everySheet(): SheetRef[] {
  const sets = [...subject.course.aptitude, ...subject.course.units.flatMap((u) => u.sets)]
  return sets.flatMap((set) => Array.from({ length: set.sheets }, (_, i) => ({ unit: set.unit, set: set.code, sheet: i + 1 })))
}

function whereNext(): SheetRef | null {
  let last: { attempt: Attempt; ref: SheetRef } | null = null
  for (const ref of everySheet()) {
    const attempt = load(subject, ref)?.history.at(-1)
    if (attempt && (!last || attempt.at > last.attempt.at)) last = { attempt, ref }
  }
  return last && onward(last.ref, last.attempt)
}

type State = 'again' | 'done' | 'started' | 'new'
const STATE_LABEL: Record<State, string> = { again: 'do again', done: 'finished', started: 'started', new: 'not started' }

function stateOf(ref: SheetRef): State {
  const set = subject.course.setOf(ref)!
  const work = load(subject, ref)
  const attempt = work?.history.at(-1)
  if (attempt) {
    const again = set.test ? attempt.right / attempt.total < PASS : advise(attempt, set.minutes) === 'again'
    return again ? 'again' : 'done'
  }
  return work && (work.ink.p1.length || work.ink.p2.length) ? 'started' : 'new'
}

function progressOf(unitId: string): UnitProgress {
  const { sets } = subject.course.units.find((u) => u.id === unitId)!
  const states = (test: boolean) => sets.filter((s) => Boolean(s.test) === test)
    .flatMap((set) => Array.from({ length: set.sheets }, (_, i) => stateOf({ unit: unitId, set: set.code, sheet: i + 1 })))
  return { done: states(false).filter((s) => s === 'done').length, passed: states(true).includes('done') }
}

function showHome(params: URLSearchParams): void {
  const unit = subject.course.units.find((u) => u.id === params.get('unit'))
  if (unit) return showUnit(unit)
  document.title = subject.name
  const student = currentStudent()
  const next = whereNext()
  const first = subject.course.units[0]!.sets[0]!
  const go = next ?? { unit: first.unit, set: first.code, sheet: 1 }
  root.innerHTML = `
    <main class="home">
      <header class="home-head">
        <div><a class="up" href="../">web10 Learning</a><h1>${subject.name}</h1><p>${subject.tagline}</p></div>
        <nav class="home-nav" aria-label="Student">
          <a class="button quiet" data-go href="?view=students" data-testid="who">${student ? escapeHtml(student.name) : 'Add a student'}</a>
          <a class="button quiet" data-go href="?view=progress">Progress</a>
          <a class="button primary" data-go href="?sheet=${sheetId(go)}" data-testid="continue">${next ? 'Continue' : 'Start'} ${sheetId(go)}</a>
        </nav>
      </header>
      <section class="find"><h2>Find where to start</h2><p>Each test covers a range of units and suggests a first sheet.</p>${drawAptitude(subject.course)}</section>
      <section><h2>The whole curriculum</h2>${drawPath(subject.course, '', progressOf)}</section>
    </main>`
}

interface Entry { ref: SheetRef; attempt: Attempt }

/** Every finished sheet and test, newest first. */
const entries = (): Entry[] => everySheet()
  .flatMap((ref) => (load(subject, ref)?.history ?? []).map((attempt) => ({ ref, attempt })))
  .sort((a, b) => b.attempt.at.localeCompare(a.attempt.at))

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`
const dayOf = (at: string) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

const subHead = (title: string, note: string) => `
  <header class="home-head"><div><a class="up" data-go href="?">${subject.name}</a><h1>${title}</h1><p>${note}</p></div></header>`

function showStudents(): void {
  document.title = `Students · ${subject.name}`
  const list = students()
  const current = currentStudent()
  root.innerHTML = `
    <main class="home narrow">
      ${subHead('Who is learning?', 'Everyone keeps their own sheets and progress, in Math and in Reading.')}
      <ul class="students">${list.map((s) => `
        <li ${s.id === current?.id ? 'data-current' : ''}>
          <button class="student" data-choose="${s.id}"><strong>${escapeHtml(s.name)}</strong><span>${s.id === current?.id ? 'Learning now' : 'Switch'}</span></button>
          <button class="button quiet" data-remove="${s.id}" aria-label="Remove ${escapeHtml(s.name)}">Remove</button>
        </li>`).join('')}</ul>
      <form class="add-student"><label for="student-name">First name</label>
        <div><input id="student-name" name="name" maxlength="30" autocomplete="off" required /><button class="button primary">Add student</button></div>
      </form>
      <p class="print-note">Saved in this browser only. Clearing its data erases the progress.</p>
    </main>
    <dialog id="remove-dialog"><form method="dialog"><h2 id="remove-title"></h2><p>This erases all of their sheets and progress, and cannot be undone.</p>
      <menu><button class="button quiet" value="remove">Remove</button><button class="button primary" value="keep">Keep</button></menu></form></dialog>`
  root.querySelectorAll<HTMLElement>('[data-choose]').forEach((b) => b.addEventListener('click', () => { chooseStudent(b.dataset.choose!); go('?') }))
  const dialog = root.querySelector<HTMLDialogElement>('dialog')!
  let leaving = ''
  root.querySelectorAll<HTMLElement>('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    leaving = b.dataset.remove!
    dialog.querySelector('h2')!.textContent = `Remove ${list.find((s) => s.id === leaving)!.name}?`
    dialog.returnValue = ''
    dialog.showModal()
  }))
  dialog.addEventListener('close', () => { if (dialog.returnValue === 'remove') { removeStudent(leaving); showStudents() } })
  root.querySelector('form.add-student')!.addEventListener('submit', (event) => {
    event.preventDefault()
    const name = root.querySelector<HTMLInputElement>('#student-name')!.value.trim()
    if (!name) return
    addStudent(name)
    go('?')
  })
}

function showProgress(): void {
  const student = currentStudent()
  const list = entries()
  const days = new Set(list.map(({ attempt }) => new Date(attempt.at).toDateString()))
  const accuracy = list.length ? Math.round((list.reduce((n, e) => n + e.attempt.right / e.attempt.total, 0) / list.length) * 100) : 0
  document.title = `Progress · ${subject.name}`
  root.innerHTML = `
    <main class="home narrow">
      ${subHead(student ? `${escapeHtml(student.name)}’s progress` : 'Progress', list.length
        ? `<b>${list.length}</b> ${list.length === 1 ? 'sheet' : 'sheets'} · <b>${days.size}</b> ${days.size === 1 ? 'day' : 'days'} · <b>${accuracy}%</b> right first time`
        : 'Finished sheets show up here, from the screen or from paper.')}
      ${list.length ? `<table class="results"><thead><tr><th>Day</th><th>Sheet</th><th>Right</th><th>Time</th><th>Next</th></tr></thead><tbody>${list.map(({ ref, attempt }) => {
        const set = subject.course.setOf(ref)!
        const good = set.test ? attempt.right / attempt.total >= PASS : false
        const said = set.test?.kind === 'aptitude' ? 'Placed' : set.test ? (good ? 'Passed' : 'Practice') : { next: 'Move on', again: 'Again', choose: 'You choose' }[advise(attempt, set.minutes)]
        return `<tr><td>${dayOf(attempt.at)}</td><td><a data-go href="?sheet=${sheetId(ref)}">${sheetId(ref)}</a> <span>${set.name}${attempt.paper ? ' · paper' : ''}</span></td><td>${attempt.right}/${attempt.total}</td><td>${attempt.ms ? clock(attempt.ms) : '–'}</td><td data-said="${said}">${said}</td></tr>`
      }).join('')}</tbody></table>` : `<a class="button primary" data-go href="?">Choose a sheet</a>`}
    </main>`
}

function showUnit(unit: UnitInfo): void {
  document.title = `${unit.id} · ${subject.name}`
  root.innerHTML = `
    <main class="home">
      <header class="home-head">
        <div><a class="up" data-go href="?">${subject.name}</a><h1>${unit.id} · ${unit.name}</h1></div>
      </header>
      <ol class="blocks">${unit.sets.map((set) => {
        const first = { unit: unit.id, set: set.code, sheet: 1 }
        const link = (ref: SheetRef, text: string) => {
          const state = stateOf(ref)
          return `<a data-go data-state="${state}" href="?sheet=${sheetId(ref)}" aria-label="${set.test ? 'Unit test' : 'Sheet'} ${sheetId(ref)}, ${STATE_LABEL[state]}" title="${STATE_LABEL[state]}">${text}</a>`
        }
        const print = `<a class="button quiet" data-go href="?print=${sheetId(first)}&n=${Math.min(4, set.sheets)}" aria-label="Print ${set.name}, ${set.detail}">${ICONS.print}<span>Print</span></a>`
        if (set.test) {
          return `<li class="unit-test"><div class="block-name"><h2>Unit test</h2><p>A little of everything in ${unit.id} · ${PASS * 100}% to pass</p></div>
            <div class="sheets">${link(first, 'Take the test')}</div>${print}</li>`
        }
        return `<li>
          <div class="block-name"><h2>${set.code} · ${set.name}</h2><p>${set.detail} · ${set.sheets} sheets${set.minutes ? ` · ${set.minutes.join('–')} min each` : ''}</p></div>
          <div class="sheets">${Array.from({ length: set.sheets }, (_, i) => link({ ...first, sheet: i + 1 }, String(i + 1))).join('')}</div>
          ${print}
        </li>`
      }).join('')}</ol>
    </main>`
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

/** Two sheets share a paper. Their backs swap places, so each lands behind its own front. */
function paper([left, right]: SheetRef[]): string {
  const half = (ref: SheetRef | undefined, side: Side) => (ref ? pageSvg(ref, side) : '<span></span>')
  return `<section class="paper-sheet" aria-label="Front of the paper">${half(left, 'p1')}${half(right, 'p1')}</section>
    <section class="paper-sheet" aria-label="Back of the paper">${half(right, 'p2')}${half(left, 'p2')}</section>`
}

function showPrint(start: SheetRef, params: URLSearchParams): void {
  const wanted = Number(params.get('n'))
  const count = COUNTS.includes(wanted) ? wanted : 4
  const wantedKey = params.get('key')
  const key = wantedKey === '0' || wantedKey === 'only' ? wantedKey : 'with'
  const refs: SheetRef[] = []
  const test = subject.course.setOf(start)!.test
  for (let ref: SheetRef | null = start; ref && refs.length < (test ? 1 : count); ref = subject.course.nextSheet(ref)) refs.push(ref)
  const sides = refs.flatMap((ref) => SIDES.map((side) => [ref, side] as const))
  const keys = Array.from({ length: Math.ceil(sides.length / 8) }, (_, i) => sides.slice(i * 8, i * 8 + 8))
  const pairs = Array.from({ length: Math.ceil(refs.length / 2) }, (_, i) => refs.slice(i * 2, i * 2 + 2))
  const id = sheetId(start)
  document.title = `${subject.name} ${id}`
  root.innerHTML = `
    <header class="bar">
      <a class="icon-button" data-go href="${test?.kind === 'aptitude' ? '?' : `?unit=${start.unit}`}" aria-label="Back to sheets">${ICONS.back}</a>
      <h1>Print ${test ? '' : 'from '}${id}</h1>
      <div class="segmented" role="group" aria-label="How many sheets" ${test ? 'hidden' : ''}>${COUNTS.map((n) => `
        <a data-go href="?print=${id}&n=${n}${key === 'with' ? '' : `&key=${key}`}" ${n === count ? 'aria-current="true"' : ''}>${n}</a>`).join('')}<span>sheets</span></div>
      <div class="segmented" role="group" aria-label="What to print">${[['with', 'Both'], ['0', 'Sheets'], ['only', 'Answers']].map(([value, label]) => `
        <a data-go href="?print=${id}&n=${count}${value === 'with' ? '' : `&key=${value}`}" ${value === key ? 'aria-current="true"' : ''}>${label}</a>`).join('')}</div>
      <button class="button primary" id="print">${ICONS.print}<span>Print</span></button>
    </header>
    <p class="print-note">8.5 × 11 paper, landscape, both sides, <b>flip on short edge</b>. Cut along the dashed line.${subject.printNote ? ` ${subject.printNote}` : ''}</p>
    <main class="pages">
      ${key === 'only' ? '' : pairs.map(paper).join('')}
      ${key !== '0' ? keys.map((eight) => `<section class="key-page" aria-label="Answers">${eight.map(([ref, side]) => pageSvg(ref, side, true)).join('')}</section>`).join('') : ''}
    </main>`
  root.querySelector('#print')!.addEventListener('click', () => { log('print', { from: id, count, key }); window.print() })
}

/** Shown on screen only; paper has no speaker. */
const drawSpeaker = ({ x, y }: Rect) =>
  `<g class="speaker" transform="translate(${x + 1} ${y + 1})"><circle cx="3.5" cy="3.5" r="3.5"/><path d="M1.7 2.7v1.6h1l1.3 1.1V1.6L2.7 2.7zM4.9 2.6a1.3 1.3 0 0 1 0 1.8"/></g>`

// ── Writing on a sheet ───────────────────────────────────────────────────

interface Step { side: Side; index: number }

function showSheet(ref: SheetRef, params: URLSearchParams): void {
  const set = subject.course.setOf(ref)!
  const id = sheetId(ref)
  const cells = { p1: subject.layout(ref, 'p1'), p2: subject.layout(ref, 'p2') }
  const total = totalQuestions(subject, ref)
  let work: Work = load(subject, ref) ?? newWork(subject.generator)
  let side: Side = params.get('side') === 'p2' ? 'p2' : 'p1'
  // Phones show one question at a time so there is room to write.
  let zoomed = params.has('q') || (params.get('view') !== 'page' && matchMedia('(max-width: 700px)').matches)
  let index = Math.min(cells[side].length, Math.max(1, Number(params.get('q')) || 1)) - 1
  let pen = PENS[0]![1]
  let erasing = false
  let answersShown = params.get('answers') === '1'
  let penSeen = false
  /** Set while the device is marking: what to tell the person waiting. */
  let reading = ''
  /** What came of the marking. */
  let readerNote = ''
  const marks = Boolean(subject.numbers) && canRead()
  const talks = Boolean(subject.speech) && canSpeak()
  let histories: Record<Side, HistoryStack<Stroke[]>> = { p1: createHistory(work.ink.p1, 60), p2: createHistory(work.ink.p2, 60) }
  document.title = `${id} · ${subject.name}`

  root.innerHTML = `
    <header class="bar">
      <a class="icon-button" data-go href="${set.test?.kind === 'aptitude' ? '?' : `?unit=${ref.unit}`}" aria-label="Back to sheets">${ICONS.back}</a>
      <h1>${id}<span>${set.name}</span></h1>
      <div class="segmented" role="group" aria-label="Side of the sheet">
        <button data-side="p1">Front</button><button data-side="p2">Back</button>
      </div>
      <button class="button quiet" id="zoom"></button>
      <a class="icon-button" data-go href="?print=${id}&n=1" aria-label="Print this sheet">${ICONS.print}</a>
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
        <div class="extras"><button class="button quiet" id="paper">Done on paper</button><button class="button quiet" id="mark" data-testid="mark"></button><button class="button quiet" id="answers" data-answers></button></div>
        <div class="steps"><button class="button quiet" id="previous">Back</button><button class="button primary" id="next" data-testid="next"></button></div>
      </footer>
      <section class="result" id="result" hidden></section>
    </main>
    <dialog id="paper-dialog"><form method="dialog">
      <h2>Enter a paper sheet</h2><p>Next, tap every answer that was wrong on paper. The right answers are shown.</p>
      ${set.minutes ? '<label for="paper-minutes">Minutes it took</label><input id="paper-minutes" type="number" inputmode="decimal" min="0.5" max="180" step="0.5" />' : ''}
      <menu><button class="button quiet" type="button" id="paper-cancel">Cancel</button><button class="button primary" value="mark">Mark it</button></menu>
    </form></dialog>
    <dialog id="reader-dialog"><form method="dialog">
      <h2>Mark sheets on this device</h2>
      <p>This downloads a handwriting reader once, about ${(DOWNLOAD / 1e9).toFixed(1)} GB, so use Wi-Fi. The writing never leaves this device.</p>
      <p>It can misread, so look over the answers it marks wrong.</p>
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
    history[replace ? 'replaceState' : 'pushState'](null, '', `?${query}`)
  }

  function drawInk(): void {
    inkLayer.innerHTML = work.ink[side].map((stroke) => `<path d="${strokePath(stroke)}" stroke="${stroke.color}" stroke-width="${PEN_WIDTH}"/>`).join('')
  }

  const boxKey = (question: string, box: number) => `${question}.${box}`

  /** Says what the device saw, so a person can tell a wrong answer from a misreading. */
  function readAs(key: string): string {
    const seen = work.misread?.[key]
    return seen === undefined ? '' : `<tspan class="read-as"> · ${seen === null ? 'can’t read' : `read ${seen}`}</tspan>`
  }

  function drawMarks(): void {
    const speakers = talks ? cells[side].map(({ hear }) => hear ? drawSpeaker(hear) : '').join('') : ''
    if (work.phase === 'write') { markLayer.innerHTML = speakers; return }
    const answers: string[] = []
    markLayer.innerHTML = speakers + cells[side].map((cell, i) => {
      const wrong = work.wrong.includes(questionKey(side, i))
      const last = cell.boxes.at(-1)!
      if (work.phase === 'check') answers.push(...cell.boxes.filter((box) => box.answer !== undefined).map((box) => `<text x="${box.x + box.w / 2}" y="${box.below ? box.y + box.h + 4.6 : box.y - 1.4}" class="answer" text-anchor="middle">${box.answer}${wrong ? readAs(boxKey(questionKey(side, i), cell.boxes.indexOf(box))) : ''}</text>`))
      const mark = wrong
        ? `<rect x="${cell.x - 2}" y="${cell.y + 1}" width="${cell.w - 2}" height="${cell.h - 2}" rx="5" class="wrong-ring"/><path d="M${last.x + last.w - 6} ${last.y + 2}l4 4m0-4l-4 4" class="wrong-mark"/>`
        : `<path d="M${last.x + last.w - 6.5} ${last.y + 4}l1.8 2 3-4" class="right-mark"/>`
      const tap = work.phase === 'check' && !reading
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
    markLayer.toggleAttribute('hidden', answersShown && writing())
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
    $('.tools').hidden = !writing() || answersShown
    $('#answers').textContent = answersShown ? 'Hide answers' : 'Answers'
    $('#answers').setAttribute('aria-pressed', String(answersShown))
    $('.tray').hidden = phase === 'done'
    $('#paper').hidden = phase !== 'write' || work.ink.p1.length + work.ink.p2.length > 0
    $('#mark').hidden = phase !== 'check' || Boolean(work.paper || work.misread) || !marks
    $('#mark').textContent = reading ? 'Mark it myself' : 'Mark it for me'
    nextButton.disabled = Boolean(reading)
    $('#hear').hidden = !talks || !close() || !cells[side][index]!.hear
    syncTools()

    const list = steps()
    const here = list.findIndex((s) => s.side === side && (!close() || s.index === index))
    const last = close() ? here === list.length - 1 : side === 'p2' || (phase === 'fix' && !list.some((s) => s.side === 'p2'))
    nextButton.textContent = last ? { write: 'I’m done', fix: 'Check again', check: 'Finished checking', done: '' }[phase] : close() ? 'Next' : 'Turn over'
    previousButton.hidden = close() ? here <= 0 : side === 'p1'
    $('#coach').textContent = {
      write: close() ? `Question ${here + 1} of ${list.length}` : set.test ? 'Do what you can. Leave out anything you don’t know.' : subject.coach.write,
      check: work.paper ? 'Tap every answer that was wrong on paper.' : reading || readerNote || subject.coach.check,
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
    const advice = advise(attempt, set.minutes)
    const following = subject.course.nextSheet(ref)
    const nextLink = following ? `<a class="button ${advice === 'again' ? 'quiet' : 'primary'}" data-go href="?sheet=${sheetId(following)}">Next sheet</a>` : ''
    panel.innerHTML = `
      <div><h2>${{ next: 'Ready for the next sheet', again: 'Do this sheet again', choose: 'Teacher’s choice' }[advice]}</h2>
      <p><b>${attempt.right} of ${attempt.total}</b> right first time${set.minutes && attempt.ms ? ` · <b>${clock(attempt.ms)}</b> · goal ${set.minutes.join('–')} min` : ''}</p></div>
      <div class="steps">${answersButton()}<button class="button ${advice === 'again' || !following ? 'primary' : 'quiet'}" id="again">Do it again</button>${nextLink}</div>`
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
    const { start, practice } = place(subject.course, testedSets(ref), attempt.missed ?? [])
    const passed = attempt.right / attempt.total >= PASS
    const following = subject.course.nextSheet(ref)
    const nameOf = (code: string) => subject.course.setOf({ unit: code.split('.')[0]!, set: code, sheet: 1 })!.name
    const links = practice.map((code) => `<a data-go href="?sheet=${code}-01">${code} ${nameOf(code)}</a>`).join('')
    const aptitude = set.test!.kind === 'aptitude'
    const title = aptitude ? (start ? `Start at ${sheetId(start)}` : 'Ready for more than we have built') : passed ? 'Unit passed' : 'A little more practice first'
    const target = aptitude ? start : passed ? following : null
    const label = aptitude ? `Go to ${start ? sheetId(start) : ''}` : 'Next unit'
    panel.innerHTML = `
      <div><h2>${title}</h2><p><b>${attempt.right} of ${attempt.total}</b> right${aptitude && start ? `. ${nameOf(start.set)}, a comfortable place to begin` : ''}</p>
      ${links ? `<p class="practice"><span>Practice:</span>${links}</p>` : ''}</div>
      <div class="steps">${answersButton()}<button class="button ${target ? 'quiet' : 'primary'}" id="again">Take it again</button>${target ? `<a class="button primary" data-go href="?sheet=${sheetId(target)}">${label}</a>` : ''}</div>`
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
    if (!writing() || answersShown) return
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
    if (work.phase !== 'check' || reading || question === undefined) return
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
  $('#answers').addEventListener('click', toggleAnswers)
  // The result panel is redrawn, so its button is caught here.
  $('#result').addEventListener('click', (event) => { if ((event.target as Element).closest('[data-answers]')) toggleAnswers() })
  $('#zoom').addEventListener('click', () => { zoomed = !zoomed; syncUrl(false); draw() })

  const blanks = (): Step[] => steps().filter((s) => !subject.finished(cells[s.side][s.index]!, work.ink[s.side]))

  /** Reads the given questions and marks them. A person can still change any mark. */
  async function markForMe(asked: Step[]): Promise<void> {
    const todo = asked.filter((s) => subject.finished(cells[s.side][s.index]!, work.ink[s.side]))
    const boxes = todo.flatMap((s) => cells[s.side][s.index]!.boxes.map((box, nth) => ({ key: questionKey(s.side, s.index), nth, answer: Number(box.answer), ink: answerInk(work.ink[s.side], box) })))
    const tell = (note: string) => { reading = note; $('#coach').textContent = note }
    log('marking', { sheet: id, questions: todo.length, boxes: boxes.length })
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
      log('marked', { sheet: id, misread })
      readerNote = work.wrong.length ? `${work.wrong.length} to look at. Tap a mark to change it.` : 'All right!'
      persist()
    } catch (error) {
      console.error('[sheets] could not mark', error)
      chooseReader('off')
      readerNote = 'This device could not run the reader. Tap any answer that is wrong.'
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
    } else {
      readerDialog.returnValue = ''
      readerDialog.showModal()
    }
  })

  function sendToCheck(): void {
    stopClock()
    const redone = steps()
    readerNote = ''
    work = { ...work, phase: 'check', misread: undefined, wrong: blanks().map((s) => questionKey(s.side, s.index)) }
    log('ready to check', { sheet: id, ms: work.ms, unfinished: work.wrong.length })
    persist()
    moveTo({ side: 'p1', index: 0 })
    // After a correction, only what was redone is read again, so a person's marks stand.
    if (marks && readerChoice() === 'on') void markForMe(redone)
  }

  const paperDialog = $<HTMLDialogElement>('#paper-dialog')
  $('#paper').addEventListener('click', () => { paperDialog.returnValue = ''; paperDialog.showModal() })
  $('#paper-cancel').addEventListener('click', () => paperDialog.close())
  paperDialog.addEventListener('close', () => {
    if (paperDialog.returnValue !== 'mark') return
    const minutes = Number(paperDialog.querySelector('input')?.value) || 0
    work = { ...newWork(subject.generator, work.history), phase: 'check', ms: minutes * 60_000, paper: true }
    log('marking from paper', { sheet: id, minutes })
    persist()
    moveTo({ side: 'p1', index: 0 })
  })

  const dialog = $<HTMLDialogElement>('#blank-dialog')
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'check') sendToCheck()
    else if (blanks()[0]) moveTo(blanks()[0]!)
  })

  nextButton.addEventListener('click', () => {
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
      log('checked', { sheet: id, phase: work.phase, first: work.first, wrong: work.wrong })
      persist()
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
    if (dialog.open || paperDialog.open || readerDialog.open) return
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
  log('sheet', { id, phase: work.phase, side, zoomed })
}

export function start(chosen: Subject): void {
  subject = chosen
  route()
}
