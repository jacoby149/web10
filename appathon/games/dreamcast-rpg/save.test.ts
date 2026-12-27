import { describe, expect, it } from 'vitest'
import {
  SLOT_ORDER,
  createInitialState,
  ensureChunk,
  getCellAt,
  movePlayer,
  performCombatAction,
  resolveLoot,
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

/** A mid-adventure state: moved, won a fight, equipped loot, opened a chest, met a villager. */
function playedState(): DreamState {
  const s = createInitialState('alien', 424242, 'world-abc')
  const home = ensureChunk(s, 0, 0)
  const foe = home.enemies[0]!
  s.playerX = foe.x - 1
  s.playerY = foe.y
  home.cells[foe.y]![foe.x - 1]!.tile = 'grass'
  movePlayer(s, 1, 0)
  foe.hp = 1
  performCombatAction(s, 'melee', 0.05)
  resolveLoot(s, true)
  s.openedChestKeys.add('chest-1')
  s.metVillagerKeys.add('villager-9')
  s.usedShrineKeys.add('3,4')
  s.villagesFound.add('village-2-1')
  s.facing = 'left'
  return s
}

describe('DreamCast RPG save document', () => {
  it('has the shape future multiplayer reads: world, owner, hero and deltas', () => {
    const save = serializeWorld(playedState(), { username: 'alice', provider: 'api.web10.app' }, new Date('2026-12-27T10:00:00Z'))
    expect(Object.keys(save)).toEqual(['schema_version', 'world_id', 'seed', 'owner', 'hero', 'world_deltas', 'updated_at'])
    expect(save).toMatchObject({ schema_version: 1, world_id: 'world-abc', seed: 424242, owner: { username: 'alice', provider: 'api.web10.app' }, updated_at: '2026-12-27T10:00:00.000Z' })
    expect(Object.keys(save.hero)).toEqual(['heroClass', 'playerX', 'playerY', 'facing', 'level', 'xp', 'hp', 'maxHp', 'kills', 'equipped', 'stats'])
    expect(Object.keys(save.world_deltas)).toEqual(['villagesFound', 'defeatedKeys', 'openedChestKeys', 'metVillagerKeys', 'usedShrineKeys'])
    expect(SAVE_SERVICE).toBe('web10_dreamcast_worlds')
  })

  it('never stores transient UI, enemy or chunk caches', () => {
    const s = playedState()
    s.activeEnemy = ensureChunk(s, 0, 0).enemies[0]!
    s.pendingLoot = { item: s.equipped.sword, sourceName: 'x', xpGained: 1, leveledUp: false }
    s.combatLog = [{ text: 'secret log line', tone: 'info' }]
    s.banner = 'secret banner line'
    s.animTick = 98765
    const text = JSON.stringify(serializeWorld(s))
    for (const needle of ['activeEnemy', 'pendingLoot', 'combatLog', 'banner', 'animTick', 'chunks', 'secret log line', 'secret banner line', '98765']) {
      expect(text, needle).not.toContain(needle)
    }
  })

  it('round-trips through JSON: Sets, equipment, stats and world deltas survive', () => {
    const original = playedState()
    const json = JSON.stringify(serializeWorld(original, null))
    const parsed = parseWorldSave(JSON.parse(json))
    expect(parsed).not.toBeNull()
    const restored = deserializeWorld(parsed!)

    expect(restored.worldId).toBe('world-abc')
    expect(restored.seed).toBe(424242)
    expect(restored.heroClass).toBe('alien')
    expect([restored.playerX, restored.playerY]).toEqual([original.playerX, original.playerY])
    expect(restored.facing).toBe('left')
    expect([restored.level, restored.xp, restored.xpToNext, restored.hp, restored.maxHp, restored.kills])
      .toEqual([original.level, original.xp, original.xpToNext, original.hp, original.maxHp, original.kills])
    expect(Object.keys(restored.equipped)).toEqual(SLOT_ORDER)
    expect(restored.equipped).toEqual(original.equipped)
    expect(restored.stats).toEqual(original.stats)
    for (const key of ['villagesFound', 'defeatedKeys', 'openedChestKeys', 'metVillagerKeys', 'usedShrineKeys'] as const) {
      expect(restored[key], key).toBeInstanceOf(Set)
      expect([...restored[key]].sort(), key).toEqual([...original[key]].sort())
    }
    expect(restored.defeatedKeys.size).toBeGreaterThan(0)
    expect(restored.kills).toBe(1)
  })

  it('resumes in explore with fresh transient state and regenerates identical terrain', () => {
    const original = playedState()
    original.mode = 'combat'
    original.activeEnemy = ensureChunk(original, 0, 0).enemies[0]!
    const restored = deserializeWorld(parseWorldSave(JSON.parse(JSON.stringify(serializeWorld(original))))!)
    expect(restored.mode).toBe('explore')
    expect(restored.activeEnemy).toBeNull()
    expect(restored.pendingLoot).toBeNull()
    expect(restored.chunks).toBeInstanceOf(Map)
    for (const [x, y] of [[8, 8], [-30, 41], [60, -12]] as const) {
      expect(getCellAt(restored, x, y).tile).toBe(getCellAt(original, x, y).tile)
    }
    // A defeated foe stays defeated after the reload.
    const foe = [...original.defeatedKeys][0]!
    expect(restored.defeatedKeys.has(foe)).toBe(true)
  })

  it('is stable: serialising the restored world gives the same progress', () => {
    const a = serializeWorld(playedState(), null, new Date('2026-01-01T00:00:00Z'))
    const b = serializeWorld(deserializeWorld(parseWorldSave(JSON.parse(JSON.stringify(a)))!), null, new Date('2026-01-01T00:00:00Z'))
    expect(b).toEqual(a)
  })

  it('rejects corrupt, tampered or future-version documents instead of loading them', () => {
    const good = JSON.parse(JSON.stringify(serializeWorld(playedState())))
    expect(parseWorldSave(good)).not.toBeNull()
    const bad = (mutate: (doc: any) => void) => { const d = structuredClone(good); mutate(d); return parseWorldSave(d) }
    expect(parseWorldSave(null)).toBeNull()
    expect(parseWorldSave('nope')).toBeNull()
    expect(bad((d) => { d.schema_version = 2 })).toBeNull()
    expect(bad((d) => { d.seed = 'x' })).toBeNull()
    expect(bad((d) => { d.hero.heroClass = 'wizard' })).toBeNull()
    expect(bad((d) => { d.hero.playerX = 1.5 })).toBeNull()
    expect(bad((d) => { delete d.hero.equipped.sword })).toBeNull()
    expect(bad((d) => { d.hero.equipped.sword.slot = 'staff' })).toBeNull()
    expect(bad((d) => { d.hero.stats.attack = 'lots' })).toBeNull()
    expect(bad((d) => { d.world_deltas.defeatedKeys = 'all' })).toBeNull()
    expect(bad((d) => { d.world_deltas.defeatedKeys = [1] })).toBeNull()
    expect(bad((d) => { d.updated_at = 'yesterday' })).toBeNull()
    expect(bad((d) => { d.owner = { username: '' } })).toBeNull()
  })

  it('keeps an instant localStorage copy and survives a blocked or corrupt store', () => {
    const data = new Map<string, string>()
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) }, removeItem: (k: string) => { data.delete(k) } }
    expect(readLocalSave(store)).toBeNull()
    const save = serializeWorld(playedState())
    expect(writeLocalSave(store, save)).toBe(true)
    expect(readLocalSave(store)).toEqual(save)

    data.set(LOCAL_SAVE_KEY, '{not json')
    expect(readLocalSave(store)).toBeNull()

    const blocked = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('quota') }, removeItem: () => undefined }
    expect(readLocalSave(blocked)).toBeNull()
    expect(writeLocalSave(blocked, save)).toBe(false)
  })
})

