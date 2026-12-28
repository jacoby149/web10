import {
  AFFIXES,
  ELEMENT_COLORS,
  ELEMENT_LABELS,
  ELEMENTS,
  MANUFACTURERS,
  RARITY_COLORS,
  RARITY_ORDER,
  SLOT_LABELS,
  SLOT_ORDER,
  STAT_KEYS,
  STAT_LABELS,
  WEAPON_KINDS,
  defaultWeaponKind,
  generateItem,
  isEquippableAB,
  isMeleeKind,
  itemPower,
  makeStarterLoadout,
  rollRarity,
  type AffixId,
  type ElementType,
  type Item,
  type Manufacturer,
  type Rarity,
  type SlotKey,
  type StatKey,
  type WeaponKind,
} from './loot'
import { generateWorldQuestline, type WorldQuestline } from './quests'
import {
  DUNGEON_THEMES,
  generateDungeonFloor,
  generateHouseInterior,
  generateSecretCellar,
  getDungeonEntrances,
  getRiftGatePos,
  hashInt,
  isZoneTilePassable,
  rollWorldMutators,
  type DungeonEntrance,
  type MutatorId,
  type ZoneMap,
  type ZoneTile,
} from './zones'

export {
  AFFIXES,
  MANUFACTURERS,
  RARITY_ORDER,
  WEAPON_KINDS,
  SLOT_ORDER,
  SLOT_LABELS,
  STAT_KEYS,
  STAT_LABELS,
  RARITY_COLORS,
  ELEMENT_COLORS,
  ELEMENT_LABELS,
  ELEMENTS,
  generateItem,
  itemPower,
  isEquippableAB,
  type Item,
  type Rarity,
  type SlotKey,
  type StatKey,
  type ElementType,
  type Manufacturer,
  type WeaponKind,
  type AffixId,
}

export type HeroClass = 'saiyan' | 'alien'
export type GameMode = 'explore' | 'loot' | 'defeat'
export type BiomeId = 'meadow' | 'ember' | 'frost' | 'dream'

export type TileKind =
  | 'grass' | 'path' | 'water' | 'tree' | 'ruin' | 'shrine'
  | 'house_wall' | 'house_roof' | 'house_door' | 'well' | 'farm'
  | 'pot' | 'pot_broken' | 'dungeon_portal' | 'rift_gate'

export const BIOME_NAMES: Record<BiomeId, string> = {
  meadow: 'Emerald Meadow',
  ember: 'Ember Wastes',
  frost: 'Frost Glade',
  dream: 'Dream Hollow',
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

export type EnemyKind = 'slime' | 'bandit' | 'cultist' | 'knight' | 'warden' | 'bat' | 'turret' | 'mimic' | 'goblin'
export type EnemyAffix = 'swift' | 'vampiric' | 'splitter' | 'shielded' | 'teleporter' | 'mortar'

export interface Enemy {
  id: string
  key: string
  name: string
  kind: EnemyKind
  x: number
  y: number
  vx: number
  vy: number
  level: number
  hp: number
  maxHp: number
  boss?: boolean
  affix?: EnemyAffix
  element?: ElementType
  stats: ActorStats
  equipped: Record<SlotKey, Item>
  xpReward: number
  /** Real-time AI timers (transient) */
  aiTimer: number
  attackCooldown: number
  telegraph: number
  hitFlash: number
  burnTimer: number
  cryoTimer: number
  corrodeTimer: number
  charmed: boolean
  phase: number
  spawnZoneId?: string
  dungeonIndex?: number
  alive: boolean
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
  shop?: 'forge' | 'alchemist' | 'gambler'
}

export interface WorldCell {
  x: number
  y: number
  biome: BiomeId
  tile: TileKind
  variant: number
  roofColor?: string
  villageId?: string
  dungeonIndex?: number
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
export const WALK_HOLD_TICKS = 18
export const NO_MOVE_TICK = -1_000_000

export interface LogEntry {
  text: string
  tone: 'info' | 'good' | 'bad' | 'gold'
}

export interface PendingLoot {
  item: Item
  sourceName: string
  xpGained: number
  leveledUp: boolean
  groundDropId?: string
}

export interface Projectile {
  id: number
  fromPlayer: boolean
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  dmg: number
  element: ElementType
  color: string
  radius: number
  bounces: number
  pierce: number
  homing: boolean
  returning?: boolean
  kind: 'bolt' | 'orb' | 'chakram' | 'beam' | 'shard' | 'bomb' | 'mine'
  hitIds: Set<string>
  affix?: AffixId
  knockback: number
}

export interface SlashArc {
  x: number
  y: number
  angle: number
  radius: number
  life: number
  maxLife: number
  color: string
  spin: boolean
  weaponKind: WeaponKind
}

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  color: string
}

export interface FloatingText {
  x: number
  y: number
  vy: number
  life: number
  maxLife: number
  text: string
  color: string
  big?: boolean
}

export interface LightningBolt {
  x1: number
  y1: number
  x2: number
  y2: number
  life: number
  color: string
}

export interface GroundDrop {
  id: string
  zoneId: string
  x: number
  y: number
  kind: 'item' | 'gold' | 'heart' | 'bomb' | 'key'
  item?: Item
  amount?: number
  life: number
  bobPhase: number
}

export interface DashGhost {
  x: number
  y: number
  heading: Heading
  life: number
}

export interface SpeechBubble {
  text: string
  speaker: string
  x: number
  y: number
  life: number
}

export type Heading = 'up' | 'down' | 'left' | 'right'

export interface SoundEvents {
  slash?: boolean
  spin?: boolean
  shot?: ElementType
  hit?: boolean
  crit?: boolean
  hurt?: boolean
  die?: boolean
  potBreak?: boolean
  dash?: boolean
  bomb?: boolean
  door?: boolean
  heal?: boolean
  lootDrop?: Rarity
  pickup?: boolean
  reaction?: boolean
  key?: boolean
  levelUp?: boolean
  portal?: boolean
  deflect?: boolean
}

export interface RealTimeInput {
  moveX: number
  moveY: number
  holdA: boolean
  holdB: boolean
  pressA: boolean
  pressB: boolean
  pressDash: boolean
  pressInteract: boolean
  pressPotion: boolean
}

export interface DreamState {
  mode: GameMode
  heroClass: HeroClass
  worldId: string
  seed: number
  worldTier: number
  mutators: MutatorId[]
  /** Discrete integer-compatible tile coords (for HUD, saves, and tap-to-step). */
  playerX: number
  playerY: number
  /** Smooth sub-tile float coords used by real-time 60fps simulation. */
  px: number
  py: number
  facing: 'left' | 'right'
  heading: Heading
  walkStep: number
  walkDist: number
  lastMoveTick: number
  level: number
  xp: number
  xpToNext: number
  hp: number
  maxHp: number
  gold: number
  bombs: number
  potions: number
  smallKeys: number
  kills: number
  potsSmashed: number
  chestsOpenedCount: number
  villagesFound: Set<string>
  clearedDungeonIds: Set<string>
  completedQuestIds: Set<string>
  unlockedGateIds: Set<string>
  brokenWallKeys: Set<string>
  equipped: Record<SlotKey, Item>
  slotA: Item
  slotB: Item
  bag: Item[]
  stats: ActorStats
  chunks: Map<string, ChunkData>
  defeatedKeys: Set<string>
  openedChestKeys: Set<string>
  metVillagerKeys: Set<string>
  usedShrineKeys: Set<string>
  /** Active indoor / cellar / dungeon zone (null = overworld). */
  activeZone: ZoneMap | null
  zoneEnemies: Enemy[]
  dungeonEntrances: DungeonEntrance[]
  questline: WorldQuestline
  /** Real-time combat & juice state (transient — never saved). */
  attackCooldownA: number
  attackCooldownB: number
  chargeA: number
  chargeB: number
  dashTimer: number
  dashCooldown: number
  dashDx: number
  dashDy: number
  invulnTimer: number
  hitstopTimer: number
  shakeTimer: number
  shakeIntensity: number
  doorCooldown: number
  nextProjId: number
  projectiles: Projectile[]
  slashes: SlashArc[]
  particles: Particle[]
  texts: FloatingText[]
  bolts: LightningBolt[]
  drops: GroundDrop[]
  ghosts: DashGhost[]
  speechBubble: SpeechBubble | null
  /** Active shop prompt when standing near Forge/Alchemist/Gambler NPC. */
  activeShop: 'forge' | 'alchemist' | 'gambler' | null
  /** Legacy compatibility fields */
  activeEnemy: Enemy | null
  pendingLoot: PendingLoot | null
  combatLog: LogEntry[]
  banner: string
  animTick: number
  /** Drained by game.ts each frame for Web Audio SFX */
  pendingSounds: SoundEvents
}

// ---------------------------------------------------------------------------
// Deterministic RNG & hashing
// ---------------------------------------------------------------------------

export function hash2D(seed: number, x: number, y: number): number {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(x + 0x1b873593, 0xc2b2ae35) ^ Math.imul(y + 0x27d4eb2f, 0x27d4eb2f)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function makeRng(seed: number): () => number {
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
  if (Math.hypot(wx - 8, wy - 8) < 11) return 'meadow'
  const temp = valueNoise(seed + 101, wx, wy, 26)
  const magic = valueNoise(seed + 709, wx, wy, 30)
  if (magic > 0.67) return 'dream'
  if (temp > 0.62) return 'ember'
  if (temp < 0.36) return 'frost'
  return 'meadow'
}

export function computeStats(heroClass: HeroClass, level: number, equipped: Record<SlotKey, Item>): ActorStats {
  const base: ActorStats = {
    speech: 4 + level,
    stealth: 4 + level,
    lockpick: 4 + level,
    alchemy: 4 + level,
    attack: (heroClass === 'saiyan' ? 10 : 6) + level * 2,
    destruction: (heroClass === 'alien' ? 11 : 5) + level * 2,
    health: 55 + level * 14,
    defense: (heroClass === 'saiyan' ? 6 : 4) + level,
    fortune: 5 + level,
    speed: (heroClass === 'alien' ? 9 : 6) + level,
  }
  for (const slot of SLOT_ORDER) {
    const it = equipped[slot]
    for (const k of STAT_KEYS) base[k] += it.stats[k] ?? 0
  }
  return base
}

function makeGear(prefix: string, level: number, heroClass: HeroClass, rng: () => number, luckTier = 0): Record<SlotKey, Item> {
  const gear = {} as Record<SlotKey, Item>
  for (const slot of SLOT_ORDER) {
    const force: Rarity | undefined =
      (heroClass === 'saiyan' && slot === 'sword') || (heroClass === 'alien' && slot === 'staff')
        ? 'uncommon'
        : 'common'
    gear[slot] = generateItem(`${prefix}-${slot}`, slot, level, rng, force, { luckTier })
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
  bat: ['Cave Bat', 'Ember Wing', 'Frost Flit', 'Void Moth'],
  turret: ['Stone Turret', 'Magma Cannon', 'Ice Sentry', 'Arc Obelisk'],
  mimic: ['Sneaky Mimic', 'Cinder Chest', 'Frost Chomp', 'Dream Bite'],
  goblin: ['Loot Goblin', 'Gold Gremlin', 'Coin Sprint', 'Shiny Rascal'],
}

const ENEMY_AFFIXES: readonly EnemyAffix[] = ['swift', 'vampiric', 'splitter', 'shielded', 'teleporter', 'mortar']
const VILLAGER_NAMES = ['Mira', 'Toren', 'Lina', 'Oren', 'Bram', 'Kela', 'Juno', 'Dax']
const VILLAGER_ROLES: Villager['role'][] = ['Elder', 'Smith', 'Healer', 'Scout']

function hasVillageInChunk(seed: number, cx: number, cy: number): boolean {
  if (cx === 0 && cy === 0) return true
  return hash2D(seed + 4242, cx, cy) > 0.72
}

function makeEnemyEntity(
  id: string,
  key: string,
  kind: EnemyKind,
  x: number,
  y: number,
  lv: number,
  biomeIdx: number,
  rng: () => number,
  opts?: { boss?: boolean; name?: string; spawnZoneId?: string; dungeonIndex?: number; worldTier?: number },
): Enemy {
  const isBoss = Boolean(opts?.boss)
  const eq = makeGear(id, lv, kind === 'cultist' ? 'alien' : 'saiyan', rng)
  const st = computeStats(kind === 'cultist' ? 'alien' : 'saiyan', lv, eq)
  const hpMult = isBoss ? 4.2 : kind === 'slime' || kind === 'bat' ? 0.65 : kind === 'goblin' ? 0.9 : kind === 'knight' ? 1.25 : 0.9
  const maxHp = Math.max(20, Math.round(st.health * hpMult * (1 + ((opts?.worldTier ?? 1) - 1) * 0.2)))
  const affix: EnemyAffix | undefined = !isBoss && kind !== 'goblin' && rng() < 0.28 + ((opts?.worldTier ?? 1) - 1) * 0.08
    ? ENEMY_AFFIXES[Math.floor(rng() * ENEMY_AFFIXES.length)]
    : undefined
  const element: ElementType | undefined = isBoss || affix || rng() < 0.25
    ? ELEMENTS[Math.floor(rng() * ELEMENTS.length)]
    : undefined
  const baseName = opts?.name ?? ENEMY_NAMES[kind][biomeIdx % ENEMY_NAMES[kind].length]!
  const name = affix ? `${affix[0]!.toUpperCase()}${affix.slice(1)} ${baseName}` : baseName
  return {
    id,
    key,
    name,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    level: lv,
    hp: maxHp,
    maxHp,
    boss: isBoss,
    affix,
    element,
    stats: st,
    equipped: eq,
    xpReward: isBoss ? 120 + lv * 22 : kind === 'goblin' ? 60 + lv * 12 : 24 + lv * 9,
    aiTimer: rng() * 1.5,
    attackCooldown: 0.6 + rng() * 1.2,
    telegraph: 0,
    hitFlash: 0,
    burnTimer: 0,
    cryoTimer: 0,
    corrodeTimer: 0,
    charmed: false,
    phase: 0,
    spawnZoneId: opts?.spawnZoneId,
    dungeonIndex: opts?.dungeonIndex,
    alive: true,
  }
}

export function generateChunk(
  seed: number,
  cx: number,
  cy: number,
  worldTier = 1,
  dungeonEntrances: DungeonEntrance[] = getDungeonEntrances(seed, worldTier),
): ChunkData {
  const rng = makeRng((seed ^ Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(worldTier, 83492791)) >>> 0)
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

      if (waterNoise > 0.74 && Math.hypot(wx - 8, wy - 8) > 8) {
        tile = 'water'
      } else if (h < 0.13 && Math.hypot(wx - 8, wy - 8) > 6) {
        tile = 'tree'
      } else if (h > 0.965 && Math.hypot(wx - 8, wy - 8) > 7) {
        tile = 'ruin'
      } else if (h > 0.91 && h < 0.935 && Math.hypot(wx - 8, wy - 8) > 5) {
        tile = 'pot'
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
      for (let lx = 6; lx <= 10; lx++) cells[ly]![lx]!.tile = 'path'
    }
    cells[centerLocalY]![centerLocalX]!.tile = 'well'

    // World Rift Gate north of the Nepron Vale well!
    if (cx === 0 && cy === 0) {
      const rg = getRiftGatePos()
      cells[rg.wy - oy]![rg.wx - ox]!.tile = 'rift_gate'
    }

    const houseSpots: Array<[number, number]> = [[3, 3], [11, 3], [3, 11]]
    houseSpots.forEach(([hx, hy], idx) => {
      const roofColor = roofs[idx % roofs.length]!
      for (let dx = 0; dx < 3; dx++) {
        const c = cells[hy]![hx + dx]!
        c.tile = 'house_roof'
        c.roofColor = roofColor
      }
      for (let dx = 0; dx < 3; dx++) {
        const c = cells[hy + 1]![hx + dx]!
        c.tile = dx === 1 ? 'house_door' : 'house_wall'
        c.roofColor = roofColor
      }
      cells[hy + 2]![hx + 1]!.tile = 'path'
    })

    for (let fy = 11; fy <= 12; fy++) {
      for (let fx = 11; fx <= 13; fx++) cells[fy]![fx]!.tile = 'farm'
    }
    // Fun smashable pots beside the village square
    cells[6]![5]!.tile = 'pot'
    cells[10]![5]!.tile = 'pot'
    cells[10]![10]!.tile = 'pot'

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
        greeting: i === 0 && cx === 0 && cy === 0
          ? 'Walk right into cottages to enter! Forge, Alchemist & a secret Cellar await!'
          : role === 'Healer'
            ? 'Drink from the well anytime for full HP!'
            : `Welcome to ${vName}! 8 Vault dungeons lie around the realm.`,
      })
    }

    const chestX = ox + 12
    const chestY = oy + 6
    const chestLv = Math.max(1, Math.round(Math.hypot(cx, cy) * 2) + worldTier)
    chests.push({
      key: cellKey(chestX, chestY),
      x: chestX,
      y: chestY,
      item: generateItem(`chest-${cx}-${cy}`, SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!, chestLv, rng, chestLv > 3 ? 'rare' : 'uncommon'),
    })
  } else {
    if (hash2D(seed + 888, cx, cy) > 0.6) cells[8]![8]!.tile = 'shrine'
    if (hash2D(seed + 333, cx, cy) > 0.55) {
      const lx = 3 + Math.floor(rng() * 10)
      const ly = 3 + Math.floor(rng() * 10)
      if (cells[ly]![lx]!.tile === 'grass') {
        const chestLv = Math.max(1, Math.round(Math.hypot(cx, cy) * 2) + worldTier)
        chests.push({
          key: cellKey(ox + lx, oy + ly),
          x: ox + lx,
          y: oy + ly,
          item: generateItem(`wild-chest-${cx}-${cy}`, SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!, chestLv, rng, undefined, { luckTier: worldTier }),
        })
      }
    }
  }

  // Stamp any of the 8 Dungeon Vault portals that land in this chunk, clearing a pad around them!
  for (const d of dungeonEntrances) {
    if (d.wx >= ox && d.wx < ox + CHUNK_SIZE && d.wy >= oy && d.wy < oy + CHUNK_SIZE) {
      const lx = d.wx - ox
      const ly = d.wy - oy
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ny = ly + dy
          const nx = lx + dx
          if (ny >= 0 && ny < CHUNK_SIZE && nx >= 0 && nx < CHUNK_SIZE) {
            if (cells[ny]![nx]!.tile === 'water' || cells[ny]![nx]!.tile === 'tree' || cells[ny]![nx]!.tile === 'ruin') {
              cells[ny]![nx]!.tile = 'path'
            }
          }
        }
      }
      cells[ly]![lx]!.tile = 'dungeon_portal'
      cells[ly]![lx]!.dungeonIndex = d.index
    }
  }

  // Spawn roaming real-time enemies (always leave immediate spawn village square peaceful!)
  const dist = Math.hypot(cx, cy)
  const foeCount = cx === 0 && cy === 0 ? 3 : 3 + Math.floor(rng() * 4)
  const kinds: EnemyKind[] = ['slime', 'bandit', 'cultist', 'knight', 'bat']
  const biomeIdx = centerBiome === 'meadow' ? 0 : centerBiome === 'ember' ? 1 : centerBiome === 'frost' ? 2 : 3
  for (let i = 0; i < foeCount; i++) {
    for (let tries = 0; tries < 10; tries++) {
      const lx = 1 + Math.floor(rng() * (CHUNK_SIZE - 2))
      const ly = 1 + Math.floor(rng() * (CHUNK_SIZE - 2))
      const c = cells[ly]![lx]!
      if (c.tile !== 'grass') continue
      if (cx === 0 && cy === 0 && Math.hypot(lx - 8, ly - 8) < 4.5) continue
      const wx = ox + lx
      const wy = oy + ly
      const isBoss = i === 0 && dist >= 1.8 && hash2D(seed + 777, cx, cy) > 0.65
      const isGoblin = !isBoss && rng() < 0.08
      const kind: EnemyKind = isBoss ? 'warden' : isGoblin ? 'goblin' : kinds[Math.floor(rng() * kinds.length)]!
      const lv = Math.max(1, Math.round(dist * 1.8) + worldTier + (isBoss ? 2 : 0))
      enemies.push(makeEnemyEntity(`enemy-w${worldTier}-${wx}-${wy}-${i}`, cellKey(wx, wy), kind, wx, wy, lv, biomeIdx, rng, { boss: isBoss, worldTier }))
      break
    }
  }

  return { cx, cy, cells, enemies, chests, villagers, villageCenter }
}

