/** Our own mastery-learning math sequence: named units of sets, each sized to its skill. */

import { makeCourse, type Minutes, type SetInfo, type Stage, type UnitInfo } from '../../sheets/course.ts'

export type Op = '+' | '-' | '×' | '÷'

/** Which sums a column set may ask. Ranges are inclusive. */
export interface ColumnSpec {
  op: '+' | '-' | '×'
  a: [number, number]
  b: [number, number]
  /** How many times a ten, hundred or thousand is carried or borrowed. */
  carries?: [number, number]
  answer?: [number, number]
  /** The top number has a zero that must be borrowed across. */
  acrossZero?: true
  /** Multiply by whole tens only. */
  tens?: true
}

export interface LongSpec {
  a: [number, number]
  b: [number, number]
  remainder: boolean
  /** Every digit divides evenly by itself, so nothing is left to bring along. */
  clean?: true
  /** The answer has a zero in the middle or at the end. */
  zero?: true
  /** Divide by whole tens only. */
  tens?: true
}

export type Rule =
  /** Five numbers in a row with some missing. `prev` is how far the student has already been. */
  | { kind: 'run'; max: number; prev: number; blanks: [number, number] }
  /** The second number stays fixed while the first one grows. For ÷, `max` limits the answer. */
  | { kind: 'fixed'; op: Op; sets: Array<{ b: number; max: number }>; prev: number }
  /** Any pair whose total (adding) or first number (subtracting) is within `max`. */
  | { kind: 'within'; op: Op; max: number; prev: number; maxB: number }
  /** Counting in steps of the same size. */
  | { kind: 'skip'; steps: number[] }
  /** Small divisions with something left over. */
  | { kind: 'leftover'; b: [number, number] }
  | { kind: 'column'; specs: ColumnSpec[] }
  | { kind: 'long'; specs: LongSpec[] }
  /** One question from each listed set, for the front and the back. */
  | { kind: 'test'; pages: [string[], string[]] }

export interface Example {
  op: Op
  a: number
  b: number
  /** What to do, in order. Only for columns and long division, which are drawn worked out. */
  steps?: string[]
  /** Small digits above the top number, counted from the right. `crossed` strikes the digit below. */
  marks?: Array<{ place: number; text: string; crossed?: true }>
}

export interface MathSet extends SetInfo {
  rule: Rule
  perSide: number
  /** Worked example at the top of the first sheet. */
  example?: Example
}

export type MathUnit = UnitInfo<MathSet>

type Draft = Omit<MathSet, 'unit' | 'code' | 'minutes' | 'test'> & { minutes?: Minutes }

/** Our own starting pace estimate from the number of questions on both sides. */
function goalMinutes(perSide: number, kind: Rule['kind'], review = false): Minutes {
  const questions = perSide * 2
  const fastSec = kind === 'run' || kind === 'skip' ? 6 : review ? 6 : 5
  const slowSec = kind === 'run' || kind === 'skip' ? 14 : review ? 12 : 10
  const half = (sec: number) => Math.max(1, Math.round((questions * sec) / 30) / 2)
  return [half(fastSec), Math.max(half(fastSec) + 1, half(slowSec))]
}

const run = (max: number, prev: number, blanks: [number, number], sheets: number, perSide = 6, name = `Numbers to ${max}`): Draft => ({
  name, detail: blanks[1] > 3 ? 'mostly missing' : 'fill the gaps', sheets, perSide,
  rule: { kind: 'run', max, prev, blanks },
})

const WORD: Record<Op, string> = { '+': 'Plus', '-': 'Minus', '×': 'Times', '÷': 'Divide by' }

const fixed = (op: Op, b: number, max: number, sheets: number, prev = 0, perSide = 10): Draft => ({
  name: `${WORD[op]} ${b}`, detail: op === '×' || op === '÷' ? `up to ${op === '×' ? `${max} × ${b}` : `${max * b} ÷ ${b}`}` : `up to ${max}`, sheets, perSide,
  rule: { kind: 'fixed', op, sets: [{ b, max }], prev },
  ...(prev ? {} : { example: { op, a: op === '-' ? b + 3 : op === '÷' ? b * 3 : 3, b } }),
})

