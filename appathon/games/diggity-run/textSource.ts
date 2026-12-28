/** Silent background ground-truth text discovery for audiobooks.
 *
 * Never blocks playback and never nags the user: tries cached text first,
 * then Archive.org sibling subtitles/text, then Wikisource chapter pages
 * derived from `wikisourceHint` or verified search hits.
 */

import {
  fetchWikisourcePage,
  searchWikisource,
  type AudiobookChapter,
  type AudiobookEntry,
  type WikisourceHit,
} from './catalog'
import { getCachedText, putCachedText } from './cueCache'

export interface ResolvedChapterText {
  text: string
  title: string
  source: 'cache' | 'wikisource' | 'archive'
}

const ROMAN_NUMERALS = [
  '', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X',
  'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX',
  'XXI', 'XXII', 'XXIII', 'XXIV', 'XXV', 'XXVI', 'XXVII', 'XXVIII', 'XXIX', 'XXX',
]

export function toRoman(num: number): string {
  if (!Number.isInteger(num) || num <= 0) return String(num)
  return ROMAN_NUMERALS[num] ?? String(num)
}

/** Detect multi-section MP3 ranges like "1 Laying Plans - 2 Waging War" or "art_of_war_01-02_sun_tzu". */
export function parseChapterRange(chapterTitle: string, filename = ''): [number, number] | null {
  const fromFile = filename.match(/(?:_|-)0*(\d{1,2})[-–]0*(\d{1,2})(?:_|\.|-)/i)
  if (fromFile) {
    const a = Number(fromFile[1])
    const b = Number(fromFile[2])
    if (a >= 1 && b > a && b - a <= 4) return [a, b]
  }
  const fromTitle = chapterTitle.match(/\b(\d{1,2})\s+[A-Za-z][^-\n]{2,40}[-–]\s*(\d{1,2})\s+[A-Za-z]/)
  if (fromTitle) {
    const a = Number(fromTitle[1])
    const b = Number(fromTitle[2])
    if (a >= 1 && b > a && b - a <= 4) return [a, b]
  }
  return null
}

/** Expand a book's Chapter-1 Wikisource hint cleanly to any chapter number (1-based). */
export function expandWikisourceHint(hint: string, chapterIdx: number, chapterTitle = ''): string[] {
  const num = chapterIdx + 1
  const out: string[] = []
  const add = (title: string): void => {
    const clean = title.trim()
    if (clean && !out.includes(clean)) out.push(clean)
  }

  // Handle "Title/Chapter 1", "Title/Letter 1", "Title/Book I", "Title/Section I"
  const arabicMatch = hint.match(/^(.*?\b(?:Chapter|Letter|Book|Section|Part|Act|Stave)\s+)(\d+)(\b.*)$/i)
  if (arabicMatch) {
    const [, prefix, , suffix] = arabicMatch
    add(`${prefix}${num}${suffix}`)
    add(`${prefix}${toRoman(num)}${suffix}`)
    return out
  }

  const romanMatch = hint.match(/^(.*?\b(?:Chapter|Letter|Book|Section|Part|Act|Stave)\s+)([IVXLCDM]+)(\b.*)$/i)
  if (romanMatch) {
    const [, prefix, , suffix] = romanMatch
    add(`${prefix}${toRoman(num)}${suffix}`)
    add(`${prefix}${num}${suffix}`)
    return out
  }

  // Handle standalone short stories like Sherlock Holmes ("A Scandal in Bohemia").
  if (chapterIdx === 0) add(hint)
  const stripped = chapterTitle.replace(/^\d+[\s._:-]+/, '').replace(/^(?:chapter|book|part)\s+[\divxlcdm]+[\s._:-]*/i, '').trim()
  if (stripped.length >= 4) add(stripped)
  return out
}

const JUNK_WIKISOURCE_RE = /(?:^|\b)(?:user|talk|wikisource|index|author|category|template|help|disambiguation|translations?|portal):|\(disambiguation\)|\/contents$|\bnotes\b|\bindex\b|\bpreface\b/i

