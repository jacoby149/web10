import { ask, dialogOpen } from '../../shared/play'
import {
  KILN_HEIGHT,
  KILN_WIDTH,
  activeSpanColumns,
  createInitialState,
  createTileStream,
  dropDistance,
  dropIntervalMs,
  holdCurrentTile,
  lockTile,
  moveTile,
  rotateTile,
  settleTile,
  tileBounds,
  tileCells,
  type ActiveTile,
  type KilnBoard,
  type KilnMode,
  type KilnState,
  type TileKind,
} from './engine'
import { KilnSound } from './sound'

interface GlazeStyle {
  base: string
  light: string
  dark: string
  stamp: string
}

const GLAZE: Record<TileKind, GlazeStyle> = {
  chip: { base: '#d89b32', light: '#f4cc72', dark: '#8f5d12', stamp: 'diamond' },
  duo: { base: '#e0b04f', light: '#f8dca0', dark: '#986f1e', stamp: 'bars' },
  bar: { base: '#3568b8', light: '#7ea8e8', dark: '#1c3c73', stamp: 'flute' },
  corner: { base: '#c95838', light: '#ec9274', dark: '#832e18', stamp: 'corner' },
  slab: { base: '#dfd1b8', light: '#f7f0e2', dark: '#9d8c70', stamp: 'square' },
  step: { base: '#588d70', light: '#95c4aa', dark: '#2d5640', stamp: 'slash' },
  arch: { base: '#24727c', light: '#6bb4bd', dark: '#124249', stamp: 'arch' },
  angle: { base: '#7d4460', light: '#bc7d9b', dark: '#4c2237', stamp: 'ring' },
}

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!

const canvas = $<HTMLCanvasElement>('#kiln-canvas')
const nextCanvas = $<HTMLCanvasElement>('#kiln-next-canvas')
const holdCanvas = $<HTMLCanvasElement>('#kiln-hold-canvas')
const nextCanvasM = $<HTMLCanvasElement>('#kiln-next-canvas-m')
const holdCanvasM = $<HTMLCanvasElement>('#kiln-hold-canvas-m')
const ctx = canvas.getContext('2d')!

const frameEl = $<HTMLElement>('#kiln-frame')
const scoreEl = $<HTMLElement>('#kiln-score')
const scoreMobileEl = $<HTMLElement>('#kiln-score-m')
const bestEl = $<HTMLElement>('#kiln-best')
const linesEl = $<HTMLElement>('#kiln-lines')
const linesMobileEl = $<HTMLElement>('#kiln-lines-m')
const levelEl = $<HTMLElement>('#kiln-level')
const heatEl = $<HTMLElement>('#kiln-heat')
const heatCardEl = $<HTMLElement>('#kiln-heat-card')
const calloutEl = $<HTMLElement>('#kiln-callout')
const statusEl = $<HTMLElement>('#kiln-status')
const overlayEl = $<HTMLElement>('#kiln-overlay')
const overlayTitle = $<HTMLElement>('#kiln-overlay-title')
const overlaySub = $<HTMLElement>('#kiln-overlay-sub')
const overlayAction = $<HTMLButtonElement>('#kiln-overlay-action')
const holdBtn = $<HTMLButtonElement>('#kiln-hold-btn')
const holdBtnM = $<HTMLButtonElement>('#kiln-hold-btn-m')
const modeMobileBtn = $<HTMLButtonElement>('#kiln-mode-m')
const muteBtn = $<HTMLButtonElement>('#kiln-mute')
const pauseBtn = $<HTMLButtonElement>('#kiln-pause')
const restartBtn = $<HTMLButtonElement>('#kiln-restart')
const restartDialog = $<HTMLDialogElement>('#kiln-restart-dialog')

const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
const sound = new KilnSound()

interface Shard {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  life: number
  maxLife: number
}

const STORAGE_BEST_PREFIX = 'web10-kiln-drop:best:'
const STORAGE_MUTE = 'web10-kiln-drop:muted'
const FLASH_MS = 230

function readModeFromUrl(): KilnMode {
  return new URLSearchParams(location.search).get('mode') === 'calm' ? 'calm' : 'studio'
}

function writeModeToUrl(mode: KilnMode): void {
  const url = new URL(location.href)
  url.searchParams.set('mode', mode)
  history.replaceState(null, '', url)
}

