import { describe, expect, it } from 'vitest'
import {
  CURATED_AUDIOBOOKS,
  extractWikisourceText,
  parseArchiveChapters,
  parseArchiveSearch,
} from './catalog'

describe('Diggity Run catalog parsers', () => {
  it('ships a curated list of real Archive.org LibriVox identifiers', () => {
    expect(CURATED_AUDIOBOOKS.length).toBeGreaterThanOrEqual(10)
    const ids = new Set(CURATED_AUDIOBOOKS.map((b) => b.id))
    expect(ids.size).toBe(CURATED_AUDIOBOOKS.length)
  })

  it('parses Archive.org search results cleanly and deduplicates identifiers', () => {
    const parsed = parseArchiveSearch({
      response: {
        docs: [
          { identifier: 'book_1', title: 'Alice', creator: 'Lewis Carroll', runtime: '2:58:51', downloads: 99, description: '<p>Fun classic</p>' },
          { identifier: 'book_1', title: 'Alice duplicate', creator: 'Lewis Carroll' },
          { identifier: 'book_2', title: 'Odyssey', creator: ['Homer', 'Butler'] },
        ],
      },
    })
    expect(parsed.length).toBe(2)
    expect(parsed[0]!.description).toBe('Fun classic')
    expect(parsed[1]!.author).toBe('Homer, Butler')
  })

  it('deduplicates MP3 encodings, prefers 64Kbps MP3, inherits track numbers, and sorts chapters by track', () => {
    const chapters = parseArchiveChapters('alice_in_wonderland_librivox', {
      result: [
        { name: 'wonderland_ch_02.mp3', format: 'VBR MP3', track: '2/12', length: '735.68', size: '11772312', title: 'Chapter 2' },
        { name: 'wonderland_ch_02_64kb.mp3', format: '64Kbps MP3', length: '12:15', size: '5886455' },
        { name: 'wonderland_ch_01.mp3', format: 'VBR MP3', track: '1/12', length: '640.61', size: '10249859', title: 'Chapter 1' },
        { name: 'wonderland_ch_01_64kb.mp3', format: '64Kbps MP3', length: '10:40', size: '5124992' },
        { name: 'wonderland_ch_01.vtt', format: 'WebVTT', size: '1200' },
        { name: 'Alice_djvu.txt', format: 'DjVuTXT', size: '2039' },
        { name: 'readme.txt', format: 'Text', length: '0' },
      ],
    })
    expect(chapters.length).toBe(2)
    expect(chapters[0]!.filename).toBe('wonderland_ch_01_64kb.mp3')
    expect(chapters[0]!.title).toBe('Chapter 1')
    expect(chapters[0]!.durationSec).toBe(640)
    expect(chapters[0]!.url).toBe('https://archive.org/download/alice_in_wonderland_librivox/wonderland_ch_01_64kb.mp3')
    expect(chapters[0]!.subtitleUrl).toBe('https://archive.org/download/alice_in_wonderland_librivox/wonderland_ch_01.vtt')
    expect(chapters[0]!.textUrl).toBeUndefined()
    expect(chapters[1]!.filename).toBe('wonderland_ch_02_64kb.mp3')
    expect(chapters[1]!.title).toBe('Chapter 2')
  })

  it('strips Wikisource navigation headers and footnotes while keeping prose', () => {
    const html = `
      <div class="ws-header">← Chapter 1 | Chapter 2 →</div>
      <div class="wst-header">← Previous Chapter</div>
      <style>.x{color:red}</style>
      <p>Alice was beginning<sup class="reference">[1]</sup> to get very tired.</p>
      <p>Suddenly a White Rabbit ran past&mdash;oh dear!</p>
    `
    const text = extractWikisourceText(html)
    expect(text).not.toContain('Chapter 2')
    expect(text).not.toContain('Previous Chapter')
    expect(text).not.toContain('color:red')
    expect(text).toContain('Alice was beginning to get very tired.')
    expect(text).toContain('White Rabbit ran past—oh dear!')
  })
})
