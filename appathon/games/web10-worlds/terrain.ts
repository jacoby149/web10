import {
  AIR, AMBER, BLOSSOM, BLUEBELL, BRICK, DAISY, EARTH, GLASS, GRASS, LAMP, LEAVES, LOG, MOSS, OPAQUE, PLANKS, PLASTER, POPPY, SAND, SLATE, SNOW, STONE, TALL, WATER,
} from './blocks'

export const SX = 128, SY = 64, SZ = 128
export const SIZE = SX * SY * SZ
export const SEA = 14
/** Bump when the same seed would make different ground: saved worlds only store what changed. */
export const TERRAIN_VERSION = 1
export type WorldType = 'skylands' | 'island' | 'meadow'
export const WORLD_TYPES: WorldType[] = ['skylands', 'island', 'meadow']
export interface Terrain { blocks: Uint8Array; spawn: [number, number, number]; yaw: number }

export const at = (x: number, y: number, z: number): number => (y * SZ + z) * SX + x
export const inside = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ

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
const fbm = (x: number, y: number, seed: number): number => (noise(x, y, seed) * 4 + noise(x * 2, y * 2, seed + 1) * 2 + noise(x * 4, y * 4, seed + 2)) / 7

type Put = (x: number, y: number, z: number, block: number) => void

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

/** A cottage whose door looks toward -z. (x, z) is its middle, y its first inside row. */
function cottage(put: Put, x: number, y: number, z: number): void {
  for (let dx = -5; dx <= 5; dx += 1) for (let dz = -5; dz <= 5; dz += 1) for (let dy = 0; dy < 11; dy += 1) put(x + dx, y + dy, z + dz, AIR)
  for (let dx = -4; dx <= 4; dx += 1) for (let dz = -3; dz <= 3; dz += 1) {
    for (let dy = -4; dy < 0; dy += 1) put(x + dx, y + dy, z + dz, dy === -1 ? PLANKS : STONE)
    const post = Math.abs(dx) === 4 && Math.abs(dz) === 3
    if (Math.abs(dx) === 4 || Math.abs(dz) === 3) for (let dy = 0; dy < 4; dy += 1) put(x + dx, y + dy, z + dz, post ? LOG : dy === 0 ? MOSS : PLASTER)
  }
  for (let step = 0; step <= 4; step += 1) for (let dx = -5; dx <= 5; dx += 1) {
    put(x + dx, y + 3 + step, z - 4 + step, SLATE)
    put(x + dx, y + 3 + step, z + 4 - step, SLATE)
    if (Math.abs(dx) === 4) for (let dz = -3 + step; dz <= 3 - step; dz += 1) put(x + dx, y + 3 + step, z + dz, PLANKS)
  }
  for (const side of [-1, 1]) {
    for (const dz of [-1, 0, 1]) for (const dy of [1, 2]) put(x + side * 4, y + dy, z + dz, GLASS)
    put(x + side * 4, y + 5, z, GLASS)
    for (const dx of [-3, -2, 2, 3]) if (dx !== 0) put(x + dx, y + 2, z + side * 3, Math.abs(dx) === 3 ? PLASTER : GLASS)
    put(x + side * 2, y + 1, z + 3, GLASS)
    put(x + side * 2, y + 1, z - 3, GLASS)
  }
  put(x, y, z - 3, AIR)
  put(x, y + 1, z - 3, AIR)
  put(x + 1, y + 2, z - 3, LAMP)
  put(x - 1, y + 2, z - 3, LAMP)
  put(x + 3, y, z + 2, LAMP)
  put(x - 3, y, z + 2, PLANKS)
  put(x - 2, y, z + 2, PLANKS)
  for (let dy = 4; dy < 10; dy += 1) put(x + 3, y + dy, z + 2, BRICK)
}

