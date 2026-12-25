import { describe, expect, it } from 'vitest'
import {
  canDealRow,
  createGame,
  dealRow,
  findHint,
  isMovableSequence,
  moveSequence,
  undoMove,
  type SpiderCard,
  type SpiderState,
} from './engine'

const card = (id: string, suit: SpiderCard['suit'], rank: number, faceUp = true): SpiderCard => ({
  id,
  suit,
  rank,
  faceUp,
})

describe('Spider Solitaire engine', () => {
  it('deals 104 cards across 10 columns and 5 stock rows', () => {
    for (const suits of [1, 2, 4] as const) {
      const game = createGame(suits, 77)
      expect(game.tableau.map((c) => c.length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5])
      expect(game.stock).toHaveLength(50)
      expect(game.tableau.every((col) => col[col.length - 1]!.faceUp)).toBe(true)
      expect(game.score).toBe(500)
    }
  })

  it('only allows moving same-suit descending runs', () => {
    const mixed = [card('a', 'spades', 8), card('b', 'hearts', 7)]
    expect(isMovableSequence(mixed, 0)).toBe(false)
    expect(isMovableSequence(mixed, 1)).toBe(true)
    const suited = [card('a', 'spades', 8), card('b', 'spades', 7)]
    expect(isMovableSequence(suited, 0)).toBe(true)
  })

  it('clears completed K-to-A same-suit runs and updates score and undo', () => {
    const almost = Array.from({ length: 12 }, (_, i) => card(`c${i}`, 'spades', 13 - i))
    const state: SpiderState = {
      suitCount: 1,
      seed: 1,
      tableau: [
        almost,
        [card('ace', 'spades', 1)],
        [], [], [], [], [], [], [], [],
      ],
      stock: [],
      completedSuits: [],
      moves: 0,
      score: 500,
      won: false,
      undoStack: [],
    }
    const cleared = moveSequence(state, 1, 0, 0)
    expect(cleared.completedSuits).toEqual(['spades'])
    expect(cleared.tableau[0]).toHaveLength(0)
    expect(cleared.score).toBe(599)
    const undone = undoMove(cleared)
    expect(undone.completedSuits).toHaveLength(0)
    expect(undone.tableau[0]).toHaveLength(12)
    expect(undone.score).toBe(500)
  })

  it('blocks dealing when a column is empty and deals 10 when filled', () => {
    const game = createGame(1, 19)
    expect(canDealRow(game).ok).toBe(true)
    const dealt = dealRow(game)
    expect(dealt.stock).toHaveLength(40)
    expect(dealt.tableau.every((col) => col.length === (col === dealt.tableau[0] || col === dealt.tableau[1] || col === dealt.tableau[2] || col === dealt.tableau[3] ? 7 : 6))).toBe(true)

    const emptyCol: SpiderState = { ...game, tableau: [[], ...game.tableau.slice(1)] }
    expect(canDealRow(emptyCol).ok).toBe(false)
    expect(dealRow(emptyCol)).toBe(emptyCol)
  })

  it('finds a legal hint move when available', () => {
    const state: SpiderState = {
      suitCount: 1,
      seed: 1,
      tableau: [
        [card('a', 'spades', 9)],
        [card('b', 'spades', 8)],
        [], [], [], [], [], [], [], [],
      ],
      stock: [],
      completedSuits: [],
      moves: 0,
      score: 500,
      won: false,
      undoStack: [],
    }
    expect(findHint(state)).toEqual({ fromCol: 1, fromIndex: 0, toCol: 0 })
  })
})
