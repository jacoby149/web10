/** Pure Stack isometric tower-slicing engine. */

export const BASE_SIZE = 100
export const BLOCK_H = 18
export const SWING_LIMIT = 124
export const PERFECT_EPS = 4.2
export const GROWTH_STEP = 6
export const GROWTH_STREAK = 3
export const DEATH_LOCKOUT_MS = 350

export type Axis = 'x' | 'z'
export type Phase = 'ready' | 'playing' | 'dead'

export interface Slab {
  level: number
  x: number
  z: number
  w: number
  d: number
  hue: number
  perfect?: boolean
}

export interface Debris {
  x: number
  z: number
  w: number
  d: number
  y: number
  vy: number
  vx: number
  vz: number
  rot: number
  vrot: number
  hue: number
  life: number
  maxLife: number
}

export interface Ripple {
  x: number
  z: number
  w: number
  d: number
  level: number
  life: number
  maxLife: number
}

export interface MovingSlab {
  axis: Axis
  x: number
  z: number
  w: number
  d: number
  dir: 1 | -1
  speed: number
  hue: number
}

export interface StackState {
  phase: Phase
  stack: Slab[]
  moving: MovingSlab | null
  debris: Debris[]
  ripples: Ripple[]
  score: number
  best: number
  streak: number
  bestStreak: number
  hueBase: number
  cameraLevel: number
  zoom: number
  deadElapsed: number
  shakeTime: number
}

export interface DropResult {
  action: 'ignored' | 'started' | 'landed' | 'perfect' | 'missed'
  streak: number
  grew: boolean
  score: number
}

export function layerSpeed(level: number): number {
  return Math.min(220, 118 + level * 2.5)
}

export function layerHue(hueBase: number, level: number): number {
  return (hueBase + level * 7.5) % 360
}

export function createStackState(best = 0, hueBase = 24): StackState {
  const base: Slab = { level: 0, x: 0, z: 0, w: BASE_SIZE, d: BASE_SIZE, hue: hueBase }
  return {
    phase: 'ready',
    stack: [base],
    moving: null,
    debris: [],
    ripples: [],
    score: 0,
    best: Math.max(0, Math.floor(best)),
    streak: 0,
    bestStreak: 0,
    hueBase: ((hueBase % 360) + 360) % 360,
    cameraLevel: 0,
    zoom: 1,
    deadElapsed: 0,
    shakeTime: 0,
  }
}

export function spawnMoving(state: StackState): MovingSlab {
  const top = state.stack[state.stack.length - 1]!
  const nextLevel = top.level + 1
  const axis: Axis = nextLevel % 2 === 1 ? 'x' : 'z'
  const moving: MovingSlab = {
    axis,
    x: axis === 'x' ? -SWING_LIMIT : top.x,
    z: axis === 'z' ? -SWING_LIMIT : top.z,
    w: top.w,
    d: top.d,
    dir: 1,
    speed: layerSpeed(nextLevel),
    hue: layerHue(state.hueBase, nextLevel),
  }
  state.moving = moving
  return moving
}

export function startRound(state: StackState): void {
  state.phase = 'playing'
  state.deadElapsed = 0
  state.score = 0
  state.streak = 0
  state.bestStreak = 0
  state.stack = [{ level: 0, x: 0, z: 0, w: BASE_SIZE, d: BASE_SIZE, hue: state.hueBase }]
  state.debris = []
  state.ripples = []
  state.cameraLevel = 0
  state.zoom = 1
  spawnMoving(state)
}

export function canRestart(state: StackState): boolean {
  return state.phase === 'dead' && state.deadElapsed * 1000 >= DEATH_LOCKOUT_MS
}

