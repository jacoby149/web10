import '@fontsource-variable/fredoka'
import './styles.css'
import { createHistory, pushHistory, redoHistory, undoHistory, type HistoryStack } from '../../art/painter-studio/engine.ts'
import { SHEETS_PER_BLOCK, SIDES, sheetId, type SheetRef, type Side } from './course.ts'
import { PAGE, type Rect } from './frame.ts'
import { PEN_WIDTH, erase, strokePath, type Stroke } from './ink.ts'
import { advise, finishCheck, load, newWork, questionKey, save, totalQuestions, type Work } from './progress.ts'
import { canSpeak, hush, say } from './speech.ts'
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

function whereNext(): SheetRef {
  let ref: SheetRef = { level: subject.course.levels[0]!.id, sheet: 1 }
  let last: { at: string; ref: SheetRef; again: boolean } | null = null
  for (const level of subject.course.levels) {
    for (const block of level.blocks) {
      for (let i = 0; i < SHEETS_PER_BLOCK; i++) {
        const here = { level: level.id, sheet: block.first + i }
        const work = load(subject, here)
        const attempt = work?.history.at(-1)
        if (attempt && (!last || attempt.at > last.at)) last = { at: attempt.at, ref: here, again: advise(attempt, block.minutes) === 'again' }
      }
    }
  }
  if (last) ref = last.again ? last.ref : subject.course.nextSheet(last.ref) ?? last.ref
  return ref
}

function showHome(params: URLSearchParams): void {
  document.title = subject.name
  const upNext = whereNext()
  const level = subject.course.levels.find((l) => l.id === Number(params.get('level'))) ?? subject.course.levels.find((l) => l.id === upNext.level)!
  root.innerHTML = `
    <main class="home">
      <header class="home-head">
        <div><a class="up" href="../">web10 Learning</a><h1>${subject.name}</h1><p>${subject.tagline}</p></div>
        <a class="button primary" data-go href="?sheet=${sheetId(upNext)}" data-testid="continue">Start sheet ${sheetId(upNext)}</a>
      </header>
      <nav class="levels" aria-label="Level" ${subject.course.levels.length > 1 ? '' : 'data-single'}>${subject.course.levels.map((l) => `
        <a data-go href="?level=${l.id}" ${l === level ? 'aria-current="page"' : ''}><b>Level ${l.id}</b><span>${l.name}</span></a>`).join('')}
      </nav>
      <ol class="blocks">${level.blocks.map((block) => {
        const first = sheetId({ level: level.id, sheet: block.first })
        return `<li>
          <div class="block-name"><h2>${block.name}</h2><p>${block.detail}${block.minutes ? ` · ${block.minutes.join('–')} min a sheet` : ''}</p></div>
          <div class="sheets">${Array.from({ length: SHEETS_PER_BLOCK }, (_, i) => {
            const ref = { level: level.id, sheet: block.first + i }
            const work = load(subject, ref)
            const attempt = work?.history.at(-1)
            const state = attempt ? (advise(attempt, block.minutes) === 'again' ? 'again' : 'done') : work && (work.ink.a.length || work.ink.b.length) ? 'started' : 'new'
            const label = { again: 'do again', done: 'finished', started: 'started', new: 'not started' }[state]
            return `<a data-go data-state="${state}" href="?sheet=${sheetId(ref)}" aria-label="Sheet ${ref.sheet}, ${label}" title="${label}">${ref.sheet}</a>`
          }).join('')}</div>
          <a class="button quiet" data-go href="?print=${first}&n=5" aria-label="Print ${block.name}, ${block.detail}">${ICONS.print}<span>Print</span></a>
        </li>`
      }).join('')}</ol>
    </main>`
}

// ── Printing ─────────────────────────────────────────────────────────────

const pageSvg = (ref: SheetRef, side: Side, filled = false) =>
  `<svg class="page" viewBox="0 0 ${PAGE.width} ${PAGE.height}" role="img" aria-label="Sheet ${sheetId(ref)}, side ${side}${filled ? ', answers' : ''}">${subject.drawPage(ref, side, { filled })}</svg>`

