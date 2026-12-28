import {
  AIR, AMBER, BLOSSOM, BLUEBELL, DAISY, EARTH, GRASS, LEAVES, LOG, OPAQUE, POPPY, SAND, SNOW, STONE, TALL, WATER,
} from './blocks'
import type { DimensionStyle } from './multiverse'

export const CHUNK = 16
export const SY = 64
export const CHUNK_LAYER = CHUNK * CHUNK
export const CHUNK_SIZE = CHUNK * SY * CHUNK
export const SEA = 14
/**
 * Scratch margin on each horizontal side when generating a chunk so tree crowns
 * whose trunks sit in a neighboring chunk are computed consistently.
 * Measured max horizontal offset of `treeCells` is 3 cells (exceeding 2); raise
 * this single constant if a future feature reaches further.
 */
export const MARGIN = 3
/** Bump when the same seed would make different ground: saved worlds only store what changed. */
export const TERRAIN_VERSION = 2

export const HEIGHT_FREQ = 1 / 24
/** Sampled well below one quarter of the height frequency (1/96) so biomes span minutes on foot. */
export const BIOME_FREQ = 1 / 160
const BIOME_SEED_OFFSET = 101

const MAX_CHUNK_COORD = 1_000_000
const CHUNK_KEY_RE = /^-?\d+,-?\d+$/

/** Floor division keeps negative coordinates in chunk -1, -2, ... instead of truncating toward 0. */
export const chunkCoord = (value: number): number => Math.floor(value / CHUNK)
export const localCoord = (value: number): number => ((value % CHUNK) + CHUNK) % CHUNK
export const chunkKey = (cx: number, cz: number): string => `${cx},${cz}`

export function validChunkKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 24 || !CHUNK_KEY_RE.test(value)) return false
  const parts = value.split(',')
  const cx = Number(parts[0]), cz = Number(parts[1])
  return Number.isSafeInteger(cx) && Number.isSafeInteger(cz)
    && Math.abs(cx) <= MAX_CHUNK_COORD && Math.abs(cz) <= MAX_CHUNK_COORD
    && `${cx},${cz}` === value
}

export function parseChunkKey(key: string): [number, number] | null {
  if (!validChunkKey(key)) return null
  const comma = key.indexOf(',')
  return [Number(key.slice(0, comma)), Number(key.slice(comma + 1))]
}

export const localAt = (lx: number, y: number, lz: number): number => (y << 8) | (lz << 4) | lx
export const localCell = (index: number): [number, number, number] => [index & 15, index >>> 8, (index >>> 4) & 15]

/** Only integer hashing, + - * / and sqrt below: those give the same ground in every browser. */
export function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x1f1f1f1f) ^ Math.imul(y, 0x27d4eb2d) ^ Math.imul(seed, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

function noise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y)
  const fx = x - ix, fy = y - iy
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
  const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed), c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

const fbm = (x: number, y: number, seed: number): number =>
  (noise(x, y, seed) * 4 + noise(x * 2, y * 2, seed + 1) * 2 + noise(x * 4, y * 4, seed + 2)) / 7

/** Cells of one tree standing on y. Shared by the ground and the Grow wand. */
export function treeCells(x: number, y: number, z: number, leaf: number, seed: number, grand = false): Array<[number, number, number, number]> {
  const cells: Array<[number, number, number, number]> = []
  const tall = grand ? 9 : 4 + Math.floor(hash(x, z, seed) * 3)
  const wide = grand ? 2 : 1
  const blob = (cx: number, cy: number, cz: number, r: number): void => {
    const reach = Math.ceil(r)
    for (let dy = -reach; dy <= reach; dy += 1) for (let dz = -reach; dz <= reach; dz += 1) for (let dx = -reach; dx <= reach; dx += 1) {
      const d = Math.sqrt(dx * dx + dy * dy * 1.7 + dz * dz) + hash(cx + dx, (cz + dz) * 64 + cy + dy, seed) * 0.9
      if (d < r) cells.push([cx + dx, cy + dy, cz + dz, leaf])
    }
  }
  if (grand) {
    for (const [dx, dy, dz, r] of [[0, 10, 0, 5.2], [4, 7, 1, 3.8], [-4, 8, -1, 3.9], [1, 8, 4, 3.8], [-1, 7, -4, 3.6]] as const) blob(x + dx, y + dy, z + dz, r)
  } else {
    blob(x, y + tall, z, 2.9 + hash(z, x, seed) * 0.5)
    if (hash(x, z, seed + 5) > 0.5) blob(x + 1, y + tall + 1, z, 2.2)
  }
  for (let dy = 0; dy < tall; dy += 1) for (let dx = 0; dx < wide; dx += 1) for (let dz = 0; dz < wide; dz += 1) cells.push([x + dx, y + dy, z + dz, LOG])
  if (grand) for (const [dx, dz] of [[-1, 0], [2, 1], [0, 2], [1, -1]] as const) cells.push([x + dx, y, z + dz, LOG])
  return cells
}

