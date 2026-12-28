import { describe, expect, it } from 'vitest'
import {
  DAY_CYCLE_SECONDS,
  formatWorldClock,
  sampleSkyPalette,
} from './worldArt'

describe('Diggity Run 24-minute world cycle', () => {
  it('uses an exact 24-minute Minecraft-style cycle duration', () => {
    expect(DAY_CYCLE_SECONDS).toBe(1440)
  })

  it('formats key times of day cleanly (0.0 = 06:00 Sunrise, 0.25 = 12:00 Noon, 0.50 = 18:00 Sunset, 0.75 = 00:00 Midnight)', () => {
    expect(formatWorldClock(0.0)).toEqual({ label: '06:00', isNight: false, period: 'DAWN' })
    expect(formatWorldClock(0.25)).toEqual({ label: '12:00', isNight: false, period: 'DAY' })
    expect(formatWorldClock(0.5)).toEqual({ label: '18:00', isNight: false, period: 'SUNSET' })
    expect(formatWorldClock(0.75)).toEqual({ label: '00:00', isNight: true, period: 'NIGHT' })
    expect(formatWorldClock(1.25).label).toBe('12:00')
  })

  it('interpolates smoothly across midnight wrap-around and modulates by theme mood', () => {
    const noon = sampleSkyPalette(0.25, 'neon')
    const midnight = sampleSkyPalette(0.75, 'aurora')
    const wrapA = sampleSkyPalette(0.99, 'library')
    const wrapB = sampleSkyPalette(0.01, 'library')

    expect(noon.nightness).toBeLessThan(0.05)
    expect(midnight.nightness).toBeGreaterThan(0.95)
    expect(Math.abs(wrapA.skyBot.r - wrapB.skyBot.r)).toBeLessThan(20)
    expect(midnight.auroraA.g).toBeGreaterThan(midnight.auroraA.r)
  })
})