function readBest(mode: KilnMode): number {
  try {
    return Number(localStorage.getItem(`${STORAGE_BEST_PREFIX}${mode}`)) || 0
  } catch {
    return 0
  }
}

function saveBest(mode: KilnMode, value: number): void {
  try {
    localStorage.setItem(`${STORAGE_BEST_PREFIX}${mode}`, String(value))
  } catch {
    // Ignore storage quota errors in private browsing.
  }
}

let mode: KilnMode = readModeFromUrl()
let bestScore = readBest(mode)
let stream = createTileStream(Math.floor(Math.random() * 2 ** 31) + 1)
let state: KilnState = createInitialState([stream(), stream()], mode)
let lastDropAt = performance.now()
let lastFrameAt = performance.now()
let flash: { board: KilnBoard; rows: number[]; until: number } | null = null
let calloutUntil = 0
let shake = 0
let shards: Shard[] = []

try {
  sound.setMuted(localStorage.getItem(STORAGE_MUTE) === '1')
} catch {
  // Ignore.
}

function roundedRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2)
  c.beginPath()
  c.moveTo(x + radius, y)
  c.arcTo(x + w, y, x + w, y + h, radius)
  c.arcTo(x + w, y + h, x, y + h, radius)
  c.arcTo(x, y + h, x, y, radius)
  c.arcTo(x, y, x + w, y, radius)
  c.closePath()
}

function drawStamp(c: CanvasRenderingContext2D, cx: number, cy: number, size: number, style: GlazeStyle): void {
  const r = size * 0.16
  c.save()
  c.strokeStyle = style.dark
  c.fillStyle = style.dark
  c.globalAlpha = 0.34
  c.lineWidth = Math.max(1.2, size * 0.06)
  c.lineCap = 'round'
  switch (style.stamp) {
    case 'diamond':
      c.beginPath()
      c.moveTo(cx, cy - r)
      c.lineTo(cx + r, cy)
      c.lineTo(cx, cy + r)
      c.lineTo(cx - r, cy)
      c.closePath()
      c.fill()
      break
    case 'bars':
      c.beginPath()
      c.moveTo(cx - r, cy - r * 0.45)
      c.lineTo(cx + r, cy - r * 0.45)
      c.moveTo(cx - r, cy + r * 0.45)
      c.lineTo(cx + r, cy + r * 0.45)
      c.stroke()
      break
    case 'flute':
      c.beginPath()
      c.moveTo(cx - r * 1.1, cy)
      c.lineTo(cx + r * 1.1, cy)
      c.stroke()
      break
    case 'corner':
      c.beginPath()
      c.arc(cx - r * 0.3, cy + r * 0.3, r * 0.85, -Math.PI / 2, 0)
      c.stroke()
      break
    case 'square':
      c.strokeRect(cx - r * 0.72, cy - r * 0.72, r * 1.44, r * 1.44)
      break
    case 'slash':
      c.beginPath()
      c.moveTo(cx - r * 0.8, cy + r * 0.8)
      c.lineTo(cx + r * 0.8, cy - r * 0.8)
      c.stroke()
      break
    case 'arch':
      c.beginPath()
      c.arc(cx, cy + r * 0.2, r * 0.78, Math.PI, 0)
      c.stroke()
      break
    case 'ring':
      c.beginPath()
      c.arc(cx, cy, r * 0.78, 0, Math.PI * 2)
      c.stroke()
      break
  }
  c.restore()
}

function drawCeramicTile(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  kind: TileKind,
  alpha = 1,
): void {
  const style = GLAZE[kind]
  const pad = Math.max(1.2, size * 0.065)
  const w = size - pad * 2
  const r = Math.max(3, size * 0.2)
  const tx = x + pad
  const ty = y + pad

  c.save()
  c.globalAlpha = alpha
  // Outer bevel shadow
  roundedRect(c, tx, ty + 1, w, w, r)
  c.fillStyle = style.dark
  c.fill()

  // Main glazed face
  const grad = c.createLinearGradient(tx, ty, tx + w, ty + w)
  grad.addColorStop(0, style.light)
  grad.addColorStop(0.28, style.base)
  grad.addColorStop(1, style.dark)
  roundedRect(c, tx, ty, w, w - Math.max(1.2, size * 0.07), r)
  c.fillStyle = grad
  c.fill()

  // Subtle kiln specular gleam
  roundedRect(c, tx + w * 0.14, ty + w * 0.12, w * 0.42, w * 0.12, r * 0.5)
  c.fillStyle = 'rgba(255, 252, 244, 0.34)'
  c.fill()

  // Embossed stamp mark (non-color cue)
  drawStamp(c, tx + w / 2, ty + w * 0.48, size, style)
  c.restore()
}

