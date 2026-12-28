export type BreakerStatus = 'ready' | 'playing' | 'paused' | 'won' | 'lost'

export type PowerUpType = 'expand' | 'shrink' | 'multi' | 'catch' | 'laser' | 'fire' | 'slow' | 'life'

export interface PowerUpMeta {
  code: string
  label: string
  toast: string
  color: string
  accent: string
  duration: number
  hazard?: boolean
}

export const POWERUP_META: Record<PowerUpType, PowerUpMeta> = {
  expand: { code: 'E', label: 'Wide paddle', toast: 'WIDE!', color: '#2b7fff', accent: '#9ed0ff', duration: 12 },
  shrink: { code: 'N', label: 'Narrow paddle', toast: 'NARROW!', color: '#e65c2e', accent: '#ffc2ad', duration: 10, hazard: true },
  multi: { code: 'M', label: 'Multi-ball', toast: 'MULTI-BALL!', color: '#14b8d4', accent: '#b5f4ff', duration: 0 },
  catch: { code: 'C', label: 'Catch paddle', toast: 'CATCH!', color: '#22b568', accent: '#aef5cf', duration: 14 },
  laser: { code: 'L', label: 'Lasers', toast: 'LASERS!', color: '#e0332f', accent: '#ffbab8', duration: 12 },
  fire: { code: 'F', label: 'Fireball', toast: 'FIREBALL!', color: '#f28a1e', accent: '#ffe18f', duration: 8 },
  slow: { code: 'S', label: 'Slow ball', toast: 'SLOW!', color: '#8b5cf6', accent: '#ddd6fe', duration: 10 },
  life: { code: '+1', label: 'Extra ship', toast: '+1 SHIP!', color: '#e040a0', accent: '#ffc2e6', duration: 0 },
}

export const TIMED_EFFECTS = ['expand', 'shrink', 'catch', 'laser', 'fire', 'slow'] as const
export type TimedEffectType = typeof TIMED_EFFECTS[number]

export interface ActiveEffects {
  expand: number
  shrink: number
  catch: number
  laser: number
  fire: number
  slow: number
}

export interface PowerUpDrop {
  id: number
  type: PowerUpType
  x: number
  y: number
  w: number
  h: number
  vy: number
}

export interface LaserBolt {
  id: number
  x: number
  y: number
  w: number
  h: number
  vy: number
}

export interface PickupEvent {
  type: PowerUpType
  seq: number
  x: number
  y: number
}

export interface Brick {
  id: number
  x: number
  y: number
  w: number
  h: number
  hp: number
  maxHp: number
  colorIndex: number
}

export interface Paddle {
  x: number
  y: number
  w: number
  h: number
  speed: number
}

export interface Ball {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  caughtOffset?: number | null
}

export interface BrickBreakerState {
  width: number
  height: number
  status: BreakerStatus
  level: number
  score: number
  lives: number
  paddle: Paddle
  ball: Ball
  extraBalls: Ball[]
  ballAttached: boolean
  bricks: Brick[]
  powerUps: PowerUpDrop[]
  lasers: LaserBolt[]
  effects: ActiveEffects
  laserCooldown: number
  nextEntityId: number
  bricksSinceDrop: number
  pickupSeq: number
  lastPickup: PickupEvent | null
}

export const BOARD_WIDTH = 480
export const BOARD_HEIGHT = 700
export const MAX_LEVELS = 3
export const MAX_LIVES = 5
export const MAX_BALLS = 7
export const BASE_PADDLE_WIDTH = 92
export const WIDE_PADDLE_WIDTH = 140
export const NARROW_PADDLE_WIDTH = 60
export const POWERUP_WIDTH = 42
export const POWERUP_HEIGHT = 18
export const POWERUP_FALL_SPEED = 165
export const POWERUP_DROP_CHANCE = 0.28
export const POWERUP_PITY_BRICKS = 5
export const POWERUP_BONUS_SCORE = 50
export const LASER_WIDTH = 4
export const LASER_HEIGHT = 14
export const LASER_SPEED = 680
export const LASER_COOLDOWN = 0.42
export const SLOW_SPEED_FACTOR = 0.68

