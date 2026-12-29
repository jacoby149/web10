import { describe, expect, it } from 'vitest'
import { computeStandings, ordinal, rankDeltas, readRoundMins, streakCallout, summarizeLead, visibleBoardRows, type ScoreEntry } from './standings'

const player = (id: string, points: number, extra: Partial<ScoreEntry> = {}): ScoreEntry => ({
  id,
  name: id,
  color: 0,
  bot: true,
  slot: 0,
  points,
  taken: 0,
  banks: 0,
  streak: 0,
  bestStreak: 0,
  ...extra,
})

describe('computeStandings', () => {
  it('leaves everyone un-crowned at 0–0 and summarizes an all-tied start', () => {
    const rows = computeStandings([player('a', 0, { slot: 0 }), player('b', 0, { slot: 1 })], 'a')
    expect(rows.every((r) => !r.isLeader && r.tied && r.rank === 1 && r.barShare === 0 && r.deltaLabel === '')).toBe(true)
    expect(summarizeLead(rows)).toEqual({ text: 'All tied · 0–0', tone: 'tie' })
  })

  it('computes sole lead margin, gaps behind leader, ties, and progress shares', () => {
    const rows = computeStandings([
      player('me', 7, { slot: 0 }),
      player('bot1', 4, { slot: 1, taken: 2 }),
      player('bot2', 4, { slot: 2, taken: 0 }),
      player('bot3', 2, { slot: 3 }),
    ], 'me')
    expect(rows.map((r) => [r.id, r.rank, r.tied, r.isLeader, r.deltaLabel])).toEqual([
      ['me', 1, false, true, '+3'],
      ['bot2', 2, true, false, '-3'],
      ['bot1', 2, true, false, '-3'],
      ['bot3', 4, false, false, '-5'],
    ])
    expect(rows[0]!.leadMargin).toBe(3)
    expect(rows[0]!.barShare).toBe(1)
    expect(rows[3]!.barShare).toBeCloseTo(2 / 7, 4)
    expect(summarizeLead(rows)).toEqual({ text: 'Ahead by 3', tone: 'ahead' })
  })

  it('warns when a chaser is close or when tied or behind', () => {
    const close = computeStandings([player('me', 5, { slot: 0 }), player('Blobert', 4, { slot: 1 })], 'me')
    expect(summarizeLead(close)).toEqual({ text: 'Ahead +1 · Blobert close', tone: 'ahead' })

    const tied = computeStandings([player('me', 5, { slot: 0 }), player('Blobert', 5, { slot: 1 })], 'me')
    expect(tied.map((r) => r.deltaLabel)).toEqual(['TIE', 'TIE'])
    expect(summarizeLead(tied)).toEqual({ text: 'Tied for 1st', tone: 'tie' })

    const behind = computeStandings([player('Blobert', 8, { slot: 0 }), player('me', 5, { slot: 1 })], 'me')
    expect(summarizeLead(behind)).toEqual({ text: '3 behind Blobert', tone: 'behind' })
  })
})

describe('visibleBoardRows and rankDeltas', () => {
  it('always keeps `me` visible inside compact boards', () => {
    const rows = computeStandings([
      player('p1', 10, { slot: 0 }),
      player('p2', 8, { slot: 1 }),
      player('p3', 6, { slot: 2 }),
      player('p4', 4, { slot: 3 }),
      player('me', 1, { slot: 4 }),
    ], 'me')
    expect(visibleBoardRows(rows, 3).map((r) => r.id)).toEqual(['p1', 'p2', 'me'])
    expect(visibleBoardRows(rows, 6).map((r) => r.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'me'])
  })

  it('reports positive deltas for climbs and negative deltas for drops', () => {
    const prev = new Map([['me', 3], ['a', 1], ['b', 2]])
    const next = computeStandings([player('me', 5, { slot: 0 }), player('b', 4, { slot: 1 }), player('a', 3, { slot: 2 })], 'me')
    const delta = rankDeltas(prev, next)
    expect(delta.get('me')).toBe(2)
    expect(delta.get('a')).toBe(-2)
    expect(delta.has('b')).toBe(false)
  })
})

describe('helpers', () => {
  it('formats ordinals cleanly including 11th/12th/13th', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st'])
  })

  it('validates round lengths and defaults to 10 minutes', () => {
    expect(readRoundMins('3')).toBe(3)
    expect(readRoundMins('5')).toBe(5)
    expect(readRoundMins('10')).toBe(10)
    expect(readRoundMins('99')).toBe(10)
    expect(readRoundMins(null)).toBe(10)
  })

  it('produces escalating streak callouts', () => {
    expect(streakCallout(1, false).title).toBe('Splat! +1')
    expect(streakCallout(1, true).title).toBe('Bank shot! +2')
    expect(streakCallout(2, false).title).toBe('Double splat!')
    expect(streakCallout(3, false).title).toBe('Paint frenzy!')
    expect(streakCallout(5, true)).toEqual({ title: 'Unstoppable!', sub: 'Bank shot +2 · 5 streak' })
  })
})
