export type HeroClass = 'saiyan' | 'alien'
export type GameMode = 'explore' | 'combat' | 'loot' | 'defeat'
export type BiomeId = 'meadow' | 'ember' | 'frost' | 'dream'

export type TileKind =
  | 'grass' | 'path' | 'water' | 'tree' | 'ruin' | 'shrine'
  | 'house_wall' | 'house_roof' | 'house_door' | 'well' | 'farm'

export type StatKey =
  | 'speech' | 'stealth' | 'lockpick' | 'alchemy'
  | 'attack' | 'destruction' | 'health' | 'defense' | 'fortune' | 'speed'

export type SlotKey =
  | 'pendant' | 'bracers' | 'lockpick' | 'spoon' | 'sword'
  | 'staff' | 'helmet' | 'chestplate' | 'ring' | 'boots'

export const SLOT_ORDER: SlotKey[] = [
  'pendant', 'bracers', 'lockpick', 'spoon', 'sword',
  'staff', 'helmet', 'chestplate', 'ring', 'boots',
]

export const SLOT_LABELS: Record<SlotKey, string> = {
  pendant: 'Pendant', bracers: 'Bracers', lockpick: 'Lockpick', spoon: 'Spoon', sword: 'Sword',
  staff: 'Staff', helmet: 'Helmet', chestplate: 'Chestplate', ring: 'Ring', boots: 'Boots',
}

export const STAT_LABELS: Record<StatKey, string> = {
  speech: 'Speech', stealth: 'Stealth', lockpick: 'Lockpick', alchemy: 'Alchemy',
  attack: 'Attack', destruction: 'Magic', health: 'Health', defense: 'Defense', fortune: 'Fortune', speed: 'Speed',
}

export const STAT_KEYS: StatKey[] = [
  'speech', 'stealth', 'lockpick', 'alchemy',
  'attack', 'destruction', 'health', 'defense', 'fortune', 'speed',
]

export const BIOME_NAMES: Record<BiomeId, string> = {
  meadow: 'Emerald Meadow',
  ember: 'Ember Wastes',
  frost: 'Frost Glade',
  dream: 'Dream Hollow',
}

export type Rarity = 'common' | 'uncommon' | 'rare' | 'mythic'

export interface Item {
  id: string
  slot: SlotKey
  aspect: StatKey
  level: number
  rarity: Rarity
  name: string
  stats: Partial<Record<StatKey, number>>
}

export interface ActorStats {
  speech: number
  stealth: number
  lockpick: number
  alchemy: number
  attack: number
  destruction: number
  health: number
  defense: number
  fortune: number
  speed: number
}

export type EnemyKind = 'slime' | 'bandit' | 'cultist' | 'knight' | 'warden'

export interface Enemy {
  id: string
  key: string
  name: string
  kind: EnemyKind
  x: number
  y: number
  level: number
  hp: number
  maxHp: number
  boss?: boolean
  stats: ActorStats
  equipped: Record<SlotKey, Item>
  xpReward: number
}

export interface Chest {
  key: string
  x: number
  y: number
  item: Item
}

export interface Villager {
  key: string
  name: string
  role: 'Elder' | 'Smith' | 'Healer' | 'Scout'
  x: number
  y: number
  greeting: string
}

export interface WorldCell {
  x: number
  y: number
  biome: BiomeId
  tile: TileKind
  variant: number
  roofColor?: string
  villageId?: string
}

export interface ChunkData {
  cx: number
  cy: number
  cells: WorldCell[][]
  enemies: Enemy[]
  chests: Chest[]
  villagers: Villager[]
  villageCenter: { x: number; y: number; name: string; biome: BiomeId } | null
}

export const CHUNK_SIZE = 16

/** Ticks (frames) the stride animation keeps running after a step — about the
 * time the camera takes to glide one tile. After that the hero stands idle. */
export const WALK_HOLD_TICKS = 18
export const NO_MOVE_TICK = -1_000_000

const SLOT_PRIMARY_STAT: Record<SlotKey, StatKey> = {
  pendant: 'speech', bracers: 'stealth', lockpick: 'lockpick', spoon: 'alchemy', sword: 'attack',
  staff: 'destruction', helmet: 'health', chestplate: 'defense', ring: 'fortune', boots: 'speed',
}

export interface LogEntry {
  text: string
  tone: 'info' | 'good' | 'bad' | 'gold'
}

export interface PendingLoot {
  item: Item
  sourceName: string
  xpGained: number
  leveledUp: boolean
}

export type Heading = 'up' | 'down' | 'left' | 'right'

