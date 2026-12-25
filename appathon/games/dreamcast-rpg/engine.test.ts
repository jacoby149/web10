import { describe, expect, it } from 'vitest'
import {
  SLOT_ORDER,
  createInitialState,
  movePlayer,
  performCombatAction,
  resolveLoot,
} from './engine'

describe('DreamCast RPG engine', () => {
  it('initializes with all 10 equipment slots and living enemies including a boss', () => {
    const s = createInitialState('saiyan', 42)
    expect(Object.keys(s.equipped)).toEqual(SLOT_ORDER)
    expect(s.enemies.some((e) => e.boss)).toBe(true)
    expect(s.stats.attack).toBeGreaterThan(0)
  })

  it('triggers combat when stepping onto an enemy and awards loot on victory', () => {
    const s = createInitialState('saiyan', 42)
    const foe = s.enemies[0]!
    s.playerX = foe.x - 1
    s.playerY = foe.y
    const step = movePlayer(s, 1, 0)
    expect(step.event).toBe('combat')
    expect(s.mode).toBe('combat')

    foe.hp = 1
    performCombatAction(s, 'melee', 0.1)
    expect(s.mode).toBe('loot')
    expect(s.pendingLoot).not.toBeNull()
    expect(s.kills).toBe(1)

    const drop = s.pendingLoot!.item
    resolveLoot(s, true)
    expect(s.mode).toBe('explore')
    expect(s.equipped[drop.slot].id).toBe(drop.id)
  })

  it('supports social check persuasion victory and salvage XP', () => {
    const s = createInitialState('alien', 7)
    const foe = s.enemies[0]!
    s.mode = 'combat'
    s.activeEnemyId = foe.id
    performCombatAction(s, 'social', 0.01)
    expect(s.mode).toBe('loot')
    const xpBefore = s.xp
    resolveLoot(s, false)
    expect(s.mode).toBe('explore')
    expect(s.xp).not.toBe(xpBefore)
  })

  it('locks the portal while the boss lives and opens it once defeated', () => {
    const s = createInitialState('saiyan', 42)
    s.playerX = 12
    s.playerY = 5
    const blocked = movePlayer(s, 1, 0)
    expect(blocked.event).toBe('portal-locked')

    for (const e of s.enemies) if (e.boss) e.alive = false
    s.playerX = 12
    s.playerY = 5
    const entered = movePlayer(s, 1, 0)
    expect(entered.event).toBe('next-dimension')
    expect(s.dimension).toBe(2)
  })
})
