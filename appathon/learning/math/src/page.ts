import type { SheetRef, Side } from '../../sheets/course.ts'
import { sheetId } from '../../sheets/course.ts'
import { BOTTOM, LEFT, WIDTH, drawFrame, rect, round, text, type Cell as SheetCell, type Rect } from '../../sheets/frame.ts'
import { GENERATOR_VERSION, answers, problemsFor, type Problem } from './generate.ts'
import { setOf, type Example } from './program.ts'
import { BODY, TOP, divisionSteps, hasParts, shapeOf } from './shape.ts'

export interface AnswerBox extends Rect { answer: number; below?: true }
export interface Cell extends SheetCell { problem: Problem; boxes: AnswerBox[]; draw: (ink: Ink) => string }

/** What to fill in: nothing, a gray first answer to trace, the answer key, or a worked example. */
type Ink = '' | 'trace' | 'key' | 'worked'

type Of<K extends Problem['kind']> = Extract<Problem, { kind: K }>

/** Width of one Andika digit, as a share of the type size. */
const DIGIT = 0.58
/** From the middle of a digit down to the line it stands on. */
const DROP = 0.36
const MINUS = '\u2212'
const sign = (op: string) => (op === '-' ? MINUS : op)
const length = (n: number) => String(n).length
const digit = (x: number, middle: number, size: number, value: string | number, kind = '') =>
  text(x, middle + size * DROP, size, value, `class="digits ${kind}" text-anchor="middle"`)

const exampleOf = (ref: SheetRef, side: Side) => (ref.sheet === 1 && side === 'p1' ? setOf(ref)!.example : undefined)
const asProblem = ({ op, a, b, steps }: Example): Problem => {
  if (op === '÷') return steps ? { kind: 'long', a, b } : { kind: a % b ? 'leftover' : 'sum', op, a, b } as Problem
  return steps ? { kind: 'column', op, a, b, carry: false } : { kind: 'sum', op, a, b }
}

// ── One question of each kind. Each returns its answer boxes and how to draw itself. ──

type Drawn = Pick<Cell, 'boxes' | 'draw'>

function run({ numbers, blanks }: Of<'run'>, at: Rect): Drawn {
  const slot = (n: number): Rect => ({ x: at.x + 10 + n * 33, y: at.y + (at.h - 26) / 2 + 1, w: 30, h: Math.min(26, at.h - 5) })
  const boxes = blanks.map((n) => ({ ...slot(n), answer: numbers[n]! }))
  return {
    boxes,
    draw: (ink) => numbers.map((n, i) => {
      const r = slot(i)
      const blank = blanks.includes(i)
      return rect(r, `rx="4" class="${blank ? 'answer-box' : 'given'}"`) + (blank && !ink ? '' : digit(r.x + r.w / 2, r.y + r.h / 2, 13, n, blank ? ink : ''))
    }).join(''),
  }
}

/** The widest numbers on the page, so every equals sign lines up. */
interface LineFit { a: number; b: number; answer: number; leftover: boolean }

function line(problem: Of<'sum'> | Of<'leftover'>, at: Rect, fit: LineFit, large: boolean): Drawn {
  const results = answers(problem)
  const boxWidth = (large ? 32 : fit.leftover ? 17 : fit.answer > 2 ? 26 : 22)
  const boxesWidth = fit.leftover ? boxWidth * 2 + 9 : boxWidth
  // a, op, b and = with a small even gap between them.
  const room = at.w - (large ? 40 : 13) - boxesWidth - 5
  const size = Math.min(large ? 18 : 13.5, room / ((fit.a + fit.b + 2) * DIGIT + 1.05))
  const unit = size * DIGIT
  const gap = size * 0.35
  const boxX = at.x + (large ? 36 + (fit.a + fit.b + 2) * unit + gap * 3 : at.w - 6 - boxesWidth)
  const boxHeight = Math.min(large ? 34 : 24, at.h - 6)
  const y = at.y + (at.h - boxHeight) / 2 + 1
  const middle = y + boxHeight / 2
  const boxes = results.map((answer, i) => ({ x: boxX + i * (boxWidth + 9), y, w: boxWidth, h: boxHeight, answer }))
  const equals = boxX - 2.5 - unit / 2
  const bRight = equals - unit / 2 - gap
  const op = bRight - length(problem.b) * unit - gap - unit / 2
  const right = (x: number, n: number) => text(x, middle + size * DROP, round(size), n, 'class="digits" text-anchor="end"')
  return {
    boxes,
    draw: (ink) => right(op - unit / 2 - gap, problem.a) + digit(op, middle, round(size), sign(problem.kind === 'sum' ? problem.op : '÷'))
      + right(bRight, problem.b) + digit(equals, middle, round(size), '=')
      + (fit.leftover ? digit(boxX + boxWidth + 4.5, middle, 8, 'R') : '')
      + boxes.map((box) => rect(box, 'rx="3" class="answer-box"') + (ink ? digit(box.x + box.w / 2, middle, Math.min(size, 13), box.answer, ink) : '')).join(''),
  }
}

