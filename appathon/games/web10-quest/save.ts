/** Web10 Quest save document v2 (pure — no DOM, no network).
 *
 * One versioned JSON document per world, stored in the generic web10 service
 * `web10_dreamcast_worlds` (D60: the node learns nothing about RPGs).
 *
 * `parseWorldSave()` accepts BOTH v2 and legacy v1 documents (auto-upgrading v1
 * into v2 with starter A/B loadout and World 1 Vault tracking so no existing
 * player loses their adventure).
 *
 * Transient state is never saved: projectiles, particles, active zone cache,
 * floating numbers, slash arcs, sound events, and generated chunk caches.
 */

import {
  AFFIXES,
  ELEMENTS,
  MANUFACTURERS,
  RARITY_ORDER,
  SLOT_ORDER,
  STAT_KEYS,
  WEAPON_KINDS,
  createInitialState,
  xpToNextFor,
  type ActorStats,
  type AffixId,
  type DreamState,
  type ElementType,
  type HeroClass,
  type Item,
  type Manufacturer,
  type Rarity,
  type SlotKey,
  type StatKey,
  type WeaponKind,
} from './engine'
import { WORLD_MUTATORS, type MutatorId } from './zones'

// Storage names predate the Web10 Quest rename. Changing them would orphan saves, grants and share links.
export const SAVE_SERVICE = 'web10_dreamcast_worlds'
export const SAVE_SCHEMA_VERSION = 2
export const LOCAL_SAVE_KEY = 'web10-dreamcast-rpg:save:v1'
export const LOCAL_BACKUP_KEY = 'web10-dreamcast-rpg:save:v1:replaced'
export const SHARE_TAG = 'web10-dreamcast-share'
export const ANYONE = 'anyone'
export { normalizeUsername } from '../../shared/username'

export interface WorldOwner {
  username: string
  provider: string
}

export interface WorldSave {
  schema_version: 2
  world_id: string
  seed: number
  world_tier: number
  mutators: MutatorId[]
  owner: WorldOwner | null
  hero: {
    heroClass: HeroClass
    playerX: number
    playerY: number
    facing: 'left' | 'right'
    level: number
    xp: number
    hp: number
    maxHp: number
    gold: number
    bombs: number
    potions: number
    smallKeys: number
    kills: number
    potsSmashed: number
    chestsOpenedCount: number
    equipped: Record<SlotKey, Item>
    slotA: Item
    slotB: Item
    bag: Item[]
    stats: ActorStats
  }
  world_deltas: {
    villagesFound: string[]
    defeatedKeys: string[]
    openedChestKeys: string[]
    metVillagerKeys: string[]
    usedShrineKeys: string[]
    clearedDungeonIds: string[]
    completedQuestIds: string[]
    unlockedGateIds: string[]
    brokenWallKeys: string[]
  }
  updated_at: string
}

const sorted = (set: Set<string>): string[] => [...set].sort()

export function serializeWorld(state: DreamState, owner: WorldOwner | null = null, now: Date = new Date()): WorldSave {
  // Always save a safe overworld coordinate if the player is currently inside a house/dungeon
  const saveX = state.activeZone ? state.activeZone.returnX : state.playerX
  const saveY = state.activeZone ? state.activeZone.returnY : state.playerY
  return {
    schema_version: SAVE_SCHEMA_VERSION,
    world_id: state.worldId,
    seed: state.seed,
    world_tier: state.worldTier,
    mutators: [...state.mutators],
    owner: owner ? { username: owner.username, provider: owner.provider } : null,
    hero: {
      heroClass: state.heroClass,
      playerX: saveX,
      playerY: saveY,
      facing: state.facing,
      level: state.level,
      xp: state.xp,
      hp: Math.max(1, Math.round(state.hp)),
      maxHp: Math.max(1, Math.round(state.maxHp)),
      gold: Math.max(0, Math.round(state.gold)),
      bombs: Math.max(0, Math.round(state.bombs)),
      potions: Math.max(0, Math.round(state.potions)),
      smallKeys: Math.max(0, Math.round(state.smallKeys)),
      kills: state.kills,
      potsSmashed: state.potsSmashed,
      chestsOpenedCount: state.chestsOpenedCount,
      equipped: structuredClone(state.equipped),
      slotA: structuredClone(state.slotA),
      slotB: structuredClone(state.slotB),
      bag: structuredClone(state.bag.slice(0, 48)),
      stats: { ...state.stats },
    },
    world_deltas: {
      villagesFound: sorted(state.villagesFound),
      defeatedKeys: sorted(state.defeatedKeys),
      openedChestKeys: sorted(state.openedChestKeys),
      metVillagerKeys: sorted(state.metVillagerKeys),
      usedShrineKeys: sorted(state.usedShrineKeys),
      clearedDungeonIds: sorted(state.clearedDungeonIds),
      completedQuestIds: sorted(state.completedQuestIds),
      unlockedGateIds: sorted(state.unlockedGateIds),
      brokenWallKeys: sorted(state.brokenWallKeys),
    },
    updated_at: now.toISOString(),
  }
}

