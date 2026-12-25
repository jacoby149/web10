import { describe, expect, it } from 'vitest'
import {
  autoComplete,
  canAutoComplete,
  canMoveToFoundation,
  canMoveToTableau,
  countFoundationCards,
  createGame,
  drawFromStock,
  moveToFoundation,
  moveToTableau,
  undoMove,
  type Card,
  type KlondikeState,
} from './engine'

const card = (suit: Card['suit'], rank: number, faceUp = true): Card => ({
  id: `${suit}-${rank}`,
  suit,
  rank,
  faceUp,
})

describe('Klondike Solitaire engine', () => {
  it('deals 52 unique cards across tableau and stock', () => {
    const game = createGame(1, 77)
    expect(game.tableau.map((col) => col.length)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(game.stock).toHaveLength(24)
    expect(game.waste).toHaveLength(0)
    expect(game.foundations.every((p) => p.length === 0)).toBe(true)
    const ids = new Set([
      ...game.stock.map((c) => c.id),
      ...game.tableau.flat().map((c) => c.id),
    ])
    expect(ids.size).toBe(52)
    expect(game.tableau.every((col) => col[col.length - 1]!.faceUp)).toBe(true)
  })

  it('draws 1 or 3 cards and recycles waste cleanly', () => {
    let g1 = createGame(1, 10)
    g1 = drawFromStock(g1)
    expect(g1.waste).toHaveLength(1)
    expect(g1.stock).toHaveLength(23)

    let g3 = createGame(3, 10)
    g3 = drawFromStock(g3)
    expect(g3.waste).toHaveLength(3)
    expect(g3.stock).toHaveLength(21)

    while (g3.stock.length > 0) g3 = drawFromStock(g3)
    expect(g3.waste).toHaveLength(24)
    g3 = drawFromStock(g3)
    expect(g3.stock).toHaveLength(24)
    expect(g3.waste).toHaveLength(0)
  })

  it('enforces alternating color descending tableau and suit ascending foundations', () => {
    expect(canMoveToTableau(card('hearts', 7), [card('spades', 8)])).toBe(true)
    expect(canMoveToTableau(card('diamonds', 7), [card('hearts', 8)])).toBe(false)
    expect(canMoveToTableau(card('clubs', 13), [])).toBe(true)
    expect(canMoveToTableau(card('clubs', 12), [])).toBe(false)
    expect(canMoveToFoundation(card('spades', 1), [])).toBe(true)
    expect(canMoveToFoundation(card('spades', 2), [])).toBe(false)
    expect(canMoveToFoundation(card('spades', 2), [card('spades', 1)])).toBe(true)
    expect(canMoveToFoundation(card('hearts', 2), [card('spades', 1)])).toBe(false)
  })

  it('supports moving runs, flipping exposed cards, and undoing moves', () => {
    const state: KlondikeState = {
      drawMode: 1,
      seed: 1,
      stock: [],
      waste: [],
      foundations: [[], [], [], []],
      tableau: [
        [card('clubs', 5, false), card('hearts', 7), card('spades', 6)],
        [card('clubs', 8)],
        [], [], [], [], [],
      ],
      moves: 0,
      score: 0,
      won: false,
      undoStack: [],
    }
    const moved = moveToTableau(state, { zone: 'tableau', column: 0, cardIndex: 1 }, 1)
    expect(moved.tableau[1]).toHaveLength(3)
    expect(moved.tableau[0]![0]!.faceUp).toBe(true)
    expect(moved.score).toBe(5)
    const undone = undoMove(moved)
    expect(undone.tableau[0]).toHaveLength(3)
    expect(undone.tableau[0]![0]!.faceUp).toBe(false)
    expect(undone.tableau[1]).toHaveLength(1)
    expect(undone.score).toBe(0)
  })

  it('detects win and supports auto-complete when all cards are face up', () => {
    const state: KlondikeState = {
      drawMode: 1,
      seed: 1,
      stock: [],
      waste: [],
      foundations: [
        Array.from({ length: 12 }, (_, i) => card('clubs', i + 1)),
        Array.from({ length: 13 }, (_, i) => card('diamonds', i + 1)),
        Array.from({ length: 13 }, (_, i) => card('hearts', i + 1)),
        Array.from({ length: 12 }, (_, i) => card('spades', i + 1)),
      ],
      tableau: [[card('clubs', 13)], [card('spades', 13)], [], [], [], [], []],
      moves: 10,
      score: 200,
      won: false,
      undoStack: [],
    }
    expect(canAutoComplete(state)).toBe(true)
    const finished = autoComplete(state)
    expect(finished.won).toBe(true)
    expect(countFoundationCards(finished)).toBe(52)
    expect(moveToFoundation(finished, { zone: 'tableau', column: 0, cardIndex: 0 })).toBe(finished)
  })
})
