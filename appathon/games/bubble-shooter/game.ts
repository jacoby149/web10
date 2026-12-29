import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  COLUMN_COUNT, DANGER_ROWS, ROW_COUNT, colorsOnBoard, createInitialTurnState, doomLimitFor, lowestOccupiedRow, matchingCluster,
  nearestLandingCell, placeBubble, resolveTurn,
  type BubbleColor, type Cell, type GameMode, type TurnState,
} from './engine'

interface Shot { x: number; y: number; vx: number; vy: number; color: BubbleColor }
interface Leaving { x: number; y: number; vx: number; vy: number; color: BubbleColor; age: number; pop: boolean }
interface Banner { text: string; age: number; duration: number }

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#bubble-canvas')
const scoreValue = $<HTMLElement>('#score-value')

registerShareProvider(() => {
  const modeLabel = state.mode === 'waves' ? 'Waves' : 'Ceiling'
  const stageWord = state.mode === 'waves' ? 'Wave' : 'Level'
  const url = new URL(location.pathname, location.origin)
  if (state.mode === 'waves') url.searchParams.set('mode', 'waves')
  const hasScore = state.score > 0
  return {
    title: hasScore ? `${state.score.toLocaleString()} pts · Bubble Shooter` : `Bubble Shooter (${modeLabel})`,
    description: hasScore
      ? `${modeLabel} mode · ${stageWord} ${state.stage} · ${state.shots} shots`
      : `Aim, pop, and clear bubbles in ${modeLabel} mode.`,
    url: url.href,
    text: hasScore
      ? `Scored ${state.score.toLocaleString()} (${modeLabel} ${stageWord} ${state.stage}) in Bubble Shooter on web10!`
      : `Playing Bubble Shooter (${modeLabel}) on web10 games!`,
    liveLabel: hasScore ? 'My board' : undefined,
  }
})
const stageLabel = $<HTMLElement>('#stage-label')
const stageValue = $<HTMLElement>('#stage-value')
const shotsValue = $<HTMLElement>('#shots-value')
const status = $<HTMLElement>('#game-status')
const result = $<HTMLElement>('#result')
const resultTitle = $<HTMLElement>('#result-title')
const resultMeta = $<HTMLElement>('#result-meta')
const dialog = $<HTMLDialogElement>('#restart-dialog')
const dialogTitle = $<HTMLElement>('#restart-dialog-title')
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')]
const ctx = canvas.getContext('2d')!

const COLORS = [
  ['#ff9db0', '#ff4d6d', '#c91f45'],
  ['#ffd08a', '#ff9a1f', '#d96a00'],
  ['#fff1a1', '#ffd02e', '#dc9c00'],
  ['#98ecb5', '#2fc46b', '#0f8a45'],
  ['#a3ccff', '#3b82f6', '#1a50bd'],
] as const
const NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Blue']
const MAX_AIM = 78 * Math.PI / 180
const ROW_STEP = 0.866

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function readInitialMode(): GameMode {
  return new URLSearchParams(location.search).get('mode') === 'waves' ? 'waves' : 'ceiling'
}

function writeModeUrl(mode: GameMode): void {
  const url = new URL(location.href)
  url.searchParams.set('mode', mode)
  history.replaceState(null, '', url)
}

let state: TurnState = createInitialTurnState(readInitialMode())
let current: BubbleColor = 0
let queued: BubbleColor = 2
let aim = 0
let shot: Shot | null = null
let leaving: Leaving[] = []
let banner: Banner | null = null
let visualDrop = 0
let pushAnim = 0
let shakeAge = 0
let pendingMode: GameMode | null = null
let running = false
let lastTime = 0
let width = 0
let height = 0
let gap = 0
let radius = 0
let top = 0
let shooter = { x: 0, y: 0 }

const rowYOffset = (): number => (visualDrop - pushAnim) * gap * ROW_STEP
const ceilingY = (): number => top + state.ceilingDrop * gap * ROW_STEP

const centre = ({ row, column }: Cell): { x: number; y: number } => ({
  x: (width - (COLUMN_COUNT + 0.5) * gap) / 2 + gap * (column + 0.5 + ((row + state.parity) % 2) / 2),
  y: top + (row + state.ceilingDrop) * gap * ROW_STEP,
})

const drawCentre = (cell: Cell): { x: number; y: number } => {
  const base = centre(cell)
  return { x: base.x, y: base.y - (state.ceilingDrop * gap * ROW_STEP) + rowYOffset() }
}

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

