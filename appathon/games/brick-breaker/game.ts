import { ask, dialogOpen } from '../../shared/play'
import {
  BOARD_HEIGHT, BOARD_WIDTH, createGame, launchBall, movePaddle, movePaddleBy, stepGame, togglePause,
  type Brick, type BrickBreakerState,
} from './engine'

interface Spark { x: number; y: number; vx: number; vy: number; age: number; color: string }

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const area = $<HTMLElement>('#breaker-area')
const canvas = $<HTMLCanvasElement>('#breaker-canvas')
const status = $<HTMLElement>('#breaker-status')
const overlay = $<HTMLElement>('#breaker-overlay')
const overlayTitle = $<HTMLElement>('#breaker-overlay-title')
const overlayAction = $<HTMLButtonElement>('#breaker-overlay-action')
const lives = $<HTMLElement>('#breaker-lives')
const dialog = $<HTMLDialogElement>('#breaker-restart-dialog')
const ctx = canvas.getContext('2d')!

const ROWS = ['#e0332f', '#f28a1e', '#f2c52c', '#31b356', '#2f6fe0']
const FLOORS = [['#0e1d4a', '#142a63'], ['#0d3b35', '#13504a'], ['#431522', '#5b1d2e']] as const
const SILVER = '#b3bdcc'
const GOLD = '#d9a62b'

let state: BrickBreakerState = createGame(1)
let held = 0
let lastTime = 0
let sparks: Spark[] = []
let trail: Array<{ x: number; y: number }> = []
let shown = ''

const colorOf = (brick: Brick): string => brick.maxHp === 3 ? GOLD : brick.maxHp === 2 ? SILVER : ROWS[Math.round((brick.y - 72) / 28) % ROWS.length]!

function floorTile(level: number): CanvasPattern {
  const [base, line] = FLOORS[(level - 1) % FLOORS.length]!
  const tile = document.createElement('canvas')
  tile.width = 48
  tile.height = 28
  const pen = tile.getContext('2d')!
  pen.fillStyle = base
  pen.fillRect(0, 0, 48, 28)
  pen.strokeStyle = line
  pen.lineWidth = 2
  pen.stroke(new Path2D('M0 14h8l8-14h16l8 14h8M8 14l8 14h16l8-14'))
  return ctx.createPattern(tile, 'repeat')!
}
let floor = floorTile(1)
let floorLevel = 1

function drawBrick(brick: Brick): void {
  const { x, y, w, h } = brick
  ctx.fillStyle = colorOf(brick)
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = 'rgb(255 255 255 / 0.5)'
  ctx.fillRect(x, y, w, 3)
  ctx.fillRect(x, y, 3, h)
  ctx.fillStyle = 'rgb(0 0 0 / 0.38)'
  ctx.fillRect(x, y + h - 3, w, 3)
  ctx.fillRect(x + w - 3, y, 3, h)
  if (brick.maxHp > 1) {
    ctx.fillStyle = 'rgb(255 255 255 / 0.45)'
    ctx.beginPath()
    ctx.moveTo(x + w * 0.3, y + 3)
    ctx.lineTo(x + w * 0.5, y + 3)
    ctx.lineTo(x + w * 0.35, y + h - 3)
    ctx.lineTo(x + w * 0.15, y + h - 3)
    ctx.fill()
  }
  if (brick.hp < brick.maxHp) {
    ctx.strokeStyle = 'rgb(0 0 0 / 0.7)'
    ctx.lineWidth = 1.5
    ctx.stroke(new Path2D(`M${x + w * 0.35} ${y}l6 8-8 5 9 9M${x + w * 0.41} ${y + 9}l14 3 5 ${h - 12}`))
  }
}

function drawPaddle(): void {
  const { x, y, w, h } = state.paddle
  const metal = ctx.createLinearGradient(0, y, 0, y + h)
  metal.addColorStop(0, '#fff')
  metal.addColorStop(0.45, '#c3ccda')
  metal.addColorStop(1, '#5e697c')
  const red = ctx.createLinearGradient(0, y, 0, y + h)
  red.addColorStop(0, '#ff8a80')
  red.addColorStop(0.4, '#d9252b')
  red.addColorStop(1, '#7a0d12')
  ctx.fillStyle = red
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, h / 2)
  ctx.fill()
  ctx.fillStyle = metal
  ctx.fillRect(x + 17, y, w - 34, h)
  ctx.fillStyle = '#2bd4ff'
  ctx.fillRect(x + 20, y + h / 2 - 1.5, 3, 3)
  ctx.fillRect(x + w - 23, y + h / 2 - 1.5, 3, 3)
}

function draw(): void {
  const scale = canvas.width / BOARD_WIDTH
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  if (floorLevel !== state.level) { floorLevel = state.level; floor = floorTile(floorLevel) }
  ctx.fillStyle = floor
  ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT)
  ctx.fillStyle = 'rgb(0 0 0 / 0.38)'
  for (const { x, y, w, h } of state.bricks) ctx.fillRect(x + 8, y + 10, w, h)
  ctx.beginPath()
  ctx.roundRect(state.paddle.x + 8, state.paddle.y + 10, state.paddle.w, state.paddle.h, 7)
  ctx.arc(state.ball.x + 8, state.ball.y + 10, state.ball.r, 0, Math.PI * 2)
  ctx.fill()
  state.bricks.forEach(drawBrick)
  drawPaddle()
  trail.forEach((point, index) => {
    ctx.fillStyle = `rgb(140 220 255 / ${(index + 1) / trail.length * 0.28})`
    ctx.beginPath()
    ctx.arc(point.x, point.y, state.ball.r * (index + 1) / trail.length, 0, Math.PI * 2)
    ctx.fill()
  })
  const { x, y, r } = state.ball
  const shine = ctx.createRadialGradient(x - 3, y - 3, 1, x, y, r)
  shine.addColorStop(0, '#fff')
  shine.addColorStop(1, '#8fb3d1')
  ctx.fillStyle = shine
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  for (const spark of sparks) {
    ctx.globalAlpha = 1 - spark.age / 0.45
    ctx.fillStyle = spark.color
    ctx.fillRect(spark.x - 3, spark.y - 3, 6, 6)
  }
  ctx.globalAlpha = 1
  // Metal tube around the play field; the bottom stays open.
  ctx.strokeStyle = '#59657a'
  ctx.lineWidth = 12
  ctx.strokeRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT + 20)
  ctx.strokeStyle = '#c6cfdd'
  ctx.lineWidth = 3
  ctx.strokeRect(3, 3, BOARD_WIDTH - 6, BOARD_HEIGHT + 20)
}

