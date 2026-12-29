/** Audio windows for Whisper: 16 kHz mono PCM, fetched only where the listener is.
 *
 * LibriVox 64 kbps MP3s are constant bitrate, so a time maps straight to a byte offset. Each 30 s
 * window is a ~240 KB Range request instead of a 5–30 MB chapter download, and a one-hour chapter
 * never has to be decoded in memory at once. Anything else falls back to a full decode.
 */

export const WHISPER_SAMPLE_RATE = 16000
/** Whisper is trained on 30 s inputs; shorter windows often come back empty from tiny.en. */
export const WINDOW_SEC = 30
export const WINDOW_OVERLAP_SEC = 2
/** Cap for the full-decode fallback (~95 minutes at 64 kbps). */
export const MAX_DECODE_BYTES = 48 * 1024 * 1024

export interface AudioWindow {
  index: number
  startSec: number
  endSec: number
}

export interface AudioSlice {
  startSec: number
  samples: Float32Array
}

export interface AudioSource {
  durationSec: number
  load: (win: AudioWindow) => Promise<AudioSlice>
}

/** Fixed window grid. The last window is pulled back so it is a full 30 s too. */
export function planWindows(durationSec: number): AudioWindow[] {
  if (!(durationSec > 0)) return []
  const out: AudioWindow[] = []
  const step = WINDOW_SEC - WINDOW_OVERLAP_SEC
  for (let start = 0; ; start += step) {
    const last = start + WINDOW_SEC >= durationSec
    out.push({
      index: out.length,
      startSec: last ? Math.max(0, durationSec - WINDOW_SEC) : start,
      endSec: last ? durationSec : start + WINDOW_SEC,
    })
    if (last) return out
  }
}

/** Next window worth transcribing: the first missing one between the playhead and the lookahead. */
export function pickNextWindow(
  windows: readonly AudioWindow[],
  done: ReadonlySet<number>,
  playheadSec: number,
  lookaheadSec: number,
): AudioWindow | null {
  const last = windows.length - 1
  return windows.find((w) =>
    !done.has(w.index) &&
    (w.index === last || w.endSec > playheadSec + WINDOW_OVERLAP_SEC / 2) &&
    w.startSec <= playheadSec + lookaheadSec,
  ) ?? null
}

/** Like `pickNextWindow`, but on a slow device aims where the listener will be once the window is
 *  ready, instead of finishing every window just after it was spoken. */
export function pickReachableWindow(
  windows: readonly AudioWindow[],
  done: ReadonlySet<number>,
  playheadSec: number,
  lookaheadSec: number,
  leadSec: number,
): AudioWindow | null {
  const due = pickNextWindow(windows, done, playheadSec, lookaheadSec)
  if (!due || due.startSec > playheadSec || leadSec <= 0) return due
  return pickNextWindow(windows, done, playheadSec + leadSec, lookaheadSec) ?? due
}

const CBR_BYTE_RATES = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192].map((kbps) => (kbps * 1000) / 8)

/** Constant byte rate implied by a file's size and length, or null when it fits no MP3 bitrate. */
export function constantByteRate(sizeBytes: number, durationSec: number): number | null {
  if (!(sizeBytes > 0) || !(durationSec > 0)) return null
  const actual = sizeBytes / durationSec
  return CBR_BYTE_RATES.find((rate) => Math.abs(actual - rate) / rate < 0.03) ?? null
}

/** Size of a leading ID3v2 tag (cover art would otherwise shift every timestamp). */
export function id3TagSize(bytes: Uint8Array): number {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0
  return 10 + ((bytes[6]! & 0x7f) << 21 | (bytes[7]! & 0x7f) << 14 | (bytes[8]! & 0x7f) << 7 | (bytes[9]! & 0x7f))
}

interface Mp3Frame {
  length: number
  byteRate: number
}

const MPEG1_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const MPEG2_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]

/** Parse an MPEG Layer III frame header at `pos`. */
function readFrame(bytes: Uint8Array, pos: number): Mp3Frame | null {
  if (pos + 4 > bytes.length || bytes[pos] !== 0xff || (bytes[pos + 1]! & 0xe0) !== 0xe0) return null
  const version = (bytes[pos + 1]! >> 3) & 3
  if (version === 1 || ((bytes[pos + 1]! >> 1) & 3) !== 1) return null
  const kbps = (version === 3 ? MPEG1_KBPS : MPEG2_KBPS)[bytes[pos + 2]! >> 4]
  const baseRate = [44100, 48000, 32000][(bytes[pos + 2]! >> 2) & 3]
  if (!kbps || !baseRate) return null
  const sampleRate = version === 3 ? baseRate : version === 2 ? baseRate / 2 : baseRate / 4
  const padding = (bytes[pos + 2]! >> 1) & 1
  const length = Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / sampleRate) + padding
  return { length, byteRate: (kbps * 1000) / 8 }
}

/** First real frame at or after `from`, confirmed by a second header right behind it. */
export function findFrame(bytes: Uint8Array, from = 0): { pos: number; byteRate: number } | null {
  for (let pos = from; pos + 4 <= bytes.length; pos++) {
    const frame = readFrame(bytes, pos)
    if (frame && readFrame(bytes, pos + frame.length)) return { pos, byteRate: frame.byteRate }
  }
  return null
}

function hasVbrHeader(bytes: Uint8Array, framePos: number): boolean {
  const head = String.fromCharCode(...bytes.subarray(framePos, framePos + 64))
  return head.includes('Xing') || head.includes('VBRI')
}

