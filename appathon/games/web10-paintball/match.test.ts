import { describe, expect, it } from 'vitest'
import { CLASSIC } from './look'
import { LIVELY, Match, MATCH_MS, RESULTS_MS, SAFE_MS, type Events, type Wire } from './match'
import { readToGuest, readToHost, SEATS, type Pose } from './protocol'

const MAPS = ['one', 'two', 'three']
const pose = (n: number, x = 0): Pose => ({ p: [x, 0, 0], v: [0, 0, 0], yaw: 0, pitch: 0, n })

/** Several browsers in one test: messages are copied through JSON, as the real road does. */
class Town {
  now = 1_000_000
  readonly matches = new Map<string, Match>()
  readonly log: string[] = []
  readonly cut = new Set<string>()
  private queue: Array<() => void> = []
  open(me: string, host?: string): Match {
    const wire: Wire = {
      reach: () => {}, drop: () => {},
      send: (to, message) => { const raw = JSON.stringify(message); this.queue.push(() => { if (!this.cut.has(me) && !this.cut.has(to)) this.matches.get(to)?.receive(me, JSON.parse(raw)) }) },
    }
    const note = (text: string): void => { this.log.push(`${me} ${text}`) }
    const events: Events = { threw: (by, ball) => note(`threw ${by} ${ball}`), splat: (by, on, _b, _a, _p, bank, points) => note(`splat ${by} ${on} ${bank ? 2 : 1} ${points}`), table: () => {}, posed: () => {}, ended: (why) => note(`ended ${why}`) }
    const match = new Match({ me, name: me, look: CLASSIC, maps: MAPS, map: 'one', wire, events, now: () => this.now, random: () => 0.3 }, host)
    this.matches.set(me, match)
    this.flush()
    return match
  }
  flush(): void { while (this.queue.length) this.queue.shift()!() }
  pass(ms: number, step = 100): void {
    for (let t = 0; t < ms; t += step) {
      this.now += step
      for (const [me, match] of this.matches) if (!this.cut.has(me)) match.tick(pose(this.now), [])
      this.flush()
    }
  }
}

describe('a lobby', () => {
  it('is lively alone, and bots give up seats as people jump in', () => {
    const town = new Town(), host = town.open('ann')
    expect(host.players.size).toBe(LIVELY)
    const guest = town.open('bob', 'ann')
    expect(guest.ready).toBe(true)
    expect(host.players.size).toBe(LIVELY)
    expect([...guest.players.keys()].sort()).toEqual([...host.players.keys()].sort())
    guest.leave(); town.flush()
    expect(host.players.has('bob')).toBe(false)
    expect(host.players.size).toBe(LIVELY)
  })

  it('seats eight people and turns the ninth away', () => {
    const town = new Town(), host = town.open('p0')
    for (let i = 1; i < SEATS; i += 1) town.open(`p${i}`, 'p0')
    expect(host.people).toHaveLength(SEATS)
    expect(host.players.size).toBe(SEATS)
    expect(town.open('late', 'p0').over).toBe(true)
    expect(town.log).toContain('late ended full')
  })

  it('ends after ten minutes, shows results, then moves to the next map with clean scores', () => {
    const town = new Town(), host = town.open('ann'), guest = town.open('bob', 'ann')
    town.pass(SAFE_MS + 200)
    host.throwBall('ann', 1, [0, 1, 0], [0, 0, -20]); host.claimHit('ann', 1, 'bob', [0, 1, 0], false); town.flush()
    expect(guest.players.get('ann')!.points).toBe(1)
    town.pass(MATCH_MS, 1000)
    expect([host.phase, guest.phase]).toEqual(['results', 'results'])
    town.pass(RESULTS_MS, 500)
    expect([guest.phase, guest.map, guest.round, guest.players.get('ann')!.points]).toEqual(['play', 'two', 2, 0])
    expect(Math.abs(guest.left - host.left)).toBeLessThan(200)
  })
})

