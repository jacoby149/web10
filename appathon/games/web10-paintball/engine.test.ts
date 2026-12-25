import { describe, expect, it } from 'vitest'
import { Bots, freeSpawn } from './bots'
import { CLASSIC, PARTS, randomLook, readLook } from './look'
import { buildMap, MAP_IDS } from './maps'
import { axesOf, BALL, FAST, hitsBody, moveBall, moveBody, SLOW, Space, throwFrom, type Ball, type Body, type Solid, type V3 } from './physics'

const box = (at: V3, half: V3, extra: Partial<Solid> = {}): Solid => ({ kind: 'box', at, half, axes: axesOf(0, 0), pad: 0, ice: false, ...extra })
const ground = box([0, -1, 0], [40, 1, 40])
const still = { x: 0, z: 0, jump: false }
const run = (space: Space, body: Body, want: typeof still, seconds: number): void => { for (let i = 0; i < seconds * 60; i += 1) moveBody(space, body, want, 1 / 60, 1) }

describe('moving', () => {
  it('lands, walks, stops at a wall, and jumps about as high as the original', () => {
    const space = new Space([ground, box([0, 2, -6], [6, 2, 0.5])])
    const body: Body = { p: [0, 3, 0], v: [0, 0, 0], grounded: false }
    run(space, body, still, 1)
    expect(body.grounded).toBe(true)
    expect(body.p[1]).toBeCloseTo(0, 2)
    run(space, body, { x: 0, z: -1, jump: false }, 2)
    expect(body.p[2]).toBeCloseTo(-5.05, 1)
    let top = 0
    moveBody(space, body, { ...still, jump: true }, 1 / 60, 1)
    for (let i = 0; i < 90; i += 1) { moveBody(space, body, still, 1 / 60, 1); top = Math.max(top, body.p[1]) }
    expect(top).toBeGreaterThan(3)
    expect(top).toBeLessThan(4.2)
  })

  it('climbs a ramp and does not creep back down it', () => {
    const space = new Space([ground, box([0, 0.6, -6], [2, 0.2, 4], { axes: axesOf(Math.PI, -0.4) })])
    const body: Body = { p: [0, 0.1, 0], v: [0, 0, 0], grounded: true }
    run(space, body, { x: 0, z: -1, jump: false }, 0.9)
    expect(body.p[1]).toBeGreaterThan(0.6)
    run(space, body, still, 0.5)
    const rest = [...body.p]
    run(space, body, still, 3)
    expect(Math.hypot(body.p[0] - rest[0]!, body.p[2] - rest[2]!)).toBeLessThan(0.05)
  })

  it('is flung by a pad and never tunnels on a slow frame', () => {
    const body: Body = { p: [0, 2, 0], v: [0, 0, 0], grounded: false }
    const padded = new Space([ground, { ...ground, kind: 'cyl', at: [0, 0.1, 0], half: [1, 0.1, 1], pad: 25 }])
    let top = 0
    for (let i = 0; i < 90; i += 1) { moveBody(padded, body, still, 1 / 60, 1); top = Math.max(top, body.p[1]) }
    expect(top).toBeGreaterThan(8)
    const falling: Body = { p: [5, 30, 5], v: [0, -45, 0], grounded: false }
    for (let i = 0; i < 40; i += 1) moveBody(padded, falling, still, 0.1, 1)
    expect(falling.p[1]).toBeCloseTo(0, 1)
  })
})