const DROP_WEIGHTS: ReadonlyArray<{ type: PowerUpType; weight: number }> = [
  { type: 'expand', weight: 18 },
  { type: 'multi', weight: 18 },
  { type: 'laser', weight: 16 },
  { type: 'fire', weight: 14 },
  { type: 'catch', weight: 14 },
  { type: 'slow', weight: 10 },
  { type: 'shrink', weight: 6 },
  { type: 'life', weight: 4 },
]

const LEVEL_MAPS: number[][][] = [
  [
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
    [2, 1, 2, 1, 1, 2, 1, 2],
    [1, 1, 1, 1, 1, 1, 1, 1],
  ],
  [
    [2, 2, 1, 1, 1, 1, 2, 2],
    [2, 0, 2, 1, 1, 2, 0, 2],
    [1, 1, 1, 2, 2, 1, 1, 1],
    [1, 2, 1, 1, 1, 1, 2, 1],
    [1, 1, 1, 1, 1, 1, 1, 1],
  ],
  [
    [3, 2, 2, 3, 3, 2, 2, 3],
    [2, 2, 1, 2, 2, 1, 2, 2],
    [1, 2, 2, 1, 1, 2, 2, 1],
    [2, 1, 2, 2, 2, 2, 1, 2],
    [1, 1, 1, 1, 1, 1, 1, 1],
  ],
]

export function emptyEffects(): ActiveEffects {
  return { expand: 0, shrink: 0, catch: 0, laser: 0, fire: 0, slow: 0 }
}

export function baseBallSpeed(level: number): number {
  return 430 + (level - 1) * 45
}

export function targetBallSpeed(level: number, effects: ActiveEffects): number {
  const base = baseBallSpeed(level)
  return effects.slow > 0 ? base * SLOW_SPEED_FACTOR : base
}

export function getAllBalls(state: BrickBreakerState): Ball[] {
  return [state.ball, ...state.extraBalls]
}

export function hasCaughtBall(state: BrickBreakerState): boolean {
  return state.ballAttached || state.ball.caughtOffset != null || state.extraBalls.some((b) => b.caughtOffset != null)
}

export function buildLevelBricks(level: number, width = BOARD_WIDTH): Brick[] {
  const layout = LEVEL_MAPS[(Math.max(1, level) - 1) % LEVEL_MAPS.length]!
  const cols = layout[0]!.length
  const padX = 24
  const padTop = 72
  const gap = 6
  const brickW = (width - padX * 2 - gap * (cols - 1)) / cols
  const brickH = 22
  const bricks: Brick[] = []
  let id = 1

  layout.forEach((row, r) => {
    row.forEach((hp, c) => {
      if (hp <= 0) return
      bricks.push({
        id: id++,
        x: padX + c * (brickW + gap),
        y: padTop + r * (brickH + gap),
        w: brickW,
        h: brickH,
        hp,
        maxHp: hp,
        colorIndex: ((r + hp) % 5) + 1,
      })
    })
  })
  return bricks
}

function resetBallOnPaddle(paddle: Paddle, r = 8): Ball {
  return {
    x: paddle.x + paddle.w / 2,
    y: paddle.y - r - 2,
    vx: 0,
    vy: 0,
    r,
    caughtOffset: 0,
  }
}

function clampCaughtOffset(offset: number, paddle: Paddle, r: number): number {
  const maxOffset = Math.max(0, paddle.w / 2 - r)
  return Math.max(-maxOffset, Math.min(maxOffset, offset))
}

function positionCaughtBall(ball: Ball, paddle: Paddle): Ball {
  const offset = clampCaughtOffset(ball.caughtOffset ?? 0, paddle, ball.r)
  return {
    ...ball,
    x: paddle.x + paddle.w / 2 + offset,
    y: paddle.y - ball.r - 2,
    vx: 0,
    vy: 0,
    caughtOffset: offset,
  }
}

function resizePaddle(paddle: Paddle, newWidth: number, boardWidth: number): Paddle {
  const center = paddle.x + paddle.w / 2
  const x = Math.max(0, Math.min(boardWidth - newWidth, center - newWidth / 2))
  return { ...paddle, x, w: newWidth }
}

