export type HeroClass = 'saiyan' | 'alien'
export type GameMode = 'explore' | 'combat' | 'loot' | 'victory' | 'defeat'
export type TileKind = 'grass' | 'path' | 'water' | 'tree' | 'ruin' | 'shrine' | 'portal'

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
  pendant: 'Pendant',
  bracers: 'Bracers',
  lockpick: 'Lockpick',
  spoon: 'Spoon',
  sword: 'Sword',
  staff: 'Staff',
  helmet: 'Helmet',
  chestplate: 'Chestplate',
  ring: 'Ring',
  boots: 'Boots',
}

export const STAT_LABELS: Record<StatKey, string> = {
  speech: 'Speech',
  stealth: 'Stealth',
  lockpick: 'Lockpick',
  alchemy: 'Alchemy',
  attack: 'Attack',
  destruction: 'Magic',
  health: 'Health',
  defense: 'Defense',
  fortune: 'Fortune',
  speed: 'Speed',
}

export const STAT_KEYS: StatKey[] = [
  'speech', 'stealth', 'lockpick', 'alchemy',
  'attack', 'destruction', 'health', 'defense', 'fortune', 'speed',
]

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
  alive: boolean
}

export interface Chest {
  id: string
  x: number
  y: number
  opened: boolean
  item: Item
}

export interface Villager {
  id: string
  name: string
  x: number
  y: number
  freed: boolean
  line: string
}

export interface DimensionTheme {
  id: number
  name: string
  sky: string
  grassA: string
  grassB: string
  path: string
  water: string
  tree: string
  treeTop: string
  ruin: string
}

export const DIMENSIONS: DimensionTheme[] = [
  { id: 1, name: 'Nepron Fields', sky: '#0f172a', grassA: '#2d5a3d', grassB: '#264d34', path: '#8f754d', water: '#1d4f7a', tree: '#173826', treeTop: '#3e7c4d', ruin: '#64748b' },
  { id: 2, name: 'Ember Mire', sky: '#1a1114', grassA: '#4a312c', grassB: '#3d2824', path: '#7a5943', water: '#9a3412', tree: '#2b1917', treeTop: '#7f3328', ruin: '#78716c' },
  { id: 3, name: 'Frost Citadel', sky: '#0d1829', grassA: '#35506d', grassB: '#2d455e', path: '#94a3b8', water: '#0c4a6e', tree: '#1e3a5f', treeTop: '#7dd3fc', ruin: '#cbd5e1' },
  { id: 4, name: 'Dream Core', sky: '#120a24', grassA: '#3b2667', grassB: '#301d57', path: '#a78bfa', water: '#581c87', tree: '#1e1038', treeTop: '#c084fc', ruin: '#e2e8f0' },
]

export const MAP_W = 16
export const MAP_H = 11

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

export interface DreamState {
  mode: GameMode
  heroClass: HeroClass
  dimension: number
  width: number
  height: number
  tiles: TileKind[][]
  playerX: number
  playerY: number
  facing: 'left' | 'right'
  level: number
  xp: number
  xpToNext: number
  hp: number
  maxHp: number
  kills: number
  villagersFreed: number
  equipped: Record<SlotKey, Item>
  stats: ActorStats
  enemies: Enemy[]
  chests: Chest[]
  villagers: Villager[]
  activeEnemyId: string | null
  pendingLoot: PendingLoot | null
  combatLog: LogEntry[]
  banner: string
  shrineUsed: boolean
  animTick: number
  lastEffect: { kind: 'melee' | 'magic' | 'social' | 'enemy' | 'heal' | 'level'; seq: number } | null
  seed: number
}

const SLOT_PRIMARY_STAT: Record<SlotKey, StatKey> = {
  pendant: 'speech',
  bracers: 'stealth',
  lockpick: 'lockpick',
  spoon: 'alchemy',
  sword: 'attack',
  staff: 'destruction',
  helmet: 'health',
  chestplate: 'defense',
  ring: 'fortune',
  boots: 'speed',
}

let itemSeq = 1

function makeRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function generateItem(slot: SlotKey, level: number, rng: () => number, forceRarity?: Rarity): Item {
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
    id: `item-${itemSeq++}`,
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
    attack: (heroClass === 'saiyan' ? 8 : 5) + level * 2,
    destruction: (heroClass === 'alien' ? 9 : 4) + level * 2,
    health: 36 + level * 10,
    defense: (heroClass === 'saiyan' ? 6 : 3) + level,
    fortune: 4 + level,
    speed: (heroClass === 'alien' ? 9 : 5) + level,
  }
  for (const slot of SLOT_ORDER) {
    const it = equipped[slot]
    for (const k of STAT_KEYS) {
      base[k] += it.stats[k] ?? 0
    }
  }
  return base
}

function makeStarterGear(level: number, heroClass: HeroClass, rng: () => number): Record<SlotKey, Item> {
  const gear = {} as Record<SlotKey, Item>
  for (const slot of SLOT_ORDER) {
    const force: Rarity | undefined =
      (heroClass === 'saiyan' && slot === 'sword') || (heroClass === 'alien' && slot === 'staff')
        ? 'uncommon'
        : 'common'
    gear[slot] = generateItem(slot, level, rng, force)
  }
  return gear
}

const ENEMY_NAMES: Record<EnemyKind, string[]> = {
  slime: ['Dream Slime', 'Brimstone Jelly', 'Frost Blob'],
  bandit: ['Rift Bandit', 'Shade Rogue', 'Ash Cutthroat'],
  cultist: ['Void Cultist', 'Star Weaver', 'Echo Mage'],
  knight: ['Iron Guard', 'Gloom Knight', 'Rime Paladin'],
  warden: ['Nepron Warden', 'Ember Sovereign', 'Frost Archon', 'Dream Core'],
}

function makeEnemy(kind: EnemyKind, x: number, y: number, dimension: number, idx: number, rng: () => number, boss = false): Enemy {
  const lv = boss ? dimension * 2 + 1 : Math.max(1, dimension * 2 - 1 + (idx % 2))
  const eq = makeStarterGear(lv, kind === 'cultist' ? 'alien' : 'saiyan', rng)
  const rawStats = computeStats(kind === 'cultist' ? 'alien' : 'saiyan', lv, eq)
  const hpMult = boss ? 1.55 : kind === 'slime' ? 0.68 : kind === 'knight' ? 1.05 : 0.82
  const maxHp = Math.max(18, Math.round((rawStats.health * 0.72) * hpMult))
  const names = ENEMY_NAMES[kind]
  const name = boss ? names[Math.min(names.length - 1, dimension - 1)]! : names[Math.min(names.length - 1, Math.max(0, dimension - 1))]!
  return {
    id: `enemy-${dimension}-${idx}-${boss ? 'b' : 'm'}`,
    name,
    kind,
    x,
    y,
    level: lv,
    hp: maxHp,
    maxHp,
    boss,
    stats: rawStats,
    equipped: eq,
    xpReward: boss ? 75 + dimension * 25 : 28 + lv * 10,
    alive: true,
  }
}

