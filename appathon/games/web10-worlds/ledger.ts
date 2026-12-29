import { BLOCKS } from './blocks'
import { CHUNK_SIZE, validChunkKey } from './terrain'

/** One block inside one chunk, and when it was put there. */
export type Mark = [chunk: string, index: number, block: number, time: number]
/** A contiguous run of identical blocks inside one chunk. */
export type Run = [chunk: string, start: number, length: number, block: number, time: number]
export type ChunkChange = [chunk: string, index: number, block: number]

const DAY = 86_400_000

const compareMarks = (a: Mark, b: Mark): number =>
  a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]

/**
 * Who changed each block last, keyed by chunk key + chunk-local index.
 * The newest mark on a block wins, so every copy ends up the same whatever
 * order the marks arrive in, and nobody has to host.
 * Marks for unloaded chunks are retained and returned when those chunks load.
 */
export class Ledger {
  /** Every winning mark across all chunks (loaded or unloaded). */
  private readonly standing = new Map<string, Map<number, [block: number, time: number]>>()
  /** Only this person's marks across all chunks. */
  private readonly mine = new Map<string, Map<number, [block: number, time: number]>>()
  private clock = 0

  private bucket(store: Map<string, Map<number, [number, number]>>, chunk: string): Map<number, [number, number]> {
    let map = store.get(chunk)
    if (!map) { map = new Map(); store.set(chunk, map) }
    return map
  }

  /** Stamps blocks this person just changed. A slow clock still beats what it has already seen. */
  write(cells: Array<[chunk: string, index: number]>, values: ArrayLike<number>, now = Date.now()): Mark[] {
    const time = this.clock = Math.max(now, this.clock + 1)
    return cells.map(([chunk, index], i) => {
      const block = values[i]!
      this.bucket(this.standing, chunk).set(index, [block, time])
      this.bucket(this.mine, chunk).set(index, [block, time])
      return [chunk, index, block, time]
    })
  }

  /**
   * Takes in marks, retains them for future chunk generation, and returns changes
   * for chunks that are currently loaded (`getBlock` returns null for unloaded chunks).
   * Same moment: the higher block number wins.
   */
  merge(
    marks: Iterable<Mark>,
    getBlock: (chunk: string, index: number) => number | null,
    mine = false,
  ): ChunkChange[] {
    const changed = new Map<string, Map<number, number>>()
    for (const [chunk, index, block, time] of marks) {
      if (mine) {
        const myChunk = this.bucket(this.mine, chunk)
        if (time >= (myChunk.get(index)?.[1] ?? 0)) myChunk.set(index, [block, time])
      }
      const chunkMap = this.bucket(this.standing, chunk)
      const held = chunkMap.get(index)
      if (held && (time < held[1] || (time === held[1] && block <= held[0]))) continue
      chunkMap.set(index, [block, time])
      this.clock = Math.max(this.clock, time)
      const current = getBlock(chunk, index)
      if (current === null) continue
      let nextMap = changed.get(chunk)
      if (!nextMap) { nextMap = new Map(); changed.set(chunk, nextMap) }
      if (current !== block) nextMap.set(index, block)
      else nextMap.delete(index)
    }
    const out: ChunkChange[] = []
    for (const [chunk, entries] of changed) {
      for (const [index, block] of entries) out.push([chunk, index, block])
    }
    return out
  }

  /** Keeps someone else's still-standing blocks as this person's, so they outlive that person's access. */
  adopt(marks: Iterable<Mark>): void {
    for (const [chunk, index, block, time] of marks) {
      const held = this.standing.get(chunk)?.get(index)
      if (held && held[1] === time) this.bucket(this.mine, chunk).set(index, [block, time])
    }
  }

  /** Standing edits for one chunk, applied the moment that chunk is generated. */
  marksForChunk(chunk: string): Array<[index: number, block: number]> {
    const map = this.standing.get(chunk)
    if (!map) return []
    const out: Array<[number, number]> = []
    for (const [index, [block]] of map) out.push([index, block])
    return out
  }

  own(): Run[] {
    const marks: Mark[] = []
    for (const [chunk, map] of this.mine) {
      for (const [index, [block, time]] of map) marks.push([chunk, index, block, time])
    }
    return pack(marks.sort(compareMarks))
  }

  /** Everything standing here that someone else put down. */
  others(): Run[] {
    const marks: Mark[] = []
    for (const [chunk, map] of this.standing) {
      const myMap = this.mine.get(chunk)
      for (const [index, [block, time]] of map) {
        if (myMap?.get(index)?.[1] !== time) marks.push([chunk, index, block, time])
      }
    }
    return pack(marks.sort(compareMarks))
  }
}

export function pack(marks: Mark[]): Run[] {
  const runs: Run[] = []
  for (const [chunk, index, block, time] of marks) {
    const last = runs.at(-1)
    if (last && last[0] === chunk && last[1] + last[2] === index && last[3] === block && last[4] === time) {
      last[2] += 1
    } else {
      runs.push([chunk, index, 1, block, time])
    }
  }
  return runs
}

export function* unpack(runs: Run[]): Generator<Mark> {
  for (const [chunk, start, length, block, time] of runs) {
    for (let i = 0; i < length; i += 1) yield [chunk, start + i, block, time]
  }
}

/** Null unless every run is a real block inside a valid chunk. Times far in the future are refused. */
export function readRuns(value: unknown, now = Date.now()): Run[] | null {
  if (!Array.isArray(value)) return null
  let prevChunk = ''
  let end = 0
  for (const run of value as unknown[]) {
    if (!Array.isArray(run) || run.length !== 5) return null
    const [chunk, start, length, block, time] = run as unknown[]
    if (!validChunkKey(chunk)) return null
    if (![start, length, block, time].every(Number.isInteger)) return null
    const s = start as number, l = length as number, b = block as number, t = time as number
    if (prevChunk && chunk < prevChunk) return null
    if (chunk !== prevChunk) { prevChunk = chunk; end = 0 }
    if (s < end || l < 1 || s + l > CHUNK_SIZE || b < 0 || b >= BLOCKS.length || t < 1 || t > now + DAY) return null
    end = s + l
  }
  return value as Run[]
}

export function readMarks(value: unknown, now = Date.now()): Mark[] {
  if (!Array.isArray(value) || value.length > 4000) return []
  return (value as unknown[]).filter((mark): mark is Mark => {
    if (!Array.isArray(mark) || mark.length !== 4) return false
    const [chunk, index, block, time] = mark as unknown[]
    return validChunkKey(chunk)
      && [index, block, time].every(Number.isInteger)
      && (index as number) >= 0 && (index as number) < CHUNK_SIZE
      && (block as number) >= 0 && (block as number) < BLOCKS.length
      && (time as number) >= 1 && (time as number) <= now + DAY
  })
}
