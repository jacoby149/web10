import { readRuns, type Run } from './ledger'
import type { Net } from './online'
import type { Hour } from './sky'
import { validSeed, parseWorld, type Cell, type WorldDocument } from './world'
import { WORLD_TYPES, type WorldType } from './terrain'

export interface Pose { position: Cell; yaw: number; pitch: number; flying: boolean }
/** Several saves can grow from one world number, told apart by `slot`. The first has none. */
export interface Place { type: WorldType; seed: number; slot: string }
export interface Saved {
  document: WorldDocument; blocks: number; pose: Pose | null; hour: Hour | null; at: number
  name?: string
  /** Blocks this person changed, and blocks others did, each with its time. Older saves have neither. */
  own?: Run[]; others?: Run[]
  net?: Net | null
}
export interface Listing extends Place { blocks: number; at: number; name: string; gid: string | null; account: string | null }

const PREFIX = 'web10-worlds:'
const WORLD_TYPE_NAMES: Record<WorldType, string> = { skylands: 'Skylands', island: 'Island', meadow: 'Meadow' }
export const defaultWorldName = (type: WorldType): string => `My ${WORLD_TYPE_NAMES[type]}`
export const poseSignature = (pose: Pose, hour: Hour | null, blocks: number, name: string): string =>
  `${name}|${blocks}|${hour ?? ''}|${pose.position.map((v) => Math.round(v * 100) / 100).join(',')}|${Math.round(pose.yaw * 1000) / 1000}|${Math.round(pose.pitch * 1000) / 1000}|${pose.flying}`
const keyOf = (type: WorldType, seed: number, slot: string): string => `${PREFIX}${type}:${seed}${slot && `:${slot}`}`
export const validSlot = (slot: string): boolean => /^[a-z0-9-]{0,64}$/.test(slot)
const finite = (values: unknown[]): boolean => values.every(Number.isFinite)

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

export function load(storage: Storage, type: WorldType, seed: number, slot = ''): Saved | null {
  try {
    const value = JSON.parse(storage.getItem(keyOf(type, seed, slot)) ?? 'null') as Partial<Saved> | null
    const parsed = parseWorld(JSON.stringify(value?.document))
    if (!value || !parsed.ok || parsed.document.type !== type || parsed.document.seed !== seed) return null
    const saved: Saved = { document: parsed.document, blocks: Number(value.blocks) || 0, pose: readPose(value.pose), hour: value.hour ?? null, at: Number(value.at) || 0 }
    const own = readRuns(value.own), others = readRuns(value.others)
    if (own && others) Object.assign(saved, { own, others })
    if (typeof value.name === 'string') saved.name = value.name
    if (value.net) saved.net = readNet(value.net)
    return saved
  } catch { return null }
}

/** False when the browser has no room or forbids storage. */
export function save(storage: Storage, saved: Saved, slot = ''): boolean {
  try { storage.setItem(keyOf(saved.document.type, saved.document.seed, slot), JSON.stringify(saved)); return true } catch { return false }
}

export function forget(storage: Storage, type: WorldType, seed: number, slot = ''): void {
  try { storage.removeItem(keyOf(type, seed, slot)) } catch { /* Nothing was kept, so nothing is left behind. */ }
}

/** Every world built on in this browser, newest first. */
export function list(storage: Storage): Listing[] {
  const found: Listing[] = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)!
      if (!key.startsWith(PREFIX)) continue
      const [type, text, slot = ''] = key.slice(PREFIX.length).split(':') as [WorldType, string, string?]
      const seed = Number(text)
      if (!WORLD_TYPES.includes(type) || !validSeed(seed)) continue
      const value = JSON.parse(storage.getItem(key)!) as Partial<Saved>
      found.push({ type, seed, slot, blocks: Number(value.blocks) || 0, at: Number(value.at) || 0, name: typeof value.name === 'string' ? value.name : '', gid: value.net?.gid ?? null, account: value.net?.account ?? null })
    }
  } catch { /* Show what could be read. */ }
  return found.sort((a, b) => b.at - a.at)
}