export function generateDimension(dimension: number, seed: number): {
  tiles: TileKind[][]
  enemies: Enemy[]
  chests: Chest[]
  villagers: Villager[]
  startX: number
  startY: number
} {
  const rng = makeRng(seed + dimension * 997)
  const tiles: TileKind[][] = Array.from({ length: MAP_H }, (_, y) =>
    Array.from({ length: MAP_W }, (_, x) => {
      if (x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) return 'tree'
      return 'grass'
    }),
  )

  // Carve winding stone path from spawn (2,5) to portal (13,5)
  let py = 5
  for (let x = 2; x <= MAP_W - 3; x++) {
    tiles[py]![x] = 'path'
    if (x % 3 === 0 && py > 2 && py < MAP_H - 3) {
      const nextY = py + (rng() > 0.5 ? 1 : -1)
      tiles[nextY]![x] = 'path'
      py = nextY
    }
  }
  tiles[5]![2] = 'path'
  tiles[5]![MAP_W - 3] = 'portal'

  // Scatter lakes, ruins, and trees away from start & portal
  for (let y = 1; y < MAP_H - 1; y++) {
    for (let x = 1; x < MAP_W - 1; x++) {
      if (tiles[y]![x] !== 'grass') continue
      const nearSpawn = Math.abs(x - 2) <= 2 && Math.abs(y - 5) <= 2
      const nearPortal = Math.abs(x - (MAP_W - 3)) <= 2 && Math.abs(y - 5) <= 2
      if (nearSpawn || nearPortal) continue
      const r = rng()
      if (r < 0.08) tiles[y]![x] = 'water'
      else if (r < 0.17) tiles[y]![x] = 'tree'
      else if (r < 0.21) tiles[y]![x] = 'ruin'
    }
  }

  // Healing Shrine
  tiles[2]![4] = 'shrine'
  tiles[3]![4] = 'path'
  tiles[4]![4] = 'path'

  const openCells: Array<[number, number]> = []
  for (let y = 1; y < MAP_H - 1; y++) {
    for (let x = 3; x < MAP_W - 2; x++) {
      const t = tiles[y]![x]!
      if ((t === 'grass' || t === 'path') && !(x === 2 && y === 5) && !(x === MAP_W - 3 && y === 5) && !(x === 4 && y === 2)) {
        openCells.push([x, y])
      }
    }
  }
  // Shuffle deterministically
  for (let i = openCells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = openCells[i]!
    openCells[i] = openCells[j]!
    openCells[j] = tmp
  }

  const enemies: Enemy[] = []
  const kinds: EnemyKind[] = dimension === 1
    ? ['slime', 'bandit', 'cultist', 'slime', 'bandit']
    : dimension === 2
      ? ['bandit', 'cultist', 'knight', 'slime', 'bandit']
      : ['cultist', 'knight', 'bandit', 'knight', 'cultist']

  for (let i = 0; i < kinds.length && i < openCells.length; i++) {
    const [ex, ey] = openCells[i]!
    enemies.push(makeEnemy(kinds[i]!, ex, ey, dimension, i, rng, false))
  }
  // Guard the Dream Portal with the Dimension Boss!
  tiles[5]![MAP_W - 4] = 'path'
  enemies.push(makeEnemy('warden', MAP_W - 4, 5, dimension, 99, rng, true))

  const chests: Chest[] = []
  for (let i = 0; i < 2; i++) {
    const cell = openCells[kinds.length + i]
    if (!cell) break
    const slot = SLOT_ORDER[Math.floor(rng() * SLOT_ORDER.length)]!
    chests.push({
      id: `chest-${dimension}-${i}`,
      x: cell[0],
      y: cell[1],
      opened: false,
      item: generateItem(slot, dimension * 2, rng, i === 0 ? 'uncommon' : 'rare'),
    })
  }

  const villagerNames = ['Mira', 'Toren', 'Lina', 'Oren']
  const vCell = openCells[kinds.length + 3] ?? [6, 2]
  const villagers: Villager[] = [{
    id: `villager-${dimension}`,
    name: villagerNames[(dimension - 1) % villagerNames.length]!,
    x: vCell[0],
    y: vCell[1],
    freed: false,
    line: 'Thank you for breaking the dream seal! Take this blessing.',
  }]

  return { tiles, enemies, chests, villagers, startX: 2, startY: 5 }
}

export function createInitialState(heroClass: HeroClass = 'saiyan', seed = 20150126): DreamState {
  const rng = makeRng(seed)
  const equipped = makeStarterGear(1, heroClass, rng)
  const stats = computeStats(heroClass, 1, equipped)
  const world = generateDimension(1, seed)
  return {
    mode: 'explore',
    heroClass,
    dimension: 1,
    width: MAP_W,
    height: MAP_H,
    tiles: world.tiles,
    playerX: world.startX,
    playerY: world.startY,
    facing: 'right',
    level: 1,
    xp: 0,
    xpToNext: 60,
    hp: stats.health,
    maxHp: stats.health,
    kills: 0,
    villagersFreed: 0,
    equipped,
    stats,
    enemies: world.enemies,
    chests: world.chests,
    villagers: world.villagers,
    activeEnemyId: null,
    pendingLoot: null,
    combatLog: [{ text: 'Defeat the Nepron Warden to open the Dream Portal.', tone: 'info' }],
    banner: 'Defeat the Warden to unseal the portal.',
    shrineUsed: false,
    animTick: 0,
    lastEffect: null,
    seed,
  }
}

