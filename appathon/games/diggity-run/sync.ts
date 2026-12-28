/** Pure time-sync, phrase chunking, chaptering, and alignment helpers for Diggity Run.
 *
 * The core invariant for real audiobook playback is that the audio clock
 * (`audio.currentTime`) is the single source of truth — every platform lives in
 * seconds (`startSec`, `endSec`), never drifting pixels.
 */

export interface PhraseCue {
  index: number
  text: string
  startSec: number
  endSec: number
  sentenceEnd: boolean
  paragraphEnd: boolean
  hasStar: boolean
}

export interface TextChapter {
  index: number
  title: string
  text: string
  wordCount: number
}

export interface AlignmentOptions {
  /** Total audio duration in seconds. */
  durationSec: number
  /** Manual shift in seconds (positive delays text when narrator has an intro). */
  offsetSec?: number
  /** Optional intro skip before the first phrase begins (e.g. LibriVox disclaimer). */
  introSec?: number
}

const END_PUNCT_RE = /[.!?]["'”’)\]]*$/
const PAUSE_PUNCT_RE = /[,;:—–-]["'”’)\]]*$/

/** Clean Wikisource/Gutenberg markup without destroying paragraph breaks. */
export function cleanBookText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    // Strip Project Gutenberg header/footer markers if a user drops a full PG .txt
    .replace(/[\s\S]*?\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^*\n]*\*\*\*/i, '')
    .replace(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[\s\S]*/i, '')
    .replace(/==+[^=]+==+/g, '\n\n')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Group raw text into readable 2–5 word phrases that break naturally on punctuation. */
export function splitIntoPhrases(
  raw: string,
  opts?: { minWords?: number; maxWords?: number; maxChars?: number },
): Array<{ text: string; sentenceEnd: boolean; paragraphEnd: boolean }> {
  const minWords = opts?.minWords ?? 2
  const maxWords = opts?.maxWords ?? 4
  const maxChars = opts?.maxChars ?? 28
  const cleaned = cleanBookText(raw)
  if (!cleaned) {
    return [{ text: 'Press play to begin.', sentenceEnd: true, paragraphEnd: true }]
  }

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  const phrases: Array<{ text: string; sentenceEnd: boolean; paragraphEnd: boolean }> = []

  for (const para of paragraphs) {
    const words = para.split(' ').filter(Boolean)
    let buf: string[] = []
    let bufLen = 0

    const flush = (sentenceEnd: boolean, paragraphEnd: boolean): void => {
      if (buf.length === 0) return
      phrases.push({ text: buf.join(' '), sentenceEnd, paragraphEnd })
      buf = []
      bufLen = 0
    }

    for (let i = 0; i < words.length; i++) {
      const w = words[i]!
      const isLast = i === words.length - 1
      const endsSentence = END_PUNCT_RE.test(w)
      const endsClause = PAUSE_PUNCT_RE.test(w)
      const projectedLen = bufLen + (buf.length > 0 ? 1 : 0) + w.length

      if (buf.length >= maxWords || (buf.length >= minWords && projectedLen > maxChars)) {
        flush(false, false)
      }

      buf.push(w)
      bufLen += (buf.length > 1 ? 1 : 0) + w.length

      if (endsSentence) {
        flush(true, isLast)
      } else if (endsClause && buf.length >= minWords) {
        flush(false, isLast)
      } else if (isLast) {
        flush(false, true)
      }
    }
  }

  return phrases.length > 0
    ? phrases
    : [{ text: 'Press play to begin.', sentenceEnd: true, paragraphEnd: true }]
}

/** Split text into full natural sentences for sentence-level TTS narration. */
export function splitIntoSentences(raw: string): string[] {
  const cleaned = cleanBookText(raw).replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return []
  const matches = cleaned.match(/[^.!?]+(?:[.!?]+["'”’)\]]*|$)/g)
  return (matches ?? [cleaned]).map((s) => s.trim()).filter(Boolean)
}

/** Split a full book (e.g. a dropped Gutenberg .txt file) into navigable chapters. */
export function splitIntoChapters(raw: string, targetWords = 750): TextChapter[] {
  const cleaned = cleanBookText(raw)
  if (!cleaned) {
    return [{ index: 0, title: 'Chapter 1', text: '', wordCount: 0 }]
  }

  // First try splitting on explicit CHAPTER / BOOK / PART headings.
  const headingRe = /^(?:(?:chapter|book|part|act|canto|section|letter)\s+(?:[ivxlcdm]+|\d+|[a-z]+)\b[^\n]{0,60}|[IVXLCDM]+\.\s*[^\n]{0,40})$/gim
  const splits: Array<{ title: string; start: number }> = []
  let m: RegExpExecArray | null
  while ((m = headingRe.exec(cleaned)) !== null) {
    splits.push({ title: m[0].trim().replace(/\s+/g, ' '), start: m.index })
  }

  if (splits.length >= 2) {
    const chapters: TextChapter[] = []
    if (splits[0]!.start > 180) {
      const prelude = cleaned.slice(0, splits[0]!.start).trim()
      const wc = prelude.split(/\s+/).filter(Boolean).length
      if (wc >= 30) chapters.push({ index: chapters.length, title: 'Opening', text: prelude, wordCount: wc })
    }
    for (let i = 0; i < splits.length; i++) {
      const start = splits[i]!.start
      const end = i + 1 < splits.length ? splits[i + 1]!.start : cleaned.length
      const slice = cleaned.slice(start, end).trim()
      const wc = slice.split(/\s+/).filter(Boolean).length
      if (wc >= 15) {
        chapters.push({
          index: chapters.length,
          title: splits[i]!.title.slice(0, 56),
          text: slice,
          wordCount: wc,
        })
      }
    }
    if (chapters.length >= 2) return chapters
  }

  // Fallback: chunk by paragraph boundaries into comfortable ~750-word chapters.
  const paragraphs = cleaned.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  const out: TextChapter[] = []
  let cur: string[] = []
  let curWords = 0

  const flush = (): void => {
    if (cur.length === 0) return
    const text = cur.join('\n\n')
    out.push({
      index: out.length,
      title: `Part ${out.length + 1}`,
      text,
      wordCount: curWords,
    })
    cur = []
    curWords = 0
  }

  for (const para of paragraphs) {
    const wc = para.split(/\s+/).filter(Boolean).length
    if (curWords > 0 && curWords + wc > targetWords) flush()
    cur.push(para)
    curWords += wc
  }
  flush()
  return out.length > 0 ? out : [{ index: 0, title: 'Part 1', text: cleaned, wordCount: cleaned.split(/\s+/).length }]
}

/** Rough speaking weight in arbitrary units (characters + syllables + pause weights). */
function spokenWeight(text: string, sentenceEnd: boolean, paragraphEnd: boolean): number {
  const letters = text.replace(/[^a-zA-Z0-9]/g, '').length
  const commas = (text.match(/[,;:—–]/g) ?? []).length
  const pauses = commas * 3.5 + (sentenceEnd ? 7.5 : 0) + (paragraphEnd ? 5.5 : 0)
  return Math.max(4, letters + pauses)
}

/** Align phrases onto an audiobook chapter's duration using speaking-weight proportions.
 * Keeps `startSec`/`endSec` monotonically increasing and offset-adjustable. */
export function estimatePhraseTimings(
  phrases: Array<{ text: string; sentenceEnd: boolean; paragraphEnd: boolean }>,
  opts: AlignmentOptions,
): PhraseCue[] {
  const totalDur = Math.max(1, opts.durationSec)
  const intro = Math.max(0, Math.min(totalDur * 0.25, opts.introSec ?? 0))
  const offset = opts.offsetSec ?? 0
  const usable = Math.max(1, totalDur - intro)

  const weights = phrases.map((p) => spokenWeight(p.text, p.sentenceEnd, p.paragraphEnd))
  const sum = weights.reduce((a, b) => a + b, 0) || 1

  let cursor = intro + offset
  return phrases.map((p, index) => {
    const dur = Math.max(0.45, (weights[index]! / sum) * usable)
    const startSec = cursor
    const endSec = cursor + dur
    cursor = endSec
    return {
      index,
      text: p.text,
      startSec,
      endSec,
      sentenceEnd: p.sentenceEnd,
      paragraphEnd: p.paragraphEnd,
      hasStar: index >= 1 && (index % 3 === 0 || p.sentenceEnd),
    }
  })
}

/** Generate rhythmic phrase cues when there is no MP3 (text-only / TTS mode). */
export function buildWpmCues(
  phrases: Array<{ text: string; sentenceEnd: boolean; paragraphEnd: boolean }>,
  wpm = 175,
): PhraseCue[] {
  const safeWpm = Math.max(90, Math.min(360, wpm))
  const secPerWord = 60 / safeWpm
  let cursor = 0.6
  return phrases.map((p, index) => {
    const wc = p.text.split(/\s+/).filter(Boolean).length
    const pause = p.paragraphEnd ? 0.55 : p.sentenceEnd ? 0.35 : 0.08
    const dur = Math.max(1.05, wc * secPerWord + pause)
    const cue: PhraseCue = {
      index,
      text: p.text,
      startSec: cursor,
      endSec: cursor + dur,
      sentenceEnd: p.sentenceEnd,
      paragraphEnd: p.paragraphEnd,
      hasStar: index >= 1 && (index % 3 === 0 || p.sentenceEnd),
    }
    cursor += dur
    return cue
  })
}

/** Generate soothing ambient skyline beat-cues when an audiobook has no text loaded. */
export function buildBeatCues(durationSec: number, tempoSec = 2.05): PhraseCue[] {
  const dur = Math.max(12, durationSec)
  const step = Math.max(1.1, Math.min(3.5, tempoSec))
  const count = Math.ceil(dur / step)
  const cues: PhraseCue[] = []
  for (let i = 0; i < count; i++) {
    const startSec = i * step
    cues.push({
      index: i,
      text: '',
      startSec,
      endSec: Math.min(dur, startSec + step),
      sentenceEnd: (i + 1) % 4 === 0,
      paragraphEnd: false,
      hasStar: i >= 1 && i % 2 === 0,
    })
  }
  return cues
}

/** Validate and parse an optional forced-alignment JSON cue file (`[[start, end, text]]` or objects). */
export function parseCueTrack(raw: unknown): PhraseCue[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const out: PhraseCue[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    let startSec = NaN
    let endSec = NaN
    let text = ''
    if (Array.isArray(item) && item.length >= 3) {
      startSec = Number(item[0])
      endSec = Number(item[1])
      text = String(item[2] ?? '').trim()
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>
      startSec = Number(obj.startSec ?? obj.start)
      endSec = Number(obj.endSec ?? obj.end)
      text = String(obj.text ?? '').trim()
    }
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
      return null
    }
    out.push({
      index: i,
      text,
      startSec,
      endSec,
      sentenceEnd: END_PUNCT_RE.test(text),
      paragraphEnd: false,
      hasStar: i >= 1 && (i % 3 === 0 || END_PUNCT_RE.test(text)),
    })
  }
  return out
}

/** Apply a live manual sync offset (in seconds) without mutating source cues. */
export function shiftCues(cues: PhraseCue[], deltaSec: number): PhraseCue[] {
  if (deltaSec === 0) return cues
  return cues.map((c) => ({ ...c, startSec: c.startSec + deltaSec, endSec: c.endSec + deltaSec }))
}

/** Binary search for the active cue index at `timeSec`. Returns -1 before the first cue. */
export function findActiveCueIndex(cues: readonly PhraseCue[], timeSec: number): number {
  if (cues.length === 0) return -1
  if (timeSec < cues[0]!.startSec) return -1
  if (timeSec >= cues[cues.length - 1]!.endSec) return cues.length - 1
  let lo = 0
  let hi = cues.length - 1
  let best = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid]!.startSec <= timeSec) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return best
}

/** Parse Archive.org duration strings (`"640.61"`, `"10:40"`, `"1:02:03"`) into seconds. */
export function parseDurationSec(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw
  if (typeof raw !== 'string') return 0
  const s = raw.trim()
  if (!s) return 0
  if (s.includes(':')) {
    const parts = s.split(':').map((p) => Number(p))
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0
    if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!
    if (parts.length === 2) return parts[0]! * 60 + parts[1]!
    return 0
  }
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Format seconds cleanly as `M:SS` or `H:MM:SS`. */
export function formatClock(rawSec: number): string {
  const sec = Math.max(0, Math.floor(Number.isFinite(rawSec) ? rawSec : 0))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}
