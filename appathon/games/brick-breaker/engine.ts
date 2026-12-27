export type BreakerStatus = 'ready' | 'playing' | 'paused' | 'won' | 'lost'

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
  ballAttached: boolean
  bricks: Brick[]
}

export const BOARD_WIDTH = 480
export const BOARD_HEIGHT = 700
export const MAX_LEVELS = 3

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
  }
}

export function createGame(level = 1): BrickBreakerState {
  const paddleW = 92
  const paddle: Paddle = {
    x: (BOARD_WIDTH - paddleW) / 2,
    y: BOARD_HEIGHT - 44,
    w: paddleW,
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
    ballAttached: true,
    bricks: buildLevelBricks(level, BOARD_WIDTH),
  }
}

export function movePaddle(state: BrickBreakerState, targetX: number): BrickBreakerState {
  const clamped = Math.max(0, Math.min(state.width - state.paddle.w, targetX))
  const paddle = { ...state.paddle, x: clamped }
  const ball = state.ballAttached ? resetBallOnPaddle(paddle, state.ball.r) : state.ball
  return { ...state, paddle, ball }
}

export function movePaddleBy(state: BrickBreakerState, deltaX: number): BrickBreakerState {
  return movePaddle(state, state.paddle.x + deltaX)
}

export function launchBall(state: BrickBreakerState): BrickBreakerState {
  if (state.status === 'won' || state.status === 'lost') return state
  if (state.status === 'paused') return { ...state, status: 'playing' }
  if (!state.ballAttached) return state
  const speed = 430 + (state.level - 1) * 45
  return {
    ...state,
    status: 'playing',
    ballAttached: false,
    ball: {
      ...state.ball,
      vx: speed * 0.42,
      vy: -speed * 0.91,
    },
  }
}

export function togglePause(state: BrickBreakerState): BrickBreakerState {
  if (state.status === 'playing') return { ...state, status: 'paused' }
  if (state.status === 'paused') return { ...state, status: 'playing' }
  return state
}

function circleIntersectsRect(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number): boolean {
  const closestX = Math.max(rx, Math.min(cx, rx + rw))
  const closestY = Math.max(ry, Math.min(cy, ry + rh))
  const dx = cx - closestX
  const dy = cy - closestY
  return dx * dx + dy * dy <= r * r
}

export function stepGame(state: BrickBreakerState, dtSeconds: number): BrickBreakerState {
  if (state.status !== 'playing' || state.ballAttached) return state
  const dt = Math.min(0.05, Math.max(0, dtSeconds))
  if (dt === 0) return state

  const ball = { ...state.ball }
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

  // Paddle bounce
  const p = state.paddle
  if (ball.vy > 0 && circleIntersectsRect(ball.x, ball.y, ball.r, p.x, p.y, p.w, p.h)) {
    const relative = Math.max(-1, Math.min(1, (ball.x - (p.x + p.w / 2)) / (p.w / 2)))
    const speed = Math.hypot(ball.vx, ball.vy)
    const angle = relative * (Math.PI / 3)
    ball.vx = Math.sin(angle) * speed
    ball.vy = -Math.max(120, Math.cos(angle) * speed)
    ball.y = p.y - ball.r - 1
  }

  // Brick collision (one brick per step for clean deterministic physics)
  let score = state.score
  const bricks = state.bricks.map((b) => ({ ...b }))
  for (let i = 0; i < bricks.length; i++) {
    const brick = bricks[i]!
    if (!circleIntersectsRect(ball.x, ball.y, ball.r, brick.x, brick.y, brick.w, brick.h)) continue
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
    } else {
      score += 25
    }
    break
  }

  // Level clear
  if (bricks.length === 0) {
    if (state.level >= MAX_LEVELS) {
      return { ...state, bricks, ball, score, status: 'won', ballAttached: true }
    }
    const nextLevel = state.level + 1
    return {
      ...state,
      level: nextLevel,
      bricks: buildLevelBricks(nextLevel, state.width),
      ball: resetBallOnPaddle(state.paddle, ball.r),
      ballAttached: true,
      score: score + 250,
      status: 'ready',
    }
  }

  // Ball lost
  if (ball.y - ball.r > state.height) {
    const lives = state.lives - 1
    if (lives <= 0) {
      return { ...state, bricks, ball, score, lives: 0, status: 'lost', ballAttached: true }
    }
    return {
      ...state,
      bricks,
      score,
      lives,
      ball: resetBallOnPaddle(state.paddle, ball.r),
      ballAttached: true,
      status: 'ready',
    }
  }

  return { ...state, bricks, ball, score }
}
