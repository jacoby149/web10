import { describe, expect, it } from 'vitest'
import { ALIEN_SIDE_ROWS, HERO_H, HERO_W, SAIYAN_SIDE_ROWS, SIDE_PALETTES } from './sprites'

describe('DreamCast RPG side-profile sprites', () => {
  for (const [name, frames] of [['saiyan', SAIYAN_SIDE_ROWS], ['alien', ALIEN_SIDE_ROWS]] as const) {
    it(`${name}: three 16×22 stride frames that only use the hero palette`, () => {
      expect(frames).toHaveLength(3)
      for (const rows of frames) {
        expect(rows).toHaveLength(HERO_H)
        for (const row of rows) {
          expect(row).toHaveLength(HERO_W)
          for (const ch of row) expect(ch === '.' || SIDE_PALETTES[name][ch], `${name} char ${ch}`).toBeTruthy()
        }
      }
    })

    it(`${name}: frames differ and feet always rest on the bottom rows`, () => {
      expect(new Set(frames.map((f) => f.join('\n'))).size).toBe(3)
      for (const rows of frames) expect(rows.at(-1)!.replaceAll('.', '').length, 'sole outline on last row').toBeGreaterThan(0)
    })
  }
})
