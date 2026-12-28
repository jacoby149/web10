/** Silent background audio-to-text alignment orchestrator.
 *
 * Pipeline priority for every audiobook chapter (zero user nagging, zero boot calls):
 * 1. Instant IndexedDB cache hit (`completed` alignment)
 * 2. Archive.org sibling `.vtt`/`.srt` cue file (if present)
 * 3. Silent background public-domain text fetch (Wikisource / Archive.org `.txt`)
 *    → shows clean book phrases immediately while Whisper locks timestamps
 * 4. Dedicated Web Worker running quantized `whisper-tiny.en` over 30s windows
 *    starting at the active playback position, snapping ground-truth phrases via
 *    fuzzy monotonic anchor alignment (`align.ts`) — or using Whisper's own words
 *    if no text exists or if the edition doesn't match.
 */

import {
  alignTokensToGroundTruth,
  mergeWhisperChunks,
  parseSrtVtt,
  type AlignmentSource,
  type TimedToken,
} from './align'
import { buildPriorityWindows, fetchAndDecodeAudio16k } from './audioDecode'
import type { AudiobookChapter, AudiobookEntry } from './catalog'
import { getCachedAlignment, putCachedAlignment } from './cueCache'
import { estimatePhraseTimings, splitIntoPhrases, type PhraseCue } from './sync'
import { resolveChapterText } from './textSource'
import type { WorkerRequest, WorkerResponse } from './whisper.worker'

export type SyncBadgeState = 'idle' | 'finding' | 'syncing' | 'synced' | 'estimated' | 'live-audio'

export interface SyncUpdate {
  cues: PhraseCue[]
  source: AlignmentSource | 'beat'
  badge: SyncBadgeState
  progressPct: number
  matchRatio: number
}

export interface ChapterSyncRequest {
  book: AudiobookEntry
  chapter: AudiobookChapter
  chapterIndex: number
  durationSec: number
  startSec: number
  /** True for local dropped audio files (skips remote Wikisource lookup unless book matches). */
  isLocalFile?: boolean
  onUpdate: (update: SyncUpdate) => void
}

export class BackgroundSyncEngine {
  private worker: Worker | null = null
  private abortCtrl: AbortController | null = null
  private jobId = 0
  private pendingResolve: ((msg: WorkerResponse) => void) | null = null
  private disposed = false

  private ensureWorker(): Worker | null {
    if (this.disposed || typeof Worker === 'undefined') return null
    if (this.worker) return this.worker
    try {
      const w = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' })
      w.addEventListener('message', (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data
        if (!msg || msg.type === 'status') return
        if (this.pendingResolve && ('jobId' in msg) && msg.jobId === this.jobId) {
          const resolve = this.pendingResolve
          this.pendingResolve = null
          resolve(msg)
        }
      })
      w.addEventListener('error', () => {
        if (this.pendingResolve) {
          const resolve = this.pendingResolve
          this.pendingResolve = null
          resolve({ type: 'error', jobId: this.jobId, message: 'Worker error' })
        }
      })
      this.worker = w
      return w
    } catch {
      return null
    }
  }

