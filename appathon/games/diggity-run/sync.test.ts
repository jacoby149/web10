import { describe, expect, it } from 'vitest'
import {
  buildBeatCues,
  buildWpmCues,
  cleanBookText,
  estimatePhraseTimings,
  findActiveCueIndex,
  formatClock,
  parseCueTrack,
  parseDurationSec,
  shiftCues,
  splitIntoChapters,
  splitIntoPhrases,
  splitIntoSentences,
} from './sync'

describe('Diggity Run sync engine', () => {
  it('strips Project Gutenberg headers and footers while preserving paragraphs', () => {
    const raw = `The Project Gutenberg eBook of Test
*** START OF THE PROJECT GUTENBERG EBOOK TEST ***

First paragraph here.

Second paragraph here.

*** END OF THE PROJECT GUTENBERG EBOOK TEST ***
License boilerplate`
    expect(cleanBookText(raw)).toBe('First paragraph here.\n\nSecond paragraph here.')
  })

  it('splits text into readable 2-4 word phrases respecting punctuation', () => {
    const phrases = splitIntoPhrases('Alice ran quickly. Suddenly, a White Rabbit with pink eyes passed by her!')
    expect(phrases.length).toBeGreaterThanOrEqual(4)
    expect(phrases[0]!.text).toBe('Alice ran quickly.')
    expect(phrases[0]!.sentenceEnd).toBe(true)
    for (const p of phrases) {
      expect(p.text.split(' ').length).toBeLessThanOrEqual(5)
    }
  })

  it('splits text into full sentences for natural TTS reading', () => {
    const sentences = splitIntoSentences('Hello world! How are you? I am fine.')
    expect(sentences).toEqual(['Hello world!', 'How are you?', 'I am fine.'])
  })

  it('splits long books into chapters using headings or paragraph chunks', () => {
    const byHeadings = splitIntoChapters('Chapter 1\n' + 'word '.repeat(40) + '\nChapter 2\n' + 'text '.repeat(40))
    expect(byHeadings.length).toBe(2)
    expect(byHeadings[0]!.title).toContain('Chapter 1')
    expect(byHeadings[1]!.title).toContain('Chapter 2')

    const longProse = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} ` + 'alpha '.repeat(90)).join('\n\n')
    const bySize = splitIntoChapters(longProse, 300)
    expect(bySize.length).toBeGreaterThanOrEqual(3)
    expect(bySize[0]!.wordCount).toBeGreaterThan(100)
  })

  it('estimates monotonic phrase timings across exact MP3 duration and supports offsets', () => {
    const phrases = splitIntoPhrases('Short. A much longer sentence with several extra syllables and pauses, yes indeed.')
    const cues = estimatePhraseTimings(phrases, { durationSec: 120, introSec: 10 })
    expect(cues[0]!.startSec).toBeCloseTo(10, 4)
    expect(cues[cues.length - 1]!.endSec).toBeCloseTo(120, 1)
    for (let i = 1; i < cues.length; i++) {
      expect(cues[i]!.startSec).toBeGreaterThanOrEqual(cues[i - 1]!.startSec)
    }

    const shifted = shiftCues(cues, 4)
    expect(shifted[0]!.startSec).toBeCloseTo(14, 4)
  })

  it('binary-searches active cue accurately at any playback timestamp', () => {
    const cues = buildBeatCues(60, 2)
    expect(findActiveCueIndex(cues, -1)).toBe(-1)
    expect(findActiveCueIndex(cues, 0)).toBe(0)
    expect(findActiveCueIndex(cues, 5.1)).toBe(2)
    expect(findActiveCueIndex(cues, 999)).toBe(cues.length - 1)
  })

  it('parses both tuple and object cue JSON tracks and rejects invalid entries', () => {
    const tuple = parseCueTrack([[0, 2.5, 'It was the best'], [2.5, 5, 'of times.']])
    expect(tuple?.length).toBe(2)
    expect(tuple?.[1]?.sentenceEnd).toBe(true)

    const obj = parseCueTrack([{ start: 1, end: 3.2, text: 'Call me Ishmael.' }])
    expect(obj?.[0]?.text).toBe('Call me Ishmael.')

    expect(parseCueTrack([[5, 2, 'bad']])).toBeNull()
    expect(parseCueTrack([])).toBeNull()
  })

  it('builds WPM cues and parses/formats durations cleanly', () => {
    const wpm = buildWpmCues([{ text: 'One two three four.', sentenceEnd: true, paragraphEnd: false }], 180)
    expect(wpm[0]!.endSec).toBeGreaterThan(wpm[0]!.startSec)
    expect(parseDurationSec('640.61')).toBeCloseTo(640.61, 2)
    expect(parseDurationSec('10:40')).toBe(640)
    expect(parseDurationSec('1:02:03')).toBe(3723)
    expect(formatClock(640)).toBe('10:40')
    expect(formatClock(3723)).toBe('1:02:03')
  })
})
