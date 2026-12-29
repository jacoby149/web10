import { dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  BASE_SIZE,
  BLOCK_H,
  canRestart,
  createStackState,
  dropSlab,
  stepStack,
} from './engine'
import { isMuted, playMiss, playPlace, setMuted } from './sound'

const BEST_KEY = 'web10-games:best:stack'
const MUTE_KEY = 'web10-games:mute:stack'
const LOGICAL_W = 440
const LOGICAL_H = 660

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!
const frame = $<HTMLElement>('#stack-frame')
const canvas = $<HTMLCanvasElement>('#stack-canvas')
const ctx = canvas.getContext('2d')!
const scoreEl = $<HTMLElement>('#stack-score')
const bestEl = $<HTMLElement>('#stack-best')
const streakEl = $<HTMLElement>('#stack-streak')
const promptEl = $<HTMLElement>('#stack-prompt')
const resultEl = $<HTMLElement>('#stack-result')
const kickerEl = $<HTMLElement>('#stack-kicker')
const finalEl = $<HTMLElement>('#stack-final')
const cardBestEl = $<HTMLElement>('#stack-card-best')
const retryBtn = $<HTMLButtonElement>('#stack-retry')
const muteBtn = $<HTMLButtonElement>('#stack-mute')
const statusEl = $<HTMLElement>('#stack-status')

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

function readBest(): number {
  try {
    const val = Number(localStorage.getItem(BEST_KEY) ?? '0')
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0
  } catch { return 0 }
}

function saveBest(val: number): void {
  try { localStorage.setItem(BEST_KEY, String(val)) } catch { /* private mode */ }
}

function readMute(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

let state = createStackState(readBest(), 26)
let runStartBest = state.best

registerShareProvider(() => {
  const s = state.score
  const best = Math.max(state.best, s)
  return {
    title: s > 0 ? `Height ${s} · Stack` : best > 0 ? `Best ${best} · Stack` : 'Stack',
    description: s > 0 ? `Tower height ${s}${state.streak >= 2 ? ` · Perfect ×${state.streak}` : ''} · Best ${best}` : 'Minimalist isometric one-tap tower builder.',
    url: location.href,
    text: s > 0
      ? `Stacked a tower ${s} high in Stack on web10! (Best: ${best})`
      : best > 0
        ? `My best tower in Stack is ${best}. Can you top it?`
        : 'Playing Stack on web10 games!',
    liveLabel: state.phase !== 'ready' ? 'My tower' : undefined,
  }
})
let lastAt = performance.now()
let popTimer: number | null = null

setMuted(readMute())
syncMuteUi()
syncHud()

function syncMuteUi(): void {
  const m = isMuted()
  muteBtn.setAttribute('aria-pressed', String(m))
  muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound')
  muteBtn.title = m ? 'Unmute sound' : 'Mute sound'
  muteBtn.innerHTML = m
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9.5 9.5 0 0 1 0 14"/></svg>'
}

function syncHud(): void {
  scoreEl.textContent = String(state.score)
  bestEl.textContent = String(state.best)
  promptEl.hidden = state.phase !== 'ready'
  resultEl.hidden = state.phase !== 'dead'
  if (state.phase === 'playing' && state.streak >= 2) {
    streakEl.hidden = false
    streakEl.textContent = `Perfect ×${state.streak}`
  } else {
    streakEl.hidden = true
  }
  if (state.phase === 'dead') {
    finalEl.textContent = String(state.score)
    cardBestEl.textContent = String(state.best)
    const beat = state.score > runStartBest && state.score > 0
    kickerEl.textContent = beat ? 'New best!' : 'Tower topped'
    kickerEl.classList.toggle('is-best', beat)
  }
}

function popScore(): void {
  if (reducedMotion) return
  scoreEl.classList.remove('pop')
  void scoreEl.offsetWidth
  scoreEl.classList.add('pop')
  if (popTimer !== null) window.clearTimeout(popTimer)
  popTimer = window.setTimeout(() => scoreEl.classList.remove('pop'), 110)
}

function restartAndStart(): void {
  saveBest(state.best)
  runStartBest = state.best
  state = createStackState(state.best, (state.hueBase + 58) % 360)
  dropSlab(state)
  syncHud()
  statusEl.textContent = 'New tower started'
  console.info('[games-stack] new round', { best: state.best })
}

function handleTap(): void {
  if (dialogOpen()) return
  if (state.phase === 'dead') {
    if (canRestart(state)) restartAndStart()
    return
  }
  const res = dropSlab(state)
  if (res.action === 'started') {
    syncHud()
    statusEl.textContent = 'Tower started'
  } else if (res.action === 'perfect' || res.action === 'landed') {
    saveBest(state.best)
    playPlace(res.streak)
    popScore()
    syncHud()
    statusEl.textContent = res.action === 'perfect'
      ? `Perfect! Height ${res.score}, streak ${res.streak}${res.grew ? ', slab grew' : ''}`
      : `Height ${res.score}`
  } else if (res.action === 'missed') {
    saveBest(state.best)
    playMiss()
    syncHud()
    statusEl.textContent = `Missed at height ${res.score}. Tap or press Space to stack again.`
  }
}

function resizeCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = LOGICAL_W * dpr
  canvas.height = LOGICAL_H * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
resizeCanvas()
window.addEventListener('resize', resizeCanvas)

frame.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('button')) return
  e.preventDefault()
  canvas.focus({ preventScroll: true })
  handleTap()
})

retryBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  canvas.focus({ preventScroll: true })
  restartAndStart()
})

muteBtn.addEventListener('click', () => {
  const next = !isMuted()
  setMuted(next)
  try { localStorage.setItem(MUTE_KEY, next ? '1' : '0') } catch { /* private mode */ }
  syncMuteUi()
})

window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault()
    if (!e.repeat) handleTap()
  }
})

// Classic crisp 2:1 isometric projection
const ISO_X = 0.866
const ISO_Z = 0.5

function project(x: number, z: number, y: number, zoom: number, camY: number): [number, number] {
  const originX = LOGICAL_W / 2
  const originY = LOGICAL_H * 0.63
  const sx = originX + (x - z) * ISO_X * 1.48 * zoom
  const sy = originY + ((x + z) * ISO_Z * 1.48 - (y - camY) * 1.42) * zoom
  return [sx, sy]
}

function drawBox(
  x: number, z: number, w: number, d: number, yBase: number, height: number,
  hue: number, zoom: number, camY: number, alpha = 1,
): void {
  const hw = w / 2
  const hd = d / 2
  const topY = yBase + height

  const t0 = project(x - hw, z - hd, topY, zoom, camY)
  const t1 = project(x + hw, z - hd, topY, zoom, camY)
  const t2 = project(x + hw, z + hd, topY, zoom, camY)
  const t3 = project(x - hw, z + hd, topY, zoom, camY)

  const b1 = project(x + hw, z - hd, yBase, zoom, camY)
  const b2 = project(x + hw, z + hd, yBase, zoom, camY)
  const b3 = project(x - hw, z + hd, yBase, zoom, camY)

  ctx.save()
  ctx.globalAlpha = alpha

  // Left-front face (z+)
  ctx.fillStyle = `hsl(${hue}, 52%, 52%)`
  ctx.beginPath()
  ctx.moveTo(t3[0], t3[1])
  ctx.lineTo(t2[0], t2[1])
  ctx.lineTo(b2[0], b2[1])
  ctx.lineTo(b3[0], b3[1])
  ctx.closePath()
  ctx.fill()

  // Right-front face (x+)
  ctx.fillStyle = `hsl(${hue}, 48%, 38%)`
  ctx.beginPath()
  ctx.moveTo(t2[0], t2[1])
  ctx.lineTo(t1[0], t1[1])
  ctx.lineTo(b1[0], b1[1])
  ctx.lineTo(b2[0], b2[1])
  ctx.closePath()
  ctx.fill()

  // Top face
  ctx.fillStyle = `hsl(${hue}, 64%, 72%)`
  ctx.beginPath()
  ctx.moveTo(t0[0], t0[1])
  ctx.lineTo(t1[0], t1[1])
  ctx.lineTo(t2[0], t2[1])
  ctx.lineTo(t3[0], t3[1])
  ctx.closePath()
  ctx.fill()

  // Crisp subtle edge highlight
  ctx.strokeStyle = `hsla(${hue}, 70%, 92%, 0.45)`
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(t3[0], t3[1])
  ctx.lineTo(t2[0], t2[1])
  ctx.lineTo(t1[0], t1[1])
  ctx.stroke()

  ctx.restore()
}

