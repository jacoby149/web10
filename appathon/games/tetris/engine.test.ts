import { describe, expect, it } from 'vitest'
import {
  clearFullLines,
  collides,
  createBoard,
  createInitialState,
  hardDropDistance,
  lockPiece,
  movePiece,
  pieceCells,
  rotatePiece,
  settlePiece,
  TETRIS_HEIGHT,
  TETRIS_WIDTH,
} from './engine'

describe('Tetris rules', () => {
  it('defines four cells for every rotation state', () => {
    for (const type of ['I', 'O', 'T', 'S', 'Z', 'J', 'L'] as const) {
      for (let rotation = 0; rotation < 4; rotation += 1) {
        expect(pieceCells({ type, rotation })).toHaveLength(4)
      }
    }
  })

  it('moves within bounds and rejects wall/floor collisions', () => {
    const board = createBoard()
    const piece = { type: 'O' as const, rotation: 0, x: 3, y: 0 }
    expect(movePiece(board, piece, -1, 0)?.x).toBe(2)
    expect(movePiece(board, piece, 1, 0)?.x).toBe(4)
    expect(movePiece(board, { ...piece, x: -1 }, -1, 0)).toBeNull()
    expect(collides(board, { ...piece, y: TETRIS_HEIGHT })).toBe(true)
  })

  it('rotates around a blocked wall using a horizontal kick', () => {
    const rotated = rotatePiece(createBoard(), { type: 'I', rotation: 0, x: -1, y: 3 })
    expect(rotated).not.toBeNull()
    expect(collides(createBoard(), rotated!)).toBe(false)
    expect(pieceCells(rotated!).length).toBe(4)
  })

  it('locks a piece without mutating the previous board', () => {
    const board = createBoard()
    const locked = lockPiece(board, { type: 'O', rotation: 0, x: 4, y: 18 })
    expect(locked).not.toBeNull()
    expect(board[18]!.filter(Boolean)).toHaveLength(0)
    expect(locked![18]!.filter(Boolean)).toHaveLength(2)
    expect(locked![19]!.filter(Boolean)).toHaveLength(2)
  })

  it('clears complete rows and preserves all remaining cells', () => {
    const board = createBoard()
    board[TETRIS_HEIGHT - 1] = Array.from({ length: TETRIS_WIDTH }, () => 'I')
    board[TETRIS_HEIGHT - 2]![0] = 'T'
    const cleared = clearFullLines(board)
    expect(cleared.lines).toBe(1)
    expect(cleared.board[0]!.every((cell) => cell === null)).toBe(true)
    expect(cleared.board[TETRIS_HEIGHT - 1]![0]).toBe('T')
  })

  it('scores line clears, advances levels, and detects a blocked spawn', () => {
    const state = createInitialState(['O', 'T'])
    state.board[TETRIS_HEIGHT - 1] = Array.from({ length: TETRIS_WIDTH }, () => 'I')
    state.board[TETRIS_HEIGHT - 1]![4] = null
    state.board[TETRIS_HEIGHT - 1]![5] = null
    state.board[TETRIS_HEIGHT - 2]![4] = null
    state.board[TETRIS_HEIGHT - 2]![5] = null
    state.active = { type: 'O', rotation: 0, x: 4, y: 18 }
    const settled = settlePiece(state, 'L')
    expect(settled.lines).toBe(1)
    expect(settled.score).toBe(100)
    expect(settled.next).toBe('L')
    expect(settled.status).toBe('playing')

    const blocked = createInitialState(['O', 'T'])
    blocked.board[0]![4] = 'I'
    expect(settlePiece(blocked, 'L').status).toBe('over')
  })

  it('computes a hard drop without changing the piece', () => {
    const board = createBoard()
    const piece = { type: 'O' as const, rotation: 0, x: 3, y: 0 }
    expect(hardDropDistance(board, piece)).toBe(TETRIS_HEIGHT - 2)
    expect(piece.y).toBe(0)
  })
})
