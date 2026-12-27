import { describe, expect, it } from 'vitest'
import { GAMES, SCORE_SERVICE, buildFaceQuery, buildScoreQuery, followersGroupFor, formatScore, parseFollowedUsers, safeHttpUrl } from './leaderboard'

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

  it('builds safe D73 score queries for Everyone and Following (no profile join)', () => {
    const everyone = buildScoreQuery('tetris', 'desc')
    expect(everyone).toContain(`FROM ${SCORE_SERVICE}`)
    expect(everyone).toContain("WHERE JSONExtractString(body, 'game') = 'tetris'")
    expect(everyone).toContain('ORDER BY score DESC')
    expect(everyone).not.toContain('author_key IN')
    // `profile` docs are not on the discover board — identities are a
    // separate face read, so the score query must never touch the service.
    expect(everyone).not.toContain('profile')

    const following = buildScoreQuery('minesweeper', 'asc', ['alice', 'bob'])
    expect(following).toContain("AND author_key IN ('alice', 'bob')")
    expect(following).toContain('ORDER BY score ASC')
  })

  it('rejects unsafe game slugs and empty author lists', () => {
    expect(() => buildScoreQuery("tetris'; DROP TABLE", 'desc')).toThrow()
    expect(() => buildScoreQuery('snake', 'desc', ["bad'user"])).toThrow()
  })

  it('builds the profile face query for score-row authors (bare and qualified keys)', () => {
    const sql = buildFaceQuery(['alice', 'bob'])
    expect(sql).toContain('FROM profile')
    expect(sql).toContain("WHERE author_key IN ('alice', 'bob')")
    expect(sql).toContain('QUALIFY row_number() OVER (PARTITION BY author_key ORDER BY created_at DESC) = 1')

    // Cross-node qualified author keys pass through escaped, single-quoted.
    const qualified = buildFaceQuery(['api.other.app/users/alice', "bad'name"])
    expect(qualified).toContain("'api.other.app/users/alice'")
    expect(qualified).not.toContain("bad'name")

    expect(() => buildFaceQuery([])).toThrow()
  })

  it('derives followers group IDs for local and cross-node authors', () => {
    expect(followersGroupFor('jacoby149', 'api.web10.app')).toBe('api.web10.app/groups/users/jacoby149/followers')
    expect(followersGroupFor('api.other.app/users/alice', 'api.web10.app')).toBe('api.other.app/groups/users/alice/followers')
    expect(followersGroupFor("bad'/name", 'api.web10.app')).toBeNull()
    expect(followersGroupFor('alice', 'bad host!')).toBeNull()
    expect(followersGroupFor(null, 'api.web10.app')).toBeNull()
  })

  it('allows only credential-free http/https URLs', () => {
    expect(safeHttpUrl('https://social.web10.app/u/alice')).toBe('https://social.web10.app/u/alice')
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('https://user:pass@evil.example/')).toBeNull()
  })

  it('covers the 10 score games and formats scores cleanly', () => {
    expect(Object.keys(GAMES)).toHaveLength(10)
    expect(formatScore(1240, 'pts')).toBe('1,240 pts')
    expect(formatScore(42, 's')).toBe('42 s')
  })

  it('keeps the stateful worlds off the leaderboard — they save a world, not a high score', () => {
    expect(Object.keys(GAMES)).not.toContain('dreamcast-rpg')
    expect(Object.keys(GAMES)).not.toContain('web10-worlds')
    expect(Object.values(GAMES).map((g) => g.slug)).not.toContain('dreamcast-rpg')
    expect(Object.keys(GAMES)).toHaveLength(10)
    for (const [key, game] of Object.entries(GAMES)) expect(game.slug).toBe(key)
  })
})
