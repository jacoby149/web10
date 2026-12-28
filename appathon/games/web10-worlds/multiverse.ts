/** Pure Multiverse (dimensions & portals) and LuckPerms/WorldGuard-lite permission helpers. */
import { validSeed } from './world'

export type DimensionStyle = 'biomes' | 'flat' | 'peaks' | 'oasis'
export const DIMENSION_STYLES: readonly DimensionStyle[] = ['biomes', 'flat', 'peaks', 'oasis']
export const STYLE_LABELS: Record<DimensionStyle, string> = {
  biomes: 'Biomes',
  flat: 'Flat studio',
  peaks: 'High peaks',
  oasis: 'Oasis dunes',
}

export type DimensionAccess = 'builders' | 'mods' | 'locked'
export const DIMENSION_ACCESS_LEVELS: readonly DimensionAccess[] = ['builders', 'mods', 'locked']
export const ACCESS_LABELS: Record<DimensionAccess, string> = {
  builders: 'Builders can edit',
  mods: 'Mods only',
  locked: 'Owner only',
}

export type WorldRole = 'mod' | 'builder' | 'viewer'

export interface SpawnPoint {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
}

export interface DimensionSpec {
  id: string
  name: string
  seed: number
  style: DimensionStyle
  access: DimensionAccess
  spawn?: SpawnPoint
}

export interface Portal {
  id: string
  fromDim: string
  x: number
  y: number
  z: number
  toDim: string
  name?: string
}

export interface Warp {
  id: string
  name: string
  dim: string
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
}

export const OVERWORLD_ID = 'overworld'
const DIM_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/
const PORTAL_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/
const MAX_DIMENSIONS = 24
const MAX_PORTALS = 200
const MAX_WARPS = 200

export const validDimensionId = (value: unknown): value is string =>
  typeof value === 'string' && DIM_ID_RE.test(value)