const touches = (x: number, y: number): boolean => y <= ceilingY() || state.board.some((row, rowIndex) => row.some((bubble, column) => {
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

function drawCeilingPress(dangerClose: boolean): void {
  const pressBottom = Math.max(0, top + rowYOffset() - radius - 2)
  if (pressBottom <= 6) return
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(4, 4, width - 8, Math.max(0, pressBottom - 4), [22, 22, 0, 0])
  ctx.clip()
  ctx.fillStyle = dangerClose ? 'rgb(255 79 123 / 0.24)' : 'rgb(255 255 255 / 0.52)'
  ctx.fillRect(4, 4, width - 8, pressBottom - 4)
  ctx.strokeStyle = dangerClose ? 'rgb(255 79 123 / 0.32)' : 'rgb(11 63 107 / 0.1)'
  ctx.lineWidth = 10
  for (let x = -pressBottom; x < width + pressBottom; x += 26) {
    ctx.beginPath()
    ctx.moveTo(x, pressBottom)
    ctx.lineTo(x + pressBottom, 0)
    ctx.stroke()
  }
  ctx.restore()
  ctx.fillStyle = dangerClose ? '#ff4f7b' : '#ffffff'
  ctx.beginPath()
  ctx.roundRect(8, pressBottom - 5, width - 16, 9, 999)
  ctx.fill()
}

function drawDoomPips(): void {
  const limit = doomLimitFor(state.mode, state.stage)
  const remaining = Math.max(0, Math.min(limit, state.counter))
  const urgent = remaining <= 1 && state.round === 'playing'
  const pipR = Math.max(4, Math.min(6, radius * 0.28))
  const step = pipR * 2.7
  const totalWidth = (limit - 1) * step
  const baseX = Math.min(width - pipR * 2 - 12 - totalWidth, shooter.x + radius * 2.1)
  const y = shooter.y + radius * 0.18

  for (let i = 0; i < limit; i += 1) {
    const filled = i < remaining
    const cx = baseX + i * step
    ctx.beginPath()
    ctx.arc(cx, y, pipR, 0, Math.PI * 2)
    if (filled) {
      ctx.fillStyle = urgent ? '#ff4f7b' : '#ffd02e'
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#ffffff'
      ctx.stroke()
    } else {
      ctx.fillStyle = 'rgb(11 63 107 / 0.12)'
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = 'rgb(11 63 107 / 0.28)'
      ctx.stroke()
    }
  }
  ctx.fillStyle = urgent ? '#c91f45' : 'rgb(11 63 107 / 0.72)'
  ctx.font = `700 ${Math.max(9, Math.round(radius * 0.52))}px "Fredoka Variable", ui-rounded, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  const label = state.mode === 'ceiling' ? 'DROP' : 'PUSH'
  ctx.fillText(`${label} ${remaining}`, baseX + totalWidth / 2, y + pipR + 5)
}

function draw(): void {
  ctx.clearRect(0, 0, width, height)
  const shakeY = shakeAge > 0 && !reducedMotion() ? Math.sin(shakeAge * 65) * 4 * (shakeAge / 0.22) : 0
  ctx.save()
  ctx.translate(0, shakeY)

  const danger = top + (ROW_COUNT - DANGER_ROWS - 0.5) * gap * ROW_STEP
  const lowest = lowestOccupiedRow(state.board)
  const dangerClose = lowest >= 0 && lowest + state.ceilingDrop >= ROW_COUNT - DANGER_ROWS - 2

  if (dangerClose && state.round === 'playing') {
    const grad = ctx.createLinearGradient(0, danger - gap * 0.4, 0, height)
    grad.addColorStop(0, 'rgb(255 79 123 / 0)')
    grad.addColorStop(1, 'rgb(255 79 123 / 0.18)')
    ctx.fillStyle = grad
    ctx.fillRect(0, danger - gap * 0.4, width, height - danger + gap * 0.4)
  }

  ctx.setLineDash([2, 12])
  ctx.lineCap = 'round'
  ctx.lineWidth = dangerClose ? 5 : 4
  ctx.strokeStyle = dangerClose ? 'rgb(255 79 123 / 0.9)' : 'rgb(255 79 123 / 0.6)'
  ctx.beginPath()
  ctx.moveTo(14, danger)
  ctx.lineTo(width - 14, danger)
  ctx.stroke()
  ctx.setLineDash([])

  if (state.round === 'playing' && !shot) {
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

  if (state.mode === 'ceiling') drawCeilingPress(dangerClose)

  state.board.forEach((row, rowIndex) => row.forEach((color, column) => {
    if (color === null) return
    const at = drawCentre({ row: rowIndex, column })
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
  drawDoomPips()

  if (shot) drawBubble(shot.x, shot.y, radius, shot.color)
  for (const bubble of leaving) {
    ctx.globalAlpha = bubble.pop ? Math.max(0, 1 - bubble.age * 5) : 1
    drawBubble(bubble.x, bubble.y, radius * (bubble.pop ? 1 + bubble.age * 2.5 : 1), bubble.color)
  }
  ctx.globalAlpha = 1

  if (banner) {
    const progress = banner.age / banner.duration
    const alpha = progress < 0.72 ? 1 : Math.max(0, 1 - (progress - 0.72) / 0.28)
    const rise = reducedMotion() ? 0 : progress * 18
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.font = `700 ${Math.max(16, Math.round(radius * 1.05))}px "Fredoka Variable", ui-rounded, sans-serif`
    const textWidth = ctx.measureText(banner.text).width
    const pillW = textWidth + 30
    const pillH = Math.max(36, radius * 2.2)
    const bx = width / 2 - pillW / 2
    const by = height * 0.46 - rise - pillH / 2
    ctx.fillStyle = '#ffffff'
    ctx.shadowColor = 'rgb(11 63 107 / 0.26)'
    ctx.shadowBlur = 18
    ctx.beginPath()
    ctx.roundRect(bx, by, pillW, pillH, 999)
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = '#0b3f6b'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(banner.text, width / 2, by + pillH / 2 + 1)
    ctx.restore()
  }

  ctx.restore()
}

function hud(): void {
  for (const btn of modeButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === state.mode))
  }
  scoreValue.textContent = String(state.score)
  stageLabel.textContent = state.mode === 'ceiling' ? 'Lv' : 'Wave'
  stageValue.textContent = String(state.stage)
  shotsValue.textContent = String(state.shots)
  result.hidden = state.round === 'playing'
  if (state.round === 'lost') {
    resultTitle.textContent = 'Too close!'
    const unit = state.mode === 'ceiling' ? `Level ${state.stage}` : `Wave ${state.stage}`
    resultMeta.textContent = `${state.mode === 'ceiling' ? 'Ceiling' : 'Waves'} · ${unit} · ${state.score} pts`
  }
}

function pickColor(): BubbleColor {
  const present = colorsOnBoard(state.board)
  return present[Math.floor(Math.random() * present.length)] ?? 0
}

function ensureRunning(): void {
  if (!running) {
    running = true
    lastTime = performance.now()
    window.requestAnimationFrame(frame)
  }
}

function land(landed: Shot): void {
  shot = null
  const cell = nearestLandingCell(state.board, landed, centre, state.parity)
  const placed = cell && placeBubble(state.board, cell, landed.color)
  if (!cell || !placed) {
    state = { ...state, shots: state.shots + 1, round: 'lost' }
    status.textContent = 'Past the line. Game over.'
    hud()
    console.info('[games-bubble] overflow', { mode: state.mode, stage: state.stage, score: state.score })
    return
  }

  const prevBoard = placed
  const prevParity = state.parity
  const prevDrop = state.ceilingDrop
  const next = resolveTurn(state, placed, cell)
  if (next.popped > 0) {
    const popped = new Set(matchingCluster(prevBoard, cell, prevParity).map(({ row, column }) => `${row},${column}`))
    const afterMatch = next.clearedStage !== null ? null : next.board
    prevBoard.forEach((row, rowIndex) => row.forEach((color, column) => {
      if (color === null) return
      const key = `${rowIndex},${column}`
      const isPop = popped.has(key)
      const isDrop = !isPop && (next.clearedStage !== null || (afterMatch && !next.rowPushed && afterMatch[rowIndex]![column] === null))
      if (!isPop && !isDrop) return
      const x = (width - (COLUMN_COUNT + 0.5) * gap) / 2 + gap * (column + 0.5 + ((rowIndex + prevParity) % 2) / 2)
      const y = top + (rowIndex + prevDrop) * gap * ROW_STEP
      leaving.push({ x, y, vx: (Math.random() - 0.5) * 90, vy: isPop ? 0 : -60, color, age: 0, pop: isPop })
    }))
  }

  state = {
    mode: next.mode,
    board: next.board,
    parity: next.parity,
    ceilingDrop: next.ceilingDrop,
    stage: next.stage,
    counter: next.counter,
    score: next.score,
    shots: next.shots,
    round: next.round,
  }

  if (next.clearedStage !== null) {
    visualDrop = 0
    pushAnim = reducedMotion() ? 0 : 1
    banner = {
      text: `${next.mode === 'ceiling' ? 'Level' : 'Wave'} ${next.stage}! +${next.clearBonus}`,
      age: 0,
      duration: reducedMotion() ? 0.9 : 1.35,
    }
    current = pickColor()
    queued = pickColor()
    status.textContent = `${next.mode === 'ceiling' ? 'Level' : 'Wave'} ${next.clearedStage} cleared. Plus ${next.clearBonus}.`
  } else {
    if (next.ceilingDropped) {
      if (reducedMotion()) visualDrop = next.ceilingDrop
      shakeAge = reducedMotion() ? 0 : 0.22
    }
    if (next.rowPushed) {
      pushAnim = reducedMotion() ? 0 : 1
      shakeAge = reducedMotion() ? 0 : 0.2
    }
    current = queued
    queued = pickColor()
    if (!colorsOnBoard(state.board).includes(current)) current = pickColor()
    const parts: string[] = []
    if (next.popped + next.dropped > 0) parts.push(`${next.popped + next.dropped} cleared.`)
    if (next.ceilingDropped) parts.push('Ceiling dropped!')
    if (next.rowPushed) parts.push('New row pushed in!')
    if (next.round === 'lost') parts.push('Past the line. Game over.')
    status.textContent = parts.join(' ') || `${state.counter} left.`
  }

  hud()
  ensureRunning()
  console.info('[games-bubble] landed', {
    mode: state.mode,
    cell,
    stage: state.stage,
    counter: state.counter,
    ceilingDrop: state.ceilingDrop,
    parity: state.parity,
    score: state.score,
    round: state.round,
  })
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
  if (visualDrop !== state.ceilingDrop) {
    if (reducedMotion()) visualDrop = state.ceilingDrop
    else {
      const diff = state.ceilingDrop - visualDrop
      const delta = diff * Math.min(1, seconds * 12)
      visualDrop = Math.abs(diff) < 0.01 ? state.ceilingDrop : visualDrop + delta
    }
  }
  if (pushAnim > 0) {
    pushAnim = reducedMotion() ? 0 : Math.max(0, pushAnim - seconds * 5.5)
  }
  if (shakeAge > 0) {
    shakeAge = Math.max(0, shakeAge - seconds)
  }
  if (banner) {
    banner.age += seconds
    if (banner.age >= banner.duration) banner = null
  }
  for (const bubble of leaving) {
    bubble.age += seconds
    if (!bubble.pop) { bubble.vy += 1500 * seconds; bubble.x += bubble.vx * seconds; bubble.y += bubble.vy * seconds }
  }
  leaving = leaving.filter((bubble) => bubble.pop ? bubble.age < 0.2 : bubble.y < height + radius)
  draw()
  running = shot !== null
    || leaving.length > 0
    || Math.abs(visualDrop - state.ceilingDrop) > 0.005
    || pushAnim > 0.005
    || shakeAge > 0
    || banner !== null
  if (running) window.requestAnimationFrame(frame)
}

function shoot(): void {
  if (state.round !== 'playing' || shot) return
  shot = { ...shooter, vx: Math.sin(aim), vy: -Math.cos(aim), color: current }
  status.textContent = `${NAMES[current]} away.`
  ensureRunning()
}

function setAim(radians: number): void {
  aim = Math.max(-MAX_AIM, Math.min(MAX_AIM, radians))
  if (!running) draw()
}

function pointAt(event: PointerEvent): void {
  const rect = canvas.getBoundingClientRect()
  setAim(Math.atan2(event.clientX - rect.left - shooter.x, Math.max(1, shooter.y - event.clientY + rect.top)))
}

function reset(mode: GameMode = state.mode): void {
  state = createInitialTurnState(mode)
  writeModeUrl(mode)
  current = 0
  queued = 2
  aim = 0
  shot = null
  leaving = []
  banner = null
  visualDrop = 0
  pushAnim = 0
  shakeAge = 0
  pendingMode = null
  status.textContent = mode === 'ceiling' ? 'Ceiling mode. New game.' : 'Waves mode. New game.'
  hud()
  draw()
}

function requestMode(mode: GameMode): void {
  if (mode === state.mode) return
  if (state.shots > 0 && state.round === 'playing') {
    pendingMode = mode
    dialogTitle.textContent = `Switch to ${mode === 'ceiling' ? 'Ceiling' : 'Waves'}?`
    ask(dialog)
  } else {
    reset(mode)
  }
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
for (const btn of modeButtons) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode === 'waves' ? 'waves' : 'ceiling'
    requestMode(mode)
    btn.blur()
  })
}
$('#restart-button').addEventListener('click', () => {
  if (state.shots > 0 && state.round === 'playing') {
    pendingMode = null
    dialogTitle.textContent = 'Start over?'
    ask(dialog)
  } else {
    reset()
  }
})
$('#again').addEventListener('click', () => reset())
dialog.addEventListener('close', () => {
  if (dialog.returnValue === 'restart') reset(pendingMode ?? state.mode)
  pendingMode = null
})
new ResizeObserver(resize).observe(canvas)
writeModeUrl(state.mode)
resize()
hud()
status.textContent = 'Ready.'
