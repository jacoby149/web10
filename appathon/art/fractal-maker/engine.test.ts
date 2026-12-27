import { describe, expect, it } from 'vitest'
import {
  PRESETS, buildBasePoints, buildFractalLevels, centerPoints, dist, levelColor, parseFractalData, rotateImage,
  scaleImage, splitRuns, translateImage,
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
})
