/** Houses, secret cellars, Mayhem mutators & 8-Dungeon Zelda generator (pure, deterministic).
 *
 * Every dungeon is a multi-room lock-and-key graph (BFS-verified so the Small Key is
 * always reachable BEFORE the Locked Gate, and the Boss Chamber is reachable WITH it).
 */

import type { BiomeId } from './engine'

export type DungeonThemeId =
  | 'moss' | 'ember' | 'frost' | 'dream' | 'sewer' | 'clockwork' | 'catacomb' | 'abyss'

export interface DungeonTheme {
  id: DungeonThemeId
  name: string
  biome: BiomeId
  floorColor: string
  floorAlt: string
  wallColor: string
  wallTop: string
  accent: string
  bossName: string
}

export const DUNGEON_THEMES: readonly DungeonTheme[] = [
  { id: 'moss', name: 'Moss Crypt', biome: 'meadow', floorColor: '#2d3b2e', floorAlt: '#364838', wallColor: '#1f2b20', wallTop: '#4f6d52', accent: '#4ade80', bossName: 'Elder Rootjaw' },
  { id: 'ember', name: 'Ember Foundry', biome: 'ember', floorColor: '#3b2622', floorAlt: '#472f29', wallColor: '#241512', wallTop: '#8c3f2e', accent: '#fb923c', bossName: 'Cinder Colossus' },
  { id: 'frost', name: 'Frost Prism', biome: 'frost', floorColor: '#223548', floorAlt: '#2b4259', wallColor: '#14202d', wallTop: '#5687ad', accent: '#67e8f9', bossName: 'Glacier Queen' },
  { id: 'dream', name: 'Mirror Vault', biome: 'dream', floorColor: '#2e2249', floorAlt: '#3a2b5c', wallColor: '#1a122b', wallTop: '#7650b5', accent: '#e879f9', bossName: 'Echo Sovereign' },
  { id: 'sewer', name: 'Flooded Cistern', biome: 'meadow', floorColor: '#26393b', floorAlt: '#30474a', wallColor: '#152224', wallTop: '#467073', accent: '#38bdf8', bossName: 'Bile Leviathan' },
  { id: 'clockwork', name: 'Clockwork Spire', biome: 'ember', floorColor: '#383024', floorAlt: '#453b2c', wallColor: '#211b14', wallTop: '#9c7d41', accent: '#facc15', bossName: 'Chrono Warden' },
  { id: 'catacomb', name: 'Bone Catacomb', biome: 'frost', floorColor: '#2f2d38', floorAlt: '#3b3847', wallColor: '#1b1a21', wallTop: '#716d82', accent: '#cbd5e1', bossName: 'Lich Accountant' },
  { id: 'abyss', name: 'Abyssal Core', biome: 'dream', floorColor: '#1e162e', floorAlt: '#281d3d', wallColor: '#0f0a17', wallTop: '#6b21a8', accent: '#f472b6', bossName: 'Rift Devourer' },
]

export type MutatorId =
  | 'pinball' | 'blood_moon' | 'glass_cannon' | 'loot_frenzy'
  | 'chain_storms' | 'turbo_foes' | 'heavy_hits' | 'treasure_rain'

export interface WorldMutator {
  id: MutatorId
  name: string
  desc: string
}

export const WORLD_MUTATORS: readonly WorldMutator[] = [
  { id: 'pinball', name: 'Pinball Physics', desc: 'Projectiles bounce +2× and knockback doubles.' },
  { id: 'blood_moon', name: 'Blood Moon', desc: 'Enemies hit harder, +100% Legendary/Mythic drop luck.' },
  { id: 'glass_cannon', name: 'Glass Cannon', desc: 'Everyone deals 1.75× damage (including you).' },
  { id: 'loot_frenzy', name: 'Loot Frenzy', desc: 'Extra Loot Goblins & double gold from breakables.' },
  { id: 'chain_storms', name: 'Chain Storms', desc: 'Shock & elemental reactions deal +50% burst.' },
  { id: 'turbo_foes', name: 'Turbo Foes', desc: 'Enemies move 30% faster and drop extra XP.' },
  { id: 'heavy_hits', name: 'Heavy Hits', desc: 'Crits deal 2.4× damage and trigger bigger shakes.' },
  { id: 'treasure_rain', name: 'Treasure Rain', desc: 'Higher rarity rolls on chests and bosses.' },
]

