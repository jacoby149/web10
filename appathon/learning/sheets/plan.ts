import { sheetId, type Course, type SetInfo, type SheetRef } from './course.ts'
import { PASS, place } from './placement.ts'
import { advise } from './progress.ts'
import type { Entry, ResultEntry } from './record.ts'

/**
 * Work is planned in stretches of one or two weeks. A plan does not change while it runs:
 * a shaky sheet is corrected and the student carries on. When the plan ends, everything in
 * it is looked at together, and what needs repeating goes at the front of the next one.
 */

export const DAILY = [1, 2, 4, 6]
export const WEEKS = [1, 2]
/** Practice days a week that a plan is sized for, so a missed day or two is fine. */
export const DAYS = 5
export interface Pace { daily: number; weeks: number }
const PACE: Pace = { daily: 2, weeks: 1 }

/** A set comes back when at least this share of its sheets were shaky. One slip in many does not. A starting guess. */
const WEAK = 1 / 3
/** Sheets repeated from each set missed in a unit test. */
const REVIEW = 2

export interface Item { ref: SheetRef; repeat: boolean; done: boolean }

/** What the last plan showed, and so what changed in this one. */
export interface Review {
  done: number
  of: number
  solid: string[]
  /** Sets that come back. */
  weak: string[]
  /** Repeated once and still hard, so this plan starts with easier work. */
  easier: boolean
  /** The unit test that was not passed. */
  failed: string | null
}

export interface Plan {
  /** What to do now. Null before a student is placed, and after the last sheet we have built. */
  now: SheetRef | null
  /** A level test comes before any plan. */
  testing: boolean
  finished: boolean
  items: Item[]
  /** First day, once a sheet in it is finished. Until then the plan waits for the student. */
  began: Date | null
  /** Midnight after the last day. */
  ends: Date | null
  pace: Pace
  /** Chosen for the next plan, when it differs. */
  nextPace: Pace | null
  review: Review | null
  /** How far new work has come; repeats do not move it back. */
  at: SheetRef | null
}

interface State {
  test: SheetRef | null
  items: Item[]
  results: Map<string, ResultEntry>
  began: number | null
  repeats: SheetRef[]
  from: SheetRef | null
  pace: Pace
  wanted: Pace
  review: Review | null
  placed: boolean
}

const key = sheetId
const midnight = (at: number, days: number) => { const d = new Date(at); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days) }
const sheetsOf = (set: SetInfo, from: number): SheetRef[] =>
  Array.from({ length: set.sheets - from + 1 }, (_, i) => ({ unit: set.unit, set: set.code, sheet: from + i }))
const setBy = (course: Course, code: string) => course.units.flatMap((u) => u.sets).find((s) => s.code === code)

/** Whether a finished sheet was slow or had many mistakes, or a test was not passed. */
export const shaky = (entry: ResultEntry, set: SetInfo) => (set.test ? entry.right / entry.total < PASS : advise(entry, set.minutes) === 'again')

/** Lays out a plan: what comes back first, then new sheets. A unit test always closes a plan. */
function lay(course: Course, state: State, repeats: SheetRef[], from: SheetRef | null): State {
  const size = state.wanted.daily * DAYS * state.wanted.weeks
  const items: Item[] = repeats.slice(0, size).map((ref) => ({ ref, repeat: true, done: false }))
  for (let ref = from; ref && items.length < size; ref = course.nextSheet(ref)) {
    items.push({ ref, repeat: false, done: false })
    if (course.setOf(ref)!.test) break
  }
  return { ...state, test: null, items, results: new Map(), began: null, repeats, from, pace: state.wanted, placed: true }
}

/** Where new work picks up after these items. */
function frontier(course: Course, state: State): SheetRef | null {
  const fresh = state.items.filter((i) => !i.repeat)
  return fresh.find((i) => !i.done)?.ref ?? (fresh.length ? course.nextSheet(fresh.at(-1)!.ref) : state.from)
}

/** Ends a plan: looks at all of it together and lays out the next one. */
function close(course: Course, state: State): State {
  const done = state.items.filter((i) => i.done)
  const bySet = new Map<string, Item[]>()
  for (const item of done) if (!course.setOf(item.ref)!.test) bySet.set(item.ref.set, [...(bySet.get(item.ref.set) ?? []), item])
  const isShaky = (item: Item) => shaky(state.results.get(key(item.ref))!, course.setOf(item.ref)!)
  const weak = [...bySet].filter(([, items]) => items.filter(isShaky).length / items.length >= WEAK).map(([code]) => code)
  const test = done.find((i) => course.setOf(i.ref)!.test)
  const failed = test && isShaky(test) ? test.ref : null
  const missed = failed ? (state.results.get(key(failed))!.missed ?? []) : []
  const review: Review = {
    done: done.length, of: state.items.length, failed: failed?.unit ?? null, easier: false,
    solid: [...bySet.keys()].filter((code) => !weak.includes(code) && !missed.includes(code)),
    weak: [...new Set([...weak, ...missed])],
  }
  const stuck = weak.find((code) => {
    const again = bySet.get(code)!.filter((i) => i.repeat)
    return again.length > 0 && again.filter(isShaky).length / again.length >= WEAK
  })
  if (stuck) {
    const sets = course.units.flatMap((u) => u.sets).filter((s) => !s.test)
    const before = sets[Math.max(0, sets.findIndex((s) => s.code === stuck) - 1)]!
    return { ...lay(course, state, [], { unit: before.unit, set: before.code, sheet: 1 }), review: { ...review, easier: true } }
  }
  const again = [
    // A repeat that went well has done its job.
    ...weak.flatMap((code) => bySet.get(code)!.filter((i) => !i.repeat || isShaky(i)).map((i) => i.ref)),
    ...missed.filter((code) => !weak.includes(code)).flatMap((code) => { const s = setBy(course, code); return s ? sheetsOf(s, Math.max(1, s.sheets - REVIEW + 1)) : [] }),
    ...state.items.filter((i) => i.repeat && !i.done).map((i) => i.ref),
    ...state.repeats.slice(state.items.filter((i) => i.repeat).length),
  ]
  return { ...lay(course, state, [...new Map(again.map((ref) => [key(ref), ref])).values()], failed ?? frontier(course, state)), review }
}

