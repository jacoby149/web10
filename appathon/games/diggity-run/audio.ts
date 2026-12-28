/** Audio subsystem for Diggity Run:
 * 1. `AudiobookPlayer`: Streams real human-read MP3s from Archive.org (`crossOrigin="anonymous"`)
 *    with `audio.currentTime` as the master clock, pitch-preserving playback rate, sleep timer,
 *    and a live Web Audio `AnalyserNode` driving skyline visuals.
 * 2. `SmartNarrator`: Sentence-level Web Speech fallback (OFF by default) with natural voice
 *    ranking and pitch=1.0 — never clipped single-word robot spam.
 * 3. `SfxEngine`: Subtle decoupled game chimes (own mute toggle).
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

const NOVELTY_VOICES = /zarvox|bells|boing|bubbles|cellos|deranged|good news|hysterical|pipe organ|trinoids|whisper|albert|bad news|bahh|jester|organ|superstar|wobble|fred|ralph|junior|kathy|princess/i

/** Score installed browser voices so we pick natural voices instead of compact robots. */
export function rankVoice(v: SpeechSynthesisVoice): number {
  let score = 0
  const name = v.name
  if (/^en\b/i.test(v.lang)) score += 100
  else if (/^en[-_]/i.test(v.lang)) score += 90
  if (NOVELTY_VOICES.test(name)) score -= 500
  if (/online \(natural\)/i.test(name)) score += 120
  else if (/premium/i.test(name)) score += 110
  else if (/enhanced|natural/i.test(name)) score += 95
  else if (/google\s+(us|uk)\s+english/i.test(name)) score += 75
  else if (/\b(ava|allison|evan|nathan|samantha|serena|oliver|daniel|karen|moira|tessa|aria|jenny|guy|libby)\b/i.test(name)) score += 50
  if (/espeak|compact/i.test(name)) score -= 40
  if (v.default) score += 5
  return score
}

export function listPreferredVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return []
  try {
    return [...window.speechSynthesis.getVoices()]
      .filter((v) => !NOVELTY_VOICES.test(v.name) && /^en/i.test(v.lang))
      .sort((a, b) => rankVoice(b) - rankVoice(a))
  } catch {
    return []
  }
}

export class AudiobookPlayer {
  private readonly audio: HTMLAudioElement
  private audioCtx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private sourceNode: MediaElementAudioSourceNode | null = null
  private freqBuf: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(32))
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

  load(url: string, opts?: { startSec?: number; playbackRate?: number; autoPlay?: boolean }): void {
    this.ensureAnalyser()
    this.status = 'loading'
    this.errorMessage = ''
    this.audio.src = url
    if (opts?.playbackRate) this.setPlaybackRate(opts.playbackRate)
    const startSec = Math.max(0, opts?.startSec ?? 0)
    if (startSec > 0) {
      const applyStart = (): void => {
        try {
          if (Number.isFinite(this.audio.duration) && startSec < this.audio.duration - 2) {
            this.audio.currentTime = startSec
          }
        } catch {
          // Ignore seek error before metadata.
        }
      }
      this.audio.addEventListener('loadedmetadata', applyStart, { once: true })
    }
    this.audio.load()
    this.onStateChange?.()
    if (opts?.autoPlay) void this.play()
  }

  async play(): Promise<void> {
    if (!this.audio.src) return
    this.ensureAnalyser()
    if (this.audioCtx?.state === 'suspended') {
      try {
        await this.audioCtx.resume()
      } catch {
        // Ignore autoplay block.
      }
    }
    try {
      await this.audio.play()
    } catch {
      this.status = 'paused'
      this.onStateChange?.()
    }
  }

  pause(): void {
    this.audio.pause()
  }

  stop(): void {
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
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
    this.audio.playbackRate = clamped
    this.setPreservesPitch(true)
  }

  setVolume(vol: number): void {
    this.audio.volume = Math.max(0, Math.min(1, vol))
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

  hasSource(): boolean {
    return Boolean(this.audio.src)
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
    // Check sleep timer expiration cleanly inside the loop.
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

/** Sentence-level Web Speech narrator (OPT-IN only; natural pitch=1.0). */
export class SmartNarrator {
  private voiceName = ''
  private rate = 1.0
  private enabled = false
  private sentences: string[] = []
  private index = 0
  private active = false
  private onSentence?: (sentenceIndex: number, sentence: string) => void

  constructor(onSentence?: (sentenceIndex: number, sentence: string) => void) {
    this.onSentence = onSentence
  }

  configure(opts: { enabled?: boolean; voiceName?: string; rate?: number }): void {
    if (opts.enabled !== undefined) this.enabled = opts.enabled
    if (opts.voiceName !== undefined) this.voiceName = opts.voiceName
    if (opts.rate !== undefined) this.rate = Math.max(0.7, Math.min(1.8, opts.rate))
    if (!this.enabled) this.cancel()
  }

  setScript(sentences: string[], startIndex = 0): void {
    this.sentences = sentences
    this.index = Math.max(0, Math.min(sentences.length, startIndex))
  }

  start(fromIndex?: number): void {
    if (!this.enabled || this.sentences.length === 0) return
    if (fromIndex !== undefined) this.index = fromIndex
    this.active = true
    this.speakCurrent()
  }

  pause(): void {
    this.active = false
    this.cancel()
  }

  cancel(): void {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    } catch {
      // Ignore.
    }
  }

  private resolveVoice(): SpeechSynthesisVoice | null {
    const voices = listPreferredVoices()
    if (voices.length === 0) return null
    if (this.voiceName) {
      const exact = voices.find((v) => v.name === this.voiceName)
      if (exact) return exact
    }
    return voices[0] ?? null
  }

  private speakCurrent(): void {
    if (!this.active || !this.enabled) return
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const text = this.sentences[this.index]
    if (!text) {
      this.active = false
      return
    }
    this.cancel()
    try {
      const utter = new SpeechSynthesisUtterance(text)
      const voice = this.resolveVoice()
      if (voice) utter.voice = voice
      utter.rate = this.rate
      // Always natural pitch — no cartoonish high/low distortion.
      utter.pitch = 1.0
      utter.onend = () => {
        if (!this.active || !this.enabled) return
        this.index++
        if (this.index < this.sentences.length) {
          this.speakCurrent()
        } else {
          this.active = false
        }
      }
      utter.onerror = () => {
        this.active = false
      }
      this.onSentence?.(this.index, text)
      window.speechSynthesis.speak(utter)
    } catch {
      this.active = false
    }
  }
}

/** Gentle decoupled game sound effects (separate toggle from audiobook/voice). */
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