const VALID_MUTATORS = new Set<string>(WORLD_MUTATORS.map((m) => m.id))
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const int = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length > 0 && v.length <= max

function parseStats(raw: unknown): ActorStats | null {
  if (!isObj(raw)) return null
  const out = {} as Record<StatKey, number>
  for (const key of STAT_KEYS) {
    const v = raw[key]
    if (!num(v)) return null
    out[key] = v
  }
  return out
}

function parseItem(raw: unknown, requiredSlot?: SlotKey): Item | null {
  if (!isObj(raw)) return null
  if (!SLOT_ORDER.includes(raw.slot as SlotKey)) return null
  const slot = raw.slot as SlotKey
  if (requiredSlot && slot !== requiredSlot) return null
  if (!str(raw.id) || !str(raw.name) || !int(raw.level) || raw.level < 1) return null
  if (!RARITY_ORDER.includes(raw.rarity as Rarity)) return null
  if (!STAT_KEYS.includes(raw.aspect as StatKey) || !isObj(raw.stats)) return null
  const stats: Partial<Record<StatKey, number>> = {}
  for (const key of STAT_KEYS) {
    const v = raw.stats[key]
    if (v === undefined) continue
    if (!num(v)) return null
    stats[key] = v
  }
  const item: Item = { id: raw.id, slot, aspect: raw.aspect as StatKey, level: raw.level, rarity: raw.rarity as Rarity, name: raw.name, stats }
  if (raw.kind !== undefined && WEAPON_KINDS.includes(raw.kind as WeaponKind)) item.kind = raw.kind as WeaponKind
  if (raw.element !== undefined && ELEMENTS.includes(raw.element as ElementType)) item.element = raw.element as ElementType
  if (raw.manufacturer !== undefined && MANUFACTURERS.includes(raw.manufacturer as Manufacturer)) item.manufacturer = raw.manufacturer as Manufacturer
  if (raw.affix !== undefined && AFFIXES.includes(raw.affix as AffixId)) item.affix = raw.affix as AffixId
  if (typeof raw.redText === 'string' && raw.redText.length <= 200) item.redText = raw.redText
  if (typeof raw.equippableAB === 'boolean') item.equippableAB = raw.equippableAB
  return item
}

function parseKeys(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > 100_000) return null
  const out: string[] = []
  for (const v of raw) {
    if (!str(v, 96)) return null
    out.push(v)
  }
  return out
}