function scaleBallVelocity(ball: Ball, speed: number): Ball {
  if (ball.caughtOffset != null) return ball
  const current = Math.hypot(ball.vx, ball.vy)
  if (current <= 0.001) return ball
  const ratio = speed / current
  const vx = ball.vx * ratio
  const vy = ball.vy * ratio
  return { ...ball, vx, vy }
}

function launchFromOffset(ball: Ball, paddle: Paddle, speed: number): Ball {
  const relative = Math.max(-1, Math.min(1, (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2)))
  const angle = Math.abs(relative) < 0.05 ? 0.43 : relative * (Math.PI / 3)
  return {
    ...ball,
    vx: Math.sin(angle) * speed,
    vy: -Math.max(120, Math.cos(angle) * speed),
    y: paddle.y - ball.r - 2,
    caughtOffset: null,
  }
}

function rotateBall(ball: Ball, deltaAngle: number, speed: number): Ball {
  const baseAngle = Math.hypot(ball.vx, ball.vy) > 0.001 ? Math.atan2(ball.vy, ball.vx) : -Math.PI / 2
  const angle = baseAngle + deltaAngle
  let vx = Math.cos(angle) * speed
  let vy = Math.sin(angle) * speed
  // Avoid near-horizontal infinite loops.
  if (Math.abs(vy) < 120) {
    const signY = vy === 0 ? -1 : Math.sign(vy)
    const signX = vx === 0 ? 1 : Math.sign(vx)
    vy = signY * 120
    vx = signX * Math.sqrt(Math.max(0, speed * speed - vy * vy))
  }
  return { x: ball.x, y: ball.y, vx, vy, r: ball.r, caughtOffset: null }
}

function rollPowerUpType(lives: number, rng: () => number): PowerUpType {
  const pool = lives >= MAX_LIVES ? DROP_WEIGHTS.filter((entry) => entry.type !== 'life') : DROP_WEIGHTS
  const total = pool.reduce((sum, entry) => sum + entry.weight, 0)
  let pick = Math.max(0, Math.min(0.999999, rng())) * total
  for (const entry of pool) {
    pick -= entry.weight
    if (pick <= 0) return entry.type
  }
  return pool[0]!.type
}

function spawnDrop(
  drops: PowerUpDrop[],
  brick: Brick,
  lives: number,
  bricksSinceDrop: number,
  nextEntityId: number,
  boardWidth: number,
  rng: () => number,
): { drops: PowerUpDrop[]; bricksSinceDrop: number; nextEntityId: number } {
  const forceDrop = bricksSinceDrop + 1 >= POWERUP_PITY_BRICKS
  if (!forceDrop && rng() >= POWERUP_DROP_CHANCE) {
    return { drops, bricksSinceDrop: bricksSinceDrop + 1, nextEntityId }
  }
  const type = rollPowerUpType(lives, rng)
  const x = Math.max(8, Math.min(boardWidth - POWERUP_WIDTH - 8, brick.x + brick.w / 2 - POWERUP_WIDTH / 2))
  const drop: PowerUpDrop = {
    id: nextEntityId,
    type,
    x,
    y: brick.y + brick.h / 2 - POWERUP_HEIGHT / 2,
    w: POWERUP_WIDTH,
    h: POWERUP_HEIGHT,
    vy: POWERUP_FALL_SPEED,
  }
  return {
    drops: [...drops, drop],
    bricksSinceDrop: 0,
    nextEntityId: nextEntityId + 1,
  }
}

export function createGame(level = 1): BrickBreakerState {
  const paddle: Paddle = {
    x: (BOARD_WIDTH - BASE_PADDLE_WIDTH) / 2,
    y: BOARD_HEIGHT - 44,
    w: BASE_PADDLE_WIDTH,
    h: 14,
    speed: 380,
  }
  return {
    width: BOARD_WIDTH,
    height: BOARD_HEIGHT,
    status: 'ready',
    level,
    score: 0,
    lives: 3,
    paddle,
    ball: resetBallOnPaddle(paddle),
    extraBalls: [],
    ballAttached: true,
    bricks: buildLevelBricks(level, BOARD_WIDTH),
    powerUps: [],
    lasers: [],
    effects: emptyEffects(),
    laserCooldown: 0,
    nextEntityId: 1,
    bricksSinceDrop: 0,
    pickupSeq: 0,
    lastPickup: null,
  }
}

