export const KILN_WIDTH = 9
export const KILN_HEIGHT = 16

export type KilnMode = 'studio' | 'calm'

/** Eight original ceramic polyomino molds (1-, 2-, 3-, 4-, and 5-cell tiles). */
export type TileKind = 'chip' | 'duo' | 'bar' | 'corner' | 'slab' | 'step' | 'arch' | 'angle'

export type KilnBoard = (TileKind | null)[][]

export interface ActiveTile {
  kind: TileKind
  rotation: number
  x: number
  y: number
}

export interface ClearSummary {
  rows: number[]
  lines: number
  glazeMatches: number
  points: number
}

export interface KilnState {
  board: KilnBoard
  active: ActiveTile
  next: TileKind
  hold: TileKind | null
  canHold: boolean
  score: number
  lines: number
  level: number
  streak: number
  mode: KilnMode
  status: 'playing' | 'paused' | 'over'
}

export interface Cell {
  x: number
  y: number
}

export const CORE_TILES: readonly TileKind[] = ['duo', 'bar', 'corner', 'slab', 'step', 'arch', 'angle']
export const ALL_TILES: readonly TileKind[] = ['chip', ...CORE_TILES]

const BASE_SHAPES: Record<TileKind, readonly string[]> = {
  chip: ['#'],
  duo: ['##'],
  bar: ['###'],
  corner: ['#.', '##'],
  slab: ['##', '##'],
  step: ['.##', '##.'],
  arch: ['#.#', '###'],
  angle: ['#..', '#..', '###'],
}

function rotateCellsClockwise(cells: readonly Cell[]): Cell[] {
  const rotated = cells.map(({ x, y }) => ({ x: -y, y: x }))
  const minX = Math.min(...rotated.map((c) => c.x))
  const minY = Math.min(...rotated.map((c) => c.y))
  return rotated
    .map(({ x, y }) => ({ x: x - minX, y: y - minY }))
    .sort((a, b) => (a.y - b.y) || (a.x - b.x))
}

function buildRotations(pattern: readonly string[]): readonly (readonly Cell[])[] {
  const base: Cell[] = []
  pattern.forEach((row, y) => {
    Array.from(row).forEach((ch, x) => {
      if (ch === '#') base.push({ x, y })
    })
  })
  const states: Cell[][] = [base]
  for (let i = 1; i < 4; i += 1) {
    states.push(rotateCellsClockwise(states[i - 1]!))
  }
  return states
}

const ROTATIONS: Record<TileKind, readonly (readonly Cell[])[]> = {
  chip: buildRotations(BASE_SHAPES.chip),
  duo: buildRotations(BASE_SHAPES.duo),
  bar: buildRotations(BASE_SHAPES.bar),
  corner: buildRotations(BASE_SHAPES.corner),
  slab: buildRotations(BASE_SHAPES.slab),
  step: buildRotations(BASE_SHAPES.step),
  arch: buildRotations(BASE_SHAPES.arch),
  angle: buildRotations(BASE_SHAPES.angle),
}

export function tileCells(kind: TileKind, rotation: number): readonly Cell[] {
  const states = ROTATIONS[kind]
  return states[((rotation % 4) + 4) % 4]!
}

export function tileBounds(kind: TileKind, rotation = 0): { width: number; height: number } {
  const cells = tileCells(kind, rotation)
  return {
    width: Math.max(...cells.map((c) => c.x)) + 1,
    height: Math.max(...cells.map((c) => c.y)) + 1,
  }
}

export function createTileStream(seed = 0x51a7): () => TileKind {
  let rng = seed >>> 0
  let bag: TileKind[] = []
  let bagCount = 0
  const nextRand = (): number => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return rng
  }
  return () => {
    if (bag.length === 0) {
      bagCount += 1
      // Include the single-cell amber chip once every second bag as a mortar patch.
      bag = bagCount % 2 === 0 ? [...ALL_TILES] : [...CORE_TILES]
      for (let i = bag.length - 1; i > 0; i -= 1) {
        const j = nextRand() % (i + 1)
        ;[bag[i], bag[j]] = [bag[j]!, bag[i]!]
      }
    }
    return bag.pop()!
  }
}

export function createBoard(): KilnBoard {
  return Array.from({ length: KILN_HEIGHT }, () => Array.from({ length: KILN_WIDTH }, () => null))
}

export function spawnTile(kind: TileKind): ActiveTile {
  const { width } = tileBounds(kind, 0)
  return {
    kind,
    rotation: 0,
    x: Math.floor((KILN_WIDTH - width) / 2),
    y: 0,
  }
}

export function collides(board: KilnBoard, tile: ActiveTile): boolean {
  return tileCells(tile.kind, tile.rotation).some(({ x, y }) => {
    const bx = tile.x + x
    const by = tile.y + y
    if (bx < 0 || bx >= KILN_WIDTH || by >= KILN_HEIGHT) return true
    return by >= 0 && board[by]?.[bx] != null
  })
}

export function moveTile(board: KilnBoard, tile: ActiveTile, dx: number, dy: number): ActiveTile | null {
  const candidate = { ...tile, x: tile.x + dx, y: tile.y + dy }
  return collides(board, candidate) ? null : candidate
}

