import type { Course, SheetRef } from './course.ts'

/** Share of a unit test that must be right to pass. Our starting guess, to tune with students. */
export const PASS = 0.9

export interface Placement {
  /** Where to begin, or null when everything built so far looks comfortable. */
  start: SheetRef | null
  /** Sets with a missed question, in teaching order. */
  practice: string[]
}

/**
 * Turns an aptitude test into a starting point. Two misses close together mean the
 * student has reached the edge, so they start one set earlier, where work is easy.
 * A lone miss may be a slip, so it only sends them to that set.
 */
export function place(course: Course, tested: string[], missed: string[]): Placement {
  const order = [...new Set(tested)]
  const practice = order.filter((code) => missed.includes(code))
  const first = (code: string): SheetRef => {
    const unit = course.units.find((u) => u.sets.some((s) => s.code === code))!
    return { unit: unit.id, set: code, sheet: 1 }
  }
  const at = practice.map((code) => order.indexOf(code))
  const edge = at.find((n, i) => at[i + 1] !== undefined && at[i + 1]! - n <= 2)
  if (edge !== undefined) return { start: first(order[Math.max(0, edge - 1)]!), practice }
  if (practice.length) return { start: first(practice.at(-1)!), practice }
  const lastUnit = course.units.findIndex((u) => u.sets.some((s) => s.code === order.at(-1)))
  const next = course.units[lastUnit + 1]
  return { start: next ? first(next.sets[0]!.code) : null, practice }
}
