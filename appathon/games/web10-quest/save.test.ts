import { describe, expect, it } from 'vitest'
import {
  SLOT_ORDER,
  createInitialState,
  ensureChunk,
  getCellAt,
  movePlayer,
  type DreamState,
} from './engine'
import {
  LOCAL_SAVE_KEY,
  SAVE_SCHEMA_VERSION,
  SAVE_SERVICE,
  SHARE_TAG,
  decideSync,
  deserializeVisitedWorld,
  deserializeWorld,
  describeSave,
  groupCreator,
  normalizeUsername,
  parseVisitId,
  parseWorldSave,
  readLocalSave,
  sameProgress,
  serializeWorld,
  shareGroupId,
  shareGroupName,
  writeLocalSave,
  type WorldSave,
} from './save'

function playedState(): DreamState {
  const s = createInitialState('alien', 424242, 'world-abc', 2)
  s.playerX = 11
  s.playerY = 9
  s.px = 11.5
  s.py = 9.5
  s.kills = 4
  s.gold = 90
  s.bombs = 7
  s.clearedDungeonIds.add('w2-d0')
  s.openedChestKeys.add('chest-1')
  s.metVillagerKeys.add('villager-9')
  s.usedShrineKeys.add('3,4')
  s.villagesFound.add('village-2-1')
  s.defeatedKeys.add('enemy-1')
  s.facing = 'left'
  return s
}

describe('Web10 Quest save document v2 (with v1 upgrade)', () => {
  it('saves v2 schema with World tier, mutators, A/B loadout, bag, and dungeon deltas', () => {
    const save = serializeWorld(playedState(), { username: 'alice', provider: 'api.web10.app' }, new Date('2026-12-27T10:00:00Z'))
    expect(save.schema_version).toBe(2)
    expect(save.world_tier).toBe(2)
    expect(save.mutators.length).toBeGreaterThanOrEqual(1)
    expect(save.hero.slotA.id).toBeTruthy()
    expect(save.hero.slotB.id).toBeTruthy()
    expect(save.world_deltas.clearedDungeonIds).toEqual(['w2-d0'])
    expect(SAVE_SERVICE).toBe('web10_dreamcast_worlds')
  })

  it('loads saves written before the Ranger was renamed, with progress intact', () => {
    const save = JSON.parse(JSON.stringify(serializeWorld(createInitialState('ranger', 424242, 'world-ranger', 2))))
    const old = structuredClone(save) as unknown as { hero: { heroClass: string } }
    old.hero.heroClass = 'saiyan'
    expect(parseWorldSave(old)).toEqual(save)
    old.hero.heroClass = 'wizard'
    expect(parseWorldSave(old)).toBeNull()
  })

  it('auto-upgrades legacy v1 saves cleanly without losing progress', () => {
    const base = serializeWorld(createInitialState('ranger', 123, 'legacy-world', 1))
    const v1 = {
      schema_version: 1,
      world_id: base.world_id,
      seed: base.seed,
      owner: null,
      hero: {
        heroClass: base.hero.heroClass,
        playerX: 14,
        playerY: 12,
        facing: 'right',
        level: 3,
        xp: 10,
        hp: 50,
        maxHp: 90,
        kills: 7,
        equipped: base.hero.equipped,
        stats: base.hero.stats,
      },
      world_deltas: {
        villagesFound: ['village-0-0'],
        defeatedKeys: ['old-foe'],
        openedChestKeys: ['old-chest'],
        metVillagerKeys: [],
        usedShrineKeys: [],
      },
      updated_at: '2026-12-20T00:00:00.000Z',
    }
    const upgraded = parseWorldSave(v1)
    expect(upgraded).not.toBeNull()
    expect(upgraded!.schema_version).toBe(2)
    expect(upgraded!.world_tier).toBe(1)
    expect(upgraded!.hero.playerX).toBe(14)
    expect(upgraded!.hero.kills).toBe(7)
    expect(upgraded!.hero.slotA.id).toBeTruthy()
    expect(upgraded!.hero.slotB.id).toBeTruthy()
    expect(upgraded!.world_deltas.defeatedKeys).toEqual(['old-foe'])
  })

  it('never stores transient combat arrays, projectiles, or chunk caches', () => {
    const s = playedState()
    s.texts.push({ x: 1, y: 1, vy: -1, life: 1, maxLife: 1, text: 'SECRET_DMG', color: '#fff' })
    s.banner = 'secret banner line'
    s.animTick = 98765
    const text = JSON.stringify(serializeWorld(s))
    for (const needle of ['projectiles', 'slashes', 'SECRET_DMG', 'secret banner line', '98765', 'chunks', 'zoneEnemies']) {
      expect(text, needle).not.toContain(needle)
    }
  })

  it('round-trips through JSON identically and regenerates matching terrain', () => {
    const original = playedState()
    const restored = deserializeWorld(parseWorldSave(JSON.parse(JSON.stringify(serializeWorld(original))))!)
    expect(restored.worldId).toBe('world-abc')
    expect(restored.worldTier).toBe(2)
    expect(restored.gold).toBe(90)
    expect(restored.bombs).toBe(7)
    expect(restored.clearedDungeonIds.has('w2-d0')).toBe(true)
    expect(Object.keys(restored.equipped)).toEqual(SLOT_ORDER)
    expect(getCellAt(restored, 8, 8).tile).toBe(getCellAt(original, 8, 8).tile)
    expect(ensureChunk(restored, 0, 0).villageCenter).toEqual(ensureChunk(original, 0, 0).villageCenter)
  })

  it('rejects corrupt, tampered or future schema_version=3 documents', () => {
    const good = JSON.parse(JSON.stringify(serializeWorld(playedState())))
    expect(parseWorldSave(good)).not.toBeNull()
    const bad = (mutate: (doc: any) => void) => { const d = structuredClone(good); mutate(d); return parseWorldSave(d) }
    expect(parseWorldSave(null)).toBeNull()
    expect(bad((d) => { d.schema_version = 3 })).toBeNull()
    expect(bad((d) => { d.seed = 'x' })).toBeNull()
    expect(bad((d) => { d.hero.heroClass = 'wizard' })).toBeNull()
    expect(bad((d) => { d.hero.playerX = 1.5 })).toBeNull()
    expect(bad((d) => { delete d.hero.equipped.sword })).toBeNull()
    expect(bad((d) => { d.updated_at = 'yesterday' })).toBeNull()
    expect(bad((d) => { d.owner = { username: '' } })).toBeNull()
  })

  it('keeps localStorage autosave working cleanly', () => {
    const data = new Map<string, string>()
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) }, removeItem: (k: string) => { data.delete(k) } }
    const save = serializeWorld(playedState())
    expect(writeLocalSave(store, save)).toBe(true)
    expect(readLocalSave(store)).toEqual(save)
    data.set(LOCAL_SAVE_KEY, '{bad')
    expect(readLocalSave(store)).toBeNull()
  })
})

