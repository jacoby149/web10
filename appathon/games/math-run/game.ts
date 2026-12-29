import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  SUN_R,
  WORLD_H,
  WORLD_W,
  createInitialState,
  startOrJump,
  stepMathRun,
  type GridBlock,
  type MathRunState,
} from './engine'

const canvas = document.querySelector<HTMLCanvasElement>('#math-canvas')!
const ctx = canvas.getContext('2d')!
const scoreEl = document.querySelector<HTMLElement>('#math-score')!
const streakEl = document.querySelector<HTMLElement>('#math-streak')!
const bestEl = document.querySelector<HTMLElement>('#math-best')!
const livesEl = document.querySelector<HTMLElement>('#math-lives')!
const tableSelect = document.querySelector<HTMLSelectElement>('#table-focus')!
const overlay = document.querySelector<HTMLElement>('#math-overlay')!
const overlayTitle = document.querySelector<HTMLElement>('#math-overlay-title')!
const overlaySub = document.querySelector<HTMLElement>('#math-overlay-sub')!
const startBtn = document.querySelector<HTMLButtonElement>('#math-start-btn')!
const soundBtn = document.querySelector<HTMLButtonElement>('#math-sound')!
const pauseBtn = document.querySelector<HTMLButtonElement>('#math-pause')!
const restartBtn = document.querySelector<HTMLButtonElement>('#math-restart')!
const restartDialog = document.querySelector<HTMLDialogElement>('#math-restart-dialog')!

const params = new URLSearchParams(location.search)
const tableParam = Number(params.get('table'))
const initialTable = Number.isInteger(tableParam) && tableParam >= 2 && tableParam <= 12 ? tableParam : null
const bestKey = (table: number | null): string => (table === null ? 'mix' : `${table}x`)
const bestByMode = new Map<string, number>()

let soundEnabled = true
let audioCtx: AudioContext | null = null
let state: MathRunState = createInitialState({ focusTable: initialTable })

registerShareProvider(() => {
  const tableLabel = state.focusTable !== null ? `${state.focusTable}× table` : 'Mixed tables'
  const url = new URL(location.pathname, location.origin)
  if (state.focusTable !== null) url.searchParams.set('table', String(state.focusTable))
  const hasScore = state.score > 0
  return {
    title: hasScore ? `${state.score.toLocaleString()} pts · Math Run (${tableLabel})` : `Math Run (${tableLabel})`,
    description: hasScore
      ? `Best streak ${state.bestStreak}× · ${state.blocksVisited} grids cleared (${tableLabel})`
      : `Run across tiled multiplication rectangles (${tableLabel}).`,
    url: url.href,
    text: hasScore
      ? `Scored ${state.score.toLocaleString()} with a ${state.bestStreak}× streak in Math Run (${tableLabel}) on web10!`
      : `Practicing ${tableLabel} in Math Run on web10 games!`,
    liveLabel: hasScore ? 'My run' : undefined,
  }
})

function playChime(freq: number, dur = 0.12, type: OscillatorType = 'triangle', vol = 0.06): void {
  if (!soundEnabled) return
  try {
    if (!audioCtx) audioCtx = new AudioContext()
    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime)
    gain.gain.setValueAtTime(vol, audioCtx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur)
    osc.connect(gain)
    gain.connect(audioCtx.destination)
    osc.start()
    osc.stop(audioCtx.currentTime + dur)
  } catch {
    // Optional audio.
  }
}

function syncUrl(): void {
  const url = new URL(location.href)
  url.searchParams.delete('mode')
  if (state.focusTable !== null) url.searchParams.set('table', String(state.focusTable))
  else url.searchParams.delete('table')
  history.replaceState(null, '', url)
}

