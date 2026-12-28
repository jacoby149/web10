/** Pure Block Blast 8x8 polyomino tray, placement, clearing, combo, and game-over engine. */

export const BOARD_SIZE = 8
export const TRAY_SIZE = 3

export type CellColor = 0 | 1 | 2 | 3 | 4 | 5 | 6

export interface PieceShape {
  id: string
  color: Exclude<CellColor, 0>
  cells: ReadonlyArray<readonly [number, number]>
  w: number
  h: number
}

export interface TraySlot {
  piece: PieceShape | null
  used: boolean
}

export interface BlockBlastState {
  board: CellColor[][]
  tray: TraySlot[]
  score: number
  best: number
  combo: number
  movesSinceClear: number
  maxCombo: number
  linesCleared: number
  over: boolean
  rngState: number
}

export interface PlacementResult {
  placed: boolean
  clearedRows: number[]
  clearedCols: number[]
  totalLines: number
  points: number
  combo: number
  refilled: boolean
  gameOver: boolean
}

type RawShape = { id: string; color: Exclude<CellColor, 0>; rows: string[]; weight: number }

const RAW_SHAPES: readonly RawShape[] = [
  { id: 'dot', color: 1, rows: ['#'], weight: 4 },
  { id: 'h2', color: 2, rows: ['##'], weight: 6 },
  { id: 'v2', color: 2, rows: ['#', '#'], weight: 6 },
  { id: 'h3', color: 3, rows: ['###'], weight: 7 },
  { id: 'v3', color: 3, rows: ['#', '#', '#'], weight: 7 },
  { id: 'h4', color: 4, rows: ['####'], weight: 5 },
  { id: 'v4', color: 4, rows: ['#', '#', '#', '#'], weight: 5 },
  { id: 'h5', color: 5, rows: ['#####'], weight: 3 },
  { id: 'v5', color: 5, rows: ['#', '#', '#', '#', '#'], weight: 3 },
  { id: 'sq2', color: 6, rows: ['##', '##'], weight: 7 },
  { id: 'sq3', color: 1, rows: ['###', '###', '###'], weight: 2.5 },
  { id: 'rect23', color: 5, rows: ['###', '###'], weight: 3.5 },
  { id: 'rect32', color: 5, rows: ['##', '##', '##'], weight: 3.5 },
  { id: 'l2', color: 2, rows: ['#.', '##'], weight: 6 },
  { id: 'l2r', color: 2, rows: ['.#', '##'], weight: 6 },
  { id: 'l2d', color: 2, rows: ['##', '#.'], weight: 5 },
  { id: 'l2dr', color: 2, rows: ['##', '.#'], weight: 5 },
  { id: 'l3', color: 4, rows: ['#..', '#..', '###'], weight: 3.5 },
  { id: 'l3r', color: 4, rows: ['..#', '..#', '###'], weight: 3.5 },
  { id: 't3', color: 6, rows: ['###', '.#.'], weight: 5 },
  { id: 't3d', color: 6, rows: ['.#.', '###'], weight: 5 },
  { id: 'z2', color: 3, rows: ['##.', '.##'], weight: 4 },
  { id: 's2', color: 3, rows: ['.##', '##.'], weight: 4 },
]

function compileShape(raw: RawShape): PieceShape {
  const cells: Array<[number, number]> = []
  let maxC = 0
  for (let r = 0; r < raw.rows.length; r += 1) {
    const line = raw.rows[r]!
    for (let c = 0; c < line.length; c += 1) {
      if (line[c] === '#') {
        cells.push([r, c])
        if (c > maxC) maxC = c
      }
    }
  }
  return {
    id: raw.id,
    color: raw.color,
    cells,
    w: maxC + 1,
    h: raw.rows.length,
  }
}

export const SHAPE_POOL: readonly PieceShape[] = RAW_SHAPES.map(compileShape)
const TOTAL_WEIGHT = RAW_SHAPES.reduce((acc, s) => acc + s.weight, 0)

function nextRand(state: { rngState: number }): number {
  let x = state.rngState >>> 0
  if (x === 0) x = 0x85ebca6b
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  state.rngState = x >>> 0
  return state.rngState / 4294967296
}

function pickRandomShape(state: { rngState: number }): PieceShape {
  let pick = nextRand(state) * TOTAL_WEIGHT
  for (let i = 0; i < RAW_SHAPES.length; i += 1) {
    pick -= RAW_SHAPES[i]!.weight
    if (pick <= 0) return SHAPE_POOL[i]!
  }
  return SHAPE_POOL[0]!
}

export function emptyBoard(): CellColor[][] {
  return Array.from({ length: BOARD_SIZE }, () => Array<CellColor>(BOARD_SIZE).fill(0))
}

