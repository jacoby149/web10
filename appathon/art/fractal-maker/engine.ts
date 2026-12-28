/** Pure geometry & recursion port of jacoby149/Fractal-Maker. */

export interface Pt { x: number; y: number }

export type FractalPalette = 'classic' | 'ocean' | 'ember' | 'mono'
export type FractalMode = 'build' | 'design'

export interface FractalPreset {
  id: string
  name: string
  sides: number
  /** Coordinates in the original 900x600 design space (converted cleanly on load). */
  points: readonly Pt[]
}

export interface Viewport {
  width: number
  height: number
  margin: number
}

/** Exact original generator shapes recovered from jacoby149/Fractal-Maker/saves/. */
export const PRESETS: readonly FractalPreset[] = [
  { id: 'twist', name: 'Twist', sides: 1, points: [{ x: 220, y: 430 }, { x: 390, y: 270 }, { x: 520, y: 390 }, { x: 690, y: 230 }] },
  { id: 'snowflake', name: 'Snowflake', sides: 3, points: [{ x: 150, y: 340 }, { x: 350, y: 340 }, { x: 450, y: 150 }, { x: 550, y: 340 }, { x: 750, y: 340 }] },
  { id: 'koch', name: 'Koch', sides: 1, points: [{ x: 125, y: 390 }, { x: 325, y: 390 }, { x: 425, y: 190 }, { x: 525, y: 390 }, { x: 725, y: 390 }] },
  { id: 'spectrum', name: 'Spectrum', sides: 1, points: [{ x: 250, y: 460 }, { x: 450, y: 340 }, { x: 450, y: 230 }, { x: 650, y: 130 }] },
  { id: 'vertspiral', name: 'Vert Spiral', sides: 1, points: [{ x: 320, y: 470 }, { x: 520, y: 300 }, { x: 320, y: 140 }] },
  { id: 'zigzag', name: 'Zigzag', sides: 1, points: [{ x: 225, y: 360 }, { x: 355, y: 240 }, { x: 495, y: 440 }, { x: 645, y: 310 }] },
  { id: 'distortedtwist', name: 'Distorted', sides: 1, points: [{ x: 260, y: 420 }, { x: 480, y: 280 }, { x: 310, y: 150 }] },
  { id: 'fourthwallpaper', name: 'Wave', sides: 1, points: [{ x: 140, y: 360 }, { x: 290, y: 220 }, { x: 450, y: 360 }, { x: 610, y: 220 }, { x: 760, y: 360 }] },
]

export const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y)
export const ang = (a: Pt, b: Pt): number => Math.atan2(b.y - a.y, b.x - a.x)

export function scaleImage(points: readonly Pt[], scale: number): Pt[] {
  return points.map((p) => ({ x: p.x * scale, y: p.y * scale }))
}

export function translateImage(points: readonly Pt[], position: Pt): Pt[] {
  if (!points.length) return []
  const dx = position.x - points[0]!.x
  const dy = position.y - points[0]!.y
  return points.map((p) => ({ x: p.x + dx, y: p.y + dy }))
}

export function rotateImage(points: readonly Pt[], angle: number): Pt[] {
  if (points.length < 2) return points.map((p) => ({ ...p }))
  const ref = points[0]!
  const offset = ang(ref, points[points.length - 1]!)
  return points.map((p) => {
    const theta = ang(ref, p)
    const d = dist(ref, p)
    return {
      x: ref.x + d * Math.cos(theta + angle - offset),
      y: ref.y + d * Math.sin(theta + angle - offset),
    }
  })
}

/** Builds the base polygon with `sides` copies of the generator arranged edge-to-edge. */
export function buildBasePoints(points: readonly Pt[], sides: number): Pt[] {
  if (points.length < 2) return points.map((p) => ({ ...p }))
  const safeSides = Math.max(1, Math.min(8, Math.round(sides)))
  const base = points.map((p) => ({ ...p }))
  const step = (Math.PI * 2) / safeSides
  for (let side = 1; side < safeSides; side += 1) {
    const pos = base[base.length - 1]!
    const rot = rotateImage(points, side * step)
    const moved = translateImage(rot, pos)
    base.pop()
    base.push(...moved)
  }
  return base
}

/** Normalizes any preset or saved generator points into world coords centered around (0, 0). */
export function centerPoints(points: readonly Pt[], targetSpan = 380): Pt[] {
  if (!points.length) return []
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const span = Math.max(1, maxX - minX, maxY - minY)
  const scale = targetSpan / span
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return points.map((p) => ({ x: (p.x - cx) * scale, y: (p.y - cy) * scale }))
}

export function worldToScreen(p: Pt, pan: Pt, zoom: number, view: Viewport): Pt {
  return {
    x: (p.x + pan.x) * zoom + view.width / 2,
    y: (p.y + pan.y) * zoom + view.height / 2,
  }
}

export function screenToWorld(p: Pt, pan: Pt, zoom: number, view: Viewport): Pt {
  return {
    x: (p.x - view.width / 2) / zoom - pan.x,
    y: (p.y - view.height / 2) / zoom - pan.y,
  }
}

