import { readRuns, type Run } from './ledger'
import { readDimensions, readPortals, readWarps, type DimensionSpec, type Portal, type Warp } from './multiverse'
import type { Net } from './online'
import type { Hour } from './sky'
import { FORMAT, parseWorld, validSeed, type Cell, type EditRun, type WorldDocument } from './world'

export interface Pose { position: Cell; yaw: number; pitch: number; flying: boolean }
/** Several saves can grow from one world seed, told apart by `slot`. The first has none. */
export interface Place { seed: number; slot: string }
export interface SavedDim { id: string; edits: EditRun[]; own?: Run[]; others?: Run[]; pose?: Pose | null }
export interface Saved {
  document: WorldDocument; blocks: number; pose: Pose | null; hour: Hour | null; at: number
  name?: string
  /** Blocks this person changed, and blocks others did, each with its time. Older saves have neither. */
  own?: Run[]; others?: Run[]
  net?: Net | null
  dims?: DimensionSpec[]
  portals?: Portal[]
  warps?: Warp[]
  extraDims?: SavedDim[]
}
export interface Listing extends Place {
  blocks: number; at: number; name: string; gid: string | null; account: string | null
  retired?: boolean; legacyKey?: string
}

const PREFIX = 'web10-worlds:'
const V2_PREFIX = 'web10-worlds:v2:'
const keyOf = (seed: number, slot: string): string => `${V2_PREFIX}${seed}${slot && `:${slot}`}`
export const validSlot = (slot: string): boolean => /^[a-z0-9-]{0,64}$/.test(slot)
const finite = (values: unknown[]): boolean => values.every(Number.isFinite)

/** Deterministic 32-bit seed derived from a world name. */
export function seedFromName(name: string): number {
  let h = 2166136261
  const clean = name.trim().toLowerCase()
  for (let i = 0; i < clean.length; i += 1) {
    h = Math.imul(h ^ clean.charCodeAt(i), 16777619)
  }
  return h >>> 0
}

export const worldNameKey = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase()

export function isNameTaken(
  name: string,
  listings: ReadonlyArray<Pick<Listing, 'name' | 'seed' | 'slot' | 'retired'>>,
  ignore?: { seed: number; slot: string },
): boolean {
  const target = worldNameKey(name)
  if (!target) return false
  return listings.some((item) => !item.retired
    && !(ignore && item.seed === ignore.seed && item.slot === ignore.slot)
    && worldNameKey(item.name) === target)
}

export function uniqueWorldName(
  base: string,
  listings: ReadonlyArray<Pick<Listing, 'name' | 'seed' | 'slot' | 'retired'>>,
): string {
  const clean = base.trim().replace(/\s+/g, ' ').slice(0, 40) || 'New world'
  if (!isNameTaken(clean, listings)) return clean
  for (let n = 2; n < 1000; n += 1) {
    const suffix = ` ${n}`
    const candidate = `${clean.slice(0, 40 - suffix.length).trimEnd()}${suffix}`
    if (!isNameTaken(candidate, listings)) return candidate
  }
  return `${clean.slice(0, 31)} ${Date.now().toString(36).slice(-6)}`
}

const NAME_FIRST = ['Cedar', 'Birch', 'Pine', 'Willow', 'Amber', 'Moss', 'Silver', 'Coral', 'Frost', 'River', 'Copper', 'Maple', 'Alder', 'Aspen', 'Juniper']
const NAME_SECOND = ['Ridge', 'Hollow', 'Vale', 'Cove', 'Glen', 'Brook', 'Peak', 'Woods', 'Shore', 'Falls', 'Trail', 'Grove', 'Reach', 'Point', 'Drift']

export function pickWorldName(listings: ReadonlyArray<Pick<Listing, 'name' | 'seed' | 'slot' | 'retired'>>): string {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const a = NAME_FIRST[Math.floor(Math.random() * NAME_FIRST.length)]!
    const b = NAME_SECOND[Math.floor(Math.random() * NAME_SECOND.length)]!
    const candidate = `${a} ${b}`
    if (!isNameTaken(candidate, listings)) return candidate
  }
  return uniqueWorldName(`${NAME_FIRST[Math.floor(Math.random() * NAME_FIRST.length)]} ${NAME_SECOND[Math.floor(Math.random() * NAME_SECOND.length)]}`, listings)
}

