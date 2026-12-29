/** Pure 2048 slide, merge, spawn, undo, and win/loss engine with stable tile IDs. */

export type Direction = 'up' | 'down' | 'left' | 'right'
export type BoardSize = 4 | 5

export interface Tile {
  id: number
  value: number
  row: number
  col: number
  merged?: boolean
  fresh?: boolean
}

export interface Snapshot {
  tiles: Tile[]
  score: number
  won: boolean
  keepGoing: boolean
  over: boolean
  nextId: number
  rngState: number
}

export interface Game2048State {
  size: BoardSize
  tiles: Tile[]
  score: number
  best: number
  won: boolean
  keepGoing: boolean
  over: boolean
  ranked: boolean
  nextId: number
  rngState: number
  history: Snapshot[]
  lastDelta: number
  lastMaxMerge: number
}

export interface MergeSource {
  id: number
  value: number
  row: number
  col: number
}

export interface MergeEvent {
  fromA: MergeSource
  fromB: MergeSource
  toRow: number
  toCol: number
  newValue: number
  resultId: number
}

export interface MoveResult {
  moved: boolean
  delta: number
  maxMerge: number
  reached2048: boolean
  gameOver: boolean
  merges: MergeEvent[]
}

const MAX_UNDO = 12

function nextRand(state: { rngState: number }): number {
  let x = state.rngState >>> 0
  if (x === 0) x = 0x9e3779b9
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  state.rngState = x >>> 0
  return state.rngState / 4294967296
}

function cloneTiles(tiles: readonly Tile[]): Tile[] {
  return tiles.map((t) => ({ id: t.id, value: t.value, row: t.row, col: t.col }))
}

export function spawnTile(state: Game2048State): Tile | null {
  const occupied = new Set<number>()
  for (const t of state.tiles) occupied.add(t.row * state.size + t.col)
  const empty: Array<[number, number]> = []
  for (let r = 0; r < state.size; r += 1) {
    for (let c = 0; c < state.size; c += 1) {
      if (!occupied.has(r * state.size + c)) empty.push([r, c])
    }
  }
  if (!empty.length) return null
  const idx = Math.floor(nextRand(state) * empty.length)
  const [row, col] = empty[idx]!
  const value = nextRand(state) < 0.9 ? 2 : 4
  const tile: Tile = { id: state.nextId++, value, row, col, fresh: true }
  state.tiles.push(tile)
  return tile
}

export function create2048State(size: BoardSize = 4, best = 0, seed = Date.now() >>> 0): Game2048State {
  const state: Game2048State = {
    size,
    tiles: [],
    score: 0,
    best: Math.max(0, Math.floor(best)),
    won: false,
    keepGoing: false,
    over: false,
    ranked: true,
    nextId: 1,
    rngState: (seed >>> 0) || 0x2048cafe,
    history: [],
    lastDelta: 0,
    lastMaxMerge: 0,
  }
  spawnTile(state)
  spawnTile(state)
  return state
}

export function hasMoves(size: BoardSize, tiles: readonly Tile[]): boolean {
  if (tiles.length < size * size) return true
  const grid: number[][] = Array.from({ length: size }, () => Array(size).fill(0))
  for (const t of tiles) grid[t.row]![t.col] = t.value
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const v = grid[r]![c]!
      if (c + 1 < size && grid[r]![c + 1] === v) return true
      if (r + 1 < size && grid[r + 1]![c] === v) return true
    }
  }
  return false
}

export function slide(state: Game2048State, dir: Direction): MoveResult {
  const emptyResult: MoveResult = { moved: false, delta: 0, maxMerge: 0, reached2048: false, gameOver: state.over, merges: [] }
  if (state.over) return emptyResult

  const snapshot: Snapshot = {
    tiles: cloneTiles(state.tiles),
    score: state.score,
    won: state.won,
    keepGoing: state.keepGoing,
    over: state.over,
    nextId: state.nextId,
    rngState: state.rngState,
  }

  const size = state.size
  const grid: Array<Array<Tile | null>> = Array.from({ length: size }, () => Array<Tile | null>(size).fill(null))
  for (const t of state.tiles) {
    t.merged = false
    t.fresh = false
    grid[t.row]![t.col] = t
  }

  let moved = false
  let delta = 0
  let maxMerge = 0
  let reached2048 = false
  const nextTiles: Tile[] = []
  const merges: MergeEvent[] = []

  const processLine = (coords: Array<[number, number]>): void => {
    const line: Tile[] = []
    for (const [r, c] of coords) {
      const tile = grid[r]![c]
      if (tile) line.push(tile)
    }
    let outIdx = 0
    for (let i = 0; i < line.length; i += 1) {
      const cur = line[i]!
      const [tr, tc] = coords[outIdx]!
      const nxt = line[i + 1]
      if (nxt && nxt.value === cur.value) {
        // Merge nxt into cur so cur keeps identity while exposing both sources for smooth slide-to-merge animation.
        const val = cur.value * 2
        moved = true
        delta += val
        if (val > maxMerge) maxMerge = val
        if (val === 2048 && !state.won) reached2048 = true
        merges.push({
          fromA: { id: cur.id, value: cur.value, row: cur.row, col: cur.col },
          fromB: { id: nxt.id, value: nxt.value, row: nxt.row, col: nxt.col },
          toRow: tr,
          toCol: tc,
          newValue: val,
          resultId: cur.id,
        })
        nextTiles.push({ id: cur.id, value: val, row: tr, col: tc, merged: true })
        i += 1
      } else {
        if (cur.row !== tr || cur.col !== tc) moved = true
        nextTiles.push({ id: cur.id, value: cur.value, row: tr, col: tc })
      }
      outIdx += 1
    }
  }

  for (let i = 0; i < size; i += 1) {
    const coords: Array<[number, number]> = []
    for (let j = 0; j < size; j += 1) {
      if (dir === 'left') coords.push([i, j])
      else if (dir === 'right') coords.push([i, size - 1 - j])
      else if (dir === 'up') coords.push([j, i])
      else coords.push([size - 1 - j, i])
    }
    processLine(coords)
  }

  if (!moved) return emptyResult

  state.history.push(snapshot)
  if (state.history.length > MAX_UNDO) state.history.shift()

  state.tiles = nextTiles
  state.score += delta
  state.lastDelta = delta
  state.lastMaxMerge = maxMerge
  if (state.ranked && state.score > state.best) state.best = state.score
  if (reached2048) state.won = true

  spawnTile(state)
  state.over = !hasMoves(state.size, state.tiles)

  return {
    moved: true,
    delta,
    maxMerge,
    reached2048,
    gameOver: state.over,
    merges,
  }
}

export function undoMove(state: Game2048State): boolean {
  const prev = state.history.pop()
  if (!prev) return false
  state.tiles = cloneTiles(prev.tiles)
  state.score = prev.score
  state.won = prev.won
  state.keepGoing = prev.keepGoing
  state.over = prev.over
  state.nextId = prev.nextId
  state.rngState = prev.rngState
  state.lastDelta = 0
  state.lastMaxMerge = 0
  state.ranked = false
  return true
}

export function maxTileValue(state: Game2048State): number {
  let max = 0
  for (const t of state.tiles) if (t.value > max) max = t.value
  return max
}
