/** Our own mastery-learning math sequence: named units of sets, each sized to its skill. */

import { makeCourse, type Minutes, type SetInfo, type Stage, type UnitInfo } from '../../sheets/course.ts'

export type Op = '+' | '-'

export type Rule =
  /** Five numbers in a row with some missing. `prev` is how far the student has already been. */
  | { kind: 'run'; max: number; prev: number; blanks: [number, number] }
  /** The second number stays fixed while the first one grows. */
  | { kind: 'fixed'; op: Op; sets: Array<{ b: number; max: number }>; prev: number }
  /** Any pair whose total (adding) or first number (subtracting) is within `max`. */
  | { kind: 'within'; op: Op; max: number; prev: number; maxB: number }
  /** One question from each listed set, for the front and the back. */
  | { kind: 'test'; pages: [string[], string[]] }

export interface MathSet extends SetInfo {
  rule: Rule
  perSide: number
  /** Worked example at the top of the first sheet. */
  example?: { op: Op; a: number; b: number }
}

export type MathUnit = UnitInfo<MathSet>

type Draft = Omit<MathSet, 'unit' | 'code' | 'minutes' | 'test'> & { minutes?: Minutes }

/** Our own starting pace estimate from the number of questions on both sides. */
function goalMinutes(perSide: number, kind: Rule['kind'], review = false): Minutes {
  const questions = perSide * 2
  const fastSec = kind === 'run' ? 6 : review ? 6 : 5
  const slowSec = kind === 'run' ? 14 : review ? 12 : 10
  const half = (sec: number) => Math.max(1, Math.round((questions * sec) / 30) / 2)
  return [half(fastSec), Math.max(half(fastSec) + 1, half(slowSec))]
}

const run = (max: number, prev: number, blanks: [number, number], sheets: number, perSide = 6, name = `Numbers to ${max}`): Draft => ({
  name, detail: blanks[1] > 3 ? 'mostly missing' : 'fill the gaps', sheets, perSide,
  rule: { kind: 'run', max, prev, blanks },
})

const fixed = (op: Op, b: number, max: number, sheets: number, prev = 0, perSide = 10): Draft => ({
  name: `${op === '+' ? 'Plus' : 'Minus'} ${b}`, detail: `up to ${max}`, sheets, perSide,
  rule: { kind: 'fixed', op, sets: [{ b, max }], prev },
  ...(prev ? {} : { example: { op, a: op === '+' ? 3 : b + 3, b } }),
})

const mixed = (op: Op, from: number, to: number, max: number, sheets: number, name = `Mix: ${op === '+' ? 'plus' : 'minus'} ${from} to ${to}`): Draft => ({
  name, detail: `up to ${max}`, sheets, perSide: 10,
  rule: { kind: 'fixed', op, prev: 0, sets: Array.from({ length: to - from + 1 }, (_, i) => ({ b: from + i, max })) },
})

const within = (op: Op, max: number, prev: number, maxB: number, sheets: number, review = false): Draft => ({
  name: op === '+' ? `Totals to ${max}` : `From up to ${max}`,
  detail: review ? 'everything so far' : prev ? 'a little bigger' : 'any pair',
  sheets, perSide: 10,
  rule: { kind: 'within', op, max, prev, maxB },
  minutes: goalMinutes(10, 'within', review),
})

const halves = (codes: string[]): [string[], string[]] => {
  const middle = Math.ceil(codes.length / 2)
  return [codes.slice(0, middle), codes.slice(middle)]
}

const unit = (id: string, name: string, drafts: Draft[]): MathUnit => {
  const sets: MathSet[] = drafts.map((draft, i) => ({
    minutes: draft.minutes ?? goalMinutes(draft.perSide, draft.rule.kind),
    ...draft,
    unit: id,
    code: `${id}.${i + 1}`,
  }))
  const codes = sets.map((s) => s.code)
  // Two questions a set, unless that would crowd the page.
  const pages: [string[], string[]] = codes.length <= 13 ? [codes, codes] : halves(codes)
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
]

const codesIn = (id: string) => UNITS.find((u) => u.id === id)!.sets.filter((s) => !s.test).map((s) => s.code)

const aptitude = (n: number, front: string, back: string, detail: string): MathSet => ({
  unit: front, code: `M.A${n}`, name: `Aptitude test ${n}`, detail, sheets: 1, perSide: 0, minutes: null,
  // Number order needs its own page; sums can share one.
  rule: { kind: 'test', pages: front === 'M1' ? [codesIn(front), codesIn(back)] : halves([...codesIn(front), ...codesIn(back)]) }, test: { kind: 'aptitude', covers: [front, back] },
})

export const APTITUDE: MathSet[] = [
  aptitude(1, 'M1', 'M2', 'Counting and first adding'),
  aptitude(2, 'M2', 'M3', 'All of adding'),
  aptitude(3, 'M3', 'M4', 'Adding and taking away'),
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
    { id: 'M5', name: 'Place Value & Columns', summary: 'Tens, hundreds, carrying and borrowing' },
    { id: 'M6', name: 'Times Tables & Sharing', summary: 'Multiply and divide to 12 × 12' },
    { id: 'M7', name: 'Bigger Multiplying & Dividing', summary: 'Several digits, remainders, estimating' },
    { id: 'M8', name: 'Fractions', summary: 'Compare, simplify, and use all four operations' },
    { id: 'M9', name: 'Decimals, Percents & Money', summary: 'Convert, compare and calculate' },
    { id: 'M10', name: 'Shapes & Measuring', summary: 'Length, area, angles, volume and time' },
  ] },
  { name: 'Algebra & geometry', units: [
    { id: 'M11', name: 'Ratios & Negative Numbers', summary: 'Rates, scale, and numbers below zero' },
    { id: 'M12', name: 'Expressions & Equations', summary: 'Letters for numbers, solving for x' },
    { id: 'M13', name: 'Lines & Graphs', summary: 'Slope, and two equations at once' },
    { id: 'M14', name: 'Proof & Triangles', summary: 'Congruence, similarity, right triangles' },
    { id: 'M15', name: 'Powers & Quadratics', summary: 'Exponents, roots, factoring, parabolas' },
  ] },
  { name: 'Advanced', units: [
    { id: 'M16', name: 'Data & Chance', summary: 'Averages, spread, probability, fair samples' },
    { id: 'M17', name: 'Functions & Trigonometry', summary: 'Growth, logarithms, waves' },
    { id: 'M18', name: 'Calculus', summary: 'Rates of change and area' },
  ] },
]

export const course = makeCourse(UNITS, APTITUDE, PATH)
export const { setOf, nextSheet, parseSheet } = course
