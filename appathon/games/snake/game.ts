import { ask, dialogOpen } from '../../shared/play'
import { COLS, PIE_STEPS, ROWS, VECTORS, createState, step, stepDelay, turn, type Cell, type Direction, type Edges, type SnakeState } from './engine'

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
const cloth = document.createElement('canvas')
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')

const SKIN = { edge: '#1f5c1c', body: '#4caf32', band: '#8fd94a', shine: 'rgb(255 255 255 / 0.28)' }
const EDGE_MARGIN = 0.5

interface Crumb { x: number; y: number; vx: number; vy: number; born: number; color: string }

const edgesFromUrl = (): Edges => new URLSearchParams(location.search).get('edges') === 'wrap' ? 'wrap' : 'stop'
let state: SnakeState = createState(edgesFromUrl())
let pendingEdges: Edges = state.edges
let steps = 0
let lastStepAt = 0
let pausedAt = 0
let endedAt = 0
let bites: number[] = []
let crumbs: Crumb[] = []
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

/** The blanket never changes, so it is drawn once per size. One unit is one square. */
function weave(unit: number): void {
  cloth.width = canvas.width
  cloth.height = canvas.height
  const c = cloth.getContext('2d')!
  c.scale(unit, unit)
  c.strokeStyle = '#fff3dc'
  c.lineWidth = 0.09
  c.lineCap = 'round'
  c.beginPath()
  for (let x = 0.65; x < COLS + 0.5; x += 0.25) { c.moveTo(x, 0.55); c.lineTo(x, 0.12); c.moveTo(x, ROWS + 0.45); c.lineTo(x, ROWS + 0.88) }
  c.stroke()
  c.translate(EDGE_MARGIN, EDGE_MARGIN)
  c.fillStyle = '#fff6e6'
  c.fillRect(-0.14, -0.14, COLS + 0.28, ROWS + 0.28)
  c.fillStyle = 'rgb(222 66 54 / 0.24)'
  for (let x = 0; x < COLS; x += 2) c.fillRect(x, 0, 1, ROWS)
  for (let y = 0; y < ROWS; y += 2) c.fillRect(0, y, COLS, 1)
  c.strokeStyle = '#c7352b'
  c.lineWidth = 0.16
  c.strokeRect(-0.08, -0.08, COLS + 0.16, ROWS + 0.16)
}

const FOODS: Array<{ crumbs: string; draw: () => void }> = [
  { crumbs: '#e5303a', draw: () => {
    ctx.fillStyle = '#e5303a'
    ctx.beginPath()
    ctx.moveTo(0, 0.36)
    ctx.bezierCurveTo(-0.5, 0.05, -0.36, -0.26, 0, -0.17)
    ctx.bezierCurveTo(0.36, -0.26, 0.5, 0.05, 0, 0.36)
    ctx.fill()
    for (const [x, y] of [[-0.15, 0], [0.02, -0.03], [0.17, 0.02], [-0.07, 0.14], [0.09, 0.15]] as const) disc(x, y, 0.025, '#ffe08a')
    ctx.fillStyle = '#3f8f2a'
    ctx.beginPath()
    for (let i = 0; i < 10; i += 1) {
      const angle = i * Math.PI / 5
      const radius = i % 2 ? 0.07 : 0.2
      ctx.lineTo(Math.cos(angle) * radius, -0.2 + Math.sin(angle) * radius * 0.6)
    }
    ctx.fill()
  } },
  { crumbs: '#f4525c', draw: () => {
    for (const [radius, color] of [[0.42, '#2f7d32'], [0.36, '#e9f7cf'], [0.31, '#f4525c']] as const) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(0, -0.16, radius, 0, Math.PI)
      ctx.fill()
    }
    for (const [x, y] of [[-0.15, -0.07], [0, -0.05], [0.15, -0.07], [-0.07, 0.05], [0.08, 0.05]] as const) disc(x, y, 0.028, '#3a1c1c')
  } },
  { crumbs: '#ffc531', draw: () => {
    ctx.fillStyle = '#ffd95c'
    ctx.beginPath(); ctx.moveTo(-0.38, 0); ctx.lineTo(0.3, -0.3); ctx.lineTo(0.38, 0); ctx.fill()
    ctx.fillStyle = '#f7b71d'
    ctx.fillRect(-0.38, 0, 0.76, 0.26)
    for (const [x, y, r] of [[-0.2, 0.12, 0.06], [0.06, 0.16, 0.05], [0.24, 0.08, 0.06]] as const) disc(x, y, r, '#c98500')
  } },
  { crumbs: '#ff9fc4', draw: () => {
    ctx.fillStyle = '#3f8fd0'
    ctx.beginPath(); ctx.moveTo(-0.26, 0.02); ctx.lineTo(0.26, 0.02); ctx.lineTo(0.18, 0.36); ctx.lineTo(-0.18, 0.36); ctx.fill()
    for (const [x, y, r] of [[-0.17, -0.02, 0.15], [0.17, -0.02, 0.15], [0, -0.06, 0.19], [0, -0.2, 0.13]] as const) disc(x, y, r, '#ff9fc4')
    disc(0, -0.34, 0.075, '#d3202c')
  } },
]

