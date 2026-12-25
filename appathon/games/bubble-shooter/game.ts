import { ask, dialogOpen } from '../../shared/play'
import {
  COLUMN_COUNT, ROW_COUNT, countBubbles, createStarterBoard, evaluateMatch, matchingCluster, nearestLandingCell, placeBubble,
  type BubbleBoard, type BubbleColor, type Cell,
} from './engine'

interface Shot { x: number; y: number; vx: number; vy: number; color: BubbleColor }
interface Leaving { x: number; y: number; vx: number; vy: number; color: BubbleColor; age: number; pop: boolean }

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#bubble-canvas')
const scoreValue = $<HTMLElement>('#score-value')
const shotsValue = $<HTMLElement>('#shots-value')
const status = $<HTMLElement>('#game-status')
const result = $<HTMLElement>('#result')
const dialog = $<HTMLDialogElement>('#restart-dialog')
const ctx = canvas.getContext('2d')!

const COLORS = [['#ff9db0', '#ff4d6d', '#c91f45'], ['#ffd08a', '#ff9a1f', '#d96a00'], ['#fff1a1', '#ffd02e', '#dc9c00'], ['#98ecb5', '#2fc46b', '#0f8a45'], ['#a3ccff', '#3b82f6', '#1a50bd']] as const
const NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Blue']
const MAX_AIM = 78 * Math.PI / 180

let board: BubbleBoard = createStarterBoard()
let current: BubbleColor = 0
let queued: BubbleColor = 2
let score = 0
let shots = 0
let aim = 0
let round: 'playing' | 'won' | 'lost' = 'playing'
let shot: Shot | null = null
let leaving: Leaving[] = []
let running = false
let lastTime = 0
let width = 0
let height = 0
let gap = 0
let radius = 0
let top = 0
let shooter = { x: 0, y: 0 }

const centre = ({ row, column }: Cell): { x: number; y: number } => ({
  x: (width - (COLUMN_COUNT + 0.5) * gap) / 2 + gap * (column + 0.5 + (row % 2) / 2),
  y: top + row * gap * 0.866,
})

function mark(x: number, y: number, r: number, color: BubbleColor): void {
  // A shape per colour, so colour is never the only cue.
  const sides = [0, 3, 4, 5, 2][color]!
  ctx.beginPath()
  if (sides === 0) ctx.arc(x, y, r, 0, Math.PI * 2)
  else if (sides === 2) { ctx.moveTo(x - r, y); ctx.lineTo(x + r, y) }
  else {
    for (let i = 0; i < sides; i += 1) {
      const angle = i / sides * Math.PI * 2 - Math.PI / 2
      ctx.lineTo(x + Math.cos(angle) * r * 1.15, y + Math.sin(angle) * r * 1.15)
    }
    ctx.closePath()
  }
  ctx.strokeStyle = 'rgb(255 255 255 / 0.75)'
  ctx.lineWidth = r * 0.4
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.stroke()
}

function drawBubble(x: number, y: number, r: number, color: BubbleColor): void {
  const [light, base, dark] = COLORS[color]!
  const shine = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r)
  shine.addColorStop(0, light)
  shine.addColorStop(0.55, base)
  shine.addColorStop(1, dark)
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = shine
  ctx.fill()
  mark(x, y + r * 0.12, r * 0.3, color)
  ctx.beginPath()
  ctx.ellipse(x - r * 0.33, y - r * 0.5, r * 0.34, r * 0.18, -0.5, 0, Math.PI * 2)
  ctx.fillStyle = 'rgb(255 255 255 / 0.85)'
  ctx.fill()
}

const touches = (x: number, y: number): boolean => y <= top || board.some((row, rowIndex) => row.some((bubble, column) => {
  if (bubble === null) return false
  const at = centre({ row: rowIndex, column })
  return Math.hypot(at.x - x, at.y - y) < gap * 0.86
}))