  cancel(): void {
    this.jobId++
    this.abortCtrl?.abort()
    this.abortCtrl = null
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'cancel', jobId: this.jobId } satisfies WorkerRequest)
      } catch {
        // Ignore teardown errors.
      }
    }
    if (this.pendingResolve) {
      const resolve = this.pendingResolve
      this.pendingResolve = null
      resolve({ type: 'error', jobId: this.jobId - 1, message: 'Cancelled' })
    }
  }

  dispose(): void {
    this.disposed = true
    this.cancel()
    this.worker?.terminate()
    this.worker = null
  }

  private runWindow(
    jobId: number,
    windowIndex: number,
    windowStartSec: number,
    windowEndSec: number,
    samples: Float32Array,
  ): Promise<WorkerResponse> {
    const worker = this.ensureWorker()
    if (!worker) return Promise.resolve({ type: 'error', jobId, message: 'No worker available' })
    return new Promise((resolve) => {
      this.pendingResolve = resolve
      try {
        worker.postMessage(
          {
            type: 'transcribe',
            jobId,
            windowIndex,
            windowStartSec,
            windowEndSec,
            samples,
          } satisfies WorkerRequest,
          [samples.buffer],
        )
      } catch {
        this.pendingResolve = null
        resolve({ type: 'error', jobId, message: 'Failed to post window to worker' })
      }
    })
  }

  async start(req: ChapterSyncRequest): Promise<void> {
    this.cancel()
    const myJob = this.jobId
    const ctrl = new AbortController()
    this.abortCtrl = ctrl
    const alive = (): boolean => !this.disposed && this.jobId === myJob && !ctrl.signal.aborted

    const bookId = req.book.id
    const chapterKey = req.chapter.filename
    let durationSec = Math.max(10, req.durationSec)
    let groundTruth = ''
    let tokens: TimedToken[] = []

    const emit = (
      cues: PhraseCue[],
      source: AlignmentSource | 'beat',
      badge: SyncBadgeState,
      progressPct: number,
      matchRatio = 0,
    ): void => {
      if (!alive() || cues.length === 0) return
      req.onUpdate({ cues, source, badge, progressPct, matchRatio })
    }

    // 1. Instant IndexedDB cache hit (replays previously aligned chapters with zero downloads).
    const cached = await getCachedAlignment(bookId, chapterKey)
    if (!alive()) return
    if (cached && cached.cues.length > 0) {
      tokens = cached.tokens ?? []
      emit(
        cached.cues,
        cached.source,
        cached.completed ? 'synced' : 'syncing',
        cached.completed ? 100 : 15,
        cached.matchRatio,
      )
      if (cached.completed) return
    }

    // 2. Check optional Archive.org subtitle file (.vtt / .srt) for instant exact cues.
    if (!req.isLocalFile && req.chapter.subtitleUrl) {
      try {
        const res = await fetch(req.chapter.subtitleUrl, { signal: ctrl.signal })
        if (res.ok && alive()) {
          const parsed = parseSrtVtt(await res.text())
          if (parsed && parsed.length > 0) {
            emit(parsed, 'subtitle', 'synced', 100, 1)
            await putCachedAlignment(
              { tokens: [], cues: parsed, source: 'subtitle', matchRatio: 1, completed: true, durationSec },
              bookId,
              chapterKey,
            )
            return
          }
        }
      } catch {
        // Silent fallback to text + Whisper.
      }
    }
    if (!alive()) return

    // 3. Silently fetch ground-truth public-domain text in parallel with decoding audio.
    //    DO NOT show unsynced estimated text at t=0 while Whisper is actively running —
    //    that causes chapter prose to scroll across the LibriVox intro out of sync!
    const textPromise = req.isLocalFile
      ? Promise.resolve(null)
      : resolveChapterText(req.book, req.chapter, req.chapterIndex, ctrl.signal)
        .then((resolved) => {
          if (!alive() || !resolved) return null
          groundTruth = resolved.text
          console.log('[diggity-sync] background ground-truth text ready', {
            title: resolved.title,
            source: resolved.source,
            chars: resolved.text.length,
          })
          return resolved
        })
        .catch(() => null)

    // 4. Decode chapter audio and run progressive Whisper windows starting at `req.startSec`.
    try {
      const decoded = await fetchAndDecodeAudio16k(req.chapter.url, { signal: ctrl.signal })
      if (!alive()) return
      durationSec = Math.max(durationSec, decoded.durationSec)

      // Give fast text lookup a moment to finish before aligning window #1.
      await Promise.race([textPromise, new Promise((r) => window.setTimeout(r, 1500))])
      if (!alive()) return

      const windows = buildPriorityWindows(decoded.pcm, req.startSec, 30, 2, 16)
      if (windows.length === 0) {
        if (!groundTruth) emit([], 'beat', 'live-audio', 0)
        return
      }

      let doneCount = 0
      for (const win of windows) {
        if (!alive()) return
        const msg = await this.runWindow(myJob, win.index, win.startSec, win.endSec, win.samples)
        if (!alive()) return
        if (msg.type === 'error') {
          console.warn('[diggity-sync] Whisper error, falling back gracefully', msg.message)
          // Whisper unavailable (offline, blocked CDN, low-memory device): fall back honestly.
          await textPromise
          if (!alive()) return
          if (groundTruth && tokens.length === 0) {
            const phrases = splitIntoPhrases(groundTruth, { minWords: 2, maxWords: 4, maxChars: 26 })
            const est = estimatePhraseTimings(phrases, { durationSec, introSec: 0, offsetSec: 0 })
            emit(est, 'estimated', 'estimated', 0, 0)
          }
          return
        }
        if (msg.type !== 'chunk') continue

        tokens = mergeWhisperChunks(tokens, msg.tokens, msg.windowStartSec, msg.windowEndSec)
        doneCount++
        const pct = Math.min(100, Math.round((doneCount / windows.length) * 100))
        // If ground-truth text arrived after window 0 started, pick it up right away.
        const result = alignTokensToGroundTruth(tokens, groundTruth, durationSec)
        const completed = doneCount >= windows.length

        console.log('[diggity-sync] aligned window', {
          doneCount,
          totalWindows: windows.length,
          source: result.source,
          matchRatio: Number(result.matchRatio.toFixed(2)),
          anchors: result.anchorCount,
          introEndSec: Number(result.introEndSec.toFixed(2)),
        })

        // Never flash un-synced guessed text while Whisper is still cooking window #0 (e.g. silent intro).
        if (result.source === 'estimated' && !completed) {
          continue
        }

        emit(
          result.cues,
          result.source,
          completed ? 'synced' : 'syncing',
          pct,
          result.matchRatio,
        )

        // Persist progressively so even partially listened chapters stay synced across refreshes.
        await putCachedAlignment(
          {
            tokens,
            cues: result.cues,
            source: result.source,
            matchRatio: result.matchRatio,
            completed,
            durationSec,
          },
          bookId,
          chapterKey,
        )
      }
    } catch (err) {
      console.warn('[diggity-sync] audio decode failed, falling back to text estimate', err)
      await textPromise
      if (!alive()) return
      if (groundTruth) {
        const phrases = splitIntoPhrases(groundTruth, { minWords: 2, maxWords: 4, maxChars: 26 })
        const est = estimatePhraseTimings(phrases, { durationSec, introSec: 0, offsetSec: 0 })
        emit(est, 'estimated', 'estimated', 0, 0)
      }
    }
  }
}
