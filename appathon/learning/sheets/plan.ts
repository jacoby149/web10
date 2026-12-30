import { sheetId, type Course, type SetInfo, type SheetRef } from './course.ts'
import { examine, startDay, type Finding, type Repeating, type Sheet } from './heuristics.ts'
import { PASS, place } from './placement.ts'
import { advise } from './progress.ts'
import type { Entry, ResultEntry } from './record.ts'

/**
 * Work is planned in stretches of one or two weeks. A plan does not change while it runs:
 * a shaky sheet is corrected and the student carries on. When the plan ends, everything in
 * it is looked at together (`heuristics.ts`). The next plan goes back to the earliest day a
 * rule points to and runs forward from there in order, good days included, because later
 * work leans on earlier work. A grown-up can choose differently.
 */

/** Double-sided sheets a day: a packet. How much a student can take varies. */
export const PACKETS: Array<[name: string, sizes: number[]]> = [['Light', [1, 2, 3]], ['Standard', [4, 5, 6, 7]], ['Accelerated', [8, 9, 10]]]
export const WEEKS = [1, 2]
/** Practice days a week that a plan is sized for, so a missed day or two is fine. */
export const DAYS = 5
export interface Pace { daily: number; weeks: number }
const PACE: Pace = { daily: 5, weeks: 1 }

/** Sheets repeated from each set missed in a unit test. */
const REVIEW = 2

export interface Item { ref: SheetRef; repeat: boolean; done: boolean }

/** A grown-up's answer to where the plan should start: a day, or one of these. */
export const NO_REPEATS = 0
export const EASIER = -1

