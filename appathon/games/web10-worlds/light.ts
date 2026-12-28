import { ABSORB, LAMP } from './blocks'
import { CHUNK, CHUNK_SIZE, chunkCoord, chunkKey, localAt, localCoord, SY } from './terrain'
import type { Bounds, World } from './world'

const PAD = 15
const W = CHUNK + PAD * 2
const LAYER = W * W
const VOL = W * SY * W

// Reused scratch buffers avoid allocating ~400 KB per chunk solved.
const scratchBlocks = new Uint8Array(VOL)
const scratchSky = new Uint8Array(VOL)
const scratchLamp = new Uint8Array(VOL)
const scratchFloor = new Uint8Array(LAYER)
const queue = new Int32Array(VOL * 2)

const idx = (x: number, y: number, z: number): number => (y * W + z) * W + x

/** Two channels, 0-15 each, stored per chunk: daylight from above, and lamp glow. */
export class Light {
  readonly sky = new Map<string, Uint8Array>()
  readonly lamp = new Map<string, Uint8Array>()

  constructor(private readonly world: World) {}

  has(cx: number, cz: number): boolean { return this.sky.has(chunkKey(cx, cz)) }

  dropChunk(cx: number, cz: number): void {
    const key = chunkKey(cx, cz)
    this.sky.delete(key)
    this.lamp.delete(key)
  }

  getSky(x: number, y: number, z: number): number {
    if (y >= SY) return 15
    if (y < 0) return 0
    const arr = this.sky.get(chunkKey(chunkCoord(x), chunkCoord(z)))
    return arr ? arr[localAt(localCoord(x), y, localCoord(z))]! : 15
  }

  getLamp(x: number, y: number, z: number): number {
    if (y < 0 || y >= SY) return 0
    const arr = this.lamp.get(chunkKey(chunkCoord(x), chunkCoord(z)))
    return arr ? arr[localAt(localCoord(x), y, localCoord(z))]! : 0
  }

  /**
   * Computes light for one chunk using a 15-cell margin around it.
   * Border cells read from loaded chunks or scratch-generated neighbors without retaining them.
   */
  solveChunk(cx: number, cz: number): void {
    const x0 = cx * CHUNK - PAD
    const z0 = cz * CHUNK - PAD
    const x1 = cx * CHUNK + CHUNK + PAD - 1
    const z1 = cz * CHUNK + CHUNK + PAD - 1

    const ncx0 = chunkCoord(x0), ncx1 = chunkCoord(x1)
    const ncz0 = chunkCoord(z0), ncz1 = chunkCoord(z1)
    const gridW = ncx1 - ncx0 + 1
    const localChunks: Uint8Array[] = []
    for (let nz = ncz0; nz <= ncz1; nz += 1) {
      for (let nx = ncx0; nx <= ncx1; nx += 1) {
        localChunks.push(this.world.getChunkReadOnly(nx, nz))
      }
    }

    for (let sz = 0; sz < W; sz += 1) {
      const wz = z0 + sz
      const oz = (Math.floor(wz / CHUNK) - ncz0) * gridW
      const lz = (wz & 15) << 4
      for (let sx = 0; sx < W; sx += 1) {
        const wx = x0 + sx
        const src = localChunks[oz + Math.floor(wx / CHUNK) - ncx0]!
        const colOffset = lz | (wx & 15)
        const dstCol = sz * W + sx
        for (let y = 0; y < SY; y += 1) {
          scratchBlocks[y * LAYER + dstCol] = src[(y << 8) | colOffset]!
        }
      }
    }

    scratchSky.fill(0)
    scratchLamp.fill(0)

    let skyHead = 0, skyTail = 0
    let lampHead = 0, lampTail = 0
    for (let sz = 0; sz < W; sz += 1) {
      for (let sx = 0; sx < W; sx += 1) {
        let y = SY
        while (y > 0 && ABSORB[scratchBlocks[idx(sx, y - 1, sz)]!] === 0) {
          y -= 1
          scratchSky[idx(sx, y, sz)] = 15
        }
        scratchFloor[sz * W + sx] = y
      }
    }
    for (let sz = 0; sz < W; sz += 1) {
      for (let sx = 0; sx < W; sx += 1) {
        const c = sz * W + sx
        const f = scratchFloor[c]!
        const rim = Math.max(
          f + 1,
          sx > 0 ? scratchFloor[c - 1]! : 0,
          sx < W - 1 ? scratchFloor[c + 1]! : 0,
          sz > 0 ? scratchFloor[c - W]! : 0,
          sz < W - 1 ? scratchFloor[c + W]! : 0,
        )
        for (let y = f; y < Math.min(SY, rim); y += 1) queue[skyTail++] = idx(sx, y, sz)
      }
    }
    this.spread(scratchSky, skyHead, skyTail)

    for (let i = 0; i < VOL; i += 1) {
      if (scratchBlocks[i] === LAMP) {
        scratchLamp[i] = 15
        queue[lampTail++] = i
      }
    }
    if (lampTail > 0) this.spread(scratchLamp, lampHead, lampTail)

    const key = chunkKey(cx, cz)
    const outSky = this.sky.get(key) ?? new Uint8Array(CHUNK_SIZE)
    const outLamp = this.lamp.get(key) ?? new Uint8Array(CHUNK_SIZE)
    for (let y = 0; y < SY; y += 1) {
      const dstBase = y << 8
      const srcBase = y * LAYER
      for (let lz = 0; lz < CHUNK; lz += 1) {
        const srcRow = srcBase + (lz + PAD) * W + PAD
        const dstRow = dstBase + (lz << 4)
        outSky.set(scratchSky.subarray(srcRow, srcRow + CHUNK), dstRow)
        outLamp.set(scratchLamp.subarray(srcRow, srcRow + CHUNK), dstRow)
      }
    }
    this.sky.set(key, outSky)
    this.lamp.set(key, outLamp)
  }

