/** Dedicated Web Worker for background Whisper speech-to-text timestamps.
 *
 * Loads pinned `@huggingface/transformers@3.8.1` lazily on first request so:
 * - Initial page load makes ZERO remote calls and ships ZERO ML bundle bloat.
 * - Prefers WebGPU when supported, falling back cleanly to quantized WASM.
 * - Falls back from word-level to segment-level timestamps if a runtime rejects DTW.
 */

export interface WorkerTranscribeRequest {
  type: 'transcribe'
  jobId: number
  windowIndex: number
  windowStartSec: number
  windowEndSec: number
  samples: Float32Array
}

export interface WorkerWarmupRequest {
  type: 'warmup'
}

export interface WorkerCancelRequest {
  type: 'cancel'
  jobId: number
}

export type WorkerRequest = WorkerTranscribeRequest | WorkerWarmupRequest | WorkerCancelRequest

export interface WorkerToken {
  text: string
  startSec: number
  endSec: number
}

export type WorkerResponse =
  | { type: 'status'; state: 'loading-model' | 'ready'; detail?: string }
  | { type: 'chunk'; jobId: number; windowIndex: number; windowStartSec: number; windowEndSec: number; tokens: WorkerToken[] }
  | { type: 'error'; jobId: number; message: string }

interface WhisperChunk {
  text?: string
  timestamp?: [number | null, number | null]
}

interface WhisperOutput {
  text?: string
  chunks?: WhisperChunk[]
}

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<WhisperOutput>

const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js'
const MODEL_ID = 'onnx-community/whisper-tiny.en'

let pipelinePromise: Promise<AsrPipeline> | null = null
let activeJobId = 0

async function hasWebGpu(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown | null> } }
    if (!nav?.gpu) return false
    const adapter = await nav.gpu.requestAdapter()
    return Boolean(adapter)
  } catch {
    return false
  }
}

async function getPipeline(): Promise<AsrPipeline> {
  if (pipelinePromise) return pipelinePromise
  const attempt = (async () => {
    console.log('[whisper-worker] loading transformers.js', TRANSFORMERS_CDN)
    self.postMessage({ type: 'status', state: 'loading-model' } satisfies WorkerResponse)
    const mod = await import(/* @vite-ignore */ TRANSFORMERS_CDN) as {
      pipeline: (task: string, model: string, opts?: Record<string, unknown>) => Promise<AsrPipeline>
      env?: { allowLocalModels?: boolean; useBrowserCache?: boolean }
    }
    if (mod.env) {
      mod.env.allowLocalModels = false
      mod.env.useBrowserCache = true
    }

    const useGpu = await hasWebGpu()
    if (useGpu) {
      try {
        console.log('[whisper-worker] initializing model on webgpu', MODEL_ID)
        const asr = await mod.pipeline('automatic-speech-recognition', MODEL_ID, {
          device: 'webgpu',
          dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
        })
        self.postMessage({ type: 'status', state: 'ready', detail: 'webgpu' } satisfies WorkerResponse)
        return asr
      } catch (err) {
        console.warn('[whisper-worker] webgpu init failed, falling back to wasm', err)
      }
    }

    console.log('[whisper-worker] initializing model on wasm q8', MODEL_ID)
    const asr = await mod.pipeline('automatic-speech-recognition', MODEL_ID, {
      device: 'wasm',
      dtype: 'q8',
    })
    console.log('[whisper-worker] model ready on wasm')
    self.postMessage({ type: 'status', state: 'ready', detail: 'wasm' } satisfies WorkerResponse)
    return asr
  })()
  pipelinePromise = attempt
  attempt.catch(() => {
    // Only reset if model loading itself failed; keep a loaded pipeline alive across chunk errors.
    if (pipelinePromise === attempt) pipelinePromise = null
  })
  return attempt
}

