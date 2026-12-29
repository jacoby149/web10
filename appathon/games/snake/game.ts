import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  COLS,
  PIE_STEPS,
  ROWS,
  VECTORS,
  createState,
  parseMode,
  step,
  stepDelay,
  turn,
  type Cell,
  type Direction,
  type GameMode,
  type SnakeState,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#snake-canvas')
const field = $<HTMLElement>('.field')
const scoreOutput = $<HTMLElement>('#snake-score')
const bestOutput = $<HTMLElement>('#snake-best')
const status = $<HTMLElement>('#snake-status')
const hint = $<HTMLElement>('#snake-hint')
const overlay = $<HTMLElement>('#snake-overlay')
const overlayTitle = $<HTMLElement>('#snake-overlay-title')
const overlayText = $<HTMLElement>('#snake-overlay-text')
const overlayAction = $<HTMLButtonElement>('#snake-overlay-action')
const pauseButton = $<HTMLButtonElement>('#snake-pause')
const dialog = $<HTMLDialogElement>('#snake-restart-dialog')
const dialogTitle = $<HTMLElement>('#snake-restart-dialog-title')
const dialogConfirm = dialog.querySelector<HTMLButtonElement>('button[value="restart"]')!
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-mode]')]
const ctx = canvas.getContext('2d')!
const boardCache = document.createElement('canvas')
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')

/** Low-res retro pixel buffer (16px per cell) blitted crisp with imageSmoothingEnabled = false. */
const CELL_PX = 16
const PX_W = COLS * CELL_PX
const PX_H = ROWS * CELL_PX
const spriteCanvas = document.createElement('canvas')
spriteCanvas.width = PX_W
spriteCanvas.height = PX_H
const sctx = spriteCanvas.getContext('2d')!
sctx.imageSmoothingEnabled = false

const EDGE_MARGIN = 0.5
const GRACE_MS = 110

const SNAKE_PALETTE: Record<string, string> = {
  o: '#12230a', // crisp dark olive-black outline
  d: '#2c4f10', // deep underside shadow
  k: '#1c360b', // dark brow / nostril crease
  m: '#5b8d1d', // rich moss base
  l: '#8bc62b', // pillowy lime scale highlight
  s: '#c3f059', // sunlit crest pixel
  e: '#ebf76d', // sharp yellow-lime reptilian eye
  p: '#12230a', // fierce slit pupil / nostril
  x: '#12230a', // fainted eye mark
}

const FOOD_PALETTE: Record<string, string> = {
  o: '#1a0a0a',
  O: '#12230a',
  R: '#ef3232',
  r: '#b31820',
  W: '#ffc6c6',
  w: '#ffffff',
  T: '#693f1f',
  G: '#48b830',
  L: '#8fe852',
  B: '#3b82f6',
  b: '#1d4ed8',
  C: '#8cc5ff',
  Y: '#ffd23f',
  y: '#d99110',
  S: '#fff6b0',
  F: '#ff8a1f',
  f: '#c9560a',
}

function bakeSprite(rows: readonly string[], palette: Record<string, string>): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = rows[0]!.length
  c.height = rows.length
  const g = c.getContext('2d')!
  for (let y = 0; y < rows.length; y += 1) {
    const row = rows[y]!
    for (let x = 0; x < row.length; x += 1) {
      const ch = row[x]!
      const color = palette[ch]
      if (!color) continue
      g.fillStyle = color
      g.fillRect(x, y, 1, 1)
    }
  }
  return c
}

// Top-down fierce Pokémon-style viper head facing RIGHT (20 x 15 pixels).
const HEAD_SPRITE = bakeSprite([
  '...ooooooooooo......',
  '.oollllllllllloo....',
  'ollsssssssslllmoo...',
  'ommooooollmmmllmoo..',
  'omdoeeepommmmmmmmoo.',
  'ommokkkoomllmmmmmdo.',
  'ommllsssssllllmmmmdo',
  'ommllsssssllllmmkpdo',
  'ommllsssssllllmmmmdo',
  'ommokkkoomllmmmmmdo.',
  'omdoeeepommmmmmmmoo.',
  'ommooooollmmmllmoo..',
  'ollmmmmmmmmmllmoo...',
  '.odddddddddddoo.....',
  '...oooooooooo.......',
], SNAKE_PALETTE)

