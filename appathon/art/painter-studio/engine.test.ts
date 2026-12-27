import { describe, expect, it } from 'vitest'
import { createHistory, floodFillPixels, hexToRgba, pushHistory, redoHistory, undoHistory } from './engine'

describe('Painter Studio engine', () => {
  it('supports bounded undo and redo history', () => {
    let history = createHistory('v0', 2)
    history = pushHistory(history, 'v1')
    history = pushHistory(history, 'v2')
    history = pushHistory(history, 'v3')
    expect(history.present).toBe('v3')
    expect(history.past).toHaveLength(2)
    history = undoHistory(history)
    expect(history.present).toBe('v2')
    history = redoHistory(history)
    expect(history.present).toBe('v3')
  })

  it('parses hex colors cleanly', () => {
    expect(hexToRgba('#a78bfa')).toEqual([167, 139, 250, 255])
    expect(hexToRgba('#f0a')).toEqual([255, 0, 170, 255])
  })

  it('flood-fills a bounded region without crossing borders', () => {
    const w = 5
    const h = 5
    const pixels = new Uint8ClampedArray(w * h * 4)
    // Draw a white vertical barrier at x = 2
    for (let y = 0; y < h; y++) {
      const off = (y * w + 2) * 4
      pixels[off] = 255
      pixels[off + 1] = 255
      pixels[off + 2] = 255
      pixels[off + 3] = 255
    }
    const filled = floodFillPixels(pixels, w, h, 0, 0, [100, 50, 200, 255])
    expect(filled).toBe(10) // left 2x5 strip only
    expect(pixels[(0 * w + 3) * 4]).toBe(0)
  })
})
