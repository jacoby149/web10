import { describe, expect, it } from 'vitest'
import {
  SIDE_IDLE_FRAME,
  SIDE_STRIDE,
  SLOT_ORDER,
  WALK_HOLD_TICKS,
  createInitialState,
  ensureChunk,
  generateChunk,
  getCellAt,
  heroPose,
  isWalking,
  movePlayer,
  performCombatAction,
  resolveLoot,
  xpToNextFor,
  type DreamState,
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

/** A state standing on open grass with every neighbour walkable. */
function openField(): DreamState {
  const s = createInitialState('saiyan', 20150126, 'world-test')
  for (let y = s.playerY - 3; y <= s.playerY + 3; y++) {
    for (let x = s.playerX - 6; x <= s.playerX + 6; x++) getCellAt(s, x, y).tile = 'grass'
  }
  for (const c of s.chunks.values()) c.enemies.length = 0
  return s
}

describe('DreamCast RPG sideways walking', () => {
  it('starts facing front, idle, with no walk in progress', () => {
    const s = createInitialState('alien', 7, 'w')
    expect(s.heading).toBe('down')
    expect(isWalking(s)).toBe(false)
    expect(heroPose(s)).toMatchObject({ sheet: 'front', flip: false, walking: false })
  })

  it('walking right uses the side stride, facing right, and walking left mirrors it', () => {
    const s = openField()
    s.animTick = 100
    expect(movePlayer(s, 1, 0).moved).toBe(true)
    expect(s.heading).toBe('right')
    expect(s.facing).toBe('right')
    expect(heroPose(s)).toMatchObject({ sheet: 'side', flip: false, walking: true })

    s.animTick = 300
    movePlayer(s, -1, 0)
    expect(s.heading).toBe('left')
    expect(s.facing).toBe('left')
    expect(heroPose(s)).toMatchObject({ sheet: 'side', flip: true, walking: true })
  })

  it('cycles contact A → passing → contact B → passing across steps', () => {
    const s = openField()
    const frames: number[] = []
    for (let i = 0; i < 4; i++) {
      s.animTick = 1000 + i * 100
      movePlayer(s, 1, 0)
      frames.push(heroPose(s).frame) // just after the step: contact frame
      s.animTick += WALK_HOLD_TICKS / 2 // later in the same step: passing frame
      frames.push(heroPose(s).frame)
    }
    expect(frames).toEqual([0, 1, 2, 1, 0, 1, 2, 1])
    expect(new Set(SIDE_STRIDE)).toEqual(new Set([0, 1, 2]))
  })

  it('settles on the idle side frame once the step is over, and stays facing sideways', () => {
    const s = openField()
    s.animTick = 50
    movePlayer(s, 1, 0)
    s.animTick = 50 + WALK_HOLD_TICKS
    expect(isWalking(s)).toBe(false)
    expect(heroPose(s)).toEqual({ sheet: 'side', frame: SIDE_IDLE_FRAME, flip: false, walking: false })
    s.animTick += 5000
    expect(heroPose(s).frame).toBe(SIDE_IDLE_FRAME)
  })

  it('turns toward a blocked tile without walking', () => {
    const s = openField()
    getCellAt(s, s.playerX - 1, s.playerY).tile = 'tree'
    s.animTick = 10
    expect(movePlayer(s, -1, 0)).toEqual({ moved: false, event: 'blocked' })
    expect(s.heading).toBe('left')
    expect(heroPose(s)).toMatchObject({ sheet: 'side', flip: true, walking: false, frame: SIDE_IDLE_FRAME })
  })

  it('returns to the front sprite when walking up or down', () => {
    const s = openField()
    s.animTick = 10
    movePlayer(s, 1, 0)
    s.animTick = 40
    movePlayer(s, 0, -1)
    expect(s.heading).toBe('up')
    expect(heroPose(s)).toMatchObject({ sheet: 'front', flip: false })
    expect(s.facing).toBe('right') // facing is still remembered for the save
  })

  it('keeps the XP curve helper in step with real level-ups', () => {
    expect(xpToNextFor(1)).toBe(60)
    expect(xpToNextFor(2)).toBe(87)
    const s = createInitialState('saiyan', 1, 'w')
    const item = { ...s.equipped.sword, level: 60 } // salvage = 12 + 4 * level XP
    let leveled = 0
    for (let i = 0; i < 12; i++) {
      s.mode = 'loot'
      s.pendingLoot = { item, sourceName: 't', xpGained: 0, leveledUp: false }
      const before = s.level
      resolveLoot(s, false)
      leveled += s.level - before
      expect(s.xpToNext, `level ${s.level}`).toBe(xpToNextFor(s.level))
    }
    expect(leveled).toBeGreaterThan(3)
  })
})

describe('DreamCast RPG read-only visit walking', () => {
  it('lets a visitor walk sideways and turn against walls without mutating stats or deltas', () => {
    const s = openField()
    s.hp = 10
    s.xp = 5
    const beforeHp = s.hp
    const beforeXp = s.xp
    s.animTick = 20
    expect(movePlayer(s, 1, 0, { readOnly: true })).toEqual({ moved: true, event: 'step' })
    expect(s.heading).toBe('right')
    expect(heroPose(s)).toMatchObject({ sheet: 'side', flip: false, walking: true })
    getCellAt(s, s.playerX - 1, s.playerY).tile = 'tree'
    expect(movePlayer(s, -1, 0, { readOnly: true })).toEqual({ moved: false, event: 'blocked' })
    expect(s.heading).toBe('left')
    expect(s.hp).toBe(beforeHp)
    expect(s.xp).toBe(beforeXp)
  })

  it('never triggers combat, opens chests, greets for XP, discovers villages, or uses shrines', () => {
    const s = createInitialState('saiyan', 20150126, 'world-visit')
    const home = ensureChunk(s, 0, 0)
    const foe = home.enemies[0]!
    const chest = home.chests[0]!
    const villager = home.villagers[0]!
    s.hp = 12
    s.xp = 3
    // Enemy
    s.playerX = foe.x - 1
    s.playerY = foe.y
    getCellAt(s, foe.x - 1, foe.y).tile = 'grass'
    expect(movePlayer(s, 1, 0, { readOnly: true })).toEqual({ moved: false, event: 'blocked' })
    expect(s.mode).toBe('explore')
    expect(s.activeEnemy).toBeNull()
    expect(s.defeatedKeys.size).toBe(0)
    expect(s.banner).toContain('read-only visit')
    // Chest (unopened stays unopened)
    s.playerX = chest.x - 1
    s.playerY = chest.y
    getCellAt(s, chest.x - 1, chest.y).tile = 'grass'
    expect(movePlayer(s, 1, 0, { readOnly: true })).toEqual({ moved: true, event: 'step' })
    expect(s.mode).toBe('explore')
    expect(s.pendingLoot).toBeNull()
    expect(s.openedChestKeys.has(chest.key)).toBe(false)
    // Villager (greets without XP or heal)
    s.playerX = villager.x - 1
    s.playerY = villager.y
    getCellAt(s, villager.x - 1, villager.y).tile = 'grass'
    expect(movePlayer(s, 1, 0, { readOnly: true })).toEqual({ moved: true, event: 'villager' })
    expect(s.metVillagerKeys.has(villager.key)).toBe(false)
    expect(s.xp).toBe(3)
    expect(s.hp).toBe(12)
    // Shrine + village discovery + well
    const cell = getCellAt(s, 20, 20)
    cell.tile = 'shrine'
    cell.villageId = 'village-unseen'
    getCellAt(s, 19, 20).tile = 'grass'
    s.playerX = 19
    s.playerY = 20
    expect(movePlayer(s, 1, 0, { readOnly: true }).moved).toBe(true)
    expect(s.villagesFound.has('village-unseen')).toBe(false)
    expect(s.usedShrineKeys.has('20,20')).toBe(false)
    expect(s.xp).toBe(3)
    expect(s.hp).toBe(12)
  })
})