describe('DreamCast RPG sync decisions', () => {
  const at = (iso: string, mutate?: (s: DreamState) => void, world = 'world-abc'): WorldSave => {
    const s = createInitialState('saiyan', 99, world)
    mutate?.(s)
    return serializeWorld(s, null, new Date(iso))
  }
  const T1 = '2026-12-27T10:00:00Z'
  const T2 = '2026-12-27T11:00:00Z'
  const kills = (n: number) => (s: DreamState) => { s.kills = n }

  it('does nothing without a save, pushes when web10 is empty, pulls when this device is empty', () => {
    expect(decideSync(null, [], false).action).toBe('noop')
    expect(decideSync(at(T1), [], false).action).toBe('push')
    const remote = at(T1, kills(3))
    expect(decideSync(null, [remote], false)).toEqual({ action: 'pull', remote })
  })

  it('same world: the newer side wins, and identical progress is a no-op', () => {
    expect(decideSync(at(T2, kills(5)), [at(T1, kills(2))], true).action).toBe('push')
    expect(decideSync(at(T2, kills(2)), [at(T1, kills(2))], true).action).toBe('noop')
    expect(decideSync(at(T1, kills(2)), [at(T1, kills(2))], true).action).toBe('noop')
  })

  it('same world, newer on web10: auto-pull only if nothing was played here, otherwise ask', () => {
    const local = at(T1, kills(2))
    const remote = at(T2, kills(9))
    expect(decideSync(local, [remote], false)).toEqual({ action: 'pull', remote })
    expect(decideSync(local, [remote], true)).toEqual({ action: 'ask', remote })
  })

  it('different worlds: a newer web10 world asks, an older one is pushed alongside (never replaced)', () => {
    const local = at(T1, kills(1), 'world-local')
    const newer = at(T2, kills(1), 'world-cloud')
    expect(decideSync(local, [newer], false)).toEqual({ action: 'ask', remote: newer })
    expect(decideSync(local, [newer], true)).toEqual({ action: 'ask', remote: newer })
    const older = at('2026-12-26T00:00:00Z', kills(1), 'world-cloud')
    expect(decideSync(local, [older], true)).toEqual({ action: 'push', remote: null })
  })

  it('compares against the matching world when web10 holds several', () => {
    const local = at(T2, kills(4), 'world-a')
    const sameWorldOlder = at(T1, kills(1), 'world-a')
    const otherWorldNewest = at('2026-12-28T00:00:00Z', kills(9), 'world-b')
    expect(decideSync(local, [otherWorldNewest, sameWorldOlder], true).action).toBe('push')
  })

  it('sameProgress ignores owner and timestamps', () => {
    expect(sameProgress(at(T1), { ...at(T2), owner: { username: 'a', provider: 'p' } })).toBe(true)
    expect(sameProgress(at(T1, kills(1)), at(T1, kills(2)))).toBe(false)
  })

  it('describes a save in one readable line', () => {
    expect(describeSave(at(T1, kills(3)))).toMatch(/^Saiyan Lv\.1 · 3 KO · 1 village · /)
    const two = at(T1, (s) => { s.villagesFound.add('village-1-0') })
    expect(describeSave(two)).toContain('2 villages')
  })

  it('schema version is pinned at 1', () => {
    expect(SAVE_SCHEMA_VERSION).toBe(1)
  })
})

