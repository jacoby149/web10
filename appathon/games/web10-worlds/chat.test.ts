import { describe, expect, it } from 'vitest'
import { CHAT_COLORS, CHAT_MAX_LEN, chatColor, cleanChatText, mergeChats, parseChatWire, teleportSpot, type ChatMessage } from './chat'

describe('Web10 Worlds per-world chat helpers', () => {
  it('cleans control characters, collapses whitespace, and caps length', () => {
    expect(cleanChatText('  hi\n\tthere\u0007  ')).toBe('hi there')
    expect(cleanChatText('   ')).toBe('')
    expect(cleanChatText(123)).toBe('')
    expect(cleanChatText('a'.repeat(CHAT_MAX_LEN + 50))).toHaveLength(CHAT_MAX_LEN)
  })

  it('validates untrusted chat payloads and clamps future timestamps', () => {
    const now = 1_700_000_000_000
    expect(parseChatWire({ id: 'm1', text: 'hello world', at: now - 1000 }, now)).toEqual({ id: 'm1', text: 'hello world', at: now - 1000 })
    expect(parseChatWire({ id: 'm2', text: 'future', at: now + 999_999_999 }, now)).toEqual({ id: 'm2', text: 'future', at: now })
    expect(parseChatWire({ id: '', text: 'no id', at: now }, now)).toBeNull()
    expect(parseChatWire({ id: 'm3', text: '   ', at: now }, now)).toBeNull()
    expect(parseChatWire({ id: '../bad', text: 'nope', at: now }, now)).toBeNull()
    expect(parseChatWire(null, now)).toBeNull()
  })

  it('dedupes by id, sorts oldest-first, and enforces the cap', () => {
    const msg = (id: string, at: number, text = id): ChatMessage => ({ id, at, text, author: 'alice', mine: true })
    const merged = mergeChats([msg('b', 200), msg('a', 100)], [msg('b', 200, 'dup'), msg('c', 300)], 2)
    expect(merged.map((m) => [m.id, m.text])).toEqual([['b', 'b'], ['c', 'c']])
  })

  it('assigns deterministic bright colors to player names', () => {
    const alice = chatColor('alice')
    expect(CHAT_COLORS).toContain(alice)
    expect(chatColor('alice')).toBe(alice)
    expect(chatColor('')).toBe(CHAT_COLORS[7 % CHAT_COLORS.length])
  })

  it('computes a teleport spot 2 blocks in front of a friend facing them', () => {
    const spot = teleportSpot([10, 20, 10], 0)
    expect(spot.position[0]).toBeCloseTo(10)
    expect(spot.position[1]).toBe(20)
    expect(spot.position[2]).toBeCloseTo(8)
    // Facing back toward [10, 20, 10] from [10, 20, 8] means looking along +z (yaw = ±π).
    expect(Math.abs(Math.cos(spot.yaw) + 1)).toBeLessThan(1e-6)
  })
})
