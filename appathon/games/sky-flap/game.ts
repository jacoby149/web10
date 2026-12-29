import { dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  BIRD_VISUAL_R,
  BIRD_X,
  FIXED_DT,
  GROUND_H,
  PIPE_CAP_H,
  PIPE_W,
  PLAY_H,
  WORLD_H,
  WORLD_W,
  canRestart,
  createSkyFlapState,
  flap,
  resetRound,
  skyStage,
  stepSkyFlap,
} from './engine'
import { isMuted, playBest, playFlap, playHit, playScore, setMuted } from './sound'

const BEST_KEY = 'web10-games:best:sky-flap'
const MUTE_KEY = 'web10-games:mute:sky-flap'

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!
const frame = $<HTMLElement>('#sky-flap-frame')
const canvas = $<HTMLCanvasElement>('#sky-flap-canvas')
const ctx = canvas.getContext('2d')!
const scoreEl = $<HTMLElement>('#sky-flap-score')
const bestEl = $<HTMLElement>('#sky-flap-best')
const liveEl = $<HTMLElement>('#sky-flap-live')
const promptEl = $<HTMLElement>('#sky-flap-prompt')
const resultEl = $<HTMLElement>('#sky-flap-result')
const kickerEl = $<HTMLElement>('#sky-flap-kicker')
const finalEl = $<HTMLElement>('#sky-flap-final')
const cardBestEl = $<HTMLElement>('#sky-flap-card-best')
const retryBtn = $<HTMLButtonElement>('#sky-flap-retry')
const muteBtn = $<HTMLButtonElement>('#sky-flap-mute')
const statusEl = $<HTMLElement>('#sky-flap-status')

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

function readNumber(key: string): number {
  try {
    const val = Number(localStorage.getItem(key) ?? '0')
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0
  } catch { return 0 }
}

function saveNumber(key: string, val: number): void {
  try { localStorage.setItem(key, String(val)) } catch { /* private mode */ }
}

function readMute(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
  maxLife: number
  color: string
}

const particles: Particle[] = []
let state = createSkyFlapState(readNumber(BEST_KEY))
let runStartBest = state.best

registerShareProvider(() => {
  const s = state.score
  const best = Math.max(state.best, s)
  return {
    title: s > 0 ? `${s} · Sky Flap` : best > 0 ? `Best ${best} · Sky Flap` : 'Sky Flap',
    description: s > 0 ? `Cleared ${s} pillar${s === 1 ? '' : 's'} · Best ${best}` : 'One-tap arcade flight through painted sky pillars.',
    url: location.href,
    text: s > 0
      ? `Flew past ${s} pillar${s === 1 ? '' : 's'} in Sky Flap on web10! (Best: ${best})`
      : best > 0
        ? `My best in Sky Flap is ${best}. Can you beat it?`
        : 'Playing Sky Flap on web10 games!',
    liveLabel: state.phase !== 'ready' ? 'My flight' : undefined,
  }
})
let acc = 0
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

function spawnFeathers(x: number, y: number, count: number, color = '#fff7df'): void {
  if (reducedMotion) return
  for (let i = 0; i < count; i += 1) {
    const angle = Math.PI * 0.65 + (Math.random() - 0.5) * 1.4
    const spd = 40 + Math.random() * 110
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      r: 3 + Math.random() * 3.5,
      life: 0,
      maxLife: 0.35 + Math.random() * 0.25,
      color,
    })
  }
}

function spawnCelebration(x: number, y: number): void {
  if (reducedMotion) return
  const palette = ['#ffe066', '#ff8c42', '#70e1c4', '#ffffff']
  for (let i = 0; i < 18; i += 1) {
    const angle = (Math.PI * 2 * i) / 18 + Math.random() * 0.25
    const spd = 85 + Math.random() * 145
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd - 35,
      r: 3 + Math.random() * 3,
      life: 0,
      maxLife: 0.55 + Math.random() * 0.3,
      color: palette[i % palette.length]!,
    })
  }
}