function mixToMono(decoded: AudioBuffer): Float32Array {
  if (decoded.numberOfChannels === 1) return decoded.getChannelData(0).slice()
  const out = new Float32Array(decoded.length)
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const data = decoded.getChannelData(c)
    for (let i = 0; i < out.length; i++) out[i]! += data[i]! / decoded.numberOfChannels
  }
  return out
}

/** Decode straight to 16 kHz (decodeAudioData resamples to its context's rate). */
async function decode16kMono(buf: ArrayBuffer): Promise<Float32Array> {
  if (typeof OfflineAudioContext === 'undefined') throw new Error('Web Audio decoding unavailable.')
  const ctx = new OfflineAudioContext(1, WHISPER_SAMPLE_RATE, WHISPER_SAMPLE_RATE)
  return mixToMono(await ctx.decodeAudioData(buf))
}

class RangeUnavailable extends Error {}

/** Fetch windows by byte range. Throws `RangeUnavailable` when the file can't be seeked by offset. */
function rangedSource(url: string, sizeBytes: number, byteRate: number, signal: AbortSignal): AudioSource {
  let audioStart: number | null = null

  const fetchRange = async (from: number, to: number): Promise<Uint8Array<ArrayBuffer>> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url, { headers: { Range: `bytes=${from}-${Math.min(to, sizeBytes) - 1}` }, signal })
        if (res.status === 206) return new Uint8Array(await res.arrayBuffer())
        void res.body?.cancel().catch(() => {})
        if (res.status === 200) throw new RangeUnavailable('Server ignored Range')
        throw new Error(`Audio range failed (${res.status})`)
      } catch (err) {
        if (signal.aborted || err instanceof RangeUnavailable || attempt >= 1) throw err
        console.warn('[diggity-sync] audio range failed, retrying once', err)
      }
    }
  }

  const readStart = (bytes: Uint8Array): void => {
    const tag = id3TagSize(bytes)
    if (tag + 4096 > bytes.length) {
      audioStart = tag
      return
    }
    const frame = findFrame(bytes, tag)
    if (!frame || frame.byteRate !== byteRate || hasVbrHeader(bytes, frame.pos)) {
      throw new RangeUnavailable('Not a constant-bitrate MP3')
    }
    audioStart = frame.pos
  }

  return {
    durationSec: sizeBytes / byteRate,
    load: async (win) => {
      const spanBytes = Math.ceil((win.endSec - win.startSec) * byteRate)
      let from = 0
      let bytes: Uint8Array<ArrayBuffer> | null = null
      if (audioStart === null) {
        // The opening window doubles as the header probe, saving a round trip on a fresh chapter.
        const probe = await fetchRange(0, win.startSec === 0 ? spanBytes + 8192 : 16384)
        readStart(probe)
        if (win.startSec === 0 && audioStart! < 8192) bytes = probe
      }
      if (!bytes) {
        from = audioStart! + Math.floor(win.startSec * byteRate)
        bytes = await fetchRange(from, from + spanBytes)
      }
      const frame = findFrame(bytes, from === 0 ? audioStart! : 0)
      if (!frame) throw new RangeUnavailable('No MP3 frame in range')
      let samples: Float32Array
      try {
        samples = await decode16kMono(bytes.slice(frame.pos).buffer)
      } catch (err) {
        if (signal.aborted) throw err
        throw new RangeUnavailable(err instanceof Error ? `Range decode failed: ${err.message}` : 'Range decode failed')
      }
      return {
        startSec: Math.max(0, (from + frame.pos - audioStart!) / byteRate),
        samples: samples.subarray(0, WINDOW_SEC * WHISPER_SAMPLE_RATE).slice(),
      }
    },
  }
}

/** Download and decode the whole file (local files, VBR, or servers without Range). */
async function fullSource(url: string, signal: AbortSignal): Promise<AudioSource> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`Audio fetch failed (${res.status})`)
  if (Number(res.headers.get('content-length') ?? 0) > MAX_DECODE_BYTES) {
    void res.body?.cancel().catch(() => {})
    throw new Error('Audio file exceeds safe browser decode cap.')
  }
  const buf = await res.arrayBuffer()
  if (buf.byteLength === 0 || buf.byteLength > MAX_DECODE_BYTES) {
    throw new Error('Audio buffer empty or too large for browser transcription.')
  }
  const pcm = await decode16kMono(buf)
  return {
    durationSec: pcm.length / WHISPER_SAMPLE_RATE,
    load: async (win) => ({
      startSec: win.startSec,
      samples: pcm.slice(Math.floor(win.startSec * WHISPER_SAMPLE_RATE), Math.ceil(win.endSec * WHISPER_SAMPLE_RATE)),
    }),
  }
}

/** Open a chapter for windowed reading, by Range when the file allows it. */
export async function openAudio(
  url: string,
  opts: { sizeBytes: number; durationSec: number; signal: AbortSignal },
): Promise<AudioSource> {
  const byteRate = /^https?:/i.test(url) ? constantByteRate(opts.sizeBytes, opts.durationSec) : null
  if (!byteRate) return fullSource(url, opts.signal)

  const ranged = rangedSource(url, opts.sizeBytes, byteRate, opts.signal)
  let full: Promise<AudioSource> | null = null
  return {
    durationSec: ranged.durationSec,
    load: async (win) => {
      if (!full) {
        try {
          return await ranged.load(win)
        } catch (err) {
          if (!(err instanceof RangeUnavailable)) throw err
          console.warn('[diggity-sync] range reads unavailable, decoding the full chapter', err.message)
          const attempt = fullSource(url, opts.signal)
          full = attempt
          // Let a later window try again after a dropped download.
          attempt.catch(() => { if (full === attempt) full = null })
        }
      }
      return (await full).load(win)
    },
  }
}
