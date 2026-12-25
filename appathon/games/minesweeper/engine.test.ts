import { describe, expect, it } from 'vitest'
import {
  cellIndex,
  chordCell,
  createGame,
  DIFFICULTIES,
  remainingMines,
  revealCell,
  tickTimer,
  toggleFlag,
} from './engine'

describe('Minesweeper engine', () => {
  it('creates boards matching each difficulty preset', () => {
    for (const config of Object.values(DIFFICULTIES)) {
      const game = createGame(config.id, 42)
      expect(game.cells).toHaveLength(config.width * config.height)
      expect(game.mines).toBe(config.mines)
      expect(game.status).toBe('ready')
      expect(remainingMines(game)).toBe(config.mines)
    }
  })

  it('guarantees first click and its neighbors are mine-free and deterministically seeded', () => {
    const first = revealCell(createGame('beginner', 99), 4, 4)
    const second = revealCell(createGame('beginner', 99), 4, 4)
    expect(first.cells).toEqual(second.cells)
    expect(first.status).toBe('playing')
    expect(first.cells[cellIndex(first, 4, 4)]!.isMine).toBe(false)
    expect(first.cells[cellIndex(first, 4, 4)]!.adjacent).toBe(0)
    expect(first.revealedCount).toBeGreaterThan(1)
  })

  it('toggles flags and updates remaining mine count without revealing', () => {
    let game = createGame('beginner', 7)
    game = toggleFlag(game, 0, 0)
    expect(game.flagCount).toBe(1)
    expect(remainingMines(game)).toBe(9)
    expect(revealCell(game, 0, 0).cells[0]!.state).toBe('flagged')
    game = toggleFlag(game, 0, 0)
    expect(game.flagCount).toBe(0)
    expect(game.cells[0]!.state).toBe('hidden')
  })

  it('wins when every non-mine cell is revealed and auto-flags remaining mines', () => {
    let game = revealCell(createGame('beginner', 123), 0, 0)
    for (const cell of game.cells) {
      if (!cell.isMine && cell.state === 'hidden') {
        game = revealCell(game, cell.row, cell.col)
      }
    }
    expect(game.status).toBe('won')
    expect(game.flagCount).toBe(game.mines)
    expect(remainingMines(game)).toBe(0)
  })

  it('loses when a mine is revealed and stops timer updates', () => {
    let game = revealCell(createGame('beginner', 55), 0, 0)
    const mine = game.cells.find((cell) => cell.isMine)!
    game = revealCell(game, mine.row, mine.col)
    expect(game.status).toBe('lost')
    expect(game.cells[cellIndex(game, mine.row, mine.col)]!.exploded).toBe(true)
    expect(tickTimer(game, 5).elapsedSeconds).toBe(game.elapsedSeconds)
  })

  it('supports chord reveal when adjacent flag count matches', () => {
    let game = revealCell(createGame('beginner', 2026), 4, 4)
    const numbered = game.cells.find((cell) => cell.state === 'revealed' && cell.adjacent > 0)!
    expect(numbered).toBeDefined()
    for (const cell of game.cells) {
      const dr = Math.abs(cell.row - numbered.row)
      const dc = Math.abs(cell.col - numbered.col)
      if (dr <= 1 && dc <= 1 && !(dr === 0 && dc === 0) && cell.isMine) {
        game = toggleFlag(game, cell.row, cell.col)
      }
    }
    const chorded = chordCell(game, numbered.row, numbered.col)
    expect(chorded.status).not.toBe('lost')
    expect(chorded.revealedCount).toBeGreaterThanOrEqual(game.revealedCount)
  })
})