describe('the host referees', () => {
  function pair(): { town: Town; host: Match; guest: Match } { const town = new Town(); const host = town.open('ann'), guest = town.open('bob', 'ann'); town.pass(SAFE_MS + 200); return { town, host, guest } }

  it('gives one point for a hit and two for a bank shot, once per ball', () => {
    const { town, host, guest } = pair()
    guest.throwBall('bob', 1, [0, 1, 0], [0, 0, -20]); guest.claimHit('bob', 1, 'ann', [0, 1, 0], true); guest.claimHit('bob', 1, 'ann', [0, 1, 0], true); town.flush()
    expect(host.players.get('bob')!.points).toBe(2)
    expect(town.log.filter((line) => line.startsWith('bob splat'))).toEqual(['bob splat bob ann 2 2'])
    guest.throwBall('bob', 2, [0, 1, 0], [0, 0, -20]); town.now += 200; guest.claimHit('bob', 2, 'ann', [0, 1, 0], false); town.flush()
    expect(host.players.get('bob')!.points, 'just-splatted players are safe').toBe(2)
  })

  it('ignores claims that could not have happened', () => {
    const { town, host, guest } = pair()
    guest.claimHit('bob', 9, 'ann', [0, 1, 0], false)
    guest.throwBall('bob', 1, [0, 1, 0], [0, 0, -500]); guest.claimHit('bob', 1, 'ann', [0, 1, 0], false)
    guest.throwBall('bob', 2, [60, 1, 0], [0, 0, -20]); guest.claimHit('bob', 2, 'ann', [0, 1, 0], false)
    guest.throwBall('bob', 3, [0, 1, 0], [0, 0, -20]); guest.claimHit('bob', 3, 'ann', [30, 1, 0], false); guest.claimHit('bob', 3, 'bob', [0, 1, 0], false)
    town.flush()
    expect(host.players.get('bob')!.points).toBe(0)
  })

  it('does not relay a flood of throws', () => {
    const { town, guest } = pair()
    for (let i = 10; i < 60; i += 1) guest.throwBall('bob', i, [0, 1, 0], [0, 0, -20])
    town.flush()
    expect(town.log.filter((line) => line.startsWith('ann threw bob'))).toHaveLength(1)
  })

  it('believes only the host about the table, and only the newest places', () => {
    const { host, guest } = pair()
    guest.receive('mallory', { t: 'no', why: 'full' })
    expect(guest.over).toBe(false)
    host.receive('bob', { t: 'pose', pose: pose(9e8, 5) }); host.receive('bob', { t: 'pose', pose: pose(8e8, 1) })
    expect(host.players.get('bob')!.pose!.p[0]).toBe(5)
  })

  it('tracks banks, streaks, and bestStreak locally and resets them on a new round', () => {
    const { town, host, guest } = pair()
    guest.throwBall('bob', 1, [0, 1, 0], [0, 0, -20]); guest.claimHit('bob', 1, 'ann', [0, 1, 0], true); town.flush()
    town.pass(SAFE_MS + 100)
    guest.throwBall('bob', 2, [0, 1, 0], [0, 0, -20]); guest.claimHit('bob', 2, 'ann', [0, 1, 0], false); town.flush()
    expect(guest.players.get('bob')).toMatchObject({ points: 3, banks: 1, streak: 2, bestStreak: 2 })
    expect(host.players.get('bob')).toMatchObject({ points: 3, banks: 1, streak: 2, bestStreak: 2 })
    town.pass(SAFE_MS + 100)
    host.throwBall('ann', 3, [0, 1, 0], [0, 0, -20]); host.claimHit('ann', 3, 'bob', [0, 1, 0], false); town.flush()
    expect(guest.players.get('bob')).toMatchObject({ streak: 0, bestStreak: 2, taken: 1 })
    town.pass(MATCH_MS, 1000)
    expect(host.phase).toBe('results')
    host.skipResults(); town.flush()
    expect([host.phase, guest.phase, host.round, guest.players.get('bob')!.bestStreak, guest.players.get('bob')!.banks]).toEqual(['play', 'play', 2, 0, 0])
  })

  it('respects custom durationMs for shorter matches', () => {
    const town = new Town()
    const match = new Match({ me: 'solo', name: 'Solo', look: CLASSIC, maps: MAPS, map: 'one', wire: null, durationMs: 180_000, events: { threw: () => {}, splat: () => {}, table: () => {}, posed: () => {}, ended: () => {} }, now: () => town.now, random: () => 0.3 })
    expect(match.left).toBe(180_000)
    town.now += 180_001
    match.tick(pose(1), [])
    expect(match.phase).toBe('results')
    match.skipResults()
    expect([match.phase, match.left]).toEqual(['play', 180_000])
  })
})