function showPrint(start: SheetRef, params: URLSearchParams): void {
  const wanted = Number(params.get('n'))
  const count = [1, 5, 10].includes(wanted) ? wanted : 5
  const key = subject.hasKey && params.get('key') !== '0'
  const refs: SheetRef[] = []
  for (let ref: SheetRef | null = start; ref && refs.length < count; ref = subject.course.nextSheet(ref)) refs.push(ref)
  const sides = refs.flatMap((ref) => SIDES.map((side) => [ref, side] as const))
  const keys = Array.from({ length: Math.ceil(sides.length / 4) }, (_, i) => sides.slice(i * 4, i * 4 + 4))
  const id = sheetId(start)
  document.title = `${subject.name} ${id}`
  root.innerHTML = `
    <header class="bar">
      <a class="icon-button" data-go href="?level=${start.level}" aria-label="Back to sheets">${ICONS.back}</a>
      <h1>Print from ${id}</h1>
      <div class="segmented" role="group" aria-label="How many sheets">${[1, 5, 10].map((n) => `
        <a data-go href="?print=${id}&n=${n}${key ? '' : '&key=0'}" ${n === count ? 'aria-current="true"' : ''}>${n}</a>`).join('')}<span>sheets</span></div>
      ${subject.hasKey ? `<a class="button quiet" data-go href="?print=${id}&n=${count}${key ? '&key=0' : ''}" data-testid="toggle-key">${key ? 'Leave out answers' : 'Add answers'}</a>` : ''}
      <button class="button primary" id="print">${ICONS.print}<span>Print</span></button>
    </header>
    <p class="print-note">${subject.printNote}</p>
    <main class="pages">
      ${sides.map(([ref, side]) => pageSvg(ref, side)).join('')}
      ${key ? keys.map((four) => `<section class="key-page" aria-label="Answers">${four.map(([ref, side]) => pageSvg(ref, side, true)).join('')}</section>`).join('') : ''}
    </main>`
  root.querySelector('#print')!.addEventListener('click', () => { log('print', { from: id, count, key }); window.print() })
}

/** Shown on screen only; paper has no speaker. */
const drawSpeaker = ({ x, y }: Rect) =>
  `<g class="speaker" transform="translate(${x + 1} ${y + 1})"><circle cx="3.5" cy="3.5" r="3.5"/><path d="M1.7 2.7v1.6h1l1.3 1.1V1.6L2.7 2.7zM4.9 2.6a1.3 1.3 0 0 1 0 1.8"/></g>`

// ── Writing on a sheet ───────────────────────────────────────────────────

interface Step { side: Side; index: number }

