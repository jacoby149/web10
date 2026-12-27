import { describe, expect, it } from 'vitest'
import { AIR, BLOCKS, BRICK, GLASS, GRASS, LAMP, LOG, PLANKS, POPPY, RED, SOLID, STONE } from './blocks'
import { moveBody, overlapsBody, stuck, type Body } from './body'
import { CHUNKS, Light } from './light'
import { meshChunk } from './mesh'
import { at, generate, SX, SY, SZ, WORLD_TYPES } from './terrain'
import { ballCells, boxCells, lineCells, MAX_CELLS, plan, raycast, type Aim } from './wands'
import { parseWorld, World, type Cell } from './world'

const GROUND = 14
const meadow = (): World => new World('meadow', 1)
const aim = (over: Partial<Aim>): Aim => ({ wand: 'hand', dig: false, block: BRICK, hit: null, anchor: null, target: null, ...over })
function fingerprint(bytes: Uint8Array): string {
  let h = 2166136261
  for (const byte of bytes) h = Math.imul(h ^ byte, 16777619)
  return (h >>> 0).toString(16)
}

describe('ground', () => {
  // Saved worlds store only changes, so a drift here would corrupt people's builds.
  // If this must change, bump TERRAIN_VERSION.
  it('never drifts for a given seed', () => {
    expect(WORLD_TYPES.map((type) => fingerprint(generate(type, 7).blocks))).toMatchInlineSnapshot(`
      [
        "e7d3d84f",
        "15b298e7",
        "aa1d2015",
      ]
    `)
  })

  it('gives every world a safe place to stand, for many seeds', () => {
    for (const type of WORLD_TYPES) for (const seed of [0, 1, 2, 3, 99, 4821, 0xffffffff]) {
      const world = new World(type, seed)
      expect(stuck(world, world.spawn), `${type} ${seed}`).toBe(false)
      expect(SOLID[world.get(Math.floor(world.spawn[0]), world.spawn[1] - 1, Math.floor(world.spawn[2]))], `${type} ${seed}`).toBe(1)
    }
  }, 15_000)
})

describe('edits', () => {
  it('undoes and redoes a whole wand stroke at once', () => {
    const world = meadow()
    const before = world.blocks.slice()
    world.edit(boxCells([60, 20, 60], [63, 22, 63]).map((cell) => [...cell, BRICK]))
    expect(world.changed()).toBe(48)
    world.undo()
    expect(Buffer.compare(world.blocks, before)).toBe(0)
    world.redo()
    expect(world.changed()).toBe(48)
    expect(world.edit([[60, 20, 60, BRICK]])).toBeNull()
  })

  it('takes a flower away with its ground', () => {
    const world = meadow()
    world.edit([[64, GROUND + 1, 64, POPPY]])
    world.edit([[64, GROUND, 64, AIR]])
    expect(world.get(64, GROUND + 1, 64)).toBe(AIR)
    world.undo()
    expect(world.get(64, GROUND + 1, 64)).toBe(POPPY)
  })

  it('ignores cells outside the world', () => {
    expect(meadow().edit([[-1, 0, 0, RED], [0, SY, 0, RED]])).toBeNull()
  })
})

describe('world files', () => {
  it('round-trips and is identical however the build was made', () => {
    const a = new World('skylands', 42), b = new World('skylands', 42)
    a.edit([[3, 50, 3, RED], [4, 50, 3, RED]])
    b.edit([[4, 50, 3, GLASS]])
    b.edit([[4, 50, 3, RED]])
    b.edit([[3, 50, 3, RED]])
    const text = JSON.stringify(a.serialize())
    expect(JSON.stringify(b.serialize())).toBe(text)
    expect(a.serialize().edits).toEqual([[at(3, 50, 3), 2, RED]])
    const parsed = parseWorld(text)
    if (!parsed.ok) throw new Error(parsed.error)
    expect(new World(parsed.document.type, parsed.document.seed, parsed.document.edits).blocks.every((block, i) => block === a.blocks[i])).toBe(true)
  })

  it('refuses anything damaged', () => {
    const good = meadow().serialize()
    const bad: unknown[] = [
      null, 5, { ...good, format: 'x' }, { ...good, version: 2 }, { ...good, terrain: 0 }, { ...good, type: 'moon' }, { ...good, seed: -1 }, { ...good, seed: 1.5 },
      { ...good, size: [1, 1, 1] }, { ...good, edits: {} }, { ...good, edits: [[0, 1]] }, { ...good, edits: [[0, 0, 1]] }, { ...good, edits: [[0, 1, BLOCKS.length]] },
      { ...good, edits: [[SX * SY * SZ, 1, 1]] }, { ...good, edits: [[5, 2, 1], [6, 1, 1]] }, { ...good, edits: [[0, '1', 1]] },
    ]
    for (const value of bad) expect(parseWorld(JSON.stringify(value)).ok, JSON.stringify(value)?.slice(0, 80)).toBe(false)
    expect(parseWorld('nope').ok).toBe(false)
    expect(parseWorld(JSON.stringify(good)).ok).toBe(true)
  })
})