export function ensureChunk(state: DreamState, cx: number, cy: number): ChunkData {
  const key = chunkKey(cx, cy)
  let chunk = state.chunks.get(key)
  if (!chunk) {
    chunk = generateChunk(state.seed, cx, cy, state.worldTier, state.dungeonEntrances)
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
  return tile !== 'water' && tile !== 'tree' && tile !== 'ruin' && tile !== 'house_roof' && tile !== 'house_wall' && tile !== 'pot'
}

export function isPassableAt(state: DreamState, x: number, y: number): boolean {
  if (state.activeZone) {
    const z = state.activeZone
    const tx = Math.floor(x)
    const ty = Math.floor(y)
    if (tx < 0 || ty < 0 || tx >= z.width || ty >= z.height) return false
    const k = `${z.id}:${tx},${ty}`
    const tile = z.tiles[ty]![tx]!
    if (tile === 'cracked_wall' && state.brokenWallKeys.has(k)) return true
    if (tile === 'pot' && state.brokenWallKeys.has(k)) return true
    const gateOpen = state.unlockedGateIds.has(z.id)
    return isZoneTilePassable(tile, gateOpen)
  }
  return isPassable(getCellAt(state, Math.floor(x), Math.floor(y)).tile)
}

export function getVisibleEntities(state: DreamState, minX: number, minY: number, maxX: number, maxY: number): {
  enemies: Enemy[]
  chests: Array<Chest & { opened: boolean }>
  villagers: Villager[]
  nearestVillage: { x: number; y: number; name: string; dist: number } | null
  nearestDungeon: { x: number; y: number; name: string; index: number; dist: number; cleared: boolean } | null
} {
  if (state.activeZone) {
    const z = state.activeZone
    return {
      enemies: state.zoneEnemies.filter((e) => e.alive && !state.defeatedKeys.has(e.key)),
      chests: z.chests.map((c) => ({
        key: c.key,
        x: c.x,
        y: c.y,
        item: generateItem(c.key, 'sword', Math.max(1, state.worldTier + (z.dungeonIndex ?? 0)), makeRng(hashInt(state.seed, c.x, c.y)), c.rarity),
        opened: state.openedChestKeys.has(c.key),
      })),
      villagers: z.npcs.map((n) => ({ key: n.key, name: n.name, role: n.role, x: n.x, y: n.y, greeting: n.greeting, shop: n.shop })),
      nearestVillage: null,
      nearestDungeon: null,
    }
  }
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
      for (const e of ch.enemies) if (e.alive && !state.defeatedKeys.has(e.key)) enemies.push(e)
      for (const c of ch.chests) chests.push({ ...c, opened: state.openedChestKeys.has(c.key) })
      villagers.push(...ch.villagers)
      if (ch.villageCenter) {
        const d = Math.round(Math.hypot(ch.villageCenter.x - state.px, ch.villageCenter.y - state.py))
        if (!nearestVillage || d < nearestVillage.dist) {
          nearestVillage = { x: ch.villageCenter.x, y: ch.villageCenter.y, name: ch.villageCenter.name, dist: d }
        }
      }
    }
  }
  let nearestDungeon: { x: number; y: number; name: string; index: number; dist: number; cleared: boolean } | null = null
  for (const d of state.dungeonEntrances) {
    const cleared = state.clearedDungeonIds.has(d.id)
    const dist = Math.round(Math.hypot(d.wx - state.px, d.wy - state.py))
    if (!nearestDungeon || (!cleared && nearestDungeon.cleared) || (cleared === nearestDungeon.cleared && dist < nearestDungeon.dist)) {
      nearestDungeon = { x: d.wx, y: d.wy, name: d.name, index: d.index, dist, cleared }
    }
  }
  return { enemies, chests, villagers, nearestVillage, nearestDungeon }
}

export function newWorldId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (c?.randomUUID) return `world-${c.randomUUID()}`
  return `world-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`
}