function normalizeChunks(result: WhisperOutput, offsetSec: number, windowDurSec: number): WorkerToken[] {
  const raw = Array.isArray(result.chunks) ? result.chunks : []
  const tokens: WorkerToken[] = []
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!
    const text = (ch.text ?? '').trim()
    if (!text) continue
    const relStart = typeof ch.timestamp?.[0] === 'number' && Number.isFinite(ch.timestamp[0])
      ? Math.max(0, ch.timestamp[0])
      : (i > 0 && tokens.length > 0 ? tokens[tokens.length - 1]!.endSec - offsetSec : 0)
    const relEnd = typeof ch.timestamp?.[1] === 'number' && Number.isFinite(ch.timestamp[1]) && ch.timestamp[1] > relStart
      ? Math.min(windowDurSec + 0.5, ch.timestamp[1])
      : Math.min(windowDurSec, relStart + Math.max(0.35, text.split(/\s+/).length * 0.34))
    tokens.push({
      text,
      startSec: offsetSec + relStart,
      endSec: offsetSec + Math.max(relStart + 0.08, relEnd),
    })
  }
  if (tokens.length === 0 && typeof result.text === 'string' && result.text.trim()) {
    tokens.push({
      text: result.text.trim(),
      startSec: offsetSec,
      endSec: offsetSec + Math.max(1, windowDurSec),
    })
  }
  return tokens
}

self.addEventListener('message', async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data
  if (!msg) return
  if (msg.type === 'cancel') {
    const nextActive = msg.jobId + 1
    if (nextActive > activeJobId) {
      activeJobId = nextActive
      console.log('[whisper-worker] cancelled job', { cancelledJobId: msg.jobId, activeJobId })
    }
    return
  }
  if (msg.type === 'warmup') {
    // Preload Transformers.js + model weights in parallel with audio/text fetch;
    // any error will surface normally on the next transcribe request.
    void getPipeline().catch(() => {})
    return
  }
  if (msg.type !== 'transcribe') return
  if (msg.jobId < activeJobId) {
    console.log('[whisper-worker] skipping stale job before start', { jobId: msg.jobId, activeJobId, windowIndex: msg.windowIndex })
    return
  }
  activeJobId = msg.jobId

  try {
    const asr = await getPipeline()
    if (msg.jobId < activeJobId) return
    const windowDurSec = Math.max(0.5, msg.windowEndSec - msg.windowStartSec)
    // IMPORTANT: `onnx-community/whisper-tiny.en` is English-only and does not export
    // cross-attention tensors (`output_attentions=True`): passing `language`/`task` or
    // `return_timestamps: 'word'` throws in Transformers.js v3. Segment timestamps are fast & clean!
    let output = await asr(msg.samples, { return_timestamps: true })
    if (!output.text?.trim() && msg.samples.some((v) => Math.abs(v) > 0.02)) {
      // tiny.en sometimes ends at once in timestamp mode; plain mode still hears the words.
      console.log('[whisper-worker] empty window, retrying without timestamps', msg.windowIndex)
      output = await asr(msg.samples, {})
    }
    if (msg.jobId < activeJobId) return
    const tokens = normalizeChunks(output, msg.windowStartSec, windowDurSec)
    console.log('[whisper-worker] chunk done', {
      jobId: msg.jobId,
      windowIndex: msg.windowIndex,
      start: msg.windowStartSec,
      end: msg.windowEndSec,
      tokens: tokens.length,
    })
    self.postMessage({
      type: 'chunk',
      jobId: msg.jobId,
      windowIndex: msg.windowIndex,
      windowStartSec: msg.windowStartSec,
      windowEndSec: msg.windowEndSec,
      tokens,
    } satisfies WorkerResponse)
  } catch (err) {
    console.error('[whisper-worker] transcription failed', err)
    self.postMessage({
      type: 'error',
      jobId: msg.jobId,
      message: err instanceof Error ? err.message : 'Whisper transcription failed.',
    } satisfies WorkerResponse)
  }
})
