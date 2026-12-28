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

  it('lays blank platforms over audio that is not transcribed yet instead of guessing text', () => {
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
    const worded = result.cues.filter((c) => c.text)
    expect(worded[0]!.startSec).toBeCloseTo(4.0, 1)
    expect(worded.map((c) => c.text).join(' ')).toContain('brass lantern')
    expect(worded.map((c) => c.text).join(' ')).not.toContain('horizon')
    // Platforms still run to the end so the hero always has somewhere to land.
    expect(result.cues[result.cues.length - 1]!.endSec).toBeGreaterThan(50)
  })

  const speak = (text: string, startSec: number, secPerWord = 0.35): TimedToken[] =>
    text.split(' ').map((w, i) => ({ text: w, startSec: startSec + i * secPerWord, endSec: startSec + (i + 1) * secPerWord }))
  const shown = (r: { cues: Array<{ text: string }> }): string => r.cues.map((c) => c.text).filter(Boolean).join(' ')

  it('skips long unread commentary and Chinese source text without drifting (Art of War)', () => {
    const note = 'This is the only possible meaning of 計, which M. Amiot wrongly translates. Ts‘ao Kung says it refers to the deliberations in the temple selected by the general for his temporary use. '
    const book =
      'I. 計篇. 孫子曰兵者國之大事\n\n1. Sun Tzŭ said: The art of war is of vital importance to the State.\n\n' + note.repeat(8) +
      '\n\n2. It is a matter of life and death, a road either to safety or to ruin.\n\n' + note.repeat(8) +
      '\n\n3. The art of war, then, is governed by five constant factors, to be taken into account.'
    const heard = [
      ...speak('Sunzu said, the art of war is a vital importance to the state.', 10),
      ...speak('It is a matter of life and death, erode either to safety or to ruin.', 16),
      ...speak('Part of war then is governed by five constant factors to be taken into account.', 22),
    ]
    const result = alignTokensToGroundTruth(heard, book, 28)
    expect(result.source).toBe('aligned')
    expect(shown(result)).not.toMatch(/Amiot|temple|\p{Script=Han}/u)
    expect(shown(result)).toContain('a road either')
    const at = (needle: string) => result.cues.find((c) => c.text.includes(needle))!.startSec
    expect(Math.abs(at('It is a matter') - 16)).toBeLessThan(0.5)
    expect(Math.abs(at('is governed') - 23.4)).toBeLessThan(1)
  })

  it('tolerates spelling, hyphen and symbol differences between the edition and the narrator', () => {
    const book = 'The grey-haired traveller 旅 honoured his neighbour—and Æneas travelled onward to the harbour before nightfall.'
    const heard = speak('The gray haired traveler honored his neighbor and Aeneas traveled onward to the harbor before nightfall.', 0)
    const result = alignTokensToGroundTruth(heard, book, 6)
    expect(result.source).toBe('aligned')
    expect(result.matchRatio).toBeGreaterThan(0.85)
    expect(shown(result)).toContain('honoured')
    expect(shown(result)).not.toContain('旅')
  })

  it('never anchors a LibriVox disclaimer onto unread footnote commentary with shared stopwords', () => {
    const book =
      'I. Laying Plans.\n\n' +
      'This is the only possible meaning, which M. Amiot wrongly translates "Fondements de l\'art militaire" and "First principles" respectively. ' +
      'Tsao Kung says it refers to the deliberations in the temple selected by the general for his temporary use, or as we should say, in his tent.\n\n' +
      '1. Sun Tzu said: The art of war is of vital importance to the State. ' +
      'It is a matter of life and death, a road either to safety or to ruin.'
    const heard = [
      ...speak('This is a LibriVox recording. All LibriVox recordings are in the public domain. For more information and to find out how you can volunteer, please visit LibriVox.org, recording by Moira Fogarty,', 0, 0.4),
      ...speak('The Art of War is of vital importance to the State. It is a matter of life and death, a road either to safety or to ruin.', 22, 0.35),
    ]
    const result = alignTokensToGroundTruth(heard, book, 32)
    expect(result.source).toBe('aligned')
    expect(result.introEndSec).toBeGreaterThanOrEqual(21)
    expect(shown(result)).not.toMatch(/militaire|refers to the|deliberations|temple selected/i)
    expect(shown(result)).toContain('LibriVox recording.')
    expect(shown(result)).toContain('vital importance')
  })

  it('shows what was heard where one passage differs from the printed edition', () => {
    const book = 'He walked slowly down to the old stone bridge. Bright copper kettles whistled beside twelve sleeping cats while grandmother hummed. Then he turned back toward the village inn.'
    const heard = [
      ...speak('He walked slowly down to the old stone bridge.', 0),
      ...speak('Nobody expected such heavy rain that evening because every farmer promised clear skies.', 4),
      ...speak('Then he turned back toward the village inn.', 10),
    ]
    const text = shown(alignTokensToGroundTruth(heard, book, 14))
    expect(text).toContain('heavy rain')
    expect(text).not.toContain('kettles')
    expect(text).toContain('village inn.')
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