function advance(point: Pick<Shot, 'x' | 'y' | 'vx' | 'vy'>, distance: number): void {
  point.x += point.vx * distance
  point.y += point.vy * distance
  if (point.x < radius) { point.x = radius; point.vx = Math.abs(point.vx) }
  if (point.x > width - radius) { point.x = width - radius; point.vx = -Math.abs(point.vx) }
}

function draw(): void {
  ctx.clearRect(0, 0, width, height)
  const danger = top + (ROW_COUNT - 2.5) * gap * 0.866
  ctx.setLineDash([2, 12])
  ctx.lineCap = 'round'
  ctx.lineWidth = 4
  ctx.strokeStyle = 'rgb(255 79 123 / 0.6)'
  ctx.beginPath()
  ctx.moveTo(14, danger)
  ctx.lineTo(width - 14, danger)
  ctx.stroke()
  ctx.setLineDash([])

  if (round === 'playing' && !shot) {
    const guide = { x: shooter.x, y: shooter.y, vx: Math.sin(aim), vy: -Math.cos(aim) }
    ctx.fillStyle = '#fff'
    for (let step = 1; step < 260; step += 1) {
      advance(guide, gap / 8)
      if (touches(guide.x, guide.y)) break
      if (step % 6 === 0 && step > 6) {
        ctx.beginPath()
        ctx.arc(guide.x, guide.y, Math.max(2, gap * 0.09), 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  board.forEach((row, rowIndex) => row.forEach((color, column) => {
    if (color === null) return
    const at = centre({ row: rowIndex, column })
    drawBubble(at.x, at.y, radius, color)
  }))

  // Cannon
  ctx.save()
  ctx.translate(shooter.x, shooter.y)
  ctx.rotate(aim)
  ctx.fillStyle = '#ff4f7b'
  ctx.beginPath()
  ctx.roundRect(-radius * 0.8, -radius * 2.1, radius * 1.6, radius * 2.2, radius * 0.4)
  ctx.fill()
  ctx.fillStyle = '#ffd02e'
  ctx.beginPath()
  ctx.roundRect(-radius, -radius * 2.3, radius * 2, radius * 0.55, radius * 0.25)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.arc(shooter.x, shooter.y, radius * 1.35, 0, Math.PI * 2)
  ctx.fill()
  drawBubble(shooter.x, shooter.y, radius, shot ? queued : current)
  if (!shot) drawBubble(shooter.x - radius * 2.7, shooter.y + radius * 0.4, radius * 0.62, queued)

  if (shot) drawBubble(shot.x, shot.y, radius, shot.color)
  for (const bubble of leaving) {
    ctx.globalAlpha = bubble.pop ? Math.max(0, 1 - bubble.age * 5) : 1
    drawBubble(bubble.x, bubble.y, radius * (bubble.pop ? 1 + bubble.age * 2.5 : 1), bubble.color)
  }
  ctx.globalAlpha = 1
}

function hud(): void {
  scoreValue.textContent = String(score)
  shotsValue.textContent = String(shots)
  result.hidden = round === 'playing'
  $('#result-title').textContent = round === 'won' ? 'All clear!' : 'Too close!'
}

function pickColor(): BubbleColor {
  const present = [...new Set(board.flat().filter((color) => color !== null))]
  return present[Math.floor(Math.random() * present.length)] ?? 0
}

function land(landed: Shot): void {
  shot = null
  const cell = nearestLandingCell(board, landed, centre)
  const placed = cell && placeBubble(board, cell, landed.color)
  shots += 1
  if (!cell || !placed) round = 'lost'
  else {
    const outcome = evaluateMatch(placed, cell)
    const popped = new Set(matchingCluster(placed, cell).map(({ row, column }) => `${row},${column}`))
    placed.forEach((row, rowIndex) => row.forEach((color, column) => {
      if (color === null || outcome.board[rowIndex]![column] !== null) return
      const pop = popped.has(`${rowIndex},${column}`)
      leaving.push({ ...centre({ row: rowIndex, column }), vx: (Math.random() - 0.5) * 90, vy: pop ? 0 : -60, color, age: 0, pop })
    }))
    board = outcome.board
    score += outcome.popped * 10 + outcome.dropped * 20
    if (countBubbles(board) === 0) round = 'won'
    else if (board.slice(-2).some((row) => row.some((bubble) => bubble !== null))) round = 'lost'
    status.textContent = `${outcome.popped + outcome.dropped} cleared.`
  }
  current = queued
  queued = pickColor()
  // Never hand over a colour that is no longer on the board.
  if (!board.flat().includes(current)) current = pickColor()
  hud()
  console.info('[games-bubble] landed', { cell, score, round })
}

function frame(now: number): void {
  const seconds = Math.min(0.04, (now - lastTime) / 1000)
  lastTime = now
  if (shot) {
    let travel = seconds * gap * 26
    while (travel > 0 && shot) {
      const step = Math.min(travel, gap * 0.12)
      advance(shot, step)
      travel -= step
      if (touches(shot.x, shot.y)) land(shot)
    }
  }
  for (const bubble of leaving) {
    bubble.age += seconds
    if (!bubble.pop) { bubble.vy += 1500 * seconds; bubble.x += bubble.vx * seconds; bubble.y += bubble.vy * seconds }
  }
  leaving = leaving.filter((bubble) => bubble.pop ? bubble.age < 0.2 : bubble.y < height + radius)
  draw()
  running = shot !== null || leaving.length > 0
  if (running) window.requestAnimationFrame(frame)
}

function shoot(): void {
  if (round !== 'playing' || shot) return
  shot = { ...shooter, vx: Math.sin(aim), vy: -Math.cos(aim), color: current }
  status.textContent = `${NAMES[current]} away.`
  if (!running) { running = true; lastTime = performance.now(); window.requestAnimationFrame(frame) }
}

function setAim(radians: number): void {
  aim = Math.max(-MAX_AIM, Math.min(MAX_AIM, radians))
  if (!running) draw()
}

function pointAt(event: PointerEvent): void {
  const rect = canvas.getBoundingClientRect()
  setAim(Math.atan2(event.clientX - rect.left - shooter.x, Math.max(1, shooter.y - event.clientY + rect.top)))
}

function reset(): void {
  board = createStarterBoard()
  current = 0
  queued = 2
  score = shots = aim = 0
  round = 'playing'
  shot = null
  leaving = []
  status.textContent = 'New game.'
  hud()
  draw()
}

function resize(): void {
  if (!canvas.clientWidth || (canvas.clientWidth === width && canvas.clientHeight === height)) return
  // Phones resize mid-shot when the address bar moves; carry the bubble along.
  const ratio = width ? canvas.clientWidth / width : 1
  if (shot) { shot.x *= ratio; shot.y *= ratio }
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  width = canvas.clientWidth
  height = canvas.clientHeight
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  gap = (width - 12) / (COLUMN_COUNT + 0.5)
  radius = gap * 0.485
  top = radius + 10
  shooter = { x: width / 2, y: height - radius * 1.7 }
  draw()
}

let aiming = false
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  aiming = true
  canvas.setPointerCapture(event.pointerId)
  pointAt(event)
})
canvas.addEventListener('pointermove', (event) => { if (aiming || event.pointerType === 'mouse') pointAt(event) })
canvas.addEventListener('pointerup', (event) => {
  if (!aiming) return
  aiming = false
  pointAt(event)
  shoot()
})
canvas.addEventListener('pointercancel', () => { aiming = false })
window.addEventListener('keydown', (event) => {
  if (dialogOpen()) return
  if (event.key === 'ArrowLeft') setAim(aim - 0.05)
  else if (event.key === 'ArrowRight') setAim(aim + 0.05)
  else if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) shoot()
  else return
  event.preventDefault()
})
$('#restart-button').addEventListener('click', () => shots > 0 && round === 'playing' ? ask(dialog) : reset())
$('#again').addEventListener('click', reset)
dialog.addEventListener('close', () => { if (dialog.returnValue === 'restart') reset() })
new ResizeObserver(resize).observe(canvas)
resize()
hud()
status.textContent = 'Ready.'
