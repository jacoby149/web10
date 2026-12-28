import type { SheetRef, Side } from '../../sheets/course.ts'
import { sheetId } from '../../sheets/course.ts'
import { BOTTOM, LEFT, WIDTH, drawFrame, rect, round, text, type Cell as SheetCell, type Rect } from '../../sheets/frame.ts'
import { GENERATOR_VERSION, answers, problemsFor, type Problem } from './generate.ts'
import { setOf } from './program.ts'

export interface AnswerBox extends Rect { answer: number }
export interface Cell extends SheetCell { problem: Problem; boxes: AnswerBox[]; scale: number; at: SumColumns }

/** Horizontal positions inside a sum, before scaling. */
interface SumColumns { a: number; op: number; b: number; equals: number; box: number; boxWidth: number }

const DIGIT = 6.6

/** Closes the gap after a one-digit second number, but lines up every sum on the side. */
function sumColumns(problems: Problem[]): SumColumns {
  const digits = Math.max(...problems.map((p) => (p.kind === 'sum' ? String(p.b).length : 1)))
  const b = 40.5 + DIGIT * digits
  return { a: 32, op: 36.5, b, equals: b + 4.5, box: b + 9, boxWidth: digits === 1 ? 26 : 22 }
}

const hasExample = (ref: SheetRef, side: Side) => {
  const set = setOf(ref)!
  return Boolean(set.example) && ref.sheet === 1 && side === 'p1'
}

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
      return { x, y, w, h, problem, boxes, scale: 1, at, contentX: x + 7, contentRight: x + w }
    }
    const scale = columns === 1 ? 1.35 : 1
    const boxHeight = Math.min(26 * scale, h - 7)
    const box = { x: x + at.box * scale, y: y + (h - boxHeight) / 2 + 2, w: at.boxWidth * scale, h: boxHeight, answer: answers(problem)[0]! }
    return { x, y, w, h, problem, boxes: [box], scale, at, contentX: x + (at.a - DIGIT * String(problem.a).length - 4) * scale }
  })
}

const runSlot = (x: number, y: number, h: number, slot: number): Rect => ({ x: x + 10 + slot * 33, y: y + (h - 26) / 2 + 2, w: 30, h: 26 })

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
  const { op, a, b } = setOf(ref)!.example!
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

export const pageCode = (ref: SheetRef, side: Side) => `W10MATH/${GENERATOR_VERSION}/${sheetId(ref)}${side}`

function instruction(problems: Problem[]): string {
  const ops = new Set(problems.map((p) => (p.kind === 'sum' ? p.op : null)))
  if (ops.has(null)) return 'Write the missing numbers.'
  return ops.size > 1 ? 'Add or take away. Look at each sign.' : ops.has('+') ? 'Add.' : 'Take away.'
}

/** The page's contents, shared by the screen, the printer and the answer key. */
export function drawPage(ref: SheetRef, side: Side, options: { filled?: boolean } = {}): string {
  const set = setOf(ref)!
  const cells = layout(ref, side)
  const example = hasExample(ref, side)
  return drawFrame({
    ref, side, timed: true,
    title: `${set.name}, ${set.detail}`,
    instruction: instruction(cells.map((cell) => cell.problem)),
    code: pageCode(ref, side),
  }) + (example ? drawExample(ref) : '')
    + cells.map((cell, i) => drawCell(cell, i, Boolean(options.filled), example && i === 0)).join('')
}
