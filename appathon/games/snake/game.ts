import { ask, dialogOpen } from '../../shared/play'
import { COLS, ROWS, VECTORS, createState, step, stepDelay, turn, type Cell, type Direction, type Edges, type SnakeState } from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#snake-canvas')
const blanket = $<HTMLElement>('.blanket')
const scoreOutput = $<HTMLElement>('#snake-score')
const bestOutput = $<HTMLElement>('#snake-best')
const status = $<HTMLElement>('#snake-status')
const hint = $<HTMLElement>('#snake-hint')
const overlay = $<HTMLElement>('#snake-overlay')
const overlayTitle = $<HTMLElement>('#snake-overlay-title')
const overlayText = $<HTMLElement>('#snake-overlay-text')
const overlayAction = $<HTMLButtonElement>('#snake-overlay-action')
const pauseButton = $<HTMLButtonElement>('#snake-pause')
const edgesButton = $<HTMLButtonElement>('#snake-edges')
const dialog = $<HTMLDialogElement>('#snake-restart-dialog')
const ctx = canvas.getContext('2d')!
const board = document.createElement('canvas')
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')

const PALETTE = {
  tileA: '#141a23',
  tileB: '#18202b',
  outer: '#057a55',
  body: '#10b981',
  ridge: '#34d399',
  head: '#1ad195',
  eye: '#071a14',
  apple: '#ef4444',
  appleDeep: '#b91c1c',
  appleGlow: 'rgb(239 68 68 / 0.24)',
  appleShine: 'rgb(255 255 255 / 0.65)',
  stem: '#92400e',
  leaf: '#4ade80',
}

interface Spark { x: number; y: number; vx: number; vy: number; born: number }

const edgesFromUrl = (): Edges => new URLSearchParams(location.search).get('edges') === 'wrap' ? 'wrap' : 'stop'
let state: SnakeState = createState(edgesFromUrl())
let pendingEdges: Edges = state.edges
let lastStepAt = 0
let pausedAt = 0
let endedAt = 0
let sparks: Spark[] = []
let floats: Array<Cell & { text: string; born: number }> = []
let newBest = false

const bestKey = (): string => `web10-snake-best-${state.edges}`
function readBest(): number {
  try { return Number(localStorage.getItem(bestKey())) || 0 } catch { return 0 }
}
let best = readBest()

function disc(x: number, y: number, radius: number, color: string, context = ctx): void {
  context.fillStyle = color
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fill()
}

/** Crisp alternating slate checkerboard, cached once per resize. */
function drawBoardCache(unit: number): void {
  board.width = canvas.width
  board.height = canvas.height
  const c = board.getContext('2d')!
  c.scale(unit, unit)
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      c.fillStyle = (x + y) % 2 === 0 ? PALETTE.tileA : PALETTE.tileB
      c.fillRect(x, y, 1, 1)
    }
  }
}

