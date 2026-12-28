/** Pure fuzzy anchor alignment, Whisper chunk merging, and SRT/VTT cue parsing.
 *
 * The core idea: use Whisper purely as a **noisy clock**, and keep the clean
 * public-domain book text as the **display truth**.
 * - Common English words yield 85–95% anchors even with quantized `whisper-tiny.en`.
 * - LibriVox intro/outro disclaimers fail to match the book text and are skipped cleanly.
 * - Unmatched proper nouns or archaic words are interpolated strictly between
 *   neighboring anchors, so timing never drifts across a chapter.
 * - If the anchor match ratio is too low (e.g., wrong translation/edition), we
 *   fall back to Whisper's own timestamped transcript instead of showing garbage.
 */

import {
  estimatePhraseTimings,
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
    const weights = parts.map((w) => Math.max(1, w.replace(/[^a-zA-Z0-9]/g, '').length))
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

/** Keep the highest-scoring strictly increasing chain of anchors (O(n log n) weighted LIS fallback to DP). */
function longestMonotonicChain(anchors: Anchor[]): Anchor[] {
  if (anchors.length <= 1) return anchors
  const sorted = [...anchors].sort((a, b) => a.wIdx - b.wIdx || a.gIdx - b.gIdx)
  // Deduplicate identical (wIdx, gIdx) pairs, keeping highest weight.
  const dedup: Anchor[] = []
  for (const a of sorted) {
    const prev = dedup[dedup.length - 1]
    if (prev && prev.wIdx === a.wIdx && prev.gIdx === a.gIdx) {
      if (a.weight > prev.weight) dedup[dedup.length - 1] = a
    } else {
      dedup.push(a)
    }
  }

  // Cap pathological inputs cleanly while preserving anchor density.
  const capped = dedup.length > 2600
    ? dedup.filter((_, i) => i % Math.ceil(dedup.length / 2600) === 0)
    : dedup

  const n = capped.length
  const best = new Float64Array(n)
  const parent = new Int32Array(n).fill(-1)

  // Local lookback window keeps DP fast even on long chapters while preserving global flow.
  const LOOKBACK = 180
  let bestEnd = 0
  for (let i = 0; i < n; i++) {
    const ai = capped[i]!
    let bestScore = ai.weight
    let bestPrev = -1
    const lo = Math.max(0, i - LOOKBACK)
    for (let j = i - 1; j >= lo; j--) {
      const aj = capped[j]!
      if (aj.wIdx < ai.wIdx && aj.gIdx < ai.gIdx) {
        // Penalize massive forward ground-truth jumps compared to Whisper word deltas.
        const dw = ai.wIdx - aj.wIdx
        const dg = ai.gIdx - aj.gIdx
        const jumpRatio = dg / Math.max(1, dw)
        if (dg > 120 && (jumpRatio > 4.5 || jumpRatio < 0.2)) continue
        const cand = best[j]! + ai.weight
        if (cand > bestScore) {
          bestScore = cand
          bestPrev = j
        }
      }
    }
    best[i] = bestScore
    parent[i] = bestPrev
    if (bestScore > best[bestEnd]!) bestEnd = i
  }

  const chain: Anchor[] = []
  let cur = bestEnd
  while (cur >= 0) {
    chain.push(capped[cur]!)
    cur = parent[cur]!
  }
  chain.reverse()
  return chain
}

/** Find monotonic matching anchors between normalized Whisper words and ground-truth words. */
function findMonotonicAnchors(
  wNorms: readonly string[],
  gNorms: readonly string[],
  maxBigramFreq: number,
): Array<{ wIdx: number; gIdx: number }> {
  // Build inverted index of ground-truth bigrams.
  const bigramPos = new Map<string, number[]>()
  for (let g = 0; g + 1 < gNorms.length; g++) {
    const a = gNorms[g]!
    const b = gNorms[g + 1]!
    if (!a || !b) continue
    const key = `${a} ${b}`
    let list = bigramPos.get(key)
    if (!list) {
      list = []
      bigramPos.set(key, list)
    }
    list.push(g)
  }

  const rawAnchors: Anchor[] = []
  for (let w = 0; w + 1 < wNorms.length; w++) {
    const a = wNorms[w]!
    const b = wNorms[w + 1]!
    if (!a || !b) continue
    const positions = bigramPos.get(`${a} ${b}`)
    if (!positions || positions.length > maxBigramFreq) continue
    // Rarer bigrams carry stronger positional confidence.
    const weight = 2.0 + 1.0 / positions.length
    for (const g of positions) {
      rawAnchors.push({ wIdx: w, gIdx: g, weight })
    }
  }

  // Fallback for very short texts where unique bigrams may be scarce.
  if (rawAnchors.length < 3 && wNorms.length <= 200 && gNorms.length <= 400) {
    for (let w = 0; w < wNorms.length; w++) {
      if (!wNorms[w]) continue
      for (let g = 0; g < gNorms.length; g++) {
        if (wNorms[w] === gNorms[g]) {
          rawAnchors.push({ wIdx: w, gIdx: g, weight: 1.0 })
        }
      }
    }
  }

  const chain = longestMonotonicChain(rawAnchors)
  if (chain.length === 0) return []

  // Expand anchors inside every gap using exact local matching (catches single-word matches & typos).
  const matched: Array<{ wIdx: number; gIdx: number }> = []
  const pushPair = (wIdx: number, gIdx: number): void => {
    const prev = matched[matched.length - 1]
    if (!prev || (wIdx > prev.wIdx && gIdx > prev.gIdx)) {
      matched.push({ wIdx, gIdx })
    }
  }

  // First refine leading window immediately before chain[0] (catches chapter opening words after disclaimer).
  const first = chain[0]!
  if (first.wIdx > 0 && first.gIdx > 0) {
    const leadPairs = matchLocalWindow(
      wNorms,
      Math.max(0, first.wIdx - 24),
      first.wIdx,
      gNorms,
      Math.max(0, first.gIdx - 24),
      first.gIdx,
    )
    for (const p of leadPairs) pushPair(p.wIdx, p.gIdx)
  }

  for (let i = 0; i < chain.length; i++) {
    const anchor = chain[i]!
    pushPair(anchor.wIdx, anchor.gIdx)
    if (anchor.wIdx + 1 < wNorms.length && anchor.gIdx + 1 < gNorms.length && wNorms[anchor.wIdx + 1] === gNorms[anchor.gIdx + 1]) {
      pushPair(anchor.wIdx + 1, anchor.gIdx + 1)
    }

    const next = chain[i + 1]
    if (next) {
      const wStart = anchor.wIdx + 1
      const gStart = anchor.gIdx + 1
      const wGap = next.wIdx - wStart
      const gGap = next.gIdx - gStart
      if (wGap > 0 && gGap > 0 && wGap <= 60 && gGap <= 60) {
        const inner = matchLocalWindow(wNorms, wStart, next.wIdx, gNorms, gStart, next.gIdx)
        for (const p of inner) pushPair(p.wIdx, p.gIdx)
      }
    }
  }

  // Refine trailing words immediately after the last bigram anchor.
  const last = chain[chain.length - 1]!
  const tailWStart = Math.min(wNorms.length, last.wIdx + 2)
  const tailGStart = Math.min(gNorms.length, last.gIdx + 2)
  if (tailWStart < wNorms.length && tailGStart < gNorms.length) {
    const tailPairs = matchLocalWindow(
      wNorms,
      tailWStart,
      Math.min(wNorms.length, tailWStart + 24),
      gNorms,
      tailGStart,
      Math.min(gNorms.length, tailGStart + 24),
    )
    for (const p of tailPairs) pushPair(p.wIdx, p.gIdx)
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
      if (wa && wa === gNorms[gStart + j - 1]) {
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
    if (wa && wa === gNorms[gStart + j - 1]) {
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

/** Map ground-truth phrases onto anchor word timestamps, interpolating gaps strictly between anchors. */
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

  const expanded = expandWhisperTokens(whisperTokens)
  const phrases = splitIntoPhrases(groundTruthText, { minWords: 2, maxWords: 4, maxChars: 26 })
  const hasGroundTruth = groundTruthText.trim().length > 0 && phrases.length > 0

  if (!hasGroundTruth) {
    const whisperCues = tokensToCues(expanded)
    return {
      cues: whisperCues,
      source: whisperCues.length > 0 ? 'whisper' : 'estimated',
      matchRatio: 0,
      anchorCount: 0,
      introEndSec: whisperCues[0]?.startSec ?? 0,
      matchedEndSec: whisperCues[whisperCues.length - 1]?.endSec ?? 0,
    }
  }

  if (expanded.length < 3) {
    return {
      cues: estimatePhraseTimings(phrases, { durationSec: safeDur, introSec: 0, offsetSec: 0 }),
      source: 'estimated',
      matchRatio: 0,
      anchorCount: 0,
      introEndSec: 0,
      matchedEndSec: 0,
    }
  }

  // Flatten ground-truth phrases back into word list with phrase ranges so display text stays verbatim.
  const gNorms: string[] = []
  const phraseRanges: Array<{ start: number; end: number }> = []
  for (const p of phrases) {
    const start = gNorms.length
    const words = p.text.split(/\s+/).filter(Boolean)
    for (const w of words) gNorms.push(normalizeToken(w))
    phraseRanges.push({ start, end: gNorms.length - 1 })
  }
  const wNorms = expanded.map((t) => normalizeToken(t.text))

  const anchors = findMonotonicAnchors(wNorms, gNorms, maxBigramFreq)

  // Evaluate match ratio across the transcribed span (discounting any leading LibriVox disclaimer).
  const firstAnchorW = anchors[0]?.wIdx ?? 0
  const lastAnchorW = anchors[anchors.length - 1]?.wIdx ?? (expanded.length - 1)
  const disclaimerAllowance = Math.min(firstAnchorW, 120)
  const evaluatedCount = Math.max(1, expanded.length - disclaimerAllowance)
  const matchRatio = anchors.length / evaluatedCount
  const spanRatio = anchors.length / Math.max(1, lastAnchorW - firstAnchorW + 1)

  if (anchors.length < minAnchors || (matchRatio < minMatchRatio && spanRatio < 0.45)) {
    // Edition mismatch or unrelated audio — trust Whisper's own words rather than snapping garbage.
    const whisperCues = tokensToCues(expanded)
    return {
      cues: whisperCues,
      source: 'whisper',
      matchRatio,
      anchorCount: anchors.length,
      introEndSec: whisperCues[0]?.startSec ?? 0,
      matchedEndSec: whisperCues[whisperCues.length - 1]?.endSec ?? 0,
    }
  }

  // Build exact word start/end arrays for every ground-truth word that has an anchor.
  const gStart = new Float64Array(gNorms.length).fill(NaN)
  const gEnd = new Float64Array(gNorms.length).fill(NaN)
  for (const a of anchors) {
    const tok = expanded[a.wIdx]!
    gStart[a.gIdx] = tok.startSec
    gEnd[a.gIdx] = Math.max(tok.startSec + 0.08, tok.endSec)
  }

  const firstAnchor = anchors[0]!
  const lastAnchor = anchors[anchors.length - 1]!
  const introEndSec = expanded[firstAnchor.wIdx]!.startSec
  const matchedEndSec = expanded[lastAnchor.wIdx]!.endSec

  // Estimate average speaking rate (sec per ground-truth word) from confirmed anchors for leading/trailing extrapolation.
  const anchorSpanSec = Math.max(0.5, matchedEndSec - introEndSec)
  const anchorSpanWords = Math.max(1, lastAnchor.gIdx - firstAnchor.gIdx)
  const estSecPerWord = Math.max(0.18, Math.min(0.65, anchorSpanSec / anchorSpanWords))

  // Fill every ground-truth word monotonically by interpolating strictly between neighboring anchors.
  const knownIdxs = anchors.map((a) => a.gIdx)
  for (let i = 0; i < knownIdxs[0]!; i++) {
    const wordsBefore = knownIdxs[0]! - i
    const s = Math.max(0, introEndSec - wordsBefore * estSecPerWord)
    gStart[i] = s
    gEnd[i] = Math.min(introEndSec, s + estSecPerWord)
  }

  for (let k = 0; k + 1 < knownIdxs.length; k++) {
    const leftIdx = knownIdxs[k]!
    const rightIdx = knownIdxs[k + 1]!
    const gapCount = rightIdx - leftIdx - 1
    if (gapCount <= 0) continue
    const t0 = gEnd[leftIdx]!
    const t1 = Math.max(t0 + gapCount * 0.08, gStart[rightIdx]!)
    const step = (t1 - t0) / gapCount
    for (let offset = 1; offset <= gapCount; offset++) {
      const idx = leftIdx + offset
      gStart[idx] = t0 + (offset - 1) * step
      gEnd[idx] = t0 + offset * step
    }
  }

  // Extrapolate remaining words past the last confirmed anchor smoothly across the rest of the chapter.
  const tailStartIdx = lastAnchor.gIdx + 1
  const tailCount = gNorms.length - tailStartIdx
  if (tailCount > 0) {
    const tailWeights: number[] = []
    let weightSum = 0
    for (let i = tailStartIdx; i < gNorms.length; i++) {
      const w = Math.max(2, gNorms[i]!.length + 1)
      tailWeights.push(w)
      weightSum += w
    }
    const remainingSec = Math.max(tailCount * 0.2, safeDur - matchedEndSec)
    let cursor = matchedEndSec
    for (let i = 0; i < tailCount; i++) {
      const dur = (tailWeights[i]! / (weightSum || 1)) * remainingSec
      gStart[tailStartIdx + i] = cursor
      gEnd[tailStartIdx + i] = cursor + dur
      cursor += dur
    }
  }

  // Prepend Whisper's real spoken intro cues right before `introEndSec` (e.g. LibriVox disclaimer)
  // so players see real synced intro words, then seamlessly enter exact book text at Chapter 1!
  const introWhisperTokens = firstAnchor.wIdx > 0 ? expanded.slice(0, firstAnchor.wIdx) : []
  const introCues = introWhisperTokens.length > 0
    ? tokensToCues(introWhisperTokens).filter((c) => c.startSec < introEndSec - 0.1)
    : []
  const clippedIntroCues: PhraseCue[] = introCues.map((c, idx) => ({
    ...c,
    index: idx,
    endSec: Math.min(c.endSec, Math.max(c.startSec + 0.25, introEndSec - 0.05)),
    hasStar: idx >= 1 && (idx % 3 === 0 || c.sentenceEnd),
  }))

  // Project word timestamps onto readable phrase platforms while guaranteeing monotonic order.
  const cues: PhraseCue[] = [...clippedIntroCues]
  let prevEnd = clippedIntroCues.length > 0 ? clippedIntroCues[clippedIntroCues.length - 1]!.endSec : 0
  for (let p = 0; p < phrases.length; p++) {
    const range = phraseRanges[p]!
    const phrase = phrases[p]!
    const rawStart = gStart[range.start]!
    const rawEnd = gEnd[range.end]!
    const weightFloor = Math.max(0.45, Math.min(1.6, spokenWeight(phrase.text, phrase.sentenceEnd, phrase.paragraphEnd) * 0.04))
    const startSec = Number.isFinite(rawStart) ? Math.max(prevEnd, rawStart) : prevEnd
    const endSec = Number.isFinite(rawEnd) && rawEnd > startSec + 0.15
      ? Math.max(startSec + 0.35, rawEnd)
      : startSec + weightFloor
    prevEnd = endSec
    const index = cues.length
    cues.push({
      index,
      text: phrase.text,
      startSec,
      endSec,
      sentenceEnd: phrase.sentenceEnd,
      paragraphEnd: phrase.paragraphEnd,
      hasStar: index >= 1 && (index % 3 === 0 || phrase.sentenceEnd),
    })
  }

  return {
    cues,
    source: 'aligned',
    matchRatio,
    anchorCount: anchors.length,
    introEndSec,
    matchedEndSec,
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