const HEAD_OVER_SPRITE = bakeSprite([
  '...ooooooooooo......',
  '.oollllllllllloo....',
  'ollsssssssslllmoo...',
  'ommomxomxllmmmllmoo.',
  'omdommxoommmmmmmmoo.',
  'ommomxomxmllmmmmmdo.',
  'ommllsssssllllmmmmdo',
  'ommllsssssllllmmkpdo',
  'ommllsssssllllmmmmdo',
  'ommomxomxmllmmmmmdo.',
  'omdommxoommmmmmmmoo.',
  'ommomxomxllmmmllmoo.',
  'ollmmmmmmmmmllmoo...',
  '.odddddddddddoo.....',
  '...oooooooooo.......',
], SNAKE_PALETTE)

const APPLE_SPRITE = bakeSprite([
  '.......oo.ooo.',
  '......oToLLLo.',
  '......oToLLGo.',
  '..ooooToooOG..',
  '.oRRRRoRRRRo..',
  'oRWWWRRRRRrro.',
  'oRWwWRRRRRrro.',
  'oRRRRRRRRRrro.',
  'oRRRRRRRRRrro.',
  'oRRRRRRRRRrro.',
  '.oRRRRRRRrrro.',
  '.orRRRRrrrro..',
  '..oroorrroo...',
  '...oo..ooo....',
], FOOD_PALETTE)

const BERRY_SPRITE = bakeSprite([
  '.....OOOOO....',
  '....OLLGLLO...',
  '....OOGGGOO...',
  '...ooBBBBoo...',
  '..oBCCBBBBbo..',
  '.oBCwBBBBBBbo.',
  '.oBCBBBBBBBbo.',
  '.oBBBBBBBBbbo.',
  '.oBBBBBBBBbbo.',
  '..obBBBBbbbo..',
  '...obbBBbbo...',
  '....oooooo....',
], FOOD_PALETTE)

const CHERRY_SPRITE = bakeSprite([
  '.......OOOO...',
  '......OGGLGO..',
  '.....OG..OG...',
  '....OG...OG...',
  '...OG.....OG..',
  '..oooo...oooo.',
  '.oRWRro.oRWRro',
  'oRWwRrroRWwRro',
  'oRRRRrroRRRRro',
  'oRRRRrroRRRRro',
  '.orrrro..orrro',
  '..oooo...oooo.',
], FOOD_PALETTE)

const ORANGE_SPRITE = bakeSprite([
  '.......oo.oo..',
  '......oToLLLo.',
  '......oToLGGo.',
  '..oooooooOO...',
  '.oFFFFFFFffo..',
  'oFSFFFFFFFffo.',
  'oFSFFFFFFFffo.',
  'oFFFFFFFFFffo.',
  'oFFFFFFFFFffo.',
  '.ofFFFFFFffo..',
  '..offFFFFfo...',
  '...ooooooo....',
], FOOD_PALETTE)

const STAR_SPRITE = bakeSprite([
  '......oo......',
  '.....oYYo.....',
  '.....oSYo.....',
  '....oSSYYo....',
  'ooooSYYYYYoooo',
  'oSSYYYYYYYYyyo',
  '.oSYYYYYYYyyo.',
  '..oYYYYYYYyo..',
  '..oYYYYYYYyo..',
  '.oYYyyoyyYYyo.',
  '.oYYyo.oyYYyo.',
  '.oyyo...oyyo..',
  '..oo.....oo...',
], FOOD_PALETTE)

const BONUS_FOODS: Array<{ crumbs: string; sprite: HTMLCanvasElement }> = [
  { crumbs: '#ef3232', sprite: APPLE_SPRITE },
  { crumbs: '#3b82f6', sprite: BERRY_SPRITE },
  { crumbs: '#ef3232', sprite: CHERRY_SPRITE },
  { crumbs: '#ff8a1f', sprite: ORANGE_SPRITE },
]