function syncHud(): void {
  scoreEl.textContent = String(state.score)
  streakEl.textContent = `${state.streak}x`
  bestEl.textContent = String(state.bestScore)
  livesEl.textContent = String(state.lives)
  tableSelect.value = state.focusTable === null ? 'mix' : String(state.focusTable)
  soundBtn.setAttribute('aria-pressed', String(soundEnabled))

  if (state.phase === 'title') {
    overlay.hidden = false
    overlayTitle.textContent = 'MATH RUN'
    overlaySub.textContent = 'Jump from grid to grid where rows × columns equals the product.'
    startBtn.textContent = 'Play'
  } else if (state.phase === 'paused') {
    overlay.hidden = false
    overlayTitle.textContent = 'PAUSED'
    overlaySub.textContent = 'Press P or Resume when ready.'
    startBtn.textContent = 'Resume'
  } else if (state.phase === 'over') {
    overlay.hidden = false
    overlayTitle.textContent = 'RUN COMPLETE'
    overlaySub.textContent = `Score ${state.score} · Best streak ${state.bestStreak}x · ${state.blocksVisited} grids cleared`
    startBtn.textContent = 'Play again'
  } else {
    overlay.hidden = true
  }
}

function restart(nextTable?: number | null): void {
  const prevKey = bestKey(state.focusTable)
  if (state.bestScore > (bestByMode.get(prevKey) ?? 0)) {
    bestByMode.set(prevKey, state.bestScore)
  }
  const targetTable = nextTable !== undefined ? nextTable : state.focusTable
  state = createInitialState({
    focusTable: targetTable,
    bestScore: bestByMode.get(bestKey(targetTable)) ?? 0,
    seed: Math.floor(Math.random() * 999999),
  })
  syncUrl()
  syncHud()
}

function drawBackground(): void {
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_H)
  sky.addColorStop(0, '#0f172a')
  sky.addColorStop(0.62, '#172554')
  sky.addColorStop(1, '#090f1d')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WORLD_W, WORLD_H)

  // Blueprint graph-paper grid scrolling smoothly
  const step = 48
  const off = -((state.scrollX * 0.25) % step)
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.11)'
  ctx.lineWidth = 1
  for (let x = off; x < WORLD_W; x += step) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD_H); ctx.stroke()
  }
  for (let y = 0; y < WORLD_H; y += step) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD_W, y); ctx.stroke()
  }
}

function drawTerracottaGrid(b: GridBlock): void {
  const x = Math.round(b.x)
  const y = Math.round(b.y)
  const baseFill = '#b8684b'
  const glowFill = '#df9170'
  const borderCol = '#f1bfa8'

  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)'
  ctx.fillRect(x + 6, y + 8, b.w, b.h)

  // Block background
  ctx.fillStyle = baseFill
  ctx.fillRect(x, y, b.w, b.h)

  // Draw individual R × C beveled unit squares (inspired by mathrun.png!)
  const cellW = b.w / b.cols
  const cellH = b.h / b.rows
  let idx = 0
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.cols; c++) {
      idx++
      const cx = x + c * cellW
      const cy = y + r * cellH
      const lit = idx <= b.litCount
      const grad = ctx.createRadialGradient(
        cx + cellW * 0.5, cy + cellH * 0.5, 2,
        cx + cellW * 0.5, cy + cellH * 0.5, cellW * 0.75,
      )
      grad.addColorStop(0, lit ? '#f6c29d' : glowFill)
      grad.addColorStop(1, lit ? '#d98a5f' : '#9c5238')
      ctx.fillStyle = grad
      ctx.fillRect(cx + 1, cy + 1, cellW - 2, cellH - 2)
    }
  }

  // Left-wall height (R) and top-edge width (C) labels in electric sky blue (mathrun.png signature!)
  ctx.fillStyle = '#38bdf8'
  ctx.font = '700 22px "Fredoka Variable", sans-serif'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(b.rows), x - 12, y + b.h / 2)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.fillText(String(b.cols), x + b.w / 2, y - 8)

  // Outer bevel frame
  ctx.strokeStyle = borderCol
  ctx.lineWidth = 3
  ctx.strokeRect(x + 1, y + 1, b.w - 2, b.h - 2)

  // Big bold product stamped right on the rectangle (mathrun.png!)
  ctx.fillStyle = '#0b1d4d'
  ctx.font = '700 34px "Fredoka Variable", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(b.product), x + b.w / 2, y + b.h / 2 + 1)
}

