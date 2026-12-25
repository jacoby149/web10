export type MathMode = 'flow' | 'sprint'
export type RunPhase = 'title' | 'playing' | 'paused' | 'over'

export interface GridBlock {
  id: number
  rows: number
  cols: number
  product: number
  x: number
  y: number
  w: number
  h: number
  unit: number
  visited: boolean
  isChoice: boolean
  correct: boolean
  chosen: boolean
  wrong: boolean
  litCount: number
  lane: number
}

export interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  color: string
  life: number
  maxLife: number
  size: number
}

export interface FactRecord {
  rows: number
  cols: number
  product: number
  ok: boolean
}

export interface MathRunState {
  phase: RunPhase
  mode: MathMode
  focusTable: number | null // null = Mix (2..12)
  blocks: GridBlock[]
  nextBlockId: number
  playerX: number
  playerY: number
  vy: number
  grounded: boolean
  jumpsLeft: number
  coyoteTimer: number
  jumpBufferTimer: number
  targetLane: number // 0=top, 1=mid, 2=low for sprint quick-pick
  currentPrompt: { rows: number; cols: number; product: number; answered: boolean } | null
  speed: number
  score: number
  bestScore: number
  streak: number
  bestStreak: number
  correctCount: number
  wrongCount: number
  lives: number
  history: FactRecord[]
  scrollX: number
  animTime: number
  shakeTimer: number
  flashTimer: number
  flashTone: 'good' | 'bad'
  sparks: Spark[]
  seed: number
}

export const WORLD_W = 960
export const WORLD_H = 540
export const PLAYER_X = 210
export const SUN_R = 24
export const GRAVITY = 1950
export const JUMP_VEL = -710
export const DOUBLE_JUMP_VEL = -620

function makeRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function pickFactorPair(focusTable: number | null, rng: () => number): [number, number] {
  if (focusTable !== null && focusTable >= 2 && focusTable <= 12) {
    const other = 2 + Math.floor(rng() * 11)
    return rng() > 0.5 ? [focusTable, other] : [other, focusTable]
  }
  const r = 2 + Math.floor(rng() * 8) // 2..9 keeps grid blocks readable visually
  const c = 2 + Math.floor(rng() * 9) // 2..10
  return [r, c]
}

export function makeDistractors(product: number, rows: number, cols: number, rng: () => number): number[] {
  const candidates = new Set<number>()
  const offsets = [rows, -rows, cols, -cols, 2, -2, 4, -4, 6, -6, 10, -10]
  for (const off of offsets) {
    const val = product + off
    if (val >= 4 && val !== product) candidates.add(val)
  }
  const pool = [...candidates]
  const picked: number[] = []
  while (picked.length < 2 && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length)
    picked.push(pool.splice(idx, 1)[0]!)
  }
  while (picked.length < 2) picked.push(product + (picked.length + 1) * 3)
  return picked
}

function buildFlowBlock(state: MathRunState, prevEndX: number, prevY: number, rng: () => number): GridBlock {
  const [rows, cols] = pickFactorPair(state.focusTable, rng)
  const unit = 26
  const w = Math.max(120, Math.min(280, cols * unit))
  const h = Math.max(76, Math.min(210, rows * unit))
  const gap = Math.round(52 + rng() * 44)
  const deltaY = (rng() - 0.5) * 90
  const y = Math.round(Math.max(210, Math.min(WORLD_H - h - 28, prevY + deltaY)))
  return {
    id: state.nextBlockId++,
    rows,
    cols,
    product: rows * cols,
    x: prevEndX + gap,
    y,
    w,
    h,
    unit: w / cols,
    visited: false,
    isChoice: false,
    correct: true,
    chosen: false,
    wrong: false,
    litCount: 0,
    lane: 1,
  }
}

