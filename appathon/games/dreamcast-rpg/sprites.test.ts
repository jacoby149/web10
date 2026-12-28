import { describe, expect, it } from 'vitest'
import {
  ALIEN_BACK_ROWS,
  ALIEN_SIDE_ROWS,
  BACK_PALETTES,
  HERO_H,
  HERO_W,
  SAIYAN_BACK_ROWS,
  SAIYAN_SIDE_ROWS,
  SIDE_PALETTES,
} from './sprites'

describe('DreamCast RPG side-profile & back-profile (walk-up) sprites', () => {
  for (const [label, name, frames, pal] of [
    ['saiyan side', 'saiyan', SAIYAN_SIDE_ROWS, SIDE_PALETTES.saiyan],
    ['alien side', 'alien', ALIEN_SIDE_ROWS, SIDE_PALETTES.alien],
    ['saiyan back', 'saiyan', SAIYAN_BACK_ROWS, BACK_PALETTES.saiyan],
    ['alien back', 'alien', ALIEN_BACK_ROWS, BACK_PALETTES.alien],
  ] as const) {
    it(`${label}: three 16×22 stride frames that only use the ${name} palette`, () => {
      expect(frames).toHaveLength(3)
      for (const rows of frames) {
        expect(rows).toHaveLength(HERO_H)
        for (const row of rows) {
          expect(row, `row "${row}"`).toHaveLength(HERO_W)
          for (const ch of row) expect(ch === '.' || pal[ch], `${label} char ${ch}`).toBeTruthy()
        }
      }
    })

    it(`${label}: frames differ and feet always rest on the bottom rows`, () => {
      expect(new Set(frames.map((f) => f.join('\n'))).size).toBe(3)
      for (const rows of frames) expect(rows.at(-1)!.replaceAll('.', '').length, 'sole outline on last row').toBeGreaterThan(0)
    })
  }
})