export function createInitialState(
  heroClass: HeroClass = 'saiyan',
  seed = 20150126,
  worldId: string = newWorldId(),
  worldTier = 1,
): DreamState {
  const rng = makeRng(seed + worldTier * 777)
  const equipped = makeGear('start', worldTier, heroClass, rng, Math.max(0, worldTier - 1))
  const stats = computeStats(heroClass, worldTier, equipped)
  const starter = makeStarterLoadout(heroClass, rng)
  const dungeonEntrances = getDungeonEntrances(seed, worldTier)
  const questline = generateWorldQuestline(seed, worldTier, dungeonEntrances.map((d) => d.theme.name))
  const mutators = rollWorldMutators(seed, worldTier)

  const state: DreamState = {
    mode: 'explore',
    heroClass,
    worldId,
    seed,
    worldTier,
    mutators,
    playerX: 8,
    playerY: 9,
    px: 8.5,
    py: 9.5,
    facing: 'right',
    heading: 'down',
    walkStep: 0,
    walkDist: 0,
    lastMoveTick: NO_MOVE_TICK,
    level: 1,
    xp: 0,
    xpToNext: 60,
    hp: stats.health,
    maxHp: stats.health,
    gold: 25,
    bombs: 5,
    potions: 2,
    smallKeys: 0,
    kills: 0,
    potsSmashed: 0,
    chestsOpenedCount: 0,
    villagesFound: new Set(['village-0-0']),
    clearedDungeonIds: new Set(),
    completedQuestIds: new Set(),
    unlockedGateIds: new Set(),
    brokenWallKeys: new Set(),
    equipped,
    slotA: starter.slotA,
    slotB: starter.slotB,
    bag: starter.bag,
    stats,
    chunks: new Map(),
    defeatedKeys: new Set(),
    openedChestKeys: new Set(),
    metVillagerKeys: new Set(),
    usedShrineKeys: new Set(),
    activeZone: null,
    zoneEnemies: [],
    dungeonEntrances,
    questline,
    attackCooldownA: 0,
    attackCooldownB: 0,
    chargeA: 0,
    chargeB: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashDx: 0,
    dashDy: 0,
    invulnTimer: 0,
    hitstopTimer: 0,
    shakeTimer: 0,
    shakeIntensity: 0,
    doorCooldown: 0,
    nextProjId: 1,
    projectiles: [],
    slashes: [],
    particles: [],
    texts: [],
    bolts: [],
    drops: [],
    ghosts: [],
    speechBubble: null,
    activeShop: null,
    activeEnemy: null,
    pendingLoot: null,
    combatLog: [],
    banner: `World ${worldTier}: Walk into cottages, conquer 8 Vault dungeons! [A] attack · [B] skill · [Shift] dash`,
    animTick: 0,
    pendingSounds: {},
  }
  for (let cy = -2; cy <= 2; cy++) {
    for (let cx = -2; cx <= 2; cx++) ensureChunk(state, cx, cy)
  }
  return state
}

export function xpToNextFor(level: number): number {
  let need = 60
  for (let l = 1; l < level; l++) need = Math.round(need * 1.45)
  return need
}

export function hasMutator(state: DreamState, id: MutatorId): boolean {
  return state.mutators.includes(id)
}

function awardXp(state: DreamState, amount: number): boolean {
  const mult = hasMutator(state, 'turbo_foes') ? 1.25 : 1
  state.xp += Math.round(amount * mult)
  let leveled = false
  while (state.xp >= state.xpToNext) {
    state.xp -= state.xpToNext
    state.level++
    state.xpToNext = Math.round(state.xpToNext * 1.45)
    state.stats = computeStats(state.heroClass, state.level, state.equipped)
    state.maxHp = state.stats.health
    state.hp = state.maxHp
    leveled = true
    state.pendingSounds.levelUp = true
    addText(state, state.px, state.py - 0.9, `LEVEL ${state.level}!`, '#fde047', true)
    burstParticles(state, state.px, state.py, '#facc15', 14, 3.2)
  }
  return leveled
}

function addText(state: DreamState, x: number, y: number, text: string, color: string, big = false): void {
  state.texts.push({ x, y, vy: big ? -1.4 : -1.0, life: big ? 1.05 : 0.72, maxLife: big ? 1.05 : 0.72, text, color, big })
}

function burstParticles(state: DreamState, x: number, y: number, color: string, count = 8, speed = 2.6): void {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6
    const sp = speed * (0.45 + Math.random() * 0.75)
    state.particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 0.25 + Math.random() * 0.25,
      maxLife: 0.5,
      size: 3 + Math.floor(Math.random() * 3),
      color,
    })
  }
}

export function headingVec(h: Heading): [number, number] {
  if (h === 'up') return [0, -1]
  if (h === 'down') return [0, 1]
  if (h === 'left') return [-1, 0]
  return [1, 0]
}

export function headingAngle(h: Heading): number {
  if (h === 'right') return 0
  if (h === 'down') return Math.PI / 2
  if (h === 'left') return Math.PI
  return -Math.PI / 2
}

// ---------------------------------------------------------------------------
// Discrete step movement (preserved for tap-to-step & deterministic tests)
// ---------------------------------------------------------------------------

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
  if (dx !== 0) state.heading = dx < 0 ? 'left' : 'right'
  else if (dy !== 0) state.heading = dy < 0 ? 'up' : 'down'

  const nx = state.playerX + dx
  const ny = state.playerY + dy
  if (!isPassableAt(state, nx + 0.5, ny + 0.5)) return { moved: false, event: 'blocked' }

  const activeList = state.activeZone
    ? state.zoneEnemies
    : ensureChunk(state, chunkCoord(nx), chunkCoord(ny)).enemies
  const foe = activeList.find((e) => e.alive && !state.defeatedKeys.has(e.key) && Math.floor(e.x) === nx && Math.floor(e.y) === ny)
  if (foe && readOnly) {
    state.banner = `${foe.name} (Lv.${foe.level}) guards this tile (read-only visit).`
    return { moved: false, event: 'blocked' }
  }

  state.playerX = nx
  state.playerY = ny
  state.px = nx + 0.5
  state.py = ny + 0.5
  state.walkStep++
  state.lastMoveTick = state.animTick

  if (state.activeZone) {
    return handleZoneStep(state, nx, ny, readOnly)
  }

  const cell = getCellAt(state, nx, ny)
  const ch = ensureChunk(state, chunkCoord(nx), chunkCoord(ny))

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

  const chest = ch.chests.find((c) => c.x === nx && c.y === ny)
  if (chest) {
    const opened = state.openedChestKeys.has(chest.key)
    if (readOnly) {
      state.banner = opened ? 'Opened chest (read-only visit).' : 'Treasure chest (read-only visit).'
      return { moved: true, event: 'step' }
    }
    if (!opened) {
      openChest(state, chest.key, chest.item, 'Village Chest')
      return { moved: true, event: 'loot' }
    }
  }

  const villager = ch.villagers.find((v) => v.x === nx && v.y === ny)
  if (villager) {
    if (!readOnly && !state.metVillagerKeys.has(villager.key)) {
      state.metVillagerKeys.add(villager.key)
      awardXp(state, 20)
      state.hp = state.maxHp
      state.banner = `${villager.name} (${villager.role}): "${villager.greeting}" (+20 XP)`
    } else {
      state.banner = `${villager.name} (${villager.role}): "${villager.greeting}"`
    }
    state.speechBubble = { speaker: villager.name, text: villager.greeting, x: villager.x + 0.5, y: villager.y, life: 4.5 }
    return { moved: true, event: 'villager' }
  }

  if (cell.tile === 'well') {
    if (readOnly) { state.banner = 'The village well shimmers peacefully (read-only visit).'; return { moved: true, event: 'step' } }
    state.hp = state.maxHp
    state.pendingSounds.heal = true
    state.banner = 'Refreshed at the village well — full HP!'
    return { moved: true, event: 'heal' }
  }
  if (cell.tile === 'shrine') {
    const sk = cellKey(nx, ny)
    if (readOnly) { state.banner = state.usedShrineKeys.has(sk) ? 'A spent shrine (read-only visit).' : 'An active shrine (read-only visit).'; return { moved: true, event: 'step' } }
    if (!state.usedShrineKeys.has(sk)) {
      state.usedShrineKeys.add(sk)
      state.hp = state.maxHp
      state.pendingSounds.heal = true
      state.banner = 'Shrine restored full HP!'
      return { moved: true, event: 'shrine' }
    }
  }
  if (cell.tile === 'house_door') {
    enterHouse(state, nx, ny)
    return { moved: true, event: 'door' }
  }
  if (cell.tile === 'dungeon_portal' && cell.dungeonIndex !== undefined) {
    enterDungeon(state, cell.dungeonIndex)
    return { moved: true, event: 'door' }
  }
  if (cell.tile === 'rift_gate') {
    if (state.clearedDungeonIds.size >= 8 && !readOnly) {
      advanceToNextWorld(state)
      return { moved: true, event: 'portal' }
    }
    state.banner = `Rift Gate sealed: ${state.clearedDungeonIds.size}/8 Vault Keys claimed.`
  }
  return { moved: true, event: 'step' }
}

function handleZoneStep(state: DreamState, nx: number, ny: number, readOnly: boolean): { moved: boolean; event: string } {
  const z = state.activeZone!
  const tile = z.tiles[ny]?.[nx]
  if (!tile) return { moved: true, event: 'step' }
  if (tile === 'door_mat' || tile === 'stairs_up') {
    exitZone(state)
    return { moved: true, event: 'door' }
  }
  if (tile === 'stairs_down' && z.kind === 'house') {
    enterCellar(state, z.returnX, z.returnY - 1)
    return { moved: true, event: 'door' }
  }
  if (tile === 'bed' && !readOnly) {
    state.hp = state.maxHp
    state.pendingSounds.heal = true
    state.banner = 'Rested in the cozy bed — full HP!'
    return { moved: true, event: 'heal' }
  }
  if (tile === 'key_pedestal' && z.kind === 'dungeon' && !readOnly) {
    if (!state.unlockedGateIds.has(`${z.id}:key`)) {
      state.unlockedGateIds.add(`${z.id}:key`)
      state.smallKeys++
      state.pendingSounds.key = true
      addText(state, nx + 0.5, ny - 0.3, 'SMALL KEY!', '#facc15', true)
      state.banner = 'Found the Small Key! Head north to unlock the Vault Boss gate!'
    }
  }
  if (tile === 'portal' && z.kind === 'dungeon') {
    exitZone(state)
    return { moved: true, event: 'portal' }
  }
  return { moved: true, event: 'step' }
}

// ---------------------------------------------------------------------------
// Zones: Enter Houses, Secret Cellars, 8 Dungeons, Rift Gate → World N+1
// ---------------------------------------------------------------------------

function clearTransientCombat(state: DreamState): void {
  state.projectiles = []
  state.slashes = []
  state.particles = []
  state.texts = []
  state.bolts = []
  state.ghosts = []
  state.speechBubble = null
  state.activeShop = null
  state.chargeA = 0
  state.chargeB = 0
}

function hydrateZoneEnemies(state: DreamState, z: ZoneMap): Enemy[] {
  const rng = makeRng(hashInt(state.seed, state.worldTier, z.dungeonIndex ?? 99))
  const out: Enemy[] = []
  const biomeIdx = z.theme ? DUNGEON_THEMES.findIndex((t) => t.id === z.theme!.id) : 0
  z.enemies.forEach((sp, i) => {
    const key = `${z.id}:e:${i}`
    if (state.defeatedKeys.has(key)) return
    const lv = Math.max(1, state.worldTier * 2 + (z.dungeonIndex ?? 0) + (sp.boss ? 2 : 0))
    out.push(makeEnemyEntity(key, key, sp.kind, sp.x, sp.y, lv, biomeIdx, rng, {
      boss: sp.boss,
      name: sp.name,
      spawnZoneId: z.id,
      dungeonIndex: z.dungeonIndex,
      worldTier: state.worldTier,
    }))
  })
  return out
}

export function enterHouse(state: DreamState, doorWx: number, doorWy: number): void {
  clearTransientCombat(state)
  const z = generateHouseInterior(state.seed, state.worldTier, doorWx, doorWy)
  state.activeZone = z
  state.zoneEnemies = hydrateZoneEnemies(state, z)
  state.px = z.spawnX
  state.py = z.spawnY
  state.playerX = Math.floor(z.spawnX)
  state.playerY = Math.floor(z.spawnY)
  state.doorCooldown = 0.55
  state.pendingSounds.door = true
  state.banner = `Entered ${z.title}. Walk out the south mat to leave.`
}

export function enterCellar(state: DreamState, doorWx: number, doorWy: number): void {
  clearTransientCombat(state)
  const z = generateSecretCellar(state.seed, state.worldTier, doorWx, doorWy)
  state.activeZone = z
  state.zoneEnemies = hydrateZoneEnemies(state, z)
  state.px = z.spawnX
  state.py = z.spawnY
  state.playerX = Math.floor(z.spawnX)
  state.playerY = Math.floor(z.spawnY)
  state.doorCooldown = 0.55
  state.pendingSounds.door = true
  state.banner = 'Secret Under-Cavern! Bomb cracked walls for hidden Legendary loot!'
}

export function enterDungeon(state: DreamState, dungeonIndex: number): void {
  clearTransientCombat(state)
  const z = generateDungeonFloor(state.seed, state.worldTier, dungeonIndex)
  state.activeZone = z
  state.zoneEnemies = hydrateZoneEnemies(state, z)
  state.px = z.spawnX
  state.py = z.spawnY
  state.playerX = Math.floor(z.spawnX)
  state.playerY = Math.floor(z.spawnY)
  state.doorCooldown = 0.6
  state.pendingSounds.portal = true
  state.banner = `${z.title} — Find the Small Key west, crack the wall east, slay the boss north!`
}

