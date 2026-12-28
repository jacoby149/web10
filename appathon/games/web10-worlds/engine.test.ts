import { describe, expect, it } from 'vitest'
import { AIR, BLOCKS, BRICK, GLASS, GRASS, LAMP, LOG, PLANKS, POPPY, RED, SOLID, STONE } from './blocks'
import { moveBody, overlapsBody, stuck, type Body } from './body'
import { Light } from './light'
import { meshChunk } from './mesh'
import {
  BIOME_FREQ, biomeIndexAt, CHUNK, CHUNK_SIZE, chunkCoord, chunkKey, generateChunk, HEIGHT_FREQ, heightAt, localAt, localCoord, parseChunkKey, SEA, SY, TERRAIN_VERSION, validChunkKey,
} from './terrain'
import { ballCells, boxCells, lineCells, MAX_CELLS, plan, raycast, type Aim } from './wands'
import { FORMAT_VERSION, parseWorld, World, type Cell } from './world'

const aim = (over: Partial<Aim>): Aim => ({ wand: 'hand', dig: false, block: BRICK, hit: null, anchor: null, target: null, ...over })
function fingerprint(bytes: Uint8Array): string {
  let h = 2166136261
  for (const byte of bytes) h = Math.imul(h ^ byte, 16777619)
  return (h >>> 0).toString(16)
}

function flatGroundWorld(seed = 7): World {
  const world = new World(seed)
  // Build a clean flat test platform around (0, 20, 0) crossing into negative coords.
  const floor: Array<[number, number, number, number]> = []
  for (let z = -8; z <= 8; z += 1) {
    for (let x = -8; x <= 8; x += 1) {
      floor.push([x, 20, z, GRASS])
      for (let y = 21; y <= 32; y += 1) floor.push([x, y, z, AIR])
    }
  }
  world.edit(floor)
  return world
}

describe('chunk math and terrain', () => {
  it('uses floor division for negative coordinates', () => {
    expect(chunkCoord(-1)).toBe(-1)
    expect(localCoord(-1)).toBe(15)
    expect(chunkCoord(-16)).toBe(-1)
    expect(localCoord(-16)).toBe(0)
    expect(chunkCoord(-17)).toBe(-2)
    expect(localCoord(-17)).toBe(15)
    expect(chunkCoord(0)).toBe(0)
    expect(localCoord(0)).toBe(0)
    expect(validChunkKey('0,0')).toBe(true)
    expect(validChunkKey('-8,2')).toBe(true)
    expect(validChunkKey('5,-3')).toBe(true)
    expect(validChunkKey('-0,0')).toBe(false)
    expect(validChunkKey('1,2,3')).toBe(false)
    expect(validChunkKey('x,y')).toBe(false)
    expect(parseChunkKey('-8,2')).toEqual([-8, 2])
  })

  it('produces identical chunk hashes across two fresh clients including negative coordinates', () => {
    const targets: Array<[number, number]> = [[0, 0], [5, -3], [-8, 2]]
    const a = targets.map(([cx, cz]) => fingerprint(generateChunk(7, cx, cz)))
    const b = targets.map(([cx, cz]) => fingerprint(generateChunk(7, cx, cz)))
    expect(a).toEqual(b)
    expect(TERRAIN_VERSION).toBe(3)
    expect(FORMAT_VERSION).toBe(2)
  })

  it('generates smooth rolling terrain with < 2% steep steps and covers all 5 biome rows', () => {
    expect(BIOME_FREQ).toBeLessThan(HEIGHT_FREQ)
    const seen = new Set<number>()
    let steep = 0, total = 0
    for (let z = -1600; z <= 1600; z += 40) {
      for (let x = -1600; x <= 1600; x += 40) {
        seen.add(biomeIndexAt(x, z, 7))
        if (Math.abs(heightAt(x + 1, z, 7) - heightAt(x, z, 7)) >= 2) steep += 1
        total += 1
      }
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4])
    expect(steep / total).toBeLessThan(0.02)
  })

  it('gives every seed a safe dry place to stand near the origin', () => {
    for (const seed of [0, 1, 2, 3, 99, 4821, 0xffffffff]) {
      const world = new World(seed)
      expect(world.spawn[1], `seed ${seed} above sea`).toBeGreaterThan(SEA)
      expect(stuck(world, world.spawn), `seed ${seed} unstuck`).toBe(false)
      expect(SOLID[world.get(Math.floor(world.spawn[0]), world.spawn[1] - 1, Math.floor(world.spawn[2]))], `seed ${seed} solid ground`).toBe(1)
    }
  }, 15_000)

  it('keeps chunk map bounded during long walk and preserves identical terrain on return', () => {
    const world = new World(7)
    const originHash = fingerprint(world.ensureChunk(0, 0))
    const LOAD = 5, DROP = 7
    let maxLoaded = 0
    for (let step = 0; step <= 80; step += 1) {
      const pcx = step
      for (const key of [...world.chunks.keys()]) {
        const coords = parseChunkKey(key)!
        if (Math.max(Math.abs(coords[0] - pcx), Math.abs(coords[1])) > DROP) {
          world.dropChunk(coords[0], coords[1])
        }
      }
      for (let dz = -LOAD; dz <= LOAD; dz += 1) {
        for (let dx = -LOAD; dx <= LOAD; dx += 1) {
          world.ensureChunk(pcx + dx, dz)
        }
      }
      maxLoaded = Math.max(maxLoaded, world.chunks.size)
    }
    expect(maxLoaded).toBeLessThanOrEqual((DROP * 2 + 1) * (LOAD * 2 + 1))
    expect(fingerprint(world.ensureChunk(0, 0))).toBe(originHash)
  })
})

