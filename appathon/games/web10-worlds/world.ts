import { AIR, BLOCKS, PLANT, SOLID } from './blocks'
import type { ChunkChange } from './ledger'
import type { DimensionStyle } from './multiverse'
import {
  CHUNK, CHUNK_LAYER, CHUNK_SIZE, chunkCoord, chunkKey, findSpawn, generateChunk, localAt, localCell, localCoord, parseChunkKey, SY, TERRAIN_VERSION, validChunkKey,
} from './terrain'

export const FORMAT = 'web10-worlds'
export const FORMAT_VERSION = 2
export type Cell = [number, number, number]
/** A contiguous run of changed blocks inside one chunk: [chunkKey, start, length, block]. */
export type EditRun = [chunk: string, start: number, length: number, block: number]
/** Only what differs from the seed's own ground, addressed by chunk key + local start index + length. */
export interface WorldDocument { format: typeof FORMAT; version: number; terrain: number; seed: number; edits: EditRun[] }
export interface Bounds { min: Cell; max: Cell }
interface Step { cells: Array<[chunk: string, index: number]>; before: Uint8Array; after: Uint8Array }

const UNDO_LIMIT = 200
const SCRATCH_CACHE_LIMIT = 16
export const validSeed = (seed: unknown): seed is number => Number.isInteger(seed) && (seed as number) >= 0 && (seed as number) <= 0xffffffff

export class World {
  /** Currently loaded chunks (with edits applied), keyed by `chunkKey(cx, cz)`. */
  readonly chunks = new Map<string, Uint8Array>()
  /** Unedited generated ground for currently loaded chunks. */
  private readonly grounds = new Map<string, Uint8Array>()
  /** Every edited cell differing from ground, kept even when its chunk is dropped. */
  private readonly edits = new Map<string, Map<number, number>>()
  /** Tiny non-retaining LRU for reads of unloaded chunks so `chunks` stays bounded. */
  private readonly scratchCache = new Map<string, Uint8Array>()
  readonly spawn: Cell
  readonly spawnYaw: number
  private past: Step[] = []
  private future: Step[] = []
  /** Told about every block this person changes, undo and redo included. */
  onWrite: ((cells: Array<[chunk: string, index: number]>, values: Uint8Array) => void) | null = null

  constructor(readonly seed: number, edits: EditRun[] = [], readonly style: DimensionStyle = 'biomes') {
    for (const [chunk, start, length, block] of edits) {
      let map = this.edits.get(chunk)
      if (!map) { map = new Map(); this.edits.set(chunk, map) }
      for (let i = 0; i < length; i += 1) map.set(start + i, block)
    }
    const found = findSpawn(seed, (x, y, z) => !SOLID[this.get(x, y, z)] && !SOLID[this.get(x, y + 1, z)], style)
    this.spawn = found.spawn
    this.spawnYaw = found.yaw
  }

  hasChunk(cx: number, cz: number): boolean { return this.chunks.has(chunkKey(cx, cz)) }

  /** Generates the chunk (and applies retained edits) if absent, keeping it in `chunks`. */
  ensureChunk(cx: number, cz: number): Uint8Array {
    const key = chunkKey(cx, cz)
    const existing = this.chunks.get(key)
    if (existing) return existing
    const ground = this.scratchCache.get(key) ?? generateChunk(this.seed, cx, cz, this.style)
    this.scratchCache.delete(key)
    const blocks = ground.slice()
    const chunkEdits = this.edits.get(key)
    if (chunkEdits) {
      for (const [index, block] of chunkEdits) {
        if (blocks[index] === block) chunkEdits.delete(index)
        else blocks[index] = block
      }
      if (!chunkEdits.size) this.edits.delete(key)
    }
    this.grounds.set(key, ground)
    this.chunks.set(key, blocks)
    return blocks
  }

