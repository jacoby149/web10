import { canvasToThumb, registerGalleryAdapter } from '../../shared/gallery'
import '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  isToyMode, spawnParticles, stepParticles, symmetricPoints, waveAmplitude,
  type FlowParticle, type Ripple, type ToyMode,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#toy-canvas')
const status = $<HTMLElement>('#toy-status')
const amount = $<HTMLInputElement>('#toy-amount')
const amountName = $<HTMLElement>('#toy-amount-name')
const paletteButton = $<HTMLButtonElement>('#toy-palette')
const pauseButton = $<HTMLButtonElement>('#toy-pause')
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-toy-mode]')]
const ctx = canvas.getContext('2d')!

const PALETTES = [
  ['#ff5470', '#ffc14d', '#2ad4c9', '#f7f7f2', '#3d8bff'],
  ['#ff3d00', '#ff8a00', '#ffd000', '#fff3b0', '#c4001d'],
  ['#00ffa3', '#00c2ff', '#e8fffa', '#0077ff', '#b6ff00'],
  ['#ffffff', '#c9c9c9', '#8c8c8c', '#ededed', '#5e5e5e'],
]

const requested = new URLSearchParams(location.search).get('mode')
let mode: ToyMode = isToyMode(requested) ? requested : 'kaleidoscope'
let palette = 0
let folds = 8
let speed = 2
let seed = Math.floor(Math.random() * 99999) + 1
let paused = false
let width = 0
let height = 0
let particles: FlowParticle[] = []
let ripples: Ripple[] = []
let time = 0
let hue = 0
let last: [number, number] | null = null
let drawing = false

const colors = (): string[] => PALETTES[palette]!

registerGalleryAdapter({
  label: 'Art Toys',
  captureThumb: () => canvasToThumb(canvas, 256),
  getData: () => ({ mode, palette, folds, speed, seed }),
  loadData: (raw, thumb) => {
    const data = (raw && typeof raw === 'object' ? raw : {}) as { mode?: unknown; palette?: unknown; folds?: unknown; speed?: unknown; seed?: unknown }
    if (typeof data.palette === 'number' && data.palette >= 0 && data.palette < PALETTES.length) palette = data.palette
    if (typeof data.folds === 'number' && data.folds >= 3 && data.folds <= 16) folds = Math.round(data.folds)
    if (typeof data.speed === 'number' && data.speed >= 1 && data.speed <= 6) speed = data.speed
    if (typeof data.seed === 'number' && Number.isFinite(data.seed)) seed = data.seed
    if (typeof data.mode === 'string' && isToyMode(data.mode)) mode = data.mode
    const img = new Image()
    img.onload = () => {
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, width, height)
      const scale = Math.min(width / img.width, height / img.height)
      ctx.drawImage(img, (width - img.width * scale) / 2, (height - img.height * scale) / 2, img.width * scale, img.height * scale)
    }
    img.src = thumb
  },
})

function mirror(x: number, y: number): void {
  const from = symmetricPoints(...(last ?? [x, y]), width / 2, height / 2, folds)
  const to = symmetricPoints(x, y, width / 2, height / 2, folds)
  // Quick strokes thin out, slow ones pool, like ink.
  const pace = last ? Math.hypot(x - last[0], y - last[1]) : 0
  ctx.lineWidth = Math.max(1.5, 9 - pace * 0.35)
  ctx.lineCap = 'round'
  ctx.strokeStyle = colors()[Math.floor(hue / 14) % 5]!
  hue += 1
  to.forEach(([tx, ty], i) => {
    ctx.beginPath()
    ctx.moveTo(...from[i]!)
    ctx.lineTo(tx, ty + 0.01)
    ctx.stroke()
  })
  last = [x, y]
}

/** Opens on a finished figure so the first thing you see is what it does. */
function bloom(): void {
  const reach = Math.min(width, height - 120) * 0.4
  const cy = Math.max(reach + 40, (height - 88) / 2)
  for (let petal = 0; petal < 3; petal += 1) {
    last = null
    for (let step = 0; step <= 70; step += 1) {
      const t = step / 70
      const angle = petal * 0.5 + t * (2.2 + petal * 0.7)
      const r = reach * (0.12 + petal * 0.2 + 0.42 * Math.sin(t * Math.PI))
      mirror(width / 2 + Math.cos(angle) * r, cy + Math.sin(angle) * r)
    }
  }
  last = null
}

function clear(): void {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, width, height)
}

function restart(): void {
  clear()
  time = 0
  last = null
  ripples = [{ x: width / 2, y: height / 2, birth: 0 }]
  particles = spawnParticles(Math.min(900, Math.round(width * height / 900)), width, height, seed)
  if (mode === 'kaleidoscope') bloom()
}

