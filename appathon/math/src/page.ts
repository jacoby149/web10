import qrcode from 'qrcode-generator'
import { GENERATOR_VERSION, answers, problemsFor, type Problem, type Side } from './generate.ts'
import { blockOf, sheetId, type SheetRef } from './program.ts'

/** One unit is one printed millimetre. The page fits inside both Letter and A4. */
export const PAGE = { width: 196, height: 264 }

export interface Rect { x: number; y: number; w: number; h: number }
export interface AnswerBox extends Rect { answer: number }
export interface Cell extends Rect { problem: Problem; boxes: AnswerBox[]; scale: number; at: SumColumns; contentX: number }

/** Horizontal positions inside a sum, before scaling. */
interface SumColumns { a: number; op: number; b: number; equals: number; box: number; boxWidth: number }

const DIGIT = 6.6

/** Closes the gap after a one-digit second number, but lines up every sum on the side. */
function sumColumns(problems: Problem[]): SumColumns {
  const digits = Math.max(...problems.map((p) => (p.kind === 'sum' ? String(p.b).length : 1)))
  const b = 40.5 + DIGIT * digits
  return { a: 32, op: 36.5, b, equals: b + 4.5, box: b + 9, boxWidth: digits === 1 ? 26 : 22 }
}

const LEFT = 10
const WIDTH = PAGE.width - LEFT * 2
const BOTTOM = 256

const hasExample = (ref: SheetRef, side: Side) => {
  const block = blockOf(ref)!
  return Boolean(block.example) && ref.sheet === block.first && side === 'a'
}

/** Where every answer goes. Handwriting, checking and later photo grading all use these boxes. */
export function layout(ref: SheetRef, side: Side): Cell[] {
  const problems = problemsFor(ref, side)
  const top = hasExample(ref, side) ? 82 : 38
  const columns = problems[0]!.kind === 'sum' && problems.length > 6 ? 2 : 1
  const rows = Math.ceil(problems.length / columns)
  const h = (BOTTOM - top) / rows
  const w = WIDTH / columns
  const at = sumColumns(problems)
  return problems.map((problem, i) => {
    const x = LEFT + Math.floor(i / rows) * w
    const y = top + (i % rows) * h
    if (problem.kind === 'run') {
      const boxes = problem.blanks.map((slot) => ({ ...runSlot(x, y, h, slot), answer: problem.numbers[slot]! }))
      return { x, y, w, h, problem, boxes, scale: 1, at, contentX: x + 7 }
    }
    const scale = columns === 1 ? 1.35 : 1
    const boxHeight = Math.min(20 * scale, h - 7)
    const box = { x: x + at.box * scale, y: y + (h - boxHeight) / 2 + 2, w: at.boxWidth * scale, h: boxHeight, answer: answers(problem)[0]! }
    return { x, y, w, h, problem, boxes: [box], scale, at, contentX: x + (at.a - DIGIT * String(problem.a).length - 4) * scale }
  })
}

const runSlot = (x: number, y: number, h: number, slot: number): Rect => ({ x: x + 10 + slot * 33, y: y + (h - 20) / 2 + 2, w: 30, h: 20 })

const text = (x: number, y: number, size: number, value: string | number, extra = '') =>
  `<text x="${round(x)}" y="${round(y)}" font-size="${size}" ${extra}>${value}</text>`
const rect = ({ x, y, w, h }: Rect, extra: string) =>
  `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" ${extra}/>`
const round = (n: number) => Math.round(n * 100) / 100

const MINUS = '\u2212'
const sign = (op: string) => (op === '-' ? MINUS : op)

function drawCell(cell: Cell, index: number, filled: boolean, trace: boolean): string {
  const { problem, x, y, h, boxes, scale, at } = cell
  const middle = boxes[0]!.y + boxes[0]!.h / 2
  const size = 11 * scale
  const baseline = middle + size * 0.35
  let out = text(x, middle + 1.4, 4, index + 1, 'class="label"')
  if (problem.kind === 'sum') {
    out += text(x + at.a * scale, baseline, size, problem.a, 'class="digits" text-anchor="end"')
      + text(x + at.op * scale, baseline, size, sign(problem.op), 'class="digits" text-anchor="middle"')
      + text(x + at.b * scale, baseline, size, problem.b, 'class="digits" text-anchor="end"')
      + text(x + at.equals * scale, baseline, size, '=', 'class="digits" text-anchor="middle"')
  } else {
    problem.numbers.forEach((n, slot) => {
      if (problem.blanks.includes(slot)) return
      const r = runSlot(x, y, h, slot)
      out += rect(r, 'rx="4" class="given"') + text(r.x + r.w / 2, baseline, size, n, 'class="digits" text-anchor="middle"')
    })
  }
  for (const box of boxes) {
    out += rect(box, 'rx="3" class="answer-box"')
    if (filled || trace) out += text(box.x + box.w / 2, baseline, size, box.answer, `class="digits ${filled ? 'key' : 'trace'}" text-anchor="middle"`)
  }
  return out
}