function syncHud(): void {
  scoreEl.textContent = String(state.score)
  bestEl.textContent = String(state.best)
  liveEl.textContent = String(state.score)
  liveEl.hidden = state.phase !== 'playing'
  promptEl.hidden = state.phase !== 'ready'
  resultEl.hidden = state.phase !== 'dead'
  if (state.phase === 'dead') {
    finalEl.textContent = String(state.score)
    cardBestEl.textContent = String(state.best)
    const beat = state.score > runStartBest && state.score > 0
    kickerEl.textContent = beat ? 'New best!' : 'Run over'
    kickerEl.classList.toggle('is-best', beat)
  }
}

function popScore(): void {
  if (reducedMotion) return
  liveEl.classList.remove('pop')
  void liveEl.offsetWidth
  liveEl.classList.add('pop')
  if (popTimer !== null) window.clearTimeout(popTimer)
  popTimer = window.setTimeout(() => { liveEl.classList.remove('pop') }, 120)
}

function doRestart(autoFlap = false): void {
  saveNumber(BEST_KEY, state.best)
  runStartBest = state.best
  state = resetRound(state)
  particles.length = 0
  if (autoFlap) {
    flap(state)
    playFlap()
    spawnFeathers(BIRD_X - 8, state.birdY + 6, 5)
  }
  statusEl.textContent = autoFlap ? 'Flight started' : 'Ready to fly'
  syncHud()
  console.info('[games-sky-flap] round reset', { autoFlap, best: state.best })
}

function handleAction(): void {
  if (dialogOpen()) return
  if (state.phase === 'dead') {
    if (canRestart(state)) doRestart(true)
    return
  }
  if (flap(state)) {
    playFlap()
    spawnFeathers(BIRD_X - 8, state.birdY + 6, 5)
    syncHud()
  }
}

function resizeCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = WORLD_W * dpr
  canvas.height = WORLD_H * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
resizeCanvas()
window.addEventListener('resize', resizeCanvas)

frame.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('button')) return
  e.preventDefault()
  canvas.focus({ preventScroll: true })
  handleAction()
})

retryBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  canvas.focus({ preventScroll: true })
  doRestart(true)
})

muteBtn.addEventListener('click', () => {
  const next = !isMuted()
  setMuted(next)
  try { localStorage.setItem(MUTE_KEY, next ? '1' : '0') } catch { /* private mode */ }
  syncMuteUi()
})

window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault()
    if (!e.repeat) handleAction()
  } else if (e.code === 'KeyR' && state.phase === 'dead') {
    e.preventDefault()
    doRestart(false)
  }
})

// Sky palettes: breezy morning → golden sunset → starlight dusk
const PALETTES = [
  { top: '#2b86cc', mid: '#6ec3f0', low: '#d5f2ff', hillA: '#7cc49b', hillB: '#4f9f74', cloud: '#fffef9', star: 0 },
  { top: '#d95d54', mid: '#f29f67', low: '#ffe5ad', hillA: '#9f6e62', hillB: '#6d4b52', cloud: '#fff0d8', star: 0.15 },
  { top: '#182449', mid: '#2c4278', low: '#596ea6', hillA: '#28395e', hillB: '#1c2946', cloud: '#a3b3d6', star: 0.9 },
] as const

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function lerpColor(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  return `rgb(${Math.round(ar + (br - ar) * t)}, ${Math.round(ag + (bg - ag) * t)}, ${Math.round(ab + (bb - ab) * t)})`
}

function drawRoundedRect(x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, rr)
}

function drawCloud(x: number, y: number, scale: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, 18 * scale, 0, Math.PI * 2)
  ctx.arc(x + 17 * scale, y - 7 * scale, 22 * scale, 0, Math.PI * 2)
  ctx.arc(x + 38 * scale, y - 1 * scale, 17 * scale, 0, Math.PI * 2)
  ctx.arc(x + 18 * scale, y + 6 * scale, 18 * scale, 0, Math.PI * 2)
  ctx.fill()
}