function sizeTo(el: HTMLCanvasElement): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const w = Math.max(1, Math.round(el.clientWidth * dpr))
  const h = Math.max(1, Math.round(el.clientHeight * dpr))
  if (el.width !== w || el.height !== h) {
    el.width = w
    el.height = h
  }
}

function paintPreview(el: HTMLCanvasElement, kind: TileKind | null, dim = false): void {
  if (el.clientWidth === 0 || el.clientHeight === 0) return
  sizeTo(el)
  const c = el.getContext('2d')!
  c.clearRect(0, 0, el.width, el.height)
  if (!kind) return
  const cells = tileCells(kind, 0)
  const { width, height } = tileBounds(kind, 0)
  const size = Math.floor(Math.min(el.width / Math.max(3.2, width + 0.6), el.height / Math.max(2.6, height + 0.6)))
  const ox = Math.floor((el.width - width * size) / 2)
  const oy = Math.floor((el.height - height * size) / 2)
  for (const { x, y } of cells) {
    drawCeramicTile(c, ox + x * size, oy + y * size, size, kind, dim ? 0.45 : 1)
  }
}

function paint(): void {
  sizeTo(canvas)
  const cell = Math.floor(Math.min(canvas.width / KILN_WIDTH, canvas.height / KILN_HEIGHT))
  const boardW = cell * KILN_WIDTH
  const boardH = cell * KILN_HEIGHT
  const ox = Math.floor((canvas.width - boardW) / 2)
  const oy = Math.floor((canvas.height - boardH) / 2)

  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.save()
  if (shake > 0.2 && !reducedMotion) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake * 0.7)
  }

  // Dark stoneware tray bed
  const bedGrad = ctx.createLinearGradient(0, oy, 0, oy + boardH)
  bedGrad.addColorStop(0, '#2a2320')
  bedGrad.addColorStop(1, '#1c1614')
  ctx.fillStyle = bedGrad
  ctx.fillRect(ox, oy, boardW, boardH)

  // Subtle kiln-lane guide under active piece columns (warm vertical light, no ghost wireframe)
  if (!flash && state.status !== 'over') {
    const { minCol, maxCol } = activeSpanColumns(state.active)
    const laneX = ox + minCol * cell
    const laneW = (maxCol - minCol + 1) * cell
    const laneGrad = ctx.createLinearGradient(0, oy, 0, oy + boardH)
    laneGrad.addColorStop(0, 'rgba(244, 204, 114, 0.02)')
    laneGrad.addColorStop(1, 'rgba(244, 204, 114, 0.11)')
    ctx.fillStyle = laneGrad
    ctx.fillRect(laneX, oy, laneW, boardH)
    // Soft floor bar indicating drop columns
    ctx.fillStyle = 'rgba(244, 204, 114, 0.45)'
    ctx.fillRect(laneX + 3, oy + boardH - Math.max(3, cell * 0.1), laneW - 6, Math.max(3, cell * 0.1))
  }

  // Grout grid lines
  ctx.strokeStyle = 'rgba(255, 240, 218, 0.06)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = 1; x < KILN_WIDTH; x += 1) {
    const gx = Math.round(ox + x * cell) + 0.5
    ctx.moveTo(gx, oy)
    ctx.lineTo(gx, oy + boardH)
  }
  for (let y = 1; y < KILN_HEIGHT; y += 1) {
    const gy = Math.round(oy + y * cell) + 0.5
    ctx.moveTo(ox, gy)
    ctx.lineTo(ox + boardW, gy)
  }
  ctx.stroke()

  // Locked ceramic tiles
  const board = flash?.board ?? state.board
  board.forEach((row, y) => {
    row.forEach((kind, x) => {
      if (kind) drawCeramicTile(ctx, ox + x * cell, oy + y * cell, cell, kind)
    })
  })

  // Kiln-fire flash over completed rows
  if (flash) {
    const progress = Math.max(0, Math.min(1, (flash.until - performance.now()) / FLASH_MS))
    ctx.fillStyle = `rgba(255, 232, 172, ${0.35 + progress * 0.55})`
    for (const row of flash.rows) {
      ctx.fillRect(ox, oy + row * cell, boardW, cell)
    }
  } else if (state.status !== 'over') {
    for (const { x, y } of tileCells(state.active.kind, state.active.rotation)) {
      if (state.active.y + y >= 0) {
        drawCeramicTile(ctx, ox + (state.active.x + x) * cell, oy + (state.active.y + y) * cell, cell, state.active.kind)
      }
    }
  }

  // Warm glaze sparks
  for (const s of shards) {
    ctx.save()
    ctx.globalAlpha = Math.max(0, s.life / s.maxLife)
    ctx.fillStyle = s.color
    ctx.fillRect(ox + s.x * boardW - s.size / 2, oy + s.y * boardH - s.size / 2, s.size, s.size)
    ctx.restore()
  }

  ctx.restore()

  paintPreview(nextCanvas, state.next)
  paintPreview(holdCanvas, state.hold, !state.canHold)
  paintPreview(nextCanvasM, state.next)
  paintPreview(holdCanvasM, state.hold, !state.canHold)
}

