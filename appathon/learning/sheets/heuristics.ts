/**
 * The checks made when a plan ends. Each one looks for a single pattern, says what it saw,
 * and says why that matters, so a grown-up can judge it. All the numbers are our starting
 * guesses, to tune with students.
 */

const VERY_HARD = 0.7
const LOW = 0.8
const COMFORTABLE = 0.9
const SO_SO_RUN = 3
const SLOW_RUN = 3
const SLIDE = 0.1
const SHAKY_FINISH = 0.85
const STEADY_AFTER = 3

export interface Sheet {
  id: string
  /** Day of the plan, from 1. */
  day: number
  right: number
  total: number
  ms: number
  /** At or over the set's slow time. */
  slow: boolean
  /** Already a repeat in this plan. */
  repeat: boolean
}

export interface Finding {
  check: CheckId
  /** What was seen, with the numbers. */
  because: string
  /** The sheets it is about. */
  sheets: string[]
  /** Where it would start again, for the checks that send work back. */
  day?: number
}

export type CheckId = 'very-hard' | 'two-low' | 'so-so' | 'slow' | 'slide' | 'finish' | 'still-hard' | 'slip' | 'test-missed' | 'test-passed'

export interface Check {
  id: CheckId
  name: string
  looks: string
  why: string
  does: string
}

const pct = (n: number) => `${Math.round(n * 100)}%`

export const CHECKS: Check[] = [
  { id: 'very-hard', name: 'One very hard sheet', looks: `Any sheet under ${pct(VERY_HARD)} right first time.`, why: 'That is more than a slip. Something in it was not understood yet, even if later sheets went better.', does: 'Goes back to that day.' },
  { id: 'two-low', name: 'Two low sheets close together', looks: `Two sheets under ${pct(LOW)} within three in a row.`, why: 'One low sheet can be a bad moment. Two so close usually means the step itself is shaky.', does: 'Goes back to the day of the first one.' },
  { id: 'so-so', name: 'A run of so-so sheets', looks: `${SO_SO_RUN} or more in a row under ${pct(COMFORTABLE)}.`, why: 'No single sheet looks bad, but the work never became comfortable, and the next step leans on it.', does: 'Goes back to where the run began.' },
  { id: 'slow', name: 'Right, but slow', looks: `${SLOW_RUN} or more in a row at or over the slow time for their set.`, why: 'Slow answers are often still being worked out. More practice turns them into knowing.', does: 'Goes back to where it got slow.' },
  { id: 'slide', name: 'Slipping through the plan', looks: `The second half at least ${Math.round(SLIDE * 100)} points lower than the first, and under ${pct(COMFORTABLE)}.`, why: 'It started well and got harder, so new steps came faster than they settled.', does: 'Goes back to the middle, where it turned.' },
  { id: 'finish', name: 'A shaky finish', looks: `The last day under ${pct(SHAKY_FINISH)} overall.`, why: 'There was no time to see it recover, so moving on would be a guess.', does: 'Goes back to the last day.' },
  { id: 'still-hard', name: 'Still hard after a repeat', looks: 'A sheet that was already a repeat sets off one of the checks above.', why: 'Doing the same thing a third time rarely helps. An easier start does.', does: 'Starts at the beginning of that set, or of the set before.' },
  { id: 'slip', name: 'One slip, then steady', looks: `A single sheet from ${pct(VERY_HARD)} to ${pct(LOW)}, with ${STEADY_AFTER} or more after it all at ${pct(COMFORTABLE)} or better.`, why: 'The student already showed it was only a slip.', does: 'Nothing. The plan moves on.' },
  { id: 'test-missed', name: 'Unit test not passed yet', looks: `A unit test under ${pct(COMFORTABLE)}.`, why: 'The test shows exactly which sets need work, so there is no need to redo everything.', does: 'Practices the missed sets, then offers the test again.' },
  { id: 'test-passed', name: 'Unit test passed', looks: `A unit test at ${pct(COMFORTABLE)} or better.`, why: 'It covers the whole unit, so it outweighs a rough day before it.', does: 'Moves on, whatever else was seen.' },
]

