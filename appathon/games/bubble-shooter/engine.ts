export const COLUMN_COUNT = 9
export const ROW_COUNT = 12
export const COLOR_COUNT = 5

export type BubbleColor = 0 | 1 | 2 | 3 | 4
export type BubbleBoard = (BubbleColor | null)[][]

export interface Cell {
  row: number
  column: number
}

export interface MatchResult {
  board: BubbleBoard
  popped: number
  dropped: number
}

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

/** Neighbors in an odd-row-right hexagonal grid. */
export function neighbors(cell: Cell, rows: number, columns: number): Cell[] {
  const sameRow: Cell[] = [
    { row: cell.row, column: cell.column - 1 },
    { row: cell.row, column: cell.column + 1 },
  ]
  const adjacentColumns = cell.row % 2 === 0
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

export function matchingCluster(board: BubbleBoard, start: Cell): Cell[] {
  const color = board[start.row]?.[start.column]
  if (color === null || color === undefined) return []
  const found = new Set<string>()
  const queue: Cell[] = [start]
  while (queue.length) {
    const cell = queue.shift()!
    const key = `${cell.row}:${cell.column}`
    if (found.has(key) || board[cell.row]?.[cell.column] !== color) continue
    found.add(key)
    queue.push(...neighbors(cell, board.length, board[0]?.length ?? 0))
  }
  return [...found].map((key) => {
    const [row, column] = key.split(':').map(Number)
    return { row: row!, column: column! }
  })
}

/** Find all occupied cells still connected to the ceiling. */
export function ceilingConnected(board: BubbleBoard): Set<string> {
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
    queue.push(...neighbors(cell, rows, columns))
  }
  return found
}

export function evaluateMatch(board: BubbleBoard, landedAt: Cell, minimum = 3): MatchResult {
  const nextBoard = board.map((row) => [...row])
  const cluster = matchingCluster(nextBoard, landedAt)
  if (cluster.length < minimum) return { board: nextBoard, popped: 0, dropped: 0 }

  for (const { row, column } of cluster) nextBoard[row]![column] = null
  const attached = ceilingConnected(nextBoard)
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
): Cell | null {
  let closest: Cell | null = null
  let closestDistance = Number.POSITIVE_INFINITY
  for (let row = 0; row < board.length; row += 1) {
    for (let column = 0; column < (board[row]?.length ?? 0); column += 1) {
      if (board[row]![column] !== null) continue
      const cell = { row, column }
      const attached = row === 0 || neighbors(cell, board.length, board[0]?.length ?? 0)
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