function drawApple(cell: Cell, now: number): void {
  ctx.save()
  ctx.translate(cell.x + 0.5, cell.y + 0.5)
  const pulse = calm.matches ? 1 : 1 + Math.sin(now / 260) * 0.05
  disc(0, 0, 0.52 * pulse, PALETTE.appleGlow)
  ctx.scale(pulse, pulse)

  // Apple body
  const grad = ctx.createRadialGradient(-0.1, -0.1, 0.04, 0, 0.04, 0.42)
  grad.addColorStop(0, '#ff6b6b')
  grad.addColorStop(0.55, PALETTE.apple)
  grad.addColorStop(1, PALETTE.appleDeep)
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(0, 0.06, 0.34, 0, Math.PI * 2)
  ctx.fill()

  // Glossy specular dot
  disc(-0.12, -0.05, 0.085, PALETTE.appleShine)

  // Stem
  ctx.strokeStyle = PALETTE.stem
  ctx.lineWidth = 0.07
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(0, -0.22)
  ctx.quadraticCurveTo(0.03, -0.34, 0.06, -0.39)
  ctx.stroke()

  // Leaf
  ctx.fillStyle = PALETTE.leaf
  ctx.beginPath()
  ctx.ellipse(0.14, -0.3, 0.12, 0.06, -0.45, 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

/** Head-to-tail polyline unwrapped across edges for smooth gliding between cells. */
function spine(t: number): Cell[] {
  const near = (from: Cell, to: Cell): Cell => ({
    x: Math.abs(to.x - from.x) > 1 ? -Math.sign(to.x - from.x) : to.x - from.x,
    y: Math.abs(to.y - from.y) > 1 ? -Math.sign(to.y - from.y) : to.y - from.y,
  })
  const corners: Cell[] = [{ ...state.snake[0]! }]
  const route = [...state.snake, state.lastTail]
  for (let i = 1; i < route.length; i += 1) {
    const delta = near(route[i - 1]!, route[i]!)
    const previous = corners[i - 1]!
    corners.push({ x: previous.x + delta.x, y: previous.y + delta.y })
  }
  const length = corners.length - 1
  const from = 1 - t
  const to = Math.max(from, same(corners[length]!, corners[length - 1]!) ? length - 1 : length - t)
  const points: Cell[] = []
  const atPoint = (at: number): Cell => {
    const i = Math.min(Math.floor(at), length - 1)
    const a = corners[i]!
    const b = corners[i + 1]!
    return { x: a.x + (b.x - a.x) * (at - i) + 0.5, y: a.y + (b.y - a.y) * (at - i) + 0.5 }
  }
  points.push(atPoint(from))
  for (let k = Math.ceil(from); k < to; k += 1) {
    if (k > from && k < to) points.push(atPoint(k))
  }
  points.push(atPoint(to))
  return points
}
const same = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y

function strokePath(points: readonly Cell[], width: number, color: string): void {
  if (points.length < 2) return
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(points[0]!.x, points[0]!.y)
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i]!.x, points[i]!.y)
  ctx.stroke()
}

function drawHead(at: Cell): void {
  const vector = VECTORS[state.direction]
  const over = state.status === 'over'
  ctx.save()
  ctx.translate(at.x, at.y)
  ctx.rotate(Math.atan2(vector.y, vector.x))

  // Sleek rounded head slightly wider than the body
  disc(0.02, 0, 0.42, PALETTE.outer)
  disc(0.02, 0, 0.35, PALETTE.head)
  disc(-0.04, -0.11, 0.12, 'rgb(255 255 255 / 0.16)')

  for (const side of [-1, 1]) {
    if (over) {
      ctx.strokeStyle = PALETTE.eye
      ctx.lineWidth = 0.055
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(0.04, side * 0.16 - 0.055)
      ctx.lineTo(0.16, side * 0.16 + 0.055)
      ctx.moveTo(0.16, side * 0.16 - 0.055)
      ctx.lineTo(0.04, side * 0.16 + 0.055)
      ctx.stroke()
    } else {
      disc(0.11, side * 0.16, 0.085, '#fff')
      disc(0.14, side * 0.16, 0.048, PALETTE.eye)
    }
  }
  ctx.restore()
}

function drawSnake(t: number): void {
  const points = spine(t)
  const xs = points.map(({ x }) => x)
  const ys = points.map(({ y }) => y)
  for (let sx = Math.floor(Math.min(...xs) / COLS) - 1; sx <= Math.ceil(Math.max(...xs) / COLS); sx += 1) {
    for (let sy = Math.floor(Math.min(...ys) / ROWS) - 1; sy <= Math.ceil(Math.max(...ys) / ROWS); sy += 1) {
      if (state.edges === 'stop' && (sx !== 0 || sy !== 0)) continue
      ctx.save()
      ctx.translate(-sx * COLS, -sy * ROWS)
      // Soft contact shadow directly underneath the smooth emerald body
      ctx.save()
      ctx.translate(0, 0.07)
      strokePath(points, 0.78, 'rgb(0 0 0 / 0.28)')
      ctx.restore()
      strokePath(points, 0.78, PALETTE.outer)
      strokePath(points, 0.64, PALETTE.body)
      strokePath(points, 0.26, PALETTE.ridge)
      drawHead(points[0]!)
      ctx.restore()
    }
  }
}

