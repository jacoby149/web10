/** Audio subsystem for Diggity Run (audiobook-only, zero browser TTS):
 * 1. `AudiobookPlayer`: Streams real human-read MP3s from Archive.org (`crossOrigin="anonymous"`)
 *    or dropped local audio files, with `audio.currentTime` as the master clock,
 *    pitch-preserving playback rate, sleep timer, and a Web Audio `AnalyserNode`.
 * 2. `SfxEngine`: Subtle decoupled game chimes (own mute toggle).
 */

export type AudioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'

export interface AudioSnapshot {
  status: AudioStatus
  currentTime: number
  duration: number
  bufferedEnd: number
  playbackRate: number
  energy: number
  bands: number[]
  sleepRemainingSec: number | null
  sleepEndOfChapter: boolean
  errorMessage: string
}

export class AudiobookPlayer {
  private readonly audio: HTMLAudioElement
  private audioCtx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private sourceNode: MediaElementAudioSourceNode | null = null
  private freqBuf: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(32))
  private activeObjectUrl: string | null = null
  private pendingStartListener: (() => void) | null = null
  private loadToken = 0
  private lastLoad: { url: string; isObjectUrl: boolean } | null = null
  private lastTimeSec = 0
  private autoRetried = false
  private status: AudioStatus = 'idle'
  private errorMessage = ''
  private sleepDeadlineMs: number | null = null
  private sleepEndOfChapter = false
  private smoothEnergy = 0
  private readonly bands: number[] = Array(12).fill(0)
  private onStateChange?: () => void
  private onChapterEnd?: () => void

  constructor(opts?: { onStateChange?: () => void; onChapterEnd?: () => void }) {
    this.onStateChange = opts?.onStateChange
    this.onChapterEnd = opts?.onChapterEnd
    this.audio = new Audio()
    this.audio.preload = 'metadata'
    this.audio.crossOrigin = 'anonymous'
    this.setPreservesPitch(true)

    this.audio.addEventListener('loadstart', () => {
      this.status = 'loading'
      this.errorMessage = ''
      this.onStateChange?.()
    })
    this.audio.addEventListener('waiting', () => {
      if (this.status === 'playing') {
        this.status = 'loading'
        this.onStateChange?.()
      }
    })
    this.audio.addEventListener('canplay', () => {
      if (this.status === 'loading') {
        this.status = this.audio.paused ? 'paused' : 'playing'
        this.onStateChange?.()
      }
    })
    this.audio.addEventListener('playing', () => {
      this.status = 'playing'
      this.autoRetried = false
      this.errorMessage = ''
      this.onStateChange?.()
    })
    this.audio.addEventListener('pause', () => {
      if (this.status !== 'ended' && this.status !== 'idle' && this.status !== 'error') {
        this.status = 'paused'
        this.onStateChange?.()
      }
    })
    this.audio.addEventListener('ended', () => {
      this.status = 'ended'
      this.onStateChange?.()
      if (this.sleepEndOfChapter) {
        this.sleepEndOfChapter = false
        return
      }
      this.onChapterEnd?.()
    })
    this.audio.addEventListener('error', () => {
      const mediaErr = this.audio.error
      console.error('[diggity-audio] media error', {
        code: mediaErr?.code ?? null,
        message: mediaErr?.message ?? '',
        src: this.audio.src,
      })
      if (!this.autoRetried && this.lastLoad && !this.lastLoad.isObjectUrl) {
        const token = this.loadToken
        this.autoRetried = true
        this.status = 'loading'
        window.setTimeout(() => { if (token === this.loadToken) this.retry() }, 1200)
        this.onStateChange?.()
        return
      }
      this.status = 'error'
      this.errorMessage = 'Stream unavailable right now. Retry or pick another chapter.'
      this.onStateChange?.()
    })
  }

  private setPreservesPitch(enabled: boolean): void {
    const a = this.audio as HTMLAudioElement & {
      preservesPitch?: boolean
      mozPreservesPitch?: boolean
      webkitPreservesPitch?: boolean
    }
    if ('preservesPitch' in a) a.preservesPitch = enabled
    if ('mozPreservesPitch' in a) a.mozPreservesPitch = enabled
    if ('webkitPreservesPitch' in a) a.webkitPreservesPitch = enabled
  }

  private revokeObjectUrl(): void {
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl)
      this.activeObjectUrl = null
    }
  }

  private clearPendingStart(): void {
    if (this.pendingStartListener) {
      this.audio.removeEventListener('loadedmetadata', this.pendingStartListener)
      this.pendingStartListener = null
    }
  }

  private ensureAnalyser(): void {
    if (this.analyser || typeof AudioContext === 'undefined') return
    try {
      this.audioCtx = new AudioContext()
      this.sourceNode = this.audioCtx.createMediaElementSource(this.audio)
      this.analyser = this.audioCtx.createAnalyser()
      this.analyser.fftSize = 64
      this.analyser.smoothingTimeConstant = 0.78
      this.freqBuf = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
      this.sourceNode.connect(this.analyser)
      this.analyser.connect(this.audioCtx.destination)
    } catch {
      // Keep direct HTMLAudioElement playback working even if Web Audio fails.
    }
  }

  load(url: string, opts?: { startSec?: number; playbackRate?: number; autoPlay?: boolean; isObjectUrl?: boolean }): void {
    this.autoRetried = false
    this.openSource(url, opts)
  }

  /** Reopen a failed stream where it stopped. */
  retry(): void {
    if (!this.lastLoad) return
    console.log('[diggity-audio] retrying stream', { url: this.lastLoad.url, timeSec: this.lastTimeSec })
    this.openSource(this.lastLoad.url, {
      startSec: this.lastTimeSec,
      playbackRate: this.audio.playbackRate,
      autoPlay: true,
      isObjectUrl: this.lastLoad.isObjectUrl,
    })
  }

  private openSource(url: string, opts?: { startSec?: number; playbackRate?: number; autoPlay?: boolean; isObjectUrl?: boolean }): void {
    this.loadToken++
    this.clearPendingStart()
    this.lastLoad = { url, isObjectUrl: opts?.isObjectUrl ?? false }
    this.lastTimeSec = Math.max(0, opts?.startSec ?? 0)
    if (this.activeObjectUrl && this.activeObjectUrl !== url) {
      this.revokeObjectUrl()
    }
    if (opts?.isObjectUrl) this.activeObjectUrl = url
    this.ensureAnalyser()
    this.status = 'loading'
    this.errorMessage = ''
    this.audio.crossOrigin = opts?.isObjectUrl ? null : 'anonymous'
    this.audio.src = url
    if (opts?.playbackRate) this.setPlaybackRate(opts.playbackRate)
    const startSec = Math.max(0, opts?.startSec ?? 0)
    if (startSec > 0) {
      const token = this.loadToken
      const applyStart = (): void => {
        if (this.pendingStartListener === applyStart) this.pendingStartListener = null
        if (token !== this.loadToken) return
        try {
          if (Number.isFinite(this.audio.duration) && startSec < this.audio.duration - 2) {
            this.audio.currentTime = startSec
          }
        } catch {
          // Ignore seek error before metadata.
        }
      }
      this.pendingStartListener = applyStart
      this.audio.addEventListener('loadedmetadata', applyStart, { once: true })
    }
    this.audio.load()
    this.onStateChange?.()
    if (opts?.autoPlay) void this.play()
  }

  async play(): Promise<void> {
    if (!this.audio.src) return
    const token = this.loadToken
    this.ensureAnalyser()
    if (this.audioCtx?.state === 'suspended') {
      try {
        await this.audioCtx.resume()
      } catch {
        // Ignore autoplay block.
      }
    }
    if (token !== this.loadToken) return
    try {
      await this.audio.play()
    } catch (err) {
      // Ignore AbortError caused by switching to a newer chapter mid-load.
      if (token !== this.loadToken || this.audio.error) return
      console.warn('[diggity-audio] play interrupted or blocked', err)
      this.status = 'paused'
      this.onStateChange?.()
    }
  }

  pause(): void {
    this.audio.pause()
  }

  stop(): void {
    this.loadToken++
    this.clearPendingStart()
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    this.revokeObjectUrl()
    this.status = 'idle'
    this.errorMessage = ''
    this.smoothEnergy = 0
    this.bands.fill(0)
    this.clearSleepTimer()
    this.onStateChange?.()
  }

  seek(sec: number): void {
    if (!this.audio.src || !Number.isFinite(sec)) return
    const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : sec
    try {
      this.audio.currentTime = Math.max(0, Math.min(dur > 0 ? dur : sec, sec))
    } catch {
      // Ignore while seeking unbuffered.
    }
  }

  skip(deltaSec: number): void {
    this.seek(this.currentTime + deltaSec)
  }

  setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(2.25, rate))
    // `load()` resets the rate to the default, so a new chapter would drop back to 1x.
    this.audio.defaultPlaybackRate = clamped
    this.audio.playbackRate = clamped
    this.setPreservesPitch(true)
  }

  setSleepMinutes(minutes: number | 'chapter' | 0): void {
    if (minutes === 'chapter') {
      this.sleepDeadlineMs = null
      this.sleepEndOfChapter = true
    } else if (minutes > 0) {
      this.sleepEndOfChapter = false
      this.sleepDeadlineMs = Date.now() + minutes * 60_000
    } else {
      this.clearSleepTimer()
    }
    this.onStateChange?.()
  }

  clearSleepTimer(): void {
    this.sleepDeadlineMs = null
    this.sleepEndOfChapter = false
  }

  get currentTime(): number {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0
  }

  get duration(): number {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : 0
  }

  get isPlaying(): boolean {
    return !this.audio.paused && !this.audio.ended && this.status === 'playing'
  }

  sample(): AudioSnapshot {
    if (this.isPlaying) this.lastTimeSec = this.currentTime
    let sleepRemainingSec: number | null = null
    if (this.sleepDeadlineMs !== null) {
      const rem = (this.sleepDeadlineMs - Date.now()) / 1000
      if (rem <= 0) {
        this.sleepDeadlineMs = null
        this.pause()
      } else {
        sleepRemainingSec = rem
      }
    }

    let rawEnergy = 0
    if (this.analyser && this.isPlaying) {
      try {
        this.analyser.getByteFrequencyData(this.freqBuf)
        let sum = 0
        const len = Math.min(this.freqBuf.length, 24)
        for (let i = 0; i < len; i++) {
          sum += this.freqBuf[i]! / 255
        }
        rawEnergy = len > 0 ? sum / len : 0
        for (let b = 0; b < this.bands.length; b++) {
          const idx = Math.min(this.freqBuf.length - 1, b * 2)
          const v = this.freqBuf[idx]! / 255
          this.bands[b] = this.bands[b]! * 0.65 + v * 0.35
        }
      } catch {
        rawEnergy = 0
      }
    } else {
      for (let b = 0; b < this.bands.length; b++) {
        this.bands[b] = this.bands[b]! * 0.85
      }
    }
    this.smoothEnergy = this.smoothEnergy * 0.78 + rawEnergy * 0.22

    let bufferedEnd = 0
    try {
      if (this.audio.buffered.length > 0) {
        bufferedEnd = this.audio.buffered.end(this.audio.buffered.length - 1)
      }
    } catch {
      bufferedEnd = 0
    }

    return {
      status: this.status,
      currentTime: this.currentTime,
      duration: this.duration,
      bufferedEnd,
      playbackRate: this.audio.playbackRate,
      energy: Math.min(1, this.smoothEnergy * 1.8),
      bands: this.bands,
      sleepRemainingSec,
      sleepEndOfChapter: this.sleepEndOfChapter,
      errorMessage: this.errorMessage,
    }
  }
}