  /** Removes a chunk from memory. Unedited cells regenerate identically; edits remain in `edits`. */
  dropChunk(cx: number, cz: number): void {
    const key = chunkKey(cx, cz)
    this.chunks.delete(key)
    this.grounds.delete(key)
  }

  /**
   * Returns a loaded chunk if present, or generates its unedited cells (plus any retained edits)
   * without adding it to `chunks`. Used by lighting and meshing at chunk borders.
   */
  getChunkReadOnly(cx: number, cz: number): Uint8Array {
    const key = chunkKey(cx, cz)
    const loaded = this.chunks.get(key)
    if (loaded) return loaded
    let cached = this.scratchCache.get(key)
    if (cached) {
      this.scratchCache.delete(key)
      this.scratchCache.set(key, cached)
    } else {
      cached = generateChunk(this.seed, cx, cz, this.style)
      this.scratchCache.set(key, cached)
      if (this.scratchCache.size > SCRATCH_CACHE_LIMIT) {
        const oldest = this.scratchCache.keys().next().value
        if (oldest !== undefined) this.scratchCache.delete(oldest)
      }
    }
    const chunkEdits = this.edits.get(key)
    if (!chunkEdits || !chunkEdits.size) return cached
    const copy = cached.slice()
    for (const [index, block] of chunkEdits) copy[index] = block
    return copy
  }

  /** Reads a cell from `chunks` if loaded, or from the generator without retaining the chunk. */
  get(x: number, y: number, z: number): number {
    if (y < 0 || y >= SY) return AIR
    const cx = chunkCoord(x), cz = chunkCoord(z)
    const chunk = this.getChunkReadOnly(cx, cz)
    return chunk[localAt(localCoord(x), y, localCoord(z))]!
  }

  /** Reads a cell only from loaded chunks; returns AIR beyond them. */
  getLoaded(x: number, y: number, z: number): number {
    if (y < 0 || y >= SY) return AIR
    const chunk = this.chunks.get(chunkKey(chunkCoord(x), chunkCoord(z)))
    return chunk ? chunk[localAt(localCoord(x), y, localCoord(z))]! : AIR
  }

  /** Used by `Ledger.merge`: returns the current block when loaded, or null when absent. */
  loadedBlock = (chunk: string, index: number): number | null => {
    const arr = this.chunks.get(chunk)
    return arr ? arr[index]! : null
  }

  /** Writes one cell, generating its chunk first when absent. */
  set(x: number, y: number, z: number, block: number): void {
    if (y < 0 || y >= SY) return
    const cx = chunkCoord(x), cz = chunkCoord(z)
    const key = chunkKey(cx, cz)
    const index = localAt(localCoord(x), y, localCoord(z))
    this.ensureChunk(cx, cz)
    this.setCell(key, index, block)
  }

  get canUndo(): boolean { return this.past.length > 0 }
  get canRedo(): boolean { return this.future.length > 0 }

  /** Applies one undoable step and returns the box it touched, or null when nothing changed. */
  edit(changes: Iterable<readonly [number, number, number, number]>): Bounds | null {
    const next = new Map<string, [chunk: string, index: number, block: number, wx: number, wy: number, wz: number]>()
    for (const [x, y, z, block] of changes) {
      if (y < 0 || y >= SY) continue
      const cx = chunkCoord(x), cz = chunkCoord(z)
      const key = chunkKey(cx, cz)
      const index = localAt(localCoord(x), y, localCoord(z))
      next.set(`${key}:${index}`, [key, index, block, x, y, z])
    }
    // Flowers cannot hang in the air once their ground is gone.
    for (const [, [key, index, block, wx, wy, wz]] of [...next]) {
      const aboveY = wy + 1
      if (!SOLID[block] && aboveY < SY) {
        const aboveIndex = index + CHUNK_LAYER
        const aboveKey = `${key}:${aboveIndex}`
        const aboveBlock = next.get(aboveKey)?.[2] ?? this.get(wx, aboveY, wz)
        if (PLANT[aboveBlock]) next.set(aboveKey, [key, aboveIndex, AIR, wx, aboveY, wz])
      }
    }
    const touched: Array<[chunk: string, index: number, before: number, after: number]> = []
    for (const [, [key, index, block]] of next) {
      const coords = parseChunkKey(key)
      if (!coords) continue
      const chunk = this.ensureChunk(coords[0], coords[1])
      const before = chunk[index]!
      if (before !== block) touched.push([key, index, before, block])
    }
    if (!touched.length) return null
    const step: Step = {
      cells: touched.map(([key, index]) => [key, index]),
      before: Uint8Array.from(touched, ([, , before]) => before),
      after: Uint8Array.from(touched, ([, , , after]) => after),
    }
    this.past.push(step)
    if (this.past.length > UNDO_LIMIT) this.past.shift()
    this.future = []
    return this.apply(step, step.after)
  }

