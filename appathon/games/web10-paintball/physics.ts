export type V3 = [number, number, number]
export type Kind = 'box' | 'cyl' | 'ball'
/** `half` is half the size; a cylinder stands upright and a ball uses its first number. */
export interface Solid { kind: Kind; at: V3; half: V3; axes: [V3, V3, V3]; pad: number; ice: boolean }
export interface Contact { normal: V3; depth: number; solid: Solid }

export const GRAVITY = 30, JUMP = 15
export const BALL = 0.3, BALLS_EACH = 10, BALL_LIFE = 9
export const BODY = 0.45, HEAD = 1.25, EYE = 1.3
export const SLOW = 15, FAST = 45
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const gap = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** Turn about the upright, then tip about the turned x axis. */
export function axesOf(yaw: number, tip: number): [V3, V3, V3] {
  const c = Math.cos(yaw), s = Math.sin(yaw), k = Math.cos(tip), t = Math.sin(tip)
  return [[c, 0, -s], [s * t, k, c * t], [s * k, -t, c * k]]
}

function touch(solid: Solid, p: V3, r: number): Contact | null {
  const { kind, at, half, axes } = solid
  const d: V3 = [p[0] - at[0], p[1] - at[1], p[2] - at[2]]
  if (kind === 'ball') {
    const far = Math.hypot(...d) || 1e-6
    return far < half[0] + r ? { normal: [d[0] / far, d[1] / far, d[2] / far], depth: half[0] + r - far, solid } : null
  }
  if (kind === 'cyl') {
    const out = Math.hypot(d[0], d[2]) || 1e-6
    const side = out - half[0], end = Math.abs(d[1]) - half[1]
    if (side >= r || end >= r) return null
    const up = Math.sign(d[1]) || 1, flat: V3 = [d[0] / out, 0, d[2] / out]
    if (side > 0 && end > 0) {
      const far = Math.hypot(side, end)
      return far < r ? { normal: [flat[0] * side / far, up * end / far, flat[2] * side / far], depth: r - far, solid } : null
    }
    return side > end ? { normal: flat, depth: r - side, solid } : { normal: [0, up, 0], depth: r - end, solid }
  }
  const local = axes.map((axis) => dot(d, axis)) as V3
  const near = local.map((v, i) => clamp(v, -half[i]!, half[i]!)) as V3
  const off = local.map((v, i) => v - near[i]!) as V3
  const far = Math.hypot(...off)
  if (far >= r) return null
  let n: V3 = [0, 0, 0]
  let depth: number
  if (far > 1e-6) { n = off.map((v) => v / far) as V3; depth = r - far } else {
    const room = local.map((v, i) => half[i]! - Math.abs(v)) as V3
    const axis = room.indexOf(Math.min(...room))
    n[axis] = Math.sign(local[axis]!) || 1
    depth = r + room[axis]!
  }
  return { normal: [0, 1, 2].map((i) => axes[0][i]! * n[0] + axes[1][i]! * n[1] + axes[2][i]! * n[2]) as V3, depth, solid }
}

const CELL = 4
/** Everything you can bump into, bucketed on the ground plane. */
export class Space {
  private readonly cells = new Map<number, Solid[]>()
  constructor(solids: Solid[]) {
    for (const solid of solids) {
      const { kind, half, axes, at } = solid
      const reach = [0, 2].map((i) => kind === 'box' ? Math.abs(axes[0][i]!) * half[0] + Math.abs(axes[1][i]!) * half[1] + Math.abs(axes[2][i]!) * half[2] : half[0])
      this.over(at[0], at[2], reach[0]! + 0.6, reach[1]! + 0.6, (key) => { const list = this.cells.get(key); if (list) list.push(solid); else this.cells.set(key, [solid]) })
    }
  }
  private over(x: number, z: number, rx: number, rz: number, visit: (key: number) => void): void {
    for (let cx = Math.floor((x - rx) / CELL); cx <= Math.floor((x + rx) / CELL); cx += 1) for (let cz = Math.floor((z - rz) / CELL); cz <= Math.floor((z + rz) / CELL); cz += 1) visit((cx + 512) * 1024 + cz + 512)
  }
  /** Each bucket already reaches 0.6 past its solids, so one lookup is enough for anything we move. */
  contacts(p: V3, r: number): Contact[] {
    const found: Contact[] = []
    for (const solid of this.cells.get((Math.floor(p[0] / CELL) + 512) * 1024 + Math.floor(p[2] / CELL) + 512) ?? []) {
      const contact = touch(solid, p, r)
      if (contact) found.push(contact)
    }
    return found
  }
  blocked(p: V3, r: number): boolean { return this.contacts(p, r).length > 0 }
  /** Height of the first floor below, or null when there is only air for `reach`. */
  floor(x: number, y: number, z: number, reach: number): number | null {
    for (let down = 0; down < reach; down += 0.25) if (this.blocked([x, y - down, z], 0.15)) return y - down
    return null
  }
  clear(a: V3, b: V3): boolean {
    const steps = Math.ceil(gap(a, b) / 0.5)
    for (let i = 1; i < steps; i += 1) if (this.blocked(a.map((v, k) => v + (b[k]! - v) * i / steps) as V3, 0.12)) return false
    return true
  }
}

export interface Body { p: V3; v: V3; grounded: boolean }
export interface Want { x: number; z: number; jump: boolean }

