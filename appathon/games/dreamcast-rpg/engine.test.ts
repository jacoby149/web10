import { describe, expect, it } from 'vitest'
import {
  SLOT_ORDER,
  createInitialState,
  ensureChunk,
  generateChunk,
  getCellAt,
  movePlayer,
  performCombatAction,
  resolveLoot,
} from './engine'

describe('DreamCast RPG infinite chunk engine', () => {
  it('spawns a stable starting village at chunk (0,0) with all 10 gear slots', () => {
    const s = createInitialState('saiyan', 20150126)
    expect(Object.keys(s.equipped)).toEqual(SLOT_ORDER)
    const home = ensureChunk(s, 0, 0)
    expect(home.villageCenter).not.toBeNull()
    expect(home.villagers.length).toBeGreaterThanOrEqual(2)
    expect(home.cells[8]![8]!.tile).toBe('well')
  })

  it('generates identical chunks deterministically including negative coordinates', () => {
    const a = generateChunk(999, -3, 4)
    const b = generateChunk(999, -3, 4)
    expect(a.cells.map((r) => r.map((c) => c.tile))).toEqual(b.cells.map((r) => r.map((c) => c.tile)))
    expect(a.villageCenter).toEqual(b.villageCenter)

    const s = createInitialState('alien', 999)
    expect(getCellAt(s, -45, -22).biome).toBeDefined()
  })

  it('triggers combat, drops gear, persists defeated state, and swaps equipment', () => {
    const s = createInitialState('saiyan', 20150126)
    const home = ensureChunk(s, 0, 0)
    const foe = home.enemies[0]!
    s.playerX = foe.x - 1
    s.playerY = foe.y
    // Ensure adjacent cell is walkable for the test
    home.cells[foe.y]![foe.x - 1]!.tile = 'grass'
    const step = movePlayer(s, 1, 0)
    expect(step.event).toBe('combat')

    foe.hp = 1
    performCombatAction(s, 'melee', 0.05)
    expect(s.mode).toBe('loot')
    expect(s.defeatedKeys.has(foe.key)).toBe(true)

    const drop = s.pendingLoot!.item
    resolveLoot(s, true)
    expect(s.equipped[drop.slot].id).toBe(drop.id)
  })
})
