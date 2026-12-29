import { describe, expect, it } from 'vitest'
import { CURATED_AUDIOBOOKS } from './catalog'
import {
  buildChapterTitleCandidates,
  cleanStandaloneTitle,
  expandWikisourceHint,
  isUsableProse,
  parseChapterNumber,
  parseChapterRange,
  resolveExactWikisourcePages,
  scoreWikisourceHit,
  toRoman,
} from './textSource'

describe('Diggity Run background text source resolver', () => {
  it('converts chapter numbers to Roman numerals cleanly', () => {
    expect(toRoman(1)).toBe('I')
    expect(toRoman(4)).toBe('IV')
    expect(toRoman(12)).toBe('XII')
  })

  it('expands Arabic and Roman Wikisource hints to matching chapter indexes', () => {
    expect(expandWikisourceHint("Alice's Adventures in Wonderland (1866)/Chapter 1", 2)).toEqual([
      "Alice's Adventures in Wonderland (1866)/Chapter 3",
      "Alice's Adventures in Wonderland (1866)/Chapter III",
    ])
    expect(expandWikisourceHint('The Odyssey (Butler)/Book I', 4)).toEqual([
      'The Odyssey (Butler)/Book V',
      'The Odyssey (Butler)/Book 5',
    ])
    expect(expandWikisourceHint('Frankenstein, or the Modern Prometheus/Letter 1', 1)).toEqual([
      'Frankenstein, or the Modern Prometheus/Letter 2',
      'Frankenstein, or the Modern Prometheus/Letter II',
    ])
  })

  it('scores real chapter pages well above junk/talk/disambiguation pages', () => {
    const good = scoreWikisourceHit(
      { title: 'Pride and Prejudice/Chapter 2', snippet: 'Mr. Bennet was among the earliest', size: 7500 },
      'Pride and Prejudice',
      'Chapter 2',
      1,
    )
    const talk = scoreWikisourceHit(
      { title: 'Talk:Pride and Prejudice/Chapter 2', snippet: 'typo fix', size: 3000 },
      'Pride and Prejudice',
      'Chapter 2',
      1,
    )
    const unrelated = scoreWikisourceHit(
      { title: 'Some Other Essay', snippet: 'nothing related', size: 4200 },
      'Pride and Prejudice',
      'Chapter 2',
      1,
    )
    expect(good).toBeGreaterThan(50)
    expect(talk).toBeLessThan(0)
    expect(unrelated).toBeLessThan(good)
  })

  it('builds deduplicated chapter title candidates for curated books', () => {
    const candidates = buildChapterTitleCandidates(
      {
        id: 'timemachine_sjm_librivox',
        title: 'The Time Machine',
        author: 'H. G. Wells',
        runtimeLabel: '3h 39m',
        wikisourceHint: 'The Time Machine (1895)/Chapter 1',
      },
      {
        index: 3,
        title: 'Chapter 4',
        filename: 'tm_04_64kb.mp3',
        url: 'https://archive.org/download/timemachine_sjm_librivox/tm_04_64kb.mp3',
        durationSec: 600,
        sizeBytes: 4000000,
      },
      3,
    )
    expect(candidates[0]).toBe('The Time Machine (1895)/Chapter 4')
    expect(candidates).toContain('The Time Machine/Chapter 4')
    expect(new Set(candidates).size).toBe(candidates.length)
  })

  it('rejects index pages that only list editions of a story', () => {
    const filler = 'a story in the Strand Magazine and in the collected edition. '.repeat(20)
    expect(isUsableProse(`Versions of A Scandal in Bohemia include: ${filler}`)).toBe(false)
    expect(isUsableProse(`To Sherlock Holmes she is always the woman. ${filler}`)).toBe(true)
  })

  it('detects multi-section chapter ranges like Art of War 01-02 and Moby-Dick 059-063', () => {
    expect(parseChapterRange('1 Laying Plans - 2 Waging War', 'art_of_war_01-02_sun_tzu_64kb.mp3')).toEqual([1, 2])
    expect(parseChapterRange('Chapters 1-3', 'prideandprejudice_01-03_austen_64kb.mp3')).toEqual([1, 3])
    expect(parseChapterRange('Chapter 059-063', 'mobydick_059_063_melville_64kb.mp3')).toEqual([59, 63])
    expect(parseChapterRange('Chapter 1: Down the Rabbit-Hole', 'ch01_64kb.mp3')).toBeNull()
  })

  it('extracts real chapter numbers from offset MP3 titles and standalone stories', () => {
    expect(parseChapterNumber('11 - Chapter 12', 11)).toBe(12)
    expect(parseChapterNumber('Chapter 31', 18)).toBe(31)
    expect(parseChapterNumber('07 - Section 07', 7)).toBe(7)
    expect(parseChapterNumber('11 The Nine Situations', 5)).toBe(11)
    expect(cleanStandaloneTitle('01 - A Scandal in Bohemia')).toBe('A Scandal in Bohemia')
  })

  it('resolves exact Wikisource page lists for first, middle, and last chapters across curated books', () => {
    const ch = (title: string, filename: string, index = 0) => ({
      index, title, filename, url: `https://archive.org/download/x/${filename}`, durationSec: 600, sizeBytes: 1,
    })
    const pride = CURATED_AUDIOBOOKS.find((b) => b.id === 'pride_and_prejudice_librivox')!
    expect(resolveExactWikisourcePages(pride, ch('Chapters 1-3', 'pp_01-03_64kb.mp3', 0), 0)).toEqual([
      'Pride and Prejudice (1817)/Chapter 1',
      'Pride and Prejudice (1817)/Chapter 2',
      'Pride and Prejudice (1817)/Chapter 3',
    ])
    expect(resolveExactWikisourcePages(pride, ch('Chapters 60-61', 'pp_60-61_64kb.mp3', 36), 36)).toEqual([
      'Pride and Prejudice (1817)/Chapter 60',
      'Pride and Prejudice (1817)/Chapter 61',
    ])

    const frank = CURATED_AUDIOBOOKS.find((b) => b.id === 'frankenstein_shelley')!
    expect(resolveExactWikisourcePages(frank, ch('00 - Letters', 'f_00_64kb.mp3', 0), 0).length).toBe(4)
    expect(resolveExactWikisourcePages(frank, ch('21 - Chapter 24', 'f_21_64kb.mp3', 21), 21)).toEqual([
      'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Chapter 24',
      'Frankenstein, or the Modern Prometheus (Revised Edition, 1831)/Walton',
    ])

    const moby = CURATED_AUDIOBOOKS.find((b) => b.id === 'moby_dick_librivox')!
    expect(resolveExactWikisourcePages(moby, ch('Chapter 135 and Epilogue', 'm_135_64kb.mp3', 43), 43)).toEqual([
      'Moby-Dick (1851) US edition/Chapter 135',
      'Moby-Dick (1851) US edition/Epilogue',
    ])

    const holmes = CURATED_AUDIOBOOKS.find((b) => b.id === 'adventures_holmes')!
    expect(resolveExactWikisourcePages(holmes, ch('07 - The Adventure of the Blue Carbuncle', 'h_07_64kb.mp3', 6), 6)).toEqual([
      'The Adventures of Sherlock Holmes (1892, US)/The Adventure of the Blue Carbuncle',
    ])

    const med = CURATED_AUDIOBOOKS.find((b) => b.id === 'meditations_0708_librivox')!
    expect(resolveExactWikisourcePages(med, ch('00 - Introduction', 'med_00_64kb.mp3', 0), 0)).toEqual([])
    expect(resolveExactWikisourcePages(med, ch('07 - Section 07', 'med_07_64kb.mp3', 7), 7)).toEqual([
      'The Thoughts of the Emperor Marcus Aurelius Antoninus/Book VII',
    ])

    expect(resolveExactWikisourcePages(med, ch('13 - M. Aurelius Antoninus, by George Long M.A.', 'med_13_64kb.mp3', 13), 13)).toEqual([])

    // 12 recorded chapters cover Wikisource's 16.
    const time = CURATED_AUDIOBOOKS.find((b) => b.id === 'timemachine_sjm_librivox')!
    const pages = Array.from({ length: 12 }, (_, i) => resolveExactWikisourcePages(time, ch(`Chapter ${i + 1}`, `tm_${i}.mp3`, i), i))
    expect(pages.flat().map((p) => Number(p.split('Chapter ')[1]))).toEqual(Array.from({ length: 16 }, (_, i) => i + 1))
    expect(pages[1]).toEqual(['The Time Machine (Heinemann text)/Chapter 3'])
  })
})