/** Writes a number one digit to a column, ending at `place` columns from the right. */
const spread = (n: number | string, right: number, column: number, middle: number, size: number, kind = '', place = 0) =>
  [...String(n)].reverse().map((d, i) => digit(right - (i + place + 0.5) * column, middle, size, d, kind)).join('')

/** Columns an answer may need, whether or not this one does, so the box gives nothing away. */
const answerColumns = ({ op, a, b }: Of<'column'>) =>
  op === '+' ? Math.max(length(a), length(b)) + 1 : op === '-' ? length(a) : length(a) + length(b)
const columnsOf = (p: Of<'column'>) => Math.max(answerColumns(p), Math.max(length(p.a), length(p.b)) + 1)

function column(problem: Of<'column'>, at: Rect, widest: number, marks: Example['marks'] = []): Drawn {
  const { op, a, b, carry } = problem
  const parts = hasParts(problem)
  const col = parts ? 12 : 11.5
  const size = 14
  const row = 13.5
  const boxHeight = Math.min(23, 18 + Math.max(0, at.h - (parts ? 76 : 58)) / 3)
  // Space above for carried digits. Sums with parts carry in their heads.
  const lead = parts ? 1 : 8
  const tall = lead + row * 2 + (parts ? 27 : 0) + 3 + boxHeight
  const right = at.x + 6 + (at.w - 6 + widest * col) / 2
  const top = at.y + Math.max(1, (at.h - tall) / 2)
  const first = top + lead + row / 2
  const second = first + row
  const under = second + row / 2 + 1
  const cols = answerColumns(problem)
  const box: AnswerBox = { x: right - cols * col - 1, y: under + (parts ? 28 : 1.5), w: cols * col + 2, h: boxHeight, answer: answers(problem)[0]!, below: true }
  const wide = Math.max(length(a), length(b)) + 1
  const rule = (y: number, columns = wide) => `<path d="M${round(right - columns * col)} ${round(y)}H${round(right)}" class="sum-line"/>`
  return {
    boxes: [box],
    draw: (ink) => {
      let out = spread(a, right, col, first, size) + spread(b, right, col, second, size)
        + digit(right - (wide - 0.5) * col, second, size, sign(op))
      if (carry) {
        for (let place = 1; place < length(a); place++) out += rect({ x: right - (place + 0.5) * col - 3.5, y: top, w: 7, h: 7 }, 'rx="1.5" class="carry-box"')
      }
      for (const { place, text: value, crossed } of marks) {
        const x = right - (place + 0.5) * col
        out += digit(x, top + 3.4, 7.5, value, 'worked')
        if (crossed) out += `<path d="M${round(x - 4)} ${round(first + 5)}L${round(x + 4)} ${round(first - 5)}" class="cross-out"/>`
      }
      out += rule(under)
      if (parts) {
        out += rule(under + 26.5, cols)
        if (ink) {
          out += spread(a * (b % 10), right, col, under + 7.5, 12, ink)
            + spread(a * Math.floor(b / 10) * 10, right, col, under + 19.5, 12, ink)
        }
      }
      return out + rect(box, 'rx="3" class="answer-box"') + (ink ? spread(box.answer, right, col, box.y + box.h / 2, size, ink) : '')
    },
  }
}

/** Each product and each new number to divide, with the dividend digit it ends under. */
export function workings(a: number, b: number): Array<{ value: number; end: number; minus: boolean }> {
  const out: Array<{ value: number; end: number; minus: boolean }> = []
  let left = 0
  ;[...String(a)].forEach((d, end) => {
    left = left * 10 + Number(d)
    const times = Math.floor(left / b)
    if (!times) return
    if (out.length) out.push({ value: left, end, minus: false })
    out.push({ value: times * b, end, minus: true })
    left -= times * b
  })
  return [...out, { value: left, end: length(a) - 1, minus: false }]
}

