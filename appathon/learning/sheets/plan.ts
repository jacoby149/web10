import { sheetId, type Course, type SetInfo, type SheetRef } from './course.ts'
import { PASS, place } from './placement.ts'
import { advise } from './progress.ts'
import type { Entry, ResultEntry } from './record.ts'

/** Tries at one sheet before the app steps back to easier work. A starting guess, to tune with students. */
export const TRIES = 3
/** Sheets repeated from each weak set before a unit test is taken again. */
const REVIEW = 2

export type Why = 'new' | 'placed' | 'next' | 'again' | 'easier' | 'review' | 'retest' | 'test' | 'chosen'

export interface Plan {
  /** What to do now. Null before a student is placed, and after the last sheet we have built. */
  now: SheetRef | null
  why: Why
  finished: boolean
}

interface State extends Plan { review: SheetRef[]; tries: number }

const sheetsOf = (set: SetInfo, from: number): SheetRef[] =>
  Array.from({ length: set.sheets - from + 1 }, (_, i) => ({ unit: set.unit, set: set.code, sheet: from + i }))

const same = (a: SheetRef | null, b: SheetRef) => a !== null && a.set === b.set && a.sheet === b.sheet

/** The sets an aptitude test asks about. Older results did not say, so every set it covers stands in. */
const testedBy = (course: Course, test: SetInfo, entry: ResultEntry) =>
  entry.tested ?? course.units.filter((u) => test.test!.covers.includes(u.id)).flatMap((u) => u.sets.filter((s) => !s.test).map((s) => s.code))

/** After a placement test: an easier or harder one if this one could not tell, otherwise the first sheet. */
function afterAptitude(course: Course, test: SetInfo, entry: ResultEntry, taken: Set<string>): Partial<State> {
  const tested = testedBy(course, test, entry)
  const { start, practice } = place(course, tested, entry.missed ?? [])
  const at = course.aptitude.findIndex((t) => t.code === test.code)
  const other = !practice.length ? course.aptitude[at + 1] : practice[0] === tested[0] && start?.set === tested[0] ? course.aptitude[at - 1] : undefined
  if (other && !taken.has(other.code)) return { now: { unit: other.unit, set: other.code, sheet: 1 }, why: 'test', finished: false }
  return { now: start, why: 'placed', finished: !start }
}

function moveOn(course: Course, from: SheetRef): Partial<State> {
  const now = course.nextSheet(from)
  return { now, why: now && course.setOf(now)?.test ? 'test' : 'next', finished: !now, tries: 0 }
}

/** The start of the set before this one, within reach of what is built. */
function stepBack(course: Course, from: SheetRef): SheetRef {
  const sets = course.units.flatMap((u) => u.sets).filter((s) => !s.test)
  const at = sets.findIndex((s) => s.code === from.set)
  const set = sets[Math.max(0, at - 1)]!
  return { unit: set.unit, set: set.code, sheet: 1 }
}

/** Whether a finished sheet should be repeated. A middling one is done once more, then left. */
export function repeats(entry: ResultEntry, set: SetInfo, tries: number): boolean {
  const accurate = entry.right / entry.total >= PASS
  if (set.test) return !accurate
  const advice = advise(entry, set.minutes)
  // A paper sheet entered without a time is judged on accuracy alone.
  if (advice === 'choose') return set.minutes && !entry.ms ? !accurate : tries < 1
  return advice === 'again'
}