/** Score a Wikisource search hit so we avoid commentary, disambiguation, and wrong books. */
export function scoreWikisourceHit(
  hit: WikisourceHit,
  bookTitle: string,
  chapterTitle: string,
  chapterIdx: number,
): number {
  const title = hit.title.trim()
  if (!title || JUNK_WIKISOURCE_RE.test(title)) return -100
  if (hit.size > 0 && hit.size < 400) return -50

  let score = 0
  const lowTitle = title.toLowerCase()
  const normBook = bookTitle.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const bookWords = normBook.split(' ').filter((w) => w.length >= 3 && !['the', 'and', 'for'].includes(w))

  if (bookWords.length > 0) {
    const matched = bookWords.filter((w) => lowTitle.includes(w)).length
    if (matched === 0) score -= 25
    else score += (matched / bookWords.length) * 35
  }

  const chNum = chapterIdx + 1
  const roman = toRoman(chNum).toLowerCase()
  const chPatterns = [
    new RegExp(`\\b(?:chapter|book|part|section|letter|stave)\\s+${chNum}\\b`, 'i'),
    new RegExp(`\\b(?:chapter|book|part|section|letter|stave)\\s+${roman}\\b`, 'i'),
    new RegExp(`/${chNum}$`),
  ]
  if (chPatterns.some((re) => re.test(title))) score += 40

  const cleanCh = chapterTitle
    .toLowerCase()
    .replace(/^\d+[\s._:-]+/, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const chWords = cleanCh.split(' ').filter((w) => w.length >= 4 && !['chapter', 'part', 'book', 'section'].includes(w))
  if (chWords.length > 0) {
    const matchedCh = chWords.filter((w) => lowTitle.includes(w)).length
    score += (matchedCh / chWords.length) * 25
  }

  if (hit.size >= 1500 && hit.size <= 120_000) score += 10
  return score
}

/** Build ordered Wikisource page candidates to try silently for a chapter. */
export function buildChapterTitleCandidates(
  book: AudiobookEntry,
  chapter: AudiobookChapter,
  chapterIdx: number,
): string[] {
  const candidates: string[] = []
  const add = (t: string): void => {
    const clean = t.trim()
    if (clean && !candidates.includes(clean)) candidates.push(clean)
  }

  if (book.wikisourceHint) {
    for (const c of expandWikisourceHint(book.wikisourceHint, chapterIdx, chapter.title)) {
      add(c)
    }
  }

  const num = chapterIdx + 1
  add(`${book.title}/Chapter ${num}`)
  add(`${book.title}/Chapter ${toRoman(num)}`)
  add(`${book.title}/Book ${toRoman(num)}`)
  return candidates
}

function isUsableProse(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length < 220) return false
  const words = trimmed.split(/\s+/).filter(Boolean)
  return words.length >= 45
}

/** Silently resolve the best public-domain ground-truth text for an audiobook chapter. */
export async function resolveChapterText(
  book: AudiobookEntry,
  chapter: AudiobookChapter,
  chapterIdx: number,
  signal?: AbortSignal,
): Promise<ResolvedChapterText | null> {
  if (signal?.aborted) return null

  // 1. Instant IndexedDB cache hit.
  const cached = await getCachedText(book.id, chapter.filename)
  if (cached && isUsableProse(cached.text)) {
    return { text: cached.text, title: cached.title, source: 'cache' }
  }
  if (signal?.aborted) return null

  // 2. Direct candidate lookup on Wikisource (fast & exact for curated classics).
  //    Supports multi-section MP3 chapters like Art of War's "1 Laying Plans - 2 Waging War"!
  const range = parseChapterRange(chapter.title, chapter.filename)
  if (range && book.wikisourceHint) {
    const parts: string[] = []
    const labels: string[] = []
    for (let num = range[0]; num <= range[1]; num++) {
      if (signal?.aborted) return null
      const sectionCandidates = expandWikisourceHint(book.wikisourceHint, num - 1, chapter.title)
      for (const title of sectionCandidates) {
        try {
          const text = await fetchWikisourcePage(title, signal)
          if (isUsableProse(text)) {
            parts.push(text)
            labels.push(title)
            break
          }
        } catch {
          // Try next numeral variant silently.
        }
      }
    }
    if (parts.length > 0) {
      const combined = parts.join('\n\n')
      const label = labels.join(' + ')
      await putCachedText({ text: combined, title: label, source: 'wikisource' }, book.id, chapter.filename)
      return { text: combined, title: label, source: 'wikisource' }
    }
  }

  const candidates = buildChapterTitleCandidates(book, chapter, chapterIdx)
  for (const title of candidates) {
    if (signal?.aborted) return null
    try {
      const text = await fetchWikisourcePage(title, signal)
      if (isUsableProse(text)) {
        await putCachedText({ text, title, source: 'wikisource' }, book.id, chapter.filename)
        return { text, title, source: 'wikisource' }
      }
    } catch {
      // Try next candidate silently.
    }
  }

  // 3. Wikisource search fallback for any arbitrary Archive.org search result.
  const queries = [
    `${book.title} Chapter ${chapterIdx + 1}`,
    chapter.title && !/^chapter\s+\d+$/i.test(chapter.title.trim())
      ? `${book.title} ${chapter.title.replace(/^\d+[\s._:-]+/, '').slice(0, 40)}`
      : '',
  ].filter(Boolean)

  for (const q of queries) {
    if (signal?.aborted) return null
    try {
      const hits = await searchWikisource(q, signal)
      const ranked = hits
        .map((hit) => ({ hit, score: scoreWikisourceHit(hit, book.title, chapter.title, chapterIdx) }))
        .filter((item) => item.score >= 30)
        .sort((a, b) => b.score - a.score)

      for (const item of ranked.slice(0, 2)) {
        if (signal?.aborted) return null
        try {
          const text = await fetchWikisourcePage(item.hit.title, signal)
          if (isUsableProse(text)) {
            await putCachedText({ text, title: item.hit.title, source: 'wikisource' }, book.id, chapter.filename)
            return { text, title: item.hit.title, source: 'wikisource' }
          }
        } catch {
          // Try next hit silently.
        }
      }
    } catch {
      // Continue silently.
    }
  }

  // 4. Optional Archive.org sibling full-text file (only if present & substantial).
  if (chapter.textUrl && !signal?.aborted) {
    try {
      const res = await fetch(chapter.textUrl, { signal })
      if (res.ok) {
        const text = await res.text()
        if (isUsableProse(text)) {
          await putCachedText({ text, title: chapter.title, source: 'archive' }, book.id, chapter.filename)
          return { text, title: chapter.title, source: 'archive' }
        }
      }
    } catch {
      // Silent fallback to Whisper-only or ambient visualizer.
    }
  }

  return null
}