const mixed = (op: Op, from: number, to: number, max: number, sheets: number, name = `Mix: ${WORD[op].toLowerCase()} ${from} to ${to}`, perSide = 10): Draft => ({
  name, detail: op === '×' || op === '÷' ? 'any order' : `up to ${max}`, sheets, perSide,
  rule: { kind: 'fixed', op, prev: 0, sets: Array.from({ length: to - from + 1 }, (_, i) => ({ b: from + i, max })) },
})

const within = (op: Op, max: number, prev: number, maxB: number, sheets: number, review = false): Draft => ({
  name: op === '+' ? `Totals to ${max}` : `From up to ${max}`,
  detail: review ? 'everything so far' : prev ? 'a little bigger' : 'any pair',
  sheets, perSide: 10,
  rule: { kind: 'within', op, max, prev, maxB },
  minutes: goalMinutes(10, 'within', review),
})

/** Our own pace for work that takes several steps, in seconds a question. */
const pace = (perSide: number, [fast, slow]: Minutes): Minutes =>
  [fast, slow].map((sec) => Math.max(1, Math.round((perSide * 2 * sec) / 30) / 2)) as Minutes

const column = (name: string, detail: string, sheets: number, perSide: number, seconds: Minutes, specs: ColumnSpec[], example?: Example): Draft => ({
  name, detail, sheets, perSide, minutes: pace(perSide, seconds), rule: { kind: 'column', specs }, ...(example ? { example } : {}),
})
const long = (name: string, detail: string, sheets: number, perSide: number, seconds: Minutes, specs: LongSpec[], example?: Example): Draft => ({
  name, detail, sheets, perSide, minutes: pace(perSide, seconds), rule: { kind: 'long', specs }, ...(example ? { example } : {}),
})
const skip = (steps: number[], sheets: number): Draft => ({
  name: `Count by ${steps[0]} to ${steps.at(-1)}`, detail: 'fill the gaps', sheets, perSide: 6, rule: { kind: 'skip', steps },
})
const leftover = (to: number, sheets: number, example?: Example): Draft => ({
  name: 'With some left over', detail: `divide by 2 to ${to}`, sheets, perSide: 12, minutes: pace(12, [8, 18]), rule: { kind: 'leftover', b: [2, to] }, ...(example ? { example } : {}),
})

const TWO: [number, number] = [11, 99]
const THREE: [number, number] = [101, 999]
const ONE: [number, number] = [2, 9]

const halves = (codes: string[]): [string[], string[]] => {
  const middle = Math.ceil(codes.length / 2)
  return [codes.slice(0, middle), codes.slice(middle)]
}

const unit = (id: string, name: string, drafts: Draft[], asked?: [number[], number[]]): MathUnit => {
  const sets: MathSet[] = drafts.map((draft, i) => ({
    minutes: draft.minutes ?? goalMinutes(draft.perSide, draft.rule.kind),
    ...draft,
    unit: id,
    code: `${id}.${i + 1}`,
  }))
  const codes = sets.map((s) => s.code)
  // Two questions a set, unless that would crowd the page.
  const pick = (list: number[]) => list.map((n) => codes[n - 1]!)
  const pages: [string[], string[]] = asked ? [pick(asked[0]), pick(asked[1])] : codes.length <= 13 ? [codes, codes] : halves(codes)
  const test: MathSet = {
    unit: id, code: `${id}.T`, name: `${id} unit test`, detail: name, sheets: 1, perSide: pages[0].length, minutes: null,
    rule: { kind: 'test', pages }, test: { kind: 'unit', covers: [id] },
  }
  return { id, name, sets: [...sets, test] }
}