export function movePaddle(state: BrickBreakerState, targetX: number): BrickBreakerState {
  const clamped = Math.max(0, Math.min(state.width - state.paddle.w, targetX))
  const paddle = { ...state.paddle, x: clamped }
  const ball = state.ballAttached
    ? resetBallOnPaddle(paddle, state.ball.r)
    : state.ball.caughtOffset != null
      ? positionCaughtBall(state.ball, paddle)
      : state.ball
  const extraBalls = state.extraBalls.map((b) => (b.caughtOffset != null ? positionCaughtBall(b, paddle) : b))
  return { ...state, paddle, ball, extraBalls }
}

export function movePaddleBy(state: BrickBreakerState, deltaX: number): BrickBreakerState {
  return movePaddle(state, state.paddle.x + deltaX)
}

export function launchBall(state: BrickBreakerState): BrickBreakerState {
  if (state.status === 'won' || state.status === 'lost') return state
  if (state.status === 'paused') return { ...state, status: 'playing' }
  const speed = targetBallSpeed(state.level, state.effects)
  if (state.ballAttached) {
    return {
      ...state,
      status: 'playing',
      ballAttached: false,
      ball: {
        ...state.ball,
        vx: speed * 0.42,
        vy: -speed * 0.91,
        caughtOffset: null,
      },
    }
  }
  const hasCaught = state.ball.caughtOffset != null || state.extraBalls.some((b) => b.caughtOffset != null)
  if (!hasCaught) return state
  return {
    ...state,
    status: 'playing',
    ball: state.ball.caughtOffset != null ? launchFromOffset(state.ball, state.paddle, speed) : state.ball,
    extraBalls: state.extraBalls.map((b) => (b.caughtOffset != null ? launchFromOffset(b, state.paddle, speed) : b)),
  }
}

export function togglePause(state: BrickBreakerState): BrickBreakerState {
  if (state.status === 'playing') return { ...state, status: 'paused' }
  if (state.status === 'paused') return { ...state, status: 'playing' }
  return state
}

export function fireLaser(state: BrickBreakerState): BrickBreakerState {
  if (state.status !== 'playing' || state.effects.laser <= 0 || state.laserCooldown > 0) return state
  const y = state.paddle.y - LASER_HEIGHT
  const leftX = state.paddle.x + 12 - LASER_WIDTH / 2
  const rightX = state.paddle.x + state.paddle.w - 12 - LASER_WIDTH / 2
  const id = state.nextEntityId
  return {
    ...state,
    lasers: [
      ...state.lasers,
      { id, x: leftX, y, w: LASER_WIDTH, h: LASER_HEIGHT, vy: -LASER_SPEED },
      { id: id + 1, x: rightX, y, w: LASER_WIDTH, h: LASER_HEIGHT, vy: -LASER_SPEED },
    ],
    laserCooldown: LASER_COOLDOWN,
    nextEntityId: id + 2,
  }
}

