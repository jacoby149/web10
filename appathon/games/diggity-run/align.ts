/** Pure fuzzy anchor alignment, Whisper chunk merging, and SRT/VTT cue parsing.
 *
 * The core idea: use Whisper purely as a **noisy clock**, and keep the clean
 * public-domain book text as the **display truth**.
 * - Common English words yield 85–95% anchors even with quantized `whisper-tiny.en`.
 * - LibriVox intro/outro disclaimers fail to match the book text and are skipped cleanly.
 * - Unmatched proper nouns or archaic words are interpolated strictly between
 *   neighboring anchors, so timing never drifts across a chapter.
 * - Printed text the narrator never reads (footnotes, commentary, Chinese source text) is
 *   dropped, and words the narrator adds are shown as heard.
 * - Audio not transcribed yet gets blank platforms, never guessed text.
 * - If the anchor match ratio is too low (e.g., wrong translation/edition), we
 *   fall back to Whisper's own timestamped transcript instead of showing garbage.
 */

import {
  buildBeatCues,
  spokenWeight,
  splitIntoPhrases,
  type PhraseCue,
} from './sync'

export interface TimedToken {
  text: string
  startSec: number
  endSec: number
}

export type AlignmentSource = 'aligned' | 'whisper' | 'estimated' | 'subtitle'

export interface AlignmentResult {
  cues: PhraseCue[]
  source: AlignmentSource
  matchRatio: number
  anchorCount: number
  introEndSec: number
  matchedEndSec: number
}

export interface AlignOptions {
  /** Minimum fraction of evaluated Whisper tokens that must match ground truth. */
  minMatchRatio?: number
  /** Minimum number of monotonic anchors required before trusting ground-truth alignment. */
  minAnchors?: number
  /** Ignore bigrams that occur more than this many times in the ground-truth text. */
  maxBigramFreq?: number
}

const END_PUNCT_RE = /[.!?]["'”’)\]]*$/
const PAUSE_PUNCT_RE = /[,;:—–-]["'”’)\]]*$/

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15',
  sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20',
  first: '1', second: '2', third: '3', fourth: '4', fifth: '5',
  sixth: '6', seventh: '7', eighth: '8', ninth: '9', tenth: '10',
  i: '1', ii: '2', iii: '3', iv: '4', v: '5',
  vi: '6', vii: '7', viii: '8', ix: '9', x: '10',
  xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15',
}

/** Normalize a word so punctuation, diacritics, casing, and minor number forms match cleanly. */
export function normalizeToken(raw: string): string {
  const clean = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/^&$/, 'and')
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9']/g, '')
    .replace(/^'+|'+$/g, '')
    .replace(/'s$/, '')
  if (!clean) return ''
  // Keep pronoun "i" as "i" rather than folding it to "1" when standing alone in prose.
  if (clean === 'i') return 'i'
  return NUMBER_WORDS[clean] ?? clean
}

/** Convert Whisper segment/word entries into flat monotonic word-level TimedTokens. */
export function expandWhisperTokens(chunks: readonly TimedToken[]): TimedToken[] {
  const out: TimedToken[] = []
  for (const chunk of chunks) {
    const start = Number.isFinite(chunk.startSec) ? Math.max(0, chunk.startSec) : 0
    const end = Number.isFinite(chunk.endSec) && chunk.endSec > start ? chunk.endSec : start + 0.25
    const parts = chunk.text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
    if (parts.length === 0) continue
    if (parts.length === 1) {
      out.push({ text: parts[0]!, startSec: start, endSec: end })
      continue
    }
    const weights = parts.map((w) =>
      Math.max(1, w.replace(/[^a-zA-Z0-9]/g, '').length) +
      (END_PUNCT_RE.test(w) ? 5 : PAUSE_PUNCT_RE.test(w) ? 2.5 : 0))
    const total = weights.reduce((a, b) => a + b, 0) || 1
    const span = end - start
    let cursor = start
    for (let i = 0; i < parts.length; i++) {
      const dur = (weights[i]! / total) * span
      out.push({ text: parts[i]!, startSec: cursor, endSec: cursor + dur })
      cursor += dur
    }
  }
  return out
}

/** Merge a newly transcribed overlapping window into an existing token stream without duplicates. */
export function mergeWhisperChunks(
  existing: readonly TimedToken[],
  incoming: readonly TimedToken[],
  windowStartSec: number,
  windowEndSec: number,
): TimedToken[] {
  const cleanIncoming = expandWhisperTokens(incoming)
    .filter((t) => {
      const mid = (t.startSec + t.endSec) * 0.5
      return mid >= windowStartSec - 0.05 && mid <= windowEndSec + 0.05
    })
  const kept = existing.filter((t) => {
    const mid = (t.startSec + t.endSec) * 0.5
    return mid < windowStartSec - 0.05 || mid > windowEndSec + 0.05
  })
  return [...kept, ...cleanIncoming].sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec)
}

