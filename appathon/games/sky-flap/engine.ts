/** Pure deterministic Sky Flap physics, pipe spawning, scoring, and collision. */

export const WORLD_W = 400
export const WORLD_H = 640
export const GROUND_H = 88
export const PLAY_H = WORLD_H - GROUND_H

export const BIRD_X = 112
export const BIRD_VISUAL_R = 16
/** Forgiving inner collision radius so thrilling near-misses feel fair. */
export const BIRD_HIT_R = 11.5

export const PIPE_W = 66
export const PIPE_SPACING = 228
export const PIPE_CAP_H = 26
export const BASE_GAP = 154
export const MIN_GAP = 132
export const BASE_SPEED = 166
export const MAX_SPEED = 216

export const GRAVITY = 1520
export const FLAP_VELOCITY = -455
export const MAX_FALL = 640
export const FIXED_DT = 1 / 60
export const DEATH_LOCKOUT_MS = 350

export type Phase = 'ready' | 'playing' | 'dead'

export interface Pipe {
  id: number
  x: number
  gapY: number
  gapH: number
  scored: boolean
}

export interface SkyFlapState {
  phase: Phase
  birdY: number
  birdVy: number
  birdAngle: number
  wingTimer: number
  flapPulse: number
  pipes: Pipe[]
  score: number
  best: number
  passedBest: boolean
  scrollX: number
  readyTime: number
  deadElapsed: number
  nextPipeId: number
  flashAlpha: number
  shakeTime: number
  shakeAmp: number
  hitType: 'none' | 'pipe' | 'ground'
  rngState: number
}

export interface StepEvents {
  scored: boolean
  beatBest: boolean
  hit: boolean
}

export function nextRand(state: SkyFlapState): number {
  let x = state.rngState >>> 0
  if (x === 0) x = 0x6d2b79f5
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  state.rngState = x >>> 0
  return state.rngState / 4294967296
}

export function currentSpeed(score: number): number {
  return Math.min(MAX_SPEED, BASE_SPEED + score * 1.45)
}

export function currentGap(score: number): number {
  return Math.max(MIN_GAP, BASE_GAP - Math.floor(score / 4) * 2)
}

export function createSkyFlapState(best = 0, seed = 0x51f1a9): SkyFlapState {
  return {
    phase: 'ready',
    birdY: PLAY_H * 0.45,
    birdVy: 0,
    birdAngle: 0,
    wingTimer: 0,
    flapPulse: 0,
    pipes: [],
    score: 0,
    best: Math.max(0, Math.floor(best)),
    passedBest: false,
    scrollX: 0,
    readyTime: 0,
    deadElapsed: 0,
    nextPipeId: 1,
    flashAlpha: 0,
    shakeTime: 0,
    shakeAmp: 0,
    hitType: 'none',
    rngState: (seed >>> 0) || 0x51f1a9,
  }
}

export function resetRound(state: SkyFlapState, seed?: number): SkyFlapState {
  const nextSeed = seed !== undefined ? seed : ((state.rngState * 1664525 + 1013904223) >>> 0)
  return createSkyFlapState(state.best, nextSeed)
}

export function spawnPipe(state: SkyFlapState, x: number): Pipe {
  const gapH = currentGap(state.score)
  const marginTop = 76
  const marginBottom = 74
  const minY = marginTop + gapH / 2
  const maxY = PLAY_H - marginBottom - gapH / 2
  const rawY = minY + nextRand(state) * Math.max(1, maxY - minY)
  const prev = state.pipes[state.pipes.length - 1]
  // Clamp wild vertical jumps so every gap stays physically fair.
  const maxDelta = 138
  const gapY = prev
    ? Math.max(minY, Math.min(maxY, Math.max(prev.gapY - maxDelta, Math.min(prev.gapY + maxDelta, rawY))))
    : rawY
  const pipe: Pipe = {
    id: state.nextPipeId++,
    x,
    gapY,
    gapH,
    scored: false,
  }
  state.pipes.push(pipe)
  return pipe
}

export function flap(state: SkyFlapState): boolean {
  if (state.phase === 'dead') return false
  if (state.phase === 'ready') {
    state.phase = 'playing'
    state.birdVy = FLAP_VELOCITY
    state.flapPulse = 1
    state.wingTimer = 0
    if (state.pipes.length === 0) {
      spawnPipe(state, WORLD_W + 90)
      spawnPipe(state, WORLD_W + 90 + PIPE_SPACING)
    }
    return true
  }
  state.birdVy = FLAP_VELOCITY
  state.flapPulse = 1
  state.wingTimer = 0
  return true
}

export function canRestart(state: SkyFlapState): boolean {
  return state.phase === 'dead' && state.deadElapsed * 1000 >= DEATH_LOCKOUT_MS
}

