import { ABSORB, LAMP } from './blocks'
import { at, SIZE, SX, SY, SZ } from './terrain'
import type { Bounds, World } from './world'

export const CHUNK = 16
export const CHUNKS = SX / CHUNK
const LAYER = SX * SZ

/** Two channels, 0-15 each: daylight that seeps in from above, and lamp glow. */
export class Light {
  readonly sky = new Uint8Array(SIZE)
  readonly lamp = new Uint8Array(SIZE)
  constructor(private readonly world: World) { this.solve(0, SX - 1, 0, SZ - 1) }

  /** Light never travels more than 15 cells, so only that far around an edit is solved again.
   * Returns the chunks whose look may have changed. */
  update({ min, max }: Bounds): Set<number> {
    const x0 = Math.max(0, min[0] - 15), x1 = Math.min(SX - 1, max[0] + 15), z0 = Math.max(0, min[2] - 15), z1 = Math.min(SZ - 1, max[2] + 15)
    const width = x1 - x0 + 1
    const rows: Uint8Array[] = []
    for (let y = 0; y < SY; y += 1) for (let z = z0; z <= z1; z += 1) {
      const i = at(x0, y, z)
      rows.push(this.sky.slice(i, i + width), this.lamp.slice(i, i + width))
    }
    this.solve(x0, x1, z0, z1)
    const dirty = new Set<number>()
    const mark = (x: number, z: number): void => {
      for (let cz = Math.max(0, z - 1) >> 4; cz <= Math.min(SZ - 1, z + 1) >> 4; cz += 1) for (let cx = Math.max(0, x - 1) >> 4; cx <= Math.min(SX - 1, x + 1) >> 4; cx += 1) dirty.add(cz * CHUNKS + cx)
    }
    let row = 0
    for (let y = 0; y < SY; y += 1) for (let z = z0; z <= z1; z += 1) {
      const sky = rows[row]!, lamp = rows[row + 1]!
      row += 2
      const i = at(x0, y, z)
      for (let x = 0; x < width; x += 1) if (sky[x] !== this.sky[i + x] || lamp[x] !== this.lamp[i + x]) mark(x0 + x, z)
    }
    for (let z = min[2]; z <= max[2]; z += 1) for (let x = min[0]; x <= max[0]; x += 1) mark(x, z)
    return dirty
  }

  private solve(x0: number, x1: number, z0: number, z1: number): void {
    const { blocks } = this.world
    const { sky, lamp } = this
    const width = x1 - x0 + 1
    for (let y = 0; y < SY; y += 1) for (let z = z0; z <= z1; z += 1) {
      const i = at(x0, y, z)
      sky.fill(0, i, i + width)
      lamp.fill(0, i, i + width)
    }
    const skyQueue: number[] = [], lampQueue: number[] = []
    const floor = new Uint8Array(LAYER)
    for (let z = z0; z <= z1; z += 1) for (let x = x0; x <= x1; x += 1) {
      let y = SY
      while (y > 0 && ABSORB[blocks[at(x, y - 1, z)]!] === 0) { y -= 1; sky[at(x, y, z)] = 15 }
      floor[z * SX + x] = y
    }
    for (let z = z0; z <= z1; z += 1) for (let x = x0; x <= x1; x += 1) {
      const c = z * SX + x
      const rim = Math.max(floor[c]! + 1, x > x0 ? floor[c - 1]! : 0, x < x1 ? floor[c + 1]! : 0, z > z0 ? floor[c - SX]! : 0, z < z1 ? floor[c + SX]! : 0)
      for (let y = floor[c]!; y < Math.min(SY, rim); y += 1) skyQueue.push(at(x, y, z))
      for (let y = 0; y < SY; y += 1) if (blocks[at(x, y, z)] === LAMP) { lamp[at(x, y, z)] = 15; lampQueue.push(at(x, y, z)) }
    }
    // Untouched light just outside flows back in.
    const seed = (x: number, z: number): void => {
      if (x < 0 || z < 0 || x >= SX || z >= SZ) return
      for (let y = 0; y < SY; y += 1) {
        const i = at(x, y, z)
        if (sky[i]! > 1) skyQueue.push(i)
        if (lamp[i]! > 1) lampQueue.push(i)
      }
    }
    for (let x = x0; x <= x1; x += 1) { seed(x, z0 - 1); seed(x, z1 + 1) }
    for (let z = z0; z <= z1; z += 1) { seed(x0 - 1, z); seed(x1 + 1, z) }
    this.spread(sky, skyQueue)
    this.spread(lamp, lampQueue)
  }

  private spread(field: Uint8Array, queue: number[]): void {
    const { blocks } = this.world
    const visit = (index: number, from: number): void => {
      const value = from - 1 - ABSORB[blocks[index]!]!
      if (value > field[index]!) { field[index] = value; queue.push(index) }
    }
    for (let head = 0; head < queue.length; head += 1) {
      const i = queue[head]!
      const value = field[i]!
      if (value < 2) continue
      const x = i % SX, z = Math.floor(i / SX) % SZ
      if (x > 0) visit(i - 1, value)
      if (x < SX - 1) visit(i + 1, value)
      if (z > 0) visit(i - SX, value)
      if (z < SZ - 1) visit(i + SX, value)
      if (i >= LAYER) visit(i - LAYER, value)
      if (i < SIZE - LAYER) visit(i + LAYER, value)
    }
  }
}
