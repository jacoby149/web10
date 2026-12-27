/** DreamCast RPG save document (pure — no DOM, no network).
 *
 * One versioned JSON document per world, stored in the generic web10 service
 * `web10_dreamcast_worlds` (D60: the node learns nothing about RPGs). It is
 * shaped so another player can later be granted read access and walk through
 * this world: the *world* (`seed` + `world_deltas`) is separate from the
 * *hero*, and `owner` says whose world it is.
 *
 * Transient state is never saved: the active fight, pending loot, combat log,
 * banner, animation clock and the generated chunk cache (chunks regenerate
 * deterministically from `seed`).
 */

import {
  SLOT_ORDER,
  STAT_KEYS,
  createInitialState,
  xpToNextFor,
  type ActorStats,
  type DreamState,
  type HeroClass,
  type Item,
  type Rarity,
  type SlotKey,
  type StatKey,
} from './engine'

export const SAVE_SERVICE = 'web10_dreamcast_worlds'
export const SAVE_SCHEMA_VERSION = 1
export const LOCAL_SAVE_KEY = 'web10-dreamcast-rpg:save:v1'
export const LOCAL_BACKUP_KEY = 'web10-dreamcast-rpg:save:v1:replaced'
export const SHARE_TAG = 'web10-dreamcast-share'
export const ANYONE = 'anyone'

export interface WorldOwner {
  username: string
  provider: string
}

export interface WorldSave {
  schema_version: 1
  world_id: string
  seed: number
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
    kills: number
    equipped: Record<SlotKey, Item>
    stats: ActorStats
  }
  world_deltas: {
    villagesFound: string[]
    defeatedKeys: string[]
    openedChestKeys: string[]
    metVillagerKeys: string[]
    usedShrineKeys: string[]
  }
  updated_at: string
}

const sorted = (set: Set<string>): string[] => [...set].sort()

export function serializeWorld(state: DreamState, owner: WorldOwner | null = null, now: Date = new Date()): WorldSave {
  return {
    schema_version: SAVE_SCHEMA_VERSION,
    world_id: state.worldId,
    seed: state.seed,
    owner: owner ? { username: owner.username, provider: owner.provider } : null,
    hero: {
      heroClass: state.heroClass,
      playerX: state.playerX,
      playerY: state.playerY,
      facing: state.facing,
      level: state.level,
      xp: state.xp,
      hp: state.hp,
      maxHp: state.maxHp,
      kills: state.kills,
      equipped: structuredClone(state.equipped),
      stats: { ...state.stats },
    },
    world_deltas: {
      villagesFound: sorted(state.villagesFound),
      defeatedKeys: sorted(state.defeatedKeys),
      openedChestKeys: sorted(state.openedChestKeys),
      metVillagerKeys: sorted(state.metVillagerKeys),
      usedShrineKeys: sorted(state.usedShrineKeys),
    },
    updated_at: now.toISOString(),
  }
}

const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'mythic']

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

function parseItem(raw: unknown, slot: SlotKey): Item | null {
  if (!isObj(raw) || raw.slot !== slot) return null
  if (!str(raw.id) || !str(raw.name) || !int(raw.level) || raw.level < 1) return null
  if (!RARITIES.includes(raw.rarity as Rarity)) return null
  if (!STAT_KEYS.includes(raw.aspect as StatKey) || !isObj(raw.stats)) return null
  const stats: Partial<Record<StatKey, number>> = {}
  for (const key of STAT_KEYS) {
    const v = raw.stats[key]
    if (v === undefined) continue
    if (!num(v)) return null
    stats[key] = v
  }
  return { id: raw.id, slot, aspect: raw.aspect as StatKey, level: raw.level, rarity: raw.rarity as Rarity, name: raw.name, stats }
}

function parseKeys(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > 100_000) return null
  const out: string[] = []
  for (const v of raw) {
    if (!str(v, 64)) return null
    out.push(v)
  }
  return out
}

/** Validate untrusted JSON (localStorage or another device's web10 doc). Null = unusable. */
export function parseWorldSave(raw: unknown): WorldSave | null {
  if (!isObj(raw) || raw.schema_version !== SAVE_SCHEMA_VERSION) return null
  if (!str(raw.world_id, 96) || !int(raw.seed)) return null
  if (typeof raw.updated_at !== 'string' || Number.isNaN(Date.parse(raw.updated_at))) return null

  let owner: WorldOwner | null = null
  if (raw.owner !== null && raw.owner !== undefined) {
    if (!isObj(raw.owner) || !str(raw.owner.username, 64) || !str(raw.owner.provider, 253)) return null
    owner = { username: raw.owner.username, provider: raw.owner.provider }
  }

  const h = raw.hero
  if (!isObj(h)) return null
  if (h.heroClass !== 'saiyan' && h.heroClass !== 'alien') return null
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

  return {
    schema_version: SAVE_SCHEMA_VERSION,
    world_id: raw.world_id,
    seed: raw.seed,
    owner,
    hero: {
      heroClass: h.heroClass, playerX: h.playerX, playerY: h.playerY, facing: h.facing,
      level: h.level, xp: h.xp, hp: h.hp, maxHp: h.maxHp, kills: h.kills, equipped, stats,
    },
    world_deltas: { villagesFound, defeatedKeys, openedChestKeys, metVillagerKeys, usedShrineKeys },
    updated_at: raw.updated_at,
  }
}

