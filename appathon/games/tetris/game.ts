import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  TETRIS_HEIGHT, TETRIS_WIDTH, createInitialState, createPieceStream, hardDropDistance, lockPiece, movePiece,
  pieceCells, rotatePiece, settlePiece,
  type ActivePiece, type PieceType, type TetrisBoard, type TetrisState,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#tetris-canvas')
const nextCanvas = $<HTMLCanvasElement>('#tetris-next-canvas')
const scoreOutput = $<HTMLElement>('#tetris-score')
const linesOutput = $<HTMLElement>('#tetris-lines')
const levelOutput = $<HTMLElement>('#tetris-level')
const status = $<HTMLElement>('#tetris-status')
const overlay = $<HTMLElement>('#tetris-overlay')
const overlayTitle = $<HTMLElement>('#tetris-overlay-title')
const overlayAction = $<HTMLButtonElement>('#tetris-overlay-action')
const pauseButton = $<HTMLButtonElement>('[data-action="pause"]')
const dialog = $<HTMLDialogElement>('#tetris-restart-dialog')
const ctx = canvas.getContext('2d')!

registerShareProvider(() => {
  const s = state.score
  const lvl = state.level
  const lines = state.lines
  const hasRun = s > 0 || lines > 0
  return {
    title: hasRun ? `${s.toLocaleString()} pts · Tetris` : 'Tetris',
    description: hasRun
      ? `Level ${lvl} · ${lines} line${lines === 1 ? '' : 's'} cleared on Tetris.`
      : 'Tetris on a pocket-sized green screen.',
    url: location.href,
    text: hasRun
      ? `Just scored ${s.toLocaleString()} (Level ${lvl}, ${lines} lines) in Tetris on web10! Can you beat it?`
      : 'Playing classic Tetris on web10 games!',
    liveLabel: hasRun ? 'My board' : undefined,
  }
})
const nextCtx = nextCanvas.getContext('2d')!

// The four shades of the screen, lightest first.
const SHADES = ['#9bbc0f', '#8bac0f', '#306230', '#0f380f']
// Each piece is an 8 x 8 tile, told apart by pattern as on the original hardware.
const TILES: Record<PieceType, string> = {
  I: '3333333330202023322222233022222332222203322222233020202333333333',
  O: '3333333330000003300000033003300330033003300000033000000333333333',
  T: '3333333332222223320000233202202332022023320000233222222333333333',
  S: '3333333331111113313333133131131331311313313333133111111333333333',
  Z: '3333333332222223322222233223322332233223322222233222222333333333',
  J: '3333333331111113311111133110011331100113311111133111111333333333',
  L: '3333333330000003302222033022220330222203302222033000000333333333',
}

const FLASH_MS = 300
let stream = createPieceStream(Math.floor(Math.random() * 2 ** 31) + 1)
let state: TetrisState = createInitialState([stream(), stream()])
let lastDropAt = performance.now()
let flash: { board: TetrisBoard; rows: number[]; until: number } | null = null

function drawTile(context: CanvasRenderingContext2D, x: number, y: number, size: number, type: PieceType): void {
  const tile = TILES[type]
  for (let i = 0; i < 64; i += 1) {
    const left = Math.round((i % 8) * size / 8)
    const top = Math.round(Math.floor(i / 8) * size / 8)
    context.fillStyle = SHADES[Number(tile[i])]!
    context.fillRect(x + left, y + top, Math.round((i % 8 + 1) * size / 8) - left, Math.round((Math.floor(i / 8) + 1) * size / 8) - top)
  }
}

function sizeTo(element: HTMLCanvasElement): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  const width = Math.round(element.clientWidth * dpr)
  const height = Math.round(element.clientHeight * dpr)
  if (element.width !== width || element.height !== height) { element.width = width; element.height = height }
}

function paint(): void {
  sizeTo(canvas)
  sizeTo(nextCanvas)
  const size = Math.floor(Math.min(canvas.width / TETRIS_WIDTH, canvas.height / TETRIS_HEIGHT))
  const left = Math.floor((canvas.width - size * TETRIS_WIDTH) / 2)
  const top = Math.floor((canvas.height - size * TETRIS_HEIGHT) / 2)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = SHADES[3]!
  const wall = Math.max(2, Math.round(size / 8))
  ctx.fillRect(left, top, wall, size * TETRIS_HEIGHT)
  ctx.fillRect(left + size * TETRIS_WIDTH - wall, top, wall, size * TETRIS_HEIGHT)
  ctx.fillRect(left, top + size * TETRIS_HEIGHT - wall, size * TETRIS_WIDTH, wall)

  const board = flash?.board ?? state.board
  board.forEach((row, y) => row.forEach((piece, x) => {
    if (piece) drawTile(ctx, left + x * size, top + y * size, size, piece)
  }))
  if (flash) {
    ctx.fillStyle = SHADES[Math.floor((flash.until - performance.now()) / 75) % 2 ? 3 : 0]!
    for (const row of flash.rows) ctx.fillRect(left, top + row * size, size * TETRIS_WIDTH, size)
  } else if (state.status !== 'over') {
    const ghostY = state.active.y + hardDropDistance(state.board, state.active)
    ctx.strokeStyle = SHADES[2]!
    ctx.lineWidth = Math.max(1, size / 12)
    for (const { x, y } of pieceCells(state.active)) {
      ctx.strokeRect(left + (state.active.x + x) * size + size * 0.2, top + (ghostY + y) * size + size * 0.2, size * 0.6, size * 0.6)
    }
    for (const { x, y } of pieceCells(state.active)) {
      if (state.active.y + y >= 0) drawTile(ctx, left + (state.active.x + x) * size, top + (state.active.y + y) * size, size, state.active.type)
    }
  }

  const cells = pieceCells({ type: state.next, rotation: 0 })
  const xs = cells.map(({ x }) => x)
  const ys = cells.map(({ y }) => y)
  const wide = Math.max(...xs) - Math.min(...xs) + 1
  const tall = Math.max(...ys) - Math.min(...ys) + 1
  const small = Math.floor(Math.min(size, nextCanvas.width / 4.8))
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height)
  for (const { x, y } of cells) {
    drawTile(nextCtx, Math.round((nextCanvas.width - wide * small) / 2) + (x - Math.min(...xs)) * small,
      Math.round((nextCanvas.height - tall * small) / 2) + (y - Math.min(...ys)) * small, small, state.next)
  }
}