interface Crumb { x: number; y: number; vx: number; vy: number; born: number; color: string }

const urlMode = (): GameMode => parseMode(new URLSearchParams(location.search).get('mode'))
let mode: GameMode = urlMode()
let pendingMode: GameMode | null = null
let state: SnakeState = createState(mode)
let steps = 0
let lastStepAt = 0
let pausedAt = 0
let endedAt = 0
let graceStart: number | null = null
let pendingOver: SnakeState | null = null
let bites: number[] = []
let crumbs: Crumb[] = []
let floats: Array<Cell & { text: string; born: number }> = []
let newBest = false

const bestKey = (m: GameMode = mode): string => `web10-snake-best-${m}`
function readBest(m: GameMode = mode): number {
  try { return Number(localStorage.getItem(bestKey(m))) || 0 } catch { return 0 }
}
let best = readBest(mode)

registerShareProvider(() => {
  const label = mode === 'bonus' ? 'Bonus' : 'Classic'
  const url = new URL(location.pathname, location.origin)
  if (mode === 'bonus') url.searchParams.set('mode', 'bonus')
  const score = state.score
  const top = Math.max(best, score)
  return {
    title: score > 0 ? `${score.toLocaleString()} pts · Snake (${label})` : top > 0 ? `Best ${top.toLocaleString()} · Snake (${label})` : `Snake (${label})`,
    description: score > 0
      ? `${label} mode · Best ${top.toLocaleString()}`
      : `Classic pixel-art Snake (${label} mode).`,
    url: url.href,
    text: score > 0
      ? `Scored ${score.toLocaleString()} in Snake (${label} mode) on web10!`
      : top > 0
        ? `My Snake (${label}) high score is ${top.toLocaleString()}. Can you beat it?`
        : `Playing Snake (${label}) on web10 games!`,
    liveLabel: score > 0 ? 'My run' : undefined,
  }
})

function writeModeUrl(nextMode: GameMode): void {
  const url = new URL(location.href)
  if (nextMode === 'classic') url.searchParams.delete('mode')
  else url.searchParams.set('mode', nextMode)
  history.replaceState(null, '', url)
}

/** Seamless, lane-free dark emerald matte field inside a glowing lime arcade frame. */
function paintBoard(unit: number): void {
  boardCache.width = canvas.width
  boardCache.height = canvas.height
  const c = boardCache.getContext('2d')!
  c.scale(unit, unit)

  // Outer dark rim
  c.beginPath()
  c.roundRect(EDGE_MARGIN - 0.2, EDGE_MARGIN - 0.2, COLS + 0.4, ROWS + 0.4, 0.36)
  c.fillStyle = '#0c1a0d'
  c.fill()

  // Crisp glowing lime border (inspired by classic handheld arcade frames)
  c.beginPath()
  c.roundRect(EDGE_MARGIN - 0.12, EDGE_MARGIN - 0.12, COLS + 0.24, ROWS + 0.24, 0.28)
  c.fillStyle = '#72d635'
  c.fill()

  // Deep emerald matte playfield — zero grid, zero stripes, zero lanes
  c.save()
  c.beginPath()
  c.roundRect(EDGE_MARGIN, EDGE_MARGIN, COLS, ROWS, 0.18)
  c.clip()
  const wash = c.createRadialGradient(
    EDGE_MARGIN + COLS * 0.48,
    EDGE_MARGIN + ROWS * 0.42,
    0.8,
    EDGE_MARGIN + COLS * 0.5,
    EDGE_MARGIN + ROWS * 0.5,
    COLS * 0.72,
  )
  wash.addColorStop(0, '#204020')
  wash.addColorStop(0.58, '#162f18')
  wash.addColorStop(1, '#0f2211')
  c.fillStyle = wash
  c.fillRect(EDGE_MARGIN, EDGE_MARGIN, COLS, ROWS)
  c.restore()
}