export function segmentInView(a: Pt, b: Pt, view: Viewport): boolean {
  const minX = -view.margin
  const maxX = view.width + view.margin
  const minY = -view.margin
  const maxY = view.height + view.margin
  const segMinX = Math.min(a.x, b.x)
  const segMaxX = Math.max(a.x, b.x)
  const segMinY = Math.min(a.y, b.y)
  const segMaxY = Math.max(a.y, b.y)
  return segMaxX >= minX && segMinX <= maxX && segMaxY >= minY && segMinY <= maxY
}

/** One recursion step, matching Fractal-Maker's `makeFractalPointLv`, with safe culling. */
export function subdivideLevel(
  current: readonly Pt[],
  generator: readonly Pt[],
  pan: Pt,
  zoom: number,
  view: Viewport,
  maxSegments = 3600,
): Pt[] | null {
  if (current.length < 2 || generator.length < 2) return null
  const imageLen = dist(generator[0]!, generator[generator.length - 1]!)
  if (imageLen < 1e-6) return null
  const pieces = generator.length - 1
  const out: Pt[] = []

  // For deep zoom, keep only contiguous runs of visible segments (up to maxSegments).
  const visible: Array<{ a: Pt; b: Pt }> = []
  for (let i = 0; i < current.length - 1; i += 1) {
    const a = current[i]!
    const b = current[i + 1]!
    const sa = worldToScreen(a, pan, zoom, view)
    const sb = worldToScreen(b, pan, zoom, view)
    if (segmentInView(sa, sb, view)) {
      visible.push({ a, b })
      if (visible.length * pieces > maxSegments) return null
    }
  }
  if (!visible.length) return null

  for (let i = 0; i < visible.length; i += 1) {
    const { a, b } = visible[i]!
    const segLen = dist(a, b)
    if (segLen * zoom < 1.2) {
      out.push(a)
      if (i === visible.length - 1) out.push(b)
      continue
    }
    const scale = segLen / imageLen
    const angle = ang(a, b)
    const piece = translateImage(rotateImage(scaleImage(generator, scale), angle), a)
    if (out.length && dist(out[out.length - 1]!, piece[0]!) < 1e-4) out.pop()
    // Mark jumps between culled runs using NaN separators if disconnected.
    else if (out.length) out.push({ x: Number.NaN, y: Number.NaN })
    out.push(...piece)
  }
  return out
}

/** Generates recursive fractal levels from base polygon up to viewport budget. */
export function buildFractalLevels(
  generator: readonly Pt[],
  sides: number,
  pan: Pt,
  zoom: number,
  view: Viewport,
  maxLevels = 8,
  maxSegments = 3600,
): Pt[][] {
  if (generator.length < 2) return generator.length ? [generator.map((p) => ({ ...p }))] : []
  const levels: Pt[][] = [buildBasePoints(generator, sides)]
  for (let level = 0; level < maxLevels; level += 1) {
    const prev = levels[levels.length - 1]!
    const runs = splitRuns(prev)
    const nextRuns: Pt[] = []
    let budgetLeft = maxSegments
    let grew = false
    for (const run of runs) {
      if (run.length < 2) continue
      const sub = subdivideLevel(run, generator, pan, zoom, view, budgetLeft)
      if (!sub || sub.length < 2) continue
      if (sub.length > run.length) grew = true
      if (nextRuns.length) nextRuns.push({ x: Number.NaN, y: Number.NaN })
      nextRuns.push(...sub)
      budgetLeft -= sub.length
      if (budgetLeft < 8) break
    }
    if (!grew || nextRuns.length < 2) break
    levels.push(nextRuns)
  }
  return levels
}

export function splitRuns(points: readonly Pt[]): Pt[][] {
  const runs: Pt[][] = []
  let cur: Pt[] = []
  for (const p of points) {
    if (Number.isNaN(p.x) || Number.isNaN(p.y)) {
      if (cur.length) runs.push(cur)
      cur = []
    } else cur.push(p)
  }
  if (cur.length) runs.push(cur)
  return runs
}

/** Exact original Fractal-Maker color progression (`#f11`, g+1, b+2 mod 16) plus 3 alternate ramps. */
const HEX = '0123456789abcdef'
export function levelColor(level: number, palette: FractalPalette): string {
  if (palette === 'classic') {
    const g = (1 + level) % 16
    const b = (1 + level * 2) % 16
    return `#ff${HEX[g]}${HEX[g]}${HEX[b]}${HEX[b]}`
  }
  if (palette === 'ocean') {
    const ramps = ['#38bdf8', '#22d3ee', '#2dd4bf', '#34d399', '#818cf8', '#c084fc', '#e0f2fe']
    return ramps[level % ramps.length]!
  }
  if (palette === 'ember') {
    const ramps = ['#ef4444', '#f97316', '#f59e0b', '#facc15', '#fb7185', '#fde68a']
    return ramps[level % ramps.length]!
  }
  const ramps = ['#e2e8f0', '#cbd5e1', '#94a3b8', '#f8fafc', '#64748b']
  return ramps[level % ramps.length]!
}