describe('Web10 Quest sync, share, and visit helpers', () => {
  const at = (iso: string, mutate?: (s: DreamState) => void, world = 'world-abc'): WorldSave => {
    const s = createInitialState('ranger', 99, world)
    mutate?.(s)
    return serializeWorld(s, null, new Date(iso))
  }
  const T1 = '2026-12-27T10:00:00Z'
  const T2 = '2026-12-27T11:00:00Z'
  const kills = (n: number) => (s: DreamState) => { s.kills = n }

  it('handles sync decisions safely', () => {
    expect(decideSync(null, [], false).action).toBe('noop')
    expect(decideSync(at(T1), [], false).action).toBe('push')
    const remote = at(T2, kills(9))
    expect(decideSync(at(T1, kills(2)), [remote], false)).toEqual({ action: 'pull', remote })
    expect(decideSync(at(T1, kills(2)), [remote], true)).toEqual({ action: 'ask', remote })
    expect(sameProgress(at(T1), { ...at(T2), owner: { username: 'a', provider: 'p' } })).toBe(true)
  })

  it('formats save descriptions with World tier and Vault count', () => {
    expect(describeSave(at(T1, kills(3)))).toMatch(/^Ranger Lv\.1 · W1 \(0\/8\) · 3 KO/)
    expect(SAVE_SCHEMA_VERSION).toBe(2)
  })

  it('derives deterministic share groups and parses safe visit links', () => {
    expect(SHARE_TAG).toBe('web10-dreamcast-share')
    expect(shareGroupName('Doc_ABC 123')).toBe('dreamcast-doc-abc-123')
    const gid = shareGroupId({ username: 'alice', provider: 'api.web10.app' }, 'doc-42')
    expect(groupCreator(gid)).toBe('alice')
    expect(normalizeUsername(' @Ada-Lovelace ')).toBe('ada-lovelace')
    expect(normalizeUsername('anyone')).toBeNull()
    expect(parseVisitId('?visit=doc-abc_123.v1')).toBe('doc-abc_123.v1')
    expect(parseVisitId('?visit=../evil')).toBeNull()

    const visited = deserializeVisitedWorld(serializeWorld(playedState(), { username: 'alice', provider: 'api.web10.app' }), 'alice')
    expect(visited.banner).toContain('@alice')
    expect(visited.banner).toContain('read-only')
    movePlayer(visited, 1, 0, { readOnly: true })
  })
})