/** Head-to-tail centre line, sampled smoothly in cell units. */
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
  for (let at = from; at <= to + 0.001; at += 0.125) {
    const i = Math.min(Math.floor(at), length - 1)
    const a = corners[i]!
    const b = corners[i + 1]!
    points.push({ x: a.x + (b.x - a.x) * (at - i) + 0.5, y: a.y + (b.y - a.y) * (at - i) + 0.5 })
  }
  return points
}
const same = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y

/** Crisp pixel-rounded disc stamped on the 16px/cell sprite layer. */
function pxDisc(x: number, y: number, r: number, color: string): void {
  const cx = Math.round(x)
  const cy = Math.round(y)
  const rad = Math.max(1, Math.round(r))
  sctx.fillStyle = color
  sctx.fillRect(cx - rad + 1, cy - rad, (rad - 1) * 2, rad * 2)
  sctx.fillRect(cx - rad, cy - rad + 1, rad * 2, (rad - 1) * 2)
}

function drawSpriteAt(sprite: HTMLCanvasElement, cell: Cell, now: number, wobble: number): void {
  const cx = Math.round((cell.x + 0.5) * CELL_PX)
  const cy = Math.round((cell.y + 0.5) * CELL_PX)
  const bob = calm.matches ? 0 : Math.round(Math.sin(now / wobble) * 1.1)
  // Soft grounded shadow directly on the dark emerald field
  sctx.fillStyle = 'rgb(6 14 7 / 0.55)'
  sctx.fillRect(cx - 5, cy + 5, 10, 3)
  sctx.fillRect(cx - 4, cy + 4, 8, 5)
  sctx.drawImage(sprite, Math.round(cx - sprite.width / 2), Math.round(cy - sprite.height / 2 + bob))
}

function drawBonusTimer(cell: Cell, left: number): void {
  const cx = (cell.x + 0.5) * CELL_PX
  const cy = (cell.y + 0.5) * CELL_PX
  const ratio = Math.max(0, Math.min(1, left / PIE_STEPS))
  sctx.strokeStyle = 'rgb(118 212 54 / 0.25)'
  sctx.lineWidth = 2
  sctx.beginPath()
  sctx.arc(cx, cy, 9.5, 0, Math.PI * 2)
  sctx.stroke()
  sctx.strokeStyle = '#ffd23f'
  sctx.lineWidth = 2
  sctx.beginPath()
  sctx.arc(cx, cy, 9.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio)
  sctx.stroke()
}

function drawHeadSprite(at: Cell, now: number): void {
  const over = state.status === 'over'
  const bonking = graceStart !== null
  const dir = state.direction
  const queued = state.queue[0]
  const target = state.food ?? at
  const dist = Math.hypot(target.x + 0.5 - at.x, target.y + 0.5 - at.y)
  const sprite = over ? HEAD_OVER_SPRITE : HEAD_SPRITE

  const px = Math.round(at.x * CELL_PX)
  const py = Math.round(at.y * CELL_PX)
  const back = bonking ? -1 : 0

  sctx.save()
  sctx.translate(px, py)
  if (dir === 'left') sctx.scale(-1, 1)
  else if (dir === 'up') sctx.rotate(-Math.PI / 2)
  else if (dir === 'down') sctx.rotate(Math.PI / 2)

  // Subtle forked crimson tongue flicker when alive and not bonking
  if (!over && !bonking && (now % 1650 < 280 || dist < 1.8 || state.status === 'ready')) {
    sctx.fillStyle = '#ef3232'
    sctx.fillRect(10, -1, 4, 2)
    sctx.fillRect(14, -2, 2, 1)
    sctx.fillRect(14, 1, 2, 1)
  }

  // Soft rounded shadow matching the body (no boxy patch behind the head)
  sctx.save()
  sctx.fillStyle = 'rgb(6 14 7 / 0.42)'
  sctx.beginPath()
  sctx.ellipse(back + 1, 2, 8.5, 6.5, 0, 0, Math.PI * 2)
  sctx.fill()
  sctx.restore()

  // Hand-pixeled Pokémon viper head
  sctx.drawImage(sprite, -9 + back, -Math.floor(sprite.height / 2))

  // Subtle pupil glance toward a queued perpendicular turn (stays strictly inside each eye socket)
  if (!over && queued && queued !== dir) {
    const q = VECTORS[queued]
    const shift = dir === 'right' ? q.y : dir === 'left' ? q.y : dir === 'up' ? q.x : -q.x
    if (shift !== 0) {
      sctx.fillStyle = SNAKE_PALETTE.e!
      sctx.fillRect(-2 + back, -3, 1, 1)
      sctx.fillRect(-2 + back, 3, 1, 1)
      sctx.fillStyle = SNAKE_PALETTE.p!
      sctx.fillRect(-2 + back, shift > 0 ? -2 : -4, 1, 1)
      sctx.fillRect(-2 + back, shift > 0 ? 4 : 2, 1, 1)
    }
  }
  sctx.restore()
}