export function exitZone(state: DreamState): void {
  const z = state.activeZone
  if (!z) return
  clearTransientCombat(state)
  state.activeZone = null
  state.zoneEnemies = []
  state.playerX = z.returnX
  state.playerY = z.returnY
  state.px = z.returnX + 0.5
  state.py = z.returnY + 0.5
  state.doorCooldown = 0.6
  state.pendingSounds.door = true
  state.banner = `Returned to World ${state.worldTier} overworld.`
}

export function advanceToNextWorld(state: DreamState): void {
  const nextTier = state.worldTier + 1
  const nextSeed = (state.seed + Math.imul(nextTier, 99991)) >>> 0
  clearTransientCombat(state)
  state.worldTier = nextTier
  state.seed = nextSeed
  state.mutators = rollWorldMutators(nextSeed, nextTier)
  state.clearedDungeonIds.clear()
  state.unlockedGateIds.clear()
  state.brokenWallKeys.clear()
  state.smallKeys = 0
  state.chunks.clear()
  state.activeZone = null
  state.zoneEnemies = []
  state.drops = []
  state.dungeonEntrances = getDungeonEntrances(nextSeed, nextTier)
  state.questline = generateWorldQuestline(nextSeed, nextTier, state.dungeonEntrances.map((d) => d.theme.name))
  state.playerX = 8
  state.playerY = 9
  state.px = 8.5
  state.py = 9.5
  state.hp = state.maxHp
  state.bombs = Math.max(state.bombs, 6)
  state.potions = Math.max(state.potions, 3)
  state.pendingSounds.portal = true
  for (let cy = -2; cy <= 2; cy++) for (let cx = -2; cx <= 2; cx++) ensureChunk(state, cx, cy)
  const mutNames = state.mutators.length ? ` · Mutators: ${state.mutators.join(', ')}` : ''
  state.banner = `Entered World ${nextTier}! ${state.questline.title}${mutNames}`
  addText(state, state.px, state.py - 1, `WORLD ${nextTier}!`, '#e879f9', true)
}

// ---------------------------------------------------------------------------
// Real-time Zelda × Borderlands tick
// ---------------------------------------------------------------------------

function currentZoneId(state: DreamState): string {
  return state.activeZone?.id ?? `overworld-w${state.worldTier}`
}

function activeEnemies(state: DreamState): Enemy[] {
  if (state.activeZone) return state.zoneEnemies.filter((e) => e.alive && !state.defeatedKeys.has(e.key))
  const out: Enemy[] = []
  const pcx = chunkCoord(Math.floor(state.px))
  const pcy = chunkCoord(Math.floor(state.py))
  for (let cy = pcy - 1; cy <= pcy + 1; cy++) {
    for (let cx = pcx - 1; cx <= pcx + 1; cx++) {
      const ch = ensureChunk(state, cx, cy)
      for (const e of ch.enemies) if (e.alive && !state.defeatedKeys.has(e.key)) out.push(e)
    }
  }
  return out
}

function moveWithSlide(state: DreamState, x: number, y: number, dx: number, dy: number, r = 0.28): { x: number; y: number } {
  const clear = (cx: number, cy: number) =>
    isPassableAt(state, cx - r, cy - r) &&
    isPassableAt(state, cx + r, cy - r) &&
    isPassableAt(state, cx - r, cy + r) &&
    isPassableAt(state, cx + r, cy + r)

  let nx = x
  let ny = y
  if (dx !== 0 && clear(nx + dx, ny)) {
    nx += dx
  } else if (dx !== 0) {
    // ALttP corner-slide assist!
    if (clear(nx + dx, ny - 0.16)) ny -= Math.min(0.16, Math.abs(dx))
    else if (clear(nx + dx, ny + 0.16)) ny += Math.min(0.16, Math.abs(dx))
  }
  if (dy !== 0 && clear(nx, ny + dy)) {
    ny += dy
  } else if (dy !== 0) {
    if (clear(nx - 0.16, ny + dy)) nx -= Math.min(0.16, Math.abs(dy))
    else if (clear(nx + 0.16, ny + dy)) nx += Math.min(0.16, Math.abs(dy))
  }
  return { x: nx, y: ny }
}

export function tickWorld(state: DreamState, rawDt: number, input: RealTimeInput, options?: { readOnly?: boolean }): void {
  const dt = Math.min(0.05, Math.max(0.001, rawDt))
  const readOnly = options?.readOnly === true
  state.animTick++

  // Hitstop freeze frame for juicy crits & kills!
  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt)
    state.shakeTimer = Math.max(0, state.shakeTimer - dt)
    return
  }

  state.attackCooldownA = Math.max(0, state.attackCooldownA - dt)
  state.attackCooldownB = Math.max(0, state.attackCooldownB - dt)
  state.dashCooldown = Math.max(0, state.dashCooldown - dt)
  state.invulnTimer = Math.max(0, state.invulnTimer - dt)
  state.shakeTimer = Math.max(0, state.shakeTimer - dt)
  state.doorCooldown = Math.max(0, state.doorCooldown - dt)
  if (state.speechBubble) {
    state.speechBubble.life -= dt
    if (state.speechBubble.life <= 0) state.speechBubble = null
  }

  if (state.mode !== 'explore') {
    updateJuice(state, dt)
    return
  }

  // Potion quick-heal
  if (input.pressPotion && !readOnly && state.potions > 0 && state.hp < state.maxHp) {
    state.potions--
    const heal = Math.round(state.maxHp * 0.55)
    state.hp = Math.min(state.maxHp, state.hp + heal)
    state.pendingSounds.heal = true
    addText(state, state.px, state.py - 0.5, `+${heal} HP`, '#4ade80', true)
    burstParticles(state, state.px, state.py, '#4ade80', 10, 2.2)
  }

  // Movement & Dash
  const moveLen = Math.hypot(input.moveX, input.moveY)
  const mx = moveLen > 0.05 ? input.moveX / moveLen : 0
  const my = moveLen > 0.05 ? input.moveY / moveLen : 0

  if (moveLen > 0.05) {
    if (Math.abs(mx) > Math.abs(my)) {
      state.heading = mx < 0 ? 'left' : 'right'
      state.facing = mx < 0 ? 'left' : 'right'
    } else {
      state.heading = my < 0 ? 'up' : 'down'
    }
  }

  if (input.pressDash && state.dashCooldown <= 0 && state.dashTimer <= 0) {
    const [hx, hy] = moveLen > 0.05 ? [mx, my] : headingVec(state.heading)
    state.dashDx = hx
    state.dashDy = hy
    state.dashTimer = 0.16
    state.dashCooldown = 0.65
    state.invulnTimer = Math.max(state.invulnTimer, 0.26)
    state.pendingSounds.dash = true
    // Dash-mine affix drops a surprise mine behind you!
    if (!readOnly && (state.slotA.affix === 'dash_mine' || state.slotB.affix === 'dash_mine' || state.equipped.boots.affix === 'dash_mine')) {
      spawnProjectile(state, {
        fromPlayer: true,
        x: state.px,
        y: state.py,
        vx: 0,
        vy: 0,
        life: 2.2,
        dmg: Math.max(10, state.stats.attack * 1.15),
        element: state.slotA.element ?? 'incendiary',
        color: ELEMENT_COLORS[state.slotA.element ?? 'incendiary'],
        radius: 0.34,
        bounces: 0,
        pierce: 0,
        homing: false,
        kind: 'mine',
        knockback: 2.4,
      })
    }
  }

  const baseSpeed = 4.6 + Math.min(2.6, state.stats.speed * 0.09)
  const stepDist = state.dashTimer > 0 ? 11.5 * dt : baseSpeed * dt
  const vdx = state.dashTimer > 0 ? state.dashDx * stepDist : mx * stepDist
  const vdy = state.dashTimer > 0 ? state.dashDy * stepDist : my * stepDist
  if (state.dashTimer > 0) {
    state.dashTimer = Math.max(0, state.dashTimer - dt)
    if (state.animTick % 2 === 0) {
      state.ghosts.push({ x: state.px, y: state.py, heading: state.heading, life: 0.22 })
    }
  }

  if (Math.abs(vdx) > 0.0001 || Math.abs(vdy) > 0.0001) {
    const moved = moveWithSlide(state, state.px, state.py, vdx, vdy)
    const dist = Math.hypot(moved.x - state.px, moved.y - state.py)
    state.px = moved.x
    state.py = moved.y
    state.playerX = Math.floor(state.px)
    state.playerY = Math.floor(state.py)
    if (dist > 0.001) {
      state.walkDist += dist
      state.lastMoveTick = state.animTick
      if (state.walkDist >= 0.42) {
        state.walkDist = 0
        state.walkStep++
      }
      checkWalkTriggers(state, readOnly)
    }
  }

  // Slot A / Slot B combat (tap OR hold-to-charge Spin Attack!)
  if (!readOnly) {
    if (input.pressA && state.attackCooldownA <= 0) {
      useSlotItem(state, state.slotA, 'A', false)
    }
    if (input.holdA && isMeleeKind(state.slotA.kind ?? defaultWeaponKind(state.slotA.slot))) {
      state.chargeA += dt
      if (state.chargeA >= 0.55 && Math.floor(state.animTick) % 5 === 0) {
        burstParticles(state, state.px, state.py, ELEMENT_COLORS[state.slotA.element ?? 'kinetic'], 2, 1.5)
      }
    } else if (state.chargeA >= 0.55) {
      state.chargeA = 0
      useSlotItem(state, state.slotA, 'A', true)
    } else {
      state.chargeA = 0
    }

    if (input.pressB && state.attackCooldownB <= 0) {
      useSlotItem(state, state.slotB, 'B', false)
    }
    if (input.holdB && isMeleeKind(state.slotB.kind ?? defaultWeaponKind(state.slotB.slot))) {
      state.chargeB += dt
    } else if (state.chargeB >= 0.55) {
      state.chargeB = 0
      useSlotItem(state, state.slotB, 'B', true)
    } else {
      state.chargeB = 0
    }
  }

  // Interact key (chests, NPCs, shops, doors)
  if (input.pressInteract) {
    handleInteract(state, readOnly)
  }

  // Update ground drops (magnetize gold/hearts/bombs/keys!)
  updateDrops(state, dt, readOnly)

  // Update projectiles & enemy AI
  if (!readOnly) {
    updateProjectiles(state, dt)
    updateEnemies(state, dt)
  }

  // Check active shop proximity
  state.activeShop = null
  if (state.activeZone) {
    const npc = state.activeZone.npcs.find((n) => n.shop && Math.hypot(n.x + 0.5 - state.px, n.y + 0.5 - state.py) < 2.1)
    if (npc?.shop) state.activeShop = npc.shop
  }

  updateJuice(state, dt)
  checkQuestCompletions(state, readOnly)
}

