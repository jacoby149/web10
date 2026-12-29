import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  BOARD_HEIGHT, BOARD_WIDTH, POWERUP_META, TIMED_EFFECTS,
  createGame, fireLaser, getAllBalls, hasCaughtBall, launchBall, movePaddle, movePaddleBy, stepGame, togglePause,
  type Brick, type BrickBreakerState, type LaserBolt, type PowerUpDrop,
} from './engine'

interface Spark { x: number; y: number; vx: number; vy: number; age: number; color: string }
interface TrailDot { x: number; y: number; r: number; age: number; fire: boolean; slow: boolean }
interface Toast { text: string; color: string; x: number; y: number; age: number }

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const area = $<HTMLElement>('#breaker-area')
const canvas = $<HTMLCanvasElement>('#breaker-canvas')
const status = $<HTMLElement>('#breaker-status')

registerShareProvider(() => {
  const hasScore = state.score > 0
  return {
    title: hasScore ? `${state.score.toLocaleString()} pts · Brick Breaker` : 'Brick Breaker',
    description: hasScore
      ? `Level ${state.level} · ${state.status === 'won' ? 'Cleared all 3 walls!' : `${state.lives} left`}`
      : 'Three walls of metal. One ball.',
    url: location.href,
    text: state.status === 'won'
      ? `Beat Brick Breaker on web10 with ${state.score.toLocaleString()} points!`
      : hasScore
        ? `Scored ${state.score.toLocaleString()} (Level ${state.level}) in Brick Breaker on web10!`
        : 'Playing Brick Breaker on web10 games!',
    liveLabel: hasScore ? 'My game' : undefined,
  }
})
const overlay = $<HTMLElement>('#breaker-overlay')
const overlayTitle = $<HTMLElement>('#breaker-overlay-title')
const overlayAction = $<HTMLButtonElement>('#breaker-overlay-action')
const lives = $<HTMLElement>('#breaker-lives')
const dialog = $<HTMLDialogElement>('#breaker-restart-dialog')
const ctx = canvas.getContext('2d')!
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

const ROWS = ['#e0332f', '#f28a1e', '#f2c52c', '#31b356', '#2f6fe0']
const FLOORS = [['#0e1d4a', '#142a63'], ['#0d3b35', '#13504a'], ['#431522', '#5b1d2e']] as const
const SILVER = '#b3bdcc'
const GOLD = '#d9a62b'
const TRAIL_MAX_AGE = 0.16
const TOAST_MAX_AGE = 0.95

let state: BrickBreakerState = createGame(1)
let held = 0
let lastTime = 0
let sparks: Spark[] = []
let trail: TrailDot[] = []
let toasts: Toast[] = []
let announcement = ''
let announcementAge = 0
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

function drawCapsule(drop: PowerUpDrop): void {
  const meta = POWERUP_META[drop.type]
  const { x, y, w, h } = drop
  const r = h / 2

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  const grad = ctx.createLinearGradient(0, y, 0, y + h)
  grad.addColorStop(0, meta.accent)
  grad.addColorStop(0.42, meta.color)
  grad.addColorStop(1, '#101829')
  ctx.fillStyle = grad
  ctx.fill()

  if (meta.hazard) {
    ctx.save()
    ctx.clip()
    ctx.strokeStyle = 'rgb(15 10 10 / 0.45)'
    ctx.lineWidth = 4
    for (let sx = -h; sx < w + h; sx += 10) {
      ctx.beginPath()
      ctx.moveTo(x + sx, y + h)
      ctx.lineTo(x + sx + h * 0.7, y)
      ctx.stroke()
    }
    ctx.restore()
    ctx.strokeStyle = '#ffdfb0'
    ctx.lineWidth = 1.5
    ctx.setLineDash([4, 3])
    ctx.stroke()
    ctx.setLineDash([])
  } else {
    ctx.strokeStyle = 'rgb(255 255 255 / 0.65)'
    ctx.lineWidth = 1.25
    ctx.stroke()
  }

  // Metallic highlight bar
  ctx.fillStyle = 'rgb(255 255 255 / 0.45)'
  ctx.beginPath()
  ctx.roundRect(x + 6, y + 2, w - 12, 3, 1.5)
  ctx.fill()

  // Crisp glyph/letter so color is never the only cue
  ctx.fillStyle = '#fff'
  ctx.font = '700 11px "Russo One", Impact, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgb(0 0 0 / 0.75)'
  ctx.shadowOffsetY = 1
  ctx.fillText(meta.code, x + w / 2, y + h / 2 + 0.5)
  ctx.restore()
}