function showSheet(ref: SheetRef, params: URLSearchParams): void {
  const block = subject.course.blockOf(ref)!
  const id = sheetId(ref)
  const cells = { a: subject.layout(ref, 'a'), b: subject.layout(ref, 'b') }
  const total = totalQuestions(subject, ref)
  let work: Work = load(subject, ref) ?? newWork(subject.generator)
  let side: Side = params.get('side') === 'b' ? 'b' : 'a'
  // Phones show one question at a time so there is room to write.
  let zoomed = params.has('q') || (params.get('view') !== 'page' && matchMedia('(max-width: 700px)').matches)
  let index = Math.min(cells[side].length, Math.max(1, Number(params.get('q')) || 1)) - 1
  let pen = PENS[0]![1]
  let erasing = false
  let penSeen = false
  const talks = Boolean(subject.speech) && canSpeak()
  let histories: Record<Side, HistoryStack<Stroke[]>> = { a: createHistory(work.ink.a, 60), b: createHistory(work.ink.b, 60) }
  document.title = `${id} · ${subject.name}`

  root.innerHTML = `
    <header class="bar">
      <a class="icon-button" data-go href="?level=${ref.level}" aria-label="Back to sheets">${ICONS.back}</a>
      <h1>${id}<span>${block.name}</span></h1>
      <div class="segmented" role="group" aria-label="Side of the sheet">
        <button data-side="a">Front</button><button data-side="b">Back</button>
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
        <div class="steps"><button class="button quiet" id="previous">Back</button><button class="button primary" id="next" data-testid="next"></button></div>
      </footer>
      <section class="result" id="result" hidden></section>
    </main>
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
    history[replace ? 'replaceState' : 'pushState'](null, '', `?${query}`)
  }

  function drawInk(): void {
    inkLayer.innerHTML = work.ink[side].map((stroke) => `<path d="${strokePath(stroke)}" stroke="${stroke.color}" stroke-width="${PEN_WIDTH}"/>`).join('')
  }

  function drawMarks(): void {
    const speakers = talks ? cells[side].map(({ hear }) => hear ? drawSpeaker(hear) : '').join('') : ''
    if (work.phase === 'write') { markLayer.innerHTML = speakers; return }
    markLayer.innerHTML = speakers + cells[side].map((cell, i) => {
      const wrong = work.wrong.includes(questionKey(side, i))
      const last = cell.boxes.at(-1)!
      const shown = work.phase === 'check'
        ? cell.boxes.filter((box) => box.answer !== undefined).map((box) => `<text x="${box.x + box.w / 2}" y="${box.y - 1.4}" class="answer" text-anchor="middle">${box.answer}</text>`).join('') : ''
      const mark = wrong
        ? `<rect x="${cell.x - 2}" y="${cell.y + 1}" width="${cell.w - 2}" height="${cell.h - 2}" rx="5" class="wrong-ring"/><path d="M${last.x + last.w - 6} ${last.y + 2}l4 4m0-4l-4 4" class="wrong-mark"/>`
        : `<path d="M${last.x + last.w - 6.5} ${last.y + 4}l1.8 2 3-4" class="right-mark"/>`
      const tap = work.phase === 'check'
        ? `<rect x="${cell.x - 2}" y="${cell.y + 1}" width="${cell.w - 2}" height="${cell.h - 2}" rx="5" class="tap" data-question="${i}" role="checkbox" tabindex="0" aria-checked="${!wrong}" aria-label="Question ${i + 1} is right"/>` : ''
      return shown + mark + tap
    }).join('')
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
    svg.setAttribute('aria-label', `Sheet ${id}, ${side === 'a' ? 'front' : 'back'}`)
    const print = subject.drawPage(ref, side)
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
    $('#hear').hidden = !talks || !close()
    syncTools()

    const list = steps()
    const here = list.findIndex((s) => s.side === side && (!close() || s.index === index))
    const last = close() ? here === list.length - 1 : side === 'b' || (phase === 'fix' && !list.some((s) => s.side === 'b'))
    nextButton.textContent = last ? { write: 'I’m done', fix: 'Check again', check: 'Finished checking', done: '' }[phase] : close() ? 'Next' : 'Turn over'
    previousButton.hidden = close() ? here <= 0 : side === 'a'
    $('#coach').textContent = {
      write: close() ? `Question ${here + 1} of ${list.length}` : subject.coach.write,
      check: subject.coach.check,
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
    const advice = advise(attempt, block.minutes)
    const following = subject.course.nextSheet(ref)
    const seconds = Math.round(attempt.ms / 1000)
    const nextLink = following ? `<a class="button ${advice === 'again' ? 'quiet' : 'primary'}" data-go href="?sheet=${sheetId(following)}">Next sheet</a>` : ''
    panel.innerHTML = `
      <div><h2>${{ next: 'Ready for the next sheet', again: 'Do this sheet again', choose: 'Teacher’s choice' }[advice]}</h2>
      <p><b>${attempt.right} of ${attempt.total}</b> right first time${block.minutes ? ` · <b>${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}</b> · goal ${block.minutes.join('–')} min` : ''}</p></div>
      <div class="steps"><button class="button ${advice === 'again' || !following ? 'primary' : 'quiet'}" id="again">Do it again</button>${nextLink}</div>`
    panel.querySelector('#again')!.addEventListener('click', () => {
      work = newWork(subject.generator, work.history)
      histories = { a: createHistory([], 60), b: createHistory([], 60) }
      persist()
      moveTo({ side: 'a', index: 0 })
    })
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
    if (work.phase !== 'check' || question === undefined) return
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
  $('#zoom').addEventListener('click', () => { zoomed = !zoomed; syncUrl(false); draw() })

  const blanks = (): Step[] => steps().filter((s) => !subject.finished(cells[s.side][s.index]!, work.ink[s.side]))

  function sendToCheck(): void {
    stopClock()
    work = { ...work, phase: 'check', wrong: blanks().map((s) => questionKey(s.side, s.index)) }
    log('ready to check', { sheet: id, ms: work.ms, unfinished: work.wrong.length })
    persist()
    moveTo({ side: 'a', index: 0 })
  }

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
    } else if (side === 'a' && list.some((s) => s.side === 'b')) {
      return moveTo(list.find((s) => s.side === 'b')!)
    }
    if (work.phase === 'check') {
      work = finishCheck(work, total)
      log('checked', { sheet: id, phase: work.phase, first: work.first, wrong: work.wrong })
      persist()
      return moveTo(work.phase === 'fix' ? steps()[0]! : { side: 'a', index: 0 })
    }
    const empty = blanks().length
    if (!empty) return sendToCheck()
    $('#blank-title').textContent = subject.unfinished(empty)
    dialog.returnValue = ''
    dialog.showModal()
  })
  previousButton.addEventListener('click', () => {
    if (!close()) return moveTo({ side: 'a', index: 0 })
    const list = steps()
    const before = list[list.findIndex((s) => s.side === side && s.index === index) - 1]
    if (before) moveTo(before)
  })

  const onKey = (event: KeyboardEvent) => {
    if (dialog.open) return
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
