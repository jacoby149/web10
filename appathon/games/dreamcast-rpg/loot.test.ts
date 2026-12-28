import { describe, expect, it } from 'vitest'
import { RARITY_ORDER, generateItem, itemPower, makeStarterLoadout } from './loot'
import { MADLIB_PERMUTATION_COUNT, generateWorldQuestline } from './quests'
import { DUNGEON_THEMES } from './zones'

const seeded = (seed: number) => {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
}

describe('Borderlands × WoW loot permutations', () => {
  it('supports all 6 rarity tiers from Common through Legendary and Mythic', () => {
    expect(RARITY_ORDER).toEqual(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'])
    const common = generateItem('c', 'sword', 5, seeded(1), 'common')
    const legendary = generateItem('l', 'sword', 5, seeded(1), 'legendary')
    const mythic = generateItem('m', 'sword', 5, seeded(1), 'mythic')
    expect(itemPower(mythic)).toBeGreaterThan(itemPower(legendary))
    expect(itemPower(legendary)).toBeGreaterThan(itemPower(common))
    expect(legendary.redText).toBeTruthy()
    expect(mythic.affix).toBeTruthy()
  })

  it('produces rich starter A/B loadouts for both Saiyan and Alien', () => {
    const s = makeStarterLoadout('saiyan', seeded(9))
    const a = makeStarterLoadout('alien', seeded(9))
    expect(s.slotA.kind).toBe('blade')
    expect(s.slotB.kind).toBe('blaster')
    expect(s.bag.some((i) => i.kind === 'spoon' && i.affix === 'reflect')).toBe(true)
    expect(a.slotA.kind).toBe('lance')
    expect(a.bag.some((i) => i.kind === 'persuade_horn')).toBe(true)
  })
})

describe('Mad-Libs 729M questline permutations', () => {
  it('has 30^6 = 729,000,000 story permutations and generates distinct worlds deterministically', () => {
    expect(MADLIB_PERMUTATION_COUNT).toBe(729_000_000)
    const names = DUNGEON_THEMES.map((t) => t.name)
    const a1 = generateWorldQuestline(20150126, 1, names)
    const a2 = generateWorldQuestline(20150126, 1, names)
    const b = generateWorldQuestline(987654, 1, names)
    expect(a1).toEqual(a2)
    expect(a1.combinationId).not.toBe(b.combinationId)
    expect(a1.saga.length).toBeGreaterThan(40)
    expect(a1.quests.some((q) => q.kind === 'clear_dungeons' && q.target === 8)).toBe(true)
  })
})