function checkWalkTriggers(state: DreamState, readOnly: boolean): void {
  const tx = Math.floor(state.px)
  const ty = Math.floor(state.py)

  if (state.activeZone) {
    const z = state.activeZone
    const tile = z.tiles[ty]?.[tx]
    if (!tile) return
    if (state.doorCooldown <= 0 && (tile === 'door_mat' || tile === 'stairs_up')) {
      exitZone(state)
      return
    }
    if (state.doorCooldown <= 0 && tile === 'stairs_down' && z.kind === 'house') {
      enterCellar(state, z.returnX, z.returnY - 1)
      return
    }
    if (tile === 'dungeon_gate' && !state.unlockedGateIds.has(z.id) && state.smallKeys > 0 && !readOnly) {
      state.smallKeys--
      state.unlockedGateIds.add(z.id)
      state.pendingSounds.key = true
      addText(state, tx + 0.5, ty - 0.3, 'GATE UNLOCKED!', '#facc15', true)
      state.banner = 'Unlocked the Boss Chamber gate!'
    }
    if (tile === 'key_pedestal' && z.kind === 'dungeon' && !readOnly && !state.unlockedGateIds.has(`${z.id}:key`)) {
      state.unlockedGateIds.add(`${z.id}:key`)
      state.smallKeys++
      state.pendingSounds.key = true
      addText(state, tx + 0.5, ty - 0.3, 'SMALL KEY!', '#facc15', true)
      burstParticles(state, tx + 0.5, ty + 0.5, '#facc15', 14, 2.8)
      state.banner = 'Grabbed the Small Key! Head north to unlock the Vault Boss gate!'
    }
    if (tile === 'bed' && !readOnly && state.hp < state.maxHp) {
      state.hp = state.maxHp
      state.pendingSounds.heal = true
      addText(state, state.px, state.py - 0.4, 'FULL HP!', '#4ade80', true)
      state.banner = 'Rested in the cozy bed — full HP!'
    }
    if (tile === 'portal' && z.kind === 'dungeon' && state.doorCooldown <= 0) {
      exitZone(state)
    }
    return
  }

  const cell = getCellAt(state, tx, ty)
  const ch = ensureChunk(state, chunkCoord(tx), chunkCoord(ty))

  if (cell.villageId && !state.villagesFound.has(cell.villageId)) {
    const vName = ch.villageCenter?.name ?? 'a new village'
    if (!readOnly) {
      state.villagesFound.add(cell.villageId)
      awardXp(state, 25)
      state.banner = `Discovered ${vName}! +25 XP`
      addText(state, state.px, state.py - 0.6, vName, '#fde68a', true)
    }
  }

  if (cell.tile === 'well' && !readOnly && state.hp < state.maxHp) {
    state.hp = state.maxHp
    state.pendingSounds.heal = true
    addText(state, state.px, state.py - 0.5, 'FULL HP!', '#38bdf8', true)
    state.banner = 'Refreshed at the village well — full HP!'
  }
  if (cell.tile === 'shrine' && !readOnly) {
    const sk = cellKey(tx, ty)
    if (!state.usedShrineKeys.has(sk)) {
      state.usedShrineKeys.add(sk)
      state.hp = state.maxHp
      state.pendingSounds.heal = true
      addText(state, state.px, state.py - 0.5, 'SHRINE BLESSING!', '#67e8f9', true)
      state.banner = 'Shrine restored full HP!'
    }
  }
  if (state.doorCooldown <= 0 && cell.tile === 'house_door') {
    enterHouse(state, tx, ty)
    return
  }
  if (state.doorCooldown <= 0 && cell.tile === 'dungeon_portal' && cell.dungeonIndex !== undefined) {
    enterDungeon(state, cell.dungeonIndex)
    return
  }
  if (state.doorCooldown <= 0 && cell.tile === 'rift_gate') {
    if (state.clearedDungeonIds.size >= 8 && !readOnly) {
      advanceToNextWorld(state)
    } else {
      state.banner = `Rift Gate sealed: ${state.clearedDungeonIds.size}/8 Vault Keys claimed.`
      state.doorCooldown = 1.0
    }
  }
}

export function handleInteract(state: DreamState, readOnly = false): void {
  // First check nearby ground item drop
  if (!readOnly) {
    const drop = state.drops.find(
      (d) => d.kind === 'item' && d.zoneId === currentZoneId(state) && Math.hypot(d.x - state.px, d.y - state.py) < 1.35,
    )
    if (drop?.item) {
      state.mode = 'loot'
      state.pendingLoot = { item: drop.item, sourceName: 'Loot Drop', xpGained: 0, leveledUp: false, groundDropId: drop.id }
      state.pendingSounds.pickup = true
      return
    }
  }

  // Check nearby locked gate if holding a key
  if (state.activeZone && !readOnly && state.smallKeys > 0 && !state.unlockedGateIds.has(state.activeZone.id)) {
    const gp = state.activeZone.gatePos
    if (gp && Math.hypot(gp.x + 1 - state.px, gp.y + 0.5 - state.py) < 2.2) {
      state.smallKeys--
      state.unlockedGateIds.add(state.activeZone.id)
      state.pendingSounds.key = true
      addText(state, gp.x + 1, gp.y, 'UNLOCKED!', '#facc15', true)
      state.banner = 'Boss Chamber unlocked!'
      return
    }
  }

  // Check nearby chests
  const vis = getVisibleEntities(state, Math.floor(state.px) - 2, Math.floor(state.py) - 2, Math.floor(state.px) + 2, Math.floor(state.py) + 2)
  const chest = vis.chests.find((c) => !c.opened && Math.hypot(c.x + 0.5 - state.px, c.y + 0.5 - state.py) < 1.6)
  if (chest && !readOnly) {
    openChest(state, chest.key, chest.item, state.activeZone?.title ?? 'Treasure Chest')
    return
  }

  // Check nearby villagers
  const villager = vis.villagers.find((v) => Math.hypot(v.x + 0.5 - state.px, v.y + 0.5 - state.py) < 1.8)
  if (villager) {
    if (!readOnly && !state.metVillagerKeys.has(villager.key)) {
      state.metVillagerKeys.add(villager.key)
      awardXp(state, 20)
      state.hp = state.maxHp
      state.pendingSounds.heal = true
    }
    state.speechBubble = { speaker: villager.name, text: villager.greeting, x: villager.x + 0.5, y: villager.y, life: 4.5 }
    state.banner = `${villager.name}: "${villager.greeting}"`
    return
  }

  // Check house door / dungeon portal right in front of player
  if (!state.activeZone) {
    const [hx, hy] = headingVec(state.heading)
    const tx = Math.floor(state.px + hx * 0.9)
    const ty = Math.floor(state.py + hy * 0.9)
    const cell = getCellAt(state, tx, ty)
    if (cell.tile === 'house_door') enterHouse(state, tx, ty)
    else if (cell.tile === 'dungeon_portal' && cell.dungeonIndex !== undefined) enterDungeon(state, cell.dungeonIndex)
  }
}

function openChest(state: DreamState, key: string, item: Item, sourceName: string): void {
  state.openedChestKeys.add(key)
  state.chestsOpenedCount++
  state.pendingSounds.lootDrop = item.rarity
  const leveledUp = awardXp(state, 18)
  state.gold += 15 + item.level * 5
  state.mode = 'loot'
  state.pendingLoot = { item, sourceName, xpGained: 18, leveledUp }
  state.banner = `Opened chest: ${item.name}!`
}

// ---------------------------------------------------------------------------
// Slot A / Slot B Real-Time Weapons & Elemental Combos
// ---------------------------------------------------------------------------

function resolveElement(item: Item): ElementType {
  if (item.manufacturer === 'chaos') return ELEMENTS[Math.floor(Math.random() * ELEMENTS.length)]!
  return item.element ?? 'kinetic'
}

export function useSlotItem(state: DreamState, item: Item, slot: 'A' | 'B', charged: boolean): void {
  const kind = item.kind ?? defaultWeaponKind(item.slot)
  const elem = resolveElement(item)
  const color = ELEMENT_COLORS[elem]
  const angle = headingAngle(state.heading)
  const [hx, hy] = headingVec(state.heading)
  const speedMult = item.manufacturer === 'chrono' ? 0.72 : 1
  const knockMult = (item.manufacturer === 'brute' ? 1.8 : 1) * (hasMutator(state, 'pinball') ? 2 : 1)
  const baseDmg = isMeleeKind(kind) || kind === 'persuade_horn'
    ? state.stats.attack * 1.15 + (item.stats.attack ?? 0) * 0.65
    : state.stats.destruction * 1.1 + (item.stats.destruction ?? 0) * 0.65

  const setCd = (sec: number) => {
    if (slot === 'A') state.attackCooldownA = sec * speedMult
    else state.attackCooldownB = sec * speedMult
  }

  if (kind === 'persuade_horn') {
    setCd(0.85)
    state.pendingSounds.shot = 'void'
    burstParticles(state, state.px, state.py, '#f472b6', 14, 3.0)
    addText(state, state.px, state.py - 0.5, 'CHARM!', '#f472b6', true)
    for (const e of activeEnemies(state)) {
      if (e.boss || e.charmed) continue
      const d = Math.hypot(e.x - state.px, e.y - state.py)
      if (d < 3.6 && e.hp <= e.maxHp * 0.65) {
        e.charmed = true
        addText(state, e.x, e.y - 0.4, 'ALLY!', '#4ade80', true)
        burstParticles(state, e.x, e.y, '#4ade80', 10, 2.2)
      }
    }
    return
  }

  if (kind === 'bomb_lobber') {
    if (state.bombs <= 0) {
      addText(state, state.px, state.py - 0.4, 'NO BOMBS', '#94a3b8')
      setCd(0.3)
      return
    }
    state.bombs--
    setCd(0.45)
    state.pendingSounds.shot = elem
    spawnProjectile(state, {
      fromPlayer: true,
      x: state.px + hx * 0.5,
      y: state.py + hy * 0.5,
      vx: hx * 3.8,
      vy: hy * 3.8,
      life: 1.0,
      dmg: Math.max(18, baseDmg * 2.1),
      element: elem,
      color,
      radius: 0.35,
      bounces: 1,
      pierce: 0,
      homing: false,
      kind: 'bomb',
      knockback: 4.5 * knockMult,
      affix: item.affix,
    })
    return
  }

  if (isMeleeKind(kind)) {
    const reach = kind === 'lance' ? 2.15 : kind === 'daggers' ? 1.25 : 1.65
    const radius = charged ? 2.35 : reach
    setCd(kind === 'daggers' ? 0.16 : charged ? 0.42 : 0.24)
    state.slashes.push({
      x: state.px + (charged ? 0 : hx * 0.45),
      y: state.py + (charged ? 0 : hy * 0.45),
      angle,
      radius,
      life: charged ? 0.24 : 0.16,
      maxLife: charged ? 0.24 : 0.16,
      color,
      spin: charged,
      weaponKind: kind,
    })
    state.pendingSounds[charged ? 'spin' : 'slash'] = true

    // Zelda full-HP Hero Beam (or charged melee beam!)
    if ((item.affix === 'hero_beam' && state.hp >= state.maxHp * 0.9) || charged) {
      spawnProjectile(state, {
        fromPlayer: true,
        x: state.px + hx * 0.7,
        y: state.py + hy * 0.7,
        vx: hx * 9.5,
        vy: hy * 9.5,
        life: 0.85,
        dmg: Math.max(10, baseDmg * (charged ? 1.25 : 0.85)),
        element: elem,
        color,
        radius: 0.3,
        bounces: hasMutator(state, 'pinball') ? 2 : 0,
        pierce: 2,
        homing: false,
        kind: 'beam',
        knockback: 2.2 * knockMult,
        affix: item.affix,
      })
    }

    // Deflect enemy projectiles back like tennis (Spoon or `reflect` affix!)
    if (kind === 'spoon' || item.affix === 'reflect') {
      for (const p of state.projectiles) {
        if (p.fromPlayer) continue
        if (Math.hypot(p.x - state.px, p.y - state.py) < radius + 0.5) {
          p.fromPlayer = true
          p.vx = -p.vx * 1.45
          p.vy = -p.vy * 1.45
          p.dmg = Math.max(15, p.dmg * 3)
          p.color = '#fde047'
          p.life = 1.4
          state.pendingSounds.deflect = true
          state.hitstopTimer = 0.04
          addText(state, p.x, p.y - 0.3, 'REFLECT! 3x', '#fde047', true)
        }
      }
    }

    // Hit enemies inside arc (or full 360° on Spin!)
    const hitTargets = activeEnemies(state)
    for (const e of hitTargets) {
      if (e.charmed) continue
      const ex = e.x - state.px
      const ey = e.y - state.py
      const d = Math.hypot(ex, ey)
      if (d > radius + (e.boss ? 0.6 : 0.35)) continue
      if (!charged && kind !== 'spoon') {
        const dot = (ex * hx + ey * hy) / Math.max(0.001, d)
        if (dot < (kind === 'lance' ? 0.55 : -0.1)) continue
      }
      damageEnemy(state, e, baseDmg * (charged ? 1.85 : 1), elem, item, (e.x - state.px) / Math.max(0.1, d) * 3.8 * knockMult, (e.y - state.py) / Math.max(0.1, d) * 3.8 * knockMult)
    }

    // Break destructible pots near swing
    breakNearbyPots(state, state.px + hx * 0.8, state.py + hy * 0.8, charged ? 2.4 : 1.3)
    return
  }

  // Ranged weapons: blaster, scatter, chakram, orb_staff
  setCd(kind === 'scatter' ? 0.44 : kind === 'chakram' ? 0.38 : kind === 'orb_staff' ? 0.42 : 0.22)
  state.pendingSounds.shot = elem
  const count = kind === 'scatter' ? 5 : item.affix === 'split' ? 2 : 1
  const spread = kind === 'scatter' ? 0.19 : 0.14
  const bounces = (item.affix === 'ricochet' || item.manufacturer === 'vortex' ? 2 : 0) + (hasMutator(state, 'pinball') ? 2 : 0)
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * spread
    const a = angle + offset
    const spd = kind === 'orb_staff' ? 5.6 : kind === 'chakram' ? 7.6 : 9.4
    spawnProjectile(state, {
      fromPlayer: true,
      x: state.px + Math.cos(a) * 0.45,
      y: state.py + Math.sin(a) * 0.45,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      life: kind === 'chakram' ? 1.5 : 1.15,
      dmg: Math.max(7, baseDmg * (kind === 'scatter' ? 0.65 : kind === 'orb_staff' ? 1.25 : 0.95)),
      element: elem,
      color,
      radius: kind === 'orb_staff' ? 0.36 : 0.24,
      bounces,
      pierce: item.manufacturer === 'voidcorp' ? 2 : kind === 'chakram' ? 4 : 0,
      homing: item.affix === 'homing' || item.manufacturer === 'vortex' || kind === 'orb_staff',
      kind: kind === 'chakram' ? 'chakram' : kind === 'orb_staff' ? 'orb' : 'bolt',
      knockback: 2.0 * knockMult,
      affix: item.affix,
    })
  }
}

