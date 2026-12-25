import { describe, expect, it } from 'vitest'
import {
  ceilingConnected,
  countBubbles,
  emptyBoard,
  evaluateMatch,
  matchingCluster,
  nearestLandingCell,
  neighbors,
  placeBubble,
} from './engine'

describe('Bubble Shooter board rules', () => {
  it('uses bounded hex neighbors for even and odd rows', () => {
    expect(neighbors({ row: 0, column: 2 }, 4, 5)).toEqual([
      { row: 0, column: 1 }, { row: 0, column: 3 },
      { row: 1, column: 1 }, { row: 1, column: 2 },
    ])
    expect(neighbors({ row: 1, column: 2 }, 4, 5)).toEqual([
      { row: 1, column: 1 }, { row: 1, column: 3 },
      { row: 0, column: 2 }, { row: 0, column: 3 },
      { row: 2, column: 2 }, { row: 2, column: 3 },
    ])
  })

  it('finds only same-color bubbles in a connected cluster', () => {
    const board = emptyBoard(4, 5)
    board[0]![1] = 1
    board[0]![2] = 1
    board[1]![1] = 1
    board[1]![2] = 2
    expect(matchingCluster(board, { row: 0, column: 1 })).toHaveLength(3)
    expect(matchingCluster(board, { row: 1, column: 2 })).toHaveLength(1)
    expect(matchingCluster(board, { row: 2, column: 2 })).toEqual([])
  })

  it('pops a group of three or more and drops bubbles disconnected from the ceiling', () => {
    const board = emptyBoard(5, 5)
    board[0]![1] = 0
    board[1]![0] = 2
    board[1]![1] = 2
    board[2]![0] = 2
    board[3]![3] = 4

    const result = evaluateMatch(board, { row: 1, column: 1 })

    expect(result.popped).toBe(3)
    expect(result.dropped).toBe(1)
    expect(countBubbles(result.board)).toBe(1)
    expect(result.board[0]![1]).toBe(0)
    expect(result.board[3]![3]).toBeNull()
    expect(countBubbles(board)).toBe(5)
  })

  it('keeps a smaller group in place and never mutates the previous board', () => {
    const board = emptyBoard(3, 4)
    board[0]![1] = 3
    board[0]![2] = 3
    const result = evaluateMatch(board, { row: 0, column: 1 })
    expect(result.popped).toBe(0)
    expect(result.board[0]![1]).toBe(3)
    expect(board[0]![1]).toBe(3)
  })

  it('refuses placement into an occupied or out-of-range cell', () => {
    const board = emptyBoard(2, 2)
    board[0]![0] = 1
    expect(placeBubble(board, { row: 0, column: 0 }, 2)).toBeNull()
    expect(placeBubble(board, { row: 9, column: 0 }, 2)).toBeNull()
    expect(countBubbles(board)).toBe(1)
  })

  it('reports ceiling-connected occupied cells', () => {
    const board = emptyBoard(4, 4)
    board[0]![1] = 0
    board[1]![0] = 1
    board[3]![3] = 2
    expect([...ceilingConnected(board)].sort()).toEqual(['0:1', '1:0'])
  })

  it('lands on a nearest attached slot, never an isolated hole', () => {
    const board = emptyBoard(4, 4)
    board[0]![1] = 0
    board[3]![3] = 1
    const centerFor = ({ row, column }: { row: number; column: number }) => ({ x: column * 20, y: row * 20 })
    expect(nearestLandingCell(board, { x: 40, y: 20 }, centerFor)).toEqual({ row: 0, column: 2 })
    const fullBoard = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => 1 as const))
    expect(nearestLandingCell(fullBoard, { x: 30, y: 30 }, centerFor)).toBeNull()
  })
})