function showCallout(text: string): void {
  calloutEl.textContent = text
  calloutEl.hidden = false
  calloutUntil = performance.now() + 1450
}

function spawnShards(rows: readonly number[], board: KilnBoard): void {
  if (reducedMotion) return
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  for (const row of rows) {
    for (let x = 0; x < KILN_WIDTH; x += 1) {
      const kind = board[row]?.[x]
      const color = kind ? GLAZE[kind].light : '#f4cc72'
      for (let i = 0; i < 4; i += 1) {
        shards.push({
          x: (x + Math.random()) / KILN_WIDTH,
          y: (row + 0.5) / KILN_HEIGHT,
          vx: (Math.random() - 0.5) * 0.42,
          vy: -(0.12 + Math.random() * 0.34),
          size: (3 + Math.random() * 3.5) * dpr,
          color,
          life: 0.45 + Math.random() * 0.25,
          maxLife: 0.7,
        })
      }
    }
  }
}

function refresh(message?: string): void {
  if (state.score > bestScore) {
    bestScore = state.score
    saveBest(mode, bestScore)
  }
  const heat = Math.min(4, Math.max(1, state.streak || 1))
  scoreEl.textContent = String(state.score)
  scoreMobileEl.textContent = String(state.score)
  bestEl.textContent = String(bestScore)
  linesEl.textContent = String(state.lines)
  linesMobileEl.textContent = String(state.lines)
  levelEl.textContent = String(state.level)
  heatEl.textContent = `×${heat}`
  heatCardEl.dataset.active = state.streak >= 2 ? 'true' : 'false'
  frameEl.dataset.heat = String(state.streak >= 2 ? heat : 0)
  holdBtn.disabled = !state.canHold || state.status !== 'playing'
  holdBtnM.disabled = !state.canHold || state.status !== 'playing'

  muteBtn.setAttribute('aria-pressed', String(sound.isMuted))
  muteBtn.setAttribute('aria-label', sound.isMuted ? 'Unmute sound' : 'Mute sound')
  muteBtn.title = sound.isMuted ? 'Unmute sound' : 'Mute sound'

  for (const btn of modeButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode))
  }
  modeMobileBtn.textContent = mode === 'calm' ? 'Calm' : 'Studio'

  overlayEl.hidden = state.status === 'playing'
  if (state.status === 'paused') {
    overlayTitle.textContent = 'Paused'
    overlaySub.textContent = 'Press P or tap Resume to continue firing.'
    overlayAction.textContent = 'Resume'
  } else if (state.status === 'over') {
    overlayTitle.textContent = 'Kiln Full'
    overlaySub.textContent = `Score ${state.score} · ${state.lines} row${state.lines === 1 ? '' : 's'} cleared`
    overlayAction.textContent = 'Play again'
  }

  if (message) statusEl.textContent = message
  paint()
}

