export interface ScoreEntry {
  id: string
  name: string
  color: number
  bot: boolean
  slot: number
  points: number
  taken: number
  banks: number
  streak: number
  bestStreak: number
}

export interface StandingRow extends ScoreEntry {
  /** 1-based competition rank (ties share a rank). */
  rank: number
  /** Visual order position (1..n). */
  place: number
  /** True when another player has the exact same point total. */
  tied: boolean
  /** True only when strictly above 0 and tied for or holding the highest score. */
  isLeader: boolean
  isMe: boolean
  /** Negative when behind the leader, 0 when leading or tied for 1st. */
  gapToLeader: number
  /** Positive lead margin over 2nd place for a sole leader, 0 otherwise. */
  leadMargin: number
  /** 0..1 progress relative to the leader's score (for live bar fills). */
  barShare: number
  /** Explicit non-color cue for ahead/behind status. */
  deltaLabel: string
}

export type LeadTone = 'ahead' | 'tie' | 'behind'
export interface LeadSummary { text: string; tone: LeadTone }

export const ROUND_MINS = [3, 5, 10] as const
export type RoundMins = typeof ROUND_MINS[number]
export const DEFAULT_MINS: RoundMins = 10

export function readRoundMins(raw: string | null | undefined): RoundMins {
  const value = Number(raw)
  return (ROUND_MINS as readonly number[]).includes(value) ? value as RoundMins : DEFAULT_MINS
}

export const ordinal = (n: number): string => {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  return `${n}${(['th', 'st', 'nd', 'rd'] as const)[n % 10] ?? 'th'}`
}

export function computeStandings(players: readonly ScoreEntry[], meId: string): StandingRow[] {
  const sorted = [...players].sort((a, b) => b.points - a.points || a.taken - b.taken || a.slot - b.slot)
  if (!sorted.length) return []
  const top = sorted[0]!.points
  const second = sorted[1]?.points ?? 0
  const soleLead = top > 0 && top > second
  const counts = new Map<number, number>()
  for (const player of sorted) counts.set(player.points, (counts.get(player.points) ?? 0) + 1)

  let rank = 1
  return sorted.map((player, index) => {
    if (index > 0 && player.points < sorted[index - 1]!.points) rank = index + 1
    const tied = (counts.get(player.points) ?? 0) > 1
    const isLeader = top > 0 && player.points === top
    const gapToLeader = player.points - top
    const leadMargin = isLeader && soleLead ? top - second : 0
    const barShare = top > 0 ? Math.max(0.06 * Number(player.points > 0), player.points / top) : 0
    let deltaLabel = ''
    if (top > 0) {
      if (isLeader && soleLead) deltaLabel = `+${leadMargin}`
      else if (isLeader) deltaLabel = 'TIE'
      else deltaLabel = `${gapToLeader}`
    }
    return {
      ...player,
      rank,
      place: index + 1,
      tied,
      isLeader,
      isMe: player.id === meId,
      gapToLeader,
      leadMargin,
      barShare,
      deltaLabel,
    }
  })
}

export function summarizeLead(rows: readonly StandingRow[]): LeadSummary {
  if (!rows.length) return { text: 'Waiting…', tone: 'tie' }
  const top = rows[0]!
  const me = rows.find((row) => row.isMe)
  if (!me || top.points === 0) return { text: 'All tied · 0–0', tone: 'tie' }
  if (me.isLeader) {
    if (me.leadMargin > 0) {
      const chaser = rows.find((row) => !row.isMe)
      return chaser && me.leadMargin <= 2
        ? { text: `Ahead +${me.leadMargin} · ${chaser.name} close`, tone: 'ahead' }
        : { text: `Ahead by ${me.leadMargin}`, tone: 'ahead' }
    }
    return { text: 'Tied for 1st', tone: 'tie' }
  }
  const gap = Math.abs(me.gapToLeader)
  return { text: `${gap} behind ${top.name}`, tone: 'behind' }
}

/** Keeps the top rows and always pins `me` into compact mobile views so you always see who's ahead and where you stand. */
export function visibleBoardRows(rows: readonly StandingRow[], maxRows: number): StandingRow[] {
  if (rows.length <= maxRows) return [...rows]
  const top = rows.slice(0, maxRows)
  if (top.some((row) => row.isMe)) return top
  const me = rows.find((row) => row.isMe)
  if (!me) return top
  return [...rows.slice(0, Math.max(1, maxRows - 1)), me]
}

/** Positive means the player moved up (e.g. 3rd -> 1st = +2), negative means they dropped. */
export function rankDeltas(prev: ReadonlyMap<string, number>, next: readonly StandingRow[]): Map<string, number> {
  const changes = new Map<string, number>()
  for (const row of next) {
    const before = prev.get(row.id)
    if (before !== undefined && before !== row.rank) changes.set(row.id, before - row.rank)
  }
  return changes
}

export function streakCallout(streak: number, bank: boolean): { title: string; sub: string } {
  if (streak >= 5) return { title: 'Unstoppable!', sub: bank ? `Bank shot +2 · ${streak} streak` : `${streak} in a row!` }
  if (streak === 4) return { title: 'On fire!', sub: bank ? `Bank shot +2 · 4 streak` : '4 in a row!' }
  if (streak === 3) return { title: 'Paint frenzy!', sub: bank ? `Bank shot +2 · 3 streak` : '3 in a row!' }
  if (streak === 2) return { title: bank ? 'Bank shot! +2' : 'Double splat!', sub: bank ? '2 in a row!' : '+1 · 2 streak' }
  return { title: bank ? 'Bank shot! +2' : 'Splat! +1', sub: '' }
}