describe('DreamCast RPG share and visit helpers', () => {
  it('derives deterministic per-world share group ids and parses creator', () => {
    expect(SHARE_TAG).toBe('web10-dreamcast-share')
    expect(shareGroupName('Doc_ABC 123')).toBe('dreamcast-doc-abc-123')
    const gid = shareGroupId({ username: 'alice', provider: 'api.web10.app' }, 'doc-42')
    expect(gid).toBe('api.web10.app/groups/users/alice/dreamcast-doc-42')
    expect(groupCreator(gid)).toBe('alice')
    expect(groupCreator('not-a-group')).toBeNull()
  })

  it('normalizes usernames and rejects reserved or invalid names', () => {
    expect(normalizeUsername(' @Ada-Lovelace ')).toBe('ada-lovelace')
    expect(normalizeUsername('anyone')).toBeNull()
    expect(normalizeUsername('anon')).toBeNull()
    expect(normalizeUsername('authenticated')).toBeNull()
    expect(normalizeUsername('')).toBeNull()
    expect(normalizeUsername('bad name!')).toBeNull()
    expect(normalizeUsername('-leading')).toBeNull()
  })

  it('parses safe ?visit= document ids only', () => {
    expect(parseVisitId('?visit=doc-abc_123.v1')).toBe('doc-abc_123.v1')
    expect(parseVisitId('?hero=alien')).toBeNull()
    expect(parseVisitId('?visit=')).toBeNull()
    expect(parseVisitId('?visit=../evil')).toBeNull()
    expect(parseVisitId(`?visit=${'a'.repeat(200)}`)).toBeNull()
  })

  it('builds a read-only visited world with the owner seed and deltas intact', () => {
    const save = serializeWorld(playedState(), { username: 'alice', provider: 'api.web10.app' })
    const visited = deserializeVisitedWorld(save, 'alice')
    expect(visited.seed).toBe(save.seed)
    expect(visited.worldId).toBe(save.world_id)
    expect([...visited.openedChestKeys]).toEqual(save.world_deltas.openedChestKeys)
    expect([...visited.defeatedKeys]).toEqual(save.world_deltas.defeatedKeys)
    expect([...visited.villagesFound]).toEqual(save.world_deltas.villagesFound)
    expect([...visited.metVillagerKeys]).toEqual(save.world_deltas.metVillagerKeys)
    expect([...visited.usedShrineKeys]).toEqual(save.world_deltas.usedShrineKeys)
    expect(visited.mode).toBe('explore')
    expect(visited.banner).toContain('@alice')
    expect(visited.banner).toContain('read-only')
  })
})