function spawnProjectile(state: DreamState, cfg: Omit<Projectile, 'id' | 'maxLife' | 'hitIds'>): void {
  state.projectiles.push({
    ...cfg,
    id: state.nextProjId++,
    maxLife: cfg.life,
    hitIds: new Set(),
  })
}

function breakNearbyPots(state: DreamState, cx: number, cy: number, radius: number): void {
  const minX = Math.floor(cx - radius)
  const maxX = Math.ceil(cx + radius)
  const minY = Math.floor(cy - radius)
  const maxY = Math.ceil(cy + radius)
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy) > radius) continue
      if (state.activeZone) {
        const z = state.activeZone
        if (tx < 0 || ty < 0 || tx >= z.width || ty >= z.height) continue
        if (z.tiles[ty]![tx] !== 'pot') continue
        const k = `${z.id}:${tx},${ty}`
        if (state.brokenWallKeys.has(k)) continue
        state.brokenWallKeys.add(k)
        z.tiles[ty]![tx] = 'pot_broken'
        onPotSmashed(state, tx + 0.5, ty + 0.5)
      } else {
        const cell = getCellAt(state, tx, ty)
        if (cell.tile !== 'pot') continue
        cell.tile = 'pot_broken'
        onPotSmashed(state, tx + 0.5, ty + 0.5)
      }
    }
  }
}

function onPotSmashed(state: DreamState, x: number, y: number): void {
  state.potsSmashed++
  state.pendingSounds.potBreak = true
  burstParticles(state, x, y, '#d97706', 8, 2.5)
  const r = Math.random()
  if (r < 0.35) {
    state.drops.push({ id: `g-${state.nextProjId++}`, zoneId: currentZoneId(state), x, y, kind: 'gold', amount: hasMutator(state, 'loot_frenzy') ? 16 : 8, life: 25, bobPhase: Math.random() * 6 })
  } else if (r < 0.55) {
    state.drops.push({ id: `h-${state.nextProjId++}`, zoneId: currentZoneId(state), x, y, kind: 'heart', amount: Math.max(8, Math.round(state.maxHp * 0.2)), life: 25, bobPhase: Math.random() * 6 })
  } else if (r < 0.68) {
    state.drops.push({ id: `b-${state.nextProjId++}`, zoneId: currentZoneId(state), x, y, kind: 'bomb', amount: 1, life: 25, bobPhase: Math.random() * 6 })
  }
}

function detonateBomb(state: DreamState, x: number, y: number, dmg: number, elem: ElementType): void {
  state.pendingSounds.bomb = true
  state.shakeTimer = 0.28
  state.shakeIntensity = 7
  burstParticles(state, x, y, '#fb923c', 22, 4.4)
  burstParticles(state, x, y, '#fde047', 12, 3.0)
  addText(state, x, y - 0.5, 'BOOM!', '#fb923c', true)

  // Crack secret dungeon/cellar walls!
  if (state.activeZone) {
    const z = state.activeZone
    for (let ty = Math.floor(y - 2.2); ty <= Math.ceil(y + 2.2); ty++) {
      for (let tx = Math.floor(x - 2.2); tx <= Math.ceil(x + 2.2); tx++) {
        if (tx < 0 || ty < 0 || tx >= z.width || ty >= z.height) continue
        if (z.tiles[ty]![tx] === 'cracked_wall') {
          z.tiles[ty]![tx] = 'floor_stone'
          state.brokenWallKeys.add(`${z.id}:${tx},${ty}`)
          burstParticles(state, tx + 0.5, ty + 0.5, '#cbd5e1', 14, 3.2)
          addText(state, tx + 0.5, ty, 'SECRET OPEN!', '#facc15', true)
          state.pendingSounds.key = true
        }
      }
    }
  }
  breakNearbyPots(state, x, y, 2.3)

  for (const e of activeEnemies(state)) {
    const d = Math.hypot(e.x - x, e.y - y)
    if (d <= 2.5) {
      const nx = (e.x - x) / Math.max(0.1, d)
      const ny = (e.y - y) / Math.max(0.1, d)
      damageEnemy(state, e, dmg, elem, undefined, nx * 5.2, ny * 5.2)
    }
  }
}

export function damageEnemy(
  state: DreamState,
  e: Enemy,
  rawDmg: number,
  element: ElementType,
  sourceItem: Item | undefined,
  kbX: number,
  kbY: number,
): void {
  if (!e.alive) return
  const critChance = Math.min(0.55, 0.08 + state.stats.fortune * 0.012 + (sourceItem?.manufacturer === 'hyper' ? 0.15 : 0))
  const isCrit = Math.random() < critChance
  const critMult = hasMutator(state, 'heavy_hits') ? 2.4 : 1.75
  const defScale = e.corrodeTimer > 0 ? 0.08 : 0.25
  let dmg = Math.max(3, Math.round((rawDmg - e.stats.defense * defScale) * (isCrit ? critMult : 1)))
  if (hasMutator(state, 'glass_cannon')) dmg = Math.round(dmg * 1.75)

  // Elemental Reactions (A + B combo magic!)
  if (e.cryoTimer > 0 && (element === 'kinetic' || element === 'incendiary')) {
    e.cryoTimer = 0
    dmg = Math.round(dmg * (hasMutator(state, 'chain_storms') ? 2.0 : 1.5))
    state.pendingSounds.reaction = true
    addText(state, e.x, e.y - 0.85, 'SHATTER!', '#67e8f9', true)
    burstParticles(state, e.x, e.y, '#67e8f9', 14, 3.6)
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6
      spawnProjectile(state, {
        fromPlayer: true,
        x: e.x, y: e.y,
        vx: Math.cos(a) * 6.8, vy: Math.sin(a) * 6.8,
        life: 0.45, dmg: Math.max(5, rawDmg * 0.45),
        element: 'cryo', color: '#67e8f9', radius: 0.18, bounces: 0, pierce: 0, homing: false, kind: 'shard', knockback: 1.5,
      })
    }
  }

  // Apply statuses
  if (element === 'incendiary') e.burnTimer = 3.0
  if (element === 'cryo') e.cryoTimer = 2.6
  if (element === 'corrosive') e.corrodeTimer = 4.0
  if (element === 'void' || sourceItem?.affix === 'gravity_pull') {
    for (const o of activeEnemies(state)) {
      if (o.id === e.id || !o.alive) continue
      const d = Math.hypot(o.x - e.x, o.y - e.y)
      if (d < 3.6 && d > 0.2) {
        o.vx += ((e.x - o.x) / d) * 4.2
        o.vy += ((e.y - o.y) / d) * 4.2
      }
    }
  }
  if (element === 'shock' || sourceItem?.affix === 'chain_shock') {
    const chainRange = state.activeZone?.tiles[Math.floor(e.y)]?.[Math.floor(e.x)] === 'water' ? 4.8 : 3.2
    for (const o of activeEnemies(state)) {
      if (o.id === e.id || !o.alive || o.charmed) continue
      if (Math.hypot(o.x - e.x, o.y - e.y) <= chainRange) {
        const boltDmg = Math.max(3, Math.round(dmg * (hasMutator(state, 'chain_storms') ? 0.65 : 0.45)))
        o.hp -= boltDmg
        o.hitFlash = 0.12
        state.bolts.push({ x1: e.x, y1: e.y, x2: o.x, y2: o.y, life: 0.18, color: '#fde047' })
        addText(state, o.x, o.y - 0.5, `${boltDmg}`, '#fde047')
        if (o.hp <= 0) killEnemy(state, o)
      }
    }
  }

  e.hp -= dmg
  e.hitFlash = 0.14
  e.vx += kbX * (e.boss ? 0.25 : 1)
  e.vy += kbY * (e.boss ? 0.25 : 1)
  if (sourceItem?.affix === 'vampiric') {
    state.hp = Math.min(state.maxHp, state.hp + Math.max(1, Math.round(dmg * 0.12)))
  }

  state.pendingSounds[isCrit ? 'crit' : 'hit'] = true
  addText(state, e.x + (Math.random() - 0.5) * 0.35, e.y - 0.45, `${dmg}${isCrit ? '!' : ''}`, isCrit ? '#fde047' : ELEMENT_COLORS[element], isCrit)
  burstParticles(state, e.x, e.y, ELEMENT_COLORS[element], isCrit ? 12 : 6, 2.8)
  if (isCrit) {
    state.hitstopTimer = 0.035
    state.shakeTimer = 0.12
    state.shakeIntensity = hasMutator(state, 'heavy_hits') ? 6 : 3.5
  }

  if (e.hp <= 0) {
    if (sourceItem?.affix === 'nova_kill') {
      burstParticles(state, e.x, e.y, '#fb923c', 18, 4.0)
      for (const o of activeEnemies(state)) {
        if (o.id !== e.id && Math.hypot(o.x - e.x, o.y - e.y) < 2.4) {
          o.hp -= Math.round(rawDmg * 0.7)
          if (o.hp <= 0) killEnemy(state, o)
        }
      }
    }
    killEnemy(state, e)
  }
}

function killEnemy(state: DreamState, e: Enemy): void {
  if (!e.alive) return
  e.alive = false
  state.defeatedKeys.add(e.key)
  state.kills++
  state.pendingSounds.die = true
  state.hitstopTimer = e.boss ? 0.09 : 0.03
  state.shakeTimer = e.boss ? 0.4 : 0.1
  state.shakeIntensity = e.boss ? 9 : 3
  burstParticles(state, e.x, e.y, e.boss ? '#facc15' : '#e879f9', e.boss ? 28 : 12, e.boss ? 5 : 3.2)
  const leveled = awardXp(state, e.xpReward)

  const rng = makeRng(state.seed + state.kills * 131 + e.level * 17)
  const luckTier = state.worldTier + (hasMutator(state, 'blood_moon') ? 2 : 0) + (hasMutator(state, 'treasure_rain') ? 2 : 0)

  // Splitter elite bursts into 2 tiny slimes!
  if (e.affix === 'splitter' && !e.boss && e.kind !== 'slime') {
    for (const ox of [-0.5, 0.5]) {
      const mini = makeEnemyEntity(`${e.id}-s-${ox}`, `${e.key}-s-${ox}`, 'slime', e.x + ox, e.y, Math.max(1, e.level - 1), 0, rng)
      mini.affix = undefined
      if (state.activeZone) state.zoneEnemies.push(mini)
      else ensureChunk(state, chunkCoord(Math.floor(e.x)), chunkCoord(Math.floor(e.y))).enemies.push(mini)
    }
  }

  // Borderlands Loot Fountain!
  const dropGold = e.boss ? 75 + e.level * 12 : e.kind === 'goblin' ? 60 : 8 + e.level * 3
  state.drops.push({ id: `g-${state.nextProjId++}`, zoneId: currentZoneId(state), x: e.x, y: e.y, kind: 'gold', amount: dropGold, life: 45, bobPhase: Math.random() * 6 })
  if (Math.random() < 0.35 || e.boss) {
    state.drops.push({ id: `h-${state.nextProjId++}`, zoneId: currentZoneId(state), x: e.x + 0.3, y: e.y - 0.1, kind: 'heart', amount: Math.max(10, Math.round(state.maxHp * 0.25)), life: 45, bobPhase: 1 })
  }

  const dropCount = e.boss ? 3 : e.kind === 'goblin' ? 2 : rng() < 0.42 ? 1 : 0
  for (let i = 0; i < dropCount; i++) {
    const slot = SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!
    const rarity: Rarity = e.boss ? (i === 0 ? (state.worldTier >= 2 || (e.dungeonIndex ?? 0) >= 5 ? 'mythic' : 'legendary') : 'epic') : rollRarity(rng, luckTier)
    const item = generateItem(`drop-${state.worldTier}-${state.kills}-${i}-${Math.floor(rng() * 9999)}`, slot, e.level + (e.boss ? 1 : 0), rng, rarity, { luckTier })
    const a = (Math.PI * 2 * i) / Math.max(1, dropCount)
    state.drops.push({
      id: `item-${state.nextProjId++}`,
      zoneId: currentZoneId(state),
      x: e.x + Math.cos(a) * (dropCount > 1 ? 0.65 : 0.15),
      y: e.y + Math.sin(a) * (dropCount > 1 ? 0.45 : 0.15),
      kind: 'item',
      item,
      life: 90,
      bobPhase: Math.random() * 6,
    })
    state.pendingSounds.lootDrop = item.rarity
  }

  // Vault Boss cleared! Award Vault Key (1/8 … 8/8)!
  if (e.boss && e.dungeonIndex !== undefined && state.activeZone?.kind === 'dungeon') {
    const dId = `w${state.worldTier}-d${e.dungeonIndex}`
    if (!state.clearedDungeonIds.has(dId)) {
      state.clearedDungeonIds.add(dId)
      state.pendingSounds.key = true
      const count = state.clearedDungeonIds.size
      addText(state, state.px, state.py - 1, `VAULT KEY ${count}/8!`, '#facc15', true)
      state.banner = count >= 8
        ? 'ALL 8 VAULT KEYS CLAIMED! Return to Nepron Vale Rift Gate to enter the next World!'
        : `Cleared ${state.activeZone.title}! Vault Key ${count}/8 claimed! Step into the north portal to return.`
    }
  } else if (leveled) {
    state.banner = `Defeated ${e.name}! LEVEL ${state.level}!`
  }
}