function long({ a, b }: Of<'long'>, at: Rect): Drawn {
  const col = 11.5
  const size = 14
  const steps = divisionSteps(a, b)
  const slack = Math.max(0, at.h - (32 + 22 * steps))
  const boxHeight = Math.min(20, 16 + slack / 6)
  const lineHeight = Math.min(13, (at.h - boxHeight - 18) / workings(a, b).length)
  const bracket = at.x + 22
  const right = bracket + 2.5 + length(a) * col
  const top = at.y + 2
  const middle = top + boxHeight + 8.5
  const [quotient, remainder] = answers({ kind: 'long', a, b })
  const boxes: AnswerBox[] = [{ x: bracket + 1.5, y: top, w: length(a) * col + 2, h: boxHeight, answer: quotient! }]
  if (remainder !== undefined) boxes.push({ x: right + 11, y: top, w: 17, h: boxHeight, answer: remainder })
  return {
    boxes,
    draw: (ink) => {
      const bar = top + boxHeight + 1.2
      let out = text(bracket - 3.5, middle + size * DROP, size, b, 'class="digits" text-anchor="end"')
        + spread(a, right, col, middle, size)
        + `<path d="M${bracket - 1.5} ${round(middle + 7.5)}Q${bracket + 2.2} ${round(middle)} ${bracket - 0.5} ${round(bar)}H${round(right + 1)}" class="sum-line"/>`
        + boxes.map((box) => rect(box, 'rx="3" class="answer-box"')).join('')
      if (boxes[1]) out += digit(boxes[1].x - 4.2, top + boxHeight / 2, 8, 'R')
      if (!ink) return out
      out += spread(quotient!, right, col, top + boxHeight / 2, 13, ink)
      if (boxes[1]) out += digit(boxes[1].x + 8.5, top + boxHeight / 2, 12, remainder!, ink)
      workings(a, b).forEach(({ value, end, minus }, i) => {
        const y = middle + 7 + lineHeight * (i + 0.5)
        const place = length(a) - 1 - end
        out += spread(value, right, col, y, Math.min(12, lineHeight), ink, place)
        if (minus) {
          const from = right - (place + length(value)) * col
          out += digit(from - 3, y, 9, MINUS, ink) + `<path d="M${round(from)} ${round(y + lineHeight / 2)}H${round(right - place * col)}" class="work-line"/>`
        }
      })
      return out
    },
  }
}

// ── The page ──

/** Neighbours of the same kind share a band, so a test can mix kinds on one side. */
function bands(problems: Problem[]): Problem[][] {
  const out: Problem[][] = []
  for (const problem of problems) {
    const last = out.at(-1)
    if (last && shapeOf(last[0]!).name === shapeOf(problem).name) last.push(problem)
    else out.push([problem])
  }
  return out
}

function placed(problem: Problem, at: Rect, group: Problem[], large: boolean): Drawn {
  if (problem.kind === 'run') return run(problem, at)
  if (problem.kind === 'long') return long(problem, at)
  if (problem.kind === 'column') return column(problem, at, Math.max(...group.map((p) => (p.kind === 'column' ? columnsOf(p) : 0))))
  const sums = group.filter((p) => p.kind === 'sum' || p.kind === 'leftover')
  const fit: LineFit = {
    a: Math.max(...sums.map((p) => length(p.a))),
    b: Math.max(...sums.map((p) => length(p.b))),
    answer: Math.max(...sums.map((p) => length(answers(p)[0]!))),
    leftover: problem.kind === 'leftover',
  }
  return line(problem, at, fit, large)
}

export function layout(ref: SheetRef, side: Side): Cell[] {
  const problems = problemsFor(ref, side)
  const example = exampleOf(ref, side)
  const start = TOP + (example ? shapeOf(asProblem(example)).example : 0)
  const groups = bands(problems).map((group) => {
    const shape = shapeOf(group[0]!)
    // A few sums on one line can be large, one to a row.
    const large = shape.name === 'line' && problems.length <= 6
    const across = large ? 1 : shape.across
    const rows = Math.ceil(group.length / across)
    // Questions fill down each column. Long ones go across, so a row shares its height.
    const talls = Array.from({ length: rows }, (_, row) => Math.max(...group.filter((_, i) => (shape.name === 'long' ? Math.floor(i / across) : i % rows) === row).map((p) => shapeOf(p).tall)))
    return { group, shape, across, rows, talls, large }
  })
  const stretch = (BOTTOM - start) / groups.flatMap((g) => g.talls).reduce((sum, tall) => sum + tall, 0)
  let y = start
  return groups.flatMap(({ group, shape, across, rows, talls, large }) => {
    const tops = talls.map((tall) => { const top = y; y += tall * stretch; return top })
    const w = WIDTH / across
    return group.map((problem, i): Cell => {
      const [row, col] = shape.name === 'long' ? [Math.floor(i / across), i % across] : [i % rows, Math.floor(i / rows)]
      const at = { x: LEFT + col * w, y: tops[row]!, w, h: talls[row]! * stretch }
      const drawn = placed(problem, at, group, large)
      return { ...at, problem, ...drawn, contentX: at.x + (shape.name === 'run' ? 7 : 5), ...(shape.name === 'line' ? {} : { contentRight: at.x + w }) }
    })
  })
}

