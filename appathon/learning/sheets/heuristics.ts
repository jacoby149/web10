/**
 * The checks made when a plan ends. They judge each day's packet as a whole, because one
 * sheet says little and a week of them always has a low one somewhere. Single sheets are
 * the evidence. Each check says what it saw and why that matters, so a grown-up can judge
 * it. All the numbers are our starting guesses, to tune with students.
 */

/** A packet at or over this went well. */
const GOOD = 0.9
/** A packet under this went badly, and so did a sheet. */
const LOW = 0.8
/** This share of a packet's sheets being low is a pattern, and never fewer than two. */
const SEVERAL = 1 / 3
const MOSTLY = 1 / 2
const DROP = 0.1
const FINISH = 0.85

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

export interface Finding {
  check: CheckId
  /** What was seen, with the numbers. */
  because: string
  /** The packets and sheets it is about. */
  days: number[]
  sheets: string[]
  /** Where it would start again, for the checks that send work back. */
  from?: number
}

export type CheckId = 'rough' | 'several' | 'so-so' | 'slow' | 'slide' | 'finish' | 'still-hard' | 'one-sheet' | 'bounced' | 'test'

export interface Check { id: CheckId; name: string; looks: string; why: string; does: string }

const pct = (n: number) => `${Math.round(n * 100)}%`

export const CHECKS: Check[] = [
  { id: 'rough', name: 'A rough packet', looks: `A day under ${pct(LOW)} right overall.`, why: 'A whole packet is a fair sample. This low, the work was not understood yet, even if later days went better.', does: 'Goes back to that day.' },
  { id: 'several', name: 'Several hard sheets in one packet', looks: `A third or more of a day’s sheets, and at least two, under ${pct(LOW)}.`, why: 'Good sheets can hide bad ones in an average. This many usually means one step inside the packet is shaky.', does: 'Goes back to that day.' },
  { id: 'so-so', name: 'Two so-so packets in a row', looks: `Two days running from ${pct(LOW)} to ${pct(GOOD)}.`, why: 'Neither day looks bad, but the work did not become comfortable overnight, and the next step leans on it.', does: 'Goes back to the first of them.' },
  { id: 'slow', name: 'Right, but slow', looks: 'Two days running where at least half the sheets took the slow time or longer.', why: 'Slow answers are often still being worked out. More practice turns them into knowing.', does: 'Goes back to the first of them.' },
  { id: 'slide', name: 'Slipping day by day', looks: `Three days running, each lower than the last, falling ${Math.round(DROP * 100)} points or more to under ${pct(GOOD)}.`, why: 'New steps are coming faster than they settle.', does: `Goes back to the first of those days under ${pct(GOOD)}.` },
  { id: 'finish', name: 'A shaky last packet', looks: `The last day under ${pct(FINISH)}.`, why: 'There was no next day to see it recover, so moving on would be a guess.', does: 'Goes back to the last day.' },
  { id: 'still-hard', name: 'Still hard after a repeat', looks: 'A packet that was mostly repeats sets off a check above.', why: 'Doing the same thing a third time rarely helps. An easier start does.', does: 'Starts at the beginning of that set, or of the set before.' },
  { id: 'one-sheet', name: 'One hard sheet in a good packet', looks: `A single sheet under ${pct(LOW)} on a day at ${pct(GOOD)} or better.`, why: 'Everyone has one. The rest of the packet shows they had it.', does: 'Nothing. The plan moves on.' },
  { id: 'bounced', name: 'An off day, then back to normal', looks: `One day from ${pct(LOW)} to ${pct(GOOD)}, with the next at ${pct(GOOD)} or better.`, why: 'They settled it themselves by the next day.', does: 'Nothing. The plan moves on.' },
  { id: 'test', name: 'The unit test decides', looks: `A unit test in the plan. ${pct(GOOD)} passes.`, why: 'It covers the whole unit, so it says more than any one day.', does: 'Passed: moves on, whatever else was seen. Not yet: practices only the sets that were missed, then tries again.' },
]

const mistakes = (list: Sheet[]) => list.reduce((n, s) => n + s.total - s.right, 0)
const mean = (list: Sheet[]) => list.reduce((n, s) => n + s.right, 0) / list.reduce((n, s) => n + s.total, 0)
/** On a short page or packet one mistake is already a low score, so a single mistake never counts against anyone. */
const under = (list: Sheet[], line: number) => mean(list) < line && mistakes(list) >= 2
const join = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)
const say = (s: Sheet) => `${s.id} (${pct(s.right / s.total)})`
const sayDay = (p: Packet) => `Day ${p.day} was ${pct(p.score)}`
const lowly = (p: Packet) => (p.low.length ? `, with ${join(p.low.map(say))} hardest` : '')

