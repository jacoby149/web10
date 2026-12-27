import type { Arena } from './maps'
import { clamp, FAST, gap, GRAVITY, moveBody, SLOW, type Body, type Space, type V3 } from './physics'
import type { Pose } from './protocol'

interface Mind { body: Body; yaw: number; pitch: number; goal: V3; until: number; stuck: number; aim: number; n: number; strafe: number; skill: number; last: V3 }
export interface Mark { id: string; feet: V3; v: V3; safe: boolean }

/** Good company, not good shots: they wander, they lob, they mostly miss. */
export class Bots {
  private readonly minds = new Map<string, Mind>()
  constructor(private readonly space: Space, private readonly arena: Arena, private readonly toss: (id: string, p: V3, v: V3) => void, private readonly random: () => number = Math.random) {}

  pose(id: string): Pose | null {
    const mind = this.minds.get(id)
    return mind ? { p: [...mind.body.p], v: [...mind.body.v], yaw: mind.yaw, pitch: mind.pitch, n: mind.n } : null
  }
  push(id: string, by: V3): void { const mind = this.minds.get(id); if (mind) { mind.body.v = [...by]; mind.body.grounded = false; mind.aim += 0.8 } }

  step(dt: number, ids: string[], marks: Mark[], fighting: boolean): void {
    for (const id of this.minds.keys()) if (!ids.includes(id)) this.minds.delete(id)
    for (const id of ids) {
      let mind = this.minds.get(id)
      if (!mind) { mind = this.wake(marks); this.minds.set(id, mind) }
      this.think(id, mind, dt, marks.filter((mark) => mark.id !== id), fighting)
    }
  }

  private pick(points: V3[]): V3 { return points[Math.floor(this.random() * points.length)]! }
  private wake(marks: Mark[]): Mind {
    const p = [...freeSpawn(this.arena, marks.map(({ feet }) => feet), this.random)] as V3
    return { body: { p, v: [0, 0, 0], grounded: false }, yaw: this.random() * 6, pitch: 0, goal: this.pick(this.arena.spots), until: 0, stuck: 0, aim: 1 + this.random() * 2, n: 0, strafe: 1, skill: 0.4 + this.random() * 0.6, last: [...p] }
  }

