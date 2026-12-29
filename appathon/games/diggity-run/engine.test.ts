import { describe, expect, it } from 'vitest'
import {
  PLAYER_ANCHOR_X,
  WORLD_H,
  cleanLibraryText,
  createInitialState,
  requestJump,
  stepGame,
  syncPlatformsToClock,
  tokenizeBook,
  updateCuesPreservingProgress,
} from './engine'
import { buildBeatCues } from './sync'

describe('Diggity Run engine', () => {
  it('cleans markup and tokenizes text into word platforms with a safe fallback', () => {
    expect(cleanLibraryText('== Chapter 1 == Hello [note] {{tpl}} world')).toBe('Hello world')
    expect(tokenizeBook('  To   be\nor not  ')).toEqual(['To', 'be', 'or', 'not'])
    expect(tokenizeBook('   ').length).toBeGreaterThan(3)
  })

  it('starts on first jump and queues the opening word once', () => {
    const state = createInitialState({ hero: 'kitty', storyId: 'alice' })
    expect(state.phase).toBe('title')
    const started = requestJump(state)
    expect(started.phase).toBe('playing')
    const e1 = stepGame(started, 0.016)
    expect(e1.spokenWords).toContain('Alice')
    const e2 = stepGame(started, 0.016)
    expect(e2.spokenWords).not.toContain('Alice')
  })

  it('supports jump and double-jump while airborne', () => {
    const s = createInitialState({ mode: 'run' })
    s.phase = 'playing'
    requestJump(s)
    const first = stepGame(s, 0.016)
    expect(first.jumped).toBe(true)
    expect(s.grounded).toBe(false)
    requestJump(s)
    const second = stepGame(s, 0.016)
    expect(second.doubleJumped).toBe(true)
  })

  it('bounces gently in read mode without losing lives on fall', () => {
    const s = createInitialState({ mode: 'read' })
    s.phase = 'playing'
    s.playerY = WORLD_H + 120
    const ev = stepGame(s, 0.016)
    expect(ev.fell).toBe(true)
    expect(s.phase).toBe('playing')
    expect(s.lives).toBe(3)
  })

  it('ends run after losing all lives in run mode', () => {
    const s = createInitialState({ mode: 'run' })
    s.phase = 'playing'
    s.lives = 1
    s.playerY = WORLD_H + 120
    stepGame(s, 0.016)
    expect(s.lives).toBe(0)
    expect(s.phase).toBe('over')
  })

  it('positions time-synced audiobook platforms strictly from the audio clock with zero drift', () => {
    const cues = [
      { index: 0, text: 'Call me Ishmael.', startSec: 2, endSec: 4, sentenceEnd: true, paragraphEnd: false, hasStar: false },
      { index: 1, text: 'Some years ago,', startSec: 4, endSec: 6.5, sentenceEnd: false, paragraphEnd: false, hasStar: true },
      { index: 2, text: 'never mind how long.', startSec: 6.5, endSec: 9.5, sentenceEnd: true, paragraphEnd: true, hasStar: false },
    ]
    const s = createInitialState({ storyId: 'audiobook', mode: 'run', cues, timeSynced: true })
    s.phase = 'playing'
    stepGame(s, 0.016, 4.0)
    const p1 = s.platforms.find((p) => p.index === 1)!
    expect(p1.x).toBeCloseTo(PLAYER_ANCHOR_X, 2)
    expect(s.spokenWordIndex).toBe(1)

    // Seeking backwards snaps platforms back with zero drift.
    syncPlatformsToClock(s, 2.0)
    const p0 = s.platforms.find((p) => p.index === 0)!
    expect(p0.x).toBeCloseTo(PLAYER_ANCHOR_X, 2)
    expect(s.spokenWordIndex).toBe(0)
  })

  it('never ends an audiobook chapter on fall even if mode is run', () => {
    const s = createInitialState({ storyId: 'audiobook', mode: 'run', cues: buildBeatCues(60, 2), timeSynced: true })
    s.phase = 'playing'
    s.lives = 1
    s.playerY = WORLD_H + 140
    const ev = stepGame(s, 0.016, 5.0)
    expect(ev.fell).toBe(true)
    expect(s.phase).toBe('playing')
    expect(s.lives).toBe(1)
  })

  it('groups built-in books into phrase platforms instead of single words', () => {
    const s = createInitialState({ storyId: 'alice', usePhrases: true })
    expect(s.words[0]!.split(' ').length).toBeGreaterThanOrEqual(2)
    expect(s.words.length).toBeLessThan(tokenizeBook(s.words.join(' ')).length)
  })

  it('triggers Zen auto-jump when approaching a platform edge', () => {
    const s = createInitialState({ storyId: 'alice', usePhrases: true, autoJump: true })
    s.phase = 'playing'
    const first = s.platforms[0]!
    first.x = s.playerX + 10
    first.width = 76
    const ev = stepGame(s, 0.016)
    expect(ev.jumped).toBe(true)
  })

  it('upgrades cues mid-chapter in place without losing score, combo, or past progress', () => {
    const s = createInitialState({
      storyId: 'audiobook',
      mode: 'read',
      cues: buildBeatCues(60, 2),
      timeSynced: true,
    })
    s.phase = 'playing'
    s.score = 250
    s.combo = 5

    updateCuesPreservingProgress(
      s,
      [
        { index: 0, text: 'Opening phrase.', startSec: 0, endSec: 3, sentenceEnd: true, paragraphEnd: false, hasStar: false },
        { index: 1, text: 'Active phrase right now.', startSec: 3, endSec: 7, sentenceEnd: true, paragraphEnd: false, hasStar: true },
        { index: 2, text: 'Upcoming next phrase.', startSec: 7, endSec: 11, sentenceEnd: true, paragraphEnd: false, hasStar: false },
      ],
      4.5,
    )

    expect(s.score).toBe(250)
    expect(s.combo).toBe(5)
    expect(s.words[1]).toBe('Active phrase right now.')
    expect(s.platforms.find((p) => p.index === 0)?.visited).toBe(true)
    expect(s.platforms.find((p) => p.index === 2)?.visited).toBe(false)
  })
})