/** Weathered stone spire: stacked courses ending in a broken edge at the gap. */
function drawPipe(x: number, gapY: number, gapH: number): void {
  const topH = gapY - gapH / 2
  const botY = gapY + gapH / 2
  const edge = [0, 5, 2, 7, 1, 4, 0]

  const drawSegment = (gapEdge: number, farEdge: number): void => {
    if (gapEdge === farEdge) return
    const away = Math.sign(farEdge - gapEdge)
    const step = PIPE_W / (edge.length - 1)
    const shape = new Path2D()
    shape.moveTo(x, farEdge)
    edge.forEach((bite, i) => shape.lineTo(x + i * step, gapEdge + away * bite))
    shape.lineTo(x + PIPE_W, farEdge)

    const grad = ctx.createLinearGradient(x, 0, x + PIPE_W, 0)
    grad.addColorStop(0, '#a59fbd')
    grad.addColorStop(0.45, '#8a83a5')
    grad.addColorStop(1, '#5f587d')
    ctx.fillStyle = grad
    ctx.fill(shape)

    ctx.save()
    ctx.clip(shape)
    ctx.strokeStyle = 'rgba(48, 42, 74, 0.42)'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let row = 1; row * PIPE_CAP_H < Math.abs(farEdge - gapEdge); row++) {
      const y = gapEdge + away * row * PIPE_CAP_H
      const joint = x + PIPE_W * (row % 2 ? 0.36 : 0.68)
      ctx.moveTo(x, y)
      ctx.lineTo(x + PIPE_W, y)
      ctx.moveTo(joint, y)
      ctx.lineTo(joint, y + away * PIPE_CAP_H)
    }
    ctx.stroke()
    ctx.restore()

    ctx.strokeStyle = '#342e50'
    ctx.lineWidth = 2.5
    ctx.stroke(shape)
  }

  drawSegment(topH, 0)
  drawSegment(botY, PLAY_H)
}