export function dropSlab(state: StackState): DropResult {
  if (state.phase === 'dead') {
    return { action: 'ignored', streak: state.streak, grew: false, score: state.score }
  }
  if (state.phase === 'ready') {
    startRound(state)
    return { action: 'started', streak: 0, grew: false, score: 0 }
  }

  const m = state.moving
  if (!m) return { action: 'ignored', streak: state.streak, grew: false, score: state.score }
  const top = state.stack[state.stack.length - 1]!
  const level = top.level + 1

  const isX = m.axis === 'x'
  const delta = isX ? m.x - top.x : m.z - top.z
  const span = isX ? top.w : top.d
  const absDelta = Math.abs(delta)

  // Total miss
  if (absDelta >= span) {
    state.debris.push({
      x: m.x,
      z: m.z,
      w: m.w,
      d: m.d,
      y: level * BLOCK_H,
      vy: 0,
      vx: isX ? m.dir * 34 : 0,
      vz: isX ? 0 : m.dir * 34,
      rot: 0,
      vrot: (delta >= 0 ? 1 : -1) * 1.4,
      hue: m.hue,
      life: 0,
      maxLife: 1.4,
    })
    state.moving = null
    state.phase = 'dead'
    state.deadElapsed = 0
    state.shakeTime = 0.25
    if (state.score > state.best) state.best = state.score
    return { action: 'missed', streak: state.streak, grew: false, score: state.score }
  }

  // Perfect alignment snap
  if (absDelta <= PERFECT_EPS) {
    state.streak += 1
    if (state.streak > state.bestStreak) state.bestStreak = state.streak
    let w = top.w
    let d = top.d
    let grew = false
    if (state.streak >= GROWTH_STREAK) {
      if (isX && w < BASE_SIZE) {
        w = Math.min(BASE_SIZE, w + GROWTH_STEP)
        grew = true
      } else if (!isX && d < BASE_SIZE) {
        d = Math.min(BASE_SIZE, d + GROWTH_STEP)
        grew = true
      } else if (w < BASE_SIZE) {
        w = Math.min(BASE_SIZE, w + GROWTH_STEP)
        grew = true
      } else if (d < BASE_SIZE) {
        d = Math.min(BASE_SIZE, d + GROWTH_STEP)
        grew = true
      }
    }
    state.stack.push({ level, x: top.x, z: top.z, w, d, hue: m.hue, perfect: true })
    state.ripples.push({ x: top.x, z: top.z, w, d, level, life: 0, maxLife: 0.48 })
    state.score += 1
    if (state.score > state.best) state.best = state.score
    spawnMoving(state)
    return { action: 'perfect', streak: state.streak, grew, score: state.score }
  }

  // Sliced landing
  state.streak = 0
  const keepSpan = span - absDelta
  const cutSpan = absDelta
  const sign = delta > 0 ? 1 : -1

  const keepCenter = (isX ? top.x : top.z) + delta / 2
  const cutCenter = (isX ? m.x : m.z) + (sign * keepSpan) / 2

  const placed: Slab = {
    level,
    x: isX ? keepCenter : top.x,
    z: isX ? top.z : keepCenter,
    w: isX ? keepSpan : top.w,
    d: isX ? top.d : keepSpan,
    hue: m.hue,
  }
  state.stack.push(placed)

  state.debris.push({
    x: isX ? cutCenter : top.x,
    z: isX ? top.z : cutCenter,
    w: isX ? cutSpan : top.w,
    d: isX ? top.d : cutSpan,
    y: level * BLOCK_H,
    vy: 12,
    vx: isX ? sign * 28 : 0,
    vz: isX ? 0 : sign * 28,
    rot: 0,
    vrot: sign * 1.9,
    hue: m.hue,
    life: 0,
    maxLife: 1.15,
  })

  state.score += 1
  if (state.score > state.best) state.best = state.score
  spawnMoving(state)
  return { action: 'landed', streak: 0, grew: false, score: state.score }
}

export function stepStack(state: StackState, dt: number): void {
  if (state.shakeTime > 0) state.shakeTime = Math.max(0, state.shakeTime - dt)

  if (state.phase === 'playing' && state.moving) {
    const m = state.moving
    if (m.axis === 'x') {
      m.x += m.dir * m.speed * dt
      if (m.x > SWING_LIMIT) { m.x = SWING_LIMIT; m.dir = -1 }
      if (m.x < -SWING_LIMIT) { m.x = -SWING_LIMIT; m.dir = 1 }
    } else {
      m.z += m.dir * m.speed * dt
      if (m.z > SWING_LIMIT) { m.z = SWING_LIMIT; m.dir = -1 }
      if (m.z < -SWING_LIMIT) { m.z = -SWING_LIMIT; m.dir = 1 }
    }
    const targetCam = Math.max(0, state.stack.length - 1)
    state.cameraLevel += (targetCam - state.cameraLevel) * Math.min(1, dt * 6.5)
    state.zoom += (1 - state.zoom) * Math.min(1, dt * 5)
  } else if (state.phase === 'dead') {
    state.deadElapsed += dt
    const targetZoom = state.stack.length > 8 ? Math.max(0.42, 1 - (state.stack.length - 6) * 0.025) : 0.94
    state.zoom += (targetZoom - state.zoom) * Math.min(1, dt * 3.2)
    const targetCam = Math.max(0, (state.stack.length - 1) * 0.55)
    state.cameraLevel += (targetCam - state.cameraLevel) * Math.min(1, dt * 3.2)
  }

  for (let i = state.debris.length - 1; i >= 0; i -= 1) {
    const d = state.debris[i]!
    d.life += dt
    d.x += d.vx * dt
    d.z += d.vz * dt
    d.vy -= 420 * dt
    d.y += d.vy * dt
    d.rot += d.vrot * dt
    if (d.life >= d.maxLife) state.debris.splice(i, 1)
  }

  for (let i = state.ripples.length - 1; i >= 0; i -= 1) {
    const r = state.ripples[i]!
    r.life += dt
    if (r.life >= r.maxLife) state.ripples.splice(i, 1)
  }
}