/** What the last plan showed, and so how this one was made. */
export interface Review {
  done: number
  of: number
  /** Its finished sheets, for showing day by day. */
  sheets: Sheet[]
  days: number
  findings: Finding[]
  /** How readily work came back when it was judged. */
  repeating: Repeating
  /** What the rules suggest: a day, `NO_REPEATS` or `EASIER`. Null when a unit test decides. */
  suggested: number | null
  /** What a grown-up chose instead. */
  chosen: number | null
  /** Sets missed in a unit test, and the unit. */
  missed: string[]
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
  /** How readily work comes back when this plan ends. */
  repeating: Repeating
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
  repeating: Repeating
  review: Review | null
  /** The plan before this one, so a grown-up can choose differently. */
  last: State | null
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

/** Easier ground: the start of this set, or of the one before when already there. */
function stepBack(course: Course, ref: SheetRef): SheetRef {
  if (ref.sheet > 1) return { ...ref, sheet: 1 }
  const sets = course.units.flatMap((u) => u.sets).filter((s) => !s.test)
  const set = sets[Math.max(0, sets.findIndex((s) => s.code === ref.set) - 1)]!
  return { unit: set.unit, set: set.code, sheet: 1 }
}

/** Ends a plan: looks at all of it together and lays out the next one. `chosen` overrides the rules. */
function close(course: Course, state: State, chosen: number | null = null, repeating = state.repeating): State {
  const { items } = state
  const { daily } = state.pace
  const last = { ...state, last: null }
  const isTest = (item: Item) => Boolean(course.setOf(item.ref)!.test)
  // Days go by the plan, not the calendar, so a stack of paper entered at once still counts as days.
  const sheets: Sheet[] = items.flatMap((item, at) => {
    if (!item.done || isTest(item)) return []
    const { right, total, ms } = state.results.get(key(item.ref))!
    const { minutes } = course.setOf(item.ref)!
    return [{ id: key(item.ref), day: Math.floor(at / daily) + 1, right, total, ms, slow: Boolean(minutes && ms >= minutes[1] * 60_000), repeat: item.repeat }]
  })
  const findings = examine(sheets, repeating)
  const test = items.find((i) => i.done && isTest(i))
  const result = test && state.results.get(key(test.ref))!
  const failed = test && shaky(result!, course.setOf(test.ref)!) ? test.ref : null
  const missed = failed ? (result!.missed ?? []) : []
  if (test) findings.unshift({ rule: 'test', because: `${key(test.ref)} was ${result!.right} of ${result!.total}, so ${failed ? 'not yet' : 'it passed'}.`, days: [], sheets: [key(test.ref)] })

  const stuck = findings.find((f) => f.rule === 'still-hard')
  const suggested = failed ? null : test ? NO_REPEATS : stuck ? EASIER : startDay(findings) ?? NO_REPEATS
  const start = chosen ?? suggested
  const review: Review = { done: items.filter((i) => i.done).length, of: items.length, sheets, days: Math.ceil(items.length / daily), findings, repeating, suggested, chosen, missed, failed: failed?.unit ?? null }
  if (start === EASIER) {
    const from = course.parseSheet(stuck?.sheets[0] ?? sheets.find((s) => s.day === startDay(findings))?.id ?? sheets[0]?.id ?? null) ?? items[0]!.ref
    return { ...lay(course, state, [], stepBack(course, from)), review, last }
  }
  const again = start === NO_REPEATS ? [] : [
    ...(start === null ? missed : []).flatMap((code) => { const s = setBy(course, code); return s ? sheetsOf(s, Math.max(1, s.sheets - REVIEW + 1)) : [] }),
    ...items.filter((i, at) => !isTest(i) && (i.done ? start !== null && at >= (start - 1) * daily : i.repeat)).map((i) => i.ref),
  ]
  // Repeats not reached yet still wait their turn, unless a grown-up said no repeats.
  const waiting = chosen === NO_REPEATS ? [] : [...items.filter((i) => i.repeat && !i.done).map((i) => i.ref), ...state.repeats.slice(items.filter((i) => i.repeat).length)]
  const repeats = [...new Map([...again, ...waiting].map((ref) => [key(ref), ref])).values()]
  return { ...lay(course, state, repeats, chosen === NO_REPEATS ? frontier(course, state) : failed ?? frontier(course, state)), review, last }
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
  return { ...lay(course, state, [], start), review: null, last: null }
}

function step(course: Course, before: State, entry: Entry, taken: Set<string>): State {
  let state = expire(course, before, Date.parse(entry.at))
  if (entry.kind === 'choose') return state.last ? close(course, { ...state.last, wanted: state.wanted, repeating: state.repeating }, entry.start, state.review!.repeating) : state
  if (entry.kind === 'pace') {
    const chosen = { wanted: { daily: entry.daily, weeks: entry.weeks }, repeating: entry.repeating ?? 'usual' }
    state = { ...state, ...chosen }
    // A plan nobody has started can still change, so it is made again from the one before.
    if (!state.placed || state.began !== null || state.test) return state
    return state.last ? close(course, { ...state.last, ...chosen }, state.review!.chosen) : lay(course, state, state.repeats, state.from)
  }
  const ref = course.parseSheet(entry.sheet)
  if (!ref) return state
  if (entry.kind === 'place') return { ...lay(course, state, [], ref), review: null, last: null }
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
  let state: State = { test: null, items: [], results: new Map(), began: null, repeats: [], from: null, pace: PACE, wanted: PACE, repeating: 'usual', review: null, last: null, placed: false }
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
    repeating: state.repeating,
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

/** One day's sheets, printed as a bundle with its own cover. */
export interface Packet { day: number; refs: SheetRef[] }

/** Sorts sheets from the plan into the days they belong to. */
export function byDay(plan: Plan, refs: SheetRef[]): Packet[] {
  const packets = new Map<number, SheetRef[]>()
  for (const ref of refs) {
    const day = Math.floor(Math.max(0, plan.items.findIndex((i) => key(i.ref) === key(ref))) / plan.pace.daily) + 1
    packets.set(day, [...(packets.get(day) ?? []), ref])
  }
  return [...packets].map(([day, sheets]) => ({ day, refs: sheets }))
}

/** What is left of one week of the plan, day by day. The first week is 1. */
export function weekLeft(plan: Plan, week: number): Packet[] {
  const size = plan.pace.daily * DAYS
  return byDay(plan, plan.items.slice((week - 1) * size, week * size).filter((i) => !i.done).map((i) => i.ref))
}

/** The weeks of the plan that still have sheets to do. */
export const openWeeks = (plan: Plan): number[] =>
  Array.from({ length: plan.pace.weeks }, (_, i) => i + 1).filter((week) => weekLeft(plan, week).length)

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