export const packetsOf = (sheets: Sheet[]): Packet[] => [...new Set(sheets.map((s) => s.day))].sort((a, b) => a - b).map((day) => {
  const list = sheets.filter((s) => s.day === day)
  return { day, sheets: list, score: mean(list), low: list.filter((s) => under([s], LOW)), slow: list.filter((s) => s.slow) }
})

/** What the checks saw in one plan's packets. A day is explained by the plainest check that fits it. */
export function examine(sheets: Sheet[]): Finding[] {
  const packets = packetsOf(sheets)
  const found: Finding[] = []
  const flagged = new Set<number>()
  const add = (check: CheckId, days: Packet[], because: string, from?: number, about = days.flatMap((p) => p.low)) => {
    found.push({ check, because, days: days.map((p) => p.day), sheets: about.map((s) => s.id), ...(from === undefined ? {} : { from }) })
    if (from !== undefined) days.forEach((p) => flagged.add(p.day))
  }
  const good = (p: Packet) => !under(p.sheets, GOOD)
  const rough = (p: Packet) => under(p.sheets, LOW)
  const soSo = (p: Packet) => !good(p) && !rough(p)
  const several = (p: Packet) => p.low.length >= Math.max(2, Math.ceil(p.sheets.length * SEVERAL))

  const bad = packets.filter(rough)
  if (bad.length) add('rough', bad, bad.length === 1 ? `${sayDay(bad[0]!)}${lowly(bad[0]!)}.` : `${join(bad.map(sayDay))}.`, bad[0]!.day)

  const patchy = packets.filter((p) => !rough(p) && several(p))
  if (patchy.length) add('several', patchy, `${patchy.map((p) => `Day ${p.day} was ${pct(p.score)} overall, but ${join(p.low.map(say))} were low`).join('. ')}.`, patchy[0]!.day)

  for (let i = 0; i + 1 < packets.length; i++) {
    const pair = packets.slice(i, i + 2)
    if (pair.every((p) => soSo(p) && !flagged.has(p.day))) { add('so-so', pair, `${join(pair.map(sayDay))}.`, pair[0]!.day); break }
  }

  for (let i = 0; i + 1 < packets.length; i++) {
    const pair = packets.slice(i, i + 2)
    if (pair.every((p) => p.slow.length / p.sheets.length >= MOSTLY)) {
      add('slow', pair, `${join(pair.map((p) => `${p.slow.length} of ${p.sheets.length} sheets on day ${p.day}`))} took longer than the goal.`, pair[0]!.day, pair.flatMap((p) => p.slow))
      break
    }
  }

  for (let i = 0; i + 2 < packets.length; i++) {
    const [a, b, c] = packets.slice(i, i + 3) as [Packet, Packet, Packet]
    // A day that still went well is not sent back just for being on the way down.
    const weak = [b, c].filter((p) => !good(p))
    if (a.score > b.score && b.score > c.score && a.score - c.score >= DROP && !good(c) && !flagged.has(weak[0]!.day)) {
      add('slide', weak, `It went ${[a, b, c].map((p) => pct(p.score)).join(', then ')} from day ${a.day} to day ${c.day}.`, weak[0]!.day)
      break
    }
  }

  const last = packets.at(-1)
  if (last && under(last.sheets, FINISH) && !flagged.has(last.day)) add('finish', [last], `${sayDay(last)}${lowly(last)}, and it was the last one.`, last.day)

  const again = packets.find((p) => flagged.has(p.day) && p.sheets.filter((s) => s.repeat).length / p.sheets.length >= MOSTLY)
  if (again) add('still-hard', [again], `Day ${again.day} was mostly repeats, and still ${pct(again.score)}.`, again.day, again.sheets.filter((s) => s.repeat))

  const slips = packets.filter((p) => good(p) && p.low.length === 1 && !flagged.has(p.day))
  if (slips.length) add('one-sheet', slips, `${slips.map((p) => `${say(p.low[0]!)} on day ${p.day}, when the packet was ${pct(p.score)}`).join('. ')}.`)

  const bounced = packets.filter((p, i) => soSo(p) && !flagged.has(p.day) && packets[i + 1] && good(packets[i + 1]!))
  if (bounced.length) add('bounced', bounced, `${bounced.map((p) => { const next = packets[packets.indexOf(p) + 1]!; return `${sayDay(p)}, then day ${next.day} was ${pct(next.score)}` }).join('. ')}.`)
  return found
}

/** Where the checks together would start again: the earliest day any of them points to. */
export const startDay = (findings: Finding[]): number | null => {
  const days = findings.flatMap((f) => (f.from === undefined ? [] : [f.from]))
  return days.length ? Math.min(...days) : null
}