function render(): void {
  const topHue = state.stack[state.stack.length - 1]?.hue ?? state.hueBase
  const bg = ctx.createLinearGradient(0, 0, 0, LOGICAL_H)
  bg.addColorStop(0, `hsl(${(topHue + 205) % 360}, 34%, 32%)`)
  bg.addColorStop(0.55, `hsl(${(topHue + 225) % 360}, 30%, 54%)`)
  bg.addColorStop(1, `hsl(${(topHue + 12) % 360}, 58%, 82%)`)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H)

  ctx.save()
  if (state.shakeTime > 0 && !reducedMotion) {
    const s = 5 * (state.shakeTime / 0.25)
    ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2)
  }

  const camY = state.cameraLevel * BLOCK_H
  const zoom = state.zoom

  // Tall pedestal beneath level 0
  drawBox(0, 0, BASE_SIZE, BASE_SIZE, -BLOCK_H * 14, BLOCK_H * 14, state.hueBase, zoom, camY)

  // Render visible tower slabs bottom-to-top
  for (const slab of state.stack) {
    if (slab.level === 0) continue
    const yBase = (slab.level - 1) * BLOCK_H
    drawBox(slab.x, slab.z, slab.w, slab.d, yBase, BLOCK_H, slab.hue, zoom, camY)

    // Personal best ribbon notch
    if (runStartBest > 0 && slab.level === runStartBest) {
      const p = project(slab.x + slab.w / 2, slab.z + slab.d / 2, yBase + BLOCK_H / 2, zoom, camY)
      ctx.save()
      ctx.fillStyle = '#ffe58f'
      ctx.beginPath()
      ctx.arc(p[0], p[1], 4.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = '700 10px "Bricolage Grotesque Variable", sans-serif'
      ctx.fillStyle = '#fff9df'
      ctx.fillText(`PB ${runStartBest}`, p[0] + 10, p[1] + 3)
      ctx.restore()
    }
  }

  // Perfect snap ripples
  for (const r of state.ripples) {
    const t = r.life / r.maxLife
    const pad = t * 20
    const y = r.level * BLOCK_H
    const hw = r.w / 2 + pad
    const hd = r.d / 2 + pad
    const p0 = project(r.x - hw, r.z - hd, y, zoom, camY)
    const p1 = project(r.x + hw, r.z - hd, y, zoom, camY)
    const p2 = project(r.x + hw, r.z + hd, y, zoom, camY)
    const p3 = project(r.x - hw, r.z + hd, y, zoom, camY)
    ctx.save()
    ctx.globalAlpha = Math.max(0, (1 - t) * 0.9)
    ctx.strokeStyle = '#fffbe6'
    ctx.lineWidth = Math.max(1, (1 - t) * 4)
    ctx.beginPath()
    ctx.moveTo(p0[0], p0[1])
    ctx.lineTo(p1[0], p1[1])
    ctx.lineTo(p2[0], p2[1])
    ctx.lineTo(p3[0], p3[1])
    ctx.closePath()
    ctx.stroke()
    ctx.restore()
  }

  // Current moving slab
  if (state.moving) {
    const m = state.moving
    const yBase = (state.stack.length - 1) * BLOCK_H
    drawBox(m.x, m.z, m.w, m.d, yBase, BLOCK_H, m.hue, zoom, camY)
  }

  // Tumbling sliced debris
  for (const d of state.debris) {
    const alpha = Math.max(0, 1 - d.life / d.maxLife)
    drawBox(d.x, d.z, d.w, d.d, d.y, BLOCK_H, d.hue, zoom, camY, alpha)
  }

  ctx.restore()
}

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastAt) / 1000))
  lastAt = now
  if (!dialogOpen()) stepStack(state, dt)
  render()
  requestAnimationFrame(tick)
}

render()
requestAnimationFrame(tick)