export function dimensionSlug(name: string, existingIds: ReadonlySet<string>): string {
  const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 26) || 'realm'
  if (!existingIds.has(base)) return base
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base.slice(0, 26 - String(n).length - 1)}-${n}`
    if (!existingIds.has(candidate)) return candidate
  }
  return `realm-${Date.now().toString(36).slice(-6)}`
}

export function cleanDimensionName(name: unknown): string {
  return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 32) : ''
}

export function makeOverworld(seed: number): DimensionSpec {
  return { id: OVERWORLD_ID, name: 'Overworld', seed, style: 'biomes', access: 'builders' }
}

/** Validates a custom spawn point for a dimension. */
export function readSpawn(raw: unknown): SpawnPoint | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Partial<SpawnPoint>
  if (![item.x, item.y, item.z, item.yaw, item.pitch].every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1_000_000)) return null
  return {
    x: Math.round(item.x! * 100) / 100,
    y: Math.round(item.y! * 100) / 100,
    z: Math.round(item.z! * 100) / 100,
    yaw: Math.round(item.yaw! * 1000) / 1000,
    pitch: Math.round(item.pitch! * 1000) / 1000,
  }
}

/** Validates untrusted dimension arrays from localStorage or web10 cards. Always keeps Overworld first. */
export function readDimensions(raw: unknown, overworldSeed: number): DimensionSpec[] {
  const seen = new Set<string>([OVERWORLD_ID])
  let overworld = makeOverworld(overworldSeed)
  const rest: DimensionSpec[] = []
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (rest.length >= MAX_DIMENSIONS - 1 || !entry || typeof entry !== 'object') continue
      const item = entry as Partial<DimensionSpec>
      if (!validDimensionId(item.id)) continue
      const style: DimensionStyle = DIMENSION_STYLES.includes(item.style as DimensionStyle) ? item.style as DimensionStyle : 'biomes'
      const access: DimensionAccess = DIMENSION_ACCESS_LEVELS.includes(item.access as DimensionAccess) ? item.access as DimensionAccess : 'builders'
      const spawn = readSpawn(item.spawn)
      if (item.id === OVERWORLD_ID) {
        overworld = { ...overworld, access, ...spawn ? { spawn } : {} }
        continue
      }
      if (seen.has(item.id) || !validSeed(item.seed)) continue
      const name = cleanDimensionName(item.name) || item.id
      seen.add(item.id)
      rest.push({ id: item.id, name, seed: item.seed, style, access, ...spawn ? { spawn } : {} })
    }
  }
  return [overworld, ...rest]
}

/** Validates untrusted portal lists from localStorage or web10 cards. Drops dangling portals. */
export function readPortals(raw: unknown, dims: readonly DimensionSpec[]): Portal[] {
  if (!Array.isArray(raw)) return []
  const known = new Set(dims.map((d) => d.id))
  const seen = new Set<string>()
  const out: Portal[] = []
  for (const entry of raw) {
    if (out.length >= MAX_PORTALS || !entry || typeof entry !== 'object') continue
    const item = entry as Partial<Portal>
    if (typeof item.id !== 'string' || !PORTAL_ID_RE.test(item.id) || seen.has(item.id)) continue
    if (!validDimensionId(item.fromDim) || !validDimensionId(item.toDim)) continue
    if (!known.has(item.fromDim) || !known.has(item.toDim)) continue
    if (![item.x, item.y, item.z].every((v) => typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 1_000_000)) continue
    seen.add(item.id)
    const label = cleanDimensionName(item.name)
    out.push({ id: item.id, fromDim: item.fromDim, x: item.x!, y: item.y!, z: item.z!, toDim: item.toDim, ...label ? { name: label } : {} })
  }
  return out
}

/** Validates untrusted named warp lists from localStorage or web10 cards. Drops dangling dims and duplicate names. */
export function readWarps(raw: unknown, dims: readonly DimensionSpec[]): Warp[] {
  if (!Array.isArray(raw)) return []
  const known = new Set(dims.map((d) => d.id))
  const seenIds = new Set<string>()
  const seenNames = new Set<string>()
  const out: Warp[] = []
  for (const entry of raw) {
    if (out.length >= MAX_WARPS || !entry || typeof entry !== 'object') continue
    const item = entry as Partial<Warp>
    if (typeof item.id !== 'string' || !PORTAL_ID_RE.test(item.id) || seenIds.has(item.id)) continue
    const name = cleanDimensionName(item.name)
    const nameKey = name.toLowerCase()
    if (!name || seenNames.has(nameKey)) continue
    if (!validDimensionId(item.dim) || !known.has(item.dim)) continue
    if (![item.x, item.y, item.z, item.yaw, item.pitch].every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1_000_000)) continue
    seenIds.add(item.id)
    seenNames.add(nameKey)
    out.push({
      id: item.id,
      name,
      dim: item.dim,
      x: Math.round(item.x! * 100) / 100,
      y: Math.round(item.y! * 100) / 100,
      z: Math.round(item.z! * 100) / 100,
      yaw: Math.round(item.yaw! * 1000) / 1000,
      pitch: Math.round(item.pitch! * 1000) / 1000,
    })
  }
  return out
}

export function findWarp(warps: readonly Warp[], query: string): Warp | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  return warps.find((w) => w.name.toLowerCase() === q)
    ?? warps.find((w) => w.name.toLowerCase().includes(q))
    ?? null
}

/** Finds a portal occupying the player's body position (2 blocks tall doorway). */
export function portalAt(portals: readonly Portal[], dimId: string, px: number, py: number, pz: number): Portal | null {
  const bx = Math.floor(px), by = Math.floor(py + 0.5), bz = Math.floor(pz)
  for (const portal of portals) {
    if (portal.fromDim !== dimId) continue
    if (portal.x === bx && portal.z === bz && by >= portal.y && by <= portal.y + 1) return portal
  }
  return null
}

/** Finds a portal cell targeted by a raycast/click (either the base or top cell). */
export function portalAtCell(portals: readonly Portal[], dimId: string, x: number, y: number, z: number): Portal | null {
  for (const portal of portals) {
    if (portal.fromDim !== dimId) continue
    if (portal.x === x && portal.z === z && y >= portal.y && y <= portal.y + 1) return portal
  }
  return null
}

export interface PermCard {
  owner: string
  mods?: readonly string[]
  builders: readonly string[]
  publicBuild?: boolean
}

export const isOwner = (card: Pick<PermCard, 'owner'>, name: string | undefined): boolean =>
  Boolean(name && name === card.owner)

export const isMod = (card: PermCard, name: string | undefined): boolean =>
  Boolean(name && (name === card.owner || card.mods?.includes(name)))

export const canManageMembers = (card: PermCard, name: string | undefined): boolean => isMod(card, name)

/** Effective build permission combining LuckPerms-style world role + WorldGuard-lite dimension policy. */
export function canBuildInDimension(
  card: PermCard,
  name: string | undefined,
  access: DimensionAccess = 'builders',
): boolean {
  if (!name) return false
  if (name === card.owner) return true
  if (access === 'locked') return false
  if (card.mods?.includes(name)) return true
  if (access === 'mods') return false
  return Boolean(card.publicBuild || card.builders.includes(name))
}
