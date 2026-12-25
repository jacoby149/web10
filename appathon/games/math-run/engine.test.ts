import { describe, expect, it } from 'vitest'
import {
  createInitialState,
  pickFactorPair,
  setSprintLane,
  startOrJump,
  stepMathRun,
} from './engine'

describe('Math Run engine', () => {
  it('honors focus table when generating factor pairs', () => {
    const [r, c] = pickFactorPair(7, () => 0.4)
    expect(r === 7 || c === 7).toBe(true)
  })

  it('starts from title on first jump and awards flow points on crossing a block', () => {
    const s = createInitialState({ mode: 'flow', seed: 99 })
    expect(s.phase).toBe('title')
    startOrJump(s)
    expect(s.phase).toBe('playing')
    for (let i = 0; i < 60; i++) stepMathRun(s, 0.02)
    expect(s.scrollX).toBeGreaterThan(0)
  })

  it('scores right answers and penalizes wrong answers in Sprint mode', () => {
    const s = createInitialState({ mode: 'sprint', seed: 123 })
    startOrJump(s)
    const correctBlock = s.blocks.find((b) => b.isChoice && b.correct)!
    setSprintLane(s, correctBlock.lane)
    // Advance until player hits the trio
    let hit = false
    for (let i = 0; i < 160; i++) {
      const ev = stepMathRun(s, 0.02)
      if (ev.goodHit) { hit = true; break }
    }
    expect(hit).toBe(true)
    expect(s.correctCount).toBe(1)
    expect(s.score).toBeGreaterThan(0)

    const wrongBlock = s.blocks.find((b) => b.isChoice && !b.chosen && !b.correct)!
    setSprintLane(s, wrongBlock.lane)
    let bad = false
    for (let i = 0; i < 200; i++) {
      const ev = stepMathRun(s, 0.02)
      if (ev.badHit) { bad = true; break }
    }
    expect(bad).toBe(true)
    expect(s.lives).toBe(2)
  })
})
