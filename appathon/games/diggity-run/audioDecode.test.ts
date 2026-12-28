import { describe, expect, it } from 'vitest'
import { constantByteRate, findFrame, id3TagSize, pickNextWindow, pickReachableWindow, planWindows } from './audioDecode'
import { estimateCues } from './transcribe'

describe('Diggity Run windowed audio', () => {
  it('plans full 30 s windows that overlap and reach the end', () => {
    const windows = planWindows(506.8)
    for (const w of windows) expect(w.endSec - w.startSec).toBeCloseTo(30, 5)
    for (let i = 1; i < windows.length; i++) expect(windows[i]!.startSec).toBeLessThan(windows[i - 1]!.endSec)
    expect(windows[windows.length - 1]!.endSec).toBeCloseTo(506.8, 5)
    expect(planWindows(12)).toEqual([{ index: 0, startSec: 0, endSec: 12 }])
    expect(planWindows(0)).toEqual([])
  })

  it('follows the playhead, skips finished windows, and stops at the lookahead', () => {
    const windows = planWindows(1200)
    expect(pickNextWindow(windows, new Set(), 0, 150)!.index).toBe(0)
    const seeked = pickNextWindow(windows, new Set([0, 1]), 600, 150)!
    expect(seeked.startSec).toBeLessThanOrEqual(600)
    expect(seeked.endSec).toBeGreaterThan(600)
    expect(pickNextWindow(windows, new Set([0, 1, 2, 3, 4, 5]), 0, 150)).toBeNull()
    expect(pickNextWindow(windows, new Set(), 1200, 150)!.index).toBe(windows.length - 1)
  })

  it('aims ahead when transcription is slower than the narrator', () => {
    const windows = planWindows(1200)
    expect(pickReachableWindow(windows, new Set(), 60, 150, 0)!.index).toBe(pickNextWindow(windows, new Set(), 60, 150)!.index)
    const ahead = pickReachableWindow(windows, new Set(), 60, 150, 45)!
    expect(ahead.endSec).toBeGreaterThan(105)
    // The playhead is already covered: just carry on in order.
    expect(pickReachableWindow(windows, new Set([0, 1, 2]), 60, 150, 45)!.index).toBe(3)
  })

  it('recognises constant bitrate from size and length, including tagged files', () => {
    expect(constantByteRate(5124992, 640)).toBe(8000)
    expect(constantByteRate(8118 * 1900, 1900)).toBe(8000)
    expect(constantByteRate(9000 * 600, 600)).toBeNull()
    expect(constantByteRate(5124992, 0)).toBeNull()
  })

  it('reads ID3 sizes and only accepts a frame followed by another frame', () => {
    expect(id3TagSize(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 2, 1]))).toBe(10 + 257)
    expect(id3TagSize(new Uint8Array(16))).toBe(0)
    // MPEG-1 Layer III, 64 kbps, 48 kHz = 192-byte frames, after a stray sync-like pair.
    const bytes = new Uint8Array(600)
    bytes.set([0xff, 0xfb, 0x54, 0], 5)
    for (const pos of [40, 232, 424]) bytes.set([0xff, 0xfb, 0x54, 0], pos)
    expect(findFrame(bytes)).toEqual({ pos: 40, byteRate: 8000 })
  })

  it('never estimates text that could not fit the recording', () => {
    const words = 'one two three four five six seven eight nine ten. '
    expect(estimateCues(words.repeat(25), 100).length).toBeGreaterThan(0)
    expect(estimateCues(words.repeat(90), 100)).toEqual([])
  })
})
