import { describe, expect, it } from 'vitest'
import { BRICK } from './blocks'
import { forget, list, load, save, type Saved } from './store'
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
  const world = new World('meadow', seed)
  world.edit([[60, 30, 60, BRICK]])
  return { document: world.serialize(), blocks: world.changed(), pose: { position: [1, 20, 3], yaw: 1, pitch: 0, flying: true }, hour: 'dusk', at }
}

describe('keeping worlds in this browser', () => {
  it('brings back a build, lists newest first, and forgets', () => {
    const storage = memory()
    const saved = built(5, 100)
    expect(save(storage, saved)).toBe(true)
    save(storage, built(6, 200))
    storage.setItem('something-else', 'x')
    expect(load(storage, 'meadow', 5)).toEqual(saved)
    expect(load(storage, 'island', 5)).toBeNull()
    expect(list(storage).map(({ seed, blocks }) => [seed, blocks])).toEqual([[6, 1], [5, 1]])
    forget(storage, 'meadow', 6)
    expect(list(storage)).toHaveLength(1)
  })

  it('survives a full browser and damaged records', () => {
    expect(save(memory(10), built(5, 1))).toBe(false)
    const storage = memory()
    storage.setItem('web10-worlds:meadow:5', '{"document":')
    expect(load(storage, 'meadow', 5)).toBeNull()
    expect(list(storage)).toEqual([])
    storage.setItem('web10-worlds:meadow:5', JSON.stringify({ ...built(5, 1), pose: { position: [null, 1, 1] } }))
    expect(load(storage, 'meadow', 5)?.pose).toBeNull()
  })
})