/** Validate untrusted JSON (localStorage or another device's web10 doc). Accepts v2 and upgrades v1 cleanly. */
export function parseWorldSave(raw: unknown): WorldSave | null {
  if (!isObj(raw)) return null
  const version = raw.schema_version
  if (version !== 1 && version !== SAVE_SCHEMA_VERSION) return null
  if (!str(raw.world_id, 96) || !int(raw.seed)) return null
  if (typeof raw.updated_at !== 'string' || Number.isNaN(Date.parse(raw.updated_at))) return null

  let owner: WorldOwner | null = null
  if (raw.owner !== null && raw.owner !== undefined) {
    if (!isObj(raw.owner) || !str(raw.owner.username, 64) || !str(raw.owner.provider, 253)) return null
    owner = { username: raw.owner.username, provider: raw.owner.provider }
  }

  const h = raw.hero
  if (!isObj(h)) return null
  // The Ranger was stored as 'saiyan' before 6.85.0; those saves must keep loading.
  const heroClass: HeroClass | null = h.heroClass === 'ranger' || h.heroClass === 'saiyan' ? 'ranger' : h.heroClass === 'alien' ? 'alien' : null
  if (!heroClass) return null
  if (h.facing !== 'left' && h.facing !== 'right') return null
  if (!int(h.playerX) || !int(h.playerY) || !int(h.level) || h.level < 1) return null
  if (!int(h.xp) || h.xp < 0 || !int(h.kills) || h.kills < 0) return null
  if (!int(h.hp) || !int(h.maxHp) || h.maxHp < 1) return null
  const stats = parseStats(h.stats)
  if (!stats || !isObj(h.equipped)) return null
  const equipped = {} as Record<SlotKey, Item>
  for (const slot of SLOT_ORDER) {
    const item = parseItem(h.equipped[slot], slot)
    if (!item) return null
    equipped[slot] = item
  }

  const d = raw.world_deltas
  if (!isObj(d)) return null
  const villagesFound = parseKeys(d.villagesFound)
  const defeatedKeys = parseKeys(d.defeatedKeys)
  const openedChestKeys = parseKeys(d.openedChestKeys)
  const metVillagerKeys = parseKeys(d.metVillagerKeys)
  const usedShrineKeys = parseKeys(d.usedShrineKeys)
  if (!villagesFound || !defeatedKeys || !openedChestKeys || !metVillagerKeys || !usedShrineKeys) return null

  const defaults = createInitialState(heroClass, raw.seed, raw.world_id)
  const worldTier = version === 2 && int(raw.world_tier) && raw.world_tier >= 1 ? raw.world_tier : 1
  const mutators: MutatorId[] = version === 2 && Array.isArray(raw.mutators)
    ? raw.mutators.filter((m): m is MutatorId => typeof m === 'string' && VALID_MUTATORS.has(m))
    : []

  const slotA = version === 2 ? parseItem(h.slotA) ?? defaults.slotA : defaults.slotA
  const slotB = version === 2 ? parseItem(h.slotB) ?? defaults.slotB : defaults.slotB
  const bag: Item[] = version === 2 && Array.isArray(h.bag)
    ? h.bag.map((it) => parseItem(it)).filter((it): it is Item => it !== null).slice(0, 48)
    : defaults.bag

  const clearedDungeonIds = version === 2 && d.clearedDungeonIds !== undefined ? (parseKeys(d.clearedDungeonIds) ?? []) : []
  const completedQuestIds = version === 2 && d.completedQuestIds !== undefined ? (parseKeys(d.completedQuestIds) ?? []) : []
  const unlockedGateIds = version === 2 && d.unlockedGateIds !== undefined ? (parseKeys(d.unlockedGateIds) ?? []) : []
  const brokenWallKeys = version === 2 && d.brokenWallKeys !== undefined ? (parseKeys(d.brokenWallKeys) ?? []) : []

  return {
    schema_version: SAVE_SCHEMA_VERSION,
    world_id: raw.world_id,
    seed: raw.seed,
    world_tier: worldTier,
    mutators,
    owner,
    hero: {
      heroClass,
      playerX: h.playerX,
      playerY: h.playerY,
      facing: h.facing,
      level: h.level,
      xp: h.xp,
      hp: h.hp,
      maxHp: h.maxHp,
      gold: version === 2 && int(h.gold) && h.gold >= 0 ? h.gold : 25,
      bombs: version === 2 && int(h.bombs) && h.bombs >= 0 ? h.bombs : 5,
      potions: version === 2 && int(h.potions) && h.potions >= 0 ? h.potions : 2,
      smallKeys: version === 2 && int(h.smallKeys) && h.smallKeys >= 0 ? h.smallKeys : 0,
      kills: h.kills,
      potsSmashed: version === 2 && int(h.potsSmashed) && h.potsSmashed >= 0 ? h.potsSmashed : 0,
      chestsOpenedCount: version === 2 && int(h.chestsOpenedCount) && h.chestsOpenedCount >= 0 ? h.chestsOpenedCount : 0,
      equipped,
      slotA,
      slotB,
      bag,
      stats,
    },
    world_deltas: {
      villagesFound,
      defeatedKeys,
      openedChestKeys,
      metVillagerKeys,
      usedShrineKeys,
      clearedDungeonIds,
      completedQuestIds,
      unlockedGateIds,
      brokenWallKeys,
    },
    updated_at: raw.updated_at,
  }
}

