/** Pure helpers for per-world chat and teleporting to friends. */

export const CHAT_MAX_LEN = 300
export const CHAT_LIMIT = 100
const DAY = 86_400_000

export interface ChatWire {
  id: string
  text: string
  at: number
}

export interface ChatMessage extends ChatWire {
  author: string
  mine: boolean
}

/** Trim, strip control characters, and enforce the message length cap. */
export function cleanChatText(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX_LEN)
}

export function validChatId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9._:-]{1,64}$/.test(raw)
}

/** Validate an untrusted chat payload from WebRTC or web10. */
export function parseChatWire(raw: unknown, now = Date.now()): ChatWire | null {
  if (!raw || typeof raw !== 'object') return null
  const body = raw as Record<string, unknown>
  if (!validChatId(body.id)) return null
  const text = cleanChatText(body.text)
  if (!text) return null
  const at = typeof body.at === 'number' && Number.isFinite(body.at) && body.at >= 0 && body.at <= now + DAY
    ? Math.round(body.at)
    : now
  return { id: body.id, text, at }
}

/** Dedupe by `id`, sort oldest-first, and keep the newest `limit` messages. */
export function mergeChats(
  current: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
  limit = CHAT_LIMIT,
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>()
  for (const msg of current) byId.set(msg.id, msg)
  for (const msg of incoming) {
    if (!byId.has(msg.id)) byId.set(msg.id, msg)
  }
  const sorted = [...byId.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  return sorted.length > limit ? sorted.slice(sorted.length - limit) : sorted
}

export function formatChatTime(at: number): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

/** Bright, classic block-game chat colors for player names (readable on translucent dark gray). */
export const CHAT_COLORS: readonly string[] = [
  '#ff5555', // bright red
  '#55aaff', // bright blue
  '#55ff55', // bright green
  '#ffff55', // bright yellow
  '#ff55ff', // bright magenta
  '#55ffff', // bright aqua
  '#ffaa00', // bright gold
  '#ff77aa', // bright pink
]

export function chatColor(author: string): string {
  let hash = 7
  for (let i = 0; i < author.length; i += 1) {
    hash = (hash * 31 + author.charCodeAt(i)) >>> 0
  }
  return CHAT_COLORS[hash % CHAT_COLORS.length]!
}

/** A spot 2 blocks away from a friend, facing them. */
export function teleportSpot(
  at: readonly [number, number, number],
  friendYaw: number,
): { position: [number, number, number]; yaw: number } {
  const dx = -Math.sin(friendYaw) * 2
  const dz = -Math.cos(friendYaw) * 2
  return {
    position: [at[0] + dx, at[1], at[2] + dz],
    yaw: Math.atan2(dx, dz),
  }
}