function drawLaser(bolt: LaserBolt): void {
  ctx.save()
  ctx.fillStyle = 'rgb(255 72 64 / 0.45)'
  ctx.fillRect(bolt.x - 2, bolt.y - 2, bolt.w + 4, bolt.h + 4)
  ctx.fillStyle = '#ff4b41'
  ctx.fillRect(bolt.x, bolt.y, bolt.w, bolt.h)
  ctx.fillStyle = '#fff'
  ctx.fillRect(bolt.x + 1, bolt.y + 1, bolt.w - 2, bolt.h - 2)
  ctx.restore()
}

function drawPaddle(): void {
  const { x, y, w, h } = state.paddle
  const { expand, shrink, catch: sticky, laser } = state.effects
  const capW = Math.min(17, Math.max(10, Math.round(w * 0.18)))

  // Laser turret barrels mounted on top when active
  if (laser > 0) {
    for (const bx of [x + 12, x + w - 12]) {
      ctx.fillStyle = '#5e697c'
      ctx.fillRect(bx - 4, y - 8, 8, 10)
      ctx.fillStyle = '#d9252b'
      ctx.fillRect(bx - 2.5, y - 10, 5, 5)
      ctx.fillStyle = '#ffcf99'
      ctx.fillRect(bx - 1.5, y - 11, 3, 2)
    }
  }

  const metal = ctx.createLinearGradient(0, y, 0, y + h)
  metal.addColorStop(0, '#fff')
  metal.addColorStop(0.45, '#c3ccda')
  metal.addColorStop(1, '#5e697c')
  const cap = ctx.createLinearGradient(0, y, 0, y + h)
  if (expand > 0) {
    cap.addColorStop(0, '#9ed0ff')
    cap.addColorStop(0.4, '#2b7fff')
    cap.addColorStop(1, '#0d3b8a')
  } else if (shrink > 0) {
    cap.addColorStop(0, '#ffc2ad')
    cap.addColorStop(0.4, '#e65c2e')
    cap.addColorStop(1, '#7a250d')
  } else {
    cap.addColorStop(0, '#ff8a80')
    cap.addColorStop(0.4, '#d9252b')
    cap.addColorStop(1, '#7a0d12')
  }
  ctx.fillStyle = cap
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, h / 2)
  ctx.fill()
  ctx.fillStyle = metal
  ctx.fillRect(x + capW, y, Math.max(0, w - capW * 2), h)

  if (shrink > 0) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x + capW, y, Math.max(0, w - capW * 2), h)
    ctx.clip()
    ctx.strokeStyle = 'rgb(122 37 13 / 0.45)'
    ctx.lineWidth = 4
    for (let sx = -h; sx < w + h; sx += 10) {
      ctx.beginPath()
      ctx.moveTo(x + sx, y + h)
      ctx.lineTo(x + sx + h, y)
      ctx.stroke()
    }
    ctx.restore()
  }

  // Catch/sticky glowing emerald strip along the top edge
  if (sticky > 0) {
    ctx.fillStyle = '#22b568'
    ctx.beginPath()
    ctx.roundRect(x + capW - 2, y - 2, Math.max(0, w - (capW - 2) * 2), 4, 2)
    ctx.fill()
    ctx.fillStyle = '#aef5cf'
    ctx.fillRect(x + capW + 2, y - 1, Math.max(0, w - (capW + 2) * 2), 1.5)
  }

  ctx.fillStyle = expand > 0 ? '#7de2ff' : shrink > 0 ? '#ffd080' : '#2bd4ff'
  ctx.fillRect(x + capW + 3, y + h / 2 - 1.5, 3, 3)
  ctx.fillRect(x + w - capW - 6, y + h / 2 - 1.5, 3, 3)
}