export function applyPowerUp(
  state: BrickBreakerState,
  type: PowerUpType,
  x = state.paddle.x + state.paddle.w / 2,
  y = state.paddle.y,
): BrickBreakerState {
  const effects: ActiveEffects = { ...state.effects }
  let paddle = state.paddle
  let lives = state.lives
  let ball = state.ball
  let extraBalls = state.extraBalls
  let ballAttached = state.ballAttached
  let laserCooldown = state.laserCooldown
  const meta = POWERUP_META[type]
  const speed = targetBallSpeed(state.level, effects)

  switch (type) {
    case 'expand':
      effects.expand = meta.duration
      effects.shrink = 0
      paddle = resizePaddle(paddle, WIDE_PADDLE_WIDTH, state.width)
      break
    case 'shrink':
      effects.shrink = meta.duration
      effects.expand = 0
      paddle = resizePaddle(paddle, NARROW_PADDLE_WIDTH, state.width)
      break
    case 'catch':
      effects.catch = meta.duration
      break
    case 'laser':
      effects.laser = meta.duration
      laserCooldown = 0
      break
    case 'fire':
      effects.fire = meta.duration
      break
    case 'slow': {
      effects.slow = meta.duration
      const slowSpeed = targetBallSpeed(state.level, effects)
      ball = scaleBallVelocity(ball, slowSpeed)
      extraBalls = extraBalls.map((b) => scaleBallVelocity(b, slowSpeed))
      break
    }
    case 'life':
      lives = Math.min(MAX_LIVES, lives + 1)
      break
    case 'multi': {
      const sourceBalls = [ball, ...extraBalls]
      const additions: Ball[] = []
      for (const source of sourceBalls) {
        if (sourceBalls.length + additions.length >= MAX_BALLS) break
        const activeSource = source.caughtOffset != null || ballAttached ? launchFromOffset(source, paddle, speed) : source
        for (const angle of [-0.42, 0.42]) {
          if (sourceBalls.length + additions.length >= MAX_BALLS) break
          additions.push(rotateBall(activeSource, angle, speed))
        }
      }
      if (additions.length > 0) {
        if (ballAttached && state.status === 'playing') {
          ball = launchFromOffset(ball, paddle, speed)
          ballAttached = false
        }
        extraBalls = [...extraBalls, ...additions]
      }
      break
    }
  }

  // Keep any caught balls inside the paddle if its width changed.
  if (paddle.w !== state.paddle.w) {
    if (ballAttached) ball = resetBallOnPaddle(paddle, ball.r)
    else if (ball.caughtOffset != null) ball = positionCaughtBall(ball, paddle)
    extraBalls = extraBalls.map((b) => (b.caughtOffset != null ? positionCaughtBall(b, paddle) : b))
  }

  const pickupSeq = state.pickupSeq + 1
  return {
    ...state,
    paddle,
    lives,
    ball,
    extraBalls,
    ballAttached,
    effects,
    laserCooldown,
    pickupSeq,
    lastPickup: { type, seq: pickupSeq, x, y },
  }
}

function circleIntersectsRect(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number): boolean {
  const closestX = Math.max(rx, Math.min(cx, rx + rw))
  const closestY = Math.max(ry, Math.min(cy, ry + rh))
  const dx = cx - closestX
  const dy = cy - closestY
  return dx * dx + dy * dy <= r * r
}

function rectsOverlap(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by
}

function resetAfterBreak(state: BrickBreakerState, paddleWidth = BASE_PADDLE_WIDTH): Paddle {
  return resizePaddle(state.paddle, paddleWidth, state.width)
}

