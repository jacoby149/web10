import type { Hour } from './sky'
import { validSeed, parseWorld, type Cell, type WorldDocument } from './world'
import { WORLD_TYPES, type WorldType } from './terrain'

export interface Pose { position: Cell; yaw: number; pitch: number; flying: boolean }
export interface Saved { document: WorldDocument; blocks: number; pose: Pose | null; hour: Hour | null; at: number }
export interface Listing { type: WorldType; seed: number; blocks: number; at: number }

const PREFIX = 'web10-worlds:'
const keyOf = (type: WorldType, seed: number): string => `${PREFIX}${type}:${seed}`
const finite = (values: unknown[]): boolean => values.every(Number.isFinite)

function readPose(value: unknown): Pose | null {
  const pose = value as Partial<Pose> | null | undefined
  if (!pose || !Array.isArray(pose.position) || pose.position.length !== 3 || !finite([...pose.position, pose.yaw, pose.pitch])) return null
  return { position: pose.position, yaw: pose.yaw!, pitch: pose.pitch!, flying: pose.flying === true }
}

export function load(storage: Storage, type: WorldType, seed: number): Saved | null {
  try {
    const value = JSON.parse(storage.getItem(keyOf(type, seed)) ?? 'null') as Partial<Saved> | null
    const parsed = parseWorld(JSON.stringify(value?.document))
    if (!value || !parsed.ok || parsed.document.type !== type || parsed.document.seed !== seed) return null
    return { document: parsed.document, blocks: Number(value.blocks) || 0, pose: readPose(value.pose), hour: value.hour ?? null, at: Number(value.at) || 0 }
  } catch { return null }
}

/** False when the browser has no room or forbids storage. */
export function save(storage: Storage, saved: Saved): boolean {
  try { storage.setItem(keyOf(saved.document.type, saved.document.seed), JSON.stringify(saved)); return true } catch { return false }
}

export function forget(storage: Storage, type: WorldType, seed: number): void {
  try { storage.removeItem(keyOf(type, seed)) } catch { /* Nothing was kept, so nothing is left behind. */ }
}

/** Every world built on in this browser, newest first. */
export function list(storage: Storage): Listing[] {
  const found: Listing[] = []
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)!
      if (!key.startsWith(PREFIX)) continue
      const [type, text] = key.slice(PREFIX.length).split(':') as [WorldType, string]
      const seed = Number(text)
      if (!WORLD_TYPES.includes(type) || !validSeed(seed)) continue
      const value = JSON.parse(storage.getItem(key)!) as Partial<Saved>
      found.push({ type, seed, blocks: Number(value.blocks) || 0, at: Number(value.at) || 0 })
    }
  } catch { /* Show what could be read. */ }
  return found.sort((a, b) => b.at - a.at)
}