/** Rotate with gentle horizontal and upward kicks so wide molds turn cleanly near kiln walls. */
export function rotateTile(board: KilnBoard, tile: ActiveTile, direction: 1 | -1 = 1): ActiveTile | null {
  const rotation = (tile.rotation + direction + 4) % 4
  const kicks: readonly [number, number][] = [
    [0, 0],
    [-1, 0],
    [1, 0],
    [-2, 0],
    [2, 0],
    [0, -1],
  ]
  for (const [dx, dy] of kicks) {
    const candidate = { ...tile, rotation, x: tile.x + dx, y: tile.y + dy }
    if (!collides(board, candidate)) return candidate
  }
  return null
}

export function dropDistance(board: KilnBoard, tile: ActiveTile): number {
  let distance = 0
  while (!collides(board, { ...tile, y: tile.y + distance + 1 })) distance += 1
  return distance
}

export function lockTile(board: KilnBoard, tile: ActiveTile): KilnBoard | null {
  if (collides(board, tile)) return null
  const next = board.map((row) => [...row])
  for (const { x, y } of tileCells(tile.kind, tile.rotation)) {
    const bx = tile.x + x
    const by = tile.y + y
    if (by < 0) return null
    next[by]![bx] = tile.kind
  }
  return next
}

export function countRowGlazeMatches(row: readonly (TileKind | null)[]): number {
  let matches = 0
  let runKind: TileKind | null = null
  let runLen = 0
  for (const cell of row) {
    if (cell && cell === runKind) {
      runLen += 1
    } else {
      if (runKind && runLen >= 3) matches += 1
      runKind = cell
      runLen = cell ? 1 : 0
    }
  }
  if (runKind && runLen >= 3) matches += 1
  return matches
}

export function clearFullRows(board: KilnBoard): { board: KilnBoard; rows: number[]; glazeMatches: number } {
  const rows: number[] = []
  let glazeMatches = 0
  const remaining: (TileKind | null)[][] = []
  board.forEach((row, y) => {
    if (row.every((cell) => cell !== null)) {
      rows.push(y)
      glazeMatches += countRowGlazeMatches(row)
    } else {
      remaining.push([...row])
    }
  })
  const blankCount = KILN_HEIGHT - remaining.length
  return {
    board: [
      ...Array.from({ length: blankCount }, () => Array.from({ length: KILN_WIDTH }, () => null)),
      ...remaining,
    ],
    rows,
    glazeMatches,
  }
}

export function dropIntervalMs(mode: KilnMode, level: number): number {
  if (mode === 'calm') return 920
  return Math.max(140, 780 - (level - 1) * 65)
}

export function createInitialState(seedPair: readonly [TileKind, TileKind] = ['bar', 'corner'], mode: KilnMode = 'studio'): KilnState {
  return {
    board: createBoard(),
    active: spawnTile(seedPair[0]),
    next: seedPair[1],
    hold: null,
    canHold: true,
    score: 0,
    lines: 0,
    level: 1,
    streak: 0,
    mode,
    status: 'playing',
  }
}

export function holdCurrentTile(state: KilnState, drawNext: () => TileKind): KilnState | null {
  if (state.status !== 'playing' || !state.canHold) return null
  const outgoing = state.active.kind
  if (state.hold === null) {
    const incoming = spawnTile(state.next)
    if (collides(state.board, incoming)) return null
    return {
      ...state,
      active: incoming,
      next: drawNext(),
      hold: outgoing,
      canHold: false,
    }
  }
  const incoming = spawnTile(state.hold)
  if (collides(state.board, incoming)) return null
  return {
    ...state,
    active: incoming,
    hold: outgoing,
    canHold: false,
  }
}

export function settleTile(state: KilnState, nextKind: TileKind): { state: KilnState; cleared: ClearSummary } {
  const locked = lockTile(state.board, state.active)
  if (!locked) {
    return {
      state: { ...state, status: 'over' },
      cleared: { rows: [], lines: 0, glazeMatches: 0, points: 0 },
    }
  }

  const { board, rows, glazeMatches } = clearFullRows(locked)
  const clearedCount = rows.length
  const nextStreak = clearedCount > 0 ? state.streak + 1 : 0
  const baseByLines = [0, 120, 320, 620, 960, 1350]
  const heatMultiplier = nextStreak > 0 ? Math.min(4, nextStreak) : 1
  const clearPoints = clearedCount > 0
    ? ((baseByLines[clearedCount] ?? clearedCount * 300) * heatMultiplier + glazeMatches * 80) * state.level
    : 0
  const lines = state.lines + clearedCount
  const level = state.mode === 'calm' ? 1 : Math.floor(lines / 8) + 1
  const score = state.score + clearPoints
  const active = spawnTile(state.next)
  const over = collides(board, active)

  return {
    state: {
      ...state,
      board,
      active,
      next: nextKind,
      canHold: true,
      score,
      lines,
      level,
      streak: nextStreak,
      status: over ? 'over' : 'playing',
    },
    cleared: {
      rows,
      lines: clearedCount,
      glazeMatches,
      points: clearPoints,
    },
  }
}

export function activeSpanColumns(tile: ActiveTile): { minCol: number; maxCol: number } {
  const cols = tileCells(tile.kind, tile.rotation).map((c) => tile.x + c.x)
  return {
    minCol: Math.min(...cols),
    maxCol: Math.max(...cols),
  }
}
