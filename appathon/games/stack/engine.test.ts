import { describe, expect, it } from 'vitest'
import {
  BASE_SIZE,
  DEATH_LOCKOUT_MS,
  GROWTH_STREAK,
  PERFECT_EPS,
  canRestart,
  createStackState,
  dropSlab,
  stepStack,
} from './engine'

describe('stack engine', () => {
  it('starts on first tap and spawns an alternating X-axis moving slab', () => {
    const state = createStackState(3)
    expect(state.phase).toBe('ready')
    expect(dropSlab(state).action).toBe('started')
    expect(state.phase).toBe('playing')
    expect(state.moving?.axis).toBe('x')
  })

  it('snaps perfect alignments, builds streak, and grows back after 3 perfects', () => {
    const state = createStackState(0)
    dropSlab(state)
    // First slab slightly sliced so growth can be verified
    state.moving!.x = 20
    const cut = dropSlab(state)
    expect(cut.action).toBe('landed')
    const afterCut = state.stack[state.stack.length - 1]!.w
    expect(afterCut).toBe(BASE_SIZE - 20)
    expect(state.debris).toHaveLength(1)

    for (let i = 1; i <= GROWTH_STREAK; i += 1) {
      const top = state.stack[state.stack.length - 1]!
      state.moving!.x = top.x + (PERFECT_EPS - 0.5)
      state.moving!.z = top.z
      const res = dropSlab(state)
      expect(res.action).toBe('perfect')
      expect(res.streak).toBe(i)
    }
    expect(state.stack[state.stack.length - 1]!.w).toBeGreaterThan(afterCut)
  })

  it('misses completely when overhang equals or exceeds base span and respects lockout', () => {
    const state = createStackState(1)
    dropSlab(state)
    state.moving!.x = BASE_SIZE + 5
    const res = dropSlab(state)
    expect(res.action).toBe('missed')
    expect(state.phase).toBe('dead')
    expect(canRestart(state)).toBe(false)

    stepStack(state, (DEATH_LOCKOUT_MS + 20) / 1000)
    expect(canRestart(state)).toBe(true)
  })

  it('bounces moving slab smoothly inside swing limits', () => {
    const state = createStackState(0)
    dropSlab(state)
    for (let i = 0; i < 400; i += 1) stepStack(state, 1 / 60)
    expect(Math.abs(state.moving!.x)).toBeLessThanOrEqual(124.01)
  })
})