function drawExample(ref: SheetRef): string {
  const { op, a, b } = blockOf(ref)!.example!
  const end = op === '+' ? a + b : a - b
  const low = Math.min(a, end)
  const count = b + 1
  const step = Math.min(15, 104 / count)
  const left = 80
  const y = 66
  const at = (n: number) => left + (n - low) * step + step / 2
  let out = rect({ x: LEFT, y: 38, w: WIDTH, h: 38 }, 'rx="5" class="example"')
    + text(LEFT + 6, 46, 4.2, 'Look', 'class="label"')
    + text(LEFT + 6, 63, 11, `${a} ${sign(op)} ${b} = ${end}`, 'class="digits"')
  for (let n = low; n <= low + b; n++) {
    out += `<circle cx="${round(at(n))}" cy="${y}" r="${round(Math.min(5, step * 0.42))}" class="${n === end ? 'stop end' : 'stop'}"/>`
      + text(at(n), y + 1.6, Math.min(4.6, step * 0.5), n, `class="${n === end ? 'stop-number end' : 'stop-number'}" text-anchor="middle"`)
  }
  for (let i = 0; i < b; i++) {
    const from = at(op === '+' ? a + i : a - i)
    const to = at(op === '+' ? a + i + 1 : a - i - 1)
    const dir = Math.sign(to - from)
    const tip = to - dir * 0.8
    out += `<path d="M${round(from)} ${y - 6}Q${round((from + to) / 2)} ${y - 15} ${round(tip)} ${y - 6.6}" class="hop"/>`
      + `<path d="M${round(tip - dir * 2.4)} ${y - 7.6}L${round(tip)} ${y - 6.4}L${round(tip + dir * 0.4)} ${y - 9.2}" class="hop"/>`
  }
  return out
}

/** What a scanner needs to know which page it is looking at. */
export const pageCode = (ref: SheetRef, side: Side) => `W10MATH/${GENERATOR_VERSION}/${sheetId(ref)}${side}`

function drawQr(value: string, x: number, y: number, size: number): string {
  const code = qrcode(0, 'M')
  code.addData(value)
  code.make()
  const count = code.getModuleCount()
  const unit = size / count
  let path = ''
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) path += `M${round(x + col * unit)} ${round(y + row * unit)}h${round(unit)}v${round(unit)}h-${round(unit)}z`
    }
  }
  return `<path d="${path}" class="solid"/>`
}

const instruction = (problem: Problem) =>
  problem.kind === 'run' ? 'Write the missing numbers.' : problem.op === '+' ? 'Add.' : 'Take away.'

/** The page's contents, shared by the screen, the printer and the answer key. */
export function drawPage(ref: SheetRef, side: Side, options: { filled?: boolean } = {}): string {
  const block = blockOf(ref)!
  const cells = layout(ref, side)
  const example = hasExample(ref, side)
  const corners = [[0, 0], [PAGE.width - 5, 0], [0, PAGE.height - 5], [PAGE.width - 5, PAGE.height - 5]]
    .map(([x, y]) => rect({ x: x!, y: y!, w: 5, h: 5 }, 'class="solid"')).join('')
  const line = (x: number, label: string, width: number) =>
    text(x, 20, 3.6, label, 'class="label"') + `<path d="M${x + label.length * 2.1 + 2} 20.6h${width}" class="line"/>`
  return `<rect width="${PAGE.width}" height="${PAGE.height}" class="paper"/>${corners}`
    + text(LEFT, 11, 7, `${sheetId(ref)}${side}`, 'class="digits"')
    + text(LEFT + 32, 11, 4.6, `${block.name}, ${block.detail}`, 'class="title"')
    + line(LEFT, 'Name', 52) + line(74, 'Start', 26) + line(114, 'Finish', 26)
    + drawQr(pageCode(ref, side), 166, 2, 20)
    + text(LEFT, 32, 5.4, instruction(cells[0]!.problem), 'class="title"')
    + (example ? drawExample(ref) : '')
    + cells.map((cell, i) => drawCell(cell, i, Boolean(options.filled), example && i === 0)).join('')
}
