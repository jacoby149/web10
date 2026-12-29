import { describe, expect, it } from 'vitest'
import { COLS, PIE_EVERY, PIE_POINTS, PIE_STEPS, ROWS, createState, freeCell, parseMode, step, stepDelay, turn, type GameMode, type SnakeState } from './engine'

const first = (): number => 0
const playing = (over: Partial<SnakeState> = {}, mode: GameMode = 'classic'): SnakeState => ({
  ...createState(mode),
  status: 'playing',
  ...over,
})

describe('Snake rules', () => {
  it('defaults to classic mode and parses URL modes safely', () => {
    expect(createState().mode).toBe('classic')
    expect(parseMode(null)).toBe('classic')
    expect(parseMode('bogus')).toBe('classic')
    expect(parseMode('bonus')).toBe('bonus')
  })

  it('waits for a valid first turn without launching straight on opposite input', () => {
    expect(step(createState(), first)).toEqual(createState())
    expect(turn(createState(), 'left')).toEqual(createState())
    const moved = step(turn(createState(), 'up'), first)
    expect(moved.snake[0]).toEqual({ x: 5, y: 6 })
    expect(moved.snake).toHaveLength(4)
  })

  it('buffers up to three rapid turns, allows correcting a single queued turn, and ignores reversing', () => {
    let state = turn(turn(turn(playing(), 'up'), 'left'), 'down')
    expect(state.queue).toEqual(['up', 'left', 'down'])
    expect(turn(state, 'right').queue).toEqual(['up', 'left', 'down'])
    state = step(step(step(state, first), first), first)
    expect(state.snake[0]).toEqual({ x: 4, y: 7 })
    expect(turn(playing(), 'left').queue).toEqual([])
    expect(turn(turn(playing(), 'up'), 'down').queue).toEqual(['down'])
  })

  it('grows, scores and moves the single apple off the snake in classic mode', () => {
    const state = step(playing({ food: { x: 6, y: 7 } }), first)
    expect(state.snake).toHaveLength(5)
    expect(state.score).toBe(10)
    expect(state.snake).not.toContainEqual(state.food)
    expect(state.pie).toBeNull()
  })

  it('never spawns a 50-point pie in classic mode even on every fifth bite', () => {
    const state = step(playing({ food: { x: 6, y: 7 }, eaten: PIE_EVERY - 1 }, 'classic'), first)
    expect(state.eaten).toBe(PIE_EVERY)
    expect(state.score).toBe(10)
    expect(state.pie).toBeNull()
  })

  it('serves a timed 50-point pie in bonus mode every fifth bite', () => {
    let state = step(playing({ food: { x: 6, y: 7 }, eaten: PIE_EVERY - 1 }, 'bonus'), first)
    expect(state.pie?.left).toBe(PIE_STEPS)
    expect(state.pie).not.toMatchObject(state.food!)
    state = step({ ...state, pie: { x: 7, y: 7, left: 10 } }, first)
    expect(state.score).toBe(10 + PIE_POINTS)
    expect(state.pie).toBeNull()
    expect(step({ ...state, pie: { x: 0, y: 0, left: 1 } }, first).pie).toBeNull()
  })

  it('ends at the edge', () => {
    const snake = [{ x: COLS - 1, y: 3 }, { x: COLS - 2, y: 3 }]
    expect(step(playing({ snake }), first).status).toBe('over')
  })

  it('may follow its own tail but not bite its body', () => {
    const loop = [{ x: 4, y: 4 }, { x: 4, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 4 }]
    expect(step(playing({ snake: loop }), first).status).toBe('playing')
    expect(step(playing({ snake: [...loop, { x: 6, y: 4 }] }), first).status).toBe('over')
  })

  it('wins by filling the field', () => {
    const cells = Array.from({ length: ROWS }, (_, y) => Array.from({ length: COLS }, (_, x) => ({ x: y % 2 ? COLS - 1 - x : x, y }))).flat()
    const food = cells[0]!
    const state = step(playing({ snake: cells.slice(1), direction: 'left', food }), first)
    expect(state.status).toBe('won')
    expect(freeCell(state.snake, first)).toBeNull()
  })

  it('speeds up to a limit', () => {
    expect(stepDelay(10)).toBeLessThan(stepDelay(0))
    expect(stepDelay(500)).toBe(78)
  })
})