function drawPie(left: number): void {
  disc(0, 0, 0.4, '#b9702a')
  for (let i = 0; i < 12; i += 1) disc(Math.cos(i * Math.PI / 6) * 0.37, Math.sin(i * Math.PI / 6) * 0.37, 0.09, '#e0a052')
  disc(0, 0, 0.31, '#7b2454')
  ctx.strokeStyle = '#eab566'
  ctx.lineWidth = 0.075
  ctx.beginPath()
  for (const offset of [-0.13, 0.13]) { ctx.moveTo(offset, -0.28); ctx.lineTo(offset, 0.28); ctx.moveTo(-0.28, offset); ctx.lineTo(0.28, offset) }
  ctx.stroke()
  ctx.strokeStyle = '#43261c'
  ctx.lineWidth = 0.1
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(0, 0, 0.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left / PIE_STEPS)
  ctx.stroke()
}

function plate(cell: Cell, now: number, wobble: number, draw: () => void): void {
  ctx.save()
  ctx.translate(cell.x + 0.5, cell.y + 0.5)
  disc(0, 0.05, 0.5, 'rgb(67 38 28 / 0.22)')
  disc(0, 0, 0.48, '#fff')
  disc(0, 0, 0.38, '#eef1f4')
  const scale = calm.matches ? 1 : 1 + Math.sin(now / wobble) * 0.06
  ctx.scale(scale, scale)
  draw()
  ctx.restore()
}

/** Head-to-tail centre line, ignoring edges, sampled every tenth of a square. */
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
  for (let at = from; at <= to + 0.001; at += 0.1) {
    const i = Math.min(Math.floor(at), length - 1)
    const a = corners[i]!
    const b = corners[i + 1]!
    points.push({ x: a.x + (b.x - a.x) * (at - i) + 0.5, y: a.y + (b.y - a.y) * (at - i) + 0.5 })
  }
  return points
}
const same = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y