function drawSnakePixels(t: number, now: number): void {
  const points = spine(t)
  const last = Math.max(1, points.length - 1)
  const travelled = steps + t
  const radius = (i: number): number => {
    const fromTail = (last - i) * 0.125
    const along = i * 0.125
    const bulge = bites.reduce((sum, bite) => sum + 1.8 * Math.exp(-(((along - (travelled - bite)) / 0.45) ** 2)), 0)
    return Math.min(6.2, 2.5 + fromTail * 1.9) + bulge
  }

  // Soft pixel shadow under body
  for (let i = last; i >= 0; i -= 1) {
    const pt = points[i]
    if (pt) pxDisc(pt.x * CELL_PX, pt.y * CELL_PX + 2, radius(i) + 1, 'rgb(6 14 7 / 0.42)')
  }
  // Pass 1: crisp dark olive-black pixel outline
  for (let i = last; i >= 0; i -= 1) {
    const pt = points[i]
    if (pt) pxDisc(pt.x * CELL_PX, pt.y * CELL_PX, radius(i) + 1, SNAKE_PALETTE.o!)
  }
  // Pass 2: deep olive underside shadow
  for (let i = last; i >= 0; i -= 1) {
    const pt = points[i]
    if (pt) pxDisc(pt.x * CELL_PX, pt.y * CELL_PX, radius(i), SNAKE_PALETTE.d!)
  }
  // Pass 3: rich mid-moss green body core
  for (let i = last; i >= 0; i -= 1) {
    const pt = points[i]
    if (pt) pxDisc(pt.x * CELL_PX, pt.y * CELL_PX - 0.5, Math.max(1, radius(i) - 1), SNAKE_PALETTE.m!)
  }
  // Subtle crisp pillowy Pokémon scale cushions + sunlit highlights
  for (let i = last - 1; i >= 1; i -= 1) {
    const pt = points[i]
    if (!pt) continue
    const along = i * 0.125
    const phase = (((travelled - along) % 0.68) + 0.68) % 0.68
    if (phase < 0.34) {
      const r = radius(i)
      const cx = Math.round(pt.x * CELL_PX)
      const cy = Math.round(pt.y * CELL_PX)
      const sw = Math.max(2, Math.round(r * 1.05))
      const sh = Math.max(2, Math.round(r * 0.78))
      // Dark scale crease behind each plate gives real chunky depth
      sctx.fillStyle = SNAKE_PALETTE.d!
      sctx.fillRect(cx - Math.floor(sw / 2), cy - Math.floor(sh / 2) + 1, sw, sh)
      sctx.fillStyle = SNAKE_PALETTE.l!
      sctx.fillRect(cx - Math.floor(sw / 2), cy - Math.floor(sh / 2) - 1, sw, sh)
      if (r >= 4.2 && phase < 0.18) {
        sctx.fillStyle = SNAKE_PALETTE.s!
        sctx.fillRect(cx - Math.floor(sw / 2) + 1, cy - Math.floor(sh / 2) - 1, Math.max(1, Math.floor(sw / 2) - 1), 1)
      }
    }
  }

  drawHeadSprite(points[0]!, now)
}