interface Anchor {
  wIdx: number
  gIdx: number
  weight: number
}

/** Cost of leaving the current text/audio diagonal. A long jump over unread commentary is allowed,
 *  but it has to be paid for by more than one matching word pair on the other side. */
function jumpCost(dw: number, dg: number): number {
  const shift = Math.abs(dg - dw)
  return shift <= 2 ? 0 : Math.min(3, 0.4 + 0.3 * Math.log2(shift))
}

/** Highest-scoring strictly increasing chain of anchors. */
function bestChain(anchors: readonly Anchor[]): Anchor[] {
  const sorted = [...anchors].sort((a, b) => a.wIdx - b.wIdx || a.gIdx - b.gIdx)
  const n = sorted.length
  if (n <= 1) return sorted
  const best = new Float64Array(n)
  const parent = new Int32Array(n).fill(-1)
  const LOOKBACK = 300
  let bestEnd = 0
  // Best chain end that has slid out of the lookback, so a long unmatched stretch can't lose the chapter so far.
  let bestOld = -1

  for (let i = 0; i < n; i++) {
    const ai = sorted[i]!
    const lo = Math.max(0, i - LOOKBACK)
    if (lo > 0 && (bestOld < 0 || best[lo - 1]! > best[bestOld]!)) bestOld = lo - 1
    let score = ai.weight
    let prev = -1
    const consider = (j: number): void => {
      const aj = sorted[j]!
      if (aj.wIdx >= ai.wIdx || aj.gIdx >= ai.gIdx) return
      const cand = best[j]! + ai.weight - jumpCost(ai.wIdx - aj.wIdx, ai.gIdx - aj.gIdx)
      if (cand > score) {
        score = cand
        prev = j
      }
    }
    for (let j = i - 1; j >= lo; j--) consider(j)
    if (bestOld >= 0) consider(bestOld)
    best[i] = score
    parent[i] = prev
    if (score > best[bestEnd]!) bestEnd = i
  }

  const chain: Anchor[] = []
  for (let cur = bestEnd; cur >= 0; cur = parent[cur]!) chain.push(sorted[cur]!)
  return chain.reverse()
}

/** Same word allowing for small spelling or hearing differences ("rabit", "travelled", "colour"). */
export function similarWords(a: string, b: string): boolean {
  if (a === b) return a.length > 0
  const longest = Math.max(a.length, b.length)
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 2) return false
  const limit = longest >= 8 ? 2 : 1
  // Cheap reject: real variants share a first or last letter, and this runs millions of times.
  if (a[0] !== b[0] && a[a.length - 1] !== b[b.length - 1]) return false
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
    }
    row = next
  }
  return row[b.length]! <= limit
}

type Pair = { wIdx: number; gIdx: number }

/** Whether a stretch of text is about as long as what was heard there, rather than unread material. */
function comparableGap(wGap: number, gGap: number): boolean {
  return gGap <= wGap * 2 + 4 && wGap <= gGap * 2 + 4
}

const EXTEND_STEPS = [[0, 0], [1, 1], [0, 1], [1, 0], [1, 2], [2, 1], [2, 2]] as const

/** Walk outward from an anchor, tolerating a misheard or missing word or two. */
function extend(
  wNorms: readonly string[],
  gNorms: readonly string[],
  from: Pair,
  dir: 1 | -1,
  wStop: number,
  gStop: number,
): Pair[] {
  const out: Pair[] = []
  let w = from.wIdx + dir
  let g = from.gIdx + dir
  const inside = (wi: number, gi: number): boolean => (dir > 0 ? wi < wStop && gi < gStop : wi > wStop && gi > gStop)
  while (inside(w, g)) {
    const step = EXTEND_STEPS.find(([dw, dg]) =>
      inside(w + dw * dir, g + dg * dir) && similarWords(wNorms[w + dw * dir]!, gNorms[g + dg * dir]!))
    if (!step) break
    w += step[0] * dir
    g += step[1] * dir
    out.push({ wIdx: w, gIdx: g })
    w += dir
    g += dir
  }
  return dir > 0 ? out : out.reverse()
}