function settle(hard = false): void {
  const locked = lockTile(state.board, state.active)
  const { state: nextState, cleared } = settleTile(state, stream())
  state = nextState
  lastDropAt = performance.now()
  if (locked && cleared.lines > 0) {
    flash = { board: locked, rows: cleared.rows, until: performance.now() + FLASH_MS }
    spawnShards(cleared.rows, locked)
    shake = reducedMotion ? 0 : 4 + cleared.lines * 2.5
    sound.clear(cleared.lines, state.streak, cleared.glazeMatches > 0)
    const parts: string[] = []
    if (cleared.lines >= 3) parts.push(`${cleared.lines}× Fire!`)
    else if (cleared.lines === 2) parts.push('Double Fire!')
    if (cleared.glazeMatches > 0) parts.push('Glaze Match')
    if (state.streak >= 2) parts.push(`Heat ×${Math.min(4, state.streak)}`)
    if (parts.length > 0) showCallout(parts.join(' · '))
    console.info('[kiln-drop] cleared', { lines: cleared.lines, glazeMatches: cleared.glazeMatches, streak: state.streak, score: state.score })
  } else if (state.status === 'over') {
    sound.over()
    console.info('[kiln-drop] over', { score: state.score, lines: state.lines, mode })
  } else {
    sound.lock(hard)
  }
  refresh(
    state.status === 'over'
      ? `Kiln full. Final score ${state.score}.`
      : cleared.lines > 0
        ? `Cleared ${cleared.lines} row${cleared.lines === 1 ? '' : 's'}.`
        : 'Tile set.',
  )
}

function act(action: string): void {
  if (action === 'pause') {
    if (state.status === 'over') return
    state = { ...state, status: state.status === 'paused' ? 'playing' : 'paused' }
    lastDropAt = performance.now()
    refresh(state.status === 'paused' ? 'Paused.' : 'Resumed.')
    return
  }
  if (action === 'mute') {
    sound.setMuted(!sound.isMuted)
    try { localStorage.setItem(STORAGE_MUTE, sound.isMuted ? '1' : '0') } catch { /* ignore */ }
    refresh()
    return
  }
  if (state.status !== 'playing' || flash) return
  if (action === 'hold') {
    const swapped = holdCurrentTile(state, stream)
    if (!swapped) return
    state = swapped
    lastDropAt = performance.now()
    sound.hold()
    refresh('Swapped tray tile.')
    return
  }

  let moved: ActiveTile | null = null
  if (action === 'left') moved = moveTile(state.board, state.active, -1, 0)
  else if (action === 'right') moved = moveTile(state.board, state.active, 1, 0)
  else if (action === 'rotate') moved = rotateTile(state.board, state.active, 1)
  else if (action === 'rotate-ccw') moved = rotateTile(state.board, state.active, -1)
  else if (action === 'down') {
    moved = moveTile(state.board, state.active, 0, 1)
    if (!moved) { settle(false); return }
    state = { ...state, score: state.score + 1 }
    lastDropAt = performance.now()
  } else if (action === 'hard-drop') {
    const dist = dropDistance(state.board, state.active)
    state = { ...state, active: { ...state.active, y: state.active.y + dist }, score: state.score + dist * 2 }
    settle(true)
    return
  }

  if (moved) {
    state = { ...state, active: moved }
    if (action === 'left' || action === 'right') sound.move()
    else if (action === 'rotate' || action === 'rotate-ccw') sound.turn()
    refresh()
  }
}

function reset(nextMode: KilnMode = mode): void {
  mode = nextMode
  writeModeToUrl(mode)
  bestScore = readBest(mode)
  stream = createTileStream(Math.floor(Math.random() * 2 ** 31) + 1)
  state = createInitialState([stream(), stream()], mode)
  flash = null
  shards = []
  shake = 0
  calloutEl.hidden = true
  lastDropAt = performance.now()
  refresh(`New ${mode} game.`)
  console.info('[kiln-drop] new game', { mode })
}

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameAt) / 1000))
  lastFrameAt = now

  if (!calloutEl.hidden && now >= calloutUntil) calloutEl.hidden = true
  if (shake > 0) shake = Math.max(0, shake - dt * 28)
  if (shards.length > 0) {
    shards = shards
      .map((s) => ({ ...s, x: s.x + s.vx * dt, y: s.y + s.vy * dt, vy: s.vy + 0.95 * dt, life: s.life - dt }))
      .filter((s) => s.life > 0)
  }

  if (flash) {
    if (now >= flash.until) {
      flash = null
      lastDropAt = now
    }
    paint()
  } else if (dialogOpen()) {
    lastDropAt = now
    if (shards.length > 0 || shake > 0) paint()
  } else if (state.status === 'playing' && now - lastDropAt >= dropIntervalMs(state.mode, state.level)) {
    const moved = moveTile(state.board, state.active, 0, 1)
    lastDropAt = now
    if (moved) {
      state = { ...state, active: moved }
      paint()
    } else {
      settle(false)
    }
  } else if (shards.length > 0 || shake > 0) {
    paint()
  }

  window.requestAnimationFrame(tick)
}