export interface Biome { top: number; under: number; leaf: number; trees: number; flower: number }
export const BIOMES: Biome[] = [
  { top: GRASS, under: EARTH, leaf: LEAVES, trees: 0.42, flower: DAISY },
  { top: GRASS, under: EARTH, leaf: BLOSSOM, trees: 0.8, flower: POPPY },
  { top: GRASS, under: EARTH, leaf: AMBER, trees: 0.75, flower: BLUEBELL },
  { top: SNOW, under: STONE, leaf: LEAVES, trees: 0.45, flower: AIR },
  { top: SAND, under: SAND, leaf: LEAVES, trees: 0.14, flower: AIR },
]

/** Independent low-frequency biome selection noise, returning 0..BIOMES.length-1. */
export function biomeIndexAt(x: number, z: number, seed: number): number {
  const raw = fbm(x * BIOME_FREQ, z * BIOME_FREQ, seed + BIOME_SEED_OFFSET)
  const stretched = Math.max(0, Math.min(0.9999, (raw - 0.25) / 0.5))
  return Math.floor(stretched * BIOMES.length)
}

export const biomeAt = (x: number, z: number, seed: number): Biome => BIOMES[biomeIndexAt(x, z, seed)]!

/** Continuous ground height function with no radial falloff. Supports per-dimension styles. */
export function heightAt(x: number, z: number, seed: number, style: DimensionStyle = 'biomes'): number {
  if (style === 'flat') return SEA
  if (style === 'peaks') {
    const ridge = 1 - Math.abs(fbm(x / 26, z / 26, seed + 3) * 2 - 1)
    const lift = fbm(x / 22, z / 22, seed) * 16 + ridge * ridge * 38
    return Math.min(SY - 8, Math.max(4, Math.floor(2 + lift)))
  }
  if (style === 'oasis') {
    const dune = fbm(x / 32, z / 32, seed + 17) * 14 + noise(x / 12, z / 12, seed + 19) * 3
    return Math.min(SY - 16, Math.floor(9 + dune))
  }
  const ridge = 1 - Math.abs(fbm(x / 34, z / 34, seed + 3) * 2 - 1)
  const lift = fbm(x * HEIGHT_FREQ, z * HEIGHT_FREQ, seed) * 15 + ridge * ridge * ridge * 30
  return Math.min(SY - 14, Math.floor(4 + lift))
}

const SCRATCH_W = CHUNK + MARGIN * 2
const SCRATCH_LAYER = SCRATCH_W * SCRATCH_W
const scratch = new Uint8Array(SCRATCH_W * SY * SCRATCH_W)

const scratchIndex = (sx: number, y: number, sz: number): number => (y * SCRATCH_W + sz) * SCRATCH_W + sx

/**
 * Pure deterministic generator for one 16 x 64 x 16 chunk.
 * Generates into a scratch buffer covering a MARGIN-cell border on each side,
 * then copies out the chunk's own 16 x 64 x 16 cells and discards the margin.
 */
