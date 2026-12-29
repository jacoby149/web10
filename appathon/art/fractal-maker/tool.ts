import { canvasToThumb, registerGalleryAdapter } from '../../shared/gallery'
import { dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  PRESETS, buildFractalLevels, centerPoints, dist, findPointIndex, fitZoomFor, levelColor, parseFractalData,
  pinchTransform, screenToWorld, splitRuns, wheelZoomFactor, worldToScreen, zoomAtPivot,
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
  zoomBadge.textContent = `${zoom >= 100 ? zoom.toExponential(1) : zoom < 1 ? zoom.toFixed(2) : zoom.toFixed(1)}×`
  const levels = freeze && frozenLevels.length ? frozenLevels : currentLevels
  levelBadge.textContent = mode === 'design' ? `${points.length} pts` : freeze ? `Frozen · ${levels.length} lv` : `Depth ${levels.length}`
}

let hoveredPointIndex = -1
let hoverScreenPt: Pt | null = null

function drawGrid(view: { width: number; height: number; margin: number }): void {
  let worldStep = 40
  while (worldStep * zoom < 24) worldStep *= 2
  while (worldStep * zoom > 96) worldStep /= 2
  const topLeft = screenToWorld({ x: 0, y: 0 }, pan, zoom, view)
  const bottomRight = screenToWorld({ x: view.width, y: view.height }, pan, zoom, view)
  const startX = Math.floor(topLeft.x / worldStep) * worldStep
  const startY = Math.floor(topLeft.y / worldStep) * worldStep

  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgb(147 197 253 / 0.14)'
  ctx.beginPath()
  for (let wx = startX; wx <= bottomRight.x; wx += worldStep) {
    const sx = worldToScreen({ x: wx, y: 0 }, pan, zoom, view).x
    ctx.moveTo(sx, 0)
    ctx.lineTo(sx, view.height)
  }
  for (let wy = startY; wy <= bottomRight.y; wy += worldStep) {
    const sy = worldToScreen({ x: 0, y: wy }, pan, zoom, view).y
    ctx.moveTo(0, sy)
    ctx.lineTo(view.width, sy)
  }
  ctx.stroke()

  const origin = worldToScreen({ x: 0, y: 0 }, pan, zoom, view)
  ctx.strokeStyle = 'rgb(255 102 153 / 0.35)'
  ctx.beginPath()
  ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, view.height)
  ctx.moveTo(0, origin.y); ctx.lineTo(view.width, origin.y)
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
    if (points.length && hoverScreenPt && dragPointIndex === -1 && activePointers.size === 0 && hoveredPointIndex === -1) {
      const last = worldToScreen(points[points.length - 1]!, pan, zoom, view)
      ctx.save()
      ctx.setLineDash([5, 6])
      ctx.strokeStyle = 'rgb(255 170 68 / 0.45)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(last.x, last.y)
      ctx.lineTo(hoverScreenPt.x, hoverScreenPt.y)
      ctx.stroke()
      ctx.restore()
    }
    if (points.length) {
      drawPolyline(points, levelColor(2, palette), view, 3, 5)
      points.forEach((p, idx) => {
        const s = worldToScreen(p, pan, zoom, view)
        const isEnd = idx === 0 || idx === points.length - 1
        const isActive = idx === hoveredPointIndex || idx === dragPointIndex
        if (isEnd || isActive) {
          ctx.beginPath()
          ctx.arc(s.x, s.y, isActive ? 11 : 8.5, 0, Math.PI * 2)
          ctx.strokeStyle = isActive ? '#ffaa44' : idx === 0 ? '#34d399' : '#f472b6'
          ctx.lineWidth = isActive ? 2.5 : 1.75
          ctx.stroke()
        }
      })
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
  const next = zoomAtPivot(pan, zoom, factor, pivot, view)
  pan = next.pan
  zoom = next.zoom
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
  hoveredPointIndex = -1
  hoverScreenPt = null
  dragPointIndex = -1
  activePointers.clear()
  canvas.classList.remove('is-dragging', 'is-hover-point')
  if (next === 'build') resetView()
  else {
    const fitted = fitZoomFor(points, 1, viewport())
    pan = fitted.pan
    zoom = fitted.zoom
  }
  syncUrl()
  draw()
  console.info('[art-fractal-maker] mode', { mode, points: points.length })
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
const activePointers = new Map<number, Pt>()
let dragPointIndex = -1
let primaryDownId: number | null = null
let primaryDownPt: Pt | null = null
let primaryMoved = false
let multiTouchUsed = false
let lastTouchTap: { time: number; pt: Pt } | null = null
let lastTouchZoomAt = 0

function localPt(event: PointerEvent | MouseEvent | WheelEvent): Pt {
  const rect = canvas.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function pointHitRadius(pointerType: string): number {
  return pointerType === 'touch' ? 24 : 14
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) return
  if (event.pointerType === 'mouse' && event.button === 1) event.preventDefault()

  const pt = localPt(event)
  activePointers.set(event.pointerId, pt)
  try { canvas.setPointerCapture(event.pointerId) } catch { /* synthetic pointers may not allow capture */ }

  if (activePointers.size === 1) {
    primaryDownId = event.pointerId
    primaryDownPt = pt
    primaryMoved = false
    multiTouchUsed = false
    if (mode === 'design' && event.button !== 1) {
      const hit = findPointIndex(points, pt, pan, zoom, viewport(), pointHitRadius(event.pointerType))
      if (hit !== -1) {
        dragPointIndex = hit
        canvas.classList.add('is-dragging')
        draw()
        return
      }
    }
    canvas.classList.add('is-dragging')
  } else {
    // Entering multi-touch pinch: cancel any single-point drag or pending point add.
    multiTouchUsed = true
    dragPointIndex = -1
    canvas.classList.add('is-dragging')
  }
})