export function buildSprintGroup(state: MathRunState, startX: number, rng: () => number): { blocks: GridBlock[]; prompt: { rows: number; cols: number; product: number; answered: boolean } } {
  const [rows, cols] = pickFactorPair(state.focusTable, rng)
  const product = rows * cols
  const distractors = makeDistractors(product, rows, cols, rng)
  const options = [
    { val: product, ok: true },
    { val: distractors[0]!, ok: false },
    { val: distractors[1]!, ok: false },
  ]
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = options[i]!
    options[i] = options[j]!
    options[j] = tmp
  }
  const laneYs = [178, 304, 430]
  const blocks: GridBlock[] = options.map((opt, lane) => ({
    id: state.nextBlockId++,
    rows,
    cols,
    product: opt.val,
    x: startX,
    y: laneYs[lane]!,
    w: 224,
    h: 72,
    unit: 28,
    visited: false,
    isChoice: true,
    correct: opt.ok,
    chosen: false,
    wrong: false,
    litCount: 0,
    lane,
  }))
  return {
    blocks,
    prompt: { rows, cols, product, answered: false },
  }
}

export function createInitialState(opts?: {
  mode?: MathMode
  focusTable?: number | null
  bestScore?: number
  seed?: number
}): MathRunState {
  const seed = opts?.seed ?? 19982017
  const mode = opts?.mode ?? 'sprint'
  const focusTable = opts?.focusTable ?? null
  const state: MathRunState = {
    phase: 'title',
    mode,
    focusTable,
    blocks: [],
    nextBlockId: 1,
    playerX: PLAYER_X,
    playerY: 304 - SUN_R,
    vy: 0,
    grounded: true,
    jumpsLeft: 2,
    coyoteTimer: 0.12,
    jumpBufferTimer: 0,
    targetLane: 1,
    currentPrompt: null,
    speed: mode === 'flow' ? 205 : 225,
    score: 0,
    bestScore: opts?.bestScore ?? 0,
    streak: 0,
    bestStreak: 0,
    correctCount: 0,
    wrongCount: 0,
    lives: 3,
    history: [],
    scrollX: 0,
    animTime: 0,
    shakeTimer: 0,
    flashTimer: 0,
    flashTone: 'good',
    sparks: [],
    seed,
  }
  const rng = makeRng(seed)

  // Starting terracotta starter block (4 x 8 = 32 nod to mathrun.png!)
  state.blocks.push({
    id: state.nextBlockId++,
    rows: 4,
    cols: 8,
    product: 32,
    x: PLAYER_X - 44,
    y: 304,
    w: 224,
    h: 104,
    unit: 28,
    visited: true,
    isChoice: false,
    correct: true,
    chosen: false,
    wrong: false,
    litCount: 32,
    lane: 1,
  })

  if (mode === 'flow') {
    let endX = state.blocks[0]!.x + state.blocks[0]!.w
    let prevY = 304
    for (let i = 0; i < 6; i++) {
      const b = buildFlowBlock(state, endX, prevY, rng)
      state.blocks.push(b)
      endX = b.x + b.w
      prevY = b.y
    }
  } else {
    const firstGroup = buildSprintGroup(state, 560, rng)
    state.blocks.push(...firstGroup.blocks)
    state.currentPrompt = firstGroup.prompt
    const secondGroup = buildSprintGroup(state, 1080, rng)
    state.blocks.push(...secondGroup.blocks)
  }

  return state
}

function emitSparks(state: MathRunState, x: number, y: number, color: string, count = 12): void {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + Math.random() * 0.4
    const spd = 80 + Math.random() * 190
    state.sparks.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd - 40,
      color,
      life: 0.45 + Math.random() * 0.25,
      maxLife: 0.7,
      size: 4 + Math.random() * 4,
    })
  }
  if (state.sparks.length > 100) state.sparks.splice(0, state.sparks.length - 100)
}