function paint(now: number): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const width = Math.round(canvas.clientWidth * dpr)
  const height = Math.round(canvas.clientHeight * dpr)
  if (!width || !height) return
  const unit = width / (COLS + EDGE_MARGIN * 2)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
    paintBoard(unit)
  }

  // Clear low-res pixel layer and draw all game sprites razor-sharp
  sctx.clearRect(0, 0, PX_W, PX_H)

  if (state.food) {
    const item = state.mode === 'classic' ? APPLE_SPRITE : BONUS_FOODS[state.eaten % BONUS_FOODS.length]!.sprite
    drawSpriteAt(item, state.food, now, 280)
  }
  if (state.mode === 'bonus' && state.pie) {
    drawBonusTimer(state.pie, state.pie.left)
    drawSpriteAt(STAR_SPRITE, state.pie, now, 130)
  }

  const clock = state.status === 'paused' ? pausedAt : now
  const rawT = state.status === 'playing' || state.status === 'paused'
    ? (clock - lastStepAt) / stepDelay(state.eaten)
    : 1
  const t = graceStart !== null ? 1 : Math.max(0, Math.min(1, rawT))
  drawSnakePixels(t, now)

  // Pixel burst crumbs when eating
  crumbs = crumbs.filter(({ born }) => now - born < 450)
  for (const crumb of crumbs) {
    const age = (now - crumb.born) / 450
    const size = age < 0.55 ? 2 : 1
    sctx.fillStyle = crumb.color
    sctx.fillRect(
      Math.round((crumb.x + crumb.vx * age) * CELL_PX),
      Math.round((crumb.y + crumb.vy * age + age * age * 0.55) * CELL_PX),
      size,
      size,
    )
  }

  // Composite smooth lane-free board + crisp pixel sprites onto main canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(boardCache, 0, 0)

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(unit * EDGE_MARGIN, unit * EDGE_MARGIN, unit * COLS, unit * ROWS, unit * 0.18)
  ctx.clip()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(spriteCanvas, unit * EDGE_MARGIN, unit * EDGE_MARGIN, unit * COLS, unit * ROWS)

  // Crisp floating pixel score popups
  ctx.setTransform(unit, 0, 0, unit, unit * EDGE_MARGIN, unit * EDGE_MARGIN)
  floats = floats.filter(({ born }) => now - born < 800)
  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  for (const float of floats) {
    const age = (now - float.born) / 800
    ctx.globalAlpha = Math.min(1, 2 - age * 2)
    ctx.font = '700 0.62px "Silkscreen", monospace'
    ctx.lineWidth = 0.16
    ctx.strokeStyle = '#12230a'
    ctx.fillStyle = '#c8f85a'
    const y = Math.max(0.85, float.y - 0.15 - (calm.matches ? 0 : age))
    ctx.strokeText(float.text, float.x + 0.5, y)
    ctx.fillText(float.text, float.x + 0.5, y)
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function refresh(message?: string): void {
  const { status: phase, score } = state
  for (const btn of modeButtons) btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode))
  scoreOutput.textContent = String(score)
  bestOutput.textContent = String(Math.max(best, score))
  hint.hidden = phase !== 'ready'
  overlay.hidden = phase === 'ready' || phase === 'playing'
  pauseButton.disabled = phase !== 'playing' && phase !== 'paused'
  pauseButton.setAttribute('aria-label', phase === 'paused' ? 'Resume' : 'Pause')
  pauseButton.title = phase === 'paused' ? 'Resume' : 'Pause'
  overlayTitle.textContent = phase === 'paused' ? 'Paused' : phase === 'won' ? 'You ate it all!' : 'Ouch!'
  overlayText.textContent = phase === 'paused' ? '' : newBest ? `${score} points, a new best` : `${score} points`
  overlayText.hidden = phase === 'paused'
  overlayAction.textContent = phase === 'paused' ? 'Resume' : 'Play again'
  if (message) status.textContent = message
}