interface Biome { top: number; under: number; leaf: number; trees: number; flower: number }
const BIOMES: Biome[] = [
  { top: GRASS, under: EARTH, leaf: LEAVES, trees: 0.42, flower: DAISY },
  { top: GRASS, under: EARTH, leaf: BLOSSOM, trees: 0.8, flower: POPPY },
  { top: GRASS, under: EARTH, leaf: AMBER, trees: 0.75, flower: BLUEBELL },
  { top: SNOW, under: STONE, leaf: LEAVES, trees: 0.45, flower: AIR },
  { top: SAND, under: SAND, leaf: LEAVES, trees: 0.14, flower: AIR },
]
interface Isle { x: number; z: number; r: number; top: number; biome: Biome; parent: number }

export function generate(type: WorldType, seed: number): Terrain {
  const blocks = new Uint8Array(SIZE)
  const put: Put = (x, y, z, block) => { if (inside(x, y, z)) blocks[at(x, y, z)] = block }
  const get = (x: number, y: number, z: number): number => inside(x, y, z) ? blocks[at(x, y, z)]! : AIR
  const surface = (x: number, z: number): number => {
    let y = SY - 1
    while (y >= 0 && !OPAQUE[get(x, y, z)]) y -= 1
    return y
  }
  const plantTree = (x: number, z: number, leaf: number, grand = false): void => {
    const y = surface(x, z)
    if (y < 0 || (y + (grand ? 17 : 11) >= SY)) return
    for (const [cx, cy, cz, block] of treeCells(x, y + 1, z, leaf, seed, grand)) if (!OPAQUE[get(cx, cy, cz)] || block === LOG) put(cx, cy, cz, block)
  }
  /** One jittered chance per 6 x 6 patch keeps trunks apart. */
  const forest = (choose: (x: number, z: number) => { leaf: number; chance: number } | null): void => {
    for (let gz = 0; gz < SZ / 6; gz += 1) for (let gx = 0; gx < SX / 6; gx += 1) {
      const x = gx * 6 + 1 + Math.floor(hash(gx, gz, seed + 31) * 4), z = gz * 6 + 1 + Math.floor(hash(gx, gz, seed + 32) * 4)
      if (x >= SX || z >= SZ) continue
      const pick = choose(x, z)
      const ground = get(x, surface(x, z), z)
      if (pick && hash(gx, gz, seed + 33) < pick.chance && (ground === GRASS || ground === SNOW)) plantTree(x, z, pick.leaf)
    }
  }
  const flowers = (kindAt: (x: number, z: number) => number, density: number): void => {
    for (let z = 0; z < SZ; z += 1) for (let x = 0; x < SX; x += 1) {
      const y = surface(x, z)
      if (get(x, y, z) !== GRASS || get(x, y + 1, z) !== AIR) continue
      const h = hash(x, z, seed + 41)
      const patch = noise(x / 7, z / 7, seed + 42)
      if (h < density * patch) put(x, y + 1, z, TALL)
      else if (h > 1 - density * 0.5 * Math.max(0, patch - 0.45) * 4) put(x, y + 1, z, kindAt(x, z))
    }
  }

  if (type === 'skylands') {
    const top = 33
    const isles: Isle[] = [{ x: 64, z: 64, r: 27, top, biome: BIOMES[0]!, parent: 0 }]
    for (let i = 0; i < 260 && isles.length < 12; i += 1) {
      const r = 8 + hash(i, 1, seed) * 9
      const x = Math.floor(r + 3 + hash(i, 2, seed) * (SX - 2 * r - 6)), z = Math.floor(r + 3 + hash(i, 3, seed) * (SZ - 2 * r - 6))
      let parent = -1, near = Infinity, clear = true
      isles.forEach((isle, index) => {
        const gap = Math.sqrt((isle.x - x) * (isle.x - x) + (isle.z - z) * (isle.z - z)) - isle.r - r
        if (gap < 2) clear = false
        if (gap < near) { near = gap; parent = index }
      })
      if (!clear) continue
      const from = isles[parent]!
      const climb = (hash(i, 4, seed) - 0.4) * 0.66 * (near + r)
      isles.push({ x, z, r, top: Math.floor(Math.max(20, Math.min(44, from.top + climb))), biome: BIOMES[1 + (isles.length - 1) % 4]!, parent })
    }
    const owner = new Int8Array(SX * SZ).fill(-1)
    isles.forEach((isle, index) => {
      for (let z = Math.max(0, Math.floor(isle.z - isle.r * 1.3)); z < Math.min(SZ, isle.z + isle.r * 1.3); z += 1) {
        for (let x = Math.max(0, Math.floor(isle.x - isle.r * 1.3)); x < Math.min(SX, isle.x + isle.r * 1.3); x += 1) {
          const dx = x - isle.x, dz = z - isle.z
          const d = Math.sqrt(dx * dx + dz * dz) / isle.r + (fbm(x / 9, z / 9, seed + 7) - 0.5) * 0.55
          if (d >= 1) continue
          const rise = Math.max(0, d - 0.45) * (1 - d) * 70 * noise(x / 8, z / 8, seed + 8)
          const y1 = isle.top + Math.floor(rise)
          const y0 = Math.max(1, isle.top - 1 - Math.floor((1 - d * d) * isle.r * 0.8 * (0.45 + noise(x / 4, z / 4, seed + 9))))
          for (let y = y0; y <= y1; y += 1) put(x, y, z, y === y1 ? isle.biome.top : y > y1 - 3 ? isle.biome.under : hash(x + y * 131, z, seed) > 0.9 ? MOSS : STONE)
          owner[z * SX + x] = index
        }
      }
    })
    // A stream leaves the pond and pours off the western edge.
    for (let z = 66; z <= 84; z += 1) for (let x = 0; x <= 60; x += 1) {
      const dx = x - 51, dz = z - 75
      const pond = Math.sqrt(dx * dx + dz * dz) + noise(x / 3, z / 3, seed + 10) * 1.5 < 5.4
      const stream = x < 51 && (z === 75 || z === 76)
      if (!pond && !stream) continue
      if (get(x, top - 3, z) === AIR && get(x, top - 1, z) === AIR) continue
      for (let y = top + 1; y < top + 9; y += 1) put(x, y, z, AIR)
      put(x, top, z, WATER)
      if (pond) put(x, top - 1, z, WATER)
      put(x, top - (pond ? 2 : 1), z, SAND)
    }
    for (const z of [75, 76]) {
      let x = 51
      while (x > 0 && get(x, top, z) === WATER) x -= 1
      for (let y = top; y >= 0 && get(x, y, z) === AIR; y -= 1) put(x, y, z, WATER)
    }
    // Rope-slung bridges keep every island walkable.
    isles.slice(1).forEach((isle) => {
      const from = isles[isle.parent]!
      const dx = isle.x - from.x, dz = isle.z - from.z
      const steps = Math.ceil(Math.sqrt(dx * dx + dz * dz) * 2)
      const alongX = Math.abs(dx) > Math.abs(dz)
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps
        const x = Math.round(from.x + dx * t), z = Math.round(from.z + dz * t)
        const y = Math.round(from.top + (isle.top - from.top) * t - 6 * t * (1 - t))
        for (let w = 0; w < 2; w += 1) {
          const bx = alongX ? x : x + w, bz = alongX ? z + w : z
          if (owner[bz * SX + bx]! >= 0) continue
          put(bx, y, bz, PLANKS)
        }
        if (i % 14 === 7) {
          const px = alongX ? x : x - 1, pz = alongX ? z - 1 : z
          if (owner[pz * SX + px] === -1) { put(px, y, pz, LOG); put(px, y + 1, pz, LOG); put(px, y + 2, pz, LAMP) }
        }
      }
    })
    cottage(put, 72, top + 1, 70)
    plantTree(55, 55, BLOSSOM, true)
    forest((x, z) => {
      const index = owner[z * SX + x]!
      if (index < 0 || (index === 0 && (x > 45 && x < 80 && z > 48 && z < 82))) return null
      const { leaf, trees } = isles[index]!.biome
      return { leaf, chance: trees }
    })
    flowers((x, z) => isles[Math.max(0, owner[z * SX + x]!)]!.biome.flower, 0.42)
    return { blocks, spawn: [63.5, surface(63, 60) + 1, 60.5], yaw: Math.PI + 0.75 }
  }

  if (type === 'island') {
    for (let z = 0; z < SZ; z += 1) for (let x = 0; x < SX; x += 1) {
      const dx = (x - 64) / 62, dz = (z - 64) / 62
      const fall = Math.max(0, 1 - (dx * dx + dz * dz) * (0.8 + noise(x / 20, z / 20, seed + 6) * 0.7))
      const ridge = 1 - Math.abs(fbm(x / 34, z / 34, seed + 3) * 2 - 1)
      const lift = fbm(x / 24, z / 24, seed) * 15 + ridge * ridge * ridge * 30 * fall
      const h = Math.min(SY - 14, Math.floor(4 + fall * (6 + lift)))
      const peak = h > 32 + noise(x / 6, z / 6, seed + 4) * 5
      for (let y = 0; y <= h; y += 1) put(x, y, z, h <= SEA + 1 ? SAND : y === h ? (peak ? SNOW : h > 28 ? STONE : GRASS) : y > h - 3 && h <= 28 ? EARTH : STONE)
      for (let y = h + 1; y <= SEA; y += 1) put(x, y, z, WATER)
    }
    let spot: [number, number] = [64, 64], best = Infinity
    for (let z = 20; z < SZ - 20; z += 1) for (let x = 20; x < SX - 20; x += 1) {
      const h = surface(x, z)
      if (h < SEA + 2 || h > SEA + 5) continue
      let rough = 0
      for (const [ox, oz] of [[-5, -4], [5, -4], [-5, 4], [5, 4], [0, -9]] as const) rough += Math.abs(surface(x + ox, z + oz) - h)
      const score = rough * 8 + Math.abs(x - 64) * 0.3 + Math.abs(z - 64) * 0.3
      if (score < best) { best = score; spot = [x, z] }
    }
    const [hx, hz] = spot
    const floor = surface(hx, hz) + 1
    forest((x, z) => Math.abs(x - hx) < 9 && Math.abs(z - hz) < 12 ? null : { leaf: noise(x / 18, z / 18, seed + 12) > 0.62 ? BLOSSOM : LEAVES, chance: noise(x / 14, z / 14, seed + 11) * 1.1 })
    cottage(put, hx, floor, hz)
    flowers((x, z) => noise(x / 12, z / 12, seed + 13) > 0.5 ? POPPY : DAISY, 0.4)
    return { blocks, spawn: [hx + 0.5, surface(hx, hz - 8) + 1, hz - 7.5], yaw: Math.PI }
  }

  for (let z = 0; z < SZ; z += 1) for (let x = 0; x < SX; x += 1) {
    const rim = Math.min(x, z, SX - 1 - x, SZ - 1 - z)
    const low = Math.max(2, 11 - Math.floor(rim * 0.5 + noise(x / 5, z / 5, seed) * 5))
    for (let y = low; y <= 14; y += 1) put(x, y, z, y === 14 ? GRASS : y > 11 ? EARTH : STONE)
  }
  forest((x, z) => ({ leaf: [LEAVES, BLOSSOM, AMBER][Math.floor(noise(x / 26, z / 26, seed + 12) * 2.99)]!, chance: Math.min(x, z, SX - 1 - x, SZ - 1 - z) < 15 ? 0.6 : 0 }))
  flowers((x, z) => [POPPY, DAISY, BLUEBELL][Math.floor(noise(x / 9, z / 9, seed + 13) * 2.99)]!, 0.22)
  return { blocks, spawn: [64.5, 15, 64.5], yaw: Math.PI * 0.8 }
}