  undo(): Bounds | null {
    const step = this.untouched(this.past.pop(), 'after')
    if (!step) return null
    this.future.push(step)
    return this.apply(step, step.before)
  }

  redo(): Bounds | null {
    const step = this.untouched(this.future.pop(), 'before')
    if (!step) return null
    this.past.push(step)
    return this.apply(step, step.after)
  }

  /** Someone else may have built over part of a step since; their blocks stay. */
  private untouched(step: Step | undefined, expected: 'before' | 'after'): Step | null {
    if (!step) return null
    const keep: number[] = []
    for (let i = 0; i < step.cells.length; i += 1) {
      const [key, index] = step.cells[i]!
      const coords = parseChunkKey(key)
      if (!coords) continue
      const current = this.getChunkReadOnly(coords[0], coords[1])[index]!
      if (current === step[expected][i]) keep.push(i)
    }
    return keep.length ? {
      cells: keep.map((i) => step.cells[i]!),
      before: Uint8Array.from(keep, (i) => step.before[i]!),
      after: Uint8Array.from(keep, (i) => step.after[i]!),
    } : null
  }

  /** Puts all edited ground back as one undoable step. */
  reset(): Bounds | null {
    const cells: Array<[chunk: string, index: number]> = []
    const before: number[] = []
    const after: number[] = []
    for (const [key, chunkEdits] of this.edits) {
      const coords = parseChunkKey(key)
      if (!coords) continue
      const ground = this.grounds.get(key) ?? generateChunk(this.seed, coords[0], coords[1], this.style)
      const loaded = this.chunks.get(key)
      for (const [index, block] of chunkEdits) {
        const g = ground[index]!
        const cur = loaded ? loaded[index]! : block
        if (cur === g) continue
        cells.push([key, index])
        before.push(cur)
        after.push(g)
      }
    }
    if (!cells.length) return null
    const step: Step = { cells, before: Uint8Array.from(before), after: Uint8Array.from(after) }
    this.past.push(step)
    this.future = []
    return this.apply(step, step.after)
  }

  /**
   * Blocks other people changed (or restored from the ledger). They are not this
   * person's to undo. Updates `edits` even for unloaded chunks, and applies to
   * loaded chunks immediately.
   */
  patch(changes: ChunkChange[]): Bounds | null {
    if (!changes.length) return null
    const cells: Array<[chunk: string, index: number]> = []
    const values = new Uint8Array(changes.length)
    changes.forEach(([chunk, index, block], i) => { cells.push([chunk, index]); values[i] = block })
    return this.place(cells, values)
  }

  /** Retains edits for a chunk without loading it (used when merging marks for absent chunks). */
  retainEdits(changes: ChunkChange[]): void {
    for (const [key, index, block] of changes) {
      const loaded = this.chunks.get(key)
      if (loaded) {
        this.setCell(key, index, block)
        continue
      }
      let map = this.edits.get(key)
      if (!map) { map = new Map(); this.edits.set(key, map) }
      map.set(index, block)
    }
  }

