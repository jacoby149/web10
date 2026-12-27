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