canvas.addEventListener('pointermove', (event) => {
  const pt = localPt(event)
  if (!activePointers.has(event.pointerId)) {
    if (mode === 'design' && event.pointerType === 'mouse') {
      hoverScreenPt = pt
      const nextHover = findPointIndex(points, pt, pan, zoom, viewport(), pointHitRadius(event.pointerType))
      if (nextHover !== hoveredPointIndex) {
        hoveredPointIndex = nextHover
        canvas.classList.toggle('is-hover-point', hoveredPointIndex !== -1)
      }
      draw()
    }
    return
  }

  const prev = activePointers.get(event.pointerId)!
  activePointers.set(event.pointerId, pt)

  if (activePointers.size >= 2) {
    const entries = [...activePointers.entries()]
    const [otherId, otherPt] = entries[0]![0] === event.pointerId ? entries[1]! : entries[0]!
    void otherId
    const next = pinchTransform(prev, otherPt, pt, otherPt, pan, zoom, viewport())
    pan = next.pan
    zoom = next.zoom
    draw()
    return
  }

  if (primaryDownPt && event.pointerId === primaryDownId && dist(primaryDownPt, pt) > 6) {
    primaryMoved = true
  }

  if (mode === 'design' && dragPointIndex !== -1) {
    const worldPt = screenToWorld(pt, pan, zoom, viewport())
    points = points.map((p, idx) => (idx === dragPointIndex ? worldPt : p))
    draw()
    return
  }

  pan = { x: pan.x + (pt.x - prev.x) / zoom, y: pan.y + (pt.y - prev.y) / zoom }
  draw()
})

function finishPointer(event: PointerEvent): void {
  const pt = localPt(event)
  const wasPrimaryTap = event.type === 'pointerup' && event.pointerId === primaryDownId && !primaryMoved && !multiTouchUsed
  const wasDraggingPoint = dragPointIndex !== -1
  activePointers.delete(event.pointerId)

  if (wasPrimaryTap && !wasDraggingPoint) {
    if (mode === 'design' && event.button !== 1) {
      points = [...points, screenToWorld(pt, pan, zoom, viewport())]
      draw()
      statusEl.textContent = `Added point ${points.length}.`
    } else if (mode === 'build' && event.pointerType === 'touch') {
      const now = Date.now()
      if (lastTouchTap && now - lastTouchTap.time < 300 && dist(lastTouchTap.pt, pt) < 28) {
        lastTouchTap = null
        lastTouchZoomAt = now
        zoomBy(2, pt)
      } else {
        lastTouchTap = { time: now, pt }
      }
    }
  }

  if (activePointers.size === 0) {
    dragPointIndex = -1
    primaryDownId = null
    primaryDownPt = null
    primaryMoved = false
    multiTouchUsed = false
    canvas.classList.remove('is-dragging')
    if (mode === 'design') draw()
  } else if (activePointers.size === 1) {
    const [remainingId, remainingPt] = activePointers.entries().next().value!
    primaryDownId = remainingId
    primaryDownPt = remainingPt
  }
}

