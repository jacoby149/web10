/** Silent background ground-truth text discovery for audiobooks.
 *
 * Designed for ZERO rate-limit spam (never brute-forces Wikisource with misses):
 * 1. Instant IndexedDB cache hit
 * 2. Exact curated template (`wikisourceTemplate` / `wikisourceSpecial`) with smart
 *    single-number & multi-chapter range extraction from the real MP3 title/filename
 * 3. Conservative Wikisource search fallback for arbitrary Archive.org search results
 * 4. Optional Archive.org sibling full-text file (>= 8 KB)
 * On HTTP 429 or a dropped request it waits before asking again, and never guesses at more titles.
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
  'XXXI', 'XXXII', 'XXXIII', 'XXXIV', 'XXXV', 'XXXVI', 'XXXVII', 'XXXVIII', 'XXXIX', 'XL',
]

export function toRoman(num: number): string {
  if (!Number.isInteger(num) || num <= 0) return String(num)
  return ROMAN_NUMERALS[num] ?? String(num)
}

function isRateLimited(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { status?: number }).status === 429)
}

/** Detect multi-section MP3 ranges like "Chapters 1-3", "01 ... - 02 ...", or "mobydick_059_063_melville". */
export function parseChapterRange(chapterTitle: string, filename = ''): [number, number] | null {
  const fromTitleRange = chapterTitle.match(/\b(?:chapters?|books?|sections?|parts?|letters?)\s+0*(\d{1,3})\s*[-–_]\s*0*(\d{1,3})\b/i)
  if (fromTitleRange) {
    const a = Number(fromTitleRange[1])
    const b = Number(fromTitleRange[2])
    if (a >= 1 && b > a && b - a <= 6) return [a, b]
  }
  const fromFile = filename.match(/(?:_|-)0*(\d{1,3})[-–_]0*(\d{1,3})(?:_|\.|-)/i)
  if (fromFile) {
    const a = Number(fromFile[1])
    const b = Number(fromFile[2])
    if (a >= 1 && b > a && b - a <= 6) return [a, b]
  }
  const fromTitle = chapterTitle.match(/\b0*(\d{1,2})\s+[A-Za-z][^-\n]{2,45}[-–]\s*0*(\d{1,2})\s+[A-Za-z]/)
  if (fromTitle) {
    const a = Number(fromTitle[1])
    const b = Number(fromTitle[2])
    if (a >= 1 && b > a && b - a <= 6) return [a, b]
  }
  return null
}

/** Extract the real 1-based chapter/book/section number from an MP3 title (handles offset intros like `11 - Chapter 12`). */
export function parseChapterNumber(chapterTitle: string, fallbackIndex: number): number {
  const explicit = chapterTitle.match(/\b(?:chapter|book|section|part|letter|stave)\s+0*(\d{1,3})\b/i)
  if (explicit) {
    const n = Number(explicit[1])
    if (n >= 1 && n <= 300) return n
  }
  // Also "11 The Nine Situations", where only a space follows the number.
  const leading = chapterTitle.match(/^\s*0*(\d{1,3})(?:\s*[-–:.]|\s+[A-Za-z])/)
  if (leading) {
    const n = Number(leading[1])
    if (n >= 1 && n <= 300) return n
  }
  return fallbackIndex + 1
}