describe('wands', () => {
  const down = (world: World, x = 64, z = 64) => raycast(world, [x + 0.5, 30, z + 0.5], [0, -1, 0], 60)!

  it('aims at the first block and the face it struck', () => {
    const world = meadow()
    world.edit([[64, GROUND + 1, 64, AIR]])
    expect(down(world)).toMatchObject({ cell: [64, GROUND, 64], normal: [0, 1, 0], block: GRASS })
    expect(raycast(world, [64.5, 30, 64.5], [0, 1, 0], 60)).toBeNull()
  })

  it('makes shapes', () => {
    expect(boxCells([5, 5, 5], [3, 5, 4])).toHaveLength(6)
    expect(boxCells([0, 0, 0], [4, 1, 4], true)).toHaveLength(32)
    expect(lineCells([0, 0, 0], [9, 3, 0])).toHaveLength(10)
    expect(ballCells([9, 9, 9], [10, 9, 9])).toHaveLength(7)
    expect(boxCells([0, 0, 0], [100, 60, 100])).toEqual([])
    expect(boxCells([0, 0, 0], [33, 33, 33]).length).toBeLessThanOrEqual(MAX_CELLS)
  })

  it('fills around what is there, and digs only what is there', () => {
    const world = meadow()
    const corners = { wand: 'box' as const, anchor: [60, GROUND, 60] as Cell, target: [61, GROUND + 1, 61] as Cell }
    expect(plan(world, aim(corners)).every(([, y]) => y === GROUND + 1)).toBe(true)
    const dug = plan(world, aim({ ...corners, dig: true }))
    expect(dug.filter(([, y]) => y === GROUND)).toHaveLength(4)
    expect(dug.every(([, , , block]) => block === AIR)).toBe(true)
  })

  it('stretches a face, paints what is joined, grows and fells a tree', () => {
    const world = meadow()
    world.edit(boxCells([60, 30, 60], [62, 30, 61]).map((cell) => [...cell, PLANKS]))
    const hit = raycast(world, [60.5, 35, 60.5], [0, -1, 0], 60)!
    const target: Cell = [60, 31, 60]
    const pulled = plan(world, aim({ wand: 'stretch', hit, target }))
    expect(pulled).toHaveLength(6)
    expect(pulled.every(([, y, , block]) => y === 31 && block === PLANKS)).toBe(true)
    expect(plan(world, aim({ wand: 'paint', block: RED, hit, target }))).toHaveLength(6)
    expect(plan(world, aim({ wand: 'paint', block: PLANKS, hit, target }))).toHaveLength(0)
    const tree = plan(world, aim({ wand: 'grow', hit, target }))
    expect(tree.some(([, , , block]) => block === LOG)).toBe(true)
    // The preview must not change under your finger as the world does.
    world.edit([[5, 50, 5, RED]])
    expect(plan(world, aim({ wand: 'grow', hit, target }))).toEqual(tree)
    world.edit(tree)
    const trunk = raycast(world, [58, 32.5, 60.5], [1, 0, 0], 60)!
    const before = world.changed()
    world.edit(plan(world, aim({ wand: 'grow', dig: true, hit: trunk, target: trunk.cell })))
    expect(world.changed()).toBeLessThan(before - 20)
  })

  it('will not plant a flower in mid-air', () => {
    const world = meadow()
    world.edit([[64, 30, 64, STONE]])
    const side = raycast(world, [60, 30.5, 64.5], [1, 0, 0], 60)!
    expect(plan(world, aim({ block: POPPY, hit: side, target: [63, 30, 64] }))).toEqual([])
  })
})