function updateDrops(state: DreamState, dt: number, readOnly: boolean): void {
  const zid = currentZoneId(state)
  for (let i = state.drops.length - 1; i >= 0; i--) {
    const d = state.drops[i]!
    d.life -= dt
    d.bobPhase += dt * 4
    if (d.life <= 0) { state.drops.splice(i, 1); continue }
    if (d.zoneId !== zid || readOnly) continue
    const dist = Math.hypot(state.px - d.x, state.py - d.y)
    if (d.kind !== 'item' && dist < 2.2) {
      d.x += ((state.px - d.x) / Math.max(0.05, dist)) * dt * 6
      d.y += ((state.py - d.y) / Math.max(0.05, dist)) * dt * 6
    }
    if (d.kind !== 'item' && dist < 0.58) {
      if (d.kind === 'gold') { state.gold += d.amount ?? 5; addText(state, state.px, state.py - 0.3, `+${d.amount}g`, '#facc15') }
      if (d.kind === 'heart') { state.hp = Math.min(state.maxHp, state.hp + (d.amount ?? 10)); addText(state, state.px, state.py - 0.3, `+${d.amount} HP`, '#4ade80') }
      if (d.kind === 'bomb') { state.bombs += d.amount ?? 1; addText(state, state.px, state.py - 0.3, `+${d.amount} BOMB`, '#fb923c') }
      state.pendingSounds.pickup = true
      state.drops.splice(i, 1)
    }
  }
}

function updateProjectiles(state: DreamState, dt: number): void {
  const enemies = activeEnemies(state)
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i]!
    p.life -= dt
    if (p.life <= 0) {
      if (p.kind === 'bomb' || p.kind === 'mine') detonateBomb(state, p.x, p.y, p.dmg, p.element)
      state.projectiles.splice(i, 1)
      continue
    }
    if (p.kind === 'mine') {
      const hit = enemies.some((e) => !e.charmed && Math.hypot(e.x - p.x, e.y - p.y) < 0.75)
      if (hit) { detonateBomb(state, p.x, p.y, p.dmg, p.element); state.projectiles.splice(i, 1) }
      continue
    }
    if (p.fromPlayer && p.homing) {
      let best: Enemy | null = null
      let bestD = 4.2
      for (const e of enemies) {
        if (e.charmed || p.hitIds.has(e.id)) continue
        const d = Math.hypot(e.x - p.x, e.y - p.y)
        if (d < bestD) { bestD = d; best = e }
      }
      if (best) {
        const sp = Math.hypot(p.vx, p.vy)
        const tx = (best.x - p.x) / Math.max(0.05, bestD)
        const ty = (best.y - p.y) / Math.max(0.05, bestD)
        p.vx += (tx * sp - p.vx) * Math.min(1, dt * 6)
        p.vy += (ty * sp - p.vy) * Math.min(1, dt * 6)
      }
    }
    const nx = p.x + p.vx * dt
    const ny = p.y + p.vy * dt
    if (!isPassableAt(state, nx, ny)) {
      if (p.kind === 'bomb') { p.vx *= -0.45; p.vy *= -0.45; continue }
      if (p.bounces > 0) {
        p.bounces--
        if (!isPassableAt(state, nx, p.y)) p.vx = -p.vx
        else p.vy = -p.vy
        burstParticles(state, p.x, p.y, p.color, 3, 1.5)
        continue
      }
      burstParticles(state, p.x, p.y, p.color, 5, 2)
      state.projectiles.splice(i, 1)
      continue
    }
    p.x = nx
    p.y = ny
    if (p.kind === 'bomb') { p.vx *= 0.94; p.vy *= 0.94 }

    if (p.fromPlayer) {
      for (const e of enemies) {
        if (e.charmed || p.hitIds.has(e.id)) continue
        if (Math.hypot(e.x - p.x, e.y - p.y) < p.radius + (e.boss ? 0.55 : 0.34)) {
          p.hitIds.add(e.id)
          if (p.kind === 'bomb') {
            detonateBomb(state, p.x, p.y, p.dmg, p.element)
            state.projectiles.splice(i, 1)
            break
          }
          damageEnemy(state, e, p.dmg, p.element, undefined, Math.sign(p.vx) * p.knockback * 0.5, Math.sign(p.vy) * p.knockback * 0.5)
          if (p.pierce > 0) p.pierce--
          else { state.projectiles.splice(i, 1); break }
        }
      }
    } else if (state.invulnTimer <= 0 && Math.hypot(state.px - p.x, state.py - p.y) < p.radius + 0.3) {
      hurtPlayer(state, p.dmg)
      state.projectiles.splice(i, 1)
    }
  }
}

function hurtPlayer(state: DreamState, rawDmg: number): void {
  if (state.invulnTimer > 0 || state.mode !== 'explore') return
  let dmg = Math.max(2, Math.round(rawDmg - state.stats.defense * 0.32))
  if (hasMutator(state, 'blood_moon')) dmg = Math.round(dmg * 1.25)
  if (hasMutator(state, 'glass_cannon')) dmg = Math.round(dmg * 1.5)
  state.hp = Math.max(0, state.hp - dmg)
  state.invulnTimer = 0.72
  state.shakeTimer = 0.16
  state.shakeIntensity = 5
  state.pendingSounds.hurt = true
  addText(state, state.px, state.py - 0.5, `-${dmg}`, '#f87171', true)
  burstParticles(state, state.px, state.py, '#f87171', 9, 2.6)
  if (state.hp <= 0) {
    state.mode = 'defeat'
    state.banner = 'Fallen in the wilds! Respawn at the village or start fresh.'
  }
}

function updateEnemies(state: DreamState, dt: number): void {
  const list = activeEnemies(state)
  const turbo = hasMutator(state, 'turbo_foes') ? 1.3 : 1
  for (const e of list) {
    e.hitFlash = Math.max(0, e.hitFlash - dt)
    e.attackCooldown = Math.max(0, e.attackCooldown - dt)
    e.cryoTimer = Math.max(0, e.cryoTimer - dt)
    e.corrodeTimer = Math.max(0, e.corrodeTimer - dt)
    if (e.burnTimer > 0) {
      const prev = Math.floor(e.burnTimer * 2)
      e.burnTimer = Math.max(0, e.burnTimer - dt)
      if (Math.floor(e.burnTimer * 2) !== prev) {
        const bDmg = Math.max(2, Math.round(e.maxHp * 0.04))
        e.hp -= bDmg
        addText(state, e.x, e.y - 0.4, `${bDmg}`, '#fb923c')
        if (e.hp <= 0) { killEnemy(state, e); continue }
      }
    }

    // Apply knockback decay
    if (Math.abs(e.vx) > 0.05 || Math.abs(e.vy) > 0.05) {
      const moved = moveWithSlide(state, e.x, e.y, e.vx * dt, e.vy * dt, 0.25)
      e.x = moved.x
      e.y = moved.y
      e.vx *= Math.pow(0.02, dt)
      e.vy *= Math.pow(0.02, dt)
    }

    // Charmed ally attacks other enemies!
    if (e.charmed) {
      const foe = list.find((o) => o.id !== e.id && !o.charmed && o.alive)
      if (foe) {
        const d = Math.hypot(foe.x - e.x, foe.y - e.y)
        if (d > 0.9) {
          const mv = moveWithSlide(state, e.x, e.y, ((foe.x - e.x) / d) * 2.4 * dt, ((foe.y - e.y) / d) * 2.4 * dt, 0.24)
          e.x = mv.x; e.y = mv.y
        } else if (e.attackCooldown <= 0) {
          e.attackCooldown = 0.8
          damageEnemy(state, foe, e.stats.attack * 0.8, 'kinetic', undefined, 0, 0)
        }
      }
      continue
    }

    const dx = state.px - e.x
    const dy = state.py - e.y
    const dist = Math.hypot(dx, dy)
    if (dist > 11 && !e.boss) continue

    const slow = e.cryoTimer > 0 ? 0.45 : 1
    const moveSpd = (e.kind === 'bat' ? 2.6 : e.kind === 'goblin' ? 3.2 : e.kind === 'turret' ? 0 : e.affix === 'swift' ? 2.9 : e.boss ? 1.85 : 1.75) * slow * turbo

    // Teleporter elite blinks closer!
    if (e.affix === 'teleporter' && dist > 3.2 && dist < 8 && e.attackCooldown <= 0) {
      const tx = state.px - Math.sign(dx) * 1.4
      const ty = state.py - Math.sign(dy) * 1.4
      if (isPassableAt(state, tx, ty)) {
        burstParticles(state, e.x, e.y, '#c084fc', 6, 2)
        e.x = tx; e.y = ty
        e.attackCooldown = 2.8
      }
    }

    // Loot Goblin flees!
    if (e.kind === 'goblin' && dist < 6) {
      const mv = moveWithSlide(state, e.x, e.y, (-dx / Math.max(0.1, dist)) * moveSpd * dt, (-dy / Math.max(0.1, dist)) * moveSpd * dt, 0.24)
      e.x = mv.x; e.y = mv.y
      if (Math.random() < dt * 2.5) {
        state.drops.push({ id: `gg-${state.nextProjId++}`, zoneId: currentZoneId(state), x: e.x, y: e.y, kind: 'gold', amount: 6, life: 20, bobPhase: 0 })
      }
      continue
    }

    // Movement toward player
    if (moveSpd > 0 && dist > (e.kind === 'cultist' ? 3.4 : 0.7)) {
      const mv = moveWithSlide(state, e.x, e.y, (dx / Math.max(0.1, dist)) * moveSpd * dt, (dy / Math.max(0.1, dist)) * moveSpd * dt, e.boss ? 0.42 : 0.25)
      e.x = mv.x; e.y = mv.y
    }

    // Boss multi-phase radial attacks!
    if (e.boss && dist < 8.5 && e.attackCooldown <= 0) {
      e.phase = (e.phase + 1) % 3
      e.telegraph = 0.35
      e.attackCooldown = e.hp < e.maxHp * 0.5 ? 1.55 : 2.15
      const el = e.element ?? 'void'
      const shots = e.phase === 0 ? 8 : e.phase === 1 ? 5 : 3
      const baseA = Math.atan2(dy, dx)
      for (let s = 0; s < shots; s++) {
        const a = e.phase === 0 ? (Math.PI * 2 * s) / shots : baseA + (s - (shots - 1) / 2) * 0.24
        spawnProjectile(state, {
          fromPlayer: false,
          x: e.x, y: e.y,
          vx: Math.cos(a) * (e.phase === 2 ? 5.6 : 4.2),
          vy: Math.sin(a) * (e.phase === 2 ? 5.6 : 4.2),
          life: 2.0,
          dmg: Math.max(7, e.stats.attack * 0.55),
          element: el,
          color: ELEMENT_COLORS[el],
          radius: 0.24,
          bounces: 0, pierce: 0, homing: false, kind: 'orb', knockback: 1,
        })
      }
      state.pendingSounds.shot = el
    } else if ((e.kind === 'cultist' || e.kind === 'turret' || e.affix === 'mortar') && dist < 7.5 && e.attackCooldown <= 0) {
      e.attackCooldown = e.kind === 'turret' ? 1.9 : 2.3
      const a = Math.atan2(dy, dx)
      const el = e.element ?? 'incendiary'
      spawnProjectile(state, {
        fromPlayer: false,
        x: e.x, y: e.y,
        vx: Math.cos(a) * 4.4,
        vy: Math.sin(a) * 4.4,
        life: 1.9,
        dmg: Math.max(5, e.stats.destruction * 0.45),
        element: el,
        color: ELEMENT_COLORS[el],
        radius: 0.2,
        bounces: 0, pierce: 0, homing: false, kind: 'bolt', knockback: 1,
      })
    }

    // Contact melee hit
    if (dist < (e.boss ? 0.85 : 0.62) && state.invulnTimer <= 0) {
      hurtPlayer(state, Math.max(5, e.stats.attack * 0.55))
      if (e.affix === 'vampiric') e.hp = Math.min(e.maxHp, e.hp + 4)
    }
  }
}