export function fitZoomFor(points: readonly Pt[], sides: number, view: Viewport): { pan: Pt; zoom: number } {
  const base = buildBasePoints(points, sides)
  if (!base.length) return { pan: { x: 0, y: 0 }, zoom: 1 }
  const xs = base.map((p) => p.x)
  const ys = base.map((p) => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const bw = Math.max(1, maxX - minX)
  const bh = Math.max(1, maxY - minY)
  const availW = Math.max(120, view.width - 80)
  const availH = Math.max(120, view.height - 170)
  const zoom = Math.min(availW / bw, availH / bh) * 0.86
  return {
    pan: { x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 - 22 / zoom },
    zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1,
  }
}

export const MIN_ZOOM = 0.05
export const MAX_ZOOM = 1e7

/** Zooms by `factor` while keeping the world point under `pivot` fixed on screen. */
export function zoomAtPivot(
  pan: Pt,
  zoom: number,
  factor: number,
  pivot: Pt,
  view: Viewport,
): { pan: Pt; zoom: number } {
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1
  const before = screenToWorld(pivot, pan, zoom, view)
  const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * safeFactor))
  const after = screenToWorld(pivot, pan, nextZoom, view)
  return {
    pan: { x: pan.x + (after.x - before.x), y: pan.y + (after.y - before.y) },
    zoom: nextZoom,
  }
}

/** Converts a wheel or trackpad-pinch event into a smooth, clamped zoom multiplier. */
export function wheelZoomFactor(deltaY: number, deltaMode: number, ctrlKey: boolean, pageHeight = 600): number {
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? pageHeight : 1
  const dy = deltaY * unit
  const sensitivity = ctrlKey ? 0.008 : 0.0022
  return Math.max(0.5, Math.min(2.0, Math.exp(-dy * sensitivity)))
}

/** Applies simultaneous two-finger pinch zoom and midpoint pan in screen coordinates. */
export function pinchTransform(
  prevA: Pt,
  prevB: Pt,
  nextA: Pt,
  nextB: Pt,
  pan: Pt,
  zoom: number,
  view: Viewport,
): { pan: Pt; zoom: number } {
  const prevDist = dist(prevA, prevB)
  const nextDist = dist(nextA, nextB)
  const prevMid: Pt = { x: (prevA.x + prevB.x) / 2, y: (prevA.y + prevB.y) / 2 }
  const nextMid: Pt = { x: (nextA.x + nextB.x) / 2, y: (nextA.y + nextB.y) / 2 }
  const factor = prevDist > 4 && nextDist > 4 ? nextDist / prevDist : 1
  const zoomed = zoomAtPivot(pan, zoom, factor, prevMid, view)
  return {
    pan: {
      x: zoomed.pan.x + (nextMid.x - prevMid.x) / zoomed.zoom,
      y: zoomed.pan.y + (nextMid.y - prevMid.y) / zoomed.zoom,
    },
    zoom: zoomed.zoom,
  }
}

/** Returns the index of the closest generator point within `hitRadius` screen pixels, or -1. */
export function findPointIndex(
  points: readonly Pt[],
  screenPt: Pt,
  pan: Pt,
  zoom: number,
  view: Viewport,
  hitRadius: number,
): number {
  let best = -1
  let bestDist = hitRadius
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const s = worldToScreen(points[i]!, pan, zoom, view)
    const d = dist(screenPt, s)
    if (d <= bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
}

export function parseFractalData(raw: unknown): { points: Pt[]; sides: number; palette: FractalPalette; pan?: Pt; zoom?: number } | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as { points?: unknown; sides?: unknown; palette?: unknown; pan?: unknown; zoom?: unknown }
  if (!Array.isArray(obj.points) || obj.points.length < 2 || obj.points.length > 32) return null
  const points: Pt[] = []
  for (const item of obj.points) {
    if (!item || typeof item !== 'object') return null
    const p = item as { x?: unknown; y?: unknown }
    if (typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null
    points.push({ x: p.x, y: p.y })
  }
  const sides = typeof obj.sides === 'number' && Number.isFinite(obj.sides) ? Math.max(1, Math.min(8, Math.round(obj.sides))) : 1
  const palette: FractalPalette = obj.palette === 'ocean' || obj.palette === 'ember' || obj.palette === 'mono' ? obj.palette : 'classic'
  const panObj = obj.pan as { x?: unknown; y?: unknown } | undefined
  const pan = panObj && typeof panObj.x === 'number' && typeof panObj.y === 'number' && Number.isFinite(panObj.x) && Number.isFinite(panObj.y)
    ? { x: panObj.x, y: panObj.y }
    : undefined
  const zoom = typeof obj.zoom === 'number' && Number.isFinite(obj.zoom) && obj.zoom > 0.001 && obj.zoom < 1e9 ? obj.zoom : undefined
  return { points, sides, palette, pan, zoom }
}