describe('edits and persistence', () => {
  it('undoes and redoes a whole wand stroke across chunk borders including negative coords', () => {
    const world = new World(7)
    world.edit(boxCells([-2, 50, -2], [1, 51, 1]).map((cell) => [...cell, BRICK]))
    expect(world.changed()).toBe(32)
    expect(world.get(-2, 50, -2)).toBe(BRICK)
    expect(world.get(1, 51, 1)).toBe(BRICK)
    world.undo()
    expect(world.changed()).toBe(0)
    expect(world.get(-2, 50, -2)).toBe(AIR)
    world.redo()
    expect(world.changed()).toBe(32)
    expect(world.edit([[-2, 50, -2, BRICK]])).toBeNull()
  })

  it('keeps edits when a chunk is dropped and regenerated', () => {
    const world = new World(42)
    world.edit([[5, 50, -3, BRICK], [1030, 50, -320, GLASS]])
    expect(world.changed()).toBe(2)
    world.dropChunk(0, -1)
    world.dropChunk(chunkCoord(1030), chunkCoord(-320))
    expect(world.hasChunk(0, -1)).toBe(false)
    expect(world.get(5, 50, -3)).toBe(BRICK)
    expect(world.get(1030, 50, -320)).toBe(GLASS)
    expect(world.ensureChunk(0, -1)[localAt(localCoord(5), 50, localCoord(-3))]).toBe(BRICK)
  })

  it('takes a flower away with its ground', () => {
    const world = flatGroundWorld()
    world.edit([[0, 21, 0, POPPY]])
    world.edit([[0, 20, 0, AIR]])
    expect(world.get(0, 21, 0)).toBe(AIR)
    world.undo()
    expect(world.get(0, 21, 0)).toBe(POPPY)
  })

  it('ignores cells outside vertical bounds', () => {
    expect(new World(7).edit([[0, -1, 0, RED], [0, SY, 0, RED]])).toBeNull()
  })

  it('round-trips v2 files with chunk-addressed runs and refuses v1 or damaged files', () => {
    const a = new World(42), b = new World(42)
    a.edit([[-1, 50, 3, RED], [-2, 50, 3, RED]])
    b.edit([[-1, 50, 3, GLASS]])
    b.edit([[-1, 50, 3, RED]])
    b.edit([[-2, 50, 3, RED]])
    const text = JSON.stringify(a.serialize())
    expect(JSON.stringify(b.serialize())).toBe(text)
    expect(a.serialize().edits).toEqual([[chunkKey(-1, 0), localAt(14, 50, 3), 2, RED]])
    const parsed = parseWorld(text)
    if (!parsed.ok) throw new Error(parsed.error)
    const loaded = new World(parsed.document.seed, parsed.document.edits)
    expect(loaded.get(-1, 50, 3)).toBe(RED)
    expect(loaded.get(-2, 50, 3)).toBe(RED)

    const good = a.serialize()
    const bad: unknown[] = [
      null, 5,
      { ...good, format: 'x' },
      { ...good, version: 1 },
      { ...good, terrain: 2 },
      { ...good, seed: -1 },
      { ...good, seed: 1.5 },
      { ...good, edits: {} },
      { ...good, edits: [['0,0', 0, 1]] },
      { ...good, edits: [['-0,0', 0, 1, 1]] },
      { ...good, edits: [['0,0', 0, 0, 1]] },
      { ...good, edits: [['0,0', 0, 1, BLOCKS.length]] },
      { ...good, edits: [['0,0', CHUNK_SIZE, 1, 1]] },
      { ...good, edits: [['0,0', 5, 2, 1], ['0,0', 6, 1, 1]] },
      { ...good, edits: [['1,0', 0, 1, 1], ['0,0', 0, 1, 1]] },
    ]
    for (const value of bad) expect(parseWorld(JSON.stringify(value)).ok, JSON.stringify(value)?.slice(0, 80)).toBe(false)
    expect(parseWorld('nope').ok).toBe(false)
  })
})

