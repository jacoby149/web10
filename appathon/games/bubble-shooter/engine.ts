export const COLUMN_COUNT = 9
export const ROW_COUNT = 12
export const COLOR_COUNT = 5
export const DANGER_ROWS = 2

export type BubbleColor = 0 | 1 | 2 | 3 | 4
export type BubbleBoard = (BubbleColor | null)[][]
export type RowParity = 0 | 1
export type GameMode = 'ceiling' | 'waves'
export type RoundState = 'playing' | 'lost'

export interface Cell {
  row: number
  column: number
}

export interface MatchResult {
  board: BubbleBoard
  popped: number
  dropped: number
}

export interface PushRowResult {
  board: BubbleBoard
  parity: RowParity
  overflowed: boolean
}

export interface TurnState {
  mode: GameMode
  board: BubbleBoard
  parity: RowParity
  ceilingDrop: number
  stage: number
  counter: number
  score: number
  shots: number
  round: RoundState
}

export interface TurnOutcome extends TurnState {
  popped: number
  dropped: number
  clearedStage: number | null
  clearBonus: number
  ceilingDropped: boolean
  rowPushed: boolean
}

const ALL_COLORS: readonly BubbleColor[] = [0, 1, 2, 3, 4]

export function emptyBoard(rows = ROW_COUNT, columns = COLUMN_COUNT): BubbleBoard {
  return Array.from({ length: rows }, () => Array.from({ length: columns }, () => null))
}

/** A deterministic opening formation: no random setup, and every round is
 * reproducible without saving data or calling a server. */
export function createStarterBoard(): BubbleBoard {
  const board = emptyBoard()
  const opening: BubbleColor[][] = [
    [0, 0, 1, 1, 2, 2, 3, 3, 4],
    [0, 1, 1, 2, 2, 3, 3, 4, 4],
    [0, 0, 1, 2, 2, 3, 4, 4, 0],
    [1, 1, 2, 3, 3, 4, 0, 0, 1],
    [2, 2, 3, 0, 0, 0, 1, 1, 2],
  ]
  opening.forEach((row, rowIndex) => {
    row.forEach((color, column) => { board[rowIndex]![column] = color })
  })
  return board
}

/** Shots allowed before the ceiling lowers one row in Ceiling mode. */
export function ceilingIntervalFor(level: number): number {
  return Math.max(4, 7 - Math.ceil(Math.max(1, level) / 2))
}

/** Non-popping shots allowed before a new row pushes in from the top in Waves mode. */
export function foulLimitFor(wave: number): number {
  return Math.max(3, 6 - Math.ceil(Math.max(1, wave) / 3))
}

export function clearBonusFor(mode: GameMode, stage: number): number {
  return (mode === 'ceiling' ? 250 : 300) * Math.max(1, stage)
}

export function doomLimitFor(mode: GameMode, stage: number): number {
  return mode === 'ceiling' ? ceilingIntervalFor(stage) : foulLimitFor(stage)
}

export function colorsOnBoard(board: BubbleBoard): BubbleColor[] {
  const present = new Set<BubbleColor>()
  for (const row of board) {
    for (const color of row) {
      if (color !== null) present.add(color)
    }
  }
  return [...present]
}

export function generateTopRow(
  columns = COLUMN_COUNT,
  allowedColors: readonly BubbleColor[] = ALL_COLORS,
  rng: () => number = Math.random,
): BubbleColor[] {
  const palette = allowedColors.length > 0 ? allowedColors : ALL_COLORS
  const row: BubbleColor[] = []
  while (row.length < columns) {
    const color = palette[Math.floor(rng() * palette.length)] ?? palette[0]!
    const run = Math.min(columns - row.length, rng() < 0.55 ? 2 : 1)
    for (let i = 0; i < run; i += 1) row.push(color)
  }
  return row
}

/** Stage 1 keeps the deterministic opening formation; later stages add depth. */
export function createStageBoard(stage: number, rng: () => number = Math.random): BubbleBoard {
  if (stage <= 1) return createStarterBoard()
  const board = emptyBoard()
  const rowCount = Math.min(7, 5 + Math.floor((stage - 1) / 2))
  for (let row = 0; row < rowCount; row += 1) {
    const generated = generateTopRow(COLUMN_COUNT, ALL_COLORS, rng)
    for (let column = 0; column < COLUMN_COUNT; column += 1) {
      board[row]![column] = generated[column]!
    }
  }
  return board
}