function refresh(message?: string): void {
  scoreOutput.textContent = String(state.score)
  linesOutput.textContent = String(state.lines)
  levelOutput.textContent = String(state.level)
  overlay.hidden = state.status === 'playing'
  overlayTitle.textContent = state.status === 'over' ? 'GAME OVER' : 'PAUSED'
  overlayAction.textContent = state.status === 'over' ? 'Again' : 'Resume'
  if (message) status.textContent = message
  paint()
}

function settle(): void {
  const before = state.lines
  const locked = lockPiece(state.board, state.active)
  const rows = locked?.flatMap((row, y) => row.every(Boolean) ? [y] : []) ?? []
  state = settlePiece(state, stream())
  lastDropAt = performance.now()
  if (locked && rows.length) flash = { board: locked, rows, until: performance.now() + FLASH_MS }
  if (state.status === 'over') console.info('[games-tetris] over', { score: state.score, lines: state.lines })
  refresh(state.status === 'over' ? `Game over. Score ${state.score}.` : rows.length ? `${state.lines - before} cleared.` : 'Piece locked.')
}

function act(action: string): void {
  if (action === 'pause') {
    if (state.status === 'over') return
    state = { ...state, status: state.status === 'paused' ? 'playing' : 'paused' }
    lastDropAt = performance.now()
    refresh(state.status === 'paused' ? 'Paused.' : 'Resumed.')
    return
  }
  if (state.status !== 'playing' || flash) return
  let moved: ActivePiece | null = null
  if (action === 'left') moved = movePiece(state.board, state.active, -1, 0)
  else if (action === 'right') moved = movePiece(state.board, state.active, 1, 0)
  else if (action === 'rotate') moved = rotatePiece(state.board, state.active)
  else if (action === 'down') {
    moved = movePiece(state.board, state.active, 0, 1)
    if (!moved) { settle(); return }
    state = { ...state, score: state.score + 1 }
    lastDropAt = performance.now()
  } else if (action === 'hard-drop') {
    const distance = hardDropDistance(state.board, state.active)
    state = { ...state, active: { ...state.active, y: state.active.y + distance }, score: state.score + distance * 2 }
    settle()
    return
  }
  if (moved) { state = { ...state, active: moved }; refresh() }
}

function reset(): void {
  stream = createPieceStream(Math.floor(Math.random() * 2 ** 31) + 1)
  state = createInitialState([stream(), stream()])
  flash = null
  lastDropAt = performance.now()
  refresh('New game.')
  console.info('[games-tetris] new game')
}

function tick(now: number): void {
  if (flash) {
    if (now >= flash.until) { flash = null; lastDropAt = now }
    paint()
  } else if (dialogOpen()) lastDropAt = now
  else if (state.status === 'playing' && now - lastDropAt >= Math.max(80, 800 - (state.level - 1) * 70)) {
    const moved = movePiece(state.board, state.active, 0, 1)
    lastDropAt = now
    if (moved) { state = { ...state, active: moved }; paint() } else settle()
  }
  window.requestAnimationFrame(tick)
}

const KEYS: Record<string, string> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down', ArrowUp: 'rotate', Space: 'hard-drop', KeyZ: 'rotate', KeyX: 'rotate', KeyP: 'pause',
}
window.addEventListener('keydown', (event) => {
  if (dialogOpen() || event.metaKey || event.ctrlKey) return
  if (event.code === 'Space' && event.target instanceof HTMLButtonElement) return
  if (event.code === 'KeyR') { ask(dialog); return }
  const action = KEYS[event.code]
  if (!action) return
  event.preventDefault()
  if (event.repeat && (action === 'hard-drop' || action === 'rotate' || action === 'pause')) return
  act(action)
})

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-action]')) {
  const action = button.dataset.action!
  let delay = 0
  let repeat = 0
  const stop = (): void => { window.clearTimeout(delay); window.clearInterval(repeat) }
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    act(action)
    if (action === 'left' || action === 'right' || action === 'down') {
      delay = window.setTimeout(() => { repeat = window.setInterval(() => act(action), 48) }, 180)
    }
  })
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, stop)
  button.addEventListener('contextmenu', (event) => event.preventDefault())
  // detail is 0 for keyboard and assistive-technology activation.
  button.addEventListener('click', (event) => { if (event.detail === 0) act(action) })
}

$<HTMLButtonElement>('#tetris-restart').addEventListener('click', () => state.status === 'over' ? reset() : ask(dialog))
dialog.addEventListener('close', () => { if (dialog.returnValue === 'restart') reset() })
overlayAction.addEventListener('click', () => state.status === 'over' ? reset() : act('pause'))
document.addEventListener('visibilitychange', () => { if (document.hidden && state.status === 'playing') act('pause') })
new ResizeObserver(paint).observe(canvas)
pauseButton.title = 'Pause'
refresh('Ready.')
window.requestAnimationFrame(tick)
console.info('[games-tetris] ready')