const KEYS: Record<string, string> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowDown: 'down',
  ArrowUp: 'rotate',
  KeyX: 'rotate',
  KeyZ: 'rotate-ccw',
  Space: 'hard-drop',
  KeyC: 'hold',
  ShiftLeft: 'hold',
  ShiftRight: 'hold',
  KeyP: 'pause',
  KeyM: 'mute',
}

window.addEventListener('keydown', (event) => {
  if (dialogOpen() || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.code === 'Space' && event.target instanceof HTMLButtonElement) return
  if (event.code === 'KeyR') {
    if (state.status === 'over') reset()
    else ask(restartDialog)
    return
  }
  const action = KEYS[event.code]
  if (!action) return
  event.preventDefault()
  if (event.repeat && ['hard-drop', 'rotate', 'rotate-ccw', 'hold', 'pause', 'mute'].includes(action)) return
  act(action)
})

// Touch & pointer gestures directly on the kiln canvas
let drag: { id: number; x: number; y: number; startX: number; startY: number; moved: boolean } | null = null
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || state.status !== 'playing') return
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false }
  canvas.setPointerCapture(event.pointerId)
})
canvas.addEventListener('pointermove', (event) => {
  if (!drag || drag.id !== event.pointerId) return
  const cellPx = Math.max(20, canvas.clientWidth / KILN_WIDTH)
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (Math.abs(dx) >= cellPx * 0.85) {
    act(dx > 0 ? 'right' : 'left')
    drag.x = event.clientX
    drag.moved = true
  } else if (dy >= cellPx * 0.9) {
    act('down')
    drag.y = event.clientY
    drag.moved = true
  }
})
canvas.addEventListener('pointerup', (event) => {
  if (!drag || drag.id !== event.pointerId) return
  const totalDy = event.clientY - drag.startY
  const totalDx = Math.abs(event.clientX - drag.startX)
  if (totalDy > 90 && totalDx < 55) act('hard-drop')
  else if (!drag.moved) act('rotate')
  drag = null
})
canvas.addEventListener('pointercancel', () => { drag = null })

for (const button of document.querySelectorAll<HTMLButtonElement>('.controls [data-action]')) {
  const action = button.dataset.action!
  let delay = 0
  let repeat = 0
  const stop = (): void => { window.clearTimeout(delay); window.clearInterval(repeat) }
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    act(action)
    if (action === 'left' || action === 'right' || action === 'down') {
      delay = window.setTimeout(() => { repeat = window.setInterval(() => act(action), 58) }, 175)
    }
  })
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, stop)
  button.addEventListener('contextmenu', (event) => event.preventDefault())
  button.addEventListener('click', (event) => { if (event.detail === 0) act(action) })
}

for (const btn of modeButtons) {
  btn.addEventListener('click', () => {
    const nextMode = btn.dataset.mode === 'calm' ? 'calm' : 'studio'
    if (nextMode !== mode) reset(nextMode)
  })
}
modeMobileBtn.addEventListener('click', () => reset(mode === 'studio' ? 'calm' : 'studio'))
holdBtn.addEventListener('click', () => act('hold'))
holdBtnM.addEventListener('click', () => act('hold'))
muteBtn.addEventListener('click', () => act('mute'))
pauseBtn.addEventListener('click', () => act('pause'))
restartBtn.addEventListener('click', () => state.status === 'over' ? reset() : ask(restartDialog))
restartDialog.addEventListener('close', () => { if (restartDialog.returnValue === 'restart') reset() })
overlayAction.addEventListener('click', () => state.status === 'over' ? reset() : act('pause'))
document.addEventListener('visibilitychange', () => { if (document.hidden && state.status === 'playing') act('pause') })
window.addEventListener('popstate', () => {
  const urlMode = readModeFromUrl()
  if (urlMode !== mode) reset(urlMode)
})
new ResizeObserver(paint).observe(canvas)

refresh('Ready.')
window.requestAnimationFrame(tick)
console.info('[kiln-drop] ready', { mode, board: `${KILN_WIDTH}x${KILN_HEIGHT}` })