export function createInitialTurnState(mode: GameMode): TurnState {
  return {
    mode,
    board: createStageBoard(1),
    parity: 0,
    ceilingDrop: 0,
    stage: 1,
    counter: doomLimitFor(mode, 1),
    score: 0,
    shots: 0,
    round: 'playing',
  }
}

/** Shift every row down by one and insert a fresh top row while flipping row
 * parity so existing bubbles keep their exact horizontal positions and hex neighbors. */
export function pushTopRow(
  board: BubbleBoard,
  parity: RowParity,
  allowedColors: readonly BubbleColor[] = colorsOnBoard(board),
  rng: () => number = Math.random,
): PushRowResult {
  const rows = board.length
  const columns = board[0]?.length ?? COLUMN_COUNT
  const overflowed = (board[rows - 1] ?? []).some((bubble) => bubble !== null)
  const newRow: (BubbleColor | null)[] = generateTopRow(columns, allowedColors, rng)
  const nextBoard: BubbleBoard = [newRow, ...board.slice(0, rows - 1).map((row) => [...row])]
  const nextParity: RowParity = parity === 0 ? 1 : 0
  return { board: nextBoard, parity: nextParity, overflowed }
}

export function lowestOccupiedRow(board: BubbleBoard): number {
  for (let row = board.length - 1; row >= 0; row -= 1) {
    if (board[row]!.some((bubble) => bubble !== null)) return row
  }
  return -1
}

export function hasCrossedLine(board: BubbleBoard, ceilingDrop = 0): boolean {
  const lowest = lowestOccupiedRow(board)
  if (lowest < 0) return false
  return lowest + ceilingDrop >= board.length - DANGER_ROWS
}

/** Neighbors in a hexagonal grid whose shifted rows are `(row + parity) % 2 === 1`. */
export function neighbors(cell: Cell, rows: number, columns: number, parity: RowParity = 0): Cell[] {
  const sameRow: Cell[] = [
    { row: cell.row, column: cell.column - 1 },
    { row: cell.row, column: cell.column + 1 },
  ]
  const adjacentColumns = (cell.row + parity) % 2 === 0
    ? [cell.column - 1, cell.column]
    : [cell.column, cell.column + 1]
  const adjacentRows: Cell[] = [
    ...adjacentColumns.map((column) => ({ row: cell.row - 1, column })),
    ...adjacentColumns.map((column) => ({ row: cell.row + 1, column })),
  ]
  return [...sameRow, ...adjacentRows].filter(({ row, column }) =>
    row >= 0 && row < rows && column >= 0 && column < columns,
  )
}

export function matchingCluster(board: BubbleBoard, start: Cell, parity: RowParity = 0): Cell[] {
  const color = board[start.row]?.[start.column]
  if (color === null || color === undefined) return []
  const found = new Set<string>()
  const queue: Cell[] = [start]
  while (queue.length) {
    const cell = queue.shift()!
    const key = `${cell.row}:${cell.column}`
    if (found.has(key) || board[cell.row]?.[cell.column] !== color) continue
    found.add(key)
    queue.push(...neighbors(cell, board.length, board[0]?.length ?? 0, parity))
  }
  return [...found].map((key) => {
    const [row, column] = key.split(':').map(Number)
    return { row: row!, column: column! }
  })
}

/** Find all occupied cells still connected to the ceiling. */
export function ceilingConnected(board: BubbleBoard, parity: RowParity = 0): Set<string> {
  const rows = board.length
  const columns = board[0]?.length ?? 0
  const found = new Set<string>()
  const queue: Cell[] = []
  for (let column = 0; column < columns; column += 1) {
    if (board[0]?.[column] !== null && board[0]?.[column] !== undefined) {
      queue.push({ row: 0, column })
    }
  }
  while (queue.length) {
    const cell = queue.shift()!
    const key = `${cell.row}:${cell.column}`
    if (found.has(key) || board[cell.row]?.[cell.column] == null) continue
    found.add(key)
    queue.push(...neighbors(cell, rows, columns, parity))
  }
  return found
}