  private apply({ cells }: Step, values: Uint8Array): Bounds {
    const bounds = this.place(cells, values)
    this.onWrite?.(cells, values)
    return bounds
  }

  private setCell(key: string, index: number, block: number): void {
    const chunk = this.chunks.get(key)
    const ground = this.grounds.get(key)
    if (chunk) chunk[index] = block
    if (ground && ground[index] === block) {
      const map = this.edits.get(key)
      if (map) {
        map.delete(index)
        if (!map.size) this.edits.delete(key)
      }
    } else {
      let map = this.edits.get(key)
      if (!map) { map = new Map(); this.edits.set(key, map) }
      map.set(index, block)
    }
  }

  private place(cells: Array<[chunk: string, index: number]>, values: Uint8Array): Bounds {
    const min: Cell = [Infinity, Infinity, Infinity]
    const max: Cell = [-Infinity, -Infinity, -Infinity]
    cells.forEach(([key, index], i) => {
      this.setCell(key, index, values[i]!)
      const coords = parseChunkKey(key)
      if (!coords) return
      const [lx, y, lz] = localCell(index)
      const wx = coords[0] * CHUNK + lx, wz = coords[1] * CHUNK + lz
      if (wx < min[0]) min[0] = wx
      if (wx > max[0]) max[0] = wx
      if (y < min[1]) min[1] = y
      if (y > max[1]) max[1] = y
      if (wz < min[2]) min[2] = wz
      if (wz > max[2]) max[2] = wz
    })
    return { min, max }
  }

  changed(): number {
    let count = 0
    for (const map of this.edits.values()) count += map.size
    return count
  }

  serialize(): WorldDocument {
    const edits: EditRun[] = []
    const keys = [...this.edits.keys()].sort()
    for (const key of keys) {
      const map = this.edits.get(key)!
      const sorted = [...map.entries()].sort((a, b) => a[0] - b[0])
      for (const [index, block] of sorted) {
        const last = edits[edits.length - 1]
        if (last && last[0] === key && last[3] === block && last[1] + last[2] === index) last[2] += 1
        else edits.push([key, index, 1, block])
      }
    }
    return { format: FORMAT, version: FORMAT_VERSION, terrain: TERRAIN_VERSION, seed: this.seed, edits }
  }
}

export function parseWorld(raw: string): { ok: true; document: WorldDocument } | { ok: false; error: string } {
  const no = (error: string): { ok: false; error: string } => ({ ok: false, error })
  let value: unknown
  try { value = JSON.parse(raw) } catch { return no('That file is not a world.') }
  if (!value || typeof value !== 'object') return no('That file is not a world.')
  const doc = value as Partial<WorldDocument>
  if (doc.format !== FORMAT) return no('That file is not a world.')
  if (doc.version !== FORMAT_VERSION || doc.terrain !== TERRAIN_VERSION) return no('That world was made by a different version.')
  if (!validSeed(doc.seed)) return no('That world has no ground to stand on.')
  if (!Array.isArray(doc.edits)) return no('That world is damaged.')
  const edits: EditRun[] = []
  let prevChunk = ''
  let end = 0
  for (const run of doc.edits as unknown[]) {
    if (!Array.isArray(run) || run.length !== 4) return no('That world is damaged.')
    const [chunk, start, length, block] = run as unknown[]
    if (!validChunkKey(chunk) || ![start, length, block].every(Number.isInteger)) return no('That world is damaged.')
    const s = start as number, l = length as number, b = block as number
    if (prevChunk && chunk < prevChunk) return no('That world is damaged.')
    if (chunk !== prevChunk) { prevChunk = chunk; end = 0 }
    if (s < end || l < 1 || s + l > CHUNK_SIZE || b < 0 || b >= BLOCKS.length) return no('That world is damaged.')
    end = s + l
    edits.push([chunk, s, l, b])
  }
  return { ok: true, document: { format: FORMAT, version: FORMAT_VERSION, terrain: TERRAIN_VERSION, seed: doc.seed, edits } }
}