canvas.addEventListener('pointerup', finishPointer)
canvas.addEventListener('pointercancel', finishPointer)
canvas.addEventListener('pointerleave', (event) => {
  if (event.pointerType === 'mouse' && activePointers.size === 0) {
    hoveredPointIndex = -1
    hoverScreenPt = null
    canvas.classList.remove('is-hover-point')
    if (mode === 'design') draw()
  }
})

canvas.addEventListener('dblclick', (event) => {
  if (mode !== 'build') return
  if (Date.now() - lastTouchZoomAt < 500) return
  event.preventDefault()
  zoomBy(event.shiftKey ? 0.5 : 2, localPt(event))
})

canvas.addEventListener('contextmenu', (event) => {
  if (mode !== 'design') return
  const idx = findPointIndex(points, localPt(event), pan, zoom, viewport(), pointHitRadius('mouse'))
  if (idx === -1) return
  event.preventDefault()
  points = points.filter((_, i) => i !== idx)
  hoveredPointIndex = -1
  canvas.classList.remove('is-hover-point')
  draw()
  statusEl.textContent = `Removed point ${idx + 1}.`
})

canvas.addEventListener('wheel', (event) => {
  event.preventDefault()
  const factor = wheelZoomFactor(event.deltaY, event.deltaMode, event.ctrlKey, viewport().height)
  zoomBy(factor, localPt(event))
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
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) return
  const isButton = event.target instanceof HTMLButtonElement
  const key = event.key.toLowerCase()
  const panStep = (event.shiftKey ? 120 : 48) / zoom
  if (key === 'b') setMode(mode === 'build' ? 'design' : 'build')
  else if (key === 'f') toggleFreeze()
  else if (key === 'r' || key === '0') { resetView(); draw() }
  else if (key === 'i' || key === '+' || key === '=') zoomBy(1.22)
  else if (key === 'o' || key === '-' || key === '_') zoomBy(1 / 1.22)
  else if (key === 'w' || key === 'arrowup') { event.preventDefault(); pan = { ...pan, y: pan.y + panStep }; draw() }
  else if (key === 's' || key === 'arrowdown') { event.preventDefault(); pan = { ...pan, y: pan.y - panStep }; draw() }
  else if (key === 'a' || key === 'arrowleft') { event.preventDefault(); pan = { ...pan, x: pan.x + panStep }; draw() }
  else if (key === 'd' || key === 'arrowright') { event.preventDefault(); pan = { ...pan, x: pan.x - panStep }; draw() }
  else if (mode === 'design' && ((key === ' ' && !isButton) || key === 'backspace' || key === 'delete')) {
    event.preventDefault()
    points = points.slice(0, -1)
    draw()
  } else if (mode === 'design' && key === 'enter' && !isButton) {
    event.preventDefault()
    setMode('build')
  } else if (event.key >= '1' && event.key <= '8') {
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
registerShareProvider(() => {
  const presetName = PRESETS.find((p) => p.id === presetSelect.value)?.name ?? presetSelect.value
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('preset', presetSelect.value)
  url.searchParams.set('sides', String(sides))
  url.searchParams.set('palette', palette)
  return {
    title: `${presetName} · Fractal Maker`,
    description: `${sides}-sided recursive fractal · ${palette} palette.`,
    url: url.href,
    text: `Made this ${presetName} fractal (${sides}-sided, ${palette}) in Fractal Maker on web10!`,
    liveLabel: 'Live fractal',
  }
})
