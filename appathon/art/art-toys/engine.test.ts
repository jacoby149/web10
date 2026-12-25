import { describe, expect, it } from 'vitest'
import { flowAngle, spawnParticles, stepParticles, symmetricPoints, waveAmplitude } from './engine'

describe('Art Toys engine', () => {
  it('generates paired radial symmetry points around the canvas center', () => {
    const points = symmetricPoints(120, 100, 100, 100, 6)
    expect(points).toHaveLength(12)
    for (const [x, y] of points) {
      expect(Math.hypot(x - 100, y - 100)).toBeCloseTo(20, 5)
    }
  })

  it('produces deterministic flow-field angles and wraps moving particles', () => {
    expect(flowAngle(10, 20, 42)).toBe(flowAngle(10, 20, 42))
    const initial = spawnParticles(12, 200, 150, 42)
    const stepped = stepParticles(initial, 200, 150, 42, 2)
    expect(stepped).toHaveLength(12)
    for (const p of stepped) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThan(200)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThan(150)
    }
  })

  it('adds localized ripple energy to wave amplitude', () => {
    const base = waveAmplitude(100, 100, 1, [])
    const withRipple = waveAmplitude(100, 100, 1.3, [{ x: 100, y: 100, birth: 1 }])
    expect(Number.isFinite(base)).toBe(true)
    expect(Math.abs(withRipple - waveAmplitude(100, 100, 1.3, []))).toBeGreaterThan(0.1)
  })
})
