import { canvasToThumb, registerGalleryAdapter } from '../../shared/gallery'
import { dialogOpen } from '../../shared/play'
import {
  PRESETS, buildFractalLevels, centerPoints, fitZoomFor, levelColor, parseFractalData, screenToWorld, splitRuns,
  worldToScreen,
  type FractalMode, type FractalPalette, type Pt,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#fractal-canvas')
const ctx = canvas.getContext('2d')!
const modeBuildBtn = $<HTMLButtonElement>('#fm-mode-build')
const modeDesignBtn = $<HTMLButtonElement>('#fm-mode-design')
const presetSelect = $<HTMLSelectElement>('#fm-preset')
const sidesSelect = $<HTMLSelectElement>('#fm-sides')
const paletteSelect = $<HTMLSelectElement>('#fm-palette')
const buildTools = $<HTMLElement>('#fm-build-tools')
const designTools = $<HTMLElement>('#fm-design-tools')
const freezeBtn = $<HTMLButtonElement>('#fm-freeze')
const levelBadge = $<HTMLElement>('#fm-level-badge')
const zoomBadge = $<HTMLElement>('#fm-zoom-badge')
const statusEl = $<HTMLElement>('#fm-status')

const params = new URLSearchParams(location.search)
const initialPresetId = params.get('preset') ?? 'twist'
const initialPreset = PRESETS.find((p) => p.id === initialPresetId) ?? PRESETS[0]!

let mode: FractalMode = params.get('mode') === 'design' ? 'design' : 'build'
let palette: FractalPalette = (['classic', 'ocean', 'ember', 'mono'].includes(params.get('palette') ?? '') ? params.get('palette') : 'classic') as FractalPalette
let sides = Math.max(1, Math.min(8, Number(params.get('sides')) || initialPreset.sides))
let points: Pt[] = centerPoints(initialPreset.points)
let pan: Pt = { x: 0, y: 0 }
let zoom = 1
let freeze = false
let frozenLevels: Pt[][] = []
let currentLevels: Pt[][] = []

for (const preset of PRESETS) {
  const opt = document.createElement('option')
  opt.value = preset.id
  opt.textContent = preset.name
  presetSelect.append(opt)
}
presetSelect.value = initialPreset.id
sidesSelect.value = String(sides)
paletteSelect.value = palette

function viewport() {
  return { width: Math.max(1, canvas.clientWidth), height: Math.max(1, canvas.clientHeight), margin: 80 }
}

function syncUrl(): void {
  const url = new URL(location.href)
  url.searchParams.set('mode', mode)
  url.searchParams.set('sides', String(sides))
  url.searchParams.set('palette', palette)
  history.replaceState(null, '', url)
}

function resetView(): void {
  const fitted = fitZoomFor(points, sides, viewport())
  pan = fitted.pan
  zoom = fitted.zoom
  freeze = false
  frozenLevels = []
}

function syncControls(): void {
  document.body.dataset.mode = mode
  modeBuildBtn.setAttribute('aria-pressed', String(mode === 'build'))
  modeDesignBtn.setAttribute('aria-pressed', String(mode === 'design'))
  buildTools.hidden = mode !== 'build'
  designTools.hidden = mode !== 'design'
  freezeBtn.setAttribute('aria-pressed', String(freeze))
  sidesSelect.value = String(sides)
  paletteSelect.value = palette
  zoomBadge.textContent = `${zoom >= 100 ? zoom.toExponential(1) : zoom.toFixed(1)}×`
  const levels = freeze && frozenLevels.length ? frozenLevels : currentLevels
  levelBadge.textContent = mode === 'design' ? `${points.length} pts` : freeze ? `Frozen · ${levels.length} lv` : `Depth ${levels.length}`
}

function drawGrid(view: { width: number; height: number }): void {
  const step = 32
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgb(147 197 253 / 0.14)'
  ctx.beginPath()
  for (let x = (view.width / 2) % step; x < view.width; x += step) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, view.height)
  }
  for (let y = (view.height / 2) % step; y < view.height; y += step) {
    ctx.moveTo(0, y)
    ctx.lineTo(view.width, y)
  }
  ctx.stroke()
  ctx.strokeStyle = 'rgb(255 102 153 / 0.35)'
  ctx.beginPath()
  ctx.moveTo(view.width / 2, 0); ctx.lineTo(view.width / 2, view.height)
  ctx.moveTo(0, view.height / 2); ctx.lineTo(view.width, view.height / 2)
  ctx.stroke()
}