export const UNITS: MathUnit[] = [
  unit('M1', 'Counting & Order', [
    run(20, 0, [1, 2], 8, 4),
    run(50, 20, [2, 2], 14),
    run(75, 50, [2, 3], 12),
    run(100, 75, [2, 3], 14),
    run(100, 0, [3, 4], 10, 6, 'Numbers to 100 (harder)'),
    run(120, 100, [3, 4], 12),
  ]),
  unit('M2', 'First Steps in Adding', [
    fixed('+', 1, 10, 8, 0, 6),
    fixed('+', 1, 20, 10, 10, 6),
    fixed('+', 1, 50, 14, 20, 8),
    fixed('+', 1, 100, 14, 50, 10),
    fixed('+', 1, 500, 12, 100, 10),
    fixed('+', 2, 10, 8, 0, 8),
    fixed('+', 2, 20, 10, 10, 8),
    fixed('+', 2, 40, 12, 20, 10),
    fixed('+', 3, 10, 8, 0, 8),
    fixed('+', 3, 20, 8, 10, 10),
    fixed('+', 3, 30, 6, 20, 10),
    mixed('+', 1, 3, 15, 10),
    mixed('+', 1, 3, 25, 10),
  ]),
  unit('M3', 'Building Addition Fluency', [
    mixed('+', 1, 3, 20, 8, 'Warm-up: +1 to +3'),
    fixed('+', 4, 10, 8),
    fixed('+', 4, 20, 12, 10),
    fixed('+', 5, 10, 8),
    fixed('+', 5, 20, 12, 10),
    mixed('+', 1, 5, 10, 8),
    mixed('+', 1, 5, 15, 12),
    fixed('+', 6, 10, 8),
    fixed('+', 6, 15, 10, 10),
    fixed('+', 7, 10, 8),
    fixed('+', 7, 15, 10, 10),
    mixed('+', 1, 7, 15, 16),
    fixed('+', 8, 10, 8),
    fixed('+', 8, 15, 10, 10),
    fixed('+', 9, 10, 8),
    fixed('+', 9, 15, 10, 10),
    fixed('+', 10, 15, 8),
    mixed('+', 6, 10, 15, 12),
    mixed('+', 1, 10, 15, 16),
    // Crossing ten is the hard part, so totals grow by five at a time.
    within('+', 10, 0, 9, 8),
    within('+', 15, 10, 10, 14),
    within('+', 20, 15, 10, 16),
    within('+', 25, 20, 12, 16),
    within('+', 30, 25, 15, 18),
    within('+', 30, 0, 15, 16, true),
  ]),
  unit('M4', 'Taking Away', [
    fixed('-', 1, 10, 8, 0, 8),
    fixed('-', 2, 12, 10, 0, 8),
    fixed('-', 3, 12, 10, 0, 8),
    mixed('-', 1, 3, 15, 10),
    mixed('-', 1, 5, 15, 12),
    within('-', 10, 0, 9, 10),
    within('-', 12, 10, 10, 10),
    within('-', 14, 12, 10, 12),
    within('-', 16, 14, 10, 12),
    within('-', 20, 16, 10, 14),
    within('-', 20, 0, 10, 12, true),
  ]),
  unit('M5', 'Adding in Columns', [
    column('Two digits + one digit', 'no carrying', 8, 12, [5, 12], [{ op: '+', a: TWO, b: [1, 9], carries: [0, 0] }],
      { op: '+', a: 24, b: 5, steps: ['Start with the ones.', '4 + 5 = 9', 'Then the tens.', 'Bring down the 2.'] }),
    column('Two digits + two digits', 'no carrying', 12, 12, [6, 14], [{ op: '+', a: TWO, b: TWO, carries: [0, 0], answer: [22, 99] }]),
    column('Carry a ten', 'two digits + one digit', 12, 12, [7, 16], [{ op: '+', a: TWO, b: ONE, carries: [1, 1], answer: [20, 99] }],
      { op: '+', a: 37, b: 5, marks: [{ place: 1, text: '1' }], steps: ['7 + 5 = 12', 'Write 2. Carry the 1 ten.', '3 + 1 = 4'] }),
    column('Carry a ten', 'two digits + two digits', 18, 12, [8, 18], [{ op: '+', a: TWO, b: TWO, carries: [1, 1], answer: [30, 99] }],
      { op: '+', a: 38, b: 26, marks: [{ place: 1, text: '1' }], steps: ['8 + 6 = 14', 'Write 4. Carry the 1 ten.', '3 + 2 + 1 = 6'] }),
    column('Carry or not?', 'two digits, look closely', 10, 12, [7, 16], [{ op: '+', a: TWO, b: TWO, answer: [30, 99] }]),
    column('Past one hundred', 'two digits + two digits', 14, 12, [9, 20], [{ op: '+', a: TWO, b: TWO, answer: [100, 198] }],
      { op: '+', a: 67, b: 58, marks: [{ place: 1, text: '1' }], steps: ['7 + 8 = 15', 'Write 5. Carry the 1 ten.', '6 + 5 + 1 = 12', 'Write 12.'] }),
    column('Three digits', 'no carrying', 8, 9, [9, 20], [{ op: '+', a: THREE, b: [101, 888], carries: [0, 0], answer: [202, 999] }]),
    column('Three digits', 'carry once', 14, 9, [11, 24], [{ op: '+', a: THREE, b: THREE, carries: [1, 1], answer: [210, 999] }],
      { op: '+', a: 257, b: 162, marks: [{ place: 2, text: '1' }], steps: ['7 + 2 = 9', '5 + 6 = 11', 'Write 1. Carry the 1 hundred.', '2 + 1 + 1 = 4'] }),
    column('Three digits', 'carry twice', 16, 9, [12, 26], [{ op: '+', a: THREE, b: THREE, carries: [2, 2], answer: [300, 999] }]),
    column('All kinds of adding', 'everything so far', 14, 9, [12, 26], [
      { op: '+', a: TWO, b: TWO }, { op: '+', a: THREE, b: TWO }, { op: '+', a: THREE, b: THREE },
    ]),
  ]),
  unit('M6', 'Taking Away in Columns', [
    column('Two digits − one digit', 'no borrowing', 8, 12, [5, 12], [{ op: '-', a: TWO, b: [1, 9], carries: [0, 0], answer: [10, 98] }],
      { op: '-', a: 28, b: 5, steps: ['Start with the ones.', '8 − 5 = 3', 'Then the tens.', 'Bring down the 2.'] }),
    column('Two digits − two digits', 'no borrowing', 12, 12, [6, 14], [{ op: '-', a: TWO, b: TWO, carries: [0, 0], answer: [1, 88] }]),
    column('Borrow a ten', 'two digits − one digit', 12, 12, [8, 18], [{ op: '-', a: [20, 98], b: ONE, carries: [1, 1] }],
      { op: '-', a: 42, b: 7, marks: [{ place: 1, text: '3', crossed: true }, { place: 0, text: '12', crossed: true }], steps: ['2 is less than 7.', 'Borrow a ten: 4 becomes 3,', 'and 2 becomes 12.', '12 − 7 = 5. Bring down the 3.'] }),
    column('Borrow a ten', 'two digits − two digits', 18, 12, [9, 20], [{ op: '-', a: [21, 98], b: TWO, carries: [1, 1] }],
      { op: '-', a: 53, b: 28, marks: [{ place: 1, text: '4', crossed: true }, { place: 0, text: '13', crossed: true }], steps: ['3 is less than 8.', 'Borrow a ten: 5 becomes 4,', 'and 3 becomes 13.', '13 − 8 = 5', '4 − 2 = 2'] }),
    column('Borrow or not?', 'two digits, look closely', 12, 12, [8, 18], [{ op: '-', a: TWO, b: TWO, answer: [1, 88], carries: [0, 0] }, { op: '-', a: [21, 98], b: TWO, carries: [1, 1] }]),
    column('Three digits', 'no borrowing', 8, 9, [9, 20], [{ op: '-', a: THREE, b: THREE, carries: [0, 0], answer: [11, 888] }]),
    column('Three digits', 'borrow once', 14, 9, [12, 26], [{ op: '-', a: THREE, b: THREE, carries: [1, 1], answer: [11, 888] }],
      { op: '-', a: 527, b: 183, marks: [{ place: 2, text: '4', crossed: true }, { place: 1, text: '12', crossed: true }], steps: ['7 − 3 = 4', '2 is less than 8.', 'Borrow a hundred: 5 becomes 4,', 'and 2 becomes 12.', '12 − 8 = 4, then 4 − 1 = 3'] }),
    column('Three digits', 'borrow twice', 14, 9, [14, 30], [{ op: '-', a: [111, 999], b: [12, 899], carries: [2, 2], answer: [11, 888] }]),
    column('Borrow across a zero', 'like 403 − 158', 12, 9, [16, 34], [{ op: '-', a: [200, 908], b: [12, 899], acrossZero: true, answer: [11, 888] }],
      { op: '-', a: 403, b: 158, marks: [{ place: 2, text: '3', crossed: true }, { place: 1, text: '9', crossed: true }, { place: 0, text: '13', crossed: true }], steps: ['3 is less than 8, and there', 'are no tens to borrow.', 'Take 1 from 40 tens: 39 tens.', '3 becomes 13.', '13 − 8, 9 − 5, 3 − 1'] }),
    column('Add or take away?', 'look at each sign', 14, 9, [13, 28], [
      { op: '+', a: TWO, b: TWO }, { op: '-', a: [21, 98], b: TWO, answer: [1, 88] }, { op: '+', a: THREE, b: THREE }, { op: '-', a: THREE, b: THREE, answer: [11, 888] },
    ]),
  ]),
  unit('M7', 'Times Tables', [
    skip([2, 3, 4, 5], 6),
    fixed('×', 2, 10, 6),
    fixed('×', 3, 10, 8),
    mixed('×', 2, 3, 10, 4, undefined, 14),
    fixed('×', 4, 10, 8),
    fixed('×', 5, 10, 6),
    mixed('×', 2, 5, 10, 10, undefined, 14),
    skip([6, 7, 8, 9], 6),
    fixed('×', 6, 10, 8),
    fixed('×', 7, 10, 8),
    mixed('×', 2, 7, 10, 10, undefined, 14),
    fixed('×', 8, 10, 8),
    fixed('×', 9, 10, 8),
    fixed('×', 10, 10, 4),
    mixed('×', 6, 10, 10, 10, undefined, 14),
    mixed('×', 2, 10, 10, 14, 'All tables to 10', 14),
    fixed('×', 11, 12, 4),
    fixed('×', 12, 12, 6),
    mixed('×', 2, 12, 12, 10, 'All tables to 12', 14),
  ]),
  unit('M8', 'Multiplying Bigger Numbers', [
    column('Two digits × one digit', 'no carrying', 8, 12, [8, 18], [{ op: '×', a: TWO, b: [2, 4], carries: [0, 0] }],
      { op: '×', a: 32, b: 3, steps: ['Multiply the ones.', '3 × 2 = 6', 'Then the tens.', '3 × 3 = 9'] }),
    column('Carry a ten', 'two digits × one digit', 16, 12, [11, 24], [{ op: '×', a: [12, 99], b: ONE, carries: [1, 1] }],
      { op: '×', a: 27, b: 4, marks: [{ place: 1, text: '2' }], steps: ['4 × 7 = 28', 'Write 8. Carry 2 tens.', '4 × 2 = 8', '8 + 2 = 10. Write 10.'] }),
    column('Three digits × one digit', 'carry each time you need to', 14, 9, [16, 34], [{ op: '×', a: [102, 999], b: ONE, carries: [1, 2] }]),
    column('Times tens', 'like 23 × 40', 8, 12, [10, 22], [{ op: '×', a: [12, 99], b: [20, 90], tens: true }],
      { op: '×', a: 23, b: 40, marks: [{ place: 1, text: '1' }], steps: ['Write 0 in the ones.', '4 × 3 = 12', 'Write 2. Carry the 1.', '4 × 2 = 8, and 1 more is 9'] }),
    column('Two digits × two digits', 'small digits', 12, 6, [30, 60], [{ op: '×', a: [12, 44], b: [12, 44], carries: [0, 2] }],
      { op: '×', a: 23, b: 14, steps: ['First, 4 × 23 = 92.', 'Next, 10 × 23 = 230.', 'Start it with a 0.', 'Add: 92 + 230 = 322'] }),
    column('Two digits × two digits', 'any digits', 16, 6, [36, 75], [{ op: '×', a: [23, 99], b: [23, 99] }]),
    column('Three digits × two digits', 'any digits', 14, 6, [50, 100], [{ op: '×', a: [102, 999], b: [12, 99] }]),
    column('All kinds of multiplying', 'two-digit multipliers', 8, 6, [42, 85], [{ op: '×', a: [12, 99], b: [12, 99] }, { op: '×', a: [102, 999], b: [12, 99] }]),
  ], [[1, 1, 2, 2, 2, 3, 3, 3, 4], [5, 5, 6, 6, 7, 8]]),
  unit('M9', 'Dividing', [
    fixed('÷', 2, 10, 6),
    fixed('÷', 3, 10, 6),
    mixed('÷', 2, 3, 10, 4, undefined, 14),
    fixed('÷', 4, 10, 6),
    fixed('÷', 5, 10, 6),
    mixed('÷', 2, 5, 10, 10, undefined, 14),
    fixed('÷', 6, 10, 8),
    fixed('÷', 7, 10, 8),
    mixed('÷', 2, 7, 10, 10, undefined, 14),
    fixed('÷', 8, 10, 8),
    fixed('÷', 9, 10, 8),
    mixed('÷', 2, 9, 10, 14, 'All dividing facts', 14),
    leftover(5, 8, { op: '÷', a: 14, b: 4 }),
    leftover(9, 14),
  ]),
  unit('M10', 'Long Division', [
    long('Two digits ÷ one digit', 'each digit divides evenly', 8, 6, [16, 36], [{ a: [20, 99], b: [2, 4], remainder: false, clean: true }],
      { op: '÷', a: 69, b: 3, steps: ['3 goes into 6 two times.', 'Write 2. 2 × 3 = 6. Subtract.', 'Bring down the 9.', '3 goes into 9 three times.'] }),
    long('Bring down', 'two digits ÷ one digit', 16, 6, [22, 48], [{ a: [30, 99], b: ONE, remainder: false }],
      { op: '÷', a: 72, b: 3, steps: ['3 goes into 7 two times.', '7 − 6 = 1 left.', 'Bring down the 2: 12.', '3 goes into 12 four times.'] }),
    long('With a remainder', 'two digits ÷ one digit', 14, 6, [24, 52], [{ a: [30, 99], b: ONE, remainder: true }],
      { op: '÷', a: 77, b: 3, steps: ['3 goes into 7 two times.', '1 left. Bring down the 7: 17.', '3 goes into 17 five times.', '17 − 15 = 2 left over.', 'That is the remainder, R.'] }),
    long('Three digits ÷ one digit', 'nothing left over', 12, 4, [36, 78], [{ a: [204, 999], b: ONE, remainder: false }]),
    long('Three digits ÷ one digit', 'with a remainder', 14, 4, [40, 84], [{ a: [204, 999], b: ONE, remainder: true }]),
    long('Zero in the answer', 'like 618 ÷ 6', 8, 4, [36, 78], [{ a: [204, 999], b: ONE, remainder: false, zero: true }, { a: [204, 999], b: ONE, remainder: true, zero: true }],
      { op: '÷', a: 618, b: 6, steps: ['6 goes into 6 one time.', 'Bring down the 1. 6 is too', 'big, so write 0.', 'Bring down the 8: 18.', '6 goes into 18 three times.'] }),
    long('Divide by tens', 'like 170 ÷ 40', 8, 6, [22, 50], [{ a: [45, 890], b: [20, 90], remainder: true, tens: true }],
      { op: '÷', a: 170, b: 40, steps: ['40 is too big for 17.', 'Try 170. Think 17 ÷ 4.', '4 × 40 = 160', '170 − 160 = 10 left over.'] }),
    long('Divide by two digits', 'like 768 ÷ 24', 18, 4, [60, 130], [{ a: [132, 999], b: [12, 48], remainder: false }, { a: [132, 999], b: [12, 48], remainder: true }],
      { op: '÷', a: 768, b: 24, steps: ['24 goes into 76 three times.', '3 × 24 = 72. 76 − 72 = 4.', 'Bring down the 8: 48.', '24 goes into 48 two times.'] }),
    long('All kinds of long division', 'everything so far', 10, 4, [48, 105], [
      { a: [204, 999], b: ONE, remainder: false }, { a: [204, 999], b: ONE, remainder: true }, { a: [132, 999], b: [12, 48], remainder: true },
    ]),
  ], [[1, 1, 2, 2, 3, 3], [4, 5, 6, 7, 8, 9]]),
]

