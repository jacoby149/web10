import { AIR, BLOCKS, PLANT, SOLID } from './blocks'
import { at, generate, inside, SIZE, SX, SY, SZ, TERRAIN_VERSION, WORLD_TYPES, type WorldType } from './terrain'

export const FORMAT = 'web10-worlds'
export const FORMAT_VERSION = 1
export type Cell = [number, number, number]
/** Only what differs from the seed's own ground, as sorted [start, length, block] runs. */
export interface WorldDocument { format: typeof FORMAT; version: number; terrain: number; type: WorldType; seed: number; size: Cell; edits: Cell[] }
export interface Bounds { min: Cell; max: Cell }
interface Step { cells: Uint32Array; before: Uint8Array; after: Uint8Array }

const UNDO_LIMIT = 200
export const validSeed = (seed: unknown): seed is number => Number.isInteger(seed) && (seed as number) >= 0 && (seed as number) <= 0xffffffff
const cellOf = (index: number): Cell => [index % SX, Math.floor(index / (SX * SZ)), Math.floor(index / SX) % SZ]

export class World {
  readonly blocks: Uint8Array
  readonly spawn: Cell
  readonly spawnYaw: number
  private readonly ground: Uint8Array
  private past: Step[] = []
  private future: Step[] = []
  /** Told about every block this person changes, undo and redo included. */
  onWrite: ((cells: Uint32Array, values: Uint8Array) => void) | null = null

  constructor(readonly type: WorldType, readonly seed: number, edits: Cell[] = []) {
    const terrain = generate(type, seed)
    this.ground = terrain.blocks
    this.blocks = terrain.blocks.slice()
    this.spawn = terrain.spawn
    this.spawnYaw = terrain.yaw
    for (const [start, length, block] of edits) this.blocks.fill(block, start, start + length)
  }

  get(x: number, y: number, z: number): number { return inside(x, y, z) ? this.blocks[at(x, y, z)]! : AIR }
  get canUndo(): boolean { return this.past.length > 0 }
  get canRedo(): boolean { return this.future.length > 0 }

  /** Applies one undoable step and returns the box it touched, or null when nothing changed. */
  edit(changes: Iterable<readonly [number, number, number, number]>): Bounds | null {
    const next = new Map<number, number>()
    for (const [x, y, z, block] of changes) if (inside(x, y, z)) next.set(at(x, y, z), block)
    // Flowers cannot hang in the air once their ground is gone.
    for (const [index, block] of [...next]) {
      const above = index + SX * SZ
      if (!SOLID[block] && above < SIZE && PLANT[next.get(above) ?? this.blocks[above]!]) next.set(above, AIR)
    }
    const cells = [...next.keys()].filter((index) => this.blocks[index] !== next.get(index))
    if (!cells.length) return null
    const step: Step = { cells: Uint32Array.from(cells), before: Uint8Array.from(cells, (index) => this.blocks[index]!), after: Uint8Array.from(cells, (index) => next.get(index)!) }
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
    const keep = [...step.cells.keys()].filter((i) => this.blocks[step.cells[i]!] === step[expected][i])
    return keep.length ? { cells: Uint32Array.from(keep, (i) => step.cells[i]!), before: Uint8Array.from(keep, (i) => step.before[i]!), after: Uint8Array.from(keep, (i) => step.after[i]!) } : null
  }

  /** Puts the ground back as one undoable step. */
  reset(): Bounds | null {
    const cells = [...this.blocks.keys()].filter((i) => this.blocks[i] !== this.ground[i])
    if (!cells.length) return null
    const step: Step = { cells: Uint32Array.from(cells), before: Uint8Array.from(cells, (i) => this.blocks[i]!), after: Uint8Array.from(cells, (i) => this.ground[i]!) }
    this.past.push(step)
    this.future = []
    return this.apply(step, step.after)
  }

  /** Blocks other people changed. They are not this person's to undo. */
  patch(changes: Array<[number, number]>): Bounds | null {
    if (!changes.length) return null
    return this.place(Uint32Array.from(changes, ([i]) => i), Uint8Array.from(changes, ([, block]) => block))
  }

  private apply({ cells }: Step, values: Uint8Array): Bounds {
    const bounds = this.place(cells, values)
    this.onWrite?.(cells, values)
    return bounds
  }

  private place(cells: Uint32Array, values: Uint8Array): Bounds {
    const min: Cell = [SX, SY, SZ], max: Cell = [0, 0, 0]
    cells.forEach((index, i) => {
      this.blocks[index] = values[i]!
      cellOf(index).forEach((value, axis) => { min[axis] = Math.min(min[axis]!, value); max[axis] = Math.max(max[axis]!, value) })
    })
    return { min, max }
  }

  changed(): number {
    let count = 0
    for (let i = 0; i < SIZE; i += 1) if (this.blocks[i] !== this.ground[i]) count += 1
    return count
  }

  serialize(): WorldDocument {
    const edits: Cell[] = []
    for (let i = 0; i < SIZE; i += 1) {
      const block = this.blocks[i]!
      if (block === this.ground[i]) continue
      const last = edits[edits.length - 1]
      if (last && last[2] === block && last[0] + last[1] === i) last[1] += 1
      else edits.push([i, 1, block])
    }
    return { format: FORMAT, version: FORMAT_VERSION, terrain: TERRAIN_VERSION, type: this.type, seed: this.seed, size: [SX, SY, SZ], edits }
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
  if (!WORLD_TYPES.includes(doc.type as WorldType) || !validSeed(doc.seed)) return no('That world has no ground to stand on.')
  if (!Array.isArray(doc.size) || doc.size.join() !== [SX, SY, SZ].join()) return no('That world is a different size.')
  if (!Array.isArray(doc.edits)) return no('That world is damaged.')
  const edits: Cell[] = []
  let end = 0
  for (const run of doc.edits as unknown[]) {
    if (!Array.isArray(run) || run.length !== 3 || !run.every(Number.isInteger)) return no('That world is damaged.')
    const [start, length, block] = run as Cell
    if (start < end || length < 1 || start + length > SIZE || block < 0 || block >= BLOCKS.length) return no('That world is damaged.')
    end = start + length
    edits.push([start, length, block])
  }
  return { ok: true, document: { format: FORMAT, version: FORMAT_VERSION, terrain: TERRAIN_VERSION, type: doc.type as WorldType, seed: doc.seed, size: [SX, SY, SZ], edits } }
}