function paint(now: number): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const width = Math.round(canvas.clientWidth * dpr)
  const height = Math.round(canvas.clientHeight * dpr)
  if (!width || !height) return
  const unit = width / COLS
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
    drawBoardCache(unit)
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(board, 0, 0)
  ctx.setTransform(unit, 0, 0, unit, 0, 0)

  if (state.food) drawApple(state.food, now)
  const clock = state.status === 'paused' ? pausedAt : now
  const t = state.status === 'playing' || state.status === 'paused' ? Math.min(1, (clock - lastStepAt) / stepDelay(state.eaten)) : 1
  drawSnake(t)

  sparks = sparks.filter(({ born }) => now - born < 420)
  for (const spark of sparks) {
    const age = (now - spark.born) / 420
    ctx.globalAlpha = 1 - age
    disc(spark.x + spark.vx * age, spark.y + spark.vy * age, 0.08 * (1 - age * 0.6), '#ff8787')
    ctx.globalAlpha = 1
  }

  floats = floats.filter(({ born }) => now - born < 650)
  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  for (const float of floats) {
    const age = (now - float.born) / 650
    ctx.globalAlpha = Math.min(1, 2 - age * 2)
    ctx.font = '700 0.62px "Space Grotesk Variable", "Inter Variable", sans-serif'
    ctx.fillStyle = '#f0f6fc'
    const y = Math.max(0.7, float.y + 0.1 - (calm.matches ? 0 : age * 0.85))
    ctx.fillText(float.text, float.x + 0.5, y)
    ctx.globalAlpha = 1
  }
}

function refresh(message?: string): void {
  const { status: mode, score } = state
  scoreOutput.textContent = String(score)
  bestOutput.textContent = String(Math.max(best, score))
  blanket.dataset.edges = state.edges
  hint.hidden = mode !== 'ready'
  overlay.hidden = mode === 'ready' || mode === 'playing'
  pauseButton.disabled = mode !== 'playing' && mode !== 'paused'
  pauseButton.setAttribute('aria-label', mode === 'paused' ? 'Resume' : 'Pause')
  pauseButton.title = mode === 'paused' ? 'Resume' : 'Pause'
  edgesButton.setAttribute('aria-pressed', String(state.edges === 'wrap'))
  overlayTitle.textContent = mode === 'paused' ? 'Paused' : mode === 'won' ? 'You filled the board!' : 'Ouch!'
  overlayText.textContent = mode === 'paused' ? '' : newBest ? `${score} points — new best` : `${score} points`
  overlayText.hidden = mode === 'paused'
  overlayAction.textContent = mode === 'paused' ? 'Resume' : 'Play again'
  if (message) status.textContent = message
}

function reset(edges: Edges = state.edges): void {
  state = createState(edges)
  pendingEdges = edges
  best = readBest()
  sparks = []
  floats = []
  newBest = false
  refresh('New game.')
  canvas.focus({ preventScroll: true })
  console.info('[games-snake] new game', { edges })
}

function finish(now: number): void {
  endedAt = now
  newBest = state.score > best
  if (newBest) {
    best = state.score
    try { localStorage.setItem(bestKey(), String(best)) } catch (error) { console.error('[games-snake] best score not saved', error) }
  }
  if (state.status === 'over') { blanket.classList.remove('bump'); void blanket.offsetWidth; blanket.classList.add('bump') }
  refresh(`Game over. ${state.score} points.`)
  console.info('[games-snake] over', { score: state.score, eaten: state.eaten, edges: state.edges })
}

function advance(now: number): void {
  const before = state
  state = step(state, Math.random)
  lastStepAt = now
  const gained = state.score - before.score
  if (gained) {
    const head = state.snake[0]!
    floats.push({ ...head, text: `+${gained}`, born: now })
    if (!calm.matches) {
      for (let i = 0; i < 8; i += 1) {
        const a = i * (Math.PI / 4)
        sparks.push({ x: head.x + 0.5, y: head.y + 0.5, vx: Math.cos(a) * 0.95, vy: Math.sin(a) * 0.95, born: now })
      }
    }
    refresh(`${state.score} points.`)
  }
  if (state.status === 'over' || state.status === 'won') finish(now)
}