function reset(nextMode: GameMode = mode): void {
  mode = nextMode
  writeModeUrl(mode)
  state = createState(mode)
  best = readBest(mode)
  steps = 0
  graceStart = null
  pendingOver = null
  bites = []
  crumbs = []
  floats = []
  newBest = false
  refresh(mode === 'classic' ? 'New classic game.' : 'New bonus game.')
  canvas.focus({ preventScroll: true })
  console.info('[games-snake] new game', { mode })
}

function finish(now: number): void {
  endedAt = now
  newBest = state.score > best
  if (newBest) {
    best = state.score
    try { localStorage.setItem(bestKey(mode), String(best)) } catch (error) { console.error('[games-snake] best score not saved', error) }
  }
  if (state.status === 'over') { field.classList.remove('bump'); void field.offsetWidth; field.classList.add('bump') }
  refresh(`Game over. ${state.score} points.`)
  console.info('[games-snake] over', { mode, score: state.score, eaten: state.eaten })
}

function advance(now: number, fromTick: boolean): void {
  const before = state
  const delay = stepDelay(before.eaten)
  const next = step(state, Math.random)
  if (next.status === 'over') {
    if (graceStart === null) {
      graceStart = now
      pendingOver = next
      return
    }
    if (now - graceStart < GRACE_MS) return
    graceStart = null
    pendingOver = null
    state = next
    lastStepAt = now
    finish(now)
    return
  }
  graceStart = null
  pendingOver = null
  state = next
  // Fixed-step accumulator keeps step cadence even on 60Hz screens instead of losing overshoot ms.
  lastStepAt = fromTick && now - lastStepAt < delay * 2 ? lastStepAt + delay : now
  if (state.status === 'playing' || state.status === 'won') steps += 1
  const gained = state.score - before.score
  if (gained) {
    const head = state.snake[0]!
    const color = state.eaten > before.eaten
      ? (state.mode === 'classic' ? '#ef3232' : BONUS_FOODS[before.eaten % BONUS_FOODS.length]!.crumbs)
      : '#ffd23f'
    bites = [...bites.filter((bite) => steps - bite < state.snake.length), steps]
    floats.push({ ...head, text: `+${gained}`, born: now })
    if (!calm.matches) {
      for (let i = 0; i < 10; i += 1) crumbs.push({ x: head.x + 0.5, y: head.y + 0.5, vx: Math.cos(i * 0.63) * 1.15, vy: Math.sin(i * 0.63) * 1.15, born: now, color })
    }
    refresh(`${state.score} points.`)
  }
  if (state.status === 'over' || state.status === 'won') finish(now)
}

function steer(direction: Direction): void {
  if (graceStart !== null && pendingOver !== null) {
    const rescueBase: SnakeState = { ...state, queue: [] }
    const turned = turn(rescueBase, direction)
    if (turned.queue.length > 0) {
      const test = step(turned, Math.random)
      if (test.status !== 'over') {
        const now = performance.now()
        graceStart = null
        pendingOver = null
        state = turned
        advance(now, false)
        console.info('[games-snake] saved from collision', { direction })
        return
      }
    }
    return
  }
  const waiting = state.status === 'ready'
  const next = turn(state, direction)
  if (next === state) return
  state = next
  if (waiting && state.status === 'playing') {
    advance(performance.now(), false)
    refresh('Playing.')
  }
}

function togglePause(): void {
  const now = performance.now()
  if (state.status === 'playing') {
    pausedAt = now
    state = { ...state, status: 'paused' }
    refresh('Paused.')
  } else if (state.status === 'paused') {
    const delta = now - pausedAt
    lastStepAt += delta
    if (graceStart !== null) graceStart += delta
    state = { ...state, status: 'playing' }
    refresh('Resumed.')
    canvas.focus({ preventScroll: true })
  }
}

const underway = (): boolean => state.status === 'paused' || state.status === 'playing'

