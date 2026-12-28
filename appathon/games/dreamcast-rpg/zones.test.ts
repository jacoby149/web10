import { describe, expect, it } from 'vitest'
import {
  generateDungeonFloor,
  generateHouseInterior,
  generateSecretCellar,
  getDungeonEntrances,
  isReachable,
  rollWorldMutators,
} from './zones'

describe('DreamCast RPG 8-Dungeon Zelda generator & interiors', () => {
  it('places 8 Vault entrances around spawn and every single dungeon is BFS-solvable', () => {
    const entrances = getDungeonEntrances(20150126, 1)
    expect(entrances).toHaveLength(8)
    for (let i = 0; i < 8; i++) {
      const z = generateDungeonFloor(20150126, 1, i)
      expect(z.kind).toBe('dungeon')
      // Small Key MUST be reachable BEFORE unlocking the Boss Gate
      expect(isReachable(z, z.spawnX, z.spawnY, z.keyPos!.x, z.keyPos!.y, false), `dungeon ${i} key`).toBe(true)
      // Boss Chamber must be blocked WITHOUT the key and reachable WITH the key
      expect(isReachable(z, z.spawnX, z.spawnY, z.bossPos!.x, z.bossPos!.y, false), `dungeon ${i} boss locked`).toBe(false)
      expect(isReachable(z, z.spawnX, z.spawnY, z.bossPos!.x, z.bossPos!.y, true), `dungeon ${i} boss unlocked`).toBe(true)
      // Secret room is blocked normally and reachable when the cracked wall is bombed
      expect(isReachable(z, z.spawnX, z.spawnY, 34.5, 4.5, false, false), `dungeon ${i} secret sealed`).toBe(false)
      expect(isReachable(z, z.spawnX, z.spawnY, 34.5, 4.5, false, true), `dungeon ${i} secret bombed`).toBe(true)
    }
  })

  it('generates Forge, Alchemist, and secret Cellar cottages in Nepron Vale', () => {
    expect(generateHouseInterior(20150126, 1, 4, 4).houseKind).toBe('forge')
    expect(generateHouseInterior(20150126, 1, 12, 4).houseKind).toBe('alchemist')
    const cellarHouse = generateHouseInterior(20150126, 1, 4, 12)
    expect(cellarHouse.houseKind).toBe('cellar')
    expect(cellarHouse.trapdoorPos).toBeDefined()

    const cellar = generateSecretCellar(20150126, 1, 4, 12)
    expect(cellar.kind).toBe('cellar')
    expect(isReachable(cellar, cellar.spawnX, cellar.spawnY, 8.5, 2, false, false)).toBe(false)
    expect(isReachable(cellar, cellar.spawnX, cellar.spawnY, 8.5, 2, false, true)).toBe(true)
  })

  it('stacks Mayhem mutators starting in World 2', () => {
    expect(rollWorldMutators(20150126, 1)).toEqual([])
    expect(rollWorldMutators(20150126, 2).length).toBeGreaterThanOrEqual(2)
    expect(rollWorldMutators(20150126, 5)).toHaveLength(3)
  })
})
