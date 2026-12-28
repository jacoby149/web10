import { describe, expect, it } from 'vitest'
import {
  alignTokensToGroundTruth,
  mergeWhisperChunks,
  normalizeToken,
  parseSrtVtt,
  tokensToCues,
  type TimedToken,
} from './align'

describe('Diggity Run fuzzy anchor aligner', () => {
  it('normalizes casing, diacritics, punctuation, apostrophes, and number words', () => {
    expect(normalizeToken('“Café—”')).toBe('cafe')
    expect(normalizeToken("Rabbit's")).toBe('rabbit')
    expect(normalizeToken('three')).toBe('3')
    expect(normalizeToken('IV')).toBe('4')
    expect(normalizeToken('I')).toBe('i')
  })

  it('skips a LibriVox disclaimer intro and pins ground-truth text onto real Whisper timestamps', () => {
    const bookText =
      'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do. Suddenly a White Rabbit with pink eyes ran close by her.'

    // Simulated noisy Whisper output: 11-second LibriVox disclaimer + minor typo ("rabit", "syter").
    const whisper: TimedToken[] = [
      { text: 'This', startSec: 0.2, endSec: 0.5 },
      { text: 'is', startSec: 0.5, endSec: 0.7 },
      { text: 'a', startSec: 0.7, endSec: 0.8 },
      { text: 'LibriVox', startSec: 0.8, endSec: 1.5 },
      { text: 'recording.', startSec: 1.5, endSec: 2.3 },
      { text: 'All', startSec: 3.0, endSec: 3.3 },
      { text: 'LibriVox', startSec: 3.3, endSec: 4.0 },
      { text: 'recordings', startSec: 4.0, endSec: 4.7 },
      { text: 'are', startSec: 4.7, endSec: 4.9 },
      { text: 'in', startSec: 4.9, endSec: 5.1 },
      { text: 'the', startSec: 5.1, endSec: 5.3 },
      { text: 'public', startSec: 5.3, endSec: 5.8 },
      { text: 'domain.', startSec: 5.8, endSec: 6.5 },
      // Real chapter starts at 11.0s!
      { text: 'Alice', startSec: 11.0, endSec: 11.4 },
      { text: 'was', startSec: 11.4, endSec: 11.6 },
      { text: 'beginning', startSec: 11.6, endSec: 12.1 },
      { text: 'to', startSec: 12.1, endSec: 12.3 },
      { text: 'get', startSec: 12.3, endSec: 12.6 },
      { text: 'very', startSec: 12.6, endSec: 13.0 },
      { text: 'tired', startSec: 13.0, endSec: 13.5 },
      { text: 'of', startSec: 13.5, endSec: 13.7 },
      { text: 'sitting', startSec: 13.7, endSec: 14.1 },
      { text: 'by', startSec: 14.1, endSec: 14.3 },
      { text: 'her', startSec: 14.3, endSec: 14.5 },
      { text: 'syter', startSec: 14.5, endSec: 15.0 },
      { text: 'on', startSec: 15.0, endSec: 15.2 },
      { text: 'the', startSec: 15.2, endSec: 15.4 },
      { text: 'bank', startSec: 15.4, endSec: 16.0 },
      { text: 'and', startSec: 16.2, endSec: 16.4 },
      { text: 'of', startSec: 16.4, endSec: 16.6 },
      { text: 'having', startSec: 16.6, endSec: 17.0 },
      { text: 'nothing', startSec: 17.0, endSec: 17.4 },
      { text: 'to', startSec: 17.4, endSec: 17.6 },
      { text: 'do.', startSec: 17.6, endSec: 18.0 },
      { text: 'Suddenly', startSec: 18.8, endSec: 19.3 },
      { text: 'a', startSec: 19.3, endSec: 19.4 },
      { text: 'white', startSec: 19.4, endSec: 19.7 },
      { text: 'rabit', startSec: 19.7, endSec: 20.1 },
      { text: 'with', startSec: 20.1, endSec: 20.4 },
      { text: 'pink', startSec: 20.4, endSec: 20.8 },
      { text: 'eyes', startSec: 20.8, endSec: 21.2 },
      { text: 'ran', startSec: 21.2, endSec: 21.5 },
      { text: 'close', startSec: 21.5, endSec: 21.9 },
      { text: 'by', startSec: 21.9, endSec: 22.1 },
      { text: 'her.', startSec: 22.1, endSec: 22.5 },
    ]

    const result = alignTokensToGroundTruth(whisper, bookText, 24)
    expect(result.source).toBe('aligned')
    expect(result.introEndSec).toBeCloseTo(11.0, 1)
    expect(result.matchRatio).toBeGreaterThan(0.75)

    // Real LibriVox intro cues play in sync before `introEndSec`, then exact book text takes over!
    const introCues = result.cues.filter((c) => c.endSec <= result.introEndSec)
    const bookCues = result.cues.filter((c) => c.startSec >= result.introEndSec - 0.1)
    expect(introCues.length).toBeGreaterThanOrEqual(2)
    expect(introCues.map((c) => c.text).join(' ')).toContain('LibriVox')
    expect(introCues[0]!.startSec).toBeCloseTo(0.2, 1)

    // Book cues preserve exact spelling, never Whisper typos.
    const bookJoined = bookCues.map((c) => c.text).join(' ')
    expect(bookJoined).toContain('sister')
    expect(bookJoined).toContain('Rabbit')
    expect(bookJoined).not.toContain('syter')
    expect(bookJoined).not.toContain('rabit')
    expect(bookJoined).not.toContain('LibriVox')

    // Monotonic timestamps with zero drift.
    for (let i = 1; i < result.cues.length; i++) {
      expect(result.cues[i]!.startSec).toBeGreaterThanOrEqual(result.cues[i - 1]!.endSec - 0.01)
    }
    expect(bookCues[0]!.startSec).toBeCloseTo(11.0, 1)
  })

  it('falls back cleanly to Whisper transcript when ground-truth edition does not match', () => {
    const wrongText =
      'Call me Ishmael. Some years ago, never mind how long precisely, having little or no money in my purse.'
    const whisper: TimedToken[] = [
      { text: 'Sing', startSec: 1.0, endSec: 1.4 },
      { text: 'to', startSec: 1.4, endSec: 1.6 },
      { text: 'me', startSec: 1.6, endSec: 1.8 },
      { text: 'of', startSec: 1.8, endSec: 2.0 },
      { text: 'the', startSec: 2.0, endSec: 2.2 },
      { text: 'man', startSec: 2.2, endSec: 2.6 },
      { text: 'of', startSec: 2.6, endSec: 2.8 },
      { text: 'many', startSec: 2.8, endSec: 3.1 },
      { text: 'ways', startSec: 3.1, endSec: 3.5 },
      { text: 'who', startSec: 3.5, endSec: 3.7 },
      { text: 'wandered', startSec: 3.7, endSec: 4.3 },
      { text: 'far', startSec: 4.3, endSec: 4.7 },
      { text: 'and', startSec: 4.7, endSec: 4.9 },
      { text: 'wide.', startSec: 4.9, endSec: 5.5 },
    ]

    const result = alignTokensToGroundTruth(whisper, wrongText, 10)
    expect(result.source).toBe('whisper')
    const joined = result.cues.map((c) => c.text).join(' ')
    expect(joined).toContain('wandered')
    expect(joined).not.toContain('Ishmael')
  })

  it('aligns partial progressive chunks without truncating the rest of the chapter', () => {
    const bookText =
      'Down the long corridor marched the watchman carrying a brass lantern through the misty night. ' +
      'Suddenly a distant bell tolled twelve times across the harbor and every ship answered back. ' +
      'By morning the fog lifted revealing calm sapphire water stretching smoothly toward the horizon.'

    // Only the opening sentence has been transcribed so far.
    const partial: TimedToken[] = [
      { text: 'Down', startSec: 4.0, endSec: 4.3 },
      { text: 'the', startSec: 4.3, endSec: 4.5 },
      { text: 'long', startSec: 4.5, endSec: 4.9 },
      { text: 'corridor', startSec: 4.9, endSec: 5.5 },
      { text: 'marched', startSec: 5.5, endSec: 5.9 },
      { text: 'the', startSec: 5.9, endSec: 6.1 },
      { text: 'watchman', startSec: 6.1, endSec: 6.7 },
      { text: 'carrying', startSec: 6.7, endSec: 7.2 },
      { text: 'a', startSec: 7.2, endSec: 7.3 },
      { text: 'brass', startSec: 7.3, endSec: 7.8 },
      { text: 'lantern', startSec: 7.8, endSec: 8.3 },
    ]

    const result = alignTokensToGroundTruth(partial, bookText, 60)
    expect(result.source).toBe('aligned')
    expect(result.cues[0]!.startSec).toBeCloseTo(4.0, 1)
    const fullText = result.cues.map((c) => c.text).join(' ')
    expect(fullText).toContain('horizon.')
    expect(result.cues[result.cues.length - 1]!.endSec).toBeGreaterThan(50)
  })

  it('merges overlapping Whisper windows without duplicate boundary words', () => {
    const first: TimedToken[] = [
      { text: 'alpha', startSec: 26.0, endSec: 26.6 },
      { text: 'beta', startSec: 27.0, endSec: 27.5 },
      { text: 'gamma', startSec: 28.5, endSec: 29.2 },
    ]
    const second: TimedToken[] = [
      { text: 'gamma', startSec: 28.4, endSec: 29.1 },
      { text: 'delta', startSec: 29.5, endSec: 30.2 },
      { text: 'epsilon', startSec: 30.5, endSec: 31.1 },
    ]
    const merged = mergeWhisperChunks(first, second, 28, 58)
    expect(merged.map((t) => t.text)).toEqual(['alpha', 'beta', 'gamma', 'delta', 'epsilon'])
  })

  it('chunks raw Whisper tokens into readable phrase cues respecting pauses', () => {
    const cues = tokensToCues([
      { text: 'Hello', startSec: 0, endSec: 0.4 },
      { text: 'world.', startSec: 0.4, endSec: 0.9 },
      { text: 'Another', startSec: 3.0, endSec: 3.5 },
      { text: 'line', startSec: 3.5, endSec: 3.9 },
    ])
    expect(cues.length).toBe(2)
    expect(cues[0]!.text).toBe('Hello world.')
    expect(cues[0]!.sentenceEnd).toBe(true)
    expect(cues[1]!.startSec).toBe(3.0)
  })

  it('parses both WebVTT and SubRip subtitle files cleanly', () => {
    const vtt = `WEBVTT

00:00:01.000 --> 00:00:04.200
<i>Down the rabbit-hole</i> went Alice.

00:00:04.500 --> 00:00:07.800
Oh dear, I shall be late!
`
    const parsedVtt = parseSrtVtt(vtt)
    expect(parsedVtt).not.toBeNull()
    expect(parsedVtt![0]!.startSec).toBeCloseTo(1.0, 2)
    expect(parsedVtt!.map((c) => c.text).join(' ')).toContain('Down the rabbit-hole')
    expect(parsedVtt!.map((c) => c.text).join(' ')).not.toContain('<i>')

    const srt = `1
00:01:02,250 --> 00:01:05,500
Call me Ishmael.
`
    const parsedSrt = parseSrtVtt(srt)
    expect(parsedSrt).not.toBeNull()
    expect(parsedSrt![0]!.startSec).toBeCloseTo(62.25, 2)
    expect(parsedSrt![0]!.text).toBe('Call me Ishmael.')
  })
})