  private think(id: string, mind: Mind, dt: number, marks: Mark[], fighting: boolean): void {
    const { body } = mind
    mind.n += 1
    mind.until -= dt
    if (mind.until < 0 || gap(body.p, mind.goal) < 1.8) { mind.goal = this.pick(this.arena.spots); mind.until = 5 + this.random() * 6; mind.strafe = this.random() < 0.5 ? -1 : 1 }

    const target = marks.filter((mark) => !mark.safe && gap(mark.feet, body.p) < 26).sort((a, b) => gap(a.feet, body.p) - gap(b.feet, body.p))[0]
    const sees = target && this.space.clear([body.p[0], body.p[1] + 1.3, body.p[2]], [target.feet[0], target.feet[1] + 1.1, target.feet[2]]) ? target : undefined
    let heading = Math.atan2(-(mind.goal[0] - body.p[0]), -(mind.goal[2] - body.p[2]))
    if (sees && gap(sees.feet, body.p) < 12) heading += mind.strafe * 0.9
    const want = { x: -Math.sin(heading) * 0.78, z: -Math.cos(heading) * 0.78, jump: false }

    if (body.grounded) {
      const solid = (turn: number, far: number): boolean => this.space.floor(body.p[0] - Math.sin(heading + turn) * far, body.p[1] + 1, body.p[2] - Math.cos(heading + turn) * far, 5) !== null
      const steer = (turn: number, pace: number): void => { want.x = -Math.sin(heading + turn) * pace; want.z = -Math.cos(heading + turn) * pace }
      if (!solid(0, 0.9) || !solid(0, 1.9)) {
        // Jump only when there is a wide landing; otherwise follow the edge round.
        if (!solid(0, 0.9) && solid(0, 5) && solid(0, 6) && solid(0, 7)) { want.jump = true; steer(0, 1) } else {
          const way = [0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1].map((turn) => turn * mind.strafe).find((turn) => solid(turn, 0.9) && solid(turn, 2))
          steer(way ?? 0, way === undefined ? 0 : 0.6)
          if (way === undefined || Math.abs(way) > 1.7) { mind.goal = this.pick(this.arena.spots); mind.until = 4 + this.random() * 3 }
        }
      } else if (this.random() < dt * 0.18 && solid(0, 4) && solid(0, 6)) want.jump = true
    }
    else if (this.space.floor(body.p[0] + body.v[0] * 0.4, body.p[1], body.p[2] + body.v[2] * 0.4, 14) === null) {
      // Over nothing: make for the nearest place to stand.
      const near = [...this.arena.spots].sort((a, b) => Math.hypot(a[0] - body.p[0], a[2] - body.p[2]) - Math.hypot(b[0] - body.p[0], b[2] - body.p[2]))[0]!
      const far = Math.hypot(near[0] - body.p[0], near[2] - body.p[2]) || 1
      want.x = (near[0] - body.p[0]) / far
      want.z = (near[2] - body.p[2]) / far
    }
    mind.stuck = gap(body.p, mind.last) < dt * 1.5 ? mind.stuck + dt : Math.max(0, mind.stuck - dt)
    mind.last = [...body.p]
    if (mind.stuck > 0.45 && body.grounded && this.space.floor(body.p[0] - Math.sin(heading) * 3, body.p[1] + 3, body.p[2] - Math.cos(heading) * 3, 7) !== null) want.jump = true
    if (mind.stuck > 1.1) { mind.goal = this.pick(this.arena.spots); mind.until = 4; mind.stuck = 0 }
    moveBody(this.space, body, want, dt, this.arena.gravity)
    if (body.p[1] < this.arena.floor) { body.p = [...freeSpawn(this.arena, marks.map(({ feet }) => feet), this.random)]; body.v = [0, 0, 0] }

    let yaw = heading, pitch = 0
    if (sees) { yaw = Math.atan2(-(sees.feet[0] - body.p[0]), -(sees.feet[2] - body.p[2])); pitch = clamp(Math.atan2(sees.feet[1] - body.p[1], gap(sees.feet, body.p)), -1, 1) }
    mind.yaw += Math.atan2(Math.sin(yaw - mind.yaw), Math.cos(yaw - mind.yaw)) * (1 - Math.exp(-dt * 8))
    mind.pitch += (pitch - mind.pitch) * (1 - Math.exp(-dt * 8))
    if (!sees || !fighting) return
    mind.aim -= dt
    if (mind.aim > 0) return
    mind.aim = 0.9 + this.random() * 2.2 / mind.skill
    this.toss(id, [body.p[0] - Math.sin(mind.yaw) * 0.8, body.p[1] + 1.3, body.p[2] - Math.cos(mind.yaw) * 0.8], this.lob(body.p, sees, mind.skill))
  }

  private lob(from: V3, { feet, v }: Mark, skill: number): V3 {
    const speed = SLOW + (FAST - SLOW) * (0.2 + this.random() * 0.35)
    const time = gap(from, feet) / speed
    const miss = (): number => (this.random() - 0.5) * (1.5 - skill) * gap(from, feet) * 0.22
    return [(feet[0] + v[0] * time * skill - from[0] + miss()) / time, (feet[1] - 0.2 - from[1] + miss() * 0.5) / time + GRAVITY * this.arena.gravity * time / 2, (feet[2] + v[2] * time * skill - from[2] + miss()) / time]
  }
}

/** The spawn with the most room around it, with a little luck so it is never the same one. */
export function freeSpawn(arena: Arena, others: V3[], random: () => number = Math.random): V3 {
  return arena.spawns.map((point) => ({ point, room: Math.min(22, ...others.map((other) => gap(other, point))) + random() * 8 })).sort((a, b) => b.room - a.room)[0]!.point
}