export function generateChunk(seed: number, cx: number, cz: number, style: DimensionStyle = 'biomes'): Uint8Array {
  if (style === 'flat') {
    const out = new Uint8Array(CHUNK_SIZE)
    for (let y = 0; y <= SEA; y += 1) {
      const block = y === SEA ? GRASS : y >= SEA - 2 ? EARTH : STONE
      out.fill(block, y << 8, (y + 1) << 8)
    }
    return out
  }
  const x0 = cx * CHUNK, z0 = cz * CHUNK
  const ox = x0 - MARGIN, oz = z0 - MARGIN
  scratch.fill(AIR)

  const put = (wx: number, y: number, wz: number, block: number): void => {
    const sx = wx - ox, sz = wz - oz
    if (sx >= 0 && sz >= 0 && sx < SCRATCH_W && sz < SCRATCH_W && y >= 0 && y < SY) {
      scratch[scratchIndex(sx, y, sz)] = block
    }
  }
  const get = (wx: number, y: number, wz: number): number => {
    const sx = wx - ox, sz = wz - oz
    if (sx < 0 || sz < 0 || sx >= SCRATCH_W || sz >= SCRATCH_W || y < 0 || y >= SY) return AIR
    return scratch[scratchIndex(sx, y, sz)]!
  }
  const surface = (wx: number, wz: number): number => {
    const sx = wx - ox, sz = wz - oz
    if (sx < 0 || sz < 0 || sx >= SCRATCH_W || sz >= SCRATCH_W) return -1
    let y = SY - 1
    while (y >= 0 && !OPAQUE[scratch[scratchIndex(sx, y, sz)]!]) y -= 1
    return y
  }

  for (let sz = 0; sz < SCRATCH_W; sz += 1) {
    const wz = oz + sz
    for (let sx = 0; sx < SCRATCH_W; sx += 1) {
      const wx = ox + sx
      const h = heightAt(wx, wz, seed, style)
      let topBlock: number
      let underBlock: number
      if (style === 'oasis') {
        topBlock = h <= SEA ? SAND : h === SEA + 1 ? GRASS : SAND
        underBlock = h === SEA + 1 ? EARTH : SAND
      } else if (style === 'peaks') {
        const peak = h > 28 + noise(wx / 6, wz / 6, seed + 4) * 5
        topBlock = h <= SEA + 1 ? SAND : peak ? SNOW : h > 22 ? STONE : GRASS
        underBlock = h <= SEA + 1 ? SAND : h <= 22 ? EARTH : STONE
      } else {
        const biome = biomeAt(wx, wz, seed)
        const peak = h > 32 + noise(wx / 6, wz / 6, seed + 4) * 5
        topBlock = h <= SEA + 1 ? (biome.top === GRASS ? SAND : biome.top) : peak ? SNOW : h > 28 ? STONE : biome.top
        underBlock = h <= SEA + 1 ? SAND : h <= 28 ? biome.under : STONE
      }
      const col = sz * SCRATCH_W + sx
      for (let y = 0; y <= h; y += 1) {
        scratch[y * SCRATCH_LAYER + col] = y === h ? topBlock : y > h - 3 ? underBlock : STONE
      }
      for (let y = h + 1; y <= SEA; y += 1) {
        scratch[y * SCRATCH_LAYER + col] = WATER
      }
    }
  }

  // Forest pass: one jittered trunk per 6 x 6 patch (floor division handles negative coords).
  const gx0 = Math.floor(ox / 6), gx1 = Math.floor((ox + SCRATCH_W - 1) / 6)
  const gz0 = Math.floor(oz / 6), gz1 = Math.floor((oz + SCRATCH_W - 1) / 6)
  for (let gz = gz0; gz <= gz1; gz += 1) {
    for (let gx = gx0; gx <= gx1; gx += 1) {
      const tx = gx * 6 + 1 + Math.floor(hash(gx, gz, seed + 31) * 4)
      const tz = gz * 6 + 1 + Math.floor(hash(gx, gz, seed + 32) * 4)
      if (tx < ox || tz < oz || tx >= ox + SCRATCH_W || tz >= oz + SCRATCH_W) continue
      const biome = biomeAt(tx, tz, seed)
      const density = style === 'oasis' ? 0.35 : style === 'peaks' ? 0.28 : biome.trees
      const leaf = style === 'oasis' ? LEAVES : style === 'peaks' ? LEAVES : biome.leaf
      if (hash(gx, gz, seed + 33) >= density) continue
      const ty = surface(tx, tz)
      if (ty < 0 || ty + 11 >= SY) continue
      const ground = get(tx, ty, tz)
      if (ground !== GRASS && ground !== SNOW) continue
      for (const [bx, by, bz, block] of treeCells(tx, ty + 1, tz, leaf, seed, false)) {
        if (!OPAQUE[get(bx, by, bz)] || block === LOG) put(bx, by, bz, block)
      }
    }
  }

  const out = new Uint8Array(CHUNK_SIZE)
  for (let y = 0; y < SY; y += 1) {
    const srcBase = y * SCRATCH_LAYER
    const dstBase = y << 8
    for (let lz = 0; lz < CHUNK; lz += 1) {
      const srcRow = srcBase + (lz + MARGIN) * SCRATCH_W + MARGIN
      const dstRow = dstBase + (lz << 4)
      out.set(scratch.subarray(srcRow, srcRow + CHUNK), dstRow)
    }
  }

  // Flowers pass on the chunk's own columns, using each column's biome flower.
  if (style === 'oasis') return out
  for (let lz = 0; lz < CHUNK; lz += 1) {
    const wz = z0 + lz
    for (let lx = 0; lx < CHUNK; lx += 1) {
      const wx = x0 + lx
      let y = SY - 1
      while (y >= 0 && !OPAQUE[out[localAt(lx, y, lz)]!]) y -= 1
      if (y < 0 || y + 1 >= SY) continue
      if (out[localAt(lx, y, lz)] !== GRASS || out[localAt(lx, y + 1, lz)] !== AIR) continue
      const h = hash(wx, wz, seed + 41)
      const patch = noise(wx / 7, wz / 7, seed + 42)
      if (h < 0.4 * patch) {
        out[localAt(lx, y + 1, lz)] = TALL
      } else if (h > 1 - 0.4 * 0.5 * Math.max(0, patch - 0.45) * 4) {
        const flower = biomeAt(wx, wz, seed).flower
        if (flower !== AIR) out[localAt(lx, y + 1, lz)] = flower
      }
    }
  }

  return out
}