function drawActiveEffects(now: number): void {
  const active = TIMED_EFFECTS.filter((type) => state.effects[type] > 0)
  if (active.length === 0) return
  const badgeW = 64
  const badgeH = 22
  const gap = 8
  const totalW = active.length * badgeW + (active.length - 1) * gap
  let bx = (BOARD_WIDTH - totalW) / 2
  const by = 18

  for (const type of active) {
    const meta = POWERUP_META[type]
    const remaining = state.effects[type]
    const pct = Math.max(0, Math.min(1, remaining / meta.duration))
    const expiring = remaining < 2.5
    const pulse = expiring && !reducedMotion.matches ? 0.55 + 0.45 * Math.sin(now * 0.016) : 1

    ctx.save()
    ctx.globalAlpha = pulse
    ctx.fillStyle = 'rgb(6 12 28 / 0.82)'
    ctx.beginPath()
    ctx.roundRect(bx, by, badgeW, badgeH, 6)
    ctx.fill()
    ctx.strokeStyle = meta.color
    ctx.lineWidth = 1.5
    ctx.stroke()

    // Code pill
    ctx.fillStyle = meta.color
    ctx.beginPath()
    ctx.roundRect(bx + 3, by + 3, 18, badgeH - 6, 4)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = '700 10px "Russo One", Impact, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(meta.code, bx + 12, by + badgeH / 2 + 0.5)

    // Progress bar + seconds
    const barX = bx + 25
    const barW = badgeW - 30
    ctx.fillStyle = 'rgb(255 255 255 / 0.16)'
    ctx.fillRect(barX, by + 13, barW, 4)
    ctx.fillStyle = meta.accent
    ctx.fillRect(barX, by + 13, barW * pct, 4)

    ctx.fillStyle = '#e9eef7'
    ctx.font = '400 9px "Russo One", Impact, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(`${Math.ceil(remaining)}s`, barX + barW, by + 8)
    ctx.restore()

    bx += badgeW + gap
  }
}

