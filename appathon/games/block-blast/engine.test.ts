import { describe, expect, it } from 'vitest'
import {
  BOARD_SIZE,
  SHAPE_POOL,
  canPlace,
  createBlockBlastState,
  placePiece,
  previewClears,
} from './engine'

describe('block-blast engine', () => {
  it('creates an empty 8x8 board with 3 tray pieces', () => {
    const state = createBlockBlastState(100, 42)
    expect(state.board).toHaveLength(BOARD_SIZE)
    expect(state.board[0]).toHaveLength(BOARD_SIZE)
    expect(state.tray).toHaveLength(3)
    expect(state.tray.every((s) => s.piece !== null && !s.used)).toBe(true)
  })

  it('rejects out-of-bounds or overlapping placements', () => {
    const state = createBlockBlastState(0, 7)
    const sq3 = SHAPE_POOL.find((p) => p.id === 'sq3')!
    state.tray[0] = { piece: sq3, used: false }
    expect(canPlace(state.board, sq3, 6, 0)).toBe(false)
    expect(placePiece(state, 0, 6, 0).placed).toBe(false)
    expect(placePiece(state, 0, 0, 0).placed).toBe(true)

    state.tray[1] = { piece: sq3, used: false }
    expect(canPlace(state.board, sq3, 2, 2)).toBe(false)
  })

  it('previews and clears simultaneous row + column with combo bonus', () => {
    const state = createBlockBlastState(0, 123)
    const dot = SHAPE_POOL.find((p) => p.id === 'dot')!
    for (let c = 1; c < BOARD_SIZE; c += 1) state.board[0]![c] = 2
    for (let r = 1; r < BOARD_SIZE; r += 1) state.board[r]![0] = 3
    state.tray[0] = { piece: dot, used: false }

    const prev = previewClears(state.board, dot, 0, 0)
    expect(prev.rows).toEqual([0])
    expect(prev.cols).toEqual([0])

    const res = placePiece(state, 0, 0, 0)
    expect(res.placed).toBe(true)
    expect(res.totalLines).toBe(2)
    expect(res.combo).toBe(1)
    expect(res.points).toBe(31) // 1 cell + (20 + 10) * 1
    expect(state.board[0]!.every((v) => v === 0)).toBe(true)
    expect(state.board.every((row) => row[0] === 0)).toBe(true)
  })

  it('refills tray after all 3 pieces are placed and detects true game over', () => {
    const state = createBlockBlastState(0, 55)
    const dot = SHAPE_POOL.find((p) => p.id === 'dot')!
    state.tray = [
      { piece: dot, used: false },
      { piece: dot, used: false },
      { piece: dot, used: false },
    ]
    expect(placePiece(state, 0, 0, 0).refilled).toBe(false)
    expect(placePiece(state, 1, 0, 1).refilled).toBe(false)
    expect(placePiece(state, 2, 0, 2).refilled).toBe(true)
    expect(state.tray.every((s) => !s.used && s.piece !== null)).toBe(true)

    // Alternating checkerboard: 4 empty cells per row/col (no line fills), and no 3x3 fits.
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      for (let c = 0; c < BOARD_SIZE; c += 1) {
        state.board[r]![c] = ((r + c) % 2 === 0) ? 1 : 0
      }
    }
    const sq3 = SHAPE_POOL.find((p) => p.id === 'sq3')!
    state.tray = [
      { piece: dot, used: false },
      { piece: sq3, used: false },
      { piece: sq3, used: false },
    ]
    const res = placePiece(state, 0, 0, 1)
    expect(res.totalLines).toBe(0)
    expect(res.gameOver).toBe(true)
  })
})