const codesIn = (id: string) => UNITS.find((u) => u.id === id)!.sets.filter((s) => !s.test).map((s) => s.code)

const aptitude = (n: number, front: string, back: string, detail: string, pages?: [string[], string[]]): MathSet => ({
  unit: front, code: `M.A${n}`, name: `Aptitude test ${n}`, detail, sheets: 1, perSide: 0, minutes: null,
  rule: { kind: 'test', pages: pages ?? halves([...codesIn(front), ...codesIn(back)]) }, test: { kind: 'aptitude', covers: [front, back] },
})

export const APTITUDE: MathSet[] = [
  // Number order needs a page of its own.
  aptitude(1, 'M1', 'M2', 'Counting and first adding', [codesIn('M1'), codesIn('M2')]),
  aptitude(2, 'M2', 'M3', 'All of adding'),
  aptitude(3, 'M3', 'M4', 'Adding and taking away'),
  aptitude(4, 'M5', 'M6', 'Two and three digits, in columns'),
  aptitude(5, 'M7', 'M8', 'Multiplying', [codesIn('M7'), codesIn('M8')]),
  // Long division needs room, so its easiest set is left out.
  aptitude(6, 'M9', 'M10', 'Dividing', [[...codesIn('M9'), 'M10.2', 'M10.3'], codesIn('M10').slice(3)]),
]