describe('body', () => {
  const still = { forward: 0, right: 0, up: 0, yaw: 0, fast: false, hop: false }
  const drop = (world: World, position: Cell): Body => {
    const body: Body = { position, velocity: [0, 0, 0], grounded: false, flying: false }
    for (let i = 0; i < 240; i += 1) moveBody(world, body, still, 1 / 60)
    return body
  }

  it('lands, walks into a wall, and hops a single step', () => {
    const world = meadow()
    world.edit(boxCells([60, GROUND + 1, 58], [68, GROUND + 3, 70]).map((cell) => [...cell, AIR]))
    world.edit(boxCells([60, GROUND + 1, 60], [68, GROUND + 3, 60]).map((cell) => [...cell, STONE]))
    const body = drop(world, [64.5, 20, 64.5])
    expect(body).toMatchObject({ grounded: true })
    expect(body.position[1]).toBeCloseTo(GROUND + 1, 3)
    for (let i = 0; i < 120; i += 1) moveBody(world, body, { ...still, forward: 1 }, 1 / 60)
    expect(body.position[2]).toBeCloseTo(61.3, 2)
    world.edit(boxCells([60, GROUND + 2, 60], [68, GROUND + 3, 60]).map((cell) => [...cell, AIR]))
    for (let i = 0; i < 40; i += 1) moveBody(world, body, { ...still, forward: 1, hop: true }, 1 / 60)
    expect(body.position[2]).toBeLessThan(61)
  })

  it('never sinks through the ground on a slow frame', () => {
    const world = meadow()
    const body: Body = { position: [64.5, 40, 64.5], velocity: [0, -50, 0], grounded: false, flying: false }
    for (let i = 0; i < 40; i += 1) moveBody(world, body, still, 0.05)
    expect(body.position[1]).toBeGreaterThanOrEqual(GROUND + 1 - 1e-3)
  })

  it('knows which cells it stands in', () => {
    expect(overlapsBody([5.5, 10, 5.5], [5, 11, 5])).toBe(true)
    expect(overlapsBody([5.5, 10, 5.5], [5, 9, 5])).toBe(false)
  })
})

describe('light and mesh', () => {
  it('matches a full solve after local edits', () => {
    const world = new World('skylands', 7)
    const light = new Light(world)
    const change = (bounds: ReturnType<World['edit']>): void => { if (bounds) light.update(bounds) }
    change(world.edit(boxCells([60, 40, 60], [70, 44, 70]).map((cell) => [...cell, STONE])))
    change(world.edit(boxCells([62, 41, 62], [68, 43, 68]).map((cell) => [...cell, AIR])))
    change(world.edit([[65, 41, 65, LAMP]]))
    expect(light.lamp[at(66, 41, 65)]).toBe(14)
    expect(light.sky[at(66, 41, 66)]).toBe(0)
    change(world.edit([[65, 44, 65, AIR]]))
    expect(light.sky[at(65, 42, 65)]).toBe(15)
    change(world.undo())
    change(world.edit([[65, 41, 65, AIR]]))
    const fresh = new Light(world)
    expect(Buffer.compare(light.sky, fresh.sky)).toBe(0)
    expect(Buffer.compare(light.lamp, fresh.lamp)).toBe(0)
  }, 15_000)

  it('draws a lone block as six faces and hides shared ones', () => {
    const world = meadow()
    world.blocks.fill(AIR)
    world.edit([[20, 30, 20, BRICK]])
    expect(meshChunk(world, new Light(world), 1, 1).solid).toHaveLength(6 * 4 * 8)
    world.edit([[21, 30, 20, BRICK]])
    expect(meshChunk(world, new Light(world), 1, 1).solid).toHaveLength(10 * 4 * 8)
    expect(CHUNKS).toBe(8)
  })
})