/** Rebuild a playable state. Always resumes in `explore` at the saved tile. */
export function deserializeWorld(save: WorldSave): DreamState {
  const state = createInitialState(save.hero.heroClass, save.seed, save.world_id)
  const h = save.hero
  state.playerX = h.playerX
  state.playerY = h.playerY
  state.facing = h.facing
  state.heading = h.facing
  state.level = h.level
  state.xp = h.xp
  state.xpToNext = xpToNextFor(h.level)
  state.maxHp = h.maxHp
  state.hp = Math.min(h.maxHp, Math.max(1, h.hp))
  state.kills = h.kills
  state.equipped = structuredClone(h.equipped)
  state.stats = { ...h.stats }
  state.villagesFound = new Set(save.world_deltas.villagesFound)
  state.defeatedKeys = new Set(save.world_deltas.defeatedKeys)
  state.openedChestKeys = new Set(save.world_deltas.openedChestKeys)
  state.metVillagerKeys = new Set(save.world_deltas.metVillagerKeys)
  state.usedShrineKeys = new Set(save.world_deltas.usedShrineKeys)
  state.banner = 'Welcome back — your adventure was restored.'
  return state
}

/** The stable, comparable part of a save (ignores who/when). */
export function sameProgress(a: WorldSave, b: WorldSave): boolean {
  return JSON.stringify({ ...a, owner: null, updated_at: '' }) === JSON.stringify({ ...b, owner: null, updated_at: '' })
}

// ---------------------------------------------------------------------------
// Local storage (instant autosave — works signed out, never touches the network)
// ---------------------------------------------------------------------------

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function readLocalSave(store: KeyValueStore, key = LOCAL_SAVE_KEY): WorldSave | null {
  try {
    const raw = store.getItem(key)
    return raw ? parseWorldSave(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

/** False when the browser refuses (private mode, quota). The game keeps playing. */
export function writeLocalSave(store: KeyValueStore, save: WorldSave, key = LOCAL_SAVE_KEY): boolean {
  try {
    store.setItem(key, JSON.stringify(save))
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Sync decision — which copy wins when this device and web10 both have a save
// ---------------------------------------------------------------------------

export type SyncAction = 'noop' | 'push' | 'pull' | 'ask'

export interface SyncDecision {
  action: SyncAction
  /** The web10 copy the action concerns (`pull` / `ask`). */
  remote: WorldSave | null
}

const at = (s: WorldSave): number => Date.parse(s.updated_at)

/**
 * Safe by construction — web10 copies are never overwritten by an older or
 * unrelated world, and this device's progress is never replaced silently:
 * - nothing on web10 → push; nothing here → pull;
 * - same world: newer side wins, but a newer web10 copy only replaces this
 *   device automatically when nothing was played since load (`localDirty`);
 * - a different world that is newer on web10 → ask. A different world that is
 *   older → push it as its own document (the other world stays on web10).
 */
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

/** One line for the conflict dialog. */
export function describeSave(save: WorldSave): string {
  const hero = save.hero.heroClass === 'saiyan' ? 'Saiyan' : 'Alien'
  const when = new Date(save.updated_at)
  const stamp = Number.isNaN(when.getTime()) ? '' : ` · ${when.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
  const villages = save.world_deltas.villagesFound.length
  return `${hero} Lv.${save.hero.level} · ${save.hero.kills} KO · ${villages} ${villages === 1 ? 'village' : 'villages'}${stamp}`
}

// ---------------------------------------------------------------------------
// Sharing & visiting helpers (pure — modeled on appathon/drive/src/store.ts)
// ---------------------------------------------------------------------------

/** Group ids look like `{provider}/groups/users/{creator}/{slug}`. */
export function groupCreator(groupId: string): string | null {
  return /\/groups\/users\/([^/]+)\/[^/]+$/.exec(groupId)?.[1] ?? null
}

/** Per-world share group slug (distinct from the private `web10-dreamcast` home group). */
export function shareGroupName(docId: string): string {
  const safe = docId.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return `dreamcast-${safe}`
}

export function shareGroupId(owner: WorldOwner, docId: string): string {
  return `${owner.provider}/groups/users/${owner.username}/${shareGroupName(docId)}`
}

/** Normalize and validate a web10 username for sharing. Returns null when invalid or reserved. */
export function normalizeUsername(raw: string): string | null {
  const name = raw.trim().replace(/^@/, '').toLowerCase()
  if (!/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(name)) return null
  if (name === ANYONE || name === 'anon' || name === 'authenticated') return null
  return name
}

/** Extract a safe `?visit=<docId>` parameter from a query string. */
export function parseVisitId(search: string): string | null {
  const raw = new URLSearchParams(search).get('visit')?.trim() ?? ''
  if (!raw || raw.length > 128) return null
  if (!/^[a-zA-Z0-9._:-]+$/.test(raw)) return null
  return raw
}

/** Build a read-only DreamState from someone else's save (same seed + world_deltas, fresh caches). */
export function deserializeVisitedWorld(save: WorldSave, ownerLabel: string): DreamState {
  const state = deserializeWorld(save)
  const label = ownerLabel.replace(/^@/, '') || 'player'
  state.banner = `Visiting @${label}'s world (read-only) — roam freely, nothing is changed.`
  return state
}