function hud(): void {
  const key = [state.status, state.score, state.lives, state.level].join()
  if (key === shown) return
  shown = key
  $('#breaker-score').textContent = String(state.score)
  $('#breaker-level').textContent = String(state.level)
  lives.replaceChildren(...Array.from({ length: state.lives }, () => document.createElement('i')))
  lives.setAttribute('aria-label', `${state.lives} left`)
  const ended = state.status === 'won' || state.status === 'lost'
  overlay.hidden = !ended && state.status !== 'paused'
  overlayTitle.textContent = state.status === 'won' ? 'You win' : ended ? 'Game over' : 'Paused'
  overlayAction.textContent = ended ? 'Again' : 'Resume'
  status.textContent = { ready: 'Ready', playing: 'Playing', paused: 'Paused', won: 'You win', lost: 'Game over' }[state.status]
}

function step(seconds: number): void {
  const before = state
  // Short steps keep a fast ball from skipping through a brick.
  for (let i = 0; i < 4; i += 1) state = stepGame(state, seconds / 4)
  if (state.bricks.length < before.bricks.length || state.level !== before.level) {
    const left = state.level === before.level ? new Set(state.bricks.map(({ id }) => id)) : new Set<number>()
    for (const brick of before.bricks.filter(({ id }) => !left.has(id))) {
      for (let i = 0; i < 9; i += 1) {
        sparks.push({ x: brick.x + Math.random() * brick.w, y: brick.y + brick.h / 2, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.7) * 220, age: 0, color: colorOf(brick) })
      }
    }
  }
  if (state.ballAttached) trail = []
  else if (state.status === 'playing') trail = [...trail, { x: state.ball.x, y: state.ball.y }].slice(-9)
}

function frame(now: number): void {
  const seconds = Math.min(0.05, (now - lastTime) / 1000)
  lastTime = now
  if (!dialogOpen() && state.status !== 'paused') {
    if (held && (state.status === 'playing' || state.status === 'ready')) state = movePaddleBy(state, held * 620 * seconds)
    step(seconds)
    for (const spark of sparks) { spark.age += seconds; spark.vy += 700 * seconds; spark.x += spark.vx * seconds; spark.y += spark.vy * seconds }
    sparks = sparks.filter(({ age }) => age < 0.45)
  }
  hud()
  draw()
  window.requestAnimationFrame(frame)
}

function reset(): void {
  state = createGame(1)
  sparks = []
  trail = []
}

function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(canvas.clientWidth * dpr)
  canvas.height = Math.round(canvas.clientWidth * dpr * BOARD_HEIGHT / BOARD_WIDTH)
  draw()
}

function steer(event: PointerEvent): void {
  if (state.status !== 'playing' && state.status !== 'ready') return
  const rect = canvas.getBoundingClientRect()
  state = movePaddle(state, (event.clientX - rect.left) / rect.width * BOARD_WIDTH - state.paddle.w / 2)
}

const onButton = (event: Event): boolean => (event.target as HTMLElement).closest('button') !== null
area.addEventListener('pointerdown', (event) => {
  if (onButton(event)) return
  area.setPointerCapture(event.pointerId)
  steer(event)
})
area.addEventListener('pointermove', steer)
area.addEventListener('pointerup', (event) => {
  if (!onButton(event) && state.status === 'ready') state = launchBall(state)
})
window.addEventListener('keydown', (event) => {
  if (dialogOpen()) return
  const key = event.key.toLowerCase()
  if (key === 'arrowleft' || key === 'a') held = -1
  else if (key === 'arrowright' || key === 'd') held = 1
  else if (key === ' ' && !onButton(event)) state = state.status === 'playing' ? togglePause(state) : launchBall(state)
  else if (key === 'p') state = togglePause(state)
  else return
  event.preventDefault()
})
window.addEventListener('keyup', (event) => {
  const key = event.key.toLowerCase()
  if ((held < 0 && (key === 'arrowleft' || key === 'a')) || (held > 0 && (key === 'arrowright' || key === 'd'))) held = 0
})
window.addEventListener('blur', () => { held = 0; if (state.status === 'playing') state = togglePause(state) })
$('#breaker-pause').addEventListener('click', () => { state = togglePause(state) })
$('#breaker-restart').addEventListener('click', () => state.score > 0 && state.status !== 'won' && state.status !== 'lost' ? ask(dialog) : reset())
dialog.addEventListener('close', () => { if (dialog.returnValue === 'restart') reset() })
overlayAction.addEventListener('click', () => { if (state.status === 'paused') state = togglePause(state); else reset() })
new ResizeObserver(resize).observe(canvas)
resize()
lastTime = performance.now()
window.requestAnimationFrame(frame)
console.info('[games-brick-breaker] ready')