/** Strip leading track numbers from standalone short-story MP3 titles (`01 - A Scandal in Bohemia` → `A Scandal in Bohemia`). */
export function cleanStandaloneTitle(chapterTitle: string): string {
  return chapterTitle
    .replace(/^\s*\d{1,3}\s*[-–:.]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Render a curated template (`{n}` Arabic or `{R}` Roman) for a real 1-based chapter number. */
export function renderWikisourceTemplate(template: string, chapterNumber: number): string {
  return template
    .replace(/\{n\}/g, String(chapterNumber))
    .replace(/\{R\}/g, toRoman(chapterNumber))
}

/** Expand a book's Chapter-1 Wikisource hint cleanly to any chapter index. */
export function expandWikisourceHint(hint: string, chapterIdx: number, chapterTitle = ''): string[] {
  const num = chapterIdx + 1
  const out: string[] = []
  const add = (title: string): void => {
    const clean = title.trim()
    if (clean && !out.includes(clean)) out.push(clean)
  }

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

  if (chapterIdx === 0) add(hint)
  const stripped = cleanStandaloneTitle(chapterTitle)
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

  const chNum = parseChapterNumber(chapterTitle, chapterIdx)
  const roman = toRoman(chNum).toLowerCase()
  const chPatterns = [
    new RegExp(`\\b(?:chapter|book|part|section|letter|stave)\\s+${chNum}\\b`, 'i'),
    new RegExp(`\\b(?:chapter|book|part|section|letter|stave)\\s+${roman}\\b`, 'i'),
    new RegExp(`/${chNum}$`),
  ]
  if (chPatterns.some((re) => re.test(title))) score += 40

  const cleanCh = cleanStandaloneTitle(chapterTitle)
    .toLowerCase()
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

/** Build ordered exact Wikisource page list for a chapter (supports special overrides, ranges, standalone titles). */
export function resolveExactWikisourcePages(
  book: AudiobookEntry,
  chapter: AudiobookChapter,
  chapterIdx: number,
): string[] {
  const special = book.wikisourceSpecial?.[chapterIdx]
  if (special !== undefined) return [...special]

  if (book.wikisourceTemplate?.includes('{title}')) {
    const clean = cleanStandaloneTitle(chapter.title)
    return clean ? [book.wikisourceTemplate.replace('{title}', () => clean)] : []
  }

  if (book.wikisourceTemplate) {
    const range = parseChapterRange(chapter.title, chapter.filename)
    if (range) {
      const pages: string[] = []
      for (let num = range[0]; num <= range[1]; num++) {
        pages.push(renderWikisourceTemplate(book.wikisourceTemplate, num))
      }
      return pages
    }
    const chNum = parseChapterNumber(chapter.title, chapterIdx)
    return [renderWikisourceTemplate(book.wikisourceTemplate, chNum)]
  }

  return []
}

/** Build fallback deduplicated chapter title candidates (used when no exact template exists). */
export function buildChapterTitleCandidates(
  book: AudiobookEntry,
  chapter: AudiobookChapter,
  chapterIdx: number,
): string[] {
  const exact = resolveExactWikisourcePages(book, chapter, chapterIdx)
  if (exact.length > 0) return exact

  const candidates: string[] = []
  const add = (t: string): void => {
    const clean = t.trim()
    if (clean && !candidates.includes(clean)) candidates.push(clean)
  }
  const chNum = parseChapterNumber(chapter.title, chapterIdx)
  if (book.wikisourceHint) {
    for (const c of expandWikisourceHint(book.wikisourceHint, chNum - 1, chapter.title)) {
      add(c)
    }
  }
  add(`${book.title}/Chapter ${chNum}`)
  add(`${book.title}/Book ${toRoman(chNum)}`)
  return candidates
}

/** Long enough to be a chapter, and not a Wikisource page that only lists a work's editions. */
export function isUsableProse(text: string): boolean {
  const trimmed = text.trim()
  if (/^(?:Versions|Translations) of .{1,160}? include\b/is.test(trimmed)) return false
  if (trimmed.length < 200) return false
  const words = trimmed.split(/\s+/).filter(Boolean)
  return words.length >= 40
}

const TEXT_LOOKUP_TIMEOUT_MS = 8000

/** Link a parent AbortSignal to a soft timeout so slow/hung hosts never stall sync status forever. */
function withTimeoutSignal(parent: AbortSignal | undefined, timeoutMs: number): {
  signal: AbortSignal
  cleanup: () => void
} {
  const ctrl = new AbortController()
  const onParentAbort = (): void => ctrl.abort()
  if (parent?.aborted) {
    ctrl.abort()
  } else if (parent) {
    parent.addEventListener('abort', onParentAbort, { once: true })
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer)
      parent?.removeEventListener('abort', onParentAbort)
    },
  }
}

/** Waits before the second and third try of a curated page. Whisper's own words show meanwhile. */
const PAGE_RETRY_DELAYS_MS = [5000, 20_000]

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const finish = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener('abort', finish, { once: true })
  })
}