const STOPWORDS = new Set([
  'the', 'of', 'to', 'and', 'a', 'in', 'is', 'it', 'that', 'for', 'on', 'as', 'with',
  'at', 'by', 'from', 'or', 'an', 'be', 'this', 'are', 'was', 'were', 'have', 'has',
  'had', 'not', 'but', 'if', 'his', 'her', 'its', 'he', 'she', 'they', 'we', 'you',
  'which', 'who', 'will', 'would', 'can', 'so', 'no', 'more', 'all', 'been', 'into',
])

/** True when an anchor sits right beside another anchor on roughly the same diagonal. */
function nearDiagonal(a: Anchor, b: Anchor): boolean {
  const dw = Math.abs(b.wIdx - a.wIdx)
  const dg = Math.abs(b.gIdx - a.gIdx)
  return dw <= 8 && dg <= 8 && Math.abs(dw - dg) <= 3
}

/** Find monotonic matching word pairs between what Whisper heard and the book text. */
function findMonotonicAnchors(
  wNorms: readonly string[],
  gNorms: readonly string[],
  maxBigramFreq: number,
): Pair[] {
  const bigramPos = new Map<string, number[]>()
  for (let g = 0; g + 1 < gNorms.length; g++) {
    const key = `${gNorms[g]} ${gNorms[g + 1]}`
    const list = bigramPos.get(key)
    if (list) list.push(g)
    else bigramPos.set(key, [g])
  }

  const raw: Anchor[] = []
  for (let w = 0; w + 1 < wNorms.length; w++) {
    const a = wNorms[w]!
    const b = wNorms[w + 1]!
    const positions = bigramPos.get(`${a} ${b}`)
    if (!positions || positions.length > maxBigramFreq) continue
    // Stopword-only bigrams ("this is", "to the") shouldn't pull a disclaimer onto unread footnotes.
    const bothStop = STOPWORDS.has(a) && STOPWORDS.has(b)
    // Rarer content bigrams carry stronger positional confidence.
    const weight = bothStop ? 0.5 : 2 + 1 / positions.length
    for (const g of positions) raw.push({ wIdx: w, gIdx: g, weight })
  }

  const chained = bestChain(raw)
  // Drop isolated accidental matches (e.g. a lone "this is" or "in the" inside a LibriVox intro
  // jumping into unread commentary); require at least one nearby agreeing neighbor on the diagonal.
  const chain = chained.length >= 2
    ? chained.filter((a, i) =>
        (i > 0 && nearDiagonal(chained[i - 1]!, a)) ||
        (i + 1 < chained.length && nearDiagonal(a, chained[i + 1]!)))
    : chained
  if (chain.length === 0) return []

  // Each anchor is a word pair, so both of its words are matched.
  const seeds: Pair[] = []
  for (const a of chain) {
    for (const p of [{ wIdx: a.wIdx, gIdx: a.gIdx }, { wIdx: a.wIdx + 1, gIdx: a.gIdx + 1 }]) {
      const prev = seeds[seeds.length - 1]
      if (!prev || (p.wIdx > prev.wIdx && p.gIdx > prev.gIdx)) seeds.push(p)
    }
  }

  const matched: Pair[] = extend(wNorms, gNorms, seeds[0]!, -1, -1, -1)
  for (let i = 0; i < seeds.length; i++) {
    const cur = seeds[i]!
    matched.push(cur)
    const next = seeds[i + 1]
    if (!next) {
      matched.push(...extend(wNorms, gNorms, cur, 1, wNorms.length, gNorms.length))
      break
    }
    const wGap = next.wIdx - cur.wIdx - 1
    const gGap = next.gIdx - cur.gIdx - 1
    if (wGap === 0 || gGap === 0) continue
    if (comparableGap(wGap, gGap) && wGap <= 60 && gGap <= 60) {
      matched.push(...matchLocalWindow(wNorms, cur.wIdx + 1, next.wIdx, gNorms, cur.gIdx + 1, next.gIdx))
    } else {
      // Unread text sits in between: only trust words touching either side of it.
      const left = extend(wNorms, gNorms, cur, 1, next.wIdx, next.gIdx)
      const edge = left[left.length - 1] ?? cur
      matched.push(...left, ...extend(wNorms, gNorms, next, -1, edge.wIdx, edge.gIdx))
    }
  }
  return matched
}