function drawHead(at: Cell, now: number): void {
  const vector = VECTORS[state.direction]
  const over = state.status === 'over'
  const target = state.food ?? { x: at.x, y: at.y }
  const distance = Math.hypot(target.x + 0.5 - at.x, target.y + 0.5 - at.y)
  ctx.save()
  ctx.translate(at.x, at.y)
  ctx.rotate(Math.atan2(vector.y, vector.x))
  if (!over && (now % 1700 < 260 || state.status === 'ready')) {
    ctx.strokeStyle = '#d3202c'
    ctx.lineWidth = 0.08
    ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(0.4, 0); ctx.lineTo(0.72, 0); ctx.lineTo(0.86, -0.1); ctx.moveTo(0.72, 0); ctx.lineTo(0.86, 0.1); ctx.stroke()
  }
  ctx.fillStyle = SKIN.body
  ctx.strokeStyle = SKIN.edge
  ctx.lineWidth = 0.08
  ctx.beginPath()
  ctx.ellipse(0.08, 0, 0.54, 0.47, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  if (!over && distance < 1.8) {
    ctx.fillStyle = '#7c1420'
    ctx.beginPath(); ctx.ellipse(0.42, 0, 0.15, 0.22, 0, 0, Math.PI * 2); ctx.fill()
  } else {
    disc(0.46, -0.09, 0.03, SKIN.edge)
    disc(0.46, 0.09, 0.03, SKIN.edge)
  }
  for (const side of [-1, 1]) {
    disc(0.08, side * 0.27, 0.2, SKIN.edge)
    disc(0.08, side * 0.27, 0.165, '#fff')
    if (over) {
      ctx.strokeStyle = '#17330c'
      ctx.lineWidth = 0.06
      ctx.beginPath()
      ctx.moveTo(0, side * 0.27 - 0.08); ctx.lineTo(0.16, side * 0.27 + 0.08)
      ctx.moveTo(0.16, side * 0.27 - 0.08); ctx.lineTo(0, side * 0.27 + 0.08)
      ctx.stroke()
    } else disc(0.13, side * 0.26, 0.085, '#17330c')
  }
  ctx.restore()
}

function drawSnake(t: number, now: number): void {
  const points = spine(t)
  const last = Math.max(1, points.length - 1)
  const travelled = steps + t
  const radius = (i: number): number => {
    const fromTail = (last - i) / 10
    const along = i / 10
    const bulge = bites.reduce((sum, bite) => sum + 0.13 * Math.exp(-(((along - (travelled - bite)) / 0.45) ** 2)), 0)
    return Math.min(0.39, 0.13 + fromTail * 0.13) + bulge
  }
  const xs = points.map(({ x }) => x)
  const ys = points.map(({ y }) => y)
  // In wrap mode the line runs off the blanket, so repeat it one blanket over.
  for (let sx = Math.floor(Math.min(...xs) / COLS) - 1; sx <= Math.ceil(Math.max(...xs) / COLS); sx += 1) {
    for (let sy = Math.floor(Math.min(...ys) / ROWS) - 1; sy <= Math.ceil(Math.max(...ys) / ROWS); sy += 1) {
      if (state.edges === 'stop' && (sx !== 0 || sy !== 0)) continue
      ctx.save()
      ctx.translate(-sx * COLS, -sy * ROWS)
      for (let i = last; i >= 0; i -= 1) if (points[i]) disc(points[i]!.x + 0.05, points[i]!.y + 0.13, radius(i) + 0.05, '#d9a99a')
      for (let i = last; i >= 0; i -= 1) if (points[i]) disc(points[i]!.x, points[i]!.y, radius(i) + 0.05, SKIN.edge)
      for (let i = last; i >= 0; i -= 1) {
        const band = (((travelled - i / 10) % 1.5) + 1.5) % 1.5 < 0.45
        if (points[i]) disc(points[i]!.x, points[i]!.y, radius(i) - 0.02, band ? SKIN.band : SKIN.body)
      }
      for (let i = last; i >= 0; i -= 3) if (points[i]) disc(points[i]!.x - 0.09, points[i]!.y - 0.11, radius(i) * 0.24, SKIN.shine)
      drawHead(points[0]!, now)
      ctx.restore()
    }
  }
}

function paint(now: number): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const width = Math.round(canvas.clientWidth * dpr)
  const height = Math.round(canvas.clientHeight * dpr)
  if (!width || !height) return
  const unit = width / (COLS + EDGE_MARGIN * 2)
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; weave(unit) }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(cloth, 0, 0)
  ctx.setTransform(unit, 0, 0, unit, unit * EDGE_MARGIN, unit * EDGE_MARGIN)
  ctx.save()
  if (state.edges === 'wrap') { ctx.beginPath(); ctx.rect(0, 0, COLS, ROWS); ctx.clip() }
  if (state.food) plate(state.food, now, 260, FOODS[state.eaten % FOODS.length]!.draw)
  if (state.pie) plate(state.pie, now, 120, () => drawPie(state.pie!.left))
  const clock = state.status === 'paused' ? pausedAt : now
  const t = state.status === 'playing' || state.status === 'paused' ? Math.min(1, (clock - lastStepAt) / stepDelay(state.eaten)) : 1
  drawSnake(t, now)
  crumbs = crumbs.filter(({ born }) => now - born < 500)
  for (const crumb of crumbs) {
    const age = (now - crumb.born) / 500
    disc(crumb.x + crumb.vx * age, crumb.y + crumb.vy * age + age * age * 0.6, 0.1 * (1 - age), crumb.color)
  }
  floats = floats.filter(({ born }) => now - born < 800)
  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  for (const float of floats) {
    const age = (now - float.born) / 800
    ctx.globalAlpha = Math.min(1, 2 - age * 2)
    ctx.font = '600 0.8px "Fredoka Variable", sans-serif'
    ctx.lineWidth = 0.2
    ctx.strokeStyle = '#fff8ea'
    ctx.fillStyle = '#43261c'
    const y = Math.max(0.8, float.y - 0.2 - (calm.matches ? 0 : age))
    ctx.strokeText(float.text, float.x + 0.5, y)
    ctx.fillText(float.text, float.x + 0.5, y)
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function refresh(message?: string): void {
  const { status: mode, score } = state
  scoreOutput.textContent = String(score)
  bestOutput.textContent = String(Math.max(best, score))
  hint.hidden = mode !== 'ready'
  overlay.hidden = mode === 'ready' || mode === 'playing'
  pauseButton.disabled = mode !== 'playing' && mode !== 'paused'
  pauseButton.setAttribute('aria-label', mode === 'paused' ? 'Resume' : 'Pause')
  pauseButton.title = mode === 'paused' ? 'Resume' : 'Pause'
  edgesButton.setAttribute('aria-pressed', String(state.edges === 'wrap'))
  overlayTitle.textContent = mode === 'paused' ? 'Paused' : mode === 'won' ? 'You ate it all!' : 'Ouch!'
  overlayText.textContent = mode === 'paused' ? '' : newBest ? `${score} points, a new best` : `${score} points`
  overlayText.hidden = mode === 'paused'
  overlayAction.textContent = mode === 'paused' ? 'Resume' : 'Play again'
  if (message) status.textContent = message
}

function reset(edges: Edges = state.edges): void {
  state = createState(edges)
  pendingEdges = edges
  best = readBest()
  steps = 0
  bites = []
  crumbs = []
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
  if (state.status === 'playing' || state.status === 'won') steps += 1
  const gained = state.score - before.score
  if (gained) {
    const head = state.snake[0]!
    const color = state.eaten > before.eaten ? FOODS[before.eaten % FOODS.length]!.crumbs : '#e0a052'
    bites = [...bites.filter((bite) => steps - bite < state.snake.length), steps]
    floats.push({ ...head, text: `+${gained}`, born: now })
    if (!calm.matches) {
      for (let i = 0; i < 10; i += 1) crumbs.push({ x: head.x + 0.5, y: head.y + 0.5, vx: Math.cos(i * 0.63) * 1.2, vy: Math.sin(i * 0.63) * 1.2, born: now, color })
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

// Turning mid-drag, without lifting, lets one long swipe steer several times.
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