let heldAt: number | null = null
function tick(now: number): void {
  if (dialogOpen()) heldAt ??= now
  else {
    if (heldAt !== null) {
      const delta = now - heldAt
      lastStepAt += delta
      if (graceStart !== null) graceStart += delta
      heldAt = null
    }
    if (state.status === 'playing') {
      if (graceStart !== null && now - graceStart >= GRACE_MS) advance(now, true)
      else if (graceStart === null && now - lastStepAt >= stepDelay(state.eaten)) advance(now, true)
    }
  }
  paint(heldAt ?? now)
  window.requestAnimationFrame(tick)
}

const KEY_CHARS: Record<string, Direction> = {
  ArrowUp: 'up', w: 'up', W: 'up',
  ArrowDown: 'down', s: 'down', S: 'down',
  ArrowLeft: 'left', a: 'left', A: 'left',
  ArrowRight: 'right', d: 'right', D: 'right',
}
const KEY_CODES: Record<string, Direction> = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
}
window.addEventListener('keydown', (event) => {
  if (dialogOpen() || event.metaKey || event.ctrlKey || event.altKey) return
  const direction = KEY_CHARS[event.key] ?? KEY_CODES[event.code]
  if (direction) {
    event.preventDefault()
    if (!event.repeat) steer(direction)
    return
  }
  if (event.repeat) return
  if (event.code === 'KeyR' || event.key === 'r' || event.key === 'R') { restart(); return }
  if (event.code === 'KeyP' || event.key === 'p' || event.key === 'P') { togglePause(); return }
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
  button.addEventListener('click', (event) => { if (event.detail === 0) steer(direction) })
}

for (const button of modeButtons) {
  button.addEventListener('click', () => {
    const requested = parseMode(button.dataset.mode)
    if (requested === mode) { canvas.focus({ preventScroll: true }); return }
    if (underway()) {
      pendingMode = requested
      dialogTitle.textContent = requested === 'bonus' ? 'Switch to Bonus mode?' : 'Switch to Classic mode?'
      dialogConfirm.textContent = 'Switch mode'
      ask(dialog)
    } else {
      reset(requested)
    }
  })
}

window.addEventListener('popstate', () => {
  const next = urlMode()
  if (next !== mode) reset(next)
})

let swipe: Cell | null = null
let lastSwipeDir: Direction | null = null
canvas.addEventListener('pointerdown', (event) => {
  swipe = { x: event.clientX, y: event.clientY }
  lastSwipeDir = null
  canvas.setPointerCapture(event.pointerId)
})
canvas.addEventListener('pointermove', (event) => {
  if (!swipe) return
  const dx = event.clientX - swipe.x
  const dy = event.clientY - swipe.y
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (Math.max(ax, ay) < 18) return
  if (Math.min(ax, ay) > Math.max(ax, ay) * 0.72) return
  const dir: Direction = ax > ay ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')
  if (dir !== lastSwipeDir) {
    steer(dir)
    lastSwipeDir = dir
  }
  swipe = { x: event.clientX, y: event.clientY }
})
for (const type of ['pointerup', 'pointercancel'] as const) {
  canvas.addEventListener(type, () => { swipe = null; lastSwipeDir = null })
}

function restart(): void {
  if (underway()) {
    pendingMode = null
    dialogTitle.textContent = 'Start over?'
    dialogConfirm.textContent = 'Start over'
    ask(dialog)
  } else {
    reset()
  }
}
$<HTMLButtonElement>('#snake-restart').addEventListener('click', restart)
pauseButton.addEventListener('click', togglePause)
dialog.addEventListener('close', () => {
  const target = pendingMode
  pendingMode = null
  if (dialog.returnValue === 'restart') reset(target ?? mode)
  else canvas.focus({ preventScroll: true })
})
overlayAction.addEventListener('click', () => state.status === 'paused' ? togglePause() : reset())
document.addEventListener('visibilitychange', () => { if (document.hidden && state.status === 'playing') togglePause() })
refresh('Ready.')
window.requestAnimationFrame(tick)
console.info('[games-snake] ready', { mode })