function readPose(value: unknown): Pose | null {
  const pose = value as Partial<Pose> | null | undefined
  if (!pose || !Array.isArray(pose.position) || pose.position.length !== 3 || !finite([...pose.position, pose.yaw, pose.pitch])) return null
  return { position: pose.position, yaw: pose.yaw!, pitch: pose.pitch!, flying: pose.flying === true }
}

function readNet(value: unknown): Net | null {
  const net = value as Partial<Net> | null | undefined
  if (!net || typeof net.gid !== 'string') return null
  return { gid: net.gid, account: typeof net.account === 'string' ? net.account : null, layer: typeof net.layer === 'string' ? net.layer : null, pending: net.pending === true }
}

export function load(storage: Storage, seed: number, slot = ''): Saved | null {
  try {
    const value = JSON.parse(storage.getItem(keyOf(seed, slot)) ?? 'null') as Partial<Saved> | null
    const parsed = parseWorld(JSON.stringify(value?.document))
    if (!value || !parsed.ok || parsed.document.seed !== seed) return null
    const saved: Saved = { document: parsed.document, blocks: Number(value.blocks) || 0, pose: readPose(value.pose), hour: value.hour ?? null, at: Number(value.at) || 0 }
    const own = readRuns(value.own), others = readRuns(value.others)
    if (own && others) Object.assign(saved, { own, others })
    if (typeof value.name === 'string') saved.name = value.name
    if (value.net) saved.net = readNet(value.net)
    if (Array.isArray(value.dims)) {
      const dims = readDimensions(value.dims, parsed.document.seed)
      saved.dims = dims
      if (Array.isArray(value.portals)) saved.portals = readPortals(value.portals, dims)
      if (Array.isArray(value.warps)) saved.warps = readWarps(value.warps, dims)
    }
    if (Array.isArray(value.extraDims)) {
      saved.extraDims = value.extraDims.filter((d): d is SavedDim => Boolean(d && typeof d.id === 'string' && Array.isArray(d.edits))).map((d) => ({
        id: d.id,
        edits: d.edits,
        own: readRuns(d.own) ?? undefined,
        others: readRuns(d.others) ?? undefined,
        pose: readPose(d.pose),
      }))
    }
    return saved
  } catch { return null }
}

/** False when the browser has no room or forbids storage. */
export function save(storage: Storage, saved: Saved, slot = ''): boolean {
  try { storage.setItem(keyOf(saved.document.seed, slot), JSON.stringify(saved)); return true } catch { return false }
}

export function forget(storage: Storage, seed: number, slot = ''): void {
  try { storage.removeItem(keyOf(seed, slot)) } catch { /* Nothing was kept, so nothing is left behind. */ }
}

export function forgetLegacy(storage: Storage, key: string): void {
  try { if (key.startsWith(PREFIX) && !key.startsWith(V2_PREFIX)) storage.removeItem(key) } catch { /* Nothing was kept. */ }
}

/** Every world built on in this browser, newest first. Version 1 saves appear as retired. */
export function list(storage: Storage): Listing[] {
  const found: Listing[] = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)!
      if (!key.startsWith(PREFIX)) continue
      if (key.startsWith(V2_PREFIX)) {
        const [text, slot = ''] = key.slice(V2_PREFIX.length).split(':')
        const seed = Number(text)
        if (!validSeed(seed) || !validSlot(slot)) continue
        const value = JSON.parse(storage.getItem(key)!) as Partial<Saved>
        const parsed = parseWorld(JSON.stringify(value.document))
        if (!parsed.ok || parsed.document.seed !== seed) continue
        found.push({
          seed, slot, blocks: Number(value.blocks) || 0, at: Number(value.at) || 0,
          name: typeof value.name === 'string' ? value.name : '',
          gid: value.net?.gid ?? null, account: value.net?.account ?? null,
        })
        continue
      }
      // Legacy older-version save: show as retired, never offer for entry.
      const value = JSON.parse(storage.getItem(key)!) as Partial<Saved> & { document?: { format?: string; terrain?: number; seed?: number } }
      if (value?.document?.format !== FORMAT || typeof value.document.terrain !== 'number' || value.document.terrain >= 3) continue
      const seed = validSeed(value.document.seed) ? value.document.seed : 0
      found.push({
        seed, slot: '', blocks: Number(value.blocks) || 0, at: Number(value.at) || 0,
        name: typeof value.name === 'string' && value.name ? value.name : `World ${seed}`,
        gid: value.net?.gid ?? null, account: value.net?.account ?? null,
        retired: true, legacyKey: key,
      })
    }
  } catch { /* Show what could be read. */ }
  return found.sort((a, b) => b.at - a.at)
}