export function canPlace(board: readonly (readonly CellColor[])[], piece: PieceShape, row: number, col: number): boolean {
  for (const [dr, dc] of piece.cells) {
    const r = row + dr
    const c = col + dc
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) return false
    if (board[r]![c] !== 0) return false
  }
  return true
}

export function canPlaceAnywhere(board: readonly (readonly CellColor[])[], piece: PieceShape): boolean {
  for (let r = 0; r <= BOARD_SIZE - piece.h; r += 1) {
    for (let c = 0; c <= BOARD_SIZE - piece.w; c += 1) {
      if (canPlace(board, piece, r, c)) return true
    }
  }
  return false
}

export function previewClears(
  board: readonly (readonly CellColor[])[],
  piece: PieceShape,
  row: number,
  col: number,
): { rows: number[]; cols: number[] } {
  if (!canPlace(board, piece, row, col)) return { rows: [], cols: [] }
  const placed = new Set<number>()
  for (const [dr, dc] of piece.cells) placed.add((row + dr) * BOARD_SIZE + (col + dc))

  const rows: number[] = []
  const cols: number[] = []
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    let full = true
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (board[r]![c] === 0 && !placed.has(r * BOARD_SIZE + c)) { full = false; break }
    }
    if (full) rows.push(r)
  }
  for (let c = 0; c < BOARD_SIZE; c += 1) {
    let full = true
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      if (board[r]![c] === 0 && !placed.has(r * BOARD_SIZE + c)) { full = false; break }
    }
    if (full) cols.push(c)
  }
  return { rows, cols }
}

export function hasAnyLegalMove(state: BlockBlastState): boolean {
  for (const slot of state.tray) {
    if (!slot.used && slot.piece && canPlaceAnywhere(state.board, slot.piece)) return true
  }
  return false
}

export function refillTray(state: BlockBlastState): void {
  state.tray = Array.from({ length: TRAY_SIZE }, () => ({ piece: pickRandomShape(state), used: false }))
}

export function createBlockBlastState(best = 0, seed = Date.now() >>> 0): BlockBlastState {
  const state: BlockBlastState = {
    board: emptyBoard(),
    tray: [],
    score: 0,
    best: Math.max(0, Math.floor(best)),
    combo: 0,
    movesSinceClear: 0,
    maxCombo: 0,
    linesCleared: 0,
    over: false,
    rngState: (seed >>> 0) || 0xbb8088,
  }
  refillTray(state)
  return state
}

export function placePiece(state: BlockBlastState, slotIndex: number, row: number, col: number): PlacementResult {
  const fail: PlacementResult = {
    placed: false, clearedRows: [], clearedCols: [], totalLines: 0, points: 0, combo: state.combo, refilled: false, gameOver: state.over,
  }
  if (state.over) return fail
  const slot = state.tray[slotIndex]
  if (!slot || slot.used || !slot.piece) return fail
  const piece = slot.piece
  if (!canPlace(state.board, piece, row, col)) return fail

  for (const [dr, dc] of piece.cells) {
    state.board[row + dr]![col + dc] = piece.color
  }
  slot.used = true
  slot.piece = null

  const clearedRows: number[] = []
  const clearedCols: number[] = []
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    if (state.board[r]!.every((v) => v !== 0)) clearedRows.push(r)
  }
  for (let c = 0; c < BOARD_SIZE; c += 1) {
    let full = true
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      if (state.board[r]![c] === 0) { full = false; break }
    }
    if (full) clearedCols.push(c)
  }

  for (const r of clearedRows) {
    for (let c = 0; c < BOARD_SIZE; c += 1) state.board[r]![c] = 0
  }
  for (const c of clearedCols) {
    for (let r = 0; r < BOARD_SIZE; r += 1) state.board[r]![c] = 0
  }

  const totalLines = clearedRows.length + clearedCols.length
  let points = piece.cells.length
  if (totalLines > 0) {
    state.combo += 1
    state.movesSinceClear = 0
    if (state.combo > state.maxCombo) state.maxCombo = state.combo
    state.linesCleared += totalLines
    const lineBonus = totalLines * 10 + (totalLines > 1 ? (totalLines - 1) * 10 : 0)
    points += lineBonus * state.combo
  } else {
    state.movesSinceClear += 1
    if (state.movesSinceClear >= 3) state.combo = 0
  }

  state.score += points
  if (state.score > state.best) state.best = state.score

  let refilled = false
  if (state.tray.every((s) => s.used)) {
    refillTray(state)
    refilled = true
  }
  state.over = !hasAnyLegalMove(state)

  return {
    placed: true,
    clearedRows,
    clearedCols,
    totalLines,
    points,
    combo: state.combo,
    refilled,
    gameOver: state.over,
  }
}