export function isPassable(tile: TileKind): boolean {
  return tile !== 'water' && tile !== 'tree' && tile !== 'ruin'
}

export function getActiveEnemy(state: DreamState): Enemy | null {
  if (!state.activeEnemyId) return null
  return state.enemies.find((e) => e.id === state.activeEnemyId && e.alive) ?? null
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

function bumpEffect(state: DreamState, kind: 'melee' | 'magic' | 'social' | 'enemy' | 'heal' | 'level'): void {
  state.lastEffect = { kind, seq: (state.lastEffect?.seq ?? 0) + 1 }
}

export function movePlayer(state: DreamState, dx: number, dy: number): { moved: boolean; event: string } {
  if (state.mode !== 'explore') return { moved: false, event: 'busy' }
  if (dx < 0) state.facing = 'left'
  if (dx > 0) state.facing = 'right'
  const nx = state.playerX + dx
  const ny = state.playerY + dy
  if (nx < 0 || ny < 0 || nx >= state.width || ny >= state.height) return { moved: false, event: 'edge' }
  const tile = state.tiles[ny]![nx]!
  if (!isPassable(tile)) return { moved: false, event: 'blocked' }

  // Check enemy encounter
  const foe = state.enemies.find((e) => e.alive && e.x === nx && e.y === ny)
  if (foe) {
    state.mode = 'combat'
    state.activeEnemyId = foe.id
    state.combatLog = [{ text: `${foe.name} (Lv.${foe.level}) blocks your path!`, tone: 'info' }]
    return { moved: false, event: 'combat' }
  }

  state.playerX = nx
  state.playerY = ny

  // Check chest
  const chest = state.chests.find((c) => !c.opened && c.x === nx && c.y === ny)
  if (chest) {
    chest.opened = true
    state.mode = 'loot'
    state.pendingLoot = { item: chest.item, sourceName: 'Dream Chest', xpGained: 15, leveledUp: awardXp(state, 15) }
    state.banner = `Found ${chest.item.name}!`
    bumpEffect(state, 'heal')
    return { moved: true, event: 'loot' }
  }

  // Check villager
  const villager = state.villagers.find((v) => !v.freed && v.x === nx && v.y === ny)
  if (villager) {
    villager.freed = true
    state.villagersFreed++
    state.hp = Math.min(state.maxHp, state.hp + Math.round(state.maxHp * 0.4))
    const leveled = awardXp(state, 35)
    state.banner = `${villager.name} freed! +35 XP${leveled ? ' · LEVEL UP!' : ''}`
    bumpEffect(state, leveled ? 'level' : 'heal')
    return { moved: true, event: 'villager' }
  }

  // Healing shrine
  if (tile === 'shrine' && !state.shrineUsed) {
    state.shrineUsed = true
    state.hp = state.maxHp
    state.banner = 'Shrine restored full HP!'
    bumpEffect(state, 'heal')
    return { moved: true, event: 'shrine' }
  }

  // Portal to next dimension
  if (tile === 'portal') {
    const bossAlive = state.enemies.some((e) => e.boss && e.alive)
    if (bossAlive) {
      state.banner = 'Defeat the Warden to unseal the portal!'
      return { moved: true, event: 'portal-locked' }
    }
    if (state.dimension >= DIMENSIONS.length) {
      state.mode = 'victory'
      state.banner = 'All dream dimensions freed!'
      bumpEffect(state, 'level')
      return { moved: true, event: 'victory' }
    }
    state.dimension++
    const next = generateDimension(state.dimension, state.seed)
    state.tiles = next.tiles
    state.enemies = next.enemies
    state.chests = next.chests
    state.villagers = next.villagers
    state.playerX = next.startX
    state.playerY = next.startY
    state.shrineUsed = false
    state.hp = Math.min(state.maxHp, state.hp + Math.round(state.maxHp * 0.5))
    const theme = DIMENSIONS[state.dimension - 1]!
    state.banner = `Entered ${theme.name}!`
    bumpEffect(state, 'level')
    return { moved: true, event: 'next-dimension' }
  }

  return { moved: true, event: 'step' }
}

function finishEnemyVictory(state: DreamState, foe: Enemy, method: string): void {
  foe.alive = false
  state.kills++
  state.activeEnemyId = null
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
  bumpEffect(state, leveledUp ? 'level' : 'melee')
}

function enemyCounterattack(state: DreamState, foe: Enemy, rng: () => number): void {
  const usesMagic = foe.stats.destruction > foe.stats.attack
  const raw = usesMagic ? foe.stats.destruction * 0.62 : foe.stats.attack * 0.72
  const mitigated = usesMagic ? raw : Math.max(2, raw - state.stats.defense * 0.35)
  const variance = 0.85 + rng() * 0.3
  const dmg = Math.max(2, Math.round(mitigated * variance))
  state.hp = Math.max(0, state.hp - dmg)
  state.combatLog.push({ text: `${foe.name} hits back for ${dmg}.`, tone: 'bad' })
  bumpEffect(state, 'enemy')
  if (state.hp <= 0) {
    state.mode = 'defeat'
    state.activeEnemyId = null
    state.banner = 'Fallen in the dream realm.'
  }
}

export function performCombatAction(
  state: DreamState,
  action: 'melee' | 'magic' | 'social' | 'run',
  rollValue?: number,
): void {
  const foe = getActiveEnemy(state)
  if (!foe || state.mode !== 'combat') return
  const rng = rollValue !== undefined ? () => rollValue : makeRng(Date.now() + state.animTick + state.kills * 71)

  if (action === 'run') {
    const chance = Math.min(0.92, Math.max(0.35, 0.48 + (state.stats.speed - foe.stats.speed) * 0.04))
    if (rng() <= chance) {
      state.mode = 'explore'
      state.activeEnemyId = null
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
    const base = Math.max(4, state.stats.attack - foe.stats.defense * 0.32)
    const dmg = Math.max(4, Math.round(base * (isCrit ? 1.65 : 1.0) * (0.9 + rng() * 0.2)))
    foe.hp = Math.max(0, foe.hp - dmg)
    state.combatLog.push({ text: `${isCrit ? 'CRIT! ' : ''}Melee strikes for ${dmg}.`, tone: isCrit ? 'gold' : 'good' })
    bumpEffect(state, 'melee')
    if (foe.hp <= 0) {
      finishEnemyVictory(state, foe, 'Blade')
      return
    }
    enemyCounterattack(state, foe, rng)
    return
  }

  if (action === 'magic') {
    const dmg = Math.max(5, Math.round(state.stats.destruction * 0.92 * (0.9 + rng() * 0.25)))
    foe.hp = Math.max(0, foe.hp - dmg)
    state.combatLog.push({ text: `Arcane blast burns for ${dmg} (ignores armor).`, tone: 'good' })
    bumpEffect(state, 'magic')
    if (foe.hp <= 0) {
      finishEnemyVictory(state, foe, 'Magic')
      return
    }
    enemyCounterattack(state, foe, rng)
    return
  }

  // Social check honoring Character.social() — Speech / Stealth / Alchemy!
  const socialScore = state.stats.speech + state.stats.stealth + state.stats.alchemy
  const threshold = Math.min(0.85, Math.max(0.28, 0.3 + socialScore * 0.018 - foe.level * 0.04))
  if (rng() <= threshold) {
    const heal = Math.round(state.maxHp * 0.2)
    state.hp = Math.min(state.maxHp, state.hp + heal)
    state.combatLog.push({ text: `Outsmarted ${foe.name}! +${heal} HP.`, tone: 'gold' })
    bumpEffect(state, 'social')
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