export interface DreamState {
  mode: GameMode
  heroClass: HeroClass
  /** Stable identity of this run; a new world (restart) gets a new id. */
  worldId: string
  seed: number
  playerX: number
  playerY: number
  facing: 'left' | 'right'
  /** Last direction pressed (even into a wall). Transient — not saved. */
  heading: Heading
  /** Successful steps taken; drives the stride cycle. Transient. */
  walkStep: number
  /** `animTick` of the last successful step, or a large negative when none. Transient. */
  lastMoveTick: number
  level: number
  xp: number
  xpToNext: number
  hp: number
  maxHp: number
  kills: number
  villagesFound: Set<string>
  equipped: Record<SlotKey, Item>
  stats: ActorStats
  chunks: Map<string, ChunkData>
  defeatedKeys: Set<string>
  openedChestKeys: Set<string>
  metVillagerKeys: Set<string>
  usedShrineKeys: Set<string>
  activeEnemy: Enemy | null
  pendingLoot: PendingLoot | null
  combatLog: LogEntry[]
  banner: string
  animTick: number
}

// Deterministic integer hash for infinite stable terrain
export function hash2D(seed: number, x: number, y: number): number {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(x + 0x1b873593, 0xc2b2ae35) ^ Math.imul(y + 0x27d4eb2f, 0x27d4eb2f)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function chunkCoord(v: number): number {
  return Math.floor(v / CHUNK_SIZE)
}

export function chunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`
}

// Smooth value noise for seamless infinite biomes
function valueNoise(seed: number, x: number, y: number, scale: number): number {
  const sx = x / scale
  const sy = y / scale
  const x0 = Math.floor(sx)
  const y0 = Math.floor(sy)
  const fx = sx - x0
  const fy = sy - y0
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const n00 = hash2D(seed, x0, y0)
  const n10 = hash2D(seed, x0 + 1, y0)
  const n01 = hash2D(seed, x0, y0 + 1)
  const n11 = hash2D(seed, x0 + 1, y0 + 1)
  const nx0 = n00 + (n10 - n00) * ux
  const nx1 = n01 + (n11 - n01) * ux
  return nx0 + (nx1 - nx0) * uy
}

export function getBiome(seed: number, wx: number, wy: number): BiomeId {
  // Guaranteed sunny Emerald Meadow surrounding the starting village at (8, 8)
  if (Math.hypot(wx - 8, wy - 8) < 11) return 'meadow'
  const temp = valueNoise(seed + 101, wx, wy, 26)
  const magic = valueNoise(seed + 709, wx, wy, 30)
  if (magic > 0.67) return 'dream'
  if (temp > 0.62) return 'ember'
  if (temp < 0.36) return 'frost'
  return 'meadow'
}

export function generateItem(idSeed: string, slot: SlotKey, level: number, rng: () => number, forceRarity?: Rarity): Item {
  const primary = SLOT_PRIMARY_STAT[slot]
  const aspect = STAT_KEYS[Math.floor(rng() * STAT_KEYS.length)]!
  const roll = rng()
  const rarity: Rarity = forceRarity ?? (roll > 0.92 ? 'mythic' : roll > 0.72 ? 'rare' : roll > 0.4 ? 'uncommon' : 'common')
  const rarityMult = rarity === 'mythic' ? 2.1 : rarity === 'rare' ? 1.55 : rarity === 'uncommon' ? 1.25 : 1

  const stats: Partial<Record<StatKey, number>> = {}
  const baseVal = Math.max(1, Math.round((level * 2 + 1) * rarityMult))
  stats[primary] = (stats[primary] ?? 0) + baseVal
  if (aspect !== primary) {
    stats[aspect] = (stats[aspect] ?? 0) + Math.max(1, Math.round(level * 1.1 * rarityMult))
  } else {
    stats[primary] = (stats[primary] ?? 0) + Math.max(1, Math.round(level * 0.9 * rarityMult))
  }
  if (rarity === 'rare' || rarity === 'mythic') {
    const bonus = STAT_KEYS[Math.floor(rng() * STAT_KEYS.length)]!
    stats[bonus] = (stats[bonus] ?? 0) + Math.max(1, Math.round(level * 0.7))
  }

  return {
    id: idSeed,
    slot,
    aspect,
    level,
    rarity,
    name: `${SLOT_LABELS[slot]} of ${STAT_LABELS[aspect]}`,
    stats,
  }
}

export function itemPower(item: Item): number {
  let total = 0
  for (const key of STAT_KEYS) total += item.stats[key] ?? 0
  return total
}

export function computeStats(heroClass: HeroClass, level: number, equipped: Record<SlotKey, Item>): ActorStats {
  const base: ActorStats = {
    speech: 4 + level,
    stealth: 4 + level,
    lockpick: 4 + level,
    alchemy: 4 + level,
    attack: (heroClass === 'saiyan' ? 9 : 5) + level * 2,
    destruction: (heroClass === 'alien' ? 10 : 4) + level * 2,
    health: 40 + level * 12,
    defense: (heroClass === 'saiyan' ? 6 : 3) + level,
    fortune: 4 + level,
    speed: (heroClass === 'alien' ? 9 : 5) + level,
  }
  for (const slot of SLOT_ORDER) {
    const it = equipped[slot]
    for (const k of STAT_KEYS) base[k] += it.stats[k] ?? 0
  }
  return base
}

function makeGear(prefix: string, level: number, heroClass: HeroClass, rng: () => number): Record<SlotKey, Item> {
  const gear = {} as Record<SlotKey, Item>
  for (const slot of SLOT_ORDER) {
    const force: Rarity | undefined =
      (heroClass === 'saiyan' && slot === 'sword') || (heroClass === 'alien' && slot === 'staff')
        ? 'uncommon'
        : 'common'
    gear[slot] = generateItem(`${prefix}-${slot}`, slot, level, rng, force)
  }
  return gear
}

const VILLAGE_NAMES: Record<BiomeId, string[]> = {
  meadow: ['Nepron Vale', 'Cloverbrook', 'Oakhearth', 'Sunmeadow'],
  ember: ['Cinderwatch', 'Ashford', 'Basalt Keep', 'Pyre Crossing'],
  frost: ['Rimehaven', 'Snowbell', 'Glacier Rest', 'Pinefrost'],
  dream: ['Starwick', 'Veilspire', 'Moonbrook', 'Aether Town'],
}

const ROOF_COLORS: Record<BiomeId, string[]> = {
  meadow: ['#c2410c', '#9a3412', '#1d4ed8'],
  ember: ['#7f1d1d', '#57534e', '#b45309'],
  frost: ['#0369a1', '#334155', '#4f46e5'],
  dream: ['#6d28d9', '#a21caf', '#312e81'],
}

const ENEMY_NAMES: Record<EnemyKind, string[]> = {
  slime: ['Meadow Slime', 'Cinder Jelly', 'Frost Blob', 'Star Slime'],
  bandit: ['Road Bandit', 'Ash Rogue', 'Rime Raider', 'Rift Cutthroat'],
  cultist: ['Void Cultist', 'Pyre Mage', 'Snow Oracle', 'Echo Weaver'],
  knight: ['Iron Guard', 'Basalt Knight', 'Glacier Paladin', 'Dream Sentinel'],
  warden: ['Vale Warden', 'Ember Sovereign', 'Frost Archon', 'Astral Lord'],
}

const VILLAGER_NAMES = ['Mira', 'Toren', 'Lina', 'Oren', 'Bram', 'Kela', 'Juno', 'Dax']
const VILLAGER_ROLES: Villager['role'][] = ['Elder', 'Smith', 'Healer', 'Scout']

function hasVillageInChunk(seed: number, cx: number, cy: number): boolean {
  // Guaranteed cozy starting village right at chunk (0, 0)!
  if (cx === 0 && cy === 0) return true
  // Roughly 1 in 4 chunks away from spawn spawns a full village
  return hash2D(seed + 4242, cx, cy) > 0.72
}

export function generateChunk(seed: number, cx: number, cy: number): ChunkData {
  const rng = makeRng((seed ^ Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) >>> 0)
  const ox = cx * CHUNK_SIZE
  const oy = cy * CHUNK_SIZE
  const village = hasVillageInChunk(seed, cx, cy)
  const centerLocalX = 8
  const centerLocalY = 8
  const centerBiome = getBiome(seed, ox + centerLocalX, oy + centerLocalY)

  const cells: WorldCell[][] = []
  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    const row: WorldCell[] = []
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = ox + lx
      const wy = oy + ly
      const biome = getBiome(seed, wx, wy)
      const h = hash2D(seed + 17, wx, wy)
      const waterNoise = valueNoise(seed + 503, wx, wy, 10)
      let tile: TileKind = 'grass'

      if (waterNoise > 0.74 && Math.hypot(wx, wy) > 5) {
        tile = 'water'
      } else if (h < 0.14 && Math.hypot(wx, wy) > 3) {
        tile = 'tree'
      } else if (h > 0.965 && Math.hypot(wx, wy) > 5) {
        tile = 'ruin'
      }
      row.push({ x: wx, y: wy, biome, tile, variant: h })
    }
    cells.push(row)
  }

  const enemies: Enemy[] = []
  const chests: Chest[] = []
  const villagers: Villager[] = []
  let villageCenter: ChunkData['villageCenter'] = null

  if (village) {
    const vNames = VILLAGE_NAMES[centerBiome]
    const vName = vNames[Math.floor(hash2D(seed + 99, cx, cy) * vNames.length)]!
    const roofs = ROOF_COLORS[centerBiome]
    const vId = `village-${cx}-${cy}`
    villageCenter = { x: ox + centerLocalX, y: oy + centerLocalY, name: vName, biome: centerBiome }

    // Clear cozy village plaza + cross-roads extending toward neighboring chunks!
    for (let ly = 2; ly <= 13; ly++) {
      for (let lx = 2; lx <= 13; lx++) {
        cells[ly]![lx]!.tile = 'grass'
        cells[ly]![lx]!.villageId = vId
      }
    }
    for (let i = 0; i < CHUNK_SIZE; i++) {
      cells[centerLocalY]![i]!.tile = 'path'
      cells[i]![centerLocalX]!.tile = 'path'
    }
    for (let ly = 6; ly <= 10; ly++) {
      for (let lx = 6; lx <= 10; lx++) {
        cells[ly]![lx]!.tile = 'path'
      }
    }
    // Village healing well at center!
    cells[centerLocalY]![centerLocalX]!.tile = 'well'

    // Stamp 3 cozy houses (2×2 roof + wall + door) around the plaza
    const houseSpots: Array<[number, number]> = [[3, 3], [11, 3], [3, 11]]
    houseSpots.forEach(([hx, hy], idx) => {
      const roofColor = roofs[idx % roofs.length]!
      // Top row = pitched roof
      for (let dx = 0; dx < 3; dx++) {
        const c = cells[hy]![hx + dx]!
        c.tile = 'house_roof'
        c.roofColor = roofColor
      }
      // Bottom row = cottage wall + door
      for (let dx = 0; dx < 3; dx++) {
        const c = cells[hy + 1]![hx + dx]!
        c.tile = dx === 1 ? 'house_door' : 'house_wall'
        c.roofColor = roofColor
      }
      // Cobble doorstep connecting to plaza
      cells[hy + 2]![hx + 1]!.tile = 'path'
    })

    // Small crop garden beside the bottom-right cottage area
    for (let fy = 11; fy <= 12; fy++) {
      for (let fx = 11; fx <= 13; fx++) {
        cells[fy]![fx]!.tile = 'farm'
      }
    }

    // Friendly Villagers standing in the square!
    for (let i = 0; i < 2; i++) {
      const vx = ox + (i === 0 ? 7 : 10)
      const vy = oy + (i === 0 ? 7 : 9)
      const name = VILLAGER_NAMES[Math.floor(hash2D(seed + i * 31, cx, cy) * VILLAGER_NAMES.length)]!
      const role = VILLAGER_ROLES[Math.floor(hash2D(seed + i * 57, cx, cy) * VILLAGER_ROLES.length)]!
      villagers.push({
        key: cellKey(vx, vy),
        name,
        role,
        x: vx,
        y: vy,
        greeting: role === 'Healer'
          ? 'Drink from the well anytime to restore full HP!'
          : role === 'Smith'
            ? 'Venture further out for rarer gear drops!'
            : `Welcome to ${vName}! Roads lead north, south, east, and west.`,
      })
    }

    // A treasure chest tucked by the plaza corner
    const chestX = ox + 12
    const chestY = oy + 6
    const chestLv = Math.max(1, Math.round(Math.hypot(cx, cy) * 2) + 1)
    chests.push({
      key: cellKey(chestX, chestY),
      x: chestX,
      y: chestY,
      item: generateItem(`chest-${cx}-${cy}`, SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!, chestLv, rng, chestLv > 3 ? 'rare' : 'uncommon'),
    })
  } else {
    // Wilderness shrine occasionally
    if (hash2D(seed + 888, cx, cy) > 0.6) {
      cells[8]![8]!.tile = 'shrine'
    }
    // Wilderness chest occasionally
    if (hash2D(seed + 333, cx, cy) > 0.55) {
      const lx = 3 + Math.floor(rng() * 10)
      const ly = 3 + Math.floor(rng() * 10)
      if (cells[ly]![lx]!.tile === 'grass') {
        const chestLv = Math.max(1, Math.round(Math.hypot(cx, cy) * 2) + 1)
        chests.push({
          key: cellKey(ox + lx, oy + ly),
          x: ox + lx,
          y: oy + ly,
          item: generateItem(`wild-chest-${cx}-${cy}`, SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!, chestLv, rng, rng() > 0.5 ? 'rare' : 'uncommon'),
        })
      }
    }
  }

  // Spawn enemies outside the immediate starting village square
  const dist = Math.hypot(cx, cy)
  const foeCount = cx === 0 && cy === 0 ? 2 : 3 + Math.floor(rng() * 3)
  const kinds: EnemyKind[] = ['slime', 'bandit', 'cultist', 'knight']
  const biomeIdx = centerBiome === 'meadow' ? 0 : centerBiome === 'ember' ? 1 : centerBiome === 'frost' ? 2 : 3
  for (let i = 0; i < foeCount; i++) {
    for (let tries = 0; tries < 10; tries++) {
      const lx = 1 + Math.floor(rng() * (CHUNK_SIZE - 2))
      const ly = 1 + Math.floor(rng() * (CHUNK_SIZE - 2))
      const c = cells[ly]![lx]!
      if (c.tile !== 'grass') continue
      if (cx === 0 && cy === 0 && Math.hypot(lx - 8, ly - 8) < 5) continue
      const wx = ox + lx
      const wy = oy + ly
      const isBoss = i === 0 && dist >= 1.4 && hash2D(seed + 777, cx, cy) > 0.5
      const kind: EnemyKind = isBoss ? 'warden' : kinds[Math.floor(rng() * kinds.length)]!
      const lv = Math.max(1, Math.round(dist * 2.2) + 1 + (isBoss ? 2 : 0))
      const eq = makeGear(`e-${cx}-${cy}-${i}`, lv, kind === 'cultist' ? 'alien' : 'saiyan', rng)
      const st = computeStats(kind === 'cultist' ? 'alien' : 'saiyan', lv, eq)
      const maxHp = Math.max(18, Math.round(st.health * (isBoss ? 1.25 : kind === 'slime' ? 0.55 : 0.7)))
      const nameList = ENEMY_NAMES[kind]
      enemies.push({
        id: `enemy-${wx}-${wy}`,
        key: cellKey(wx, wy),
        name: nameList[biomeIdx % nameList.length]!,
        kind,
        x: wx,
        y: wy,
        level: lv,
        hp: maxHp,
        maxHp,
        boss: isBoss,
        stats: st,
        equipped: eq,
        xpReward: isBoss ? 85 + lv * 14 : 26 + lv * 10,
      })
      break
    }
  }

  return { cx, cy, cells, enemies, chests, villagers, villageCenter }
}

export function ensureChunk(state: DreamState, cx: number, cy: number): ChunkData {
  const key = chunkKey(cx, cy)
  let chunk = state.chunks.get(key)
  if (!chunk) {
    chunk = generateChunk(state.seed, cx, cy)
    state.chunks.set(key, chunk)
  }
  return chunk
}

export function getCellAt(state: DreamState, wx: number, wy: number): WorldCell {
  const cx = chunkCoord(wx)
  const cy = chunkCoord(wy)
  const chunk = ensureChunk(state, cx, cy)
  const lx = wx - cx * CHUNK_SIZE
  const ly = wy - cy * CHUNK_SIZE
  return chunk.cells[ly]![lx]!
}

export function isPassable(tile: TileKind): boolean {
  return tile !== 'water' && tile !== 'tree' && tile !== 'ruin' && tile !== 'house_roof' && tile !== 'house_wall'
}

export function getVisibleEntities(state: DreamState, minX: number, minY: number, maxX: number, maxY: number): {
  enemies: Enemy[]
  chests: Array<Chest & { opened: boolean }>
  villagers: Villager[]
  nearestVillage: { x: number; y: number; name: string; dist: number } | null
} {
  const enemies: Enemy[] = []
  const chests: Array<Chest & { opened: boolean }> = []
  const villagers: Villager[] = []
  let nearestVillage: { x: number; y: number; name: string; dist: number } | null = null

  const cMinX = chunkCoord(minX) - 1
  const cMaxX = chunkCoord(maxX) + 1
  const cMinY = chunkCoord(minY) - 1
  const cMaxY = chunkCoord(maxY) + 1
  for (let cy = cMinY; cy <= cMaxY; cy++) {
    for (let cx = cMinX; cx <= cMaxX; cx++) {
      const ch = ensureChunk(state, cx, cy)
      for (const e of ch.enemies) if (!state.defeatedKeys.has(e.key)) enemies.push(e)
      for (const c of ch.chests) chests.push({ ...c, opened: state.openedChestKeys.has(c.key) })
      villagers.push(...ch.villagers)
      if (ch.villageCenter) {
        const d = Math.round(Math.hypot(ch.villageCenter.x - state.playerX, ch.villageCenter.y - state.playerY))
        if (!nearestVillage || d < nearestVillage.dist) {
          nearestVillage = { x: ch.villageCenter.x, y: ch.villageCenter.y, name: ch.villageCenter.name, dist: d }
        }
      }
    }
  }
  return { enemies, chests, villagers, nearestVillage }
}

export function newWorldId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (c?.randomUUID) return `world-${c.randomUUID()}`
  return `world-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`
}

export function createInitialState(heroClass: HeroClass = 'saiyan', seed = 20150126, worldId: string = newWorldId()): DreamState {
  const rng = makeRng(seed)
  const equipped = makeGear('start', 1, heroClass, rng)
  const stats = computeStats(heroClass, 1, equipped)
  const state: DreamState = {
    mode: 'explore',
    heroClass,
    worldId,
    seed,
    playerX: 8,
    playerY: 9, // Right outside the village well in Nepron Vale!
    facing: 'right',
    heading: 'down',
    walkStep: 0,
    lastMoveTick: NO_MOVE_TICK,
    level: 1,
    xp: 0,
    xpToNext: 60,
    hp: stats.health,
    maxHp: stats.health,
    kills: 0,
    villagesFound: new Set(['village-0-0']),
    equipped,
    stats,
    chunks: new Map(),
    defeatedKeys: new Set(),
    openedChestKeys: new Set(),
    metVillagerKeys: new Set(),
    usedShrineKeys: new Set(),
    activeEnemy: null,
    pendingLoot: null,
    combatLog: [],
    banner: 'Explore freely — villages, shrines & loot lie in every direction.',
    animTick: 0,
  }
  // Preload surrounding chunks around spawn village
  for (let cy = -1; cy <= 1; cy++) {
    for (let cx = -1; cx <= 1; cx++) {
      ensureChunk(state, cx, cy)
    }
  }
  return state
}

/** XP needed to leave `level`; the same curve `awardXp` walks (60, ×1.45 rounded). */
export function xpToNextFor(level: number): number {
  let need = 60
  for (let l = 1; l < level; l++) need = Math.round(need * 1.45)
  return need
}

function awardXp(state: DreamState, amount: number): boolean {
  state.xp += amount
  let leveled = false
  while (state.xp >= state.xpToNext) {
    state.xp -= state.xpToNext
    state.level++
    state.xpToNext = Math.round(state.xpToNext * 1.45)
    state.stats = computeStats(state.heroClass, state.level, state.equipped)
    state.maxHp = state.stats.health
    state.hp = state.maxHp
    leveled = true
  }
  return leveled
}

export function movePlayer(
  state: DreamState,
  dx: number,
  dy: number,
  options?: { readOnly?: boolean },
): { moved: boolean; event: string } {
  if (state.mode !== 'explore') return { moved: false, event: 'busy' }
  const readOnly = options?.readOnly === true
  if (dx < 0) state.facing = 'left'
  if (dx > 0) state.facing = 'right'
  // Turn toward the key pressed even when the step is blocked, like a JRPG.
  if (dx !== 0) state.heading = dx < 0 ? 'left' : 'right'
  else if (dy !== 0) state.heading = dy < 0 ? 'up' : 'down'
  const nx = state.playerX + dx
  const ny = state.playerY + dy
  const cell = getCellAt(state, nx, ny)
  if (!isPassable(cell.tile)) return { moved: false, event: 'blocked' }

  const ch = ensureChunk(state, chunkCoord(nx), chunkCoord(ny))
  const foe = ch.enemies.find((e) => !state.defeatedKeys.has(e.key) && e.x === nx && e.y === ny)
  if (foe) {
    if (readOnly) {
      state.banner = `${foe.name} (Lv.${foe.level}) guards this tile (read-only visit).`
      return { moved: false, event: 'blocked' }
    }
    state.mode = 'combat'
    state.activeEnemy = foe
    state.combatLog = [{ text: `${foe.name} (Lv.${foe.level}) blocks your path!`, tone: 'info' }]
    return { moved: false, event: 'combat' }
  }

  state.playerX = nx
  state.playerY = ny
  state.walkStep++
  state.lastMoveTick = state.animTick

  // Discover new village!
  if (cell.villageId && !state.villagesFound.has(cell.villageId)) {
    const vName = ch.villageCenter?.name ?? 'a new village'
    if (readOnly) {
      state.banner = `Exploring ${vName} (read-only visit).`
      return { moved: true, event: 'village' }
    }
    state.villagesFound.add(cell.villageId)
    const leveled = awardXp(state, 25)
    state.banner = `Discovered ${vName}! +25 XP${leveled ? ' · LEVEL UP!' : ''}`
    return { moved: true, event: 'village' }
  }

  // Chest
  const chest = ch.chests.find((c) => c.x === nx && c.y === ny)
  if (chest) {
    const opened = state.openedChestKeys.has(chest.key)
    if (readOnly) {
      state.banner = opened ? 'Opened chest (read-only visit).' : 'Treasure chest (read-only visit).'
      return { moved: true, event: 'step' }
    }
    if (!opened) {
      state.openedChestKeys.add(chest.key)
      state.mode = 'loot'
      state.pendingLoot = { item: chest.item, sourceName: 'Village Chest', xpGained: 15, leveledUp: awardXp(state, 15) }
      state.banner = `Found ${chest.item.name}!`
      return { moved: true, event: 'loot' }
    }
  }

  // Villager greeting / blessing
  const villager = ch.villagers.find((v) => v.x === nx && v.y === ny)
  if (villager) {
    if (!readOnly && !state.metVillagerKeys.has(villager.key)) {
      state.metVillagerKeys.add(villager.key)
      const leveled = awardXp(state, 20)
      state.hp = state.maxHp
      state.banner = `${villager.name} (${villager.role}): "${villager.greeting}" (+20 XP)`
      if (leveled) state.banner += ' · LEVEL UP!'
    } else {
      state.banner = `${villager.name} (${villager.role}): "${villager.greeting}"`
    }
    return { moved: true, event: 'villager' }
  }

  // Village well or shrine heal
  if (cell.tile === 'well') {
    if (readOnly) {
      state.banner = 'The village well shimmers peacefully (read-only visit).'
      return { moved: true, event: 'step' }
    }
    state.hp = state.maxHp
    state.banner = 'Refreshed at the village well — full HP!'
    return { moved: true, event: 'heal' }
  }
  if (cell.tile === 'shrine') {
    const sk = cellKey(nx, ny)
    if (readOnly) {
      state.banner = state.usedShrineKeys.has(sk) ? 'A spent shrine (read-only visit).' : 'An active shrine (read-only visit).'
      return { moved: true, event: 'step' }
    }
    if (!state.usedShrineKeys.has(sk)) {
      state.usedShrineKeys.add(sk)
      state.hp = state.maxHp
      state.banner = 'Shrine restored full HP!'
      return { moved: true, event: 'shrine' }
    }
  }
  if (cell.tile === 'house_door') {
    if (readOnly) {
      state.banner = 'A cozy village cottage (read-only visit).'
      return { moved: true, event: 'step' }
    }
    state.hp = state.maxHp
    state.banner = 'Rested inside the cottage — full HP!'
    return { moved: true, event: 'heal' }
  }

  return { moved: true, event: 'step' }
}

function finishEnemyVictory(state: DreamState, foe: Enemy, method: string): void {
  state.defeatedKeys.add(foe.key)
  state.kills++
  state.activeEnemy = null
  const rng = makeRng(state.seed + state.kills * 131 + foe.level * 17)
  const dropSlot = SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!
  const dropItem = foe.equipped[dropSlot]
  const leveledUp = awardXp(state, foe.xpReward)
  state.pendingLoot = {
    item: dropItem,
    sourceName: foe.name,
    xpGained: foe.xpReward,
    leveledUp,
  }
  state.combatLog.push({ text: `${method} defeated ${foe.name}! +${foe.xpReward} XP${leveledUp ? ' · LEVEL UP!' : ''}`, tone: 'gold' })
  state.mode = 'loot'
}

function enemyCounterattack(state: DreamState, foe: Enemy, rng: () => number): void {
  const usesMagic = foe.stats.destruction > foe.stats.attack
  const raw = usesMagic ? foe.stats.destruction * 0.58 : foe.stats.attack * 0.68
  const mitigated = usesMagic ? raw : Math.max(2, raw - state.stats.defense * 0.35)
  const dmg = Math.max(2, Math.round(mitigated * (0.85 + rng() * 0.3)))
  state.hp = Math.max(0, state.hp - dmg)
  state.combatLog.push({ text: `${foe.name} hits back for ${dmg}.`, tone: 'bad' })
  if (state.hp <= 0) {
    state.mode = 'defeat'
    state.activeEnemy = null
    state.banner = 'Fallen in the wilds.'
  }
}

export function performCombatAction(
  state: DreamState,
  action: 'melee' | 'magic' | 'social' | 'run',
  rollValue?: number,
): void {
  const foe = state.activeEnemy
  if (!foe || state.mode !== 'combat') return
  const rng = rollValue !== undefined ? () => rollValue : makeRng(Date.now() + state.animTick + state.kills * 71)

  if (action === 'run') {
    const chance = Math.min(0.92, Math.max(0.35, 0.5 + (state.stats.speed - foe.stats.speed) * 0.04))
    if (rng() <= chance) {
      state.mode = 'explore'
      state.activeEnemy = null
      state.banner = `Escaped ${foe.name}!`
      return
    }
    state.combatLog.push({ text: 'Too slow to escape!', tone: 'bad' })
    enemyCounterattack(state, foe, rng)
    return
  }

  if (action === 'melee') {
    const critChance = Math.min(0.45, 0.08 + state.stats.fortune * 0.015)
    const isCrit = rng() < critChance
    const base = Math.max(4, state.stats.attack - foe.stats.defense * 0.3)
    const dmg = Math.max(4, Math.round(base * (isCrit ? 1.65 : 1.0) * (0.9 + rng() * 0.2)))
    foe.hp = Math.max(0, foe.hp - dmg)
    state.combatLog.push({ text: `${isCrit ? 'CRIT! ' : ''}Melee strikes for ${dmg}.`, tone: isCrit ? 'gold' : 'good' })
    if (foe.hp <= 0) { finishEnemyVictory(state, foe, 'Blade'); return }
    enemyCounterattack(state, foe, rng)
    return
  }

  if (action === 'magic') {
    const dmg = Math.max(5, Math.round(state.stats.destruction * 0.94 * (0.9 + rng() * 0.25)))
    foe.hp = Math.max(0, foe.hp - dmg)
    state.combatLog.push({ text: `Arcane blast burns for ${dmg} (ignores armor).`, tone: 'good' })
    if (foe.hp <= 0) { finishEnemyVictory(state, foe, 'Magic'); return }
    enemyCounterattack(state, foe, rng)
    return
  }

  const socialScore = state.stats.speech + state.stats.stealth + state.stats.alchemy
  const threshold = Math.min(0.85, Math.max(0.3, 0.32 + socialScore * 0.018 - foe.level * 0.04))
  if (rng() <= threshold) {
    const heal = Math.round(state.maxHp * 0.2)
    state.hp = Math.min(state.maxHp, state.hp + heal)
    state.combatLog.push({ text: `Outsmarted ${foe.name}! +${heal} HP.`, tone: 'gold' })
    finishEnemyVictory(state, foe, 'Speech')
  } else {
    state.combatLog.push({ text: `${foe.name} saw through your trick!`, tone: 'bad' })
    enemyCounterattack(state, foe, rng)
  }
}

export function resolveLoot(state: DreamState, takeItem: boolean): void {
  if (state.mode !== 'loot' || !state.pendingLoot) return
  const { item } = state.pendingLoot
  if (takeItem) {
    state.equipped[item.slot] = item
    const oldMax = state.maxHp
    state.stats = computeStats(state.heroClass, state.level, state.equipped)
    state.maxHp = state.stats.health
    state.hp = Math.min(state.maxHp, state.hp + Math.max(0, state.maxHp - oldMax))
    state.banner = `Equipped ${item.name}!`
  } else {
    const bonusXp = 12 + item.level * 4
    const leveled = awardXp(state, bonusXp)
    state.banner = `Salvaged for +${bonusXp} XP${leveled ? ' · LEVEL UP!' : ''}`
  }
  state.pendingLoot = null
  state.mode = 'explore'
}

export function switchHeroClass(state: DreamState, heroClass: HeroClass): void {
  if (state.heroClass === heroClass) return
  state.heroClass = heroClass
  state.stats = computeStats(heroClass, state.level, state.equipped)
  state.maxHp = state.stats.health
  state.hp = Math.min(state.maxHp, state.hp)
}

// ---------------------------------------------------------------------------
// Hero pose — which sprite frame to draw. Pure so the walk cycle is testable.
// ---------------------------------------------------------------------------

export interface HeroPose {
  /** `side` frames face right; mirror them when `flip` is set. */
  sheet: 'front' | 'side'
  /** Index into the atlas sheet: front 0–1, side 0 (contact A) · 1 (passing/idle) · 2 (contact B). */
  frame: number
  flip: boolean
  walking: boolean
}

/** Contact A → passing → contact B → passing. */
export const SIDE_STRIDE: readonly number[] = [0, 1, 2, 1]
export const SIDE_IDLE_FRAME = 1

export function isWalking(s: Pick<DreamState, 'animTick' | 'lastMoveTick'>): boolean {
  const age = s.animTick - s.lastMoveTick
  return age >= 0 && age < WALK_HOLD_TICKS
}

export function heroPose(s: Pick<DreamState, 'heading' | 'facing' | 'walkStep' | 'animTick' | 'lastMoveTick'>): HeroPose {
  const walking = isWalking(s)
  if (s.heading === 'left' || s.heading === 'right') {
    // Each step is one stride: contact (A on odd steps, B on even) then passing,
    // so consecutive steps read as legs and arms swapping.
    const late = s.animTick - s.lastMoveTick >= WALK_HOLD_TICKS / 2 ? 1 : 0
    const frame = walking ? SIDE_STRIDE[(Math.abs(s.walkStep - 1) % 2) * 2 + late]! : SIDE_IDLE_FRAME
    return { sheet: 'side', frame, flip: s.heading === 'left', walking }
  }
  // Facing up/down keeps the front sprite: stepping alternates its two frames,
  // standing breathes slowly.
  const frame = walking ? s.walkStep % 2 : Math.floor(s.animTick / 26) % 2
  return { sheet: 'front', frame, flip: false, walking }
}
