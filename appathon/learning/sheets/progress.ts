import { SIDES, sheetId, type Minutes, type SheetRef, type Side } from './course.ts'
import type { Stroke } from './ink.ts'
import { currentStudent, ownerPrefix } from './students.ts'
import type { Subject } from './subject.ts'

/** write → check → (fix → check)* → done */
export type Phase = 'write' | 'check' | 'fix' | 'done'

export interface Attempt {
  at: string; right: number; total: number; ms: number
  /** Tests only: the sets whose questions were missed. */
  missed?: string[]
  /** Aptitude tests only: every set asked about, in teaching order. */
  tested?: string[]
  /** Done on paper and entered by a grown-up. */
  paper?: true
}

export interface Work {
  v: 2
  generator: number
  phase: Phase
  /** Writing and fixing time. Waiting to be checked does not count. */
  ms: number
  ink: Record<Side, Stroke[]>
  /** Question keys such as `p1-3` that were marked wrong at the last check. */
  wrong: string[]
  /** Score at the first check; corrections never change it. */
  first: { right: number; total: number } | null
  history: Attempt[]
  /** What the device read where that is not the answer, by box, such as `p1-3.0`. `null` is one it could not make out. */
  misread?: Record<string, number | null>
  /** Being marked from paper, so mistakes are fixed there too. */
  paper?: true
}

export const questionKey = (side: Side, index: number) => `${side}-${index}`

export const newWork = (generator: number, history: Attempt[] = []): Work => ({
  v: 2, generator, phase: 'write', ms: 0, ink: { p1: [], p2: [] }, wrong: [], first: null, history,
})

export const totalQuestions = (subject: Pick<Subject, 'layout'>, ref: SheetRef) => SIDES.reduce((n, side) => n + subject.layout(ref, side).length, 0)

/** A sheet is corrected until it is right. A test (`missed` given) ends at its first check. */
export function finishCheck(work: Work, total: number, at = new Date().toISOString(), missed?: string[]): Work {
  const first = work.first ?? { right: total - work.wrong.length, total }
  if (work.wrong.length && !missed && !work.paper) return { ...work, first, phase: 'fix' }
  return { ...work, first, phase: 'done', history: [...work.history, { at, ...first, ms: work.ms, ...(missed ? { missed } : {}), ...(work.paper ? { paper: true as const } : {}) }] }
}

export type Advice = 'next' | 'again' | 'choose'

/**
 * Quick and accurate moves on, slow or shaky repeats, and the middle is for the
 * teacher. Without target times only accuracy counts. The accuracy cut-offs are our
 * starting guess, to tune with students.
 */
export function advise({ right, total, ms }: Pick<Attempt, 'right' | 'total' | 'ms'>, target: Minutes | null): Advice {
  const accuracy = right / total
  const minutes = ms / 60_000
  // A paper sheet entered without a time cannot show ease, so the teacher chooses.
  if (target && !ms) return accuracy < 0.8 ? 'again' : 'choose'
  const [fast, slow] = target ?? [Infinity, Infinity]
  if (accuracy < 0.8 || (target && minutes >= slow)) return 'again'
  if (accuracy >= 0.9 && minutes <= fast) return 'next'
  return 'choose'
}

const storageKey = (subject: Subject, ref: SheetRef) => `web10-${subject.key}:v2:${ownerPrefix(currentStudent())}${sheetId(ref)}`

export function load(subject: Subject, ref: SheetRef): Work | null {
  try {
    const work = JSON.parse(localStorage.getItem(storageKey(subject, ref)) ?? 'null') as Work | null
    return work?.v === 2 && work.generator === subject.generator ? work : null
  } catch (error) {
    console.error('[sheets] could not read saved sheet', sheetId(ref), error)
    return null
  }
}

/** False when the browser refused, usually because its storage is full. */
export function save(subject: Subject, ref: SheetRef, work: Work): boolean {
  try {
    localStorage.setItem(storageKey(subject, ref), JSON.stringify(work))
    return true
  } catch (error) {
    console.error('[sheets] could not save sheet', sheetId(ref), error)
    return false
  }
}