/** Small bounded LCS matcher to fill single-word anchors inside gaps between bigram hits. */
function matchLocalWindow(
  wNorms: readonly string[],
  wStart: number,
  wEnd: number,
  gNorms: readonly string[],
  gStart: number,
  gEnd: number,
): Array<{ wIdx: number; gIdx: number }> {
  const m = wEnd - wStart
  const n = gEnd - gStart
  if (m <= 0 || n <= 0) return []
  const cols = n + 1
  const dp = new Int16Array((m + 1) * cols)
  for (let i = 1; i <= m; i++) {
    const wa = wNorms[wStart + i - 1]!
    for (let j = 1; j <= n; j++) {
      const idx = i * cols + j
      if (similarWords(wa, gNorms[gStart + j - 1]!)) {
        dp[idx] = dp[(i - 1) * cols + (j - 1)]! + 1
      } else {
        const up = dp[(i - 1) * cols + j]!
        const left = dp[i * cols + (j - 1)]!
        dp[idx] = up >= left ? up : left
      }
    }
  }
  const out: Array<{ wIdx: number; gIdx: number }> = []
  let i = m
  let j = n
  while (i > 0 && j > 0) {
    const wa = wNorms[wStart + i - 1]!
    if (similarWords(wa, gNorms[gStart + j - 1]!)) {
      out.push({ wIdx: wStart + i - 1, gIdx: gStart + j - 1 })
      i--
      j--
    } else if (dp[(i - 1) * cols + j]! >= dp[i * cols + (j - 1)]!) {
      i--
    } else {
      j--
    }
  }
  out.reverse()
  return out
}

/** Group raw timestamped Whisper tokens into readable 2–4 word PhraseCues. */
export function tokensToCues(tokens: readonly TimedToken[], maxWords = 4, maxChars = 26): PhraseCue[] {
  const words = expandWhisperTokens(tokens)
  if (words.length === 0) return []
  const cues: PhraseCue[] = []
  let buf: TimedToken[] = []
  let bufLen = 0

  const flush = (sentenceEnd: boolean): void => {
    if (buf.length === 0) return
    const text = buf.map((t) => t.text).join(' ').trim()
    const startSec = buf[0]!.startSec
    const endSec = Math.max(startSec + 0.4, buf[buf.length - 1]!.endSec)
    const index = cues.length
    cues.push({
      index,
      text,
      startSec,
      endSec,
      sentenceEnd,
      paragraphEnd: sentenceEnd,
      hasStar: index >= 1 && (index % 3 === 0 || sentenceEnd),
    })
    buf = []
    bufLen = 0
  }

  for (let i = 0; i < words.length; i++) {
    const tok = words[i]!
    const prev = buf[buf.length - 1]
    const gap = prev ? tok.startSec - prev.endSec : 0
    const projectedLen = bufLen + (buf.length > 0 ? 1 : 0) + tok.text.length
    if (buf.length > 0 && (buf.length >= maxWords || (buf.length >= 2 && projectedLen > maxChars) || gap > 1.15)) {
      flush(false)
    }
    buf.push(tok)
    bufLen += (buf.length > 1 ? 1 : 0) + tok.text.length
    const isLast = i === words.length - 1
    if (END_PUNCT_RE.test(tok.text)) {
      flush(true)
    } else if (PAUSE_PUNCT_RE.test(tok.text) && buf.length >= 2) {
      flush(false)
    } else if (isLast) {
      flush(false)
    }
  }
  return cues
}

/** Drop scripts an English narrator can't be reading aloud, such as the Chinese in Giles' Art of War. */
export function stripUnspokenScripts(text: string): string {
  return text
    .replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]+/gu, ' ')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
}

const WORD_SPLIT_RE = /[\s\-–—]+/
const LIST_NUMBER_RE = /^[([]?\d+[.)\]]*$/

/** Order cues, stop them overlapping, and lay blank platforms over silent or untranscribed stretches. */
function finalizeCues(cues: PhraseCue[], durationSec: number): PhraseCue[] {
  const MIN_CUE_SEC = 0.12
  const BLANK_GAP_SEC = 3
  const sorted = [...cues].sort((a, b) => a.startSec - b.startSec)
  const out: PhraseCue[] = []
  let cursor = 0
  const fillBlank = (until: number): void => {
    if (until - cursor < BLANK_GAP_SEC) return
    const from = cursor
    for (const beat of buildBeatCues(until - from)) {
      if (from + beat.startSec >= until - 0.5) break
      out.push({ ...beat, startSec: from + beat.startSec, endSec: Math.min(until, from + beat.endSec) })
    }
  }
  for (let i = 0; i < sorted.length; i++) {
    const cue = sorted[i]!
    fillBlank(cue.startSec)
    const startSec = Math.max(cursor > cue.startSec ? cursor : cue.startSec, 0)
    const next = sorted[i + 1]
    const endSec = Math.max(startSec + MIN_CUE_SEC, Math.min(cue.endSec, next ? next.startSec : cue.endSec))
    out.push({ ...cue, startSec, endSec })
    cursor = endSec
  }
  fillBlank(durationSec)
  return out.map((c, index) => ({
    ...c,
    index,
    hasStar: index >= 1 && (index % 3 === 0 || (c.sentenceEnd && c.text.length > 0)),
  }))
}

