import { describe, expect, it } from 'vitest'
import {
  SIDE_IDLE_FRAME,
  SIDE_STRIDE,
  SLOT_ORDER,
  WALK_HOLD_TICKS,
  advanceToNextWorld,
  createInitialState,
  ensureChunk,
  enterCellar,
  enterDungeon,
  enterHouse,
  exitZone,
  getCellAt,
  heroPose,
  isWalking,
  movePlayer,
  tickWorld,
  useSlotItem,
  xpToNextFor,
  type DreamState,
  type RealTimeInput,
} from './engine'
import { generateItem } from './loot'

const idleInput = (override: Partial<RealTimeInput> = {}): RealTimeInput => ({
  moveX: 0, moveY: 0, holdA: false, holdB: false,
  pressA: false, pressB: false, pressDash: false, pressInteract: false, pressPotion: false,
  ...override,
})

function openField(): DreamState {
  const s = createInitialState('saiyan', 20150126, 'world-test')
  for (let y = s.playerY - 4; y <= s.playerY + 4; y++) {
    for (let x = s.playerX - 6; x <= s.playerX + 6; x++) getCellAt(s, x, y).tile = 'grass'
  }
  for (const c of s.chunks.values()) c.enemies.length = 0
  return s
}

describe('DreamCast RPG infinite chunk & 8-Vault engine', () => {
  it('spawns a stable starting village, 8 Vault dungeons, A/B weapons, and a Mad-Libs questline', () => {
    const s = createInitialState('saiyan', 20150126)
    expect(Object.keys(s.equipped)).toEqual(SLOT_ORDER)
    expect(s.dungeonEntrances).toHaveLength(8)
    expect(s.questline.quests.length).toBeGreaterThanOrEqual(5)
    expect(s.slotA.id).toContain('starter')
    expect(s.slotB.id).toContain('starter')
    const home = ensureChunk(s, 0, 0)
    expect(home.villageCenter).not.toBeNull()
    expect(home.villagers.length).toBeGreaterThanOrEqual(2)
    expect(home.cells[8]![8]!.tile).toBe('well')
    expect(home.cells[5]![8]!.tile).toBe('rift_gate')
  })

  it('walks UP using the dedicated back-facing 3-frame stride sprite', () => {
    const s = openField()
    s.animTick = 10
    movePlayer(s, 1, 0)
    s.animTick = 40
    movePlayer(s, 0, -1)
    expect(s.heading).toBe('up')
    expect(heroPose(s)).toMatchObject({ sheet: 'back', flip: false, walking: true })
    s.animTick += WALK_HOLD_TICKS
    expect(heroPose(s)).toEqual({ sheet: 'back', frame: SIDE_IDLE_FRAME, flip: false, walking: false })
  })

  it('walks sideways with side stride, mirrors left, and cycles contact A/passing/contact B', () => {
    const s = openField()
    const frames: number[] = []
    for (let i = 0; i < 4; i++) {
      s.animTick = 1000 + i * 100
      movePlayer(s, 1, 0)
      frames.push(heroPose(s).frame)
      s.animTick += WALK_HOLD_TICKS / 2
      frames.push(heroPose(s).frame)
    }
    expect(frames).toEqual([0, 1, 2, 1, 0, 1, 2, 1])
    expect(new Set(SIDE_STRIDE)).toEqual(new Set([0, 1, 2]))
    movePlayer(s, -1, 0)
    expect(heroPose(s)).toMatchObject({ sheet: 'side', flip: true, walking: true })
  })

  it('starts facing front idle and turns toward blocked tiles without walking', () => {
    const s = createInitialState('alien', 7, 'w')
    expect(s.heading).toBe('down')
    expect(isWalking(s)).toBe(false)
    expect(heroPose(s)).toMatchObject({ sheet: 'front', flip: false, walking: false })

    const f = openField()
    getCellAt(f, f.playerX - 1, f.playerY).tile = 'tree'
    expect(movePlayer(f, -1, 0)).toEqual({ moved: false, event: 'blocked' })
    expect(f.heading).toBe('left')
    expect(heroPose(f)).toMatchObject({ sheet: 'side', flip: true, walking: false, frame: SIDE_IDLE_FRAME })
  })

  it('moves smoothly sub-tile with real-time tickWorld and performs A/B combat + dash', () => {
    const s = openField()
    const startX = s.px
    for (let i = 0; i < 12; i++) tickWorld(s, 1 / 60, idleInput({ moveX: 1 }))
    expect(s.px).toBeGreaterThan(startX + 0.5)
    expect(s.heading).toBe('right')

    tickWorld(s, 1 / 60, idleInput({ pressA: true }))
    expect(s.slashes.length).toBeGreaterThan(0)

    tickWorld(s, 1 / 60, idleInput({ pressB: true }))
    expect(s.projectiles.length).toBeGreaterThan(0)

    tickWorld(s, 1 / 60, idleInput({ pressDash: true }))
    expect(s.dashTimer).toBeGreaterThan(0)
    expect(s.invulnTimer).toBeGreaterThan(0)
  })

  it('reflects enemy projectiles back at 3x damage with the Spoon / reflect affix', () => {
    const s = openField()
    s.projectiles.push({
      id: 99, fromPlayer: false, x: s.px + 0.9, y: s.py, vx: -4, vy: 0,
      life: 1, maxLife: 1, dmg: 10, element: 'incendiary', color: '#fb923c',
      radius: 0.25, bounces: 0, pierce: 0, homing: false, kind: 'bolt', hitIds: new Set(), knockback: 1,
    })
    const spoon = generateItem('test-spoon', 'spoon', 1, () => 0.5, 'rare', { kind: 'spoon', affix: 'reflect' })
    useSlotItem(s, spoon, 'B', false)
    const p = s.projectiles.find((x) => x.id === 99)!
    expect(p.fromPlayer).toBe(true)
    expect(p.vx).toBeGreaterThan(0)
    expect(p.dmg).toBe(30)
  })

  it('triggers Cryo + Kinetic SHATTER elemental combo across A and B', () => {
    const s = createInitialState('saiyan', 42)
    const foe = ensureChunk(s, 0, 0).enemies[0]!
    foe.x = s.px + 1.0
    foe.y = s.py
    foe.cryoTimer = 2.0
    foe.hp = 500
    foe.maxHp = 500
    const kineticBlade = generateItem('kb', 'sword', 3, () => 0.5, 'epic', { kind: 'blade', element: 'kinetic', manufacturer: 'hyper' })
    s.heading = 'right'
    useSlotItem(s, kineticBlade, 'A', false)
    expect(s.texts.some((t) => t.text === 'SHATTER!')).toBe(true)
    expect(s.projectiles.filter((p) => p.kind === 'shard').length).toBe(6)
  })

  it('enters real houses, secret cellars, and dungeons, then exits back to overworld', () => {
    const s = createInitialState('saiyan', 20150126)
    enterHouse(s, 4, 4) // Nepron Vale Forge
    expect(s.activeZone?.kind).toBe('house')
    expect(s.activeZone?.houseKind).toBe('forge')
    exitZone(s)
    expect(s.activeZone).toBeNull()

    enterCellar(s, 4, 12)
    expect(s.activeZone?.kind).toBe('cellar')
    exitZone(s)

    enterDungeon(s, 0)
    expect(s.activeZone?.kind).toBe('dungeon')
    expect(s.zoneEnemies.some((e) => e.boss)).toBe(true)
    exitZone(s)
    expect(s.activeZone).toBeNull()
  })

  it('advances to World 2 with stacked Mayhem mutators and a fresh Mad-Libs questline', () => {
    const s = createInitialState('alien', 20150126)
    const w1Title = s.questline.title
    const w1Seed = s.seed
    advanceToNextWorld(s)
    expect(s.worldTier).toBe(2)
    expect(s.seed).not.toBe(w1Seed)
    expect(s.mutators.length).toBeGreaterThanOrEqual(1)
    expect(s.questline.title).not.toBe(w1Title)
    expect(s.clearedDungeonIds.size).toBe(0)
    expect(s.dungeonEntrances).toHaveLength(8)
  })

  it('keeps the XP curve helper accurate', () => {
    expect(xpToNextFor(1)).toBe(60)
    expect(xpToNextFor(2)).toBe(87)
  })
})

describe('DreamCast RPG read-only visit safety', () => {
  it('lets a visitor walk through overworld & enter houses without mutating state', () => {
    const s = openField()
    s.hp = 12
    s.xp = 3
    expect(movePlayer(s, 1, 0, { readOnly: true })).toEqual({ moved: true, event: 'step' })
    expect(s.hp).toBe(12)
    expect(s.xp).toBe(3)
    enterHouse(s, 4, 4)
    tickWorld(s, 1 / 60, idleInput({ pressA: true, pressB: true, moveX: 0.5 }), { readOnly: true })
    expect(s.slashes).toHaveLength(0)
    expect(s.projectiles).toHaveLength(0)
  })
})
