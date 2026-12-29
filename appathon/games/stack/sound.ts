/** Musical pentatonic Web Audio chimes for Stack. */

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

export function setMuted(next: boolean): void { muted = next }
export function isMuted(): boolean { return muted }

const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]

export function playPlace(streak: number): void {
  const c = context()
  if (!c) return
  const freq = streak > 0
    ? PENTATONIC[Math.min(PENTATONIC.length - 1, streak - 1)]!
    : 210
  const now = c.currentTime
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = streak > 0 ? 'triangle' : 'sine'
  osc.frequency.setValueAtTime(freq, now)
  if (streak === 0) osc.frequency.exponentialRampToValueAtTime(145, now + 0.08)
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.linearRampToValueAtTime(streak > 0 ? 0.14 : 0.1, now + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + (streak > 0 ? 0.24 : 0.1))
  osc.connect(gain)
  gain.connect(c.destination)
  osc.start(now)
  osc.stop(now + 0.26)
}

export function playMiss(): void {
  const c = context()
  if (!c) return
  const now = c.currentTime
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(185, now)
  osc.frequency.exponentialRampToValueAtTime(68, now + 0.22)
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.linearRampToValueAtTime(0.11, now + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24)
  osc.connect(gain)
  gain.connect(c.destination)
  osc.start(now)
  osc.stop(now + 0.26)
}