function drawSunRunner(): void {
  const x = Math.round(state.playerX)
  const y = Math.round(state.playerY)
  const spin = state.animTime * (2.6 + Math.min(3, state.streak * 0.25))

  ctx.save()
  ctx.translate(x, y)

  // Radiant sun aura
  const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, SUN_R * 2.2)
  aura.addColorStop(0, 'rgba(254, 240, 138, 0.72)')
  aura.addColorStop(0.5, 'rgba(251, 146, 60, 0.34)')
  aura.addColorStop(1, 'rgba(251, 146, 60, 0)')
  ctx.fillStyle = aura
  ctx.beginPath()
  ctx.arc(0, 0, SUN_R * 2.2, 0, Math.PI * 2)
  ctx.fill()

  // Spinning solar rays (mathrun.png signature!)
  ctx.save()
  ctx.rotate(spin)
  ctx.fillStyle = '#fde047'
  for (let i = 0; i < 10; i++) {
    ctx.rotate((Math.PI * 2) / 10)
    ctx.beginPath()
    ctx.moveTo(SUN_R - 4, -5)
    ctx.lineTo(SUN_R + 13, 0)
    ctx.lineTo(SUN_R - 4, 5)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()

  // Warm sun core
  const core = ctx.createRadialGradient(-5, -6, 4, 0, 0, SUN_R)
  core.addColorStop(0, '#fef9c3')
  core.addColorStop(0.6, '#fbbf24')
  core.addColorStop(1, '#f97316')
  ctx.fillStyle = core
  ctx.beginPath()
  ctx.arc(0, 0, SUN_R - 2, 0, Math.PI * 2)
  ctx.fill()

  // Playful eyes
  ctx.fillStyle = '#0f172a'
  ctx.fillRect(-7, -5, 4, 5)
  ctx.fillRect(5, -5, 4, 5)
  ctx.restore()
}

function drawSparks(): void {
  for (const s of state.sparks) {
    ctx.globalAlpha = Math.max(0, s.life / s.maxLife)
    ctx.fillStyle = s.color
    ctx.fillRect(Math.round(s.x), Math.round(s.y), s.size, s.size)
  }
  ctx.globalAlpha = 1
}

function render(): void {
  ctx.save()
  if (state.shakeTimer > 0) {
    ctx.translate((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 8)
  }
  drawBackground()
  for (const b of state.blocks) drawTerracottaGrid(b)
  drawSunRunner()
  drawSparks()
  ctx.restore()
}

let lastTime = performance.now()
function loop(now: number): void {
  const dt = (now - lastTime) / 1000
  lastTime = now

  if (!dialogOpen()) {
    const ev = stepMathRun(state, dt)
    if (ev.jumped) playChime(440, 0.08, 'triangle', 0.04)
    if (ev.steppedBlock) playChime(523 + Math.min(240, state.streak * 22), 0.1, 'triangle', 0.05)
    if (ev.fell) playChime(170, 0.22, 'sawtooth', 0.06)
    if (ev.steppedBlock || ev.fell) syncHud()
  }

  render()
  requestAnimationFrame(loop)
}

window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault()
    if (state.phase === 'over') restart()
    else if (state.phase === 'paused') { state.phase = 'playing'; syncHud() }
    else { startOrJump(state); syncHud() }
  } else if (e.code === 'KeyP') {
    if (state.phase === 'playing') state.phase = 'paused'
    else if (state.phase === 'paused') state.phase = 'playing'
    syncHud()
  }
})

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  if (state.phase === 'over') { restart(); return }
  startOrJump(state)
  syncHud()
})

startBtn.addEventListener('click', () => {
  if (state.phase === 'over') restart()
  else if (state.phase === 'paused') { state.phase = 'playing'; syncHud() }
  else { startOrJump(state); syncHud() }
})

tableSelect.addEventListener('change', () => {
  const val = tableSelect.value
  restart(val === 'mix' ? null : Number(val))
})

soundBtn.addEventListener('click', () => {
  soundEnabled = !soundEnabled
  syncHud()
})

pauseBtn.addEventListener('click', () => {
  if (state.phase === 'playing') state.phase = 'paused'
  else if (state.phase === 'paused') state.phase = 'playing'
  syncHud()
})

restartBtn.addEventListener('click', () => {
  if (state.phase === 'title') return
  ask(restartDialog)
})

restartDialog.addEventListener('close', () => {
  if (restartDialog.returnValue === 'restart') restart()
})

syncUrl()
syncHud()
render()
requestAnimationFrame(loop)
