import { GENERATOR_VERSION, SIDES, type Side } from './generate.ts'
import type { Stroke } from './ink.ts'
import { layout } from './page.ts'
import { sheetId, type SheetRef } from './program.ts'

/** write → check → (fix → check)* → done */
export type Phase = 'write' | 'check' | 'fix' | 'done'

export interface Attempt { at: string; right: number; total: number; ms: number }

export interface Work {
  v: 1
  generator: number
  phase: Phase
  /** Writing and fixing time. Waiting to be checked does not count. */
  ms: number
  ink: Record<Side, Stroke[]>
  /** Question keys such as `a3` that were marked wrong at the last check. */
  wrong: string[]
  /** Score at the first check; corrections never change it. */
  first: { right: number; total: number } | null
  history: Attempt[]
}

export const questionKey = (side: Side, index: number) => `${side}${index}`

export const newWork = (history: Attempt[] = []): Work => ({
  v: 1, generator: GENERATOR_VERSION, phase: 'write', ms: 0, ink: { a: [], b: [] }, wrong: [], first: null, history,
})

export const totalQuestions = (ref: SheetRef) => SIDES.reduce((n, side) => n + layout(ref, side).length, 0)

export function finishCheck(work: Work, total: number, at = new Date().toISOString()): Work {
  const first = work.first ?? { right: total - work.wrong.length, total }
  if (work.wrong.length) return { ...work, first, phase: 'fix' }
  return { ...work, first, phase: 'done', history: [...work.history, { at, ...first, ms: work.ms }] }
}

export type Advice = 'next' | 'again' | 'choose'

/**
 * Quick and accurate moves on, slow or shaky repeats, and the middle is for the
 * teacher. The accuracy cut-offs are our starting guess, to tune with students.
 */
export function advise({ right, total, ms }: Pick<Attempt, 'right' | 'total' | 'ms'>, [fast, slow]: [number, number]): Advice {
  const accuracy = right / total
  const minutes = ms / 60_000
  if (accuracy < 0.8 || minutes >= slow) return 'again'
  if (accuracy >= 0.9 && minutes <= fast) return 'next'
  return 'choose'
}

const PREFIX = 'web10-math:v1:'

export function load(ref: SheetRef): Work | null {
  try {
    const work = JSON.parse(localStorage.getItem(PREFIX + sheetId(ref)) ?? 'null') as Work | null
    return work?.v === 1 && work.generator === GENERATOR_VERSION ? work : null
  } catch (error) {
    console.error('[math] could not read saved sheet', sheetId(ref), error)
    return null
  }
}

/** False when the browser refused, usually because its storage is full. */
export function save(ref: SheetRef, work: Work): boolean {
  try {
    localStorage.setItem(PREFIX + sheetId(ref), JSON.stringify(work))
    return true
  } catch (error) {
    console.error('[math] could not save sheet', sheetId(ref), error)
    return false
  }
}