function drawBalls(): void {
  const isFire = state.effects.fire > 0
  const isSlow = state.effects.slow > 0
  for (const ball of getAllBalls(state)) {
    const { x, y, r } = ball
    if (isFire) {
      const halo = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 2.1)
      halo.addColorStop(0, 'rgb(255 220 110 / 0.9)')
      halo.addColorStop(0.5, 'rgb(242 110 20 / 0.55)')
      halo.addColorStop(1, 'rgb(242 70 10 / 0)')
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(x, y, r * 2.1, 0, Math.PI * 2)
      ctx.fill()
    } else if (isSlow) {
      ctx.strokeStyle = 'rgb(196 181 253 / 0.7)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(x, y, r + 3, 0, Math.PI * 2)
      ctx.stroke()
    }

    const shine = ctx.createRadialGradient(x - 3, y - 3, 1, x, y, r)
    if (isFire) {
      shine.addColorStop(0, '#fff7c2')
      shine.addColorStop(0.55, '#ff9d2e')
      shine.addColorStop(1, '#d93814')
    } else if (isSlow) {
      shine.addColorStop(0, '#fff')
      shine.addColorStop(1, '#a78bfa')
    } else {
      shine.addColorStop(0, '#fff')
      shine.addColorStop(1, '#8fb3d1')
    }
    ctx.fillStyle = shine
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawToasts(): void {
  for (const toast of toasts) {
    const progress = toast.age / TOAST_MAX_AGE
    const rise = reducedMotion.matches ? 0 : progress * 34
    ctx.save()
    ctx.globalAlpha = Math.max(0, 1 - progress * progress)
    ctx.font = '400 16px "Russo One", Impact, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgb(6 10 28 / 0.9)'
    const tx = Math.max(54, Math.min(BOARD_WIDTH - 54, toast.x))
    const ty = Math.max(52, toast.y - 22 - rise)
    ctx.strokeText(toast.text, tx, ty)
    ctx.fillStyle = toast.color
    ctx.fillText(toast.text, tx, ty)
    ctx.restore()
  }
}

function draw(now = performance.now()): void {
  const scale = canvas.width / BOARD_WIDTH
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  if (floorLevel !== state.level) { floorLevel = state.level; floor = floorTile(floorLevel) }
  ctx.fillStyle = floor
  ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT)

  // Drop shadows
  ctx.fillStyle = 'rgb(0 0 0 / 0.38)'
  for (const { x, y, w, h } of state.bricks) ctx.fillRect(x + 8, y + 10, w, h)
  ctx.beginPath()
  ctx.roundRect(state.paddle.x + 8, state.paddle.y + 10, state.paddle.w, state.paddle.h, 7)
  for (const ball of getAllBalls(state)) {
    ctx.moveTo(ball.x + 8 + ball.r, ball.y + 10)
    ctx.arc(ball.x + 8, ball.y + 10, ball.r, 0, Math.PI * 2)
  }
  ctx.fill()
  for (const drop of state.powerUps) {
    ctx.beginPath()
    ctx.roundRect(drop.x + 6, drop.y + 8, drop.w, drop.h, drop.h / 2)
    ctx.fill()
  }

  state.bricks.forEach(drawBrick)
  state.powerUps.forEach(drawCapsule)
  state.lasers.forEach(drawLaser)
  drawPaddle()

  if (!reducedMotion.matches) {
    for (const dot of trail) {
      const life = 1 - dot.age / TRAIL_MAX_AGE
      ctx.fillStyle = dot.fire
        ? `rgb(255 160 50 / ${life * 0.42})`
        : dot.slow
          ? `rgb(167 139 250 / ${life * 0.32})`
          : `rgb(140 220 255 / ${life * 0.28})`
      ctx.beginPath()
      ctx.arc(dot.x, dot.y, dot.r * life, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  drawBalls()

  if (!reducedMotion.matches) {
    for (const spark of sparks) {
      ctx.globalAlpha = 1 - spark.age / 0.45
      ctx.fillStyle = spark.color
      ctx.fillRect(spark.x - 3, spark.y - 3, 6, 6)
    }
    ctx.globalAlpha = 1
  }

  drawActiveEffects(now)
  drawToasts()

  // Metal tube around the play field; the bottom stays open.
  ctx.strokeStyle = '#59657a'
  ctx.lineWidth = 12
  ctx.strokeRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT + 20)
  ctx.strokeStyle = '#c6cfdd'
  ctx.lineWidth = 3
  ctx.strokeRect(3, 3, BOARD_WIDTH - 6, BOARD_HEIGHT + 20)
}

function hud(): void {
  const key = [state.status, state.score, state.lives, state.level, announcement].join()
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
  const baseStatus = { ready: 'Ready', playing: 'Playing', paused: 'Paused', won: 'You win', lost: 'Game over' }[state.status]
  status.textContent = announcement ? `${baseStatus} · ${announcement}` : baseStatus
}

function emitBrickSparks(before: BrickBreakerState, after: BrickBreakerState): void {
  if (after.bricks.length >= before.bricks.length && after.level === before.level) return
  const left = after.level === before.level ? new Set(after.bricks.map(({ id }) => id)) : new Set<number>()
  for (const brick of before.bricks.filter(({ id }) => !left.has(id))) {
    for (let i = 0; i < 9; i += 1) {
      sparks.push({ x: brick.x + Math.random() * brick.w, y: brick.y + brick.h / 2, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.7) * 220, age: 0, color: colorOf(brick) })
    }
  }
}

function emitPickupFeedback(after: BrickBreakerState): void {
  if (!after.lastPickup) return
  const meta = POWERUP_META[after.lastPickup.type]
  console.info('[games-brick-breaker] powerup picked up', JSON.stringify({ type: after.lastPickup.type, level: after.level, score: after.score, lives: after.lives, balls: getAllBalls(after).length }))
  toasts.push({ text: meta.toast, color: meta.accent, x: after.lastPickup.x, y: after.lastPickup.y, age: 0 })
  announcement = meta.label
  announcementAge = 2.4
  for (let i = 0; i < 12; i += 1) {
    sparks.push({
      x: after.lastPickup.x,
      y: after.lastPickup.y,
      vx: (Math.random() - 0.5) * 320,
      vy: (Math.random() - 0.85) * 240,
      age: 0,
      color: i % 2 === 0 ? meta.accent : meta.color,
    })
  }
}

function step(seconds: number): void {
  const before = state
  // Short steps keep a fast ball from skipping through a brick.
  for (let i = 0; i < 4; i += 1) {
    const prev = state
    state = stepGame(state, seconds / 4)
    emitBrickSparks(prev, state)
    if (state.pickupSeq !== prev.pickupSeq) emitPickupFeedback(state)
    if (state.lasers.length > prev.lasers.length) {
      console.info('[games-brick-breaker] laser fired', JSON.stringify({ bolts: state.lasers.length }))
    }
  }
  if (state.level !== before.level) {
    console.info('[games-brick-breaker] level advanced', JSON.stringify({ level: state.level, score: state.score }))
    trail = []
  } else if (state.lives < before.lives) {
    console.info('[games-brick-breaker] life lost', JSON.stringify({ lives: state.lives, status: state.status }))
    trail = []
  } else if (state.status === 'playing') {
    const isFire = state.effects.fire > 0
    const isSlow = state.effects.slow > 0
    for (const ball of getAllBalls(state)) {
      if (state.ballAttached || ball.caughtOffset != null) continue
      trail.push({ x: ball.x, y: ball.y, r: ball.r, age: 0, fire: isFire, slow: isSlow })
    }
  }
}

function frame(now: number): void {
  const seconds = Math.min(0.05, (now - lastTime) / 1000)
  lastTime = now
  if (!dialogOpen() && state.status !== 'paused') {
    if (held && (state.status === 'playing' || state.status === 'ready')) state = movePaddleBy(state, held * 620 * seconds)
    step(seconds)
    for (const spark of sparks) { spark.age += seconds; spark.vy += 700 * seconds; spark.x += spark.vx * seconds; spark.y += spark.vy * seconds }
    sparks = sparks.filter(({ age }) => age < 0.45)
    for (const dot of trail) dot.age += seconds
    trail = trail.filter(({ age }) => age < TRAIL_MAX_AGE)
    for (const toast of toasts) toast.age += seconds
    toasts = toasts.filter(({ age }) => age < TOAST_MAX_AGE)
    if (announcementAge > 0) {
      announcementAge = Math.max(0, announcementAge - seconds)
      if (announcementAge === 0) announcement = ''
    }
  }
  hud()
  draw(now)
  window.requestAnimationFrame(frame)
}

function reset(): void {
  state = createGame(1)
  sparks = []
  trail = []
  toasts = []
  announcement = ''
  announcementAge = 0
  console.info('[games-brick-breaker] reset')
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
  if (state.status === 'playing' && state.effects.laser > 0 && !hasCaughtBall(state)) {
    state = fireLaser(state)
  }
})
area.addEventListener('pointermove', steer)
area.addEventListener('pointerup', (event) => {
  if (!onButton(event) && (state.status === 'ready' || hasCaughtBall(state))) state = launchBall(state)
})
window.addEventListener('keydown', (event) => {
  if (dialogOpen()) return
  const key = event.key.toLowerCase()
  if (key === 'arrowleft' || key === 'a') held = -1
  else if (key === 'arrowright' || key === 'd') held = 1
  else if (key === ' ' && !onButton(event)) {
    if (state.status === 'playing' && hasCaughtBall(state)) state = launchBall(state)
    else state = state.status === 'playing' ? togglePause(state) : launchBall(state)
  }
  else if (key === 'f' && state.status === 'playing') state = fireLaser(state)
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
