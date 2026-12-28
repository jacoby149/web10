/** Procedural Web Audio ceramic foley for Kiln Drop (zero external audio files). */

export class KilnSound {
  private ctx: AudioContext | null = null
  private muted = false

  setMuted(muted: boolean): void {
    this.muted = muted
  }

  get isMuted(): boolean {
    return this.muted
  }

  private ensure(): AudioContext | null {
    if (this.muted || typeof AudioContext === 'undefined') return null
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext()
      } catch {
        return null
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  private tone(freq: number, endFreq: number, duration: number, type: OscillatorType, gainPeak: number, delay = 0): void {
    const ctx = this.ensure()
    if (!ctx) return
    const now = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + duration + 0.015)
  }

  move(): void {
    this.tone(280, 210, 0.035, 'triangle', 0.045)
  }

  turn(): void {
    this.tone(420, 560, 0.055, 'sine', 0.055)
  }

  hold(): void {
    this.tone(330, 440, 0.07, 'triangle', 0.05)
  }

  lock(hard = false): void {
    this.tone(hard ? 190 : 150, 72, hard ? 0.095 : 0.07, 'triangle', hard ? 0.13 : 0.085)
  }

  clear(lines: number, streak: number, glazeMatch: boolean): void {
    const base = 392 * Math.pow(1.06, Math.min(8, Math.max(0, streak - 1)))
    const notes = lines >= 3 ? [1, 1.25, 1.5, 2] : lines === 2 ? [1, 1.25, 1.5] : [1, 1.5]
    notes.forEach((ratio, idx) => {
      this.tone(base * ratio, base * ratio * 1.01, 0.22, 'sine', 0.09, idx * 0.055)
    })
    if (glazeMatch) {
      this.tone(base * 2, base * 2.5, 0.24, 'triangle', 0.06, 0.11)
    }
  }

  over(): void {
    this.tone(260, 140, 0.28, 'sine', 0.08, 0)
    this.tone(195, 98, 0.36, 'triangle', 0.07, 0.16)
  }
}
