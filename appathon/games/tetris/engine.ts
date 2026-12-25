export const TETRIS_WIDTH = 10
export const TETRIS_HEIGHT = 20

export type PieceType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L'
export type TetrisBoard = (PieceType | null)[][]

export interface ActivePiece {
  type: PieceType
  rotation: number
  x: number
  y: number
}

export interface TetrisState {
  board: TetrisBoard
  active: ActivePiece
  next: PieceType
  score: number
  lines: number
  level: number
  status: 'playing' | 'paused' | 'over'
}

export const PIECE_TYPES: readonly PieceType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L']

const SHAPES: Record<PieceType, readonly (readonly string[])[]> = {
  I: [
    ['....', 'IIII', '....', '....'],
    ['..I.', '..I.', '..I.', '..I.'],
    ['....', '....', 'IIII', '....'],
    ['.I..', '.I..', '.I..', '.I..'],
  ],
  O: [
    ['OO', 'OO'], ['OO', 'OO'], ['OO', 'OO'], ['OO', 'OO'],
  ],
  T: [
    ['.T.', 'TTT', '...'],
    ['.T.', '.TT', '.T.'],
    ['...', 'TTT', '.T.'],
    ['.T.', 'TT.', '.T.'],
  ],
  S: [
    ['.SS', 'SS.', '...'],
    ['.S.', '.SS', '..S'],
    ['...', '.SS', 'SS.'],
    ['S..', 'SS.', '.S.'],
  ],
  Z: [
    ['ZZ.', '.ZZ', '...'],
    ['..Z', '.ZZ', '.Z.'],
    ['...', 'ZZ.', '.ZZ'],
    ['.Z.', 'ZZ.', 'Z..'],
  ],
  J: [
    ['J..', 'JJJ', '...'],
    ['.JJ', '.J.', '.J.'],
    ['...', 'JJJ', '..J'],
    ['.J.', '.J.', 'JJ.'],
  ],
  L: [
    ['..L', 'LLL', '...'],
    ['.L.', '.L.', '.LL'],
    ['...', 'LLL', 'L..'],
    ['LL.', '.L.', '.L.'],
  ],
}

const DEFAULT_BAG: readonly PieceType[] = ['T', 'I', 'L', 'O', 'S', 'J', 'Z']

export function createPieceStream(seed = 0x10): () => PieceType {
  let randomState = seed >>> 0
  let bag: PieceType[] = []
  return () => {
    if (bag.length === 0) {
      bag = [...PIECE_TYPES]
      for (let index = bag.length - 1; index > 0; index -= 1) {
        randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0
        const swap = randomState % (index + 1)
        ;[bag[index], bag[swap]] = [bag[swap]!, bag[index]!]
      }
    }
    return bag.pop()!
  }
}

export function createBoard(): TetrisBoard {
  return Array.from({ length: TETRIS_HEIGHT }, () => Array.from({ length: TETRIS_WIDTH }, () => null))
}

export function pieceCells(piece: Pick<ActivePiece, 'type' | 'rotation'>): Array<{ x: number; y: number }> {
  const shape = SHAPES[piece.type][((piece.rotation % 4) + 4) % 4]!
  const cells: Array<{ x: number; y: number }> = []
  shape.forEach((row, y) => {
    Array.from(row).forEach((cell, x) => {
      if (cell !== '.') cells.push({ x, y })
    })
  })
  return cells
}

export function collides(board: TetrisBoard, piece: ActivePiece): boolean {
  return pieceCells(piece).some(({ x, y }) => {
    const boardX = piece.x + x
    const boardY = piece.y + y
    if (boardX < 0 || boardX >= TETRIS_WIDTH || boardY >= TETRIS_HEIGHT) return true
    return boardY >= 0 && board[boardY]?.[boardX] != null
  })
}

export function movePiece(board: TetrisBoard, piece: ActivePiece, dx: number, dy: number): ActivePiece | null {
  const moved = { ...piece, x: piece.x + dx, y: piece.y + dy }
  return collides(board, moved) ? null : moved
}

/** Four-cell rotation with compact horizontal kick candidates near walls. */
export function rotatePiece(board: TetrisBoard, piece: ActivePiece, direction: 1 | -1 = 1): ActivePiece | null {
  const rotated = { ...piece, rotation: (piece.rotation + direction + 4) % 4 }
  for (const kick of [0, -1, 1, -2, 2]) {
    const candidate = { ...rotated, x: rotated.x + kick }
    if (!collides(board, candidate)) return candidate
  }
  return null
}

export function lockPiece(board: TetrisBoard, piece: ActivePiece): TetrisBoard | null {
  if (collides(board, piece)) return null
  const next = board.map((row) => [...row])
  for (const { x, y } of pieceCells(piece)) {
    const boardX = piece.x + x
    const boardY = piece.y + y
    if (boardY < 0) return null
    next[boardY]![boardX] = piece.type
  }
  return next
}

export function clearFullLines(board: TetrisBoard): { board: TetrisBoard; lines: number } {
  const remaining = board.filter((row) => row.some((cell) => cell === null))
  const lines = TETRIS_HEIGHT - remaining.length
  return {
    board: [
      ...Array.from({ length: lines }, () => Array.from({ length: TETRIS_WIDTH }, () => null)),
      ...remaining.map((row) => [...row]),
    ],
    lines,
  }
}

export function createInitialState(bag: readonly PieceType[] = DEFAULT_BAG): TetrisState {
  const first = bag[0] ?? 'T'
  return {
    board: createBoard(),
    active: { type: first, rotation: 0, x: 4, y: 0 },
    next: bag[1] ?? 'I',
    score: 0,
    lines: 0,
    level: 1,
    status: 'playing',
  }
}

export function settlePiece(state: TetrisState, nextType: PieceType): TetrisState {
  const locked = lockPiece(state.board, state.active)
  if (!locked) return { ...state, status: 'over' }
  const cleared = clearFullLines(locked)
  const lines = state.lines + cleared.lines
  const pointsByLines = [0, 100, 300, 500, 800]
  const score = state.score + (pointsByLines[cleared.lines] ?? cleared.lines * 200) * state.level
  const active: ActivePiece = { type: state.next, rotation: 0, x: 3, y: 0 }
  if (collides(cleared.board, active)) {
    return { ...state, board: cleared.board, score, lines, status: 'over' }
  }
  return {
    ...state,
    board: cleared.board,
    active,
    next: nextType,
    score,
    lines,
    level: Math.floor(lines / 10) + 1,
  }
}

export function hardDropDistance(board: TetrisBoard, piece: ActivePiece): number {
  let distance = 0
  while (!collides(board, { ...piece, y: piece.y + distance + 1 })) distance += 1
  return distance
}