/** Gentle decoupled game sound effects (separate toggle from audiobook audio). */
export class SfxEngine {
  private ctx: AudioContext | null = null
  private enabled = true

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
  }

  tone(freq: number, dur = 0.08, type: OscillatorType = 'triangle', vol = 0.032): void {
    if (!this.enabled) return
    try {
      if (!this.ctx) this.ctx = new AudioContext()
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime)
      gain.gain.setValueAtTime(vol, this.ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.0008, this.ctx.currentTime + dur)
      osc.connect(gain)
      gain.connect(this.ctx.destination)
      osc.start()
      osc.stop(this.ctx.currentTime + dur)
    } catch {
      // Optional audio.
    }
  }

  jump(): void { this.tone(392, 0.075, 'triangle', 0.028) }
  doubleJump(): void { this.tone(523.25, 0.09, 'triangle', 0.032) }
  land(): void { this.tone(220, 0.045, 'sine', 0.018) }
  star(combo: number): void {
    const semitones = Math.min(12, combo)
    this.tone(587.33 * Math.pow(2, semitones / 12), 0.13, 'triangle', 0.035)
  }
  bounce(): void { this.tone(185, 0.16, 'sine', 0.03) }
  finish(): void {
    this.tone(523.25, 0.14, 'triangle', 0.038)
    window.setTimeout(() => this.tone(659.25, 0.14, 'triangle', 0.038), 110)
    window.setTimeout(() => this.tone(783.99, 0.28, 'triangle', 0.04), 220)
  }
}