const share = (s: Sheet) => s.right / s.total
/** On a short page one mistake is already a low score, so a single mistake never counts against anyone. */
const under = (s: Sheet, line: number) => share(s) < line && s.total - s.right >= 2
const mean = (list: Sheet[]) => list.reduce((n, s) => n + s.right, 0) / list.reduce((n, s) => n + s.total, 0)
const say = (s: Sheet) => `${s.id} (${pct(share(s))})`
const join = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)
const few = (list: Sheet[]) => (list.length > 4 ? `${list[0]!.id} to ${list.at(-1)!.id}` : join(list.map(say)))
const ids = (list: Sheet[]) => list.map((s) => s.id)

/** The first stretch of at least `length` sheets in a row that all fit. */
function run(sheets: Sheet[], length: number, fits: (s: Sheet) => boolean): Sheet[] | null {
  for (let from = 0; from < sheets.length; from++) {
    let to = from
    while (to < sheets.length && fits(sheets[to]!)) to++
    if (to - from >= length) return sheets.slice(from, to)
  }
  return null
}

/** What the checks saw in one plan's finished sheets, in the order they were done. */
export function examine(sheets: Sheet[]): Finding[] {
  const found: Finding[] = []
  const add = (check: CheckId, list: Sheet[], because: string, day = list[0]!.day) => found.push({ check, because, sheets: ids(list), day })
  if (!sheets.length) return found

  const hard = sheets.filter((s) => under(s, VERY_HARD))
  if (hard.length) add('very-hard', hard, `${few(hard)} ${hard.length === 1 ? 'was' : 'were'} under ${pct(VERY_HARD)}.`)

  const at = sheets.findIndex((s, i) => under(s, LOW) && sheets.slice(i + 1, i + 3).some((next) => under(next, LOW)))
  if (at >= 0) {
    const pair = [sheets[at]!, sheets.slice(at + 1, at + 3).find((next) => under(next, LOW))!]
    add('two-low', pair, `${join(pair.map(say))} came close together.`)
  }

  const soSo = run(sheets, SO_SO_RUN, (s) => under(s, COMFORTABLE))
  if (soSo) add('so-so', soSo, `${soSo.length} in a row under ${pct(COMFORTABLE)}: ${few(soSo)}.`)

  const slow = run(sheets, SLOW_RUN, (s) => s.slow)
  if (slow) add('slow', slow, `${slow.length} in a row took longer than the goal, starting with ${slow[0]!.id}.`)

  if (sheets.length >= 6) {
    const middle = Math.floor(sheets.length / 2)
    const [first, second] = [sheets.slice(0, middle), sheets.slice(middle)]
    const low = second.filter((s) => under(s, COMFORTABLE))
    if (low.length > 1 && mean(second) < COMFORTABLE && mean(first) - mean(second) >= SLIDE) add('slide', low, `The first half was ${pct(mean(first))} right and the second half ${pct(mean(second))}.`, second[0]!.day)
  }

  const last = sheets.filter((s) => s.day === sheets.at(-1)!.day)
  if (mean(last) < SHAKY_FINISH && last.some((s) => under(s, SHAKY_FINISH))) add('finish', last.filter((s) => under(s, SHAKY_FINISH)), `The last day was ${pct(mean(last))} right.`)

  const again = sheets.find((s) => s.repeat && found.some((f) => f.sheets.includes(s.id)))
  if (again) found.push({ check: 'still-hard', because: `${say(again)} was already a repeat.`, sheets: [again.id], day: again.day })

  const lows = sheets.filter((s) => under(s, LOW))
  if (!found.length && lows.length === 1) {
    const after = sheets.slice(sheets.indexOf(lows[0]!) + 1)
    if (after.length >= STEADY_AFTER && after.every((s) => !under(s, COMFORTABLE))) found.push({ check: 'slip', because: `${say(lows[0]!)} was low, and the ${after.length} after it were fine.`, sheets: ids(lows) })
  }
  return found
}

/** Where the checks together would start again: the earliest day any of them points to. */
export const startDay = (findings: Finding[]): number | null => {
  const days = findings.flatMap((f) => (f.day === undefined ? [] : [f.day]))
  return days.length ? Math.min(...days) : null
}
