import { describe, expect, it } from 'vitest'
import { BRICK } from './blocks'
import { defaultWorldName, forget, list, load, poseSignature, save, type Saved } from './store'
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

  it('gives friendly default names and detects pose changes for continuous autosave', () => {
    expect(defaultWorldName('skylands')).toBe('My Skylands')
    expect(defaultWorldName('island')).toBe('My Island')
    expect(defaultWorldName('meadow')).toBe('My Meadow')
    const base = { position: [10, 20, 30] as [number, number, number], yaw: 1.2345, pitch: -0.1, flying: false }
    const same = poseSignature(base, 'morning', 0, 'Treehouse Bay')
    expect(poseSignature({ ...base, position: [10.004, 20, 30] }, 'morning', 0, 'Treehouse Bay')).toBe(same)
    expect(poseSignature({ ...base, position: [11, 20, 30] }, 'morning', 0, 'Treehouse Bay')).not.toBe(same)
    expect(poseSignature({ ...base, flying: true }, 'morning', 0, 'Treehouse Bay')).not.toBe(same)
    expect(poseSignature(base, 'dusk', 0, 'Treehouse Bay')).not.toBe(same)
  })

  it('keeps a named empty world with its last pose so reload resumes where you left off', () => {
    const storage = memory()
    const world = new World('island', 42)
    const pose = { position: [14.5, 22, 19.25] as [number, number, number], yaw: 0.75, pitch: -0.2, flying: false }
    expect(save(storage, { document: world.serialize(), blocks: 0, pose, hour: 'noon', at: 500, name: 'Treehouse Bay' }, 'slot-a')).toBe(true)
    const loaded = load(storage, 'island', 42, 'slot-a')
    expect(loaded?.name).toBe('Treehouse Bay')
    expect(loaded?.pose).toEqual(pose)
    expect(list(storage)[0]).toMatchObject({ type: 'island', seed: 42, slot: 'slot-a', name: 'Treehouse Bay', blocks: 0 })
  })
})