describe('throwing', () => {
  it('goes harder the longer you hold, and harder still on the run', () => {
    const speed = (held: number, moving: V3): number => Math.hypot(...throwFrom([0, 0, 0], moving, 0, 0, held).v)
    expect(speed(0, [0, 0, 0])).toBeCloseTo(SLOW, 0)
    expect(speed(3, [0, 0, 0])).toBeGreaterThan(FAST - 1)
    expect(speed(0.5, [0, 0, -8])).toBeGreaterThan(speed(0.5, [0, 0, 0]) + 8)
  })

  it('bounces off things at full speed instead of passing through', () => {
    const space = new Space([ground, box([0, 3, -10], [8, 3, 0.2])])
    const ball: Ball = { id: 1, owner: 'a', p: [0, 2, 0], v: [0, 4, -60], age: 0, bounces: 0, spent: false }
    for (let i = 0; i < 240; i += 1) { moveBall(space, ball, 1 / 60, 1, () => {}); expect(ball.p[2]).toBeGreaterThan(-10) }
    expect(ball.bounces).toBeGreaterThan(1)
    expect(ball.p[1]).toBeCloseTo(BALL, 1)
  })

  it('knows a hit from a near miss', () => {
    expect(hitsBody([0.5, 1, 0], [0, 0, 0])).toBe(true)
    expect(hitsBody([1.3, 1, 0], [0, 0, 0])).toBe(false)
  })
})

describe.each(MAP_IDS)('the %s map', (id) => {
  const arena = buildMap(id), space = new Space(arena.solids)
  it('is the same for everyone', () => { expect(JSON.stringify(buildMap(id))).toBe(JSON.stringify(arena)) })
  it('has clear, solid places to appear', () => {
    expect(arena.spawns.length).toBeGreaterThanOrEqual(8)
    for (const [i, spot] of [...arena.spawns, ...arena.spots].entries()) {
      const body: Body = { p: [...spot], v: [0, 0, 0], grounded: false }
      expect(space.blocked([spot[0], spot[1] + 0.7, spot[2]], 0.4), `${id} ${i} is inside something`).toBe(false)
      run(space, body, still, 1.5)
      expect(body.grounded, `${id} ${i} at ${spot} has no floor`).toBe(true)
      expect(Math.hypot(body.p[0] - spot[0], body.p[2] - spot[2]), `${id} ${i} at ${spot} slides away`).toBeLessThan(0.6)
      expect(Math.abs(body.p[1] - spot[1]), `${id} ${i} at ${spot} drops`).toBeLessThan(1.2)
    }
  })
  it('keeps bots busy: they get around, throw, and rarely fall', () => {
    let seed = 7, throws = 0, falls = 0
    const random = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    const bots = new Bots(space, arena, (_id, p, v) => { throws += 1; expect([...p, ...v].every(Number.isFinite)).toBe(true) }, random)
    const ids = ['a', 'b', 'c', 'd'], seen = new Map(ids.map((name) => [name, new Set<string>()])), before = new Map<string, number>()
    for (let i = 0; i < 60 * 40; i += 1) {
      bots.step(1 / 60, ids, ids.flatMap((name) => { const pose = bots.pose(name); return pose ? [{ id: name, feet: pose.p, v: pose.v, safe: false }] : [] }), true)
      for (const name of ids) {
        const { p } = bots.pose(name)!
        seen.get(name)!.add(`${Math.round(p[0] / 4)},${Math.round(p[2] / 4)}`)
        if ((before.get(name) ?? 0) < arena.floor + 1.5 && p[1] > arena.floor + 3) falls += 1
        before.set(name, p[1])
      }
    }
    for (const [name, places] of seen) expect(places.size, `${name} stood around`).toBeGreaterThan(5)
    expect(throws).toBeGreaterThan(8)
    expect(falls, 'falls in 160 bot-seconds').toBeLessThan(14)
  }, 15_000)
})

describe('looks', () => {
  it('starts as the original red cone, and randomizes to something valid', () => {
    expect([PARTS[0]!.options[CLASSIC.shape], CLASSIC.color]).toEqual(['cone', 0])
    for (let i = 0; i < 200; i += 1) { const look = randomLook(); expect(readLook(JSON.parse(JSON.stringify(look)))).toEqual(look) }
    for (const bad of [null, 'x', {}, { ...CLASSIC, hat: 99 }, { ...CLASSIC, shape: -1 }, { ...CLASSIC, face: 1.5 }]) expect(readLook(bad)).toBeNull()
  })
  it('spawns people away from each other', () => {
    const arena = buildMap('rooftops')
    expect(freeSpawn(arena, [arena.spawns[0]!], () => 0)).not.toEqual(arena.spawns[0])
  })
})