export function rollWorldMutators(seed: number, worldTier: number): MutatorId[] {
  if (worldTier <= 1) return []
  const count = Math.min(3, Math.floor(worldTier / 2) + 1)
  const pool = WORLD_MUTATORS.map((m) => m.id)
  const chosen: MutatorId[] = []
  let s = (seed ^ Math.imul(worldTier, 0x9e3779b9)) >>> 0
  for (let i = 0; i < count && pool.length > 0; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    const idx = s % pool.length
    chosen.push(pool.splice(idx, 1)[0]!)
  }
  return chosen
}

export function hashInt(seed: number, a: number, b: number, c = 0): number {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(a + 0x1b873593, 0xc2b2ae35) ^ Math.imul(b + 0x27d4eb2f, 0x27d4eb2f) ^ Math.imul(c + 0x85ebca6b, 0x165667b1)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

export interface DungeonEntrance {
  id: string
  index: number
  theme: DungeonTheme
  wx: number
  wy: number
  name: string
}

/** Places 8 themed Dungeons in a clean Zelda ring around spawn village (8,8). */
export function getDungeonEntrances(seed: number, worldTier: number): DungeonEntrance[] {
  const out: DungeonEntrance[] = []
  const baseAngle = ((hashInt(seed, worldTier, 17) % 360) * Math.PI) / 180
  for (let i = 0; i < 8; i++) {
    const theme = DUNGEON_THEMES[(i + worldTier - 1) % DUNGEON_THEMES.length]!
    const angle = baseAngle + (i * Math.PI * 2) / 8 + (((hashInt(seed, worldTier, i * 13) % 100) / 100) - 0.5) * 0.25
    // Keep Vault I fairly close (17–21 tiles) so players discover their first dungeon fast!
    const dist = i === 0 ? 18 : 22 + (i % 3) * 8 + (hashInt(seed, worldTier, i * 29) % 5)
    const wx = Math.round(8 + Math.cos(angle) * dist)
    const wy = Math.round(8 + Math.sin(angle) * dist)
    out.push({
      id: `w${worldTier}-d${i}`,
      index: i,
      theme,
      wx,
      wy,
      name: `${theme.name} (${i + 1}/8)`,
    })
  }
  return out
}

/** Location of the World Rift Gate (opens once all 8 Vault Keys are claimed). */
export function getRiftGatePos(): { wx: number; wy: number } {
  return { wx: 8, wy: 5 }
}

export type HouseKind = 'cottage' | 'forge' | 'alchemist' | 'gambler' | 'cellar' | 'ambush'

export interface ZoneEnemySpawn {
  kind: 'slime' | 'bandit' | 'cultist' | 'knight' | 'bat' | 'turret' | 'mimic' | 'goblin' | 'warden'
  x: number
  y: number
  boss?: boolean
  name?: string
}

export interface ZoneChestSpawn {
  key: string
  x: number
  y: number
  rarity: 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic'
  isBoss?: boolean
}

export interface ZoneNpc {
  key: string
  name: string
  role: 'Elder' | 'Smith' | 'Healer' | 'Scout'
  x: number
  y: number
  greeting: string
  shop?: 'forge' | 'alchemist' | 'gambler'
}

export type ZoneTile =
  | 'floor_wood' | 'floor_stone' | 'wall_stone' | 'cracked_wall' | 'dungeon_gate'
  | 'stairs_down' | 'stairs_up' | 'door_mat' | 'rug' | 'bed' | 'forge_tile'
  | 'alchemy_tile' | 'pot' | 'pot_broken' | 'water' | 'brazier_lit' | 'brazier_off'
  | 'key_pedestal' | 'portal'

export interface ZoneMap {
  id: string
  kind: 'house' | 'cellar' | 'dungeon'
  houseKind?: HouseKind
  dungeonIndex?: number
  theme?: DungeonTheme
  title: string
  width: number
  height: number
  tiles: ZoneTile[][]
  spawnX: number
  spawnY: number
  returnX: number
  returnY: number
  keyPos?: { x: number; y: number }
  gatePos?: { x: number; y: number }
  bossPos?: { x: number; y: number }
  exitPos?: { x: number; y: number }
  trapdoorPos?: { x: number; y: number }
  enemies: ZoneEnemySpawn[]
  chests: ZoneChestSpawn[]
  npcs: ZoneNpc[]
  rooms?: Array<{ x: number; y: number; w: number; h: number; kind: string }>
}

const HOUSE_TITLES: Record<HouseKind, string> = {
  cottage: 'Cozy Cottage',
  forge: 'Blacksmith Forge',
  alchemist: 'Alchemist Lab',
  gambler: 'Lucky Vault Den',
  cellar: 'Cottage (Secret Cellar!)',
  ambush: 'Suspicious Cottage',
}

export function pickHouseKind(seed: number, worldTier: number, wx: number, wy: number): HouseKind {
  // Make the three starting Nepron Vale cottages showcase the best interiors right away!
  if (wx === 4 && wy === 4) return 'forge'
  if (wx === 12 && wy === 4) return 'alchemist'
  if (wx === 4 && wy === 12) return 'cellar'
  const r = hashInt(seed + worldTier * 31, wx, wy) % 100
  if (r < 28) return 'cottage'
  if (r < 48) return 'forge'
  if (r < 64) return 'alchemist'
  if (r < 76) return 'gambler'
  if (r < 90) return 'cellar'
  return 'ambush'
}

function makeGrid(w: number, h: number, fill: ZoneTile): ZoneTile[][] {
  return Array.from({ length: h }, () => Array.from({ length: w }, () => fill))
}

export function generateHouseInterior(
  seed: number,
  worldTier: number,
  doorWx: number,
  doorWy: number,
): ZoneMap {
  const houseKind = pickHouseKind(seed, worldTier, doorWx, doorWy)
  const w = 12
  const h = 10
  const tiles = makeGrid(w, h, houseKind === 'ambush' ? 'floor_stone' : 'floor_wood')
  for (let x = 0; x < w; x++) {
    tiles[0]![x] = 'wall_stone'
    tiles[h - 1]![x] = 'wall_stone'
  }
  for (let y = 0; y < h; y++) {
    tiles[y]![0] = 'wall_stone'
    tiles[y]![w - 1] = 'wall_stone'
  }
  // Exit doormat at bottom center
  tiles[h - 1]![5] = 'door_mat'
  tiles[h - 1]![6] = 'door_mat'
  // Cozy rug
  for (let y = 4; y <= 6; y++) for (let x = 4; x <= 7; x++) tiles[y]![x] = 'rug'
  // Corner braziers
  tiles[1]![1] = 'brazier_lit'
  tiles[1]![w - 2] = 'brazier_lit'
  // Breakable pots along walls
  tiles[1]![2] = 'pot'
  tiles[2]![1] = 'pot'
  tiles[1]![w - 3] = 'pot'
  tiles[h - 2]![1] = 'pot'
  tiles[h - 2]![w - 2] = 'pot'

  const enemies: ZoneEnemySpawn[] = []
  const chests: ZoneChestSpawn[] = []
  const npcs: ZoneNpc[] = []
  let trapdoorPos: { x: number; y: number } | undefined

  const baseId = `house-w${worldTier}-${doorWx}-${doorWy}`

  if (houseKind === 'cottage') {
    tiles[2]![9] = 'bed'
    tiles[3]![9] = 'bed'
    npcs.push({
      key: `${baseId}-npc`,
      name: 'Mira',
      role: 'Healer',
      x: 5,
      y: 3,
      greeting: 'Nap in the bed for full HP, or smash the pots — I won’t tell.',
    })
  } else if (houseKind === 'forge') {
    tiles[2]![5] = 'forge_tile'
    tiles[2]![6] = 'forge_tile'
    npcs.push({
      key: `${baseId}-smith`,
      name: 'Bram',
      role: 'Smith',
      x: 5,
      y: 3,
      greeting: 'Step up to upgrade your A/B gear or reroll its Borderlands chaos!',
      shop: 'forge',
    })
  } else if (houseKind === 'alchemist') {
    tiles[2]![5] = 'alchemy_tile'
    tiles[2]![6] = 'alchemy_tile'
    npcs.push({
      key: `${baseId}-alch`,
      name: 'Juno',
      role: 'Elder',
      x: 6,
      y: 3,
      greeting: 'Need potions, bombs, or a fresh weapon roll? Gold talks!',
      shop: 'alchemist',
    })
  } else if (houseKind === 'gambler') {
    tiles[2]![5] = 'brazier_lit'
    tiles[2]![6] = 'brazier_lit'
    npcs.push({
      key: `${baseId}-gambler`,
      name: 'Dax',
      role: 'Scout',
      x: 5,
      y: 3,
      greeting: 'Mystery box: 40g for a shot at Epic, Legendary, or a spicy Mimic!',
      shop: 'gambler',
    })
  } else if (houseKind === 'cellar') {
    tiles[2]![9] = 'stairs_down'
    trapdoorPos = { x: 9, y: 2 }
    tiles[2]![3] = 'bed'
    npcs.push({
      key: `${baseId}-cellar`,
      name: 'Toren',
      role: 'Scout',
      x: 4,
      y: 3,
      greeting: 'Psst… that trapdoor in the corner drops into a secret treasure cavern!',
    })
  } else {
    // Ambush house! Clear 2 foes + a mythic-leaning mimic/chest reward!
    enemies.push({ kind: 'bandit', x: 3, y: 3 }, { kind: 'mimic', x: 8, y: 3 })
    chests.push({ key: `${baseId}-chest`, x: 6, y: 2, rarity: 'epic' })
  }

  return {
    id: baseId,
    kind: 'house',
    houseKind,
    title: HOUSE_TITLES[houseKind],
    width: w,
    height: h,
    tiles,
    spawnX: 5.5,
    spawnY: h - 2.3,
    returnX: doorWx,
    returnY: doorWy + 1,
    trapdoorPos,
    enemies,
    chests,
    npcs,
  }
}

export function generateSecretCellar(
  seed: number,
  worldTier: number,
  doorWx: number,
  doorWy: number,
): ZoneMap {
  const w = 18
  const h = 14
  const tiles = makeGrid(w, h, 'wall_stone')
  // Carve two connected cavern rooms + a cracked secret alcove
  for (let y = 2; y <= 11; y++) for (let x = 2; x <= 7; x++) tiles[y]![x] = 'floor_stone'
  for (let y = 5; y <= 7; y++) for (let x = 7; x <= 10; x++) tiles[y]![x] = 'floor_stone'
  for (let y = 2; y <= 11; y++) for (let x = 10; x <= 15; x++) tiles[y]![x] = 'floor_stone'
  // Secret alcove above corridor strictly behind the cracked wall!
  for (let y = 1; y <= 4; y++) {
    tiles[y]![7] = 'wall_stone'
    tiles[y]![10] = 'wall_stone'
  }
  tiles[4]![8] = 'cracked_wall'
  tiles[4]![9] = 'cracked_wall'
  for (let y = 1; y <= 3; y++) for (let x = 8; x <= 9; x++) tiles[y]![x] = 'floor_stone'

  // Underground water pool + braziers + pots
  tiles[6]![4] = 'water'
  tiles[7]![4] = 'water'
  tiles[6]![5] = 'water'
  tiles[3]![3] = 'brazier_lit'
  tiles[3]![14] = 'brazier_lit'
  tiles[10]![14] = 'brazier_lit'
  tiles[10]![3] = 'pot'
  tiles[10]![4] = 'pot'
  tiles[2]![14] = 'pot'
  tiles[2]![13] = 'pot'
  tiles[10]![11] = 'pot'
  // Stairs back up
  tiles[2]![2] = 'stairs_up'

  const id = `cellar-w${worldTier}-${doorWx}-${doorWy}`
  const r = hashInt(seed, doorWx, doorWy)
  return {
    id,
    kind: 'cellar',
    title: 'Secret Under-Cavern',
    width: w,
    height: h,
    tiles,
    spawnX: 3.2,
    spawnY: 3.2,
    returnX: doorWx,
    returnY: doorWy + 1,
    enemies: [
      { kind: 'slime', x: 5.5, y: 8.5 },
      { kind: 'bat', x: 12.5, y: 4.5 },
      { kind: r % 3 === 0 ? 'goblin' : 'cultist', x: 13.5, y: 9.5 },
    ],
    chests: [
      { key: `${id}-main`, x: 14, y: 6, rarity: 'rare' },
      { key: `${id}-secret`, x: 8.5, y: 2, rarity: 'legendary' },
    ],
    npcs: [],
  }
}

/**
 * Generates one of the 8 themed lock-and-key Zelda Dungeons for a World.
 *
 * Layout (guaranteed connected & solvable by construction):
 *   5x1/3x2 room grid carved into a 42x30 tile canvas:
 *     - Room 0 (South Center): Entrance + stairs up back to Overworld
 *     - Room 1 (Center):       Combat Hub (braziers, water/lava, pots)
 *     - Room 2 (West):         Key Wing (guarded by elites — holds Small Key!)
 *     - Room 3 (East):         Gauntlet Wing (secret Cracked Wall hides Legendary Chest!)
 *     - Room 4 (North Center): Locked Gate → Vault Boss Chamber (Boss + Exit Portal!)
 */
export function generateDungeonFloor(seed: number, worldTier: number, dungeonIndex: number): ZoneMap {
  const entrance = getDungeonEntrances(seed, worldTier)[dungeonIndex]!
  const theme = entrance.theme
  const w = 42
  const h = 30
  const tiles = makeGrid(w, h, 'wall_stone')
  const id = `dungeon-w${worldTier}-d${dungeonIndex}`
  const variant = hashInt(seed + worldTier * 97, dungeonIndex, 7)

  const carve = (rx: number, ry: number, rw: number, rh: number, fill: ZoneTile = 'floor_stone') => {
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        if (y > 0 && y < h - 1 && x > 0 && x < w - 1) tiles[y]![x] = fill
      }
    }
  }

  // Rooms
  const ent = { x: 16, y: 21, w: 10, h: 7, kind: 'entrance' }
  const hub = { x: 15, y: 11, w: 12, h: 8, kind: 'hub' }
  const west = { x: 2, y: 11, w: 11, h: 8, kind: 'key' }
  const east = { x: 29, y: 11, w: 11, h: 8, kind: 'treasure' }
  const secret = { x: 32, y: 3, w: 6, h: 6, kind: 'secret' }
  const boss = { x: 15, y: 2, w: 12, h: 7, kind: 'boss' }
  const rooms = [ent, hub, west, east, secret, boss]

  for (const rm of rooms) carve(rm.x, rm.y, rm.w, rm.h)

  // Corridors connecting Entrance ↔ Hub ↔ West (Key) & East (Treasure)
  carve(20, 19, 2, 2) // ent -> hub
  carve(13, 14, 2, 2) // hub -> west
  carve(27, 14, 2, 2) // hub -> east
  // Locked Gate separating Hub ↔ Boss!
  carve(20, 9, 2, 2)
  tiles[10]![20] = 'dungeon_gate'
  tiles[10]![21] = 'dungeon_gate'
  // Cracked wall hiding the secret chamber north of East room!
  carve(34, 9, 2, 2)
  tiles[10]![34] = 'cracked_wall'
  tiles[10]![35] = 'cracked_wall'

  // Optional water/shock puddles in hub for elemental chain combos!
  if (variant % 2 === 0 || theme.id === 'sewer' || theme.id === 'frost') {
    tiles[13]![17] = 'water'
    tiles[14]![17] = 'water'
    tiles[13]![24] = 'water'
    tiles[14]![24] = 'water'
  }
  // Ambient braziers
  const braziers: Array<[number, number]> = [
    [17, 22], [24, 22], [16, 12], [25, 12], [3, 12], [38, 12], [16, 3], [25, 3],
  ]
  for (const [bx, by] of braziers) tiles[by]![bx] = 'brazier_lit'

  // Breakable pots for hearts/gold/bombs
  const pots: Array<[number, number]> = [
    [17, 26], [18, 26], [23, 26], [24, 26],
    [16, 18], [25, 18], [3, 18], [4, 18], [38, 18], [37, 18], [33, 4], [36, 4],
  ]
  for (const [px, py] of pots) tiles[py]![px] = 'pot'

  // Stairs up back to overworld
  tiles[26]![20] = 'stairs_up'
  // Key pedestal in West wing (ALWAYS reachable without gate!)
  tiles[15]![5] = 'key_pedestal'
  // Portal in Boss room (activates once boss defeated)
  tiles[3]![20] = 'portal'

  const enemyPool: Array<ZoneEnemySpawn['kind']> =
    theme.id === 'moss' ? ['slime', 'bat', 'bandit']
      : theme.id === 'ember' ? ['bandit', 'turret', 'knight']
        : theme.id === 'frost' ? ['slime', 'cultist', 'bat']
          : theme.id === 'dream' ? ['cultist', 'bat', 'turret']
            : ['knight', 'cultist', 'turret', 'bat']

  const pickEnemy = (k: number): ZoneEnemySpawn['kind'] => enemyPool[(variant + k) % enemyPool.length]!

  const enemies: ZoneEnemySpawn[] = [
    // Hub pack
    { kind: pickEnemy(0), x: 18.5, y: 14.5 },
    { kind: pickEnemy(1), x: 23.5, y: 14.5 },
    // West Key Wing
    { kind: pickEnemy(2), x: 7.5, y: 13.5 },
    { kind: pickEnemy(3), x: 7.5, y: 16.5 },
    { kind: 'knight', x: 5.5, y: 13.0 },
    // East Treasure Wing
    { kind: pickEnemy(4), x: 32.5, y: 14.5 },
    { kind: variant % 3 === 0 ? 'goblin' : pickEnemy(5), x: 36.5, y: 15.5 },
    { kind: 'turret', x: 34.5, y: 12.5 },
    // Vault Boss!
    { kind: 'warden', x: 20.5, y: 5.5, boss: true, name: theme.bossName },
  ]

  const chests: ZoneChestSpawn[] = [
    { key: `${id}-east`, x: 37, y: 13, rarity: dungeonIndex >= 5 ? 'epic' : 'rare' },
    { key: `${id}-secret`, x: 34.5, y: 4.5, rarity: 'legendary' },
    { key: `${id}-boss`, x: 22.5, y: 3.5, rarity: dungeonIndex >= 6 ? 'mythic' : 'legendary', isBoss: true },
  ]

  return {
    id,
    kind: 'dungeon',
    dungeonIndex,
    theme,
    title: entrance.name,
    width: w,
    height: h,
    tiles,
    spawnX: 20.5,
    spawnY: 24.5,
    returnX: entrance.wx,
    returnY: entrance.wy + 1,
    keyPos: { x: 5, y: 15 },
    gatePos: { x: 20, y: 10 },
    bossPos: { x: 20.5, y: 5.5 },
    exitPos: { x: 20, y: 3 },
    enemies,
    chests,
    npcs: [],
    rooms,
  }
}