export function evaluateMatch(board: BubbleBoard, landedAt: Cell, minimum = 3, parity: RowParity = 0): MatchResult {
  const nextBoard = board.map((row) => [...row])
  const cluster = matchingCluster(nextBoard, landedAt, parity)
  if (cluster.length < minimum) return { board: nextBoard, popped: 0, dropped: 0 }

  for (const { row, column } of cluster) nextBoard[row]![column] = null
  const attached = ceilingConnected(nextBoard, parity)
  let dropped = 0
  for (let row = 0; row < nextBoard.length; row += 1) {
    for (let column = 0; column < (nextBoard[row]?.length ?? 0); column += 1) {
      if (nextBoard[row]![column] !== null && !attached.has(`${row}:${column}`)) {
        nextBoard[row]![column] = null
        dropped += 1
      }
    }
  }
  return { board: nextBoard, popped: cluster.length, dropped }
}

export function nearestLandingCell(
  board: BubbleBoard,
  point: { x: number; y: number },
  centerFor: (cell: Cell) => { x: number; y: number },
  parity: RowParity = 0,
): Cell | null {
  let closest: Cell | null = null
  let closestDistance = Number.POSITIVE_INFINITY
  for (let row = 0; row < board.length; row += 1) {
    for (let column = 0; column < (board[row]?.length ?? 0); column += 1) {
      if (board[row]![column] !== null) continue
      const cell = { row, column }
      const attached = row === 0 || neighbors(cell, board.length, board[0]?.length ?? 0, parity)
        .some((neighbor) => board[neighbor.row]?.[neighbor.column] != null)
      if (!attached) continue
      const center = centerFor(cell)
      const distance = (center.x - point.x) ** 2 + (center.y - point.y) ** 2
      if (distance < closestDistance) {
        closest = cell
        closestDistance = distance
      }
    }
  }
  return closest
}

export function placeBubble(board: BubbleBoard, cell: Cell, color: BubbleColor): BubbleBoard | null {
  if (!board[cell.row] || board[cell.row]?.[cell.column] !== null) return null
  const nextBoard = board.map((row) => [...row])
  nextBoard[cell.row]![cell.column] = color
  return nextBoard
}

export function countBubbles(board: BubbleBoard): number {
  return board.reduce((total, row) => total + row.filter((bubble) => bubble !== null).length, 0)
}

/** Resolve one landed bubble through match scoring, stage clears, and mode doom. */
export function resolveTurn(
  state: TurnState,
  placed: BubbleBoard,
  cell: Cell,
  rng: () => number = Math.random,
): TurnOutcome {
  const outcome = evaluateMatch(placed, cell, 3, state.parity)
  let board = outcome.board
  let parity = state.parity
  let ceilingDrop = state.ceilingDrop
  let stage = state.stage
  let counter = state.counter
  let score = state.score + outcome.popped * 10 + outcome.dropped * 20
  const shots = state.shots + 1
  let round: RoundState = 'playing'
  let clearedStage: number | null = null
  let clearBonus = 0
  let ceilingDropped = false
  let rowPushed = false

  if (countBubbles(board) === 0) {
    clearedStage = stage
    clearBonus = clearBonusFor(state.mode, stage)
    score += clearBonus
    stage += 1
    board = createStageBoard(stage, rng)
    parity = 0
    ceilingDrop = 0
    counter = doomLimitFor(state.mode, stage)
  } else if (hasCrossedLine(board, ceilingDrop)) {
    round = 'lost'
  } else if (state.mode === 'ceiling') {
    counter -= 1
    if (counter <= 0) {
      ceilingDrop += 1
      ceilingDropped = true
      counter = ceilingIntervalFor(stage)
      if (hasCrossedLine(board, ceilingDrop)) round = 'lost'
    }
  } else if (outcome.popped === 0) {
    counter -= 1
    if (counter <= 0) {
      const pushed = pushTopRow(board, parity, colorsOnBoard(board), rng)
      board = pushed.board
      parity = pushed.parity
      rowPushed = true
      counter = foulLimitFor(stage)
      if (pushed.overflowed || hasCrossedLine(board, 0)) round = 'lost'
    }
  }

  return {
    mode: state.mode,
    board,
    parity,
    ceilingDrop,
    stage,
    counter,
    score,
    shots,
    round,
    popped: outcome.popped,
    dropped: outcome.dropped,
    clearedStage,
    clearBonus,
    ceilingDropped,
    rowPushed,
  }
}