  private spread(field: Uint8Array, head: number, tail: number): void {
    while (head < tail) {
      const i = queue[head++]!
      const value = field[i]!
      if (value < 2) continue
      const y = (i / LAYER) | 0
      const rem = i - y * LAYER
      const sz = (rem / W) | 0
      const sx = rem - sz * W

      if (sx > 0) {
        const n = i - 1
        const next = value - 1 - ABSORB[scratchBlocks[n]!]!
        if (next > field[n]!) { field[n] = next; queue[tail++] = n }
      }
      if (sx < W - 1) {
        const n = i + 1
        const next = value - 1 - ABSORB[scratchBlocks[n]!]!
        if (next > field[n]!) { field[n] = next; queue[tail++] = n }
      }
      if (sz > 0) {
        const n = i - W
        const next = value - 1 - ABSORB[scratchBlocks[n]!]!
        if (next > field[n]!) { field[n] = next; queue[tail++] = n }
      }
      if (sz < W - 1) {
        const n = i + W
        const next = value - 1 - ABSORB[scratchBlocks[n]!]!
        if (next > field[n]!) { field[n] = next; queue[tail++] = n }
      }
      if (y > 0) {
        const n = i - LAYER
        const next = value - 1 - ABSORB[scratchBlocks[n]!]!
        if (next > field[n]!) { field[n] = next; queue[tail++] = n }
      }
      if (y < SY - 1) {
        const n = i + LAYER
        const next = value - 1 - ABSORB[scratchBlocks[n]!]!
        if (next > field[n]!) { field[n] = next; queue[tail++] = n }
      }
    }
  }

  /**
   * Relights the edited chunk(s) and the chunks they border (all loaded chunks
   * within 15 cells of `bounds`). Returns the chunk keys whose meshes may have changed.
   */
  update({ min, max }: Bounds): Set<string> {
    const dirty = new Set<string>()
    if (!Number.isFinite(min[0])) return dirty
    const cx0 = chunkCoord(min[0] - PAD), cx1 = chunkCoord(max[0] + PAD)
    const cz0 = chunkCoord(min[2] - PAD), cz1 = chunkCoord(max[2] + PAD)
    for (let cz = cz0; cz <= cz1; cz += 1) {
      for (let cx = cx0; cx <= cx1; cx += 1) {
        const key = chunkKey(cx, cz)
        if (!this.world.hasChunk(cx, cz) && !this.sky.has(key)) continue
        const oldSky = this.sky.get(key)?.slice()
        const oldLamp = this.lamp.get(key)?.slice()
        this.solveChunk(cx, cz)
        const newSky = this.sky.get(key)!
        const newLamp = this.lamp.get(key)!
        let changed = !oldSky || !oldLamp
        if (!changed) {
          for (let i = 0; i < CHUNK_SIZE; i += 1) {
            if (oldSky![i] !== newSky[i] || oldLamp![i] !== newLamp[i]) { changed = true; break }
          }
        }
        if (changed) {
          dirty.add(key)
          // Border faces in adjacent chunks sample this chunk's light.
          for (let dz = -1; dz <= 1; dz += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const nk = chunkKey(cx + dx, cz + dz)
              if (this.sky.has(nk)) dirty.add(nk)
            }
          }
        }
      }
    }
    const ecx0 = chunkCoord(min[0] - 1), ecx1 = chunkCoord(max[0] + 1)
    const ecz0 = chunkCoord(min[2] - 1), ecz1 = chunkCoord(max[2] + 1)
    for (let cz = ecz0; cz <= ecz1; cz += 1) {
      for (let cx = ecx0; cx <= ecx1; cx += 1) {
        if (this.world.hasChunk(cx, cz)) dirty.add(chunkKey(cx, cz))
      }
    }
    return dirty
  }
}