/** Rebuild a playable state. Always resumes in `explore` at the saved tile. */
export function deserializeWorld(save: WorldSave): DreamState {
  const state = createInitialState(save.hero.heroClass, save.seed, save.world_id, save.world_tier)
  const h = save.hero
  state.mutators = [...save.mutators]
  state.playerX = h.playerX
  state.playerY = h.playerY
  state.px = h.playerX + 0.5
  state.py = h.playerY + 0.5
  state.facing = h.facing
  state.heading = h.facing
  state.level = h.level
  state.xp = h.xp
  state.xpToNext = xpToNextFor(h.level)
  state.maxHp = h.maxHp
  state.hp = Math.min(h.maxHp, Math.max(1, h.hp))
  state.gold = h.gold
  state.bombs = h.bombs
  state.potions = h.potions
  state.smallKeys = h.smallKeys
  state.kills = h.kills
  state.potsSmashed = h.potsSmashed
  state.chestsOpenedCount = h.chestsOpenedCount
  state.equipped = structuredClone(h.equipped)
  state.slotA = structuredClone(h.slotA)
  state.slotB = structuredClone(h.slotB)
  state.bag = structuredClone(h.bag)
  state.stats = { ...h.stats }
  state.villagesFound = new Set(save.world_deltas.villagesFound)
  state.defeatedKeys = new Set(save.world_deltas.defeatedKeys)
  state.openedChestKeys = new Set(save.world_deltas.openedChestKeys)
  state.metVillagerKeys = new Set(save.world_deltas.metVillagerKeys)
  state.usedShrineKeys = new Set(save.world_deltas.usedShrineKeys)
  state.clearedDungeonIds = new Set(save.world_deltas.clearedDungeonIds)
  state.completedQuestIds = new Set(save.world_deltas.completedQuestIds)
  state.unlockedGateIds = new Set(save.world_deltas.unlockedGateIds)
  state.brokenWallKeys = new Set(save.world_deltas.brokenWallKeys)
  state.banner = `Welcome back to World ${save.world_tier} — ${state.clearedDungeonIds.size}/8 Vault Keys.`
  return state
}

/** The stable, comparable part of a save (ignores who/when). */
export function sameProgress(a: WorldSave, b: WorldSave): boolean {
  return JSON.stringify({ ...a, owner: null, updated_at: '' }) === JSON.stringify({ ...b, owner: null, updated_at: '' })
}

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function readLocalSave(store: KeyValueStore, key = LOCAL_SAVE_KEY): WorldSave | null {
  try {
    const raw = store.getItem(key)
    return raw ? parseWorldSave(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function writeLocalSave(store: KeyValueStore, save: WorldSave, key = LOCAL_SAVE_KEY): boolean {
  try {
    store.setItem(key, JSON.stringify(save))
    return true
  } catch {
    return false
  }
}

export type SyncAction = 'noop' | 'push' | 'pull' | 'ask'

export interface SyncDecision {
  action: SyncAction
  remote: WorldSave | null
}

const at = (s: WorldSave): number => Date.parse(s.updated_at)

export function decideSync(local: WorldSave | null, remotes: readonly WorldSave[], localDirty: boolean): SyncDecision {
  const latest = remotes.reduce<WorldSave | null>((best, r) => (!best || at(r) > at(best) ? r : best), null)
  if (!local) return latest ? { action: 'pull', remote: latest } : { action: 'noop', remote: null }
  if (!latest) return { action: 'push', remote: null }

  const twin = remotes.filter((r) => r.world_id === local.world_id).reduce<WorldSave | null>((best, r) => (!best || at(r) > at(best) ? r : best), null)
  if (twin) {
    if (at(local) > at(twin)) return { action: sameProgress(local, twin) ? 'noop' : 'push', remote: twin }
    if (at(local) === at(twin) || sameProgress(local, twin)) return { action: 'noop', remote: twin }
    return localDirty ? { action: 'ask', remote: twin } : { action: 'pull', remote: twin }
  }
  return at(latest) > at(local) ? { action: 'ask', remote: latest } : { action: 'push', remote: null }
}

export function describeSave(save: WorldSave): string {
  const hero = save.hero.heroClass === 'ranger' ? 'Ranger' : 'Alien'
  const when = new Date(save.updated_at)
  const stamp = Number.isNaN(when.getTime()) ? '' : ` · ${when.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
  const vaults = save.world_deltas.clearedDungeonIds.length
  return `${hero} Lv.${save.hero.level} · W${save.world_tier} (${vaults}/8) · ${save.hero.kills} KO${stamp}`
}

export function groupCreator(groupId: string): string | null {
  return /\/groups\/users\/([^/]+)\/[^/]+$/.exec(groupId)?.[1] ?? null
}

export function shareGroupName(docId: string): string {
  const safe = docId.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return `dreamcast-${safe}`
}

export function shareGroupId(owner: WorldOwner, docId: string): string {
  return `${owner.provider}/groups/users/${owner.username}/${shareGroupName(docId)}`
}

export function parseVisitId(search: string): string | null {
  const raw = new URLSearchParams(search).get('visit')?.trim() ?? ''
  if (!raw || raw.length > 128) return null
  if (!/^[a-zA-Z0-9._:-]+$/.test(raw)) return null
  return raw
}

export function deserializeVisitedWorld(save: WorldSave, ownerLabel: string): DreamState {
  const state = deserializeWorld(save)
  const label = ownerLabel.replace(/^@/, '') || 'player'
  state.banner = `Visiting @${label}'s world (read-only) — roam overworld, houses & dungeons freely.`
  return state
}