export function stepGame(state: BrickBreakerState, dtSeconds: number, rng: () => number = Math.random): BrickBreakerState {
  if (state.status !== 'playing') return state
  const dt = Math.min(0.05, Math.max(0, dtSeconds))
  if (dt === 0) return state

  // Tick timed effects
  const prevEffects = state.effects
  const effects: ActiveEffects = {
    expand: Math.max(0, prevEffects.expand - dt),
    shrink: Math.max(0, prevEffects.shrink - dt),
    catch: Math.max(0, prevEffects.catch - dt),
    laser: Math.max(0, prevEffects.laser - dt),
    fire: Math.max(0, prevEffects.fire - dt),
    slow: Math.max(0, prevEffects.slow - dt),
  }

  let paddle = state.paddle
  if ((prevEffects.expand > 0 && effects.expand === 0) || (prevEffects.shrink > 0 && effects.shrink === 0)) {
    paddle = resizePaddle(paddle, BASE_PADDLE_WIDTH, state.width)
  }

  let score = state.score
  let lives = state.lives
  let bricks = state.bricks.map((b) => ({ ...b }))
  let powerUps = state.powerUps.map((d) => ({ ...d }))
  let bricksSinceDrop = state.bricksSinceDrop
  let nextEntityId = state.nextEntityId
  let pickupSeq = state.pickupSeq
  let lastPickup = state.lastPickup
  let laserCooldown = Math.max(0, state.laserCooldown - dt)
  const slowExpired = prevEffects.slow > 0 && effects.slow === 0
  const catchExpired = prevEffects.catch > 0 && effects.catch === 0
  const releaseSpeed = targetBallSpeed(state.level, effects)

  // Move balls (ball 0 stays primary unless it drops while extra balls survive).
  const initialBalls: Ball[] = [
    { ...state.ball },
    ...state.extraBalls.map((b) => ({ ...b })),
  ]
  const survivingBalls: Ball[] = []
  let ballAttached = state.ballAttached

  for (let bi = 0; bi < initialBalls.length; bi++) {
    let ball = initialBalls[bi]!
    const isPrimaryWaiting = bi === 0 && ballAttached
    if (isPrimaryWaiting) {
      ball = resetBallOnPaddle(paddle, ball.r)
      survivingBalls.push(ball)
      continue
    }
    if (ball.caughtOffset != null) {
      ball = positionCaughtBall(ball, paddle)
      if (catchExpired) ball = launchFromOffset(ball, paddle, releaseSpeed)
      survivingBalls.push(ball)
      continue
    }

    if (slowExpired) ball = scaleBallVelocity(ball, baseBallSpeed(state.level))

    ball.x += ball.vx * dt
    ball.y += ball.vy * dt

    // Walls
    if (ball.x - ball.r < 0) {
      ball.x = ball.r
      ball.vx = Math.abs(ball.vx)
    } else if (ball.x + ball.r > state.width) {
      ball.x = state.width - ball.r
      ball.vx = -Math.abs(ball.vx)
    }
    if (ball.y - ball.r < 0) {
      ball.y = ball.r
      ball.vy = Math.abs(ball.vy)
    }

    // Paddle bounce or catch
    if (ball.vy > 0 && circleIntersectsRect(ball.x, ball.y, ball.r, paddle.x, paddle.y, paddle.w, paddle.h)) {
      if (effects.catch > 0) {
        const offset = clampCaughtOffset(ball.x - (paddle.x + paddle.w / 2), paddle, ball.r)
        ball = positionCaughtBall({ ...ball, caughtOffset: offset }, paddle)
      } else {
        const relative = Math.max(-1, Math.min(1, (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2)))
        const speed = Math.hypot(ball.vx, ball.vy)
        const angle = relative * (Math.PI / 3)
        ball.vx = Math.sin(angle) * speed
        ball.vy = -Math.max(120, Math.cos(angle) * speed)
        ball.y = paddle.y - ball.r - 1
      }
    }

    // Brick collision
    const piercing = effects.fire > 0
    for (let i = bricks.length - 1; i >= 0; i--) {
      const brick = bricks[i]!
      if (!circleIntersectsRect(ball.x, ball.y, ball.r, brick.x, brick.y, brick.w, brick.h)) continue
      if (piercing) {
        bricks.splice(i, 1)
        score += 100
        const spawned = spawnDrop(powerUps, brick, lives, bricksSinceDrop, nextEntityId, state.width, rng)
        powerUps = spawned.drops
        bricksSinceDrop = spawned.bricksSinceDrop
        nextEntityId = spawned.nextEntityId
        continue
      }
      const overlapLeft = ball.x + ball.r - brick.x
      const overlapRight = brick.x + brick.w - (ball.x - ball.r)
      const overlapTop = ball.y + ball.r - brick.y
      const overlapBottom = brick.y + brick.h - (ball.y - ball.r)
      const minOverlapX = Math.min(overlapLeft, overlapRight)
      const minOverlapY = Math.min(overlapTop, overlapBottom)
      if (minOverlapX < minOverlapY) ball.vx = -ball.vx
      else ball.vy = -ball.vy

      brick.hp -= 1
      if (brick.hp <= 0) {
        bricks.splice(i, 1)
        score += 100
        const spawned = spawnDrop(powerUps, brick, lives, bricksSinceDrop, nextEntityId, state.width, rng)
        powerUps = spawned.drops
        bricksSinceDrop = spawned.bricksSinceDrop
        nextEntityId = spawned.nextEntityId
      } else {
        score += 25
      }
      break
    }

    // Ball lost check
    if (ball.y - ball.r > state.height) continue
    survivingBalls.push(ball)
  }

  // Advance laser bolts and check brick hits
  const nextLasers: LaserBolt[] = []
  for (const bolt of state.lasers) {
    const y = bolt.y + bolt.vy * dt
    if (y + bolt.h < 0) continue
    let hit = false
    for (let i = bricks.length - 1; i >= 0; i--) {
      const brick = bricks[i]!
      if (!rectsOverlap(bolt.x, y, bolt.w, bolt.h, brick.x, brick.y, brick.w, brick.h)) continue
      hit = true
      brick.hp -= 1
      if (brick.hp <= 0) {
        bricks.splice(i, 1)
        score += 100
        const spawned = spawnDrop(powerUps, brick, lives, bricksSinceDrop, nextEntityId, state.width, rng)
        powerUps = spawned.drops
        bricksSinceDrop = spawned.bricksSinceDrop
        nextEntityId = spawned.nextEntityId
      } else {
        score += 25
      }
      break
    }
    if (!hit) nextLasers.push({ ...bolt, y })
  }

  // Level clear check
  if (bricks.length === 0) {
    const cleanPaddle = resetAfterBreak(state, BASE_PADDLE_WIDTH)
    const primaryBall = survivingBalls[0] ?? state.ball
    if (state.level >= MAX_LEVELS) {
      return {
        ...state,
        paddle: cleanPaddle,
        bricks,
        ball: primaryBall,
        extraBalls: [],
        powerUps: [],
        lasers: [],
        effects: emptyEffects(),
        laserCooldown: 0,
        bricksSinceDrop,
        nextEntityId,
        pickupSeq,
        lastPickup,
        score,
        lives,
        status: 'won',
        ballAttached: true,
      }
    }
    const nextLevel = state.level + 1
    return {
      ...state,
      level: nextLevel,
      paddle: cleanPaddle,
      bricks: buildLevelBricks(nextLevel, state.width),
      ball: resetBallOnPaddle(cleanPaddle, primaryBall.r),
      extraBalls: [],
      powerUps: [],
      lasers: [],
      effects: emptyEffects(),
      laserCooldown: 0,
      bricksSinceDrop: 0,
      nextEntityId,
      pickupSeq,
      lastPickup,
      ballAttached: true,
      score: score + 250,
      lives,
      status: 'ready',
    }
  }

  // All balls lost check
  if (survivingBalls.length === 0) {
    lives -= 1
    const cleanPaddle = resetAfterBreak(state, BASE_PADDLE_WIDTH)
    if (lives <= 0) {
      return {
        ...state,
        paddle: cleanPaddle,
        bricks,
        ball: { ...state.ball, y: state.height + state.ball.r + 20 },
        extraBalls: [],
        powerUps: [],
        lasers: [],
        effects: emptyEffects(),
        laserCooldown: 0,
        bricksSinceDrop,
        nextEntityId,
        pickupSeq,
        lastPickup,
        score,
        lives: 0,
        status: 'lost',
        ballAttached: true,
      }
    }
    return {
      ...state,
      paddle: cleanPaddle,
      bricks,
      score,
      lives,
      ball: resetBallOnPaddle(cleanPaddle, state.ball.r),
      extraBalls: [],
      powerUps: [],
      lasers: [],
      effects: emptyEffects(),
      laserCooldown: 0,
      bricksSinceDrop,
      nextEntityId,
      pickupSeq,
      lastPickup,
      ballAttached: true,
      status: 'ready',
    }
  }

  // Advance falling power-ups & collect on paddle hit
  let nextState: BrickBreakerState = {
    ...state,
    paddle,
    bricks,
    ball: survivingBalls[0]!,
    extraBalls: survivingBalls.slice(1),
    ballAttached,
    powerUps: [],
    lasers: nextLasers,
    effects,
    laserCooldown,
    bricksSinceDrop,
    nextEntityId,
    pickupSeq,
    lastPickup,
    score,
    lives,
  }

  const remainingDrops: PowerUpDrop[] = []
  for (const drop of powerUps) {
    const y = drop.y + drop.vy * dt
    if (rectsOverlap(drop.x, y, drop.w, drop.h, nextState.paddle.x, nextState.paddle.y, nextState.paddle.w, nextState.paddle.h)) {
      nextState = applyPowerUp(nextState, drop.type, drop.x + drop.w / 2, drop.y + drop.h / 2)
      nextState = { ...nextState, score: nextState.score + POWERUP_BONUS_SCORE }
      continue
    }
    if (y > nextState.height) continue
    remainingDrops.push({ ...drop, y })
  }
  nextState = { ...nextState, powerUps: remainingDrops }

  // Auto-fire twin lasers when Laser is active
  if (nextState.effects.laser > 0 && nextState.laserCooldown <= 0) {
    nextState = fireLaser(nextState)
  }

  return nextState
}
