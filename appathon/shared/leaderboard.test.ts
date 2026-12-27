import { describe, expect, it } from 'vitest'
import {
  GAMES,
  SCORE_SERVICE,
  buildScoreQuery,
  formatScore,
  modeLabel,
  parseFollowedUsers,
  resolveScoreMode,
  safeHttpUrl,
} from './leaderboard'

describe('web10 social leaderboard helpers', () => {
  it('extracts unique safe usernames from /followers group IDs', () => {
    expect(parseFollowedUsers([
      { group_id: 'web10.app/groups/users/alice/followers' },
      { group_id: 'web10.app/groups/users/bob/followers' },
      { group_id: 'web10.app/groups/users/alice/followers' },
      { group_id: 'web10.app/groups/web10/discover' },
      { group_id: "web10.app/groups/users/bad'quote/followers" },
      { group_id: null },
    ])).toEqual(['alice', 'bob'])
  })

  it('builds safe D73 queries for Everyone and Following with per-mode separation', () => {
    const everyone = buildScoreQuery('tetris', 'desc')
    expect(everyone).toContain(`FROM ${SCORE_SERVICE}`)
    expect(everyone).toContain("WHERE JSONExtractString(body, 'game') = 'tetris'")
    expect(everyone).toContain("PARTITION BY author_key, JSONExtractString(body, 'mode')")
    expect(everyone).toContain('ORDER BY score DESC')
    expect(everyone).not.toContain('author_key IN')
    expect(everyone).not.toContain("JSONExtractString(body, 'mode') =")

    const expert = buildScoreQuery('minesweeper', 'asc', ['alice', 'bob'], 'expert')
    expect(expert).toContain("WHERE JSONExtractString(body, 'game') = 'minesweeper' AND JSONExtractString(body, 'mode') = 'expert' AND author_key IN ('alice', 'bob')")
    expect(expert).toContain("PARTITION BY author_key, JSONExtractString(body, 'mode')")
    expect(expert).toContain('ORDER BY score ASC')
  })

  it('rejects unsafe game slugs, modes, and empty author lists', () => {
    expect(() => buildScoreQuery("tetris'; DROP TABLE", 'desc')).toThrow()
    expect(() => buildScoreQuery('minesweeper', 'asc', undefined, "expert'; DROP")).toThrow()
    expect(() => buildScoreQuery('snake', 'desc', ["bad'user"])).toThrow()
  })

  it('resolves and labels modes for multi-mode games', () => {
    const mine = GAMES.minesweeper!
    expect(mine.modes?.map((m) => m.id)).toEqual(['beginner', 'intermediate', 'expert'])
    expect(resolveScoreMode(mine, 'expert')).toBe('expert')
    expect(resolveScoreMode(mine, 'unknown')).toBe('beginner')
    expect(modeLabel(mine, 'intermediate')).toBe('Intermediate')
    expect(resolveScoreMode(GAMES.tetris!, 'anything')).toBeUndefined()
    expect(GAMES.snake!.modes?.map((m) => m.id)).toEqual(['walls', 'wrap'])
    expect(GAMES.solitaire!.modes?.map((m) => m.id)).toEqual(['draw-1', 'draw-3'])
    expect(GAMES.spider!.modes?.map((m) => m.id)).toEqual(['1-suit', '2-suit', '4-suit'])
    expect(GAMES['diggity-run']!.modes?.map((m) => m.id)).toEqual(['run', 'read'])
    expect(GAMES['math-run']!.modes?.map((m) => m.id)).toEqual([
      'mix', '2x', '3x', '4x', '5x', '6x', '7x', '8x', '9x', '10x', '11x', '12x',
    ])
  })

  it('allows only credential-free http/https URLs', () => {
    expect(safeHttpUrl('https://social.web10.app/u/alice')).toBe('https://social.web10.app/u/alice')
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('https://user:pass@evil.example/')).toBeNull()
  })

  it('covers all 12 games and formats scores cleanly', () => {
    expect(Object.keys(GAMES)).toHaveLength(12)
    expect(formatScore(1240, 'pts')).toBe('1,240 pts')
    expect(formatScore(42, 's')).toBe('42 s')
  })
})
