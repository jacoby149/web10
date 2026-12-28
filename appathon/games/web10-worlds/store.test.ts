import { describe, expect, it } from 'vitest'
import { BRICK } from './blocks'
import { forget, forgetLegacy, isNameTaken, list, load, pickWorldName, save, seedFromName, uniqueWorldName, type Saved } from './store'
import { World } from './world'

function memory(room = Infinity): Storage {
  const kept = new Map<string, string>()
  return {
    get length() { return kept.size },
    key: (i) => [...kept.keys()][i] ?? null,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => { if (value.length > room) throw new Error('QuotaExceededError'); kept.set(key, value) },
    removeItem: (key) => { kept.delete(key) },
    clear: () => kept.clear(),
  }
}

function built(seed: number, at: number): Saved {
  const world = new World(seed)
  world.edit([[4, 30, -2, BRICK]])
  return { document: world.serialize(), blocks: world.changed(), pose: { position: [1, 20, 3], yaw: 1, pitch: 0, flying: true }, hour: 'dusk', at }
}

describe('keeping worlds in this browser', () => {
  it('derives deterministic seeds from world names', () => {
    expect(seedFromName('Castle')).toBe(seedFromName('  castle  '))
    expect(seedFromName('Castle')).not.toBe(seedFromName('Forest'))
  })

  it('prevents overlapping world names (case-insensitive, ignoring retired saves)', () => {
    const existing = [
      { name: 'Cedar Ridge', seed: 1, slot: '', retired: false },
      { name: 'Old Place', seed: 2, slot: '', retired: true },
    ]
    expect(isNameTaken('  cedar   ridge ', existing)).toBe(true)
    expect(isNameTaken('Cedar Ridge', existing, { seed: 1, slot: '' })).toBe(false)
    expect(isNameTaken('Old Place', existing)).toBe(false)
    expect(uniqueWorldName('Cedar Ridge', existing)).toBe('Cedar Ridge 2')
    const picked = pickWorldName(existing)
    expect(isNameTaken(picked, existing)).toBe(false)
  })

  it('brings back a v2 build, lists newest first, and forgets', () => {
    const storage = memory()
    const saved = built(5, 100)
    expect(save(storage, saved)).toBe(true)
    save(storage, built(6, 200))
    storage.setItem('something-else', 'x')
    expect(load(storage, 5)).toEqual(saved)
    expect(load(storage, 999)).toBeNull()
    expect(list(storage).map(({ seed, blocks }) => [seed, blocks])).toEqual([[6, 1], [5, 1]])
    forget(storage, 6)
    expect(list(storage)).toHaveLength(1)
  })

  it('lists version 1 saves as retired, refuses to load them, and lets them be removed', () => {
    const storage = memory()
    storage.setItem('web10-worlds:old:5', JSON.stringify({
      document: { format: 'web10-worlds', version: 1, terrain: 1, seed: 5, size: [128, 64, 128], edits: [] },
      blocks: 12,
      name: 'Old place',
      at: 50,
    }))
    expect(load(storage, 5)).toBeNull()
    const entries = list(storage)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ name: 'Old place', retired: true, legacyKey: 'web10-worlds:old:5' })
    forgetLegacy(storage, 'web10-worlds:old:5')
    expect(list(storage)).toEqual([])
  })

  it('survives a full browser and damaged records', () => {
    expect(save(memory(10), built(5, 1))).toBe(false)
    const storage = memory()
    storage.setItem('web10-worlds:v2:5', '{"document":')
    expect(load(storage, 5)).toBeNull()
    expect(list(storage)).toEqual([])
    storage.setItem('web10-worlds:v2:5', JSON.stringify({ ...built(5, 1), pose: { position: [null, 1, 1] } }))
    expect(load(storage, 5)?.pose).toBeNull()
  })
})