async function fetchPageWithRetry(page: string, signal?: AbortSignal): Promise<string | null> {
  for (let attempt = 0; !signal?.aborted; attempt++) {
    const req = withTimeoutSignal(signal, TEXT_LOOKUP_TIMEOUT_MS)
    try {
      return await fetchWikisourcePage(page, req.signal)
    } catch (err) {
      const delay = PAGE_RETRY_DELAYS_MS[attempt]
      if (signal?.aborted) return null
      console.warn('[diggity-sync] Wikisource page failed', { page, attempt, rateLimited: isRateLimited(err), willRetry: delay !== undefined, err })
      if (delay === undefined) return null
      await abortableDelay(delay, signal)
    } finally {
      req.cleanup()
    }
  }
  return null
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

  // 2. Exact curated Wikisource page(s) — single-shot, zero speculative spam, zero 429s!
  if (book.wikisourceSpecial && chapterIdx in book.wikisourceSpecial && book.wikisourceSpecial[chapterIdx]!.length === 0) {
    return null
  }
  const exactPages = resolveExactWikisourcePages(book, chapter, chapterIdx)
  if (exactPages.length > 0) {
    const parts: string[] = []
    const labels: string[] = []
    let missed = false
    for (const page of exactPages) {
      if (signal?.aborted) return null
      const text = await fetchPageWithRetry(page, signal)
      if (text === null) {
        missed = true
      } else if (isUsableProse(text)) {
        parts.push(text)
        labels.push(page)
      }
    }
    if (signal?.aborted) return null
    if (parts.length > 0) {
      const combined = parts.join('\n\n')
      const label = labels.join(' + ')
      // Never save half a chapter: the missing pages would stay missing on every later visit.
      if (!missed) await putCachedText({ text: combined, title: label, source: 'wikisource' }, book.id, chapter.filename)
      return { text: combined, title: label, source: 'wikisource' }
    }
    // If a curated book's exact page missed (e.g. Meditations Intro), skip search fallback.
    if (book.wikisourceTemplate) return null
  }

  // 3. Conservative Wikisource search fallback for arbitrary searched Archive.org books.
  const chNum = parseChapterNumber(chapter.title, chapterIdx)
  const query = `${book.title} Chapter ${chNum}`
  const searchReq = withTimeoutSignal(signal, TEXT_LOOKUP_TIMEOUT_MS)
  try {
    const hits = await searchWikisource(query, searchReq.signal)
    const ranked = hits
      .map((hit) => ({ hit, score: scoreWikisourceHit(hit, book.title, chapter.title, chapterIdx) }))
      .filter((item) => item.score >= 30)
      .sort((a, b) => b.score - a.score)

    for (const item of ranked.slice(0, 1)) {
      if (signal?.aborted) return null
      const pageReq = withTimeoutSignal(signal, TEXT_LOOKUP_TIMEOUT_MS)
      try {
        const text = await fetchWikisourcePage(item.hit.title, pageReq.signal)
        if (isUsableProse(text)) {
          await putCachedText({ text, title: item.hit.title, source: 'wikisource' }, book.id, chapter.filename)
          return { text, title: item.hit.title, source: 'wikisource' }
        }
      } catch (err) {
        if (isRateLimited(err)) {
          console.warn('[diggity-sync] Wikisource rate-limited (429) during search fetch', { page: item.hit.title })
          return null
        }
      } finally {
        pageReq.cleanup()
      }
    }
  } catch (err) {
    if (isRateLimited(err)) {
      console.warn('[diggity-sync] Wikisource rate-limited (429) during search', { query })
      return null
    }
  } finally {
    searchReq.cleanup()
  }

  // 4. Optional Archive.org sibling full-text file (>= 8 KB).
  if (chapter.textUrl && !signal?.aborted) {
    const txtReq = withTimeoutSignal(signal, TEXT_LOOKUP_TIMEOUT_MS)
    try {
      const res = await fetch(chapter.textUrl, { signal: txtReq.signal })
      if (res.ok) {
        const text = await res.text()
        if (isUsableProse(text)) {
          await putCachedText({ text, title: chapter.title, source: 'archive' }, book.id, chapter.filename)
          return { text, title: chapter.title, source: 'archive' }
        }
      }
    } catch {
      // Silent fallback to Whisper-only.
    } finally {
      txtReq.cleanup()
    }
  }

  return null
}
