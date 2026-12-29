import { describe, expect, it } from 'vitest'
import {
  GAMES,
  SCORE_SERVICE,
  buildFaceQuery,
  buildScoreQuery,
  followersGroupFor,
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

  it('builds safe D73 score queries for Everyone and Following with per-mode separation (no profile join)', () => {
    const everyone = buildScoreQuery('stack', 'desc')
    expect(everyone).toContain(`FROM ${SCORE_SERVICE}`)
    expect(everyone).toContain("WHERE JSONExtractString(body, 'game') = 'stack'")
    expect(everyone).toContain("PARTITION BY author_key, JSONExtractString(body, 'mode')")
    expect(everyone).toContain('ORDER BY score DESC')
    expect(everyone).not.toContain('author_key IN')
    expect(everyone).not.toContain("JSONExtractString(body, 'mode') =")
    // `profile` docs are not on the discover board — identities are a
    // separate face read, so the score query must never touch the service.
    expect(everyone).not.toContain('profile')

    const expert = buildScoreQuery('minesweeper', 'asc', ['alice', 'bob'], 'expert')
    expect(expert).toContain("WHERE JSONExtractString(body, 'game') = 'minesweeper' AND JSONExtractString(body, 'mode') = 'expert' AND author_key IN ('alice', 'bob')")
    expect(expert).toContain("PARTITION BY author_key, JSONExtractString(body, 'mode')")
    expect(expert).toContain('ORDER BY score ASC')
  })

  it('rejects unsafe game slugs, modes, and empty author lists', () => {
    expect(() => buildScoreQuery("stack'; DROP TABLE", 'desc')).toThrow()
    expect(() => buildScoreQuery('minesweeper', 'asc', undefined, "expert'; DROP")).toThrow()
    expect(() => buildScoreQuery('snake', 'desc', ["bad'user"])).toThrow()
  })

  it('ignores Spider starting score of 500 before any move is made', () => {
    const prevDoc = globalThis.document
    const stubDoc = (values: Record<string, string>) => ({
      querySelector: (selector: string) => {
        if (selector in values) {
          return {
            textContent: values[selector],
            dataset: { suitCount: '2' },
            getAttribute: () => 'true',
          }
        }
        return null
      },
    })
    try {
      ;(globalThis as { document: unknown }).document = stubDoc({ '#spider-moves': '0', '#spider-score': '500' })
      expect(GAMES.spider!.read()).toBeNull()

      ;(globalThis as { document: unknown }).document = stubDoc({
        '#spider-moves': '1',
        '#spider-score': '499',
        '[data-suit-count][aria-pressed="true"]': '',
      })
      expect(GAMES.spider!.read()).toEqual({ score: 499, mode: '2-suit' })
    } finally {
      ;(globalThis as { document: unknown }).document = prevDoc
    }
  })

  it('resolves and labels modes for multi-mode games', () => {
    const mine = GAMES.minesweeper!
    expect(mine.modes?.map((m) => m.id)).toEqual(['beginner', 'intermediate', 'expert'])
    expect(resolveScoreMode(mine, 'expert')).toBe('expert')
    expect(resolveScoreMode(mine, 'unknown')).toBe('beginner')
    expect(modeLabel(mine, 'intermediate')).toBe('Intermediate')
    expect(resolveScoreMode(GAMES.stack!, 'anything')).toBeUndefined()
    expect(GAMES.snake!.modes?.map((m) => m.id)).toEqual(['classic', 'bonus'])
    expect(resolveScoreMode(GAMES.snake!, 'bonus')).toBe('bonus')
    expect(resolveScoreMode(GAMES.snake!, 'unknown')).toBe('classic')
    expect(GAMES.solitaire!.modes?.map((m) => m.id)).toEqual(['draw-1', 'draw-3'])
    expect(GAMES.spider!.modes?.map((m) => m.id)).toEqual(['1-suit', '2-suit', '4-suit'])
    expect(GAMES['bubble-shooter']!.modes?.map((m) => m.id)).toEqual(['ceiling', 'waves'])
    expect(GAMES['diggity-run']!.modes?.map((m) => m.id)).toEqual(['run', 'read'])
    expect(GAMES['math-run']!.modes?.map((m) => m.id)).toEqual([
      'mix', '2x', '3x', '4x', '5x', '6x', '7x', '8x', '9x', '10x', '11x', '12x',
    ])
    const logic = GAMES['logic-grid']!
    expect(logic.direction).toBe('asc')
    expect(logic.unit).toBe('s')
    expect(logic.modes?.map((m) => m.id)).toEqual(['small', 'medium', 'large'])
    expect(resolveScoreMode(logic, 'large')).toBe('large')
    expect(resolveScoreMode(logic, 'unknown')).toBe('small')
    expect(modeLabel(logic, 'medium')).toBe('Medium')

    const g2048 = GAMES['2048']!
    expect(g2048.modes?.map((m) => m.id)).toEqual(['4x4', '5x5'])
    expect(resolveScoreMode(g2048, '5x5')).toBe('5x5')
    expect(resolveScoreMode(g2048, 'unknown')).toBe('4x4')
    expect(modeLabel(g2048, '4x4')).toBe('4×4')
  })

  it('ignores unranked 2048 runs after undo', () => {
    const prevDoc = globalThis.document
    try {
      ;(globalThis as { document: unknown }).document = {
        querySelector: (selector: string) => {
          if (selector === '#g2048-score') return { textContent: '64', dataset: { ranked: 'false' } }
          return null
        },
      }
      expect(GAMES['2048']!.read()).toBeNull()

      ;(globalThis as { document: unknown }).document = {
        querySelector: (selector: string) => {
          if (selector === '#g2048-score') return { textContent: '64', dataset: { ranked: 'true' } }
          if (selector === '[data-size][aria-pressed="true"]') return { dataset: { size: '5' } }
          return null
        },
      }
      expect(GAMES['2048']!.read()).toEqual({ score: 64, mode: '5x5' })
    } finally {
      ;(globalThis as { document: unknown }).document = prevDoc
    }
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

  it('covers the 15 score games and formats scores cleanly', () => {
    expect(Object.keys(GAMES)).toHaveLength(15)
    expect(formatScore(1240, 'pts')).toBe('1,240 pts')
    expect(formatScore(42, 's')).toBe('42 s')
  })

  it('keeps the stateful worlds off the leaderboard — they save a world, not a high score', () => {
    expect(Object.keys(GAMES)).not.toContain('web10-quest')
    expect(Object.keys(GAMES)).not.toContain('web10-worlds')
    expect(Object.values(GAMES).map((g) => g.slug)).not.toContain('web10-quest')
    expect(Object.keys(GAMES)).toHaveLength(15)
    // Web10 Blocks keeps its pre-rename score id so earlier scores stay on the board.
    for (const [key, game] of Object.entries(GAMES)) expect(game.slug).toBe(key === 'web10-blocks' ? 'block-blast' : key)
  })
})