export function moveBody(space: Space, body: Body, want: Want, dt: number, gravity: number): { padded: boolean } {
  const { p, v } = body
  const wants = Math.min(1, Math.hypot(want.x, want.z))
  const ice = body.grounded && space.contacts([p[0], p[1] + BODY - 0.1, p[2]], BODY).some(({ solid, normal }) => solid.ice && normal[1] > 0.5)
  const grip = 1 - Math.exp(-dt * (body.grounded ? (ice ? 1.1 : 11) : wants ? 3.2 : 0.8))
  const speed = 8.2
  v[0] += (want.x * speed - v[0]) * grip
  v[2] += (want.z * speed - v[2]) * grip
  if (want.jump && body.grounded) { v[1] = JUMP * Math.sqrt(gravity) ** 0.5; body.grounded = false }
  v[1] = Math.max(-45, v[1] - GRAVITY * gravity * dt)
  let grounded = false, padded = false
  const bites = Math.max(1, Math.ceil(Math.hypot(...v) * dt / 0.2))
  for (let i = 0; i < bites; i += 1) {
    for (let k = 0; k < 3; k += 1) p[k]! += v[k]! * dt / bites
    for (const height of [BODY, HEAD]) for (const { normal, solid } of space.contacts([p[0], p[1] + height, p[2]], BODY)) {
      // An earlier push may already have cleared this one, so measure again.
      const now = touch(solid, [p[0], p[1] + height, p[2]], BODY)
      if (!now) continue
      if (now.normal[1] > 0.6) {
        // Straight up, so nobody creeps down a ramp while standing still.
        p[1] += now.depth / now.normal[1]
        if (solid.pad) { v[1] = solid.pad; padded = true } else if (v[1] <= 0.01) { v[1] = 0; grounded = true }
      } else {
        for (let k = 0; k < 3; k += 1) p[k]! += now.normal[k]! * now.depth
        const into = dot(v, normal)
        if (into < 0) for (let k = 0; k < 3; k += 1) v[k]! -= normal[k]! * into
      }
    }
  }
  body.grounded = grounded && !padded
  return { padded }
}

export interface Ball { id: number; owner: string; p: V3; v: V3; age: number; bounces: number; spent: boolean }

export function moveBall(space: Space, ball: Ball, dt: number, gravity: number, bounced: (at: V3, contact: Contact, speed: number) => void): void {
  const { p, v } = ball
  ball.age += dt
  v[1] -= GRAVITY * gravity * dt
  const drag = Math.exp(-0.25 * dt)
  for (let k = 0; k < 3; k += 1) v[k]! *= drag
  const bites = Math.max(1, Math.ceil(Math.hypot(...v) * dt / 0.24))
  for (let i = 0; i < bites; i += 1) {
    for (let k = 0; k < 3; k += 1) p[k]! += v[k]! * dt / bites
    for (const { solid } of space.contacts(p, BALL)) {
      const now = touch(solid, p, BALL)
      if (!now) continue
      for (let k = 0; k < 3; k += 1) p[k]! += now.normal[k]! * now.depth
      const into = dot(v, now.normal)
      if (into >= 0) continue
      const spring = -into > 1.5 ? 1.62 : 1
      for (let k = 0; k < 3; k += 1) v[k]! = v[k]! - now.normal[k]! * into * spring
      if (solid.pad && now.normal[1] > 0.6) v[1] = Math.max(v[1], solid.pad * 0.7)
      if (-into > 3) { ball.bounces += 1; bounced([...p], now, -into) }
      else { const rub = Math.exp(-2.5 * dt); v[0] *= rub; v[2] *= rub }
    }
  }
}

export function bumpBalls(balls: Ball[]): void {
  for (let i = 0; i < balls.length; i += 1) for (let j = i + 1; j < balls.length; j += 1) {
    const a = balls[i]!, b = balls[j]!
    const far = gap(a.p, b.p)
    if (far >= BALL * 2 || far < 1e-5) continue
    const n = a.p.map((v, k) => (v - b.p[k]!) / far) as V3
    const swap = dot(b.v, n) - dot(a.v, n), push = (BALL * 2 - far) / 2
    for (let k = 0; k < 3; k += 1) {
      a.p[k]! += n[k]! * push; b.p[k]! -= n[k]! * push
      if (swap > 0) { a.v[k]! += n[k]! * swap; b.v[k]! -= n[k]! * swap }
    }
  }
}

/** A floating shape is roughly two stacked spheres. */
export function hitsBody(ball: V3, feet: V3): boolean {
  return [0.6, 1.25].some((height) => gap(ball, [feet[0], feet[1] + height, feet[2]]) < BALL + 0.55)
}

/** The original's throw: longer hold, faster ball, and your own running added twice. */
export function throwFrom(feet: V3, moving: V3, yaw: number, pitch: number, held: number): { p: V3; v: V3 } {
  const speed = SLOW + (FAST - SLOW) * (1 - Math.exp(-Math.max(0, held) * 1.9))
  const aim: V3 = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]
  return {
    p: [feet[0] + aim[0] * 0.8, feet[1] + EYE - 0.1 + aim[1] * 0.8, feet[2] + aim[2] * 0.8],
    v: [aim[0] * speed + moving[0] * 1.2, aim[1] * speed + clamp(moving[1], -6, 9) * 0.5 + 1.5, aim[2] * speed + moving[2] * 1.2],
  }
}
