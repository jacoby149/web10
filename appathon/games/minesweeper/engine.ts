export type DifficultyId = 'beginner' | 'intermediate' | 'expert'

export interface DifficultyConfig {
  id: DifficultyId
  label: string
  width: number
  height: number
  mines: number
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  beginner: { id: 'beginner', label: 'Beginner', width: 9, height: 9, mines: 10 },
  intermediate: { id: 'intermediate', label: 'Intermediate', width: 16, height: 16, mines: 40 },
  expert: { id: 'expert', label: 'Expert', width: 30, height: 16, mines: 99 },
}

export type CellState = 'hidden' | 'revealed' | 'flagged'
export type GameStatus = 'ready' | 'playing' | 'won' | 'lost'

export interface Cell {
  row: number
  col: number
  isMine: boolean
  adjacent: number
  state: CellState
  exploded: boolean
}

export interface MinesweeperState {
  difficulty: DifficultyId
  width: number
  height: number
  mines: number
  seed: number
  generated: boolean
  status: GameStatus
  cells: Cell[]
  revealedCount: number
  flagCount: number
  elapsedSeconds: number
  moves: number
}

export function isDifficultyId(value: string | null | undefined): value is DifficultyId {
  return value === 'beginner' || value === 'intermediate' || value === 'expert'
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function cellIndex(state: Pick<MinesweeperState, 'width'>, row: number, col: number): number {
  return row * state.width + col
}

export function getNeighbors(width: number, height: number, row: number, col: number): Array<[number, number]> {
  const result: Array<[number, number]> = []
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue
      const nr = row + dr
      const nc = col + dc
      if (nr >= 0 && nr < height && nc >= 0 && nc < width) {
        result.push([nr, nc])
      }
    }
  }
  return result
}

export function createGame(difficulty: DifficultyId = 'beginner', seed = 1337, portrait = false): MinesweeperState {
  const preset = DIFFICULTIES[difficulty]
  const config = portrait ? { ...preset, width: preset.height, height: preset.width } : preset
  const cells: Cell[] = []
  for (let row = 0; row < config.height; row++) {
    for (let col = 0; col < config.width; col++) {
      cells.push({
        row,
        col,
        isMine: false,
        adjacent: 0,
        state: 'hidden',
        exploded: false,
      })
    }
  }
  return {
    difficulty,
    width: config.width,
    height: config.height,
    mines: config.mines,
    seed: seed >>> 0,
    generated: false,
    status: 'ready',
    cells,
    revealedCount: 0,
    flagCount: 0,
    elapsedSeconds: 0,
    moves: 0,
  }
}

function cloneCells(cells: Cell[]): Cell[] {
  return cells.map((cell) => ({ ...cell }))
}

function populateMines(state: MinesweeperState, safeRow: number, safeCol: number): MinesweeperState {
  const cells = cloneCells(state.cells)
  const forbidden = new Set<number>([cellIndex(state, safeRow, safeCol)])
  for (const [nr, nc] of getNeighbors(state.width, state.height, safeRow, safeCol)) {
    forbidden.add(cellIndex(state, nr, nc))
  }

  let pool: number[] = []
  for (let i = 0; i < cells.length; i++) {
    if (!forbidden.has(i)) pool.push(i)
  }
  if (pool.length < state.mines) {
    pool = []
    const exactSafe = cellIndex(state, safeRow, safeCol)
    for (let i = 0; i < cells.length; i++) {
      if (i !== exactSafe) pool.push(i)
    }
  }

  const rng = createRng(state.seed ^ ((safeRow + 1) * 73856093) ^ ((safeCol + 1) * 19349663))
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = pool[i]!
    pool[i] = pool[j]!
    pool[j] = tmp
  }

  for (let i = 0; i < state.mines; i++) {
    cells[pool[i]!]!.isMine = true
  }

  for (const cell of cells) {
    if (cell.isMine) continue
    let count = 0
    for (const [nr, nc] of getNeighbors(state.width, state.height, cell.row, cell.col)) {
      if (cells[cellIndex(state, nr, nc)]!.isMine) count++
    }
    cell.adjacent = count
  }

  return {
    ...state,
    cells,
    generated: true,
    status: 'playing',
  }
}