/** Put the book's own words on Whisper's clock, following only what the narrator actually reads. */
export function alignTokensToGroundTruth(
  whisperTokens: readonly TimedToken[],
  groundTruthText: string,
  durationSec: number,
  opts?: AlignOptions,
): AlignmentResult {
  const minMatchRatio = opts?.minMatchRatio ?? 0.32
  const minAnchors = opts?.minAnchors ?? 4
  const maxBigramFreq = opts?.maxBigramFreq ?? 8
  const safeDur = Math.max(1, durationSec)

  const heard: Array<TimedToken & { norm: string }> = []
  for (const tok of expandWhisperTokens(whisperTokens)) {
    const parts = tok.text.split(WORD_SPLIT_RE).map((p) => normalizeToken(p)).filter(Boolean)
    const step = (tok.endSec - tok.startSec) / Math.max(1, parts.length)
    parts.forEach((norm, i) => heard.push({
      // Only the first half of a hyphenated word carries display text.
      text: i === 0 ? tok.text : '',
      norm,
      startSec: tok.startSec + i * step,
      endSec: tok.startSec + (i + 1) * step,
    }))
  }
  const heardCues = (from: number, to: number): PhraseCue[] =>
    tokensToCues(heard.slice(from, to).filter((t) => t.text))

  const asHeard = (matchRatio: number, anchorCount: number): AlignmentResult => {
    const cues = heardCues(0, heard.length)
    return {
      cues: finalizeCues(cues, safeDur),
      source: cues.length > 0 ? 'whisper' : 'estimated',
      matchRatio,
      anchorCount,
      introEndSec: cues[0]?.startSec ?? 0,
      matchedEndSec: cues[cues.length - 1]?.endSec ?? 0,
    }
  }

  const spokenText = stripUnspokenScripts(groundTruthText).trim()
  if (!spokenText || heard.length < 3) return asHeard(0, 0)

  const gNorms: string[] = []
  const phrases: Array<{ text: string; sentenceEnd: boolean; paragraphEnd: boolean; start: number; end: number }> = []
  for (const p of splitIntoPhrases(spokenText, { minWords: 2, maxWords: 4, maxChars: 26 })) {
    if (LIST_NUMBER_RE.test(p.text)) continue
    const norms = p.text.split(WORD_SPLIT_RE).map((w) => normalizeToken(w)).filter(Boolean)
    if (norms.length === 0) continue
    phrases.push({ ...p, start: gNorms.length, end: gNorms.length + norms.length })
    gNorms.push(...norms)
  }

  const anchors = findMonotonicAnchors(heard.map((t) => t.norm), gNorms, maxBigramFreq)
  if (anchors.length === 0) return asHeard(0, 0)

  const first = anchors[0]!
  const last = anchors[anchors.length - 1]!
  // Discount the LibriVox disclaimer before the first match.
  const matchRatio = anchors.length / Math.max(1, heard.length - Math.min(first.wIdx, 120))
  const spanRatio = anchors.length / (last.wIdx - first.wIdx + 1)
  if (anchors.length < minAnchors || (matchRatio < minMatchRatio && spanRatio < 0.45)) {
    // Different edition or unrelated text: Whisper's own words beat snapping garbage.
    return asHeard(matchRatio, anchors.length)
  }

  // Words left as NaN were never read aloud (or not transcribed yet) and are not shown.
  const gStart = new Float64Array(gNorms.length).fill(NaN)
  const gEnd = new Float64Array(gNorms.length).fill(NaN)
  for (const a of anchors) {
    gStart[a.gIdx] = heard[a.wIdx]!.startSec
    gEnd[a.gIdx] = heard[a.wIdx]!.endSec
  }

  const cues: PhraseCue[] = heardCues(0, first.wIdx)
  for (let k = 0; k + 1 < anchors.length; k++) {
    const left = anchors[k]!
    const right = anchors[k + 1]!
    const wGap = right.wIdx - left.wIdx - 1
    const gGap = right.gIdx - left.gIdx - 1
    const t0 = heard[left.wIdx]!.endSec
    const span = heard[right.wIdx]!.startSec - t0
    // Misheard words fill the gap; a long run with nothing in common is a different edition.
    const misheard = wGap > 0 && comparableGap(wGap, gGap) && !(wGap >= 8 && gGap >= 8)
    // Whisper sometimes skips a sentence: believable only if it could be spoken in that time.
    const skipped = wGap === 0 && span / gGap >= 0.15 && span <= 20
    if (gGap > 0 && (misheard || skipped)) {
      const step = Math.max(0, span) / gGap
      for (let i = 0; i < gGap; i++) {
        gStart[left.gIdx + 1 + i] = t0 + i * step
        gEnd[left.gIdx + 1 + i] = t0 + (i + 1) * step
      }
    } else if (wGap >= 2) {
      cues.push(...heardCues(left.wIdx + 1, right.wIdx))
    }
  }
  cues.push(...heardCues(last.wIdx + 1, heard.length))

  for (const p of phrases) {
    let startSec = NaN
    let endSec = NaN
    for (let g = p.start; g < p.end; g++) {
      if (Number.isNaN(gStart[g]!)) continue
      if (Number.isNaN(startSec)) startSec = gStart[g]!
      endSec = gEnd[g]!
    }
    if (Number.isNaN(startSec)) continue
    cues.push({
      index: 0,
      text: p.text,
      startSec,
      endSec: Math.max(startSec + 0.35, endSec),
      sentenceEnd: p.sentenceEnd,
      paragraphEnd: p.paragraphEnd,
      hasStar: false,
    })
  }

  return {
    cues: finalizeCues(cues, safeDur),
    source: 'aligned',
    matchRatio,
    anchorCount: anchors.length,
    introEndSec: heard[first.wIdx]!.startSec,
    matchedEndSec: heard[last.wIdx]!.endSec,
  }
}