function drawBird(x: number, y: number, angle: number, wingTimer: number, flapPulse: number, dead: boolean): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)

  // Soft tail feathers
  ctx.fillStyle = '#4a2a9c'
  ctx.beginPath()
  ctx.moveTo(-14, 0)
  ctx.lineTo(-24, -7)
  ctx.lineTo(-21, 0)
  ctx.lineTo(-25, 6)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = '#2c221e'
  ctx.lineWidth = 2.2
  ctx.stroke()

  // Body
  const bodyGrad = ctx.createRadialGradient(-4, -6, 3, 0, 0, BIRD_VISUAL_R + 4)
  bodyGrad.addColorStop(0, '#d9c2ff')
  bodyGrad.addColorStop(0.65, '#8f63ee')
  bodyGrad.addColorStop(1, '#5a35b4')
  ctx.fillStyle = bodyGrad
  ctx.beginPath()
  ctx.ellipse(0, 0, BIRD_VISUAL_R + 2, BIRD_VISUAL_R - 1, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#2c221e'
  ctx.lineWidth = 2.5
  ctx.stroke()

  // Belly cream patch
  ctx.fillStyle = '#fff5d1'
  ctx.beginPath()
  ctx.ellipse(3, 7, 10, 6.5, -0.1, 0, Math.PI * 2)
  ctx.fill()

  // Wing
  const wingFlap = dead ? 0.5 : Math.sin(wingTimer * 18) * 0.35 - flapPulse * 0.75
  ctx.save()
  ctx.translate(-3, 2)
  ctx.rotate(wingFlap)
  ctx.fillStyle = '#fff2c2'
  ctx.beginPath()
  ctx.ellipse(-4, 0, 9.5, 6, 0.15, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#2c221e'
  ctx.lineWidth = 2.1
  ctx.stroke()
  ctx.restore()

  // Eye
  ctx.fillStyle = '#fffdf7'
  ctx.beginPath()
  ctx.arc(8, -5, 5.8, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#2c221e'
  ctx.lineWidth = 2
  ctx.stroke()
  if (dead) {
    ctx.strokeStyle = '#2c221e'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(6, -7)
    ctx.lineTo(10, -3)
    ctx.moveTo(10, -7)
    ctx.lineTo(6, -3)
    ctx.stroke()
  } else {
    ctx.fillStyle = '#1b2024'
    ctx.beginPath()
    ctx.arc(9.8, -5, 2.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(10.6, -6, 1, 0, Math.PI * 2)
    ctx.fill()
  }

  // Beak
  ctx.fillStyle = '#f25532'
  ctx.beginPath()
  ctx.moveTo(13, -1)
  ctx.lineTo(23, 2)
  ctx.lineTo(13, 6)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = '#2c221e'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.restore()
}

function render(): void {
  const { index, progress } = skyStage(state.score)
  const pA = PALETTES[index]!
  const pB = PALETTES[(index + 1) % PALETTES.length]!
  const blend = progress > 0.72 ? (progress - 0.72) / 0.28 : 0

  ctx.save()
  if (state.shakeTime > 0 && !reducedMotion) {
    const s = state.shakeAmp * (state.shakeTime / 0.28)
    ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2)
  }

  // Sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, PLAY_H)
  sky.addColorStop(0, lerpColor(pA.top, pB.top, blend))
  sky.addColorStop(0.55, lerpColor(pA.mid, pB.mid, blend))
  sky.addColorStop(1, lerpColor(pA.low, pB.low, blend))
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, WORLD_W, PLAY_H)

  // Stars at dusk
  const starAlpha = pA.star + (pB.star - pA.star) * blend
  if (starAlpha > 0.05) {
    ctx.fillStyle = `rgba(255, 250, 224, ${starAlpha})`
    for (let i = 0; i < 28; i += 1) {
      const sx = ((i * 73 + 21) % WORLD_W)
      const sy = ((i * 47 + 15) % (PLAY_H * 0.56))
      const sr = (i % 3 === 0 ? 1.8 : 1.1)
      ctx.beginPath()
      ctx.arc(sx, sy, sr, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Sun / moon disk
  ctx.fillStyle = starAlpha > 0.45 ? 'rgba(255,248,214,0.92)' : 'rgba(255,246,196,0.88)'
  ctx.beginPath()
  ctx.arc(312, 92, 32, 0, Math.PI * 2)
  ctx.fill()

  // Parallax clouds
  const cloudColor = lerpColor(pA.cloud, pB.cloud, blend)
  const cloudOff = (state.scrollX * 0.14) % (WORLD_W + 140)
  ctx.globalAlpha = 0.84
  drawCloud(((70 - cloudOff + WORLD_W + 140) % (WORLD_W + 140)) - 50, 118, 0.92, cloudColor)
  drawCloud(((260 - cloudOff + WORLD_W + 140) % (WORLD_W + 140)) - 50, 185, 0.72, cloudColor)
  drawCloud(((380 - cloudOff + WORLD_W + 140) % (WORLD_W + 140)) - 50, 96, 0.65, cloudColor)
  ctx.globalAlpha = 1

  // Distant hills
  const hillA = lerpColor(pA.hillA, pB.hillA, blend)
  const hillB = lerpColor(pA.hillB, pB.hillB, blend)
  const hOffA = (state.scrollX * 0.22) % 240
  ctx.fillStyle = hillA
  for (let x = -hOffA - 40; x < WORLD_W + 240; x += 240) {
    ctx.beginPath()
    ctx.moveTo(x, PLAY_H)
    ctx.quadraticCurveTo(x + 120, PLAY_H - 110, x + 240, PLAY_H)
    ctx.fill()
  }
  const hOffB = (state.scrollX * 0.36) % 160
  ctx.fillStyle = hillB
  for (let x = -hOffB - 30; x < WORLD_W + 160; x += 160) {
    ctx.beginPath()
    ctx.moveTo(x, PLAY_H)
    ctx.quadraticCurveTo(x + 80, PLAY_H - 64, x + 160, PLAY_H)
    ctx.fill()
  }

  // Pipes + Personal Best banner
  for (const pipe of state.pipes) {
    drawPipe(pipe.x, pipe.gapY, pipe.gapH)
    if (runStartBest > 0 && pipe.id === runStartBest + 1) {
      const mx = pipe.x + PIPE_W / 2
      ctx.save()
      ctx.strokeStyle = '#ffe066'
      ctx.lineWidth = 2.5
      ctx.setLineDash([7, 6])
      ctx.beginPath()
      ctx.moveTo(mx, 0)
      ctx.lineTo(mx, PLAY_H)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#ffe066'
      drawRoundedRect(mx - 24, pipe.gapY - 12, 48, 24, 12)
      ctx.fill()
      ctx.fillStyle = '#3b2c06'
      ctx.font = '700 11px "Fredoka Variable", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(`PB ${runStartBest}`, mx, pipe.gapY + 0.5)
      ctx.restore()
    }
  }

  // Ground strip
  ctx.fillStyle = '#d9bf82'
  ctx.fillRect(0, PLAY_H, WORLD_W, GROUND_H)
  ctx.fillStyle = '#c2a467'
  ctx.fillRect(0, PLAY_H + 22, WORLD_W, GROUND_H - 22)

  // Grass top + scrolling diagonal tufts
  ctx.fillStyle = '#6ec355'
  ctx.fillRect(0, PLAY_H, WORLD_W, 18)
  ctx.fillStyle = '#4da140'
  const gOff = state.scrollX % 36
  for (let x = -gOff; x < WORLD_W + 36; x += 36) {
    ctx.beginPath()
    ctx.moveTo(x, PLAY_H + 18)
    ctx.lineTo(x + 12, PLAY_H)
    ctx.lineTo(x + 24, PLAY_H)
    ctx.lineTo(x + 12, PLAY_H + 18)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#254a2a'
  ctx.fillRect(0, PLAY_H, WORLD_W, 3)

  // Particles
  for (const pt of particles) {
    const a = 1 - pt.life / pt.maxLife
    ctx.globalAlpha = Math.max(0, a)
    ctx.fillStyle = pt.color
    ctx.beginPath()
    ctx.arc(pt.x, pt.y, pt.r * a, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  drawBird(BIRD_X, state.birdY, state.birdAngle, state.wingTimer, state.flapPulse, state.phase === 'dead')

  // Crash flash
  if (state.flashAlpha > 0 && !reducedMotion) {
    ctx.fillStyle = `rgba(255,252,240,${state.flashAlpha})`
    ctx.fillRect(0, 0, WORLD_W, WORLD_H)
  }

  ctx.restore()
}

function tick(now: number): void {
  const frameDt = Math.min(0.05, Math.max(0, (now - lastAt) / 1000))
  lastAt = now
  if (!dialogOpen()) {
    acc += frameDt
    while (acc >= FIXED_DT) {
      acc -= FIXED_DT
      const events = stepSkyFlap(state, FIXED_DT)
      if (events.scored) {
        playScore(state.score)
        popScore()
        syncHud()
        statusEl.textContent = `Score ${state.score}`
      }
      if (events.beatBest) {
        playBest()
        spawnCelebration(BIRD_X + 12, state.birdY)
        saveNumber(BEST_KEY, state.best)
        statusEl.textContent = `New best ${state.score}`
      }
      if (events.hit) {
        playHit()
        saveNumber(BEST_KEY, state.best)
        syncHud()
        statusEl.textContent = `Crashed with score ${state.score}. Tap or press Space to fly again.`
      }
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i]!
        p.life += FIXED_DT
        p.x += p.vx * FIXED_DT
        p.y += p.vy * FIXED_DT
        p.vy += 260 * FIXED_DT
        if (p.life >= p.maxLife) particles.splice(i, 1)
      }
    }
  }
  render()
  requestAnimationFrame(tick)
}

render()
requestAnimationFrame(tick)