export function revealMinesOnLoss(cells: Cell[], explodedIndex?: number): Cell[] {
  return cells.map((cell, index) => {
    if (cell.isMine && cell.state !== 'flagged') {
      return { ...cell, state: 'revealed', exploded: index === explodedIndex }
    }
    if (index === explodedIndex) {
      return { ...cell, state: 'revealed', exploded: true }
    }
    return cell
  })
}

function checkWin(state: MinesweeperState): boolean {
  const safeCells = state.width * state.height - state.mines
  return state.revealedCount === safeCells
}

export function revealCell(state: MinesweeperState, row: number, col: number): MinesweeperState {
  if (state.status === 'won' || state.status === 'lost') return state
  if (row < 0 || row >= state.height || col < 0 || col >= state.width) return state

  const idx = cellIndex(state, row, col)
  const target = state.cells[idx]!
  if (target.state !== 'hidden') return state

  const working = state.generated ? { ...state, cells: cloneCells(state.cells) } : populateMines(state, row, col)
  const cells = working.cells
  const current = cells[idx]!

  if (current.isMine) {
    return {
      ...working,
      cells: revealMinesOnLoss(cells, idx),
      status: 'lost',
      moves: working.moves + 1,
    }
  }

  const queue: Array<[number, number]> = [[row, col]]
  let revealedDelta = 0

  while (queue.length > 0) {
    const [r, c] = queue.shift()!
    const i = cellIndex(working, r, c)
    const cell = cells[i]!
    if (cell.state !== 'hidden' || cell.isMine) continue
    cell.state = 'revealed'
    revealedDelta++
    if (cell.adjacent === 0) {
      for (const [nr, nc] of getNeighbors(working.width, working.height, r, c)) {
        const neighbor = cells[cellIndex(working, nr, nc)]!
        if (neighbor.state === 'hidden' && !neighbor.isMine) {
          queue.push([nr, nc])
        }
      }
    }
  }

  const next: MinesweeperState = {
    ...working,
    cells,
    revealedCount: working.revealedCount + revealedDelta,
    moves: working.moves + 1,
  }

  if (checkWin(next)) {
    const flaggedCells = next.cells.map((cell) => (cell.isMine ? { ...cell, state: 'flagged' as const } : cell))
    return {
      ...next,
      cells: flaggedCells,
      flagCount: next.mines,
      status: 'won',
    }
  }

  return next
}

export function toggleFlag(state: MinesweeperState, row: number, col: number): MinesweeperState {
  if (state.status === 'won' || state.status === 'lost') return state
  if (row < 0 || row >= state.height || col < 0 || col >= state.width) return state

  const idx = cellIndex(state, row, col)
  const target = state.cells[idx]!
  if (target.state === 'revealed') return state

  const cells = cloneCells(state.cells)
  const nextFlag = target.state !== 'flagged'
  cells[idx]!.state = nextFlag ? 'flagged' : 'hidden'

  return {
    ...state,
    cells,
    flagCount: state.flagCount + (nextFlag ? 1 : -1),
  }
}

export function chordCell(state: MinesweeperState, row: number, col: number): MinesweeperState {
  if (state.status !== 'playing') return state
  if (row < 0 || row >= state.height || col < 0 || col >= state.width) return state

  const cell = state.cells[cellIndex(state, row, col)]!
  if (cell.state !== 'revealed' || cell.adjacent === 0) return state

  const neighbors = getNeighbors(state.width, state.height, row, col)
  const flaggedNeighbors = neighbors.filter(([nr, nc]) => state.cells[cellIndex(state, nr, nc)]!.state === 'flagged').length
  if (flaggedNeighbors !== cell.adjacent) return state

  let next = state
  for (const [nr, nc] of neighbors) {
    const neighbor = next.cells[cellIndex(next, nr, nc)]!
    if (neighbor.state === 'hidden') {
      next = revealCell(next, nr, nc)
      if (next.status === 'lost' || next.status === 'won') break
    }
  }
  return next
}

export function tickTimer(state: MinesweeperState, seconds = 1): MinesweeperState {
  if (state.status !== 'playing' || seconds <= 0) return state
  return { ...state, elapsedSeconds: Math.min(999, state.elapsedSeconds + seconds) }
}

export function remainingMines(state: MinesweeperState): number {
  return state.mines - state.flagCount
}