/**
 * Finds the dry, gently sloped surface column nearest to (0, 0).
 * Accepts an optional `clear` check so callers can avoid spawning inside a tree.
 */
export function findSpawn(
  seed: number,
  isClear?: (x: number, y: number, z: number) => boolean,
  style: DimensionStyle = 'biomes',
): { spawn: [number, number, number]; yaw: number } {
  if (style === 'flat') return { spawn: [0.5, SEA + 1, 0.5], yaw: Math.PI }
  const gentle = (x: number, z: number, h: number): boolean => {
    for (const [ox, oz] of [[-2, 0], [2, 0], [0, -2], [0, 2]] as const) {
      if (Math.abs(heightAt(x + ox, z + oz, seed, style) - h) > 2) return false
    }
    return true
  }
  const check = (x: number, z: number, needGentle: boolean): [number, number, number] | null => {
    const h = heightAt(x, z, seed, style)
    if (h <= SEA + (needGentle ? 1 : 0)) return null
    if (needGentle && !gentle(x, z, h)) return null
    if (isClear && !isClear(x, h + 1, z)) return null
    return [x + 0.5, h + 1, z + 0.5]
  }
  for (const needGentle of [true, false]) {
    for (let r = 0; r <= 128; r += 1) {
      if (r === 0) {
        const found = check(0, 0, needGentle)
        if (found) return { spawn: found, yaw: Math.PI }
        continue
      }
      for (let d = -r; d <= r; d += 1) {
        for (const [x, z] of [[d, -r], [d, r], [-r, d], [r, d]] as const) {
          if ((x === -r || x === r) && (z === -r || z === r) && (d === -r || d === r) && x !== d) continue
          const found = check(x, z, needGentle)
          if (found) return { spawn: found, yaw: Math.PI }
        }
      }
    }
  }
  const h = Math.max(SEA + 1, heightAt(0, 0, seed))
  return { spawn: [0.5, h + 1, 0.5], yaw: Math.PI }
}
