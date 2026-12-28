/** Decode CORS-clean audiobook audio into 16 kHz mono Float32Array windows for Whisper. */

export const WHISPER_SAMPLE_RATE = 16000
/** Safety cap (~48 MB covers ~95 minutes at 64 kbps MP3 without blowing mobile memory). */
export const MAX_DECODE_BYTES = 48 * 1024 * 1024

/** Resample an AudioBuffer to 16 kHz mono Float32Array using OfflineAudioContext. */
async function resampleTo16kMono(decoded: AudioBuffer): Promise<Float32Array> {
  if (decoded.sampleRate === WHISPER_SAMPLE_RATE && decoded.numberOfChannels === 1) {
    return decoded.getChannelData(0).slice()
  }
  const targetLen = Math.max(1, Math.ceil(decoded.duration * WHISPER_SAMPLE_RATE))
  if (typeof OfflineAudioContext !== 'undefined') {
    const offline = new OfflineAudioContext(1, targetLen, WHISPER_SAMPLE_RATE)
    const src = offline.createBufferSource()
    src.buffer = decoded
    src.connect(offline.destination)
    src.start(0)
    const rendered = await offline.startRendering()
    return rendered.getChannelData(0).slice()
  }
  // Simple linear downsampler fallback if OfflineAudioContext is unavailable.
  const ch0 = decoded.getChannelData(0)
  const ratio = decoded.sampleRate / WHISPER_SAMPLE_RATE
  const out = new Float32Array(targetLen)
  for (let i = 0; i < targetLen; i++) {
    const pos = i * ratio
    const idx = Math.floor(pos)
    const frac = pos - idx
    const a = ch0[idx] ?? 0
    const b = ch0[Math.min(ch0.length - 1, idx + 1)] ?? a
    out[i] = a + (b - a) * frac
  }
  return out
}

/** Fetch an MP3/audio URL (or local blob/file) and decode to 16 kHz mono PCM. */
export async function fetchAndDecodeAudio16k(
  url: string,
  opts?: { signal?: AbortSignal; maxBytes?: number },
): Promise<{ pcm: Float32Array; durationSec: number }> {
  const maxBytes = opts?.maxBytes ?? MAX_DECODE_BYTES
  const res = await fetch(url, { signal: opts?.signal })
  if (!res.ok) throw new Error(`Audio fetch failed (${res.status})`)
  const lenHeader = Number(res.headers.get('content-length') ?? 0)
  if (lenHeader > maxBytes) throw new Error('Audio file exceeds safe browser decode cap.')

  const buf = await res.arrayBuffer()
  if (opts?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
    throw new Error('Audio buffer empty or too large for browser transcription.')
  }

  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) throw new Error('Web Audio decoding unavailable.')

  const ctx = new AudioCtx()
  try {
    const decoded = await ctx.decodeAudioData(buf.slice(0))
    const pcm = await resampleTo16kMono(decoded)
    return { pcm, durationSec: decoded.duration }
  } finally {
    void ctx.close().catch(() => {})
  }
}

export interface AudioWindow {
  index: number
  startSec: number
  endSec: number
  samples: Float32Array
}

/** Slice a 16 kHz mono PCM array into overlapping Whisper-friendly windows,
 * ordered starting at `priorityStartSec` with a smaller initial window so
 * synced words lock onto the active voice almost immediately. */
export function buildPriorityWindows(
  pcm: Float32Array,
  priorityStartSec = 0,
  windowSec = 30,
  overlapSec = 2,
  firstWindowSec = 16,
): AudioWindow[] {
  const totalSec = pcm.length / WHISPER_SAMPLE_RATE
  if (totalSec <= 0) return []
  const raw: Array<{ index: number; startSec: number; endSec: number }> = []
  let start = 0
  let index = 0
  while (start < totalSec - 0.5) {
    const winLen = index === 0 ? Math.min(windowSec, Math.max(8, firstWindowSec)) : windowSec
    const end = Math.min(totalSec, start + winLen)
    raw.push({ index, startSec: start, endSec: end })
    if (end >= totalSec) break
    start += Math.max(5, winLen - overlapSec)
    index++
  }

  const pivotIdx = raw.findIndex((w) => w.endSec > priorityStartSec)
  const ordered = pivotIdx > 0
    ? [...raw.slice(pivotIdx), ...raw.slice(0, pivotIdx)]
    : raw

  return ordered.map((w) => {
    const s0 = Math.max(0, Math.floor(w.startSec * WHISPER_SAMPLE_RATE))
    const s1 = Math.min(pcm.length, Math.ceil(w.endSec * WHISPER_SAMPLE_RATE))
    return {
      index: w.index,
      startSec: w.startSec,
      endSec: w.endSec,
      samples: pcm.slice(s0, s1),
    }
  })
}
