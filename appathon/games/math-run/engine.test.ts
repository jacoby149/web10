import { describe, expect, it } from 'vitest'
import {
  createInitialState,
  pickFactorPair,
  startOrJump,
  stepMathRun,
} from './engine'

describe('Math Run engine', () => {
  it('honors focus table when generating factor pairs', () => {
    const [r, c] = pickFactorPair(7, () => 0.4)
    expect(r === 7 || c === 7).toBe(true)
  })

  it('builds blocks whose product equals rows * cols', () => {
    const s = createInitialState({ focusTable: 6, seed: 42 })
    expect(s.blocks.length).toBeGreaterThan(1)
    for (const b of s.blocks) {
      expect(b.product).toBe(b.rows * b.cols)
    }
    for (const b of s.blocks.slice(1)) {
      expect(b.rows === 6 || b.cols === 6).toBe(true)
    }
  })

  it('starts from title on first jump and awards points when landing on a new block', () => {
    const s = createInitialState({ seed: 99 })
    expect(s.phase).toBe('title')
    startOrJump(s)
    expect(s.phase).toBe('playing')

    let stepped = false
    for (let i = 0; i < 200; i++) {
      // Jump once the player nears the right edge of the current starter block
      const under = s.blocks.find((b) => s.playerX >= b.x && s.playerX <= b.x + b.w)
      if (s.grounded && under && under.x + under.w - s.playerX < 28) {
        startOrJump(s)
      }
      const ev = stepMathRun(s, 0.02)
      if (ev.steppedBlock) { stepped = true; break }
    }
    expect(stepped).toBe(true)
    expect(s.scrollX).toBeGreaterThan(0)
    expect(s.blocksVisited).toBe(1)
    expect(s.streak).toBe(1)
    expect(s.score).toBeGreaterThan(10)
    expect(s.bestScore).toBe(s.score)
  })

  it('supports double-jump and loses lives when falling until game over', () => {
    const s = createInitialState({ seed: 77 })
    startOrJump(s)
    startOrJump(s)
    const firstJump = stepMathRun(s, 0.02)
    expect(firstJump.jumped).toBe(true)
    expect(s.jumpsLeft).toBe(1)

    startOrJump(s)
    const doubleJump = stepMathRun(s, 0.02)
    expect(doubleJump.jumped).toBe(true)
    expect(s.jumpsLeft).toBe(0)

    // Remove upcoming blocks so the player falls cleanly and loses all 3 lives
    s.blocks = []
    let falls = 0
    for (let i = 0; i < 600 && s.phase !== 'over'; i++) {
      const ev = stepMathRun(s, 0.02)
      if (ev.fell) falls++
    }
    expect(falls).toBe(3)
    expect(s.lives).toBe(0)
    expect(s.phase).toBe('over')
  })
})
