/** Background audio-to-text alignment, following the listener.
 *
 * 1. Cached alignment, then an Archive.org `.vtt`/`.srt` if there is one.
 * 2. In parallel: load Whisper, fetch the book text, and read the 30 s of audio at the playhead.
 * 3. Transcribe from the playhead outward to `LOOKAHEAD_SEC`, then idle until playback or a seek
 *    needs more. Every window re-aligns the book text (`align.ts`), or shows Whisper's own words
 *    when the text is missing or a different edition.
 */

import {
  alignTokensToGroundTruth,
  mergeWhisperChunks,
  parseSrtVtt,
  stripUnspokenScripts,
  type AlignmentSource,
  type TimedToken,
} from './align'
import { WHISPER_SAMPLE_RATE, openAudio, pickNextWindow, pickReachableWindow, planWindows, type AudioSlice, type AudioWindow } from './audioDecode'
import type { AudiobookChapter, AudiobookEntry } from './catalog'
import { getCachedAlignment, putCachedAlignment } from './cueCache'
import { estimatePhraseTimings, splitIntoPhrases, type PhraseCue } from './sync'
import { resolveChapterText } from './textSource'
import type { WorkerRequest, WorkerResponse } from './whisper.worker'

export type SyncBadgeState = 'idle' | 'preparing' | 'syncing' | 'synced' | 'estimated' | 'live-audio'

export interface SyncUpdate {
  /** Empty when only the badge changed. */
  cues: PhraseCue[]
  source: AlignmentSource | 'beat'
  badge: SyncBadgeState
  matchRatio: number
}

export interface ChapterSyncRequest {
  book: AudiobookEntry
  chapter: AudiobookChapter
  chapterIndex: number
  durationSec: number
  startSec: number
  /** Live playhead, so seeking moves transcription with it. */
  getTimeSec: () => number
  /** True for local dropped audio files (skips remote Wikisource lookup unless book matches). */
  isLocalFile?: boolean
  onUpdate: (update: SyncUpdate) => void
}

const LOOKAHEAD_SEC = 150
/** Generous: the first call also downloads the model (~40 MB). */
const FIRST_WINDOW_TIMEOUT_MS = 120_000
const WINDOW_TIMEOUT_MS = 60_000
const MAX_AUDIO_FAILURES = 5

