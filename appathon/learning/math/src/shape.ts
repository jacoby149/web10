import type { Problem } from './generate.ts'

/** Height of the space for questions on a side. */
export const TOP = 41
export const BODY = 306 - TOP

/** How a kind of question sits on the page: how many across, and the least height it needs. */
export interface Shape { name: string; across: number; tall: number; example: number }

const RUN: Shape = { name: 'run', across: 1, tall: 25, example: 0 }
const LINE: Shape = { name: 'line', across: 2, tall: 23, example: 44 }
const COLUMN: Shape = { name: 'column', across: 3, tall: 58, example: 66 }
/** A two-digit multiplier needs lines for each part. */
const PARTS: Shape = { name: 'parts', across: 2, tall: 76, example: 84 }

/** Digits of the answer that need a multiply and a subtract below. */
export const divisionSteps = (a: number, b: number) => String(Math.floor(a / b)).length

export const hasParts = (p: Problem) => p.kind === 'column' && p.op === '×' && p.b > 9 && p.b % 10 !== 0

export function shapeOf(problem: Problem): Shape {
  if (problem.kind === 'run') return RUN
  if (problem.kind === 'column') return hasParts(problem) ? PARTS : COLUMN
  if (problem.kind === 'long') {
    const tall = 32 + 22 * divisionSteps(problem.a, problem.b)
    // A zero in the answer needs no working, so an example with one is shorter.
    const zeros = String(Math.floor(problem.a / problem.b)).split('0').length - 1
    return { name: 'long', across: 2, tall, example: tall + 10 - zeros * 22 }
  }
  return LINE
}

/** How many questions fit under a worked example. */
export function besideExample(problem: Problem): number {
  const { across, tall, example } = shapeOf(problem)
  // Sums on one line can sit closer together, so none are dropped.
  return across === 2 && tall === LINE.tall ? Infinity : Math.floor((BODY - example) / tall) * across
}