function drawPolyline(pts: Pt[], color: string, view: { width: number; height: number; margin: number }, lineWidth: number, dotRadius: number): void {
  const runs = splitRuns(pts)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = lineWidth
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const run of runs) {
    if (!run.length) continue
    ctx.beginPath()
    run.forEach((p, idx) => {
      const s = worldToScreen(p, pan, zoom, view)
      if (idx === 0) ctx.moveTo(s.x, s.y)
      else ctx.lineTo(s.x, s.y)
    })
    ctx.stroke()
    if (dotRadius > 0) {
      for (const p of run) {
        const s = worldToScreen(p, pan, zoom, view)
        if (s.x < -8 || s.x > view.width + 8 || s.y < -8 || s.y > view.height + 8) continue
        ctx.beginPath()
        ctx.arc(s.x, s.y, dotRadius, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
}

function draw(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const view = viewport()
  const w = Math.round(view.width * dpr)
  const h = Math.round(view.height * dpr)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#111333'
  ctx.fillRect(0, 0, view.width, view.height)

  if (mode === 'design') {
    drawGrid(view)
    if (points.length) {
      drawPolyline(points, levelColor(2, palette), view, 3, 5)
    }
    syncControls()
    return
  }

  if (freeze && frozenLevels.length) {
    currentLevels = frozenLevels
  } else {
    currentLevels = buildFractalLevels(points, sides, pan, zoom, view, 8, 3400)
  }

  currentLevels.forEach((levelPts, level) => {
    const color = levelColor(level, palette)
    const width = Math.max(0.9, 2.3 - level * 0.22)
    const dot = levelPts.length <= 1200 ? Math.max(1.1, 2.4 - level * 0.22) : 0
    drawPolyline(levelPts, color, view, width, dot)
  })
  syncControls()
}

function loadPreset(id: string): void {
  const preset = PRESETS.find((p) => p.id === id)
  if (!preset) return
  points = centerPoints(preset.points)
  sides = preset.sides
  mode = 'build'
  resetView()
  syncUrl()
  draw()
  statusEl.textContent = `Loaded ${preset.name}.`
}

function zoomBy(factor: number, screenCenter?: Pt): void {
  const view = viewport()
  const pivot = screenCenter ?? { x: view.width / 2, y: view.height / 2 }
  const before = screenToWorld(pivot, pan, zoom, view)
  zoom = Math.max(0.05, Math.min(1e7, zoom * factor))
  const after = screenToWorld(pivot, pan, zoom, view)
  pan = { x: pan.x + (after.x - before.x), y: pan.y + (after.y - before.y) }
  draw()
}

function toggleFreeze(): void {
  if (mode !== 'build') return
  freeze = !freeze
  frozenLevels = freeze ? currentLevels.map((lv) => lv.map((p) => ({ ...p }))) : []
  draw()
  statusEl.textContent = freeze ? 'Frozen. Zoom out to see the full structure.' : 'Unfrozen.'
}

function setMode(next: FractalMode): void {
  if (next === 'build' && points.length < 2) {
    statusEl.textContent = 'Place at least two points first.'
    return
  }
  mode = next
  if (next === 'build') resetView()
  else {
    const fitted = fitZoomFor(points, 1, viewport())
    pan = fitted.pan
    zoom = fitted.zoom
  }
  syncUrl()
  draw()
}

registerGalleryAdapter({
  label: 'Fractal Maker',
  captureThumb: () => canvasToThumb(canvas, 256, '#111333'),
  getData: () => ({ points, sides, palette, pan, zoom }),
  loadData: (raw) => {
    const parsed = parseFractalData(raw)
    if (!parsed) return
    points = parsed.points
    sides = parsed.sides
    palette = parsed.palette
    mode = 'build'
    freeze = false
    frozenLevels = []
    if (parsed.pan && parsed.zoom) { pan = parsed.pan; zoom = parsed.zoom } else resetView()
    syncUrl()
    draw()
  },
})

// ── Interactions ──
let drag: { id: number; lastX: number; lastY: number } | null = null
canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return
  if (mode === 'design') {
    const rect = canvas.getBoundingClientRect()
    points = [...points, screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top }, pan, zoom, viewport())]
    draw()
    return
  }
  drag = { id: event.pointerId, lastX: event.clientX, lastY: event.clientY }
  canvas.setPointerCapture(event.pointerId)
})
canvas.addEventListener('pointermove', (event) => {
  if (!drag || drag.id !== event.pointerId) return
  const dx = event.clientX - drag.lastX
  const dy = event.clientY - drag.lastY
  pan = { x: pan.x + dx / zoom, y: pan.y + dy / zoom }
  drag.lastX = event.clientX
  drag.lastY = event.clientY
  draw()
})
for (const type of ['pointerup', 'pointercancel'] as const) {
  canvas.addEventListener(type, () => { drag = null })
}
canvas.addEventListener('wheel', (event) => {
  event.preventDefault()
  const rect = canvas.getBoundingClientRect()
  zoomBy(event.deltaY < 0 ? 1.18 : 1 / 1.18, { x: event.clientX - rect.left, y: event.clientY - rect.top })
}, { passive: false })

