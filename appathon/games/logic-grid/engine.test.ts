import { describe, expect, it } from 'vitest'
import {
  applyCellAction,
  buildSolutionRows,
  cellKey,
  checkErrors,
  clearBoard,
  countProgress,
  createGame,
  formatClock,
  generatePuzzle,
  isTruePair,
  redoMove,
  revealHint,
  setTool,
  solveByLogic,
  staircaseLayout,
  tickTimer,
  toggleAutoX,
  toggleClueChecked,
  undoMove,
  type SizeId,
} from './engine'

describe('logic-grid engine', () => {
  it('generates deterministic, uniquely pure-logic-solvable puzzles across all sizes', () => {
    for (const size of ['small', 'medium', 'large'] as SizeId[]) {
      const seeds = [1, 7, 42, 108, 314, 999, 2026, 12345]
      for (const seed of seeds) {
        const puzzle = generatePuzzle(size, seed)
        expect(puzzle.size).toBe(size)
        expect(puzzle.seed).toBe(seed)
        const result = solveByLogic(
          puzzle.numCats,
          puzzle.numItems,
          puzzle.ordCat,
          puzzle.ordValues,
          puzzle.clues,
          puzzle.solution,
        )
        expect(result.contradiction, `${size}:${seed}`).toBe(false)
        expect(result.solved, `${size}:${seed}`).toBe(true)
        expect(result.matchesSolution, `${size}:${seed}`).toBe(true)
        expect(puzzle.clues.length).toBeGreaterThanOrEqual(2)
        // Re-generating the same seed yields the exact same puzzle.
        const again = generatePuzzle(size, seed)
        expect(again.themeId).toBe(puzzle.themeId)
        expect(again.solution).toEqual(puzzle.solution)
        expect(again.clues.map((c) => c.text)).toEqual(puzzle.clues.map((c) => c.text))
      }
    }
  })

  it('produces staircase layouts covering every unique category pair once', () => {
    for (const numCats of [3, 4]) {
      const layout = staircaseLayout(numCats)
      const pairs = new Set<string>()
      layout.rowCats.forEach((_, band) => {
        for (const block of layout.blocksForRow(band)) {
          expect(block.rowCat).not.toBe(block.colCat)
          const key = block.rowCat < block.colCat ? `${block.rowCat}:${block.colCat}` : `${block.colCat}:${block.rowCat}`
          expect(pairs.has(key)).toBe(false)
          pairs.add(key)
        }
      })
      expect(pairs.size).toBe((numCats * (numCats - 1)) / 2)
    }
  })

  it('handles cycle/direct marks, auto-X propagation, and clean undo/redo', () => {
    let state = createGame('small', 42)
    const key = cellKey(0, 0, 1, 0)
    // Cycle: empty -> x -> o -> empty
    state = applyCellAction(state, 0, 0, 1, 0, 'primary')
    expect(state.marks[key]).toEqual({ value: 'x', auto: false })
    state = applyCellAction(state, 0, 0, 1, 0, 'primary')
    expect(state.marks[key]).toEqual({ value: 'o', auto: false })
    // Auto-X fills rest of row 0 and col 0 inside sub-grid (0,1).
    expect(state.marks[cellKey(0, 0, 1, 1)]).toEqual({ value: 'x', auto: true })
    expect(state.marks[cellKey(0, 2, 1, 0)]).toEqual({ value: 'x', auto: true })
    // Undo removes O and its auto-X marks cleanly.
    state = undoMove(state)
    expect(state.marks[key]).toEqual({ value: 'x', auto: false })
    expect(state.marks[cellKey(0, 0, 1, 1)]).toBeUndefined()
    // Redo restores them.
    state = redoMove(state)
    expect(state.marks[key]).toEqual({ value: 'o', auto: false })
    expect(state.marks[cellKey(0, 0, 1, 1)]).toEqual({ value: 'x', auto: true })
    // Direct O tool clears an existing O on tap.
    state = setTool(state, 'o')
    state = applyCellAction(state, 0, 0, 1, 0, 'primary')
    expect(state.marks[key]).toBeUndefined()
    expect(state.marks[cellKey(0, 0, 1, 1)]).toBeUndefined()
  })

  it('detects manual errors without altering marks and supports auto-X toggle', () => {
    let state = createGame('small', 7)
    // Find one guaranteed false pair and one true pair.
    let falseJ = 0
    for (let j = 0; j < state.puzzle.numItems; j += 1) {
      if (!isTruePair(state.puzzle, 0, 0, 1, j)) { falseJ = j; break }
    }
    state = toggleAutoX(state)
    expect(state.autoX).toBe(false)
    state = applyCellAction(state, 0, 0, 1, falseJ, 'o')
    expect(state.marks[cellKey(0, 0, 1, (falseJ + 1) % state.puzzle.numItems)]).toBeUndefined()
    state = checkErrors(state)
    expect(state.errorKeys).toContain(cellKey(0, 0, 1, falseJ))
    expect(state.mistakesFound).toBe(1)
    expect(state.checkCount).toBe(1)
  })

  it('wins when every true pair is marked O, and marks hint solves as assisted', () => {
    let state = createGame('small', 108)
    const { total } = countProgress(state)
    for (let step = 0; step < total - 1; step += 1) {
      state = revealHint(state)
      expect(state.status).toBe('playing')
    }
    expect(state.hintUsed).toBe(true)
    expect(state.hintCount).toBe(total - 1)
    state = revealHint(state)
    expect(state.status).toBe('won')
    expect(countProgress(state).placed).toBe(total)
    expect(buildSolutionRows(state.puzzle)).toHaveLength(state.puzzle.numItems)
  })

  it('supports pure unassisted win, clue checking, clear board, and clock ticks', () => {
    let state = createGame('small', 999)
    state = tickTimer(state)
    state = tickTimer(state)
    expect(state.elapsedSeconds).toBe(2)
    expect(formatClock(65)).toBe('01:05')

    const clueId = state.puzzle.clues[0]!.id
    state = toggleClueChecked(state, clueId)
    expect(state.checkedClues[clueId]).toBe(true)
    state = toggleClueChecked(state, clueId)
    expect(state.checkedClues[clueId]).toBeUndefined()

    const { puzzle } = state
    for (let a = 0; a < puzzle.numCats; a += 1) {
      for (let b = a + 1; b < puzzle.numCats; b += 1) {
        for (let i = 0; i < puzzle.numItems; i += 1) {
          const j = puzzle.solution[b]!.indexOf(puzzle.solution[a]![i]!)
          state = applyCellAction(state, a, i, b, j, 'o')
        }
      }
    }
    expect(state.status).toBe('won')
    expect(state.hintUsed).toBe(false)
    // Timer freezes once solved.
    state = tickTimer(state)
    expect(state.elapsedSeconds).toBe(2)
    // Clearing board keeps undo available and resumes play.
    state = clearBoard(state)
    expect(state.status).toBe('playing')
    expect(countProgress(state).placed).toBe(0)
  })

  it('guards against corrupted seeds without crashing', () => {
    const neg = generatePuzzle('small', -55)
    expect(neg.size).toBe('small')
    const res = solveByLogic(neg.numCats, neg.numItems, neg.ordCat, neg.ordValues, neg.clues, neg.solution)
    expect(res.solved && res.matchesSolution).toBe(true)
  })
})