/** The whole path, built or not. */
export const PATH: Stage[] = [
  { name: 'Number foundations', units: [
    { id: 'M0', name: 'Counting & Digits', summary: 'Count pictures, see how many, write 0 to 9' },
    { id: 'M1', name: 'Counting & Order', summary: 'Number order to 120' },
    { id: 'M2', name: 'First Steps in Adding', summary: 'Plus 1, 2 and 3' },
    { id: 'M3', name: 'Building Addition Fluency', summary: 'Plus 4 to 10, totals to 30' },
    { id: 'M4', name: 'Taking Away', summary: 'Subtract from numbers up to 20' },
  ] },
  { name: 'Everyday arithmetic', units: [
    { id: 'M5', name: 'Adding in Columns', summary: 'Two and three digits, with carrying' },
    { id: 'M6', name: 'Taking Away in Columns', summary: 'Two and three digits, with borrowing' },
    { id: 'M7', name: 'Times Tables', summary: 'Every table to 12' },
    { id: 'M8', name: 'Multiplying Bigger Numbers', summary: 'Up to three digits times two' },
    { id: 'M9', name: 'Dividing', summary: 'Dividing facts, and what is left over' },
    { id: 'M10', name: 'Long Division', summary: 'Up to three digits divided by two' },
    { id: 'M11', name: 'Fractions', summary: 'Compare, simplify, and use all four operations' },
    { id: 'M12', name: 'Decimals, Percents & Money', summary: 'Convert, compare and calculate' },
    { id: 'M13', name: 'Shapes & Measuring', summary: 'Length, area, angles, volume and time' },
  ] },
  { name: 'Algebra & geometry', units: [
    { id: 'M14', name: 'Ratios & Negative Numbers', summary: 'Rates, scale, and numbers below zero' },
    { id: 'M15', name: 'Expressions & Equations', summary: 'Letters for numbers, solving for x' },
    { id: 'M16', name: 'Lines & Graphs', summary: 'Slope, and two equations at once' },
    { id: 'M17', name: 'Proof & Triangles', summary: 'Congruence, similarity, right triangles' },
    { id: 'M18', name: 'Powers & Quadratics', summary: 'Exponents, roots, factoring, parabolas' },
  ] },
  { name: 'Advanced', units: [
    { id: 'M19', name: 'Data & Chance', summary: 'Averages, spread, probability, fair samples' },
    { id: 'M20', name: 'Functions & Trigonometry', summary: 'Growth, logarithms, waves' },
    { id: 'M21', name: 'Calculus', summary: 'Rates of change and area' },
  ] },
]

export const course = makeCourse(UNITS, APTITUDE, PATH)
export const { setOf, nextSheet, parseSheet } = course
