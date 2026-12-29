/** Lightweight Web Audio synth for Sky Flap. Safe when muted or unsupported. */

let ctx: AudioContext | null = null
let muted = false

function context(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    try { ctx = new Ctor() } catch { return null }
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  return ctx
}

export function setMuted(next: boolean): void {
  muted = next
}

export function isMuted(): boolean {
  return muted
}

function tone(freq: number, endFreq: number, duration: number, type: OscillatorType, gainPeak: number): void {
  const c = context()
  if (!c) return
  const now = c.currentTime
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, now)
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration)
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
  osc.connect(gain)
  gain.connect(c.destination)
  osc.start(now)
  osc.stop(now + duration + 0.02)
}

export function playFlap(): void {
  tone(280, 520, 0.09, 'triangle', 0.14)
}

export function playScore(score: number): void {
  const boost = Math.min(8, score % 12) * 18
  tone(587 + boost, 880 + boost, 0.11, 'sine', 0.14)
}

export function playBest(): void {
  const c = context()
  if (!c) return
  const notes = [523.25, 659.25, 783.99, 1046.5]
  notes.forEach((f, i) => {
    const now = c.currentTime + i * 0.06
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(f, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.12, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
    osc.connect(gain)
    gain.connect(c.destination)
    osc.start(now)
    osc.stop(now + 0.2)
  })
}

export function playHit(): void {
  tone(190, 58, 0.18, 'sawtooth', 0.14)
}