function updateJuice(state: DreamState, dt: number): void {
  for (let i = state.slashes.length - 1; i >= 0; i--) {
    state.slashes[i]!.life -= dt
    if (state.slashes[i]!.life <= 0) state.slashes.splice(i, 1)
  }
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i]!
    p.x += p.vx * dt; p.y += p.vy * dt
    p.vx *= 0.92; p.vy *= 0.92
    p.life -= dt
    if (p.life <= 0) state.particles.splice(i, 1)
  }
  for (let i = state.texts.length - 1; i >= 0; i--) {
    const t = state.texts[i]!
    t.y += t.vy * dt; t.vy *= 0.94
    t.life -= dt
    if (t.life <= 0) state.texts.splice(i, 1)
  }
  for (let i = state.bolts.length - 1; i >= 0; i--) {
    state.bolts[i]!.life -= dt
    if (state.bolts[i]!.life <= 0) state.bolts.splice(i, 1)
  }
  for (let i = state.ghosts.length - 1; i >= 0; i--) {
    state.ghosts[i]!.life -= dt
    if (state.ghosts[i]!.life <= 0) state.ghosts.splice(i, 1)
  }
}

export function getQuestProgress(state: DreamState, qId: string): number {
  const q = state.questline.quests.find((item) => item.id === qId)
  if (!q) return 0
  if (q.kind === 'smash_pots') return state.potsSmashed
  if (q.kind === 'slay_foes') return state.kills
  if (q.kind === 'open_chests') return state.chestsOpenedCount
  if (q.kind === 'dungeon_boss') return state.clearedDungeonIds.has(`w${state.worldTier}-d${q.dungeonIndex ?? 0}`) ? 1 : 0
  if (q.kind === 'clear_dungeons') return state.clearedDungeonIds.size
  return 0
}

function checkQuestCompletions(state: DreamState, readOnly: boolean): void {
  if (readOnly) return
  for (const q of state.questline.quests) {
    if (state.completedQuestIds.has(q.id)) continue
    if (getQuestProgress(state, q.id) >= q.target) {
      state.completedQuestIds.add(q.id)
      state.gold += q.rewardGold
      awardXp(state, q.rewardXp)
      const rng = makeRng(hashInt(state.seed, state.worldTier, q.rewardXp))
      const slot = SLOT_ORDER[Math.floor(rng() * 4)] === 'pendant' ? 'sword' : SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!
      const drop = generateItem(`quest-${q.id}`, slot, Math.max(state.level, state.worldTier + 1), rng, q.rewardRarity, { luckTier: state.worldTier })
      state.drops.push({ id: `qd-${state.nextProjId++}`, zoneId: currentZoneId(state), x: state.px, y: state.py - 0.5, kind: 'item', item: drop, life: 120, bobPhase: 0 })
      state.pendingSounds.lootDrop = q.rewardRarity
      addText(state, state.px, state.py - 1.1, `QUEST: ${q.title}!`, '#facc15', true)
      state.banner = `Quest complete: ${q.title}! +${q.rewardXp} XP +${q.rewardGold}g + ${q.rewardRarity.toUpperCase()} drop!`
    }
  }
}

// ---------------------------------------------------------------------------
// House Shops (Forge, Alchemist, Gambler)
// ---------------------------------------------------------------------------

export function buyShopAction(state: DreamState, action: 'upgrade_a' | 'reroll_b' | 'potion' | 'bombs' | 'gamble'): { ok: boolean; message: string } {
  if (action === 'upgrade_a') {
    const cost = 30 + state.slotA.level * 15
    if (state.gold < cost) return { ok: false, message: `Need ${cost}g to upgrade Slot A.` }
    state.gold -= cost
    const rng = makeRng(Date.now() + state.kills)
    const next = generateItem(`${state.slotA.id}+`, state.slotA.slot, state.slotA.level + 1, rng, state.slotA.rarity, {
      kind: state.slotA.kind, element: state.slotA.element, manufacturer: state.slotA.manufacturer, affix: state.slotA.affix,
    })
    next.name = `${state.slotA.name.replace(/ \+\d+$/, '')} +${next.level}`
    state.slotA = next
    state.pendingSounds.key = true
    return { ok: true, message: `Forged ${next.name}!` }
  }
  if (action === 'reroll_b') {
    const cost = 25
    if (state.gold < cost) return { ok: false, message: `Need ${cost}g to reroll Slot B.` }
    state.gold -= cost
    const rng = makeRng(Date.now() + state.gold * 17)
    const affix = AFFIXES[Math.floor(rng() * AFFIXES.length)]!
    const next = generateItem(`${state.slotB.id}-r`, state.slotB.slot, Math.max(state.slotB.level, state.level), rng, rollRarity(rng, state.worldTier + 1), {
      kind: state.slotB.kind, affix,
    })
    state.slotB = next
    state.pendingSounds.lootDrop = next.rarity
    return { ok: true, message: `Rerolled B → ${next.name}!` }
  }
  if (action === 'potion') {
    if (state.gold < 15) return { ok: false, message: 'Need 15g for a Health Potion.' }
    state.gold -= 15; state.potions++; state.pendingSounds.pickup = true
    return { ok: true, message: 'Bought 1 Health Potion (+55% HP, press P).' }
  }
  if (action === 'bombs') {
    if (state.gold < 15) return { ok: false, message: 'Need 15g for 4 Bombs.' }
    state.gold -= 15; state.bombs += 4; state.pendingSounds.pickup = true
    return { ok: true, message: 'Bought +4 Bombs (equip Bomb Pouch or throw with B)!' }
  }
  if (state.gold < 40) return { ok: false, message: 'Need 40g to spin the Mystery Chest.' }
  state.gold -= 40
  const rng = makeRng(Date.now() + state.kills * 31)
  if (rng() < 0.22 && state.activeZone) {
    const mimic = makeEnemyEntity(`gamble-m-${state.nextProjId++}`, `gamble-${state.nextProjId}`, 'mimic', state.px + 1.1, state.py, state.level + 1, 0, rng)
    state.zoneEnemies.push(mimic)
    state.pendingSounds.hurt = true
    return { ok: true, message: 'IT WAS A MIMIC! Smash it for loot!' }
  }
  const slot = SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!
  const drop = generateItem(`gamble-${Date.now()}`, slot, Math.max(state.level, state.worldTier), rng, rollRarity(rng, state.worldTier + 2), { luckTier: state.worldTier + 2 })
  state.mode = 'loot'
  state.pendingLoot = { item: drop, sourceName: 'Mystery Chest', xpGained: 10, leveledUp: awardXp(state, 10) }
  state.pendingSounds.lootDrop = drop.rarity
  return { ok: true, message: `Won ${drop.name}!` }
}

// ---------------------------------------------------------------------------
// Loot Equip / Swap / Salvage / Respawn
// ---------------------------------------------------------------------------

export function equipToSlotAB(state: DreamState, item: Item, target: 'A' | 'B'): void {
  const prev = target === 'A' ? state.slotA : state.slotB
  if (target === 'A') state.slotA = item
  else state.slotB = item
  state.bag = state.bag.filter((b) => b.id !== item.id)
  if (!state.bag.some((b) => b.id === prev.id)) state.bag.unshift(prev)
  state.pendingSounds.pickup = true
  state.banner = `Equipped ${item.name} to Slot ${target}!`
}

export function resolveLoot(state: DreamState, takeItem: boolean, targetAB?: 'A' | 'B'): void {
  if (state.mode !== 'loot' || !state.pendingLoot) return
  const { item, groundDropId } = state.pendingLoot
  if (groundDropId) state.drops = state.drops.filter((d) => d.id !== groundDropId)

  if (takeItem) {
    if (targetAB) {
      equipToSlotAB(state, item, targetAB)
    } else {
      state.equipped[item.slot] = item
      if (isEquippableAB(item) && !state.bag.some((b) => b.id === item.id)) {
        state.bag.unshift(item)
      }
      const oldMax = state.maxHp
      state.stats = computeStats(state.heroClass, state.level, state.equipped)
      state.maxHp = state.stats.health
      state.hp = Math.min(state.maxHp, state.hp + Math.max(0, state.maxHp - oldMax))
      state.banner = `Equipped ${item.name}!`
    }
  } else {
    const bonusXp = 12 + item.level * 5
    const bonusGold = 8 + item.level * 4
    state.gold += bonusGold
    const leveled = awardXp(state, bonusXp)
    state.banner = `Salvaged for +${bonusXp} XP & +${bonusGold}g${leveled ? ' · LEVEL UP!' : ''}`
  }
  state.pendingLoot = null
  state.mode = 'explore'
}

export function respawnAtVillage(state: DreamState): void {
  clearTransientCombat(state)
  state.activeZone = null
  state.zoneEnemies = []
  state.mode = 'explore'
  state.hp = state.maxHp
  state.playerX = 8
  state.playerY = 9
  state.px = 8.5
  state.py = 9.5
  state.invulnTimer = 1.5
  state.pendingSounds.heal = true
  state.banner = 'Respawned at Nepron Vale! Gear & World progress kept.'
}

export function switchHeroClass(state: DreamState, heroClass: HeroClass): void {
  if (state.heroClass === heroClass) return
  state.heroClass = heroClass
  state.stats = computeStats(heroClass, state.level, state.equipped)
  state.maxHp = state.stats.health
  state.hp = Math.min(state.maxHp, state.hp)
}

/** Legacy compatibility stub (turn-based modal removed in favor of real-time A/B combat). */
export function performCombatAction(
  state: DreamState,
  action: 'melee' | 'magic' | 'social' | 'run',
  rollValue?: number,
): void {
  const foe = state.activeEnemy
  if (!foe) return
  const rng = rollValue !== undefined ? () => rollValue : makeRng(Date.now())
  if (action === 'run') { state.mode = 'explore'; state.activeEnemy = null; return }
  const dmg = action === 'magic' ? state.stats.destruction : state.stats.attack
  damageEnemy(state, foe, dmg * (rng() < 0.2 ? 1.5 : 1), action === 'magic' ? 'void' : 'kinetic', undefined, 0, 0)
  if (!foe.alive) {
    state.activeEnemy = null
    state.mode = 'loot'
    state.pendingLoot = { item: foe.equipped.sword, sourceName: foe.name, xpGained: foe.xpReward, leveledUp: false }
  }
}

// ---------------------------------------------------------------------------
// Hero pose — front (down), side (left/right), AND back (up!) stride cycles!
// ---------------------------------------------------------------------------

export interface HeroPose {
  /** `side` frames face right; mirror them when `flip` is set. `back` faces up! */
  sheet: 'front' | 'side' | 'back'
  /** Index into atlas sheet: front 0–1, side 0 (A) · 1 (idle/passing) · 2 (B), back 0 (A) · 1 (idle/passing) · 2 (B). */
  frame: number
  flip: boolean
  walking: boolean
}

export const SIDE_STRIDE: readonly number[] = [0, 1, 2, 1]
export const SIDE_IDLE_FRAME = 1

export function isWalking(s: Pick<DreamState, 'animTick' | 'lastMoveTick'>): boolean {
  const age = s.animTick - s.lastMoveTick
  return age >= 0 && age < WALK_HOLD_TICKS
}

export function heroPose(s: Pick<DreamState, 'heading' | 'facing' | 'walkStep' | 'animTick' | 'lastMoveTick'>): HeroPose {
  const walking = isWalking(s)
  if (s.heading === 'left' || s.heading === 'right') {
    const late = s.animTick - s.lastMoveTick >= WALK_HOLD_TICKS / 2 ? 1 : 0
    const frame = walking ? SIDE_STRIDE[(Math.abs(s.walkStep - 1) % 2) * 2 + late]! : SIDE_IDLE_FRAME
    return { sheet: 'side', frame, flip: s.heading === 'left', walking }
  }
  if (s.heading === 'up') {
    const late = s.animTick - s.lastMoveTick >= WALK_HOLD_TICKS / 2 ? 1 : 0
    const frame = walking ? SIDE_STRIDE[(Math.abs(s.walkStep - 1) % 2) * 2 + late]! : SIDE_IDLE_FRAME
    return { sheet: 'back', frame, flip: false, walking }
  }
  const frame = walking ? s.walkStep % 2 : Math.floor(s.animTick / 26) % 2
  return { sheet: 'front', frame, flip: false, walking }
}