function parseTimestampSec(raw: string): number {
  const m = raw.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/)
  if (!m) return NaN
  const h = Number(m[1] ?? 0)
  const min = Number(m[2] ?? 0)
  const sec = Number(m[3] ?? 0)
  const ms = Number((m[4] ?? '0').padEnd(3, '0'))
  return h * 3600 + min * 60 + sec + ms / 1000
}

/** Parse standard WebVTT or SubRip (.vtt / .srt) files into PhraseCues. */
export function parseSrtVtt(raw: string): PhraseCue[] | null {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '').trim()
  if (!normalized) return null
  const blocks = normalized.split(/\n{2,}/)
  const out: PhraseCue[] = []

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (lines.length === 0) continue
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/i.test(lines[0]!)) continue
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx < 0) continue
    const timeLine = lines[timeIdx]!
    const [startRaw, endPart] = timeLine.split('-->')
    const endRaw = (endPart ?? '').trim().split(/\s+/)[0] ?? ''
    const startSec = parseTimestampSec(startRaw ?? '')
    const endSec = parseTimestampSec(endRaw)
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) continue
    const text = lines
      .slice(timeIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!text) continue

    const subPhrases = splitIntoPhrases(text, { minWords: 2, maxWords: 4, maxChars: 28 })
    if (subPhrases.length <= 1) {
      const index = out.length
      out.push({
        index,
        text,
        startSec,
        endSec,
        sentenceEnd: END_PUNCT_RE.test(text),
        paragraphEnd: false,
        hasStar: index >= 1 && (index % 3 === 0 || END_PUNCT_RE.test(text)),
      })
    } else {
      const weights = subPhrases.map((p) => spokenWeight(p.text, p.sentenceEnd, p.paragraphEnd))
      const total = weights.reduce((a, b) => a + b, 0) || 1
      let cursor = startSec
      for (let i = 0; i < subPhrases.length; i++) {
        const sp = subPhrases[i]!
        const dur = ((weights[i]! / total) * (endSec - startSec))
        const index = out.length
        out.push({
          index,
          text: sp.text,
          startSec: cursor,
          endSec: cursor + Math.max(0.25, dur),
          sentenceEnd: sp.sentenceEnd,
          paragraphEnd: sp.paragraphEnd,
          hasStar: index >= 1 && (index % 3 === 0 || sp.sentenceEnd),
        })
        cursor += dur
      }
    }
  }
  return out.length > 0 ? out : null
}
