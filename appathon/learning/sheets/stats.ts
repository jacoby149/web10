import { sheetId, type Course } from './course.ts'
import { DAYS, indexOn, pathOf, planFor } from './plan.ts'
import { PASS } from './placement.ts'
import type { Entry, ResultEntry } from './record.ts'

export const DAY = 86_400_000
/** Days of history that say how fast a student is going. */
const WINDOW = 28
/** Finished sheets needed before their own speed is trusted over the plan. */
const ENOUGH = 6

export const dayKey = (at: Date | string) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const addDays = (from: Date, days: number) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + days, 12)

export const results = (log: Entry[], subject?: string): ResultEntry[] =>
  log.filter((e): e is ResultEntry => e.kind === 'result' && (!subject || e.subject === subject))

export const doneOn = (log: Entry[], subject: string, day = new Date()) => results(log, subject).filter((e) => dayKey(e.at) === dayKey(day)).length

/** Days in a row with a finished sheet. Today not being done yet does not break it. */
export function streak(log: Entry[], now = new Date()): number {
  const days = new Set(results(log).map((e) => dayKey(e.at)))
  let n = 0
  for (let back = days.has(dayKey(now)) ? 0 : 1; days.has(dayKey(addDays(now, -back))); back++) n++
  return n
}

/** Finished sheets on each of the last `count` days, oldest first. */
export function lastDays(log: Entry[], count: number, now = new Date()): Array<{ day: Date; sheets: number }> {
  const byDay = new Map<string, number>()
  for (const e of results(log)) byDay.set(dayKey(e.at), (byDay.get(dayKey(e.at)) ?? 0) + 1)
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(now, i - count + 1)
    return { day, sheets: byDay.get(dayKey(day)) ?? 0 }
  })
}

export const accuracy = (list: ResultEntry[]) => (list.length ? list.reduce((n, e) => n + e.right / e.total, 0) / list.length : null)

export interface Milestone { unit: string; name: string; date: Date }

export interface Projection {
  /** Position along everything built, and how many there are. */
  at: number
  of: number
  /** New sheets reached per calendar day. */
  pace: number
  /** Whether the pace comes from the student's own work or from the daily plan. */
  measured: boolean
  /** Where they were after each working day. */
  past: Array<{ date: Date; at: number }>
  milestones: Milestone[]
}

/**
 * Where a student will be if they keep going. Repeats and days off are already in the
 * pace, because it counts how far they moved, not how many sheets they did.
 */
export function project(course: Course, subject: string, log: Entry[], now = new Date()): Projection | null {
  const mine = log.filter((e) => e.subject === subject)
  const plan = planFor(course, subject, mine, now)
  const path = pathOf(course)
  // Repeats sit beside the path, so only new work counts as moving.
  const along = (p: ReturnType<typeof planFor>): number | null => {
    if (p.testing || (!p.now && !p.finished)) return null
    const i = p.at ? indexOn(path, p.at) : path.length
    return i < 0 ? null : i
  }
  const positionOf = (upTo: Entry[]) => along(planFor(course, subject, upTo, new Date(upTo.at(-1)!.at)))
  const at = along(plan)
  if (at === null) return null

  const past: Projection['past'] = []
  mine.forEach((e, i) => {
    const following = mine[i + 1]
    if (following && dayKey(following.at) === dayKey(e.at)) return
    const position = positionOf(mine.slice(0, i + 1))
    if (position !== null) past.push({ date: new Date(e.at), at: position })
  })

  // Being placed is a jump, not progress, so speed is measured from the last placement on.
  const placed = mine.reduce((last, e, i) => (e.kind === 'place' || (e.kind === 'result' && course.aptitude.some((t) => t.code === e.sheet)) ? i : last), -1)
  const paces = mine.filter((e) => e.kind === 'pace')
  // Changing only how much is repeated keeps what was measured.
  const changed = Math.max(0, ...paces.filter((e, i) => e.daily !== paces[i - 1]?.daily || e.weeks !== paces[i - 1]?.weeks).map((e) => Date.parse(e.at)))
  const windowStart = Math.max(now.getTime() - WINDOW * DAY, changed)
  const since = mine.findIndex((e, i) => i > placed && e.kind === 'result' && Date.parse(e.at) >= windowStart)
  let pace = 0
  let measured = false
  if (since >= 0 && mine.length - since >= ENOUGH) {
    const from = since > 0 ? positionOf(mine.slice(0, since)) : null
    const start = from ?? indexOn(path, course.parseSheet((mine[since] as ResultEntry).sheet)!)
    const days = Math.max(1, (now.getTime() - Date.parse(mine[since]!.at)) / DAY + 1)
    pace = (at - start) / days
    measured = days >= 5 && pace > 0
  }
  // Until there is enough to go on: the plan, five days a week, with one sheet in five repeated.
  if (!measured) pace = plannedPace((plan.nextPace ?? plan.pace).daily)

  let index = 0
  const milestones: Milestone[] = []
  for (const unit of course.units) {
    index += unit.sets.reduce((n, s) => n + s.sheets, 0)
    if (index > at) milestones.push({ unit: unit.id, name: unit.name, date: addDays(now, Math.ceil((index - at) / pace)) })
  }
  return { at, of: path.length, pace, measured, past, milestones }
}

export const plannedPace = (daily: number) => (daily * DAYS * 0.8) / 7

export interface Skill { code: string; name: string; tries: number; right: number }

/** Sets that needed the most repeats lately, and those that came easily. */
export function skills(course: Course, subject: string, log: Entry[]): { sticky: Skill[]; strong: Skill[] } {
  const bySet = new Map<string, ResultEntry[]>()
  for (const e of results(log, subject)) {
    const ref = course.parseSheet(e.sheet)
    if (!ref || course.setOf(ref)!.test) continue
    bySet.set(ref.set, [...(bySet.get(ref.set) ?? []), e])
  }
  const all = [...bySet].map(([code, list]) => {
    const sheets = new Set(list.map((e) => e.sheet)).size
    return { code, name: course.setOf(course.parseSheet(list[0]!.sheet)!)!.name, tries: list.length / sheets, right: accuracy(list)! }
  })
  return {
    sticky: all.filter((s) => s.tries >= 1.5 || s.right < PASS).sort((a, b) => b.tries - a.tries || a.right - b.right).slice(0, 3),
    strong: all.filter((s) => s.tries < 1.5 && s.right >= 0.95).reverse().slice(0, 3),
  }
}

export const unitProgress = (course: Course, subject: string, log: Entry[]) => {
  const plan = planFor(course, subject, log)
  if (plan.testing || !plan.at) return null
  const unit = course.units.find((u) => u.id === plan.at!.unit)!
  const sheets = unit.sets.flatMap((s) => Array.from({ length: s.sheets }, (_, i) => sheetId({ unit: unit.id, set: s.code, sheet: i + 1 })))
  return { unit, at: Math.max(0, sheets.indexOf(sheetId(plan.at))), of: sheets.length }
}
