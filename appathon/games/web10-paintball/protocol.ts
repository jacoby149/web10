import { readLook, type Look } from './look'
import type { V3 } from './physics'

export const PROTOCOL = 1
export const SEATS = 8
export interface Pose { p: V3; v: V3; yaw: number; pitch: number; n: number }
export interface Seat { id: string; name: string; look: Look; bot: boolean; slot: number; points: number; taken: number }
export type Phase = 'play' | 'results'
export interface Table { map: string; phase: Phase; left: number; round: number; seats: Seat[]; host: string }

export type ToHost =
  | { t: 'hello'; version: number; name: string; look: Look }
  | { t: 'pose'; pose: Pose }
  | { t: 'throw'; ball: number; p: V3; v: V3 }
  | { t: 'hit'; ball: number; on: string; at: V3; bank: boolean }
  | { t: 'bye' }
export type ToGuest =
  | { t: 'table'; you: string; table: Table }
  | { t: 'no'; why: 'full' | 'version' }
  | { t: 'poses'; all: Array<{ id: string; pose: Pose }> }
  | { t: 'threw'; by: string; ball: number; p: V3; v: V3 }
  | { t: 'splat'; by: string; on: string; ball: number; at: V3; push: V3; bank: boolean; points: number }
  | { t: 'bye' }

const FAR = 500
const number = (v: unknown, limit = FAR): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit
const count = (v: unknown, limit: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= limit
const vector = (v: unknown, limit = FAR): v is V3 => Array.isArray(v) && v.length === 3 && v.every((part) => number(part, limit))
const text = (v: unknown, limit = 200): v is string => typeof v === 'string' && v.length > 0 && v.length <= limit
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** Names are shown to strangers: one short line, nothing invisible. */
export const cleanName = (v: string): string => v.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 24) || 'Someone'

function readPose(v: unknown): Pose | null {
  return record(v) && vector(v.p) && vector(v.v, 100) && number(v.yaw, 1e5) && number(v.pitch, 2) && count(v.n, 1e9) ? { p: v.p, v: v.v, yaw: v.yaw, pitch: v.pitch, n: v.n } : null
}
function readSeat(v: unknown): Seat | null {
  if (!record(v) || !text(v.id) || !text(v.name) || typeof v.bot !== 'boolean' || !count(v.slot, 99) || !count(v.points, 1e5) || !count(v.taken, 1e5)) return null
  const look = readLook(v.look)
  return look && { id: v.id, name: cleanName(v.name), look, bot: v.bot, slot: v.slot, points: v.points, taken: v.taken }
}

/** Another browser wrote these. Anything odd is dropped whole. */
export function readToHost(v: unknown): ToHost | null {
  if (!record(v)) return null
  if (v.t === 'bye') return { t: 'bye' }
  if (v.t === 'pose') { const pose = readPose(v.pose); return pose && { t: 'pose', pose } }
  if (v.t === 'throw') return count(v.ball, 1e9) && vector(v.p) && vector(v.v, 100) ? { t: 'throw', ball: v.ball, p: v.p, v: v.v } : null
  if (v.t === 'hit') return count(v.ball, 1e9) && text(v.on) && vector(v.at) && typeof v.bank === 'boolean' ? { t: 'hit', ball: v.ball, on: v.on, at: v.at, bank: v.bank } : null
  if (v.t === 'hello') { const look = readLook(v.look); return look && count(v.version, 1e6) && text(v.name) ? { t: 'hello', version: v.version, name: cleanName(v.name), look } : null }
  return null
}

export function readToGuest(v: unknown, maps: readonly string[]): ToGuest | null {
  if (!record(v)) return null
  if (v.t === 'bye') return { t: 'bye' }
  if (v.t === 'no') return v.why === 'full' || v.why === 'version' ? { t: 'no', why: v.why } : null
  if (v.t === 'threw') return text(v.by) && count(v.ball, 1e9) && vector(v.p) && vector(v.v, 100) ? { t: 'threw', by: v.by, ball: v.ball, p: v.p, v: v.v } : null
  if (v.t === 'splat') return text(v.by) && text(v.on) && count(v.ball, 1e9) && vector(v.at) && vector(v.push, 60) && typeof v.bank === 'boolean' && count(v.points, 1e5) ? { t: 'splat', by: v.by, on: v.on, ball: v.ball, at: v.at, push: v.push, bank: v.bank, points: v.points } : null
  if (v.t === 'poses') {
    if (!Array.isArray(v.all) || v.all.length > SEATS) return null
    const all = v.all.flatMap((item) => { const pose = record(item) && text(item.id) ? readPose(item.pose) : null; return pose ? [{ id: item.id as string, pose }] : [] })
    return all.length === v.all.length ? { t: 'poses', all } : null
  }
  if (v.t === 'table' && text(v.you) && record(v.table)) {
    const { map, phase, left, round, seats, host } = v.table
    if (!text(map) || !maps.includes(map) || (phase !== 'play' && phase !== 'results') || !count(left, 36e5) || !count(round, 1e6) || !text(host) || !Array.isArray(seats) || seats.length > SEATS) return null
    const read = seats.map(readSeat)
    return read.every((seat) => seat !== null) ? { t: 'table', you: v.you, table: { map, phase, left, round, seats: read, host } } : null
  }
  return null
}
