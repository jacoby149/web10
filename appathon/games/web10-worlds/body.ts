import { SOLID, WATER } from './blocks'
import type { Cell, World } from './world'

export const HALF = 0.3, TALL_BODY = 1.75, EYE = 1.6
export interface Body { position: Cell; velocity: Cell; grounded: boolean; flying: boolean }
export interface Intent { forward: number; right: number; up: number; yaw: number; fast: boolean; hop: boolean }

export const overlapsBody = ([px, py, pz]: Cell, [x, y, z]: Cell): boolean =>
  x < px + HALF && x + 1 > px - HALF && z < pz + HALF && z + 1 > pz - HALF && y < py + TALL_BODY && y + 1 > py

export function stuck(world: World, [px, py, pz]: Cell): boolean {
  const e = 1e-4
  for (let y = Math.floor(py + e); y <= Math.floor(py + TALL_BODY - e); y += 1) for (let z = Math.floor(pz - HALF + e); z <= Math.floor(pz + HALF - e); z += 1) {
    for (let x = Math.floor(px - HALF + e); x <= Math.floor(px + HALF - e); x += 1) if (SOLID[world.get(x, y, z)]) return true
  }
  return false
}

/** Moves one axis in small bites and stops at the first wall. */
function slide(world: World, body: Body, axis: number, amount: number): boolean {
  const bites = Math.ceil(Math.abs(amount) / 0.2)
  for (let i = 0; i < bites; i += 1) {
    const was = body.position[axis]!
    const next = was + amount / bites
    body.position[axis] = next
    if (!stuck(world, body.position)) continue
    const edge = axis === 1 ? (amount < 0 ? 0 : TALL_BODY) : amount < 0 ? -HALF : HALF
    const snapped = (amount < 0 ? Math.floor(next + edge) + 1 : Math.ceil(next + edge) - 1) - edge
    body.position[axis] = snapped
    if (stuck(world, body.position)) body.position[axis] = was
    body.velocity[axis] = 0
    return true
  }
  return false
}

export function moveBody(world: World, body: Body, intent: Intent, dt: number): void {
  const { position, velocity } = body
  const wet = world.get(Math.floor(position[0]), Math.floor(position[1] + 0.7), Math.floor(position[2])) === WATER
  const speed = body.flying ? (intent.fast ? 26 : 12) : wet ? 3.4 : intent.fast ? 8.2 : 5.2
  const length = Math.max(1, Math.hypot(intent.forward, intent.right))
  const sin = Math.sin(intent.yaw), cos = Math.cos(intent.yaw)
  const wantX = (-sin * intent.forward + cos * intent.right) / length * speed, wantZ = (-cos * intent.forward - sin * intent.right) / length * speed
  const grip = 1 - Math.exp(-dt * (body.flying ? 7 : body.grounded ? 16 : 5))
  velocity[0] += (wantX - velocity[0]) * grip
  velocity[2] += (wantZ - velocity[2]) * grip
  if (body.flying) velocity[1] += (intent.up * speed * 0.8 - velocity[1]) * grip
  else if (wet) velocity[1] += ((intent.up > 0 ? 4.4 : -1.6) - velocity[1]) * (1 - Math.exp(-dt * 6))
  else {
    velocity[1] = Math.max(-50, velocity[1] - 27 * dt)
    if (body.grounded && intent.up > 0) velocity[1] = 8.7
  }
  const falling = velocity[1] <= 0
  const blockedX = slide(world, body, 0, velocity[0] * dt), blockedZ = slide(world, body, 2, velocity[2] * dt)
  if ((blockedX || blockedZ) && intent.hop && body.grounded && (intent.forward || intent.right)) velocity[1] = 8.7
  body.grounded = slide(world, body, 1, velocity[1] * dt) && falling
  if (body.grounded && body.flying && intent.up < 0) body.flying = false
}