/** Evenly spread text for when Whisper can't run, only if the text could fit the recording. */
export function estimateCues(text: string, durationSec: number): PhraseCue[] {
  const spoken = stripUnspokenScripts(text)
  const wordsPerSec = spoken.split(/\s+/).filter(Boolean).length / Math.max(1, durationSec)
  if (wordsPerSec < 1.5 || wordsPerSec > 4) return []
  return estimatePhraseTimings(splitIntoPhrases(spoken, { minWords: 2, maxWords: 4, maxChars: 26 }), { durationSec })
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
    const cancelledJobId = this.jobId
    this.jobId++
    this.abortCtrl?.abort()
    this.abortCtrl = null
    if (this.worker && cancelledJobId > 0) {
      try {
        console.log('[diggity-sync] cancelling worker job', { cancelledJobId, nextJobId: this.jobId })
        this.worker.postMessage({ type: 'cancel', jobId: cancelledJobId } satisfies WorkerRequest)
      } catch {
        // Ignore teardown errors.
      }
    }
    if (this.pendingResolve) {
      const resolve = this.pendingResolve
      this.pendingResolve = null
      resolve({ type: 'error', jobId: cancelledJobId, message: 'Cancelled' })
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
    timeoutMs: number,
  ): Promise<WorkerResponse> {
    const worker = this.ensureWorker()
    if (!worker) return Promise.resolve({ type: 'error', jobId, message: 'No worker available' })
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingResolve !== settle) return
        this.pendingResolve = null
        console.warn('[diggity-sync] worker window timed out, recycling worker', { jobId, windowIndex, timeoutMs })
        // A hung worker never answers again; the next window gets a fresh one.
        this.worker?.terminate()
        this.worker = null
        resolve({ type: 'error', jobId, message: 'Whisper timed out' })
      }, timeoutMs)
      const settle = (msg: WorkerResponse): void => {
        clearTimeout(timer)
        resolve(msg)
      }
      this.pendingResolve = settle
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
        settle({ type: 'error', jobId, message: 'Failed to post window to worker' })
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
    let durationSec = req.durationSec
    let groundTruth = ''
    let tokens: TimedToken[] = []
    let badge = 'preparing' as SyncBadgeState

    const emit = (cues: PhraseCue[], source: SyncUpdate['source'], nextBadge: SyncBadgeState, matchRatio = 0): void => {
      if (!alive()) return
      badge = nextBadge
      req.onUpdate({ cues, source, badge, matchRatio })
    }

    const cached = await getCachedAlignment(bookId, chapterKey)
    if (!alive()) return
    if (cached && cached.cues.length > 0) {
      tokens = cached.tokens
      emit(cached.cues, cached.source, cached.completed ? 'synced' : 'syncing', cached.matchRatio)
      if (cached.completed) return
    }

    if (!req.isLocalFile && req.chapter.subtitleUrl) {
      try {
        const res = await fetch(req.chapter.subtitleUrl, { signal: ctrl.signal })
        const parsed = res.ok ? parseSrtVtt(await res.text()) : null
        if (parsed && parsed.length > 0) {
          emit(parsed, 'subtitle', 'synced', 1)
          await putCachedAlignment(
            { tokens: [], cues: parsed, source: 'subtitle', matchRatio: 1, completed: true, doneWindows: [], durationSec },
            bookId,
            chapterKey,
          )
          return
        }
      } catch {
        // Silent fallback to text + Whisper.
      }
    }
    if (!alive()) return

    this.ensureWorker()?.postMessage({ type: 'warmup' } satisfies WorkerRequest)

    const align = () => alignTokensToGroundTruth(tokens, groundTruth, durationSec)

    const textPromise = req.isLocalFile
      ? Promise.resolve()
      : resolveChapterText(req.book, req.chapter, req.chapterIndex, ctrl.signal)
        .then((resolved) => {
          if (!alive() || !resolved) return
          groundTruth = resolved.text
          console.log('[diggity-sync] book text ready', {
            title: resolved.title,
            source: resolved.source,
            chars: resolved.text.length,
          })
          // Whisper got there first: swap its spelling for the book's.
          if (tokens.length > 0) {
            const result = align()
            emit(result.cues, result.source, badge, result.matchRatio)
          }
        })
        .catch((err) => console.warn('[diggity-sync] book text lookup failed', err))

    const fallBack = async (reason: unknown): Promise<void> => {
      console.warn('[diggity-sync] live sync unavailable', reason)
      await textPromise
      if (!alive()) return
      if (tokens.length > 0) {
        emit([], 'beat', 'live-audio')
        return
      }
      const cues = estimateCues(groundTruth, durationSec)
      emit(cues, cues.length > 0 ? 'estimated' : 'beat', cues.length > 0 ? 'estimated' : 'live-audio')
    }

    try {
      const audio = await openAudio(req.chapter.url, {
        sizeBytes: req.chapter.sizeBytes,
        durationSec: req.durationSec,
        signal: ctrl.signal,
      })
      if (!alive()) return
      durationSec = audio.durationSec

      const windows = planWindows(durationSec)
      const done = new Set<number>(cached?.doneWindows ?? [])
      const slices = new Map<number, Promise<AudioSlice>>()
      const loadSlice = (win: AudioWindow): Promise<AudioSlice> => {
        let slice = slices.get(win.index)
        if (!slice) {
          slice = audio.load(win)
          // Prefetches may fail before anyone awaits them.
          slice.catch(() => {})
          slices.set(win.index, slice)
        }
        return slice
      }

      let playhead = req.startSec
      let answered = false
      let failures = 0
      let audioFailures = 0
      // How far playback moved while the last window was transcribed.
      let leadSec = 0

      while (done.size < windows.length) {
        const live = req.getTimeSec()
        // The player reports 0 until a resumed chapter has loaded its position.
        if (live > 0) playhead = live
        const due = pickNextWindow(windows, done, playhead, LOOKAHEAD_SEC)
        const covered = !due || due.startSec > playhead
        const win = pickReachableWindow(windows, done, playhead, LOOKAHEAD_SEC, leadSec)
        if (covered && badge === 'syncing') emit([], 'beat', 'synced')
        else if (!covered && badge === 'synced') emit([], 'beat', 'syncing')
        if (!win) {
          await new Promise((r) => setTimeout(r, 500))
          if (!alive()) return
          continue
        }

        const startedAt = performance.now()
        const pending = loadSlice(win)
        const upNext = pickReachableWindow(windows, new Set([...done, win.index]), playhead, LOOKAHEAD_SEC, leadSec)
        // Start the next read once this one is in, so it never competes for bandwidth.
        if (upNext) void pending.then(() => { if (alive()) void loadSlice(upNext) }, () => {})
        let slice: AudioSlice
        try {
          slice = await pending
          audioFailures = 0
        } catch (err) {
          if (!alive()) return
          slices.delete(win.index)
          audioFailures++
          if (audioFailures >= MAX_AUDIO_FAILURES) throw err
          console.warn('[diggity-sync] audio window failed, retrying', { window: win.index, audioFailures, err })
          await new Promise((r) => setTimeout(r, 1500 * audioFailures))
          if (!alive()) return
          continue
        }
        if (!alive()) return
        for (const key of slices.keys()) if (key !== upNext?.index) slices.delete(key)

        const sliceEnd = slice.startSec + slice.samples.length / WHISPER_SAMPLE_RATE
        const msg = await this.runWindow(
          myJob, win.index, slice.startSec, sliceEnd, slice.samples,
          answered ? WINDOW_TIMEOUT_MS : FIRST_WINDOW_TIMEOUT_MS,
        )
        if (!alive()) return
        const moved = req.getTimeSec() - playhead
        // Faster than any playback speed means the listener seeked.
        leadSec = moved > 0 && moved <= ((performance.now() - startedAt) / 1000) * 2.5 ? moved : 0
        if (msg.type !== 'chunk') {
          failures++
          if (failures >= 2) {
            await fallBack(msg.type === 'error' ? msg.message : msg.type)
            return
          }
          continue
        }
        answered = true
        failures = 0
        done.add(win.index)
        tokens = mergeWhisperChunks(tokens, msg.tokens, msg.windowStartSec, msg.windowEndSec)

        const result = align()
        const completed = done.size >= windows.length
        console.log('[diggity-sync] aligned window', {
          window: `${win.index + 1}/${windows.length}`,
          source: result.source,
          matchRatio: Number(result.matchRatio.toFixed(2)),
          anchors: result.anchorCount,
        })
        if (tokens.length === 0) continue

        const next = pickNextWindow(windows, done, playhead + leadSec, LOOKAHEAD_SEC)
        const ready = !next || next.startSec > playhead + leadSec
        emit(result.cues, result.source, ready ? 'synced' : 'syncing', result.matchRatio)

        await putCachedAlignment(
          {
            tokens,
            cues: result.cues,
            source: result.source,
            matchRatio: result.matchRatio,
            completed: completed && (groundTruth.length > 0 || req.isLocalFile === true),
            doneWindows: [...done],
            durationSec,
          },
          bookId,
          chapterKey,
        )
        if (!alive()) return
      }
      if (done.size >= windows.length) {
        await textPromise
        if (!alive()) return
        if (tokens.length > 0 && groundTruth.length > 0) {
          const result = align()
          emit(result.cues, result.source, 'synced', result.matchRatio)
          await putCachedAlignment(
            {
              tokens,
              cues: result.cues,
              source: result.source,
              matchRatio: result.matchRatio,
              completed: true,
              doneWindows: [...done],
              durationSec,
            },
            bookId,
            chapterKey,
          )
          return
        }
      }
      if (badge !== 'synced') emit([], 'beat', tokens.length > 0 ? 'synced' : 'live-audio')
    } catch (err) {
      if (alive()) await fallBack(err)
    }
  }
}