export function isZoneTilePassable(tile: ZoneTile, gateOpen = false): boolean {
  if (tile === 'wall_stone' || tile === 'cracked_wall' || tile === 'water' || tile === 'forge_tile' || tile === 'alchemy_tile' || tile === 'pot' || tile === 'brazier_lit' || tile === 'brazier_off') {
    return false
  }
  if (tile === 'dungeon_gate') return gateOpen
  return true
}

/** BFS solvability check used by tests to verify key & boss reachability in every generated dungeon. */
export function isReachable(zone: ZoneMap, sx: number, sy: number, tx: number, ty: number, gateOpen: boolean, ignoreCracked = false): boolean {
  const seen = new Set<string>()
  const q: Array<[number, number]> = [[Math.floor(sx), Math.floor(sy)]]
  seen.add(`${q[0]![0]},${q[0]![1]}`)
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  while (q.length) {
    const [x, y] = q.shift()!
    if (x === Math.floor(tx) && y === Math.floor(ty)) return true
    for (const [dx, dy] of dirs) {
      const nx = x + dx!
      const ny = y + dy!
      if (nx < 0 || ny < 0 || nx >= zone.width || ny >= zone.height) continue
      const k = `${nx},${ny}`
      if (seen.has(k)) continue
      const tile = zone.tiles[ny]![nx]!
      const pass = isZoneTilePassable(tile, gateOpen) || (ignoreCracked && tile === 'cracked_wall')
      if (!pass) continue
      seen.add(k)
      q.push([nx, ny])
    }
  }
  return false
}