function circleRectHit(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number): boolean {
  const nx = Math.max(rx, Math.min(cx, rx + rw))
  const ny = Math.max(ry, Math.min(cy, ry + rh))
  const dx = cx - nx
  const dy = cy - ny
  return dx * dx + dy * dy < r * r
}

function triggerHit(state: SkyFlapState, type: 'pipe' | 'ground', events: StepEvents): void {
  if (state.phase === 'dead') return
  state.phase = 'dead'
  state.hitType = type
  state.deadElapsed = 0
  state.flashAlpha = 0.85
  state.shakeTime = 0.28
  state.shakeAmp = type === 'pipe' ? 7 : 5
  if (type === 'pipe' && state.birdVy < -60) state.birdVy = -60
  if (state.score > state.best) state.best = state.score
  events.hit = true
}

export function stepSkyFlap(state: SkyFlapState, dt: number): StepEvents {
  const events: StepEvents = { scored: false, beatBest: false, hit: false }

  if (state.flashAlpha > 0) state.flashAlpha = Math.max(0, state.flashAlpha - dt * 3.4)
  if (state.shakeTime > 0) state.shakeTime = Math.max(0, state.shakeTime - dt)
  if (state.flapPulse > 0) state.flapPulse = Math.max(0, state.flapPulse - dt * 5.2)

  if (state.phase === 'ready') {
    state.readyTime += dt
    state.wingTimer += dt
    state.scrollX += BASE_SPEED * 0.62 * dt
    state.birdY = PLAY_H * 0.44 + Math.sin(state.readyTime * 3.4) * 9
    state.birdAngle = Math.cos(state.readyTime * 3.4) * 0.08
    return events
  }

  if (state.phase === 'dead') {
    state.deadElapsed += dt
    if (state.birdY + BIRD_VISUAL_R < PLAY_H) {
      state.birdVy = Math.min(MAX_FALL * 1.15, state.birdVy + GRAVITY * dt)
      state.birdY += state.birdVy * dt
      state.birdAngle = Math.min(Math.PI * 0.48, state.birdAngle + dt * 5.4)
      if (state.birdY + BIRD_VISUAL_R >= PLAY_H) {
        state.birdY = PLAY_H - BIRD_VISUAL_R
        state.birdVy = 0
      }
    }
    return events
  }

  // Playing
  const speed = currentSpeed(state.score)
  state.scrollX += speed * dt
  state.wingTimer += dt

  state.birdVy = Math.min(MAX_FALL, state.birdVy + GRAVITY * dt)
  state.birdY += state.birdVy * dt

  // Ceiling softly clamps instead of killing off-screen invisibly.
  if (state.birdY < BIRD_HIT_R) {
    state.birdY = BIRD_HIT_R
    if (state.birdVy < 0) state.birdVy = 0
  }

  const targetAngle = state.birdVy < 0
    ? -0.44
    : Math.min(Math.PI * 0.46, (state.birdVy / MAX_FALL) * 1.75 - 0.15)
  state.birdAngle += (targetAngle - state.birdAngle) * Math.min(1, dt * 11)

  for (const pipe of state.pipes) {
    pipe.x -= speed * dt
    if (!pipe.scored && pipe.x + PIPE_W < BIRD_X) {
      pipe.scored = true
      const prevBest = state.best
      state.score += 1
      events.scored = true
      if (prevBest > 0 && !state.passedBest && state.score > prevBest) {
        state.passedBest = true
        events.beatBest = true
      }
      if (state.score > state.best) state.best = state.score
    }
  }

  while (state.pipes.length > 0 && state.pipes[0]!.x + PIPE_W < -30) {
    state.pipes.shift()
  }
  const last = state.pipes[state.pipes.length - 1]
  if (!last || last.x < WORLD_W + 90 - PIPE_SPACING) {
    spawnPipe(state, last ? last.x + PIPE_SPACING : WORLD_W + 90)
  }

  // Ground collision
  if (state.birdY + BIRD_HIT_R >= PLAY_H) {
    state.birdY = PLAY_H - BIRD_VISUAL_R
    triggerHit(state, 'ground', events)
    return events
  }

  // Pipe collision (slightly inset horizontally too for fair feel)
  for (const pipe of state.pipes) {
    const rx = pipe.x + 2
    const rw = PIPE_W - 4
    const topH = pipe.gapY - pipe.gapH / 2
    const botY = pipe.gapY + pipe.gapH / 2
    if (
      circleRectHit(BIRD_X, state.birdY, BIRD_HIT_R, rx, 0, rw, topH) ||
      circleRectHit(BIRD_X, state.birdY, BIRD_HIT_R, rx, botY, rw, PLAY_H - botY)
    ) {
      triggerHit(state, 'pipe', events)
      return events
    }
  }

  return events
}

export function skyStage(score: number): { index: number; progress: number } {
  const span = 15
  const index = Math.floor(score / span) % 3
  return { index, progress: (score % span) / span }
}
