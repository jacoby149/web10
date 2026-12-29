import { describe, expect, it } from 'vitest'
import { create2048State, hasMoves, maxTileValue, slide, undoMove } from './engine'

describe('2048 engine', () => {
  it('spawns two starter tiles and respects deterministic merges without double-merging', () => {
    const state = create2048State(4, 0, 1234)
    expect(state.tiles).toHaveLength(2)

    state.tiles = [
      { id: 1, value: 2, row: 0, col: 0 },
      { id: 2, value: 2, row: 0, col: 1 },
      { id: 3, value: 2, row: 0, col: 2 },
      { id: 4, value: 2, row: 0, col: 3 },
    ]
    state.nextId = 5
    const res = slide(state, 'left')
    expect(res.moved).toBe(true)
    expect(res.delta).toBe(8)
    expect(state.score).toBe(8)
    expect(res.merges).toHaveLength(2)
    expect(res.merges[0]).toMatchObject({
      fromA: { id: 1, value: 2, row: 0, col: 0 },
      fromB: { id: 2, value: 2, row: 0, col: 1 },
      toRow: 0,
      toCol: 0,
      newValue: 4,
      resultId: 1,
    })
    expect(res.merges[1]).toMatchObject({
      fromA: { id: 3, value: 2, row: 0, col: 2 },
      fromB: { id: 4, value: 2, row: 0, col: 3 },
      toRow: 0,
      toCol: 1,
      newValue: 4,
      resultId: 3,
    })
    const row0 = state.tiles.filter((t) => t.row === 0 && !t.fresh).sort((a, b) => a.col - b.col)
    expect(row0.map((t) => [t.col, t.value])).toEqual([[0, 4], [1, 4]])
  })

  it('does not spawn a tile or push undo history on a no-op slide', () => {
    const state = create2048State(4, 0, 7)
    state.tiles = [{ id: 1, value: 2, row: 0, col: 0 }]
    const res = slide(state, 'left')
    expect(res.moved).toBe(false)
    expect(state.tiles).toHaveLength(1)
    expect(state.history).toHaveLength(0)
  })

  it('detects winning 2048 tile and allows keeping going', () => {
    const state = create2048State(4, 0, 99)
    state.tiles = [
      { id: 1, value: 1024, row: 1, col: 0 },
      { id: 2, value: 1024, row: 1, col: 1 },
    ]
    state.nextId = 3
    const res = slide(state, 'left')
    expect(res.reached2048).toBe(true)
    expect(state.won).toBe(true)
    expect(maxTileValue(state)).toBe(2048)
    state.keepGoing = true
    expect(state.over).toBe(false)
  })

  it('marks the run unranked after undo and restores prior score and tiles', () => {
    const state = create2048State(4, 0, 55)
    state.tiles = [
      { id: 1, value: 4, row: 0, col: 0 },
      { id: 2, value: 4, row: 0, col: 1 },
    ]
    state.nextId = 3
    slide(state, 'left')
    expect(state.score).toBe(8)
    expect(state.ranked).toBe(true)

    expect(undoMove(state)).toBe(true)
    expect(state.score).toBe(0)
    expect(state.tiles).toHaveLength(2)
    expect(state.ranked).toBe(false)
  })

  it('detects true game over on a deadlocked board and supports 5x5', () => {
    const full: Array<{ id: number; value: number; row: number; col: number }> = []
    let id = 1
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        full.push({ id: id++, value: ((r + c) % 2 === 0 ? 2 : 4), row: r, col: c })
      }
    }
    expect(hasMoves(4, full)).toBe(false)
    full[0]!.value = full[1]!.value
    expect(hasMoves(4, full)).toBe(true)

    const big = create2048State(5, 0, 88)
    expect(big.size).toBe(5)
    expect(big.tiles).toHaveLength(2)
  })
})
