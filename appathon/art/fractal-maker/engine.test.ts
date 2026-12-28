import { describe, expect, it } from 'vitest'
import {
  MAX_ZOOM, MIN_ZOOM, PRESETS, buildBasePoints, buildFractalLevels, centerPoints, dist, findPointIndex, levelColor,
  parseFractalData, pinchTransform, rotateImage, scaleImage, screenToWorld, splitRuns, translateImage, wheelZoomFactor,
  worldToScreen, zoomAtPivot,
} from './engine'

describe('Fractal Maker engine', () => {
  it('scales, translates, and rotates generator polylines accurately', () => {
    const gen = [{ x: 0, y: 0 }, { x: 10, y: 0 }]
    expect(scaleImage(gen, 2)).toEqual([{ x: 0, y: 0 }, { x: 20, y: 0 }])
    expect(translateImage(gen, { x: 5, y: 7 })).toEqual([{ x: 5, y: 7 }, { x: 15, y: 7 }])
    const rot = rotateImage(gen, Math.PI / 2)
    expect(Math.abs(rot[1]!.x)).toBeLessThan(1e-6)
    expect(Math.abs(rot[1]!.y - 10)).toBeLessThan(1e-6)
  })

  it('closes polygons cleanly with sideAdder (e.g. Koch snowflake)', () => {
    const koch = centerPoints(PRESETS.find((p) => p.id === 'snowflake')!.points)
    const tri = buildBasePoints(koch, 3)
    expect(dist(tri[0]!, tri[tri.length - 1]!)).toBeLessThan(1e-4)
    expect(tri.length).toBeGreaterThan(koch.length)
  })

  it('builds recursive fractal levels bounded by viewport budget', () => {
    const twist = centerPoints(PRESETS[0]!.points)
    const levels = buildFractalLevels(twist, 1, { x: 0, y: 0 }, 1, { width: 900, height: 600, margin: 60 }, 5, 1200)
    expect(levels.length).toBeGreaterThanOrEqual(2)
    expect(levels[1]!.length).toBeGreaterThan(levels[0]!.length)
    expect(splitRuns([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: Number.NaN, y: Number.NaN }, { x: 5, y: 5 }])).toHaveLength(2)
  })

  it('matches the original #f11 color progression', () => {
    expect(levelColor(0, 'classic')).toBe('#ff1111')
    expect(levelColor(1, 'classic')).toBe('#ff2233')
    expect(levelColor(2, 'classic')).toBe('#ff3355')
    expect(levelColor(0, 'ocean')).toBe('#38bdf8')
  })

  it('validates shared gallery fractal payloads strictly', () => {
    expect(parseFractalData(null)).toBeNull()
    expect(parseFractalData({ points: [{ x: 0, y: 0 }] })).toBeNull()
    const valid = parseFractalData({ points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], sides: 99, palette: 'ocean', pan: { x: 1, y: 2 }, zoom: 2.5 })
    expect(valid).toEqual({ points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], sides: 8, palette: 'ocean', pan: { x: 1, y: 2 }, zoom: 2.5 })
  })

  it('zooms around the pointer pivot and clamps to safe limits', () => {
    const view = { width: 800, height: 600, margin: 80 }
    const pivot = { x: 610, y: 215 }
    const pan = { x: 15, y: -20 }
    const zoom = 2
    const worldBefore = screenToWorld(pivot, pan, zoom, view)
    const next = zoomAtPivot(pan, zoom, 1.5, pivot, view)
    const worldAfter = screenToWorld(pivot, next.pan, next.zoom, view)
    expect(next.zoom).toBeCloseTo(3, 6)
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 6)
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 6)
    expect(zoomAtPivot(pan, zoom, 1e-9, pivot, view).zoom).toBe(MIN_ZOOM)
    expect(zoomAtPivot(pan, zoom, 1e12, pivot, view).zoom).toBe(MAX_ZOOM)
  })

  it('scales wheel zoom smoothly across trackpad, mouse wheel, and pinch deltas', () => {
    const tinyTrackpad = wheelZoomFactor(-4, 0, false)
    const mouseNotch = wheelZoomFactor(-100, 0, false)
    const lineMode = wheelZoomFactor(-3, 1, false)
    const pinch = wheelZoomFactor(-20, 0, true)
    expect(tinyTrackpad).toBeGreaterThan(1)
    expect(tinyTrackpad).toBeLessThan(1.02)
    expect(mouseNotch).toBeGreaterThan(1.2)
    expect(mouseNotch).toBeLessThan(1.3)
    expect(lineMode).toBeGreaterThan(1.05)
    expect(pinch).toBeGreaterThan(1.1)
    expect(wheelZoomFactor(-10000, 0, true)).toBe(2)
    expect(wheelZoomFactor(10000, 0, true)).toBe(0.5)
  })

  it('computes simultaneous two-finger pinch zoom and midpoint pan', () => {
    const view = { width: 375, height: 812, margin: 80 }
    const next = pinchTransform(
      { x: 100, y: 400 },
      { x: 200, y: 400 },
      { x: 80, y: 360 },
      { x: 280, y: 360 },
      { x: 0, y: 0 },
      1,
      view,
    )
    expect(next.zoom).toBeCloseTo(2, 6)
    const midScreenBefore = worldToScreen({ x: 0, y: 0 }, { x: 0, y: 0 }, 1, view)
    expect(midScreenBefore.x).toBeCloseTo(187.5, 4)
    expect(next.pan.y).not.toBe(0)
  })

  it('hit-tests the closest design control point within the hit radius', () => {
    const view = { width: 800, height: 600, margin: 80 }
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }]
    expect(findPointIndex(pts, { x: 405, y: 300 }, { x: 0, y: 0 }, 1, view, 14)).toBe(0)
    expect(findPointIndex(pts, { x: 500, y: 308 }, { x: 0, y: 0 }, 1, view, 14)).toBe(1)
    expect(findPointIndex(pts, { x: 600, y: 300 }, { x: 0, y: 0 }, 1, view, 14)).toBe(-1)
  })
})