describe('wands and body', () => {
  it('aims at loaded chunks and stops beyond them', () => {
    const world = flatGroundWorld()
    expect(raycast(world, [0.5, 30, 0.5], [0, -1, 0], 30)).toMatchObject({ cell: [0, 20, 0], normal: [0, 1, 0], block: GRASS })
    expect(raycast(world, [0.5, 30, 0.5], [0, 1, 0], 30)).toBeNull()
    // Distant unloaded chunk returns air to raycast.
    expect(raycast(world, [500.5, 5, 500.5], [0, -1, 0], 10)).toBeNull()
  })

  it('makes shapes', () => {
    expect(boxCells([5, 5, 5], [3, 5, 4])).toHaveLength(6)
    expect(boxCells([0, 0, 0], [4, 1, 4], true)).toHaveLength(32)
    expect(lineCells([0, 0, 0], [9, 3, 0])).toHaveLength(10)
    expect(ballCells([9, 9, 9], [10, 9, 9])).toHaveLength(7)
    expect(boxCells([0, 0, 0], [100, 60, 100])).toEqual([])
    expect(boxCells([0, 0, 0], [33, 33, 33]).length).toBeLessThanOrEqual(MAX_CELLS)
  })

  it('fills, stretches, paints, grows and fells trees at negative coordinates', () => {
    const world = flatGroundWorld()
    world.edit(boxCells([-4, 30, -4], [-2, 30, -3]).map((cell) => [...cell, PLANKS]))
    const hit = raycast(world, [-3.5, 35, -3.5], [0, -1, 0], 30)!
    const target: Cell = [-4, 31, -4]
    expect(plan(world, aim({ wand: 'stretch', hit, target }))).toHaveLength(6)
    expect(plan(world, aim({ wand: 'paint', block: RED, hit, target }))).toHaveLength(6)
    const tree = plan(world, aim({ wand: 'grow', hit, target }))
    expect(tree.some(([, , , block]) => block === LOG)).toBe(true)
    world.edit(tree)
    const trunk = raycast(world, [-7, 32.5, -3.5], [1, 0, 0], 30)!
    const before = world.changed()
    world.edit(plan(world, aim({ wand: 'grow', dig: true, hit: trunk, target: trunk.cell })))
    expect(world.changed()).toBeLessThan(before - 20)
  })

  it('lands, walks into a wall, and hops a single step', () => {
    const world = flatGroundWorld()
    world.edit(boxCells([-4, 21, -4], [4, 23, -4]).map((cell) => [...cell, STONE]))
    const still = { forward: 0, right: 0, up: 0, yaw: 0, fast: false, hop: false }
    const body: Body = { position: [0.5, 25, 0.5], velocity: [0, 0, 0], grounded: false, flying: false }
    for (let i = 0; i < 240; i += 1) moveBody(world, body, still, 1 / 60)
    expect(body).toMatchObject({ grounded: true })
    expect(body.position[1]).toBeCloseTo(21, 3)
    for (let i = 0; i < 120; i += 1) moveBody(world, body, { ...still, forward: 1 }, 1 / 60)
    expect(body.position[2]).toBeCloseTo(-2.7, 2)
    world.edit(boxCells([-4, 22, -4], [4, 23, -4]).map((cell) => [...cell, AIR]))
    for (let i = 0; i < 40; i += 1) moveBody(world, body, { ...still, forward: 1, hop: true }, 1 / 60)
    expect(body.position[2]).toBeLessThan(-3)
  })

  it('knows which cells it stands in', () => {
    expect(overlapsBody([5.5, 10, 5.5], [5, 11, 5])).toBe(true)
    expect(overlapsBody([5.5, 10, 5.5], [5, 9, 5])).toBe(false)
  })
})

