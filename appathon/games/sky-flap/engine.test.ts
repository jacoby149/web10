import { describe, expect, it } from 'vitest'
import {
  BIRD_HIT_R,
  BIRD_X,
  DEATH_LOCKOUT_MS,
  FIXED_DT,
  FLAP_VELOCITY,
  PIPE_W,
  PLAY_H,
  canRestart,
  createSkyFlapState,
  currentGap,
  currentSpeed,
  flap,
  resetRound,
  stepSkyFlap,
} from './engine'

describe('sky-flap engine', () => {
  it('starts in ready phase and transitions to playing on first flap with pipes spawned', () => {
    const state = createSkyFlapState(5, 12345)
    expect(state.phase).toBe('ready')
    expect(flap(state)).toBe(true)
    expect(state.phase).toBe('playing')
    expect(state.birdVy).toBe(FLAP_VELOCITY)
    expect(state.pipes.length).toBeGreaterThanOrEqual(2)
  })

  it('scores when a pipe passes the bird and detects beating personal best', () => {
    const state = createSkyFlapState(1, 99)
    flap(state)
    state.pipes = [{ id: 1, x: BIRD_X - PIPE_W - 1, gapY: PLAY_H * 0.45, gapH: 180, scored: false }]
    state.birdY = PLAY_H * 0.45
    const ev1 = stepSkyFlap(state, FIXED_DT)
    expect(ev1.scored).toBe(true)
    expect(ev1.beatBest).toBe(false)
    expect(state.score).toBe(1)

    state.pipes.push({ id: 2, x: BIRD_X - PIPE_W - 1, gapY: PLAY_H * 0.45, gapH: 180, scored: false })
    const ev2 = stepSkyFlap(state, FIXED_DT)
    expect(ev2.scored).toBe(true)
    expect(ev2.beatBest).toBe(true)
    expect(state.score).toBe(2)
    expect(state.best).toBe(2)
  })

  it('uses a forgiving hitbox and kills on direct pipe or ground collision', () => {
    const state = createSkyFlapState(0, 77)
    flap(state)
    state.pipes = [{ id: 1, x: BIRD_X - PIPE_W / 2, gapY: 300, gapH: 140, scored: false }]
    // Inside gap edge with generous margin
    state.birdY = 230 + BIRD_HIT_R + 4
    state.birdVy = 0
    expect(stepSkyFlap(state, FIXED_DT).hit).toBe(false)

    // Direct hit inside upper pipe
    state.birdY = 120
    expect(stepSkyFlap(state, FIXED_DT).hit).toBe(true)
    expect(state.phase).toBe('dead')
    expect(state.hitType).toBe('pipe')
    expect(flap(state)).toBe(false)
  })

  it('enforces a brief death lockout before quick restart and clamps difficulty curve', () => {
    const state = createSkyFlapState(4, 11)
    flap(state)
    state.birdVy = 0
    state.birdY = PLAY_H - 5
    stepSkyFlap(state, FIXED_DT)
    expect(state.phase).toBe('dead')
    expect(canRestart(state)).toBe(false)

    stepSkyFlap(state, (DEATH_LOCKOUT_MS + 20) / 1000)
    expect(canRestart(state)).toBe(true)

    const next = resetRound(state)
    expect(next.phase).toBe('ready')
    expect(next.score).toBe(0)
    expect(next.best).toBe(4)

    expect(currentGap(0)).toBeGreaterThan(currentGap(100))
    expect(currentGap(500)).toBe(currentGap(1000))
    expect(currentSpeed(500)).toBe(currentSpeed(1000))
  })

  it('keeps spawned pipe vertical jumps within a fair playable range', () => {
    const state = createSkyFlapState(0, 4242)
    flap(state)
    for (let i = 0; i < 60; i += 1) {
      const prev = state.pipes[state.pipes.length - 1]!
      state.pipes = [prev]
      state.pipes[0]!.x = 0
      stepSkyFlap(state, FIXED_DT)
      if (state.pipes.length >= 2) {
        const a = state.pipes[0]!
        const b = state.pipes[1]!
        expect(Math.abs(a.gapY - b.gapY)).toBeLessThanOrEqual(138.01)
      }
      state.phase = 'playing'
    }
  })
})
