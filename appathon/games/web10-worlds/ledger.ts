import { BLOCKS } from './blocks'
import { SIZE } from './terrain'

/** One block, where it is, and when it was put there. */
export type Mark = [index: number, block: number, time: number]
export type Run = [start: number, length: number, block: number, time: number]

const DAY = 86_400_000

/**
 * Who changed each block last. Everyone in a world keeps one, and swaps marks.
 * The newest mark on a block wins, so every copy ends up the same whatever
 * order the marks arrive in, and nobody has to host.
 */
export class Ledger {
  private readonly when = new Float64Array(SIZE)
  private readonly mine = new Map<number, [block: number, time: number]>()
  private clock = 0

  /** Stamps blocks this person just changed. A slow clock still beats what it has already seen. */
  write(cells: ArrayLike<number>, values: ArrayLike<number>, now = Date.now()): Mark[] {
    const time = this.clock = Math.max(now, this.clock + 1)
    return Array.from(cells, (index, i) => {
      this.when[index] = time
      this.mine.set(index, [values[i]!, time])
      return [index, values[i]!, time]
    })
  }

  /** Takes in marks and returns the blocks that should change. Same moment: the higher block number wins. */
  merge(marks: Iterable<Mark>, blocks: Uint8Array, mine = false): Array<[number, number]> {
    const next = new Map<number, number>()
    for (const [index, block, time] of marks) {
      if (mine && time >= (this.mine.get(index)?.[1] ?? 0)) this.mine.set(index, [block, time])
      const held = this.when[index]!
      if (time < held || (time === held && block <= (next.get(index) ?? blocks[index]!))) continue
      this.when[index] = time
      this.clock = Math.max(this.clock, time)
      next.set(index, block)
    }
    return [...next].filter(([index, block]) => blocks[index] !== block)
  }

  /** Keeps someone else's still-standing blocks as this person's, so they outlive that person's access. */
  adopt(marks: Iterable<Mark>): void {
    for (const [index, block, time] of marks) if (this.when[index] === time) this.mine.set(index, [block, time])
  }

  own(): Run[] { return pack([...this.mine].map(([index, [block, time]]) => [index, block, time] as Mark).sort((a, b) => a[0] - b[0])) }

  /** Everything standing here that someone else put down. */
  others(blocks: Uint8Array): Run[] {
    const marks: Mark[] = []
    for (let i = 0; i < SIZE; i += 1) if (this.when[i] && this.mine.get(i)?.[1] !== this.when[i]) marks.push([i, blocks[i]!, this.when[i]!])
    return pack(marks)
  }
}

export function pack(marks: Mark[]): Run[] {
  const runs: Run[] = []
  for (const [index, block, time] of marks) {
    const last = runs.at(-1)
    if (last && last[0] + last[1] === index && last[2] === block && last[3] === time) last[1] += 1
    else runs.push([index, 1, block, time])
  }
  return runs
}

export function* unpack(runs: Run[]): Generator<Mark> {
  for (const [start, length, block, time] of runs) for (let i = 0; i < length; i += 1) yield [start + i, block, time]
}

/** Null unless every run is a real block in the world. Times far in the future would lock blocks, so they are refused. */
export function readRuns(value: unknown, now = Date.now()): Run[] | null {
  if (!Array.isArray(value)) return null
  let end = 0
  for (const run of value as unknown[]) {
    if (!Array.isArray(run) || run.length !== 4 || !run.every(Number.isInteger)) return null
    const [start, length, block, time] = run as Run
    if (start < end || length < 1 || start + length > SIZE || block < 0 || block >= BLOCKS.length || time < 1 || time > now + DAY) return null
    end = start + length
  }
  return value as Run[]
}

export function readMarks(value: unknown, now = Date.now()): Mark[] {
  if (!Array.isArray(value) || value.length > 4000) return []
  return (value as unknown[]).filter((mark): mark is Mark => Array.isArray(mark) && mark.length === 3 && mark.every(Number.isInteger)
    && mark[0] >= 0 && mark[0] < SIZE && mark[1] >= 0 && mark[1] < BLOCKS.length && mark[2] >= 1 && mark[2] <= now + DAY)
}
