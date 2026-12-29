import { describe, expect, it } from 'vitest'
import {
  COLUMN_COUNT,
  ROW_COUNT,
  ceilingConnected,
  ceilingIntervalFor,
  clearBonusFor,
  countBubbles,
  createInitialTurnState,
  emptyBoard,
  evaluateMatch,
  foulLimitFor,
  hasCrossedLine,
  matchingCluster,
  nearestLandingCell,
  neighbors,
  placeBubble,
  pushTopRow,
  resolveTurn,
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

  it('preserves hex neighbor topology when pushing a new top row and flipping parity', () => {
    const board = emptyBoard(5, 5)
    board[0]![1] = 2
    board[0]![2] = 2
    board[1]![1] = 2
    expect(matchingCluster(board, { row: 0, column: 1 }, 0)).toHaveLength(3)

    const pushed = pushTopRow(board, 0, [4], () => 0)
    expect(pushed.parity).toBe(1)
    expect(pushed.overflowed).toBe(false)
    expect(pushed.board[0]!.every((c) => c === 4)).toBe(true)
    expect(pushed.board[1]![1]).toBe(2)
    expect(pushed.board[1]![2]).toBe(2)
    expect(pushed.board[2]![1]).toBe(2)
    expect(matchingCluster(pushed.board, { row: 1, column: 1 }, pushed.parity)).toHaveLength(3)
  })

  it('drops the ceiling every N shots in Ceiling mode and ends when pushed past the line', () => {
    const interval = ceilingIntervalFor(1)
    const board = emptyBoard(ROW_COUNT, COLUMN_COUNT)
    board[0]![0] = 0
    board[ROW_COUNT - 3]![0] = 1 // one row above the danger line

    let state = { ...createInitialTurnState('ceiling'), board, counter: 1 }
    const placed = placeBubble(state.board, { row: 0, column: 1 }, 2)!
    const next = resolveTurn(state, placed, { row: 0, column: 1 })
    expect(next.ceilingDropped).toBe(true)
    expect(next.ceilingDrop).toBe(1)
    expect(next.counter).toBe(interval)
    expect(next.round).toBe('lost')
    expect(hasCrossedLine(next.board, next.ceilingDrop)).toBe(true)
  })

  it('advances Ceiling mode to the next level with a bonus instead of dead-ending', () => {
    const board = emptyBoard(ROW_COUNT, COLUMN_COUNT)
    board[0]![0] = 0
    board[0]![1] = 0
    const placed = placeBubble(board, { row: 0, column: 2 }, 0)!
    const state = { ...createInitialTurnState('ceiling'), board, ceilingDrop: 2, counter: 1 }
    const next = resolveTurn(state, placed, { row: 0, column: 2 }, () => 0)
    expect(next.clearedStage).toBe(1)
    expect(next.clearBonus).toBe(clearBonusFor('ceiling', 1))
    expect(next.stage).toBe(2)
    expect(next.score).toBe(30 + clearBonusFor('ceiling', 1))
    expect(next.ceilingDrop).toBe(0)
    expect(next.counter).toBe(ceilingIntervalFor(2))
    expect(next.round).toBe('playing')
    expect(countBubbles(next.board)).toBeGreaterThan(0)
  })

  it('spends foul pips only on non-popping shots in Waves mode and pushes a new row at zero', () => {
    const board = emptyBoard(ROW_COUNT, COLUMN_COUNT)
    board[0]![0] = 0
    board[0]![1] = 0
    board[0]![4] = 3

    // Popping shot does not spend a foul pip.
    const start = { ...createInitialTurnState('waves'), board, counter: 2 }
    const popPlaced = placeBubble(board, { row: 0, column: 2 }, 0)!
    board[0]![5] = 4 // keep board non-empty
    const afterPop = resolveTurn(
      { ...start, board },
      placeBubble(board, { row: 0, column: 2 }, 0)!,
      { row: 0, column: 2 },
    )
    expect(afterPop.popped).toBe(3)
    expect(afterPop.counter).toBe(2)
    expect(afterPop.rowPushed).toBe(false)
    expect(popPlaced[0]![2]).toBe(0)

    // Non-popping shot burns a pip; hitting zero pushes a row and flips parity.
    const miss1 = resolveTurn(
      afterPop,
      placeBubble(afterPop.board, { row: 0, column: 6 }, 1)!,
      { row: 0, column: 6 },
      () => 0,
    )
    expect(miss1.counter).toBe(1)
    expect(miss1.rowPushed).toBe(false)

    const miss2 = resolveTurn(
      miss1,
      placeBubble(miss1.board, { row: 0, column: 7 }, 2)!,
      { row: 0, column: 7 },
      () => 0,
    )
    expect(miss2.rowPushed).toBe(true)
    expect(miss2.parity).toBe(1)
    expect(miss2.counter).toBe(foulLimitFor(1))
    expect(miss2.round).toBe('playing')
  })

  it('reports overflow when pushing a row shifts a bubble off the bottom', () => {
    const board = emptyBoard(4, 4)
    board[3]![2] = 1
    const pushed = pushTopRow(board, 0, [0], () => 0)
    expect(pushed.overflowed).toBe(true)
  })
})