/** Rows of dots: `a` groups of `b`, or what is left when the last group is short. */
function drawGroups(groups: number, each: number, spare: number): string {
  const pitch = Math.min(8, 58 / each)
  const row = spare ? 8 : 10
  const left = spare ? 101 : 92
  const top = TOP + 19 - ((groups + (spare ? 1 : 0)) * row) / 2
  const dots = (count: number, y: number) => Array.from({ length: count }, (_, i) =>
    `<circle cx="${round(left + (i + 0.5) * pitch)}" cy="${round(y)}" r="${round(pitch * 0.32)}" class="dot"/>`).join('')
  let out = ''
  for (let g = 0; g < groups; g++) {
    const y = top + (g + 0.5) * row
    out += rect({ x: left - 1.5, y: y - row / 2 + 0.8, w: each * pitch + 3, h: row - 1.6 }, `rx="${row / 2 - 0.8}" class="group"`) + dots(each, y)
  }
  if (spare) out += dots(spare, top + (groups + 0.5) * row)
  const x = left + each * pitch + 6
  return out + text(x, TOP + (spare ? 17 : 20.5), 5, `${groups} groups of ${each}`, 'class="note"')
    + (spare ? text(x, TOP + 25, 5, `${spare} left over`, 'class="note"') : '')
}

function drawHops(op: Op, a: number, b: number, end: number): string {
  const low = Math.min(a, end)
  const step = Math.min(15, 92 / (b + 1))
  const y = TOP + 27
  const at = (n: number) => 91 + (n - low) * step + step / 2
  let out = ''
  for (let n = low; n <= low + b; n++) {
    out += `<circle cx="${round(at(n))}" cy="${y}" r="${round(Math.min(5, step * 0.42))}" class="${n === end ? 'stop end' : 'stop'}"/>`
      + digit(at(n), y, Math.min(5.4, step * 0.56), n, n === end ? 'stop-number end' : 'stop-number')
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

type Op = Example['op']

function drawExample(example: Example): string {
  const { op, a, b, steps, marks } = example
  const problem = asProblem(example)
  const height = shapeOf(problem).example - 6
  const panel = rect({ x: LEFT, y: TOP, w: WIDTH, h: height }, 'rx="5" class="example"')
  if (steps) {
    const at = { x: LEFT + 1, y: TOP + 2, w: problem.kind === 'long' ? 88 : 70, h: height - 4 }
    const drawn = problem.kind === 'long' ? long(problem, at) : problem.kind === 'column' ? column(problem, at, columnsOf(problem), marks) : null
    const gap = 9
    const first = TOP + height / 2 - ((steps.length - 1) * gap) / 2 + 2
    return panel + drawn!.draw('worked') + steps.map((step, i) => text(problem.kind === 'long' ? 102 : 90, first + i * gap, 5.6, step, 'class="note"')).join('')
  }
  const [end, spare] = answers(problem)
  const equation = `${a} ${sign(op)} ${b} = ${end}${spare ? ` R ${spare}` : ''}`
  return panel + text(LEFT + 7, TOP + 19 + 12.5 * DROP, equation.length > 11 ? 11 : 12.5, equation, 'class="digits"')
    + (op === '+' || op === '-' ? drawHops(op, a, b, end!) : drawGroups(op === '×' ? a : end!, b, spare ?? 0))
}

export const pageCode = (ref: SheetRef, side: Side) => `W10MATH/${GENERATOR_VERSION}/${sheetId(ref)}${side}`

const TELL: Record<string, string> = { '+': 'Add.', '-': 'Take away.', '×': 'Multiply.', '÷': 'Divide.' }

function instruction(problems: Problem[]): string {
  const ops = new Set(problems.map((p) => (p.kind === 'run' ? '' : p.kind === 'long' || p.kind === 'leftover' ? '÷' : p.op)))
  if (ops.size > 1) return ops.has('') ? 'Write what is missing.' : 'Look at each sign first.'
  return TELL[[...ops][0]!] ?? 'Write the missing numbers.'
}

/** The page's contents, shared by the screen, the printer and the answer key. */
export function drawPage(ref: SheetRef, side: Side, options: { filled?: boolean } = {}): string {
  const set = setOf(ref)!
  const cells = layout(ref, side)
  const example = exampleOf(ref, side)
  return drawFrame({
    ref, side, timed: true,
    title: `${set.name}, ${set.detail}`,
    instruction: instruction(cells.map((cell) => cell.problem)),
    code: pageCode(ref, side),
  }) + (example ? drawExample(example) : '')
    + cells.map((cell, i) => {
      const number = cell.problem.kind === 'column' || cell.problem.kind === 'long' ? cell.y + 8 : cell.boxes[0]!.y + cell.boxes[0]!.h / 2 + 1.8
      return text(cell.x, number, 5, i + 1, 'class="label"') + cell.draw(options.filled ? 'key' : example && i === 0 ? 'trace' : '')
    }).join('')
}