modeBuildBtn.addEventListener('click', () => setMode('build'))
modeDesignBtn.addEventListener('click', () => setMode('design'))
presetSelect.addEventListener('change', () => loadPreset(presetSelect.value))
sidesSelect.addEventListener('change', () => {
  sides = Number(sidesSelect.value)
  freeze = false
  frozenLevels = []
  syncUrl()
  draw()
})
paletteSelect.addEventListener('change', () => {
  palette = paletteSelect.value as FractalPalette
  syncUrl()
  draw()
})
$('#fm-zoom-in').addEventListener('click', () => zoomBy(1.35))
$('#fm-zoom-out').addEventListener('click', () => zoomBy(1 / 1.35))
freezeBtn.addEventListener('click', toggleFreeze)
$('#fm-reset').addEventListener('click', () => { resetView(); draw() })
$('#fm-undo').addEventListener('click', () => { points = points.slice(0, -1); draw() })
$('#fm-clear').addEventListener('click', () => { points = []; draw() })
$('#fm-build-now').addEventListener('click', () => setMode('build'))
$('#fm-export').addEventListener('click', () => {
  draw()
  const link = document.createElement('a')
  link.href = canvas.toDataURL('image/png')
  link.download = `fractal-${presetSelect.value}.png`
  link.click()
  statusEl.textContent = 'Wallpaper saved.'
})

window.addEventListener('keydown', (event) => {
  if (dialogOpen() || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
  const key = event.key.toLowerCase()
  if (key === 'b') setMode(mode === 'build' ? 'design' : 'build')
  else if (key === 'f') toggleFreeze()
  else if (key === 'r') { resetView(); draw() }
  else if (key === 'i') zoomBy(1.22)
  else if (key === 'o') zoomBy(1 / 1.22)
  else if (key === 'w') { pan = { ...pan, y: pan.y + 42 / zoom }; draw() }
  else if (key === 's') { pan = { ...pan, y: pan.y - 42 / zoom }; draw() }
  else if (key === 'a') { pan = { ...pan, x: pan.x + 42 / zoom }; draw() }
  else if (key === 'd') { pan = { ...pan, x: pan.x - 42 / zoom }; draw() }
  else if (key === ' ' && mode === 'design') { event.preventDefault(); points = points.slice(0, -1); draw() }
  else if (event.key >= '1' && event.key <= '8') {
    sides = Number(event.key)
    freeze = false
    frozenLevels = []
    syncUrl()
    draw()
  }
})

new ResizeObserver(draw).observe(canvas)
resetView()
draw()
console.info('[art-fractal-maker] ready', { preset: initialPreset.id, sides, mode })
