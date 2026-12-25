import { describe, expect, it } from 'vitest'
import {
  WORLD_H,
  cleanLibraryText,
  createInitialState,
  requestJump,
  stepGame,
  tokenizeBook,
} from './engine'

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
})