describe('when the host leaves', () => {
  it.each(['says goodbye', 'just vanishes'])('and %s, the next player carries on with the same scores', (how) => {
    const town = new Town(), host = town.open('ann'), bob = town.open('bob', 'ann'), cat = town.open('cat', 'ann')
    town.pass(SAFE_MS + 200)
    cat.throwBall('cat', 1, [0, 1, 0], [0, 0, -20]); cat.claimHit('cat', 1, 'bob', [0, 1, 0], false); town.flush()
    const left = bob.left
    if (how === 'says goodbye') { host.leave(); town.flush(); town.matches.delete('ann') } else town.cut.add('ann')
    town.pass(22_000)
    expect([bob.hosting, cat.host, cat.over]).toEqual([true, 'bob', false])
    expect([...cat.players.keys()].sort()).toEqual([...bob.players.keys()].sort())
    expect(cat.players.has('ann')).toBe(false)
    expect(cat.players.get('cat')!.points).toBe(1)
    expect(left - cat.left).toBeLessThan(24_000)
  })

  it('says the game is lost when the host never answers', () => {
    const town = new Town()
    const match = town.open('bob', 'nobody')
    town.pass(14_000)
    expect(match.over).toBe(true)
    expect(town.log).toContain('bob ended lost')
  })
})

describe('messages from strangers', () => {
  it('drops anything malformed', () => {
    const hello = { t: 'hello', version: 1, name: 'ann', look: CLASSIC }
    expect(readToHost(hello)).toEqual(hello)
    expect(readToHost({ ...hello, name: '  a\n\u202Eb  ' })).toMatchObject({ name: 'a b' })
    for (const bad of [null, [], 'x', { t: 'toString' }, { ...hello, look: { ...CLASSIC, hat: 1e9 } }, { ...hello, name: 5 }, { t: 'pose', pose: { ...pose(1), p: [NaN, 0, 0] } }, { t: 'pose', pose: { ...pose(1), p: [1, 2] } }, { t: 'throw', ball: 1, p: [0, 0, 0], v: [1e9, 0, 0] }, { t: 'hit', ball: 1, on: '', at: [0, 0, 0], bank: false }]) expect(readToHost(bad), JSON.stringify(bad)).toBeNull()
    const table = { map: 'one', phase: 'play', left: 5, round: 1, seats: [], host: 'ann' }
    expect(readToGuest({ t: 'table', you: 'bob', table }, MAPS)).not.toBeNull()
    for (const bad of [{ t: 'table', you: 'bob', table: { ...table, map: '../x' } }, { t: 'table', you: 'bob', table: { ...table, seats: Array(9).fill({}) } }, { t: 'poses', all: [{ id: 'x' }] }, { t: 'splat', by: 'a', on: 'b', ball: 1, at: [0, 0, 0], push: [999, 0, 0], bank: false, points: 1 }]) expect(readToGuest(bad, MAPS), JSON.stringify(bad)).toBeNull()
  })
})