function sync(): void {
  const mirrorMode = mode === 'kaleidoscope'
  amountName.textContent = mirrorMode ? 'Mirrors' : 'Speed'
  amount.min = mirrorMode ? '3' : '1'
  amount.max = mirrorMode ? '16' : '5'
  amount.value = String(mirrorMode ? folds : speed)
  pauseButton.textContent = paused ? 'Play' : 'Pause'
  pauseButton.hidden = mirrorMode
  modeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.toyMode === mode)))
  const [a, b, c, d] = colors()
  paletteButton.style.setProperty('--swatch', `conic-gradient(${a} 25%, ${b} 0 50%, ${c} 0 75%, ${d} 0)`)
  const url = new URL(location.href)
  url.searchParams.set('mode', mode)
  history.replaceState(null, '', url)
}

function frame(): void {
  if (!paused && mode === 'flow') {
    ctx.fillStyle = 'rgb(0 0 0 / 0.035)'
    ctx.fillRect(0, 0, width, height)
    const next = stepParticles(particles, width, height, seed, speed * 0.8)
    ctx.lineWidth = 1.5
    next.forEach((particle, i) => {
      const from = particles[i]!
      if (Math.hypot(particle.x - from.x, particle.y - from.y) > 40) return
      ctx.strokeStyle = colors()[particle.colorIndex % 5]!
      ctx.beginPath()
      ctx.moveTo(from.x, from.y)
      ctx.lineTo(particle.x, particle.y)
      ctx.stroke()
    })
    particles = next
  } else if (!paused && mode === 'waves') {
    time += 0.009 * speed
    clear()
    const step = Math.max(16, Math.min(26, width / 24))
    for (let y = step / 2; y < height; y += step) {
      for (let x = step / 2; x < width; x += step) {
        const lift = waveAmplitude(x, y, time, ripples)
        ctx.fillStyle = colors()[Math.max(0, Math.min(4, Math.floor((lift + 1.6) * 1.55)))]!
        ctx.beginPath()
        ctx.arc(x, y - lift * step * 0.2, Math.max(1, step * (0.2 + lift * 0.13)), 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  window.requestAnimationFrame(frame)
}

function resize(): void {
  if (canvas.clientWidth === width && canvas.clientHeight === height) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  width = canvas.clientWidth
  height = canvas.clientHeight
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  restart()
}

let untouched = true
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  canvas.setPointerCapture(event.pointerId)
  const { offsetX: x, offsetY: y } = event
  if (mode === 'flow') { seed = (seed + 137) % 99999; return }
  drawing = true
  if (mode === 'waves') { ripples = [...ripples.slice(-7), { x, y, birth: time }]; return }
  if (untouched) { clear(); untouched = false }
  last = null
  mirror(x, y)
})
canvas.addEventListener('pointermove', (event) => {
  if (!drawing) return
  if (mode === 'kaleidoscope') mirror(event.offsetX, event.offsetY)
  else if (mode === 'waves' && time - (ripples.at(-1)?.birth ?? 0) > 0.12) ripples = [...ripples.slice(-7), { x: event.offsetX, y: event.offsetY, birth: time }]
})
const stop = (): void => { drawing = false; last = null }
canvas.addEventListener('pointerup', stop)
canvas.addEventListener('pointercancel', stop)

modeButtons.forEach((button) => button.addEventListener('click', () => {
  const next = button.dataset.toyMode
  if (!isToyMode(next)) return
  mode = next
  paused = false
  untouched = true
  restart()
  sync()
}))
amount.addEventListener('input', () => {
  if (mode !== 'kaleidoscope') speed = Number(amount.value)
  else {
    folds = Number(amount.value)
    if (untouched) restart()
  }
})
paletteButton.addEventListener('click', () => {
  palette = (palette + 1) % PALETTES.length
  if (mode === 'kaleidoscope' && untouched) restart()
  sync()
})
pauseButton.addEventListener('click', () => { paused = !paused; sync() })
$('#toy-clear').addEventListener('click', () => {
  if (mode === 'kaleidoscope') { clear(); untouched = false } else restart()
})
$('#toy-export-png').addEventListener('click', () => {
  const link = document.createElement('a')
  link.href = canvas.toDataURL('image/png')
  link.download = `${mode}.png`
  link.click()
  status.textContent = 'Saved.'
})
new ResizeObserver(resize).observe(canvas)
resize()
sync()
window.requestAnimationFrame(frame)
console.info('[art-toys] ready', { mode, seed })
registerShareProvider(() => {
  const modeLabel = mode === 'kaleidoscope' ? 'Kaleidoscope' : mode === 'flow' ? 'Flow Field' : 'Waves'
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('mode', mode)
  return {
    title: `${modeLabel} · Art Toys`,
    description: `Generative ${modeLabel} art made on web10 art.`,
    url: url.href,
    text: `Check out what I made with ${modeLabel} in Art Toys on web10!`,
    liveLabel: modeLabel,
  }
})