describe('light and mesh', () => {
  it('propagates lamp and sky light across chunk borders', () => {
    const world = new World(7)
    world.edit(boxCells([10, 52, 4], [22, 56, 10]).map((cell) => [...cell, STONE]))
    world.edit(boxCells([12, 53, 5], [20, 55, 9]).map((cell) => [...cell, AIR]))
    world.edit([[15, 53, 7, LAMP]])
    const light = new Light(world)
    light.solveChunk(0, 0)
    light.solveChunk(1, 0)
    expect(light.getLamp(15, 53, 7)).toBe(15)
    expect(light.getLamp(16, 53, 7)).toBe(14) // crosses 15 -> 16 chunk border!
    expect(light.getLamp(17, 53, 7)).toBe(13)
    expect(light.getSky(16, 53, 7)).toBe(0)
    const bounds = world.edit([[16, 56, 7, AIR]])!
    const dirty = light.update(bounds)
    expect(dirty.has(chunkKey(1, 0))).toBe(true)
    expect(light.getSky(16, 54, 7)).toBe(15)
  })

  it('encodes chunk-local vertex coords and hides faces shared across chunk borders', () => {
    const world = new World(7)
    const empty = new Uint8Array(CHUNK_SIZE)
    world.chunks.set(chunkKey(-8, 2), empty)
    world.chunks.set(chunkKey(-7, 2), empty.slice())
    const light = new Light(world)
    light.solveChunk(-8, 2)
    light.solveChunk(-7, 2)
    world.edit([[-8 * CHUNK + 15, 30, 2 * CHUNK + 5, BRICK]])
    const lone = meshChunk(world, light, -8, 2).solid
    expect(lone).toHaveLength(6 * 4 * 8)
    // All x/z vertices are chunk-local (0..16), never wrapping uint8 at negative chunk coords!
    for (let i = 0; i < lone.length; i += 8) {
      expect(lone[i]!).toBeGreaterThanOrEqual(0)
      expect(lone[i]!).toBeLessThanOrEqual(CHUNK)
      expect(lone[i + 2]!).toBeGreaterThanOrEqual(0)
      expect(lone[i + 2]!).toBeLessThanOrEqual(CHUNK)
    }
    world.edit([[-7 * CHUNK, 30, 2 * CHUNK + 5, BRICK]])
    expect(meshChunk(world, light, -8, 2).solid).toHaveLength(5 * 4 * 8)
  })
})