export function startOrJump(state: MathRunState): void {
  if (state.phase === 'title') {
    state.phase = 'playing'
    return
  }
  if (state.phase !== 'playing') return
  if (state.mode === 'flow') {
    state.jumpBufferTimer = 0.14
  } else {
    // In Sprint mode, Up/Jump moves sun up one lane
    state.targetLane = Math.max(0, state.targetLane - 1)
  }
}

export function setSprintLane(state: MathRunState, lane: number): void {
  if (state.phase === 'title') state.phase = 'playing'
  state.targetLane = Math.max(0, Math.min(2, lane))
}

export function moveSprintLane(state: MathRunState, delta: number): void {
  if (state.phase === 'title') state.phase = 'playing'
  state.targetLane = Math.max(0, Math.min(2, state.targetLane + delta))
}

export interface MathEvents {
  jumped: boolean
  goodHit: boolean
  badHit: boolean
  fell: boolean
  steppedBlock: boolean
}

export function stepMathRun(state: MathRunState, rawDt: number): MathEvents {
  const events: MathEvents = { jumped: false, goodHit: false, badHit: false, fell: false, steppedBlock: false }
  const dt = Math.min(0.05, Math.max(0, rawDt))
  state.animTime += dt
  if (state.shakeTimer > 0) state.shakeTimer = Math.max(0, state.shakeTimer - dt)
  if (state.flashTimer > 0) state.flashTimer = Math.max(0, state.flashTimer - dt)

  for (let i = state.sparks.length - 1; i >= 0; i--) {
    const s = state.sparks[i]!
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.vy += 420 * dt
    s.life -= dt
    if (s.life <= 0) state.sparks.splice(i, 1)
  }

  if (state.phase === 'title') {
    state.scrollX += 46 * dt
    return events
  }
  if (state.phase !== 'playing') return events

  const rng = makeRng(state.seed + state.nextBlockId * 97 + Math.floor(state.scrollX))
  state.speed = state.mode === 'flow'
    ? 200 + Math.min(110, state.score * 0.25)
    : 225 + Math.min(155, state.streak * 14)
  state.scrollX += state.speed * dt

  for (const b of state.blocks) {
    b.x -= state.speed * dt
    if (b.visited && b.litCount < b.product) {
      b.litCount = Math.min(b.product, b.litCount + Math.max(1, Math.ceil(b.product * dt * 2.4)))
    }
  }

  // Prune passed blocks
  while (state.blocks.length > 0 && state.blocks[0]!.x + state.blocks[0]!.w < -160) {
    state.blocks.shift()
  }

  if (state.mode === 'flow') {
    // Spawn ahead
    let last = state.blocks[state.blocks.length - 1]!
    while (last && last.x + last.w < WORLD_W + 320) {
      const next = buildFlowBlock(state, last.x + last.w, last.y, rng)
      state.blocks.push(next)
      last = next
    }

    if (state.grounded) state.coyoteTimer = 0.12
    else state.coyoteTimer = Math.max(0, state.coyoteTimer - dt)
    if (state.jumpBufferTimer > 0) state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt)

    if (state.jumpBufferTimer > 0) {
      if (state.coyoteTimer > 0) {
        state.vy = JUMP_VEL
        state.grounded = false
        state.coyoteTimer = 0
        state.jumpBufferTimer = 0
        state.jumpsLeft = 1
        events.jumped = true
        emitSparks(state, state.playerX, state.playerY + SUN_R, '#fde047', 8)
      } else if (state.jumpsLeft > 0) {
        state.vy = DOUBLE_JUMP_VEL
        state.jumpsLeft = 0
        state.jumpBufferTimer = 0
        events.jumped = true
        emitSparks(state, state.playerX, state.playerY + SUN_R, '#38bdf8', 10)
      }
    }

    const prevBottom = state.playerY + SUN_R
    state.vy += GRAVITY * dt
    state.playerY += state.vy * dt
    const newBottom = state.playerY + SUN_R

    let landed: GridBlock | null = null
    if (state.vy >= 0) {
      for (const b of state.blocks) {
        if (state.playerX + 12 > b.x && state.playerX - 12 < b.x + b.w) {
          if (prevBottom <= b.y + 18 && newBottom >= b.y) {
            landed = b
            break
          }
        }
      }
    }

    if (landed) {
      state.playerY = landed.y - SUN_R
      state.vy = 0
      state.grounded = true
      state.jumpsLeft = 2
      if (!landed.visited) {
        landed.visited = true
        state.streak++
        if (state.streak > state.bestStreak) state.bestStreak = state.streak
        state.correctCount++
        state.score += 10 + landed.product
        if (state.score > state.bestScore) state.bestScore = state.score
        events.steppedBlock = true
        emitSparks(state, state.playerX, landed.y, '#facc15', 10)
      }
    } else {
      state.grounded = false
    }

    if (state.playerY > WORLD_H + 80) {
      events.fell = true
      state.lives--
      state.streak = 0
      state.shakeTimer = 0.25
      if (state.lives <= 0) {
        state.phase = 'over'
        return events
      }
      const safe = state.blocks.find((b) => b.x + b.w > state.playerX) ?? state.blocks[0]
      state.playerY = (safe?.y ?? 300) - SUN_R - 70
      state.vy = -120
      state.jumpsLeft = 2
    }
  } else {
    // SPRINT MODE: smooth vertical easing between 3 lanes + collision against next answer trio!
    const laneCenterY = [178 - SUN_R, 304 - SUN_R, 430 - SUN_R]
    const goalY = laneCenterY[state.targetLane]!
    state.playerY += (goalY - state.playerY) * Math.min(1, dt * 16)

    // Spawn more choice groups
    const rightmostX = state.blocks.reduce((max, b) => Math.max(max, b.x), 0)
    if (rightmostX < WORLD_W + 240) {
      const group = buildSprintGroup(state, Math.max(WORLD_W + 140, rightmostX + 520), rng)
      state.blocks.push(...group.blocks)
    }

    // Track upcoming unchosen group as currentPrompt
    const upcoming = state.blocks.find((b) => b.isChoice && !b.chosen && b.x + b.w > state.playerX - 20)
    if (upcoming) {
      state.currentPrompt = {
        rows: upcoming.rows,
        cols: upcoming.cols,
        product: upcoming.rows * upcoming.cols,
        answered: false,
      }
    }

    // Check when player reaches a choice group!
    for (const b of state.blocks) {
      if (!b.isChoice || b.chosen) continue
      if (b.x <= state.playerX + 12 && b.x + b.w >= state.playerX - 12 && b.lane === state.targetLane) {
        // Mark entire trio as resolved
        const groupX = b.x
        for (const peer of state.blocks) {
          if (peer.isChoice && Math.abs(peer.x - groupX) < 12) peer.chosen = true
        }
        b.visited = true
        b.litCount = b.product
        if (b.correct) {
          state.streak++
          if (state.streak > state.bestStreak) state.bestStreak = state.streak
          state.correctCount++
          state.score += 20 + state.streak * 5
          if (state.score > state.bestScore) state.bestScore = state.score
          state.flashTone = 'good'
          state.flashTimer = 0.22
          state.history.push({ rows: b.rows, cols: b.cols, product: b.rows * b.cols, ok: true })
          events.goodHit = true
          emitSparks(state, state.playerX + 20, b.y + 36, '#4ade80', 16)
        } else {
          b.wrong = true
          state.streak = 0
          state.wrongCount++
          state.lives--
          state.shakeTimer = 0.28
          state.flashTone = 'bad'
          state.flashTimer = 0.26
          state.history.push({ rows: b.rows, cols: b.cols, product: b.rows * b.cols, ok: false })
          events.badHit = true
          emitSparks(state, state.playerX + 20, b.y + 36, '#f87171', 16)
          if (state.lives <= 0) {
            state.phase = 'over'
            return events
          }
        }
        break
      }
    }
  }

  return events
}