function steer(direction: Direction): void {
  const waiting = state.status === 'ready'
  state = turn(state, direction)
  if (waiting && state.status === 'playing') { advance(performance.now()); refresh('Playing.') }
}

function togglePause(): void {
  const now = performance.now()
  if (state.status === 'playing') { pausedAt = now; state = { ...state, status: 'paused' }; refresh('Paused.') }
  else if (state.status === 'paused') { lastStepAt += now - pausedAt; state = { ...state, status: 'playing' }; refresh('Resumed.'); canvas.focus({ preventScroll: true }) }
}

const underway = (): boolean => state.status === 'paused' || state.status === 'playing'

function setEdges(edges: Edges): void {
  const url = new URL(location.href)
  if (edges === 'wrap') url.searchParams.set('edges', 'wrap')
  else url.searchParams.delete('edges')
  history.pushState(null, '', url)
  reset(edges)
}

let heldAt: number | null = null
function tick(now: number): void {
  if (dialogOpen()) heldAt ??= now
  else {
    if (heldAt !== null) { lastStepAt += now - heldAt; heldAt = null }
    if (state.status === 'playing' && now - lastStepAt >= stepDelay(state.eaten)) advance(now)
  }
  paint(heldAt ?? now)
  window.requestAnimationFrame(tick)
}

const KEYS: Record<string, Direction> = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
}
window.addEventListener('keydown', (event) => {
  if (dialogOpen() || event.metaKey || event.ctrlKey || event.altKey) return
  const direction = KEYS[event.code]
  if (direction) { event.preventDefault(); if (!event.repeat) steer(direction); return }
  if (event.repeat) return
  if (event.code === 'KeyR') { restart(); return }
  if (event.code === 'KeyP') { togglePause(); return }
  if ((event.code === 'Space' || event.code === 'Enter') && !(event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement)) {
    event.preventDefault()
    if (state.status === 'ready') steer('right')
    else if (underway()) togglePause()
    else if (performance.now() - endedAt > 400) reset()
  }
})

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-turn]')) {
  const direction = button.dataset.turn as Direction
  button.addEventListener('pointerdown', (event) => { event.preventDefault(); steer(direction) })
  button.addEventListener('contextmenu', (event) => event.preventDefault())
  // detail is 0 for keyboard and assistive-technology activation.
  button.addEventListener('click', (event) => { if (event.detail === 0) steer(direction) })
}

let swipe: Cell | null = null
canvas.addEventListener('pointerdown', (event) => { swipe = { x: event.clientX, y: event.clientY }; canvas.setPointerCapture(event.pointerId) })
canvas.addEventListener('pointermove', (event) => {
  if (!swipe) return
  const dx = event.clientX - swipe.x
  const dy = event.clientY - swipe.y
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return
  steer(Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up')
  swipe = { x: event.clientX, y: event.clientY }
})
for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, () => { swipe = null })

function restart(): void {
  pendingEdges = state.edges
  if (underway()) ask(dialog)
  else reset()
}
$<HTMLButtonElement>('#snake-restart').addEventListener('click', restart)
pauseButton.addEventListener('click', togglePause)
edgesButton.addEventListener('click', () => {
  pendingEdges = state.edges === 'wrap' ? 'stop' : 'wrap'
  if (underway()) ask(dialog)
  else setEdges(pendingEdges)
})
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'restart') return
  if (pendingEdges === state.edges) reset()
  else setEdges(pendingEdges)
})
overlayAction.addEventListener('click', () => state.status === 'paused' ? togglePause() : reset())
window.addEventListener('popstate', () => { if (edgesFromUrl() !== state.edges) reset(edgesFromUrl()) })
document.addEventListener('visibilitychange', () => { if (document.hidden && state.status === 'playing') togglePause() })
refresh('Ready.')
window.requestAnimationFrame(tick)
console.info('[games-snake] ready', { edges: state.edges })
