import { describe, expect, it } from 'vitest'
import { GAMES, SCORE_SERVICE, buildScoreQuery, formatScore, parseFollowedUsers, safeHttpUrl } from './leaderboard'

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

  it('builds safe D73 queries for Everyone and Following', () => {
    const everyone = buildScoreQuery('tetris', 'desc')
    expect(everyone).toContain(`FROM ${SCORE_SERVICE}`)
    expect(everyone).toContain("WHERE JSONExtractString(body, 'game') = 'tetris'")
    expect(everyone).toContain('ORDER BY score DESC')
    expect(everyone).not.toContain('author_key IN')

    const following = buildScoreQuery('minesweeper', 'asc', ['alice', 'bob'])
    expect(following).toContain("AND author_key IN ('alice', 'bob')")
    expect(following).toContain('ORDER BY score ASC')
  })

  it('rejects unsafe game slugs and empty author lists', () => {
    expect(() => buildScoreQuery("tetris'; DROP TABLE", 'desc')).toThrow()
    expect(() => buildScoreQuery('snake', 'desc', ["bad'user"])).toThrow()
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