const endOf = (state: State) => (state.began === null ? null : midnight(state.began, 7 * state.pace.weeks))
const expire = (course: Course, state: State, now: number) => { const end = endOf(state); return end && now >= end.getTime() ? close(course, state) : state }

/** The sets an aptitude test asks about. Older results did not say, so every set it covers stands in. */
const testedBy = (course: Course, test: SetInfo, entry: ResultEntry) =>
  entry.tested ?? course.units.filter((u) => test.test!.covers.includes(u.id)).flatMap((u) => u.sets.filter((s) => !s.test).map((s) => s.code))

/** After a level test: an easier or harder one if this one could not tell, otherwise the first plan. */
function afterAptitude(course: Course, state: State, test: SetInfo, entry: ResultEntry, taken: Set<string>): State {
  const tested = testedBy(course, test, entry)
  const { start, practice } = place(course, tested, entry.missed ?? [])
  const at = course.aptitude.findIndex((t) => t.code === test.code)
  const other = !practice.length ? course.aptitude[at + 1] : practice[0] === tested[0] && start?.set === tested[0] ? course.aptitude[at - 1] : undefined
  if (other && !taken.has(other.code)) return { ...state, test: { unit: other.unit, set: other.code, sheet: 1 } }
  return { ...lay(course, state, [], start), review: null }
}

function step(course: Course, before: State, entry: Entry, taken: Set<string>): State {
  let state = expire(course, before, Date.parse(entry.at))
  if (entry.kind === 'pace') {
    state = { ...state, wanted: { daily: entry.daily, weeks: entry.weeks } }
    // A plan nobody has started can still change.
    return state.placed && state.began === null && !state.test ? { ...lay(course, state, state.repeats, state.from), review: state.review } : state
  }
  const ref = course.parseSheet(entry.sheet)
  if (!ref) return state
  if (entry.kind === 'place') return { ...lay(course, state, [], ref), review: null }
  const set = course.setOf(ref)!
  if (set.test?.kind === 'aptitude') {
    taken.add(set.code)
    return afterAptitude(course, state, set, entry, taken)
  }
  if (!state.placed) state = lay(course, state, [], ref)
  // Extra practice is recorded but is not part of the plan.
  if (!state.items.some((i) => key(i.ref) === key(ref))) return state
  state = {
    ...state,
    began: state.began ?? Date.parse(entry.at),
    results: new Map(state.results).set(key(ref), entry),
    items: state.items.map((i) => (key(i.ref) === key(ref) ? { ...i, done: true } : i)),
  }
  return state.items.every((i) => i.done) ? close(course, state) : state
}

export function planFor(course: Course, subject: string, log: Entry[], now = new Date()): Plan {
  const taken = new Set<string>()
  let state: State = { test: null, items: [], results: new Map(), began: null, repeats: [], from: null, pace: PACE, wanted: PACE, review: null, placed: false }
  for (const entry of log) if (entry.subject === subject) state = step(course, state, entry, taken)
  state = expire(course, state, now.getTime())
  const { pace, wanted } = state
  return {
    now: state.test ?? state.items.find((i) => !i.done)?.ref ?? null,
    testing: Boolean(state.test),
    finished: state.placed && !state.test && !state.items.length,
    items: state.test ? [] : state.items,
    began: state.began === null ? null : new Date(state.began),
    ends: endOf(state),
    pace,
    nextPace: pace.daily === wanted.daily && pace.weeks === wanted.weeks ? null : wanted,
    review: state.review,
    at: state.test ? null : frontier(course, state),
  }
}

/** The next sheets in the plan, for printing. A test is done on its own unless the whole plan is wanted. */
export function upcoming(plan: Plan, count: number, course: Course): SheetRef[] {
  if (plan.testing) return [plan.now!]
  const left = plan.items.filter((i) => !i.done).map((i) => i.ref)
  if (count >= left.length) return left
  const test = left.findIndex((ref) => course.setOf(ref)!.test)
  return test === 0 ? [left[0]!] : left.slice(0, test > 0 ? Math.min(test, count) : count)
}

export const span = (pace: Pace) => (pace.weeks === 1 ? 'week' : 'two weeks')

/** One line about the sheet to do now. */
export function reason(plan: Plan): string {
  if (plan.finished) return 'Finished everything we have built so far'
  if (plan.testing) return 'A short test to find the right level'
  const at = plan.items.findIndex((i) => !i.done)
  return `Sheet ${plan.items.filter((i) => i.done).length + 1} of ${plan.items.length} this ${plan.pace.weeks === 1 ? 'week' : 'plan'}${plan.items[at]?.repeat ? ' · back for more practice' : ''}`
}

export const nameOf = (course: Course, ref: SheetRef) => {
  const set = course.setOf(ref)!
  return set.test?.kind === 'unit' ? `Unit ${set.unit} test` : set.name
}

/** Every sheet and unit test in teaching order; positions and projections count along this. */
export const pathOf = (course: Course): SheetRef[] => course.units.flatMap((u) => u.sets.flatMap((s) => sheetsOf(s, 1)))
export const indexOn = (path: SheetRef[], ref: SheetRef) => path.findIndex((r) => sheetId(r) === sheetId(ref))