function step(course: Course, state: State, entry: Entry, taken: Set<string>): State {
  const ref = course.parseSheet(entry.sheet)
  if (!ref) return state
  if (entry.kind === 'place') return { now: ref, why: 'chosen', finished: false, review: [], tries: 0 }
  const set = course.setOf(ref)!
  if (set.test?.kind === 'aptitude') {
    taken.add(set.code)
    return { ...state, review: [], tries: 0, ...afterAptitude(course, set, entry, taken) }
  }
  // Carrying on to the next sheet is a grown-up's choice too, so the plan follows.
  const onto = state.now && !state.review.length && !same(state.now, ref) ? course.nextSheet(state.now) : null
  if (same(onto, ref)) state = { ...state, now: ref, tries: 0 }
  // Extra practice elsewhere is recorded but does not move the student.
  if (state.now && !same(state.now, ref)) return state
  if (state.finished) return state

  const again = repeats(entry, set, state.tries)
  if (set.test) {
    if (!again) return { ...state, review: [], ...moveOn(course, ref) }
    const weak = (entry.missed ?? []).map((code) => course.units.flatMap((u) => u.sets).find((s) => s.code === code)).filter((s) => s !== undefined)
    const review = [...weak.flatMap((s) => sheetsOf(s, Math.max(1, s.sheets - REVIEW + 1))), ref]
    return { now: review[0]!, review: review.slice(1), why: weak.length ? 'review' : 'retest', finished: false, tries: 0 }
  }
  if (again) {
    const tries = state.tries + 1
    if (tries < TRIES) return { ...state, now: ref, why: 'again', tries }
    // Stuck during a review: leave it for the test to judge.
    if (!state.review.length) return { ...state, now: stepBack(course, ref), why: 'easier', tries: 0 }
  }
  if (state.review.length) {
    const [now, ...review] = state.review
    return { now: now!, review, why: course.setOf(now!)?.test ? 'retest' : 'review', finished: false, tries: 0 }
  }
  return { ...state, ...moveOn(course, ref) }
}

const EMPTY: State = { now: null, why: 'new', finished: false, review: [], tries: 0 }

function run(course: Course, subject: string, log: Entry[]): State {
  const taken = new Set<string>()
  return log.filter((e) => e.subject === subject)
    .reduce((state, entry) => step(course, state, entry, taken), EMPTY)
}

export const planFor = (course: Course, subject: string, log: Entry[]): Plan => run(course, subject, log)

/** What was decided after each result, by entry id. */
export function decisions(course: Course, subject: string, log: Entry[]): Map<string, string> {
  const taken = new Set<string>()
  const said = new Map<string, string>()
  let state: State = { ...EMPTY }
  for (const entry of log.filter((e) => e.subject === subject)) {
    state = step(course, state, entry, taken)
    if (entry.kind !== 'result') continue
    const ref = course.parseSheet(entry.sheet)
    const test = ref && course.setOf(ref)!.test
    said.set(entry.id, test?.kind === 'aptitude' ? 'Placed' : test ? (entry.right / entry.total >= PASS ? 'Passed' : 'Practice')
      : ref && same(state.now, ref) ? 'Again' : state.why === 'easier' ? 'Easier' : 'Move on')
  }
  return said
}

/** The next few sheets if each goes well, for a packet. A test is done on its own. */
export function upcoming(course: Course, subject: string, log: Entry[], count: number): SheetRef[] {
  const { now, review } = run(course, subject, log)
  if (!now) return []
  if (course.setOf(now)!.test) return [now]
  const list = [now]
  const queue = [...review]
  while (list.length < count) {
    const next = queue.length ? queue.shift()! : review.length ? null : course.nextSheet(list.at(-1)!)
    if (!next || course.setOf(next)!.test) break
    list.push(next)
  }
  return list
}

const REASON: Record<Why, string> = {
  new: 'Let’s find a comfortable place to start',
  placed: 'A comfortable place to begin',
  next: 'Next step',
  again: 'Once more, to make it easy',
  easier: 'A little easier, to build it back up',
  review: 'Practice before the unit test',
  retest: 'Ready to try the unit test again',
  test: 'Time for a test',
  chosen: 'Chosen by a grown-up',
}
export const reason = (plan: Plan) => (plan.finished ? 'Finished everything we have built so far' : REASON[plan.why])

export const nameOf = (course: Course, ref: SheetRef) => {
  const set = course.setOf(ref)!
  return set.test?.kind === 'unit' ? `Unit ${set.unit} test` : set.name
}

/** Every sheet and unit test in teaching order; positions and projections count along this. */
export const pathOf = (course: Course): SheetRef[] => course.units.flatMap((u) => u.sets.flatMap((s) => sheetsOf(s, 1)))
export const indexOn = (path: SheetRef[], ref: SheetRef) => path.findIndex((r) => sheetId(r) === sheetId(ref))
