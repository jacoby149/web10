/**
 * The rules used when a plan ends. They judge each day's packet as a whole, so they read the
 * same for two sheets a day or five. Single sheets are only the evidence. Each rule says what
 * it saw and why that matters, so a grown-up can judge it. The numbers are our starting
 * guesses, to tune with students.
 */

/** How readily work comes back, set for each student and subject. */
export type Repeating = 'less' | 'usual' | 'more'
/** A day under `low` goes back; two days running under `good` do too. */
export const REPEATING: Record<Repeating, { low: number; good: number }> = {
  less: { low: 0.7, good: 0.8 },
  usual: { low: 0.8, good: 0.9 },
  more: { low: 0.85, good: 0.95 },
}
/** More than half. */
const mostly = (part: number, whole: number) => part > whole / 2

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

/** One day's finished work. */
export interface Packet { day: number; sheets: Sheet[]; score: number; low: Sheet[]; slow: Sheet[] }

export type RuleId = 'hard-day' | 'two-days' | 'still-hard' | 'test'

export interface Finding {
  rule: RuleId
  /** What was seen, with the numbers. */
  because: string
  /** The packets and sheets it is about. */
  days: number[]
  sheets: string[]
  /** Where it would start again, for the rules that send work back. */
  from?: number
}

export interface Rule { id: RuleId; name: string; looks: string; why: string; does: string }

export const pct = (n: number) => `${Math.round(n * 100)}%`

export function rulesFor(repeating: Repeating): Rule[] {
  const { low, good } = REPEATING[repeating]
  return [
    { id: 'hard-day', name: 'A hard day', looks: `A day under ${pct(low)}.`, why: 'A whole packet this low means the work was not understood yet, even if later days went better.', does: 'Starts again from that day.' },
    { id: 'two-days', name: 'Two so-so days in a row', looks: `Two days in a row under ${pct(good)}, or mostly slow.`, why: 'One off day happens. Two means it is not comfortable yet, and the next step leans on it.', does: 'Starts again from the first of them.' },
    { id: 'still-hard', name: 'Still hard after a repeat', looks: 'A day of mostly repeats that is still hard, or one of two so-so days.', why: 'Doing the same thing a third time rarely helps. An easier start does.', does: 'Drops back to easier work.' },
    { id: 'test', name: 'The unit test decides', looks: 'A unit test in the plan. 90% passes.', why: 'It covers the whole unit, so it says more than any one day.', does: 'Passed: moves on. Not yet: practices what was missed, then tries again.' },
  ]
}

const mean = (list: Sheet[]) => list.reduce((n, s) => n + s.right, 0) / list.reduce((n, s) => n + s.total, 0)
/** On a short page or packet one mistake is already a low score, so a single mistake never counts against anyone. */
const under = (list: Sheet[], line: number) => mean(list) < line && list.reduce((n, s) => n + s.total - s.right, 0) >= 2
/** Day by day in one sentence. */
const join = (days: string[]) => { const text = days.length < 2 ? days.join('') : `${days.slice(0, -1).join(', ')} and ${days.at(-1)}`; return text[0]!.toUpperCase() + text.slice(1) }

export const packetsOf = (sheets: Sheet[], repeating: Repeating): Packet[] => [...new Set(sheets.map((s) => s.day))].sort((a, b) => a - b).map((day) => {
  const list = sheets.filter((s) => s.day === day)
  return { day, sheets: list, score: mean(list), low: list.filter((s) => under([s], REPEATING[repeating].low)), slow: list.filter((s) => s.slow) }
})

/** What the rules saw in one plan's packets. */
export function examine(sheets: Sheet[], repeating: Repeating): Finding[] {
  const { low, good } = REPEATING[repeating]
  const packets = packetsOf(sheets, repeating)
  const found: Finding[] = []
  const mostlySlow = (p: Packet) => mostly(p.slow.length, p.sheets.length)
  const hard = packets.filter((p) => under(p.sheets, low))
  const soSo = (p?: Packet) => Boolean(p && (under(p.sheets, good) || mostlySlow(p)))
  const pairs = packets.flatMap((p, i) => (soSo(p) && soSo(packets[i + 1]) ? [[p, packets[i + 1]!]] : []))
  const ids = (days: Packet[]) => ({ days: days.map((p) => p.day), sheets: days.flatMap((p) => p.low).map((s) => s.id) })

  if (hard.length) found.push({ rule: 'hard-day', because: `${join(hard.map((p) => `day ${p.day} was ${pct(p.score)}`))}.`, ...ids(hard), from: hard[0]!.day })

  // Only worth saying when it starts before the first hard day; later days come back anyway.
  const pair = pairs[0]
  if (pair && (!hard.length || pair[0]!.day < hard[0]!.day)) {
    found.push({ rule: 'two-days', because: `${join(pair.map((p) => `day ${p.day} was ${pct(p.score)}${mostlySlow(p) ? `, with ${p.slow.length} of ${p.sheets.length} slow,` : ''}`)).replace(/,$/, '')}.`, ...ids(pair), from: pair[0]!.day })
  }

  const again = packets.find((p) => (hard.includes(p) || pairs.some((two) => two.includes(p))) && mostly(p.sheets.filter((s) => s.repeat).length, p.sheets.length))
  if (again) found.push({ rule: 'still-hard', because: `Day ${again.day} was mostly repeats, and was ${pct(again.score)}${mostlySlow(again) ? ' and slow' : ''}.`, days: [again.day], sheets: again.sheets.filter((s) => s.repeat).map((s) => s.id), from: again.day })
  return found
}

/** Where the rules together would start again: the earliest day any of them points to. */
export const startDay = (findings: Finding[]): number | null => {
  const days = findings.flatMap((f) => (f.from === undefined ? [] : [f.from]))
  return days.length ? Math.min(...days) : null
}
