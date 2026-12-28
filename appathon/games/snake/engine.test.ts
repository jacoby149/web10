import { describe, expect, it } from 'vitest'
import { COLS, FOOD_POINTS, ROWS, createState, freeCell, step, stepDelay, turn, type SnakeState } from './engine'

const first = (): number => 0
const playing = (over: Partial<SnakeState> = {}): SnakeState => ({ ...createState(), status: 'playing', ...over })

describe('Snake rules', () => {
  it('waits for the first turn, then moves one cell without growing', () => {
    expect(step(createState(), first)).toEqual(createState())
    const moved = step(turn(createState(), 'up'), first)
    expect(moved.snake[0]).toEqual({ x: 5, y: 6 })
    expect(moved.snake).toHaveLength(4)
  })

  it('keeps two quick turns and ignores reversing', () => {
    let state = turn(turn(playing(), 'up'), 'left')
    expect(state.queue).toEqual(['up', 'left'])
    state = step(step(state, first), first)
    expect(state.snake[0]).toEqual({ x: 4, y: 6 })
    expect(turn(playing(), 'left').queue).toEqual([])
  })

  it('grows by exactly one per apple, keeps only one food item, and moves it off the snake', () => {
    let state = playing({ food: { x: 6, y: 7 } })
    for (let i = 1; i <= 6; i += 1) {
      const head = state.snake[0]!
      const nextFood = { x: head.x + 1, y: head.y }
      state = step({ ...state, food: nextFood, direction: 'right', queue: [] }, first)
      expect(state.snake).toHaveLength(4 + i)
      expect(state.eaten).toBe(i)
      expect(state.score).toBe(i * FOOD_POINTS)
      expect(state.snake).not.toContainEqual(state.food)
      expect('pie' in state).toBe(false)
    }
  })

  it('ends at the edge, or comes back on the other side', () => {
    const snake = [{ x: COLS - 1, y: 3 }, { x: COLS - 2, y: 3 }]
    expect(step(playing({ snake }), first).status).toBe('over')
    const wrapped = step(playing({ snake, edges: 'wrap' }), first)
    expect(wrapped.status).toBe('playing')
    expect(wrapped.snake[0]).toEqual({ x: 0, y: 3 })
  })

  it('may follow its own tail but not bite its body', () => {
    const loop = [{ x: 4, y: 4 }, { x: 4, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 4 }]
    expect(step(playing({ snake: loop }), first).status).toBe('playing')
    expect(step(playing({ snake: [...loop, { x: 6, y: 4 }] }), first).status).toBe('over')
  })

  it('wins by filling the board', () => {
    const cells = Array.from({ length: ROWS }, (_, y) => Array.from({ length: COLS }, (_, x) => ({ x: y % 2 ? COLS - 1 - x : x, y }))).flat()
    const food = cells[0]!
    const state = step(playing({ snake: cells.slice(1), direction: 'left', food }), first)
    expect(state.status).toBe('won')
    expect(freeCell(state.snake, first)).toBeNull()
  })

  it('speeds up smoothly to a limit', () => {
    expect(stepDelay(10)).toBeLessThan(stepDelay(0))
    expect(stepDelay(500)).toBe(76)
  })
})
