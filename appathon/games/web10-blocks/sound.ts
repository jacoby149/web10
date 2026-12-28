/** Crisp jewel-pop Web Audio synth for Web10 Blocks. */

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

export function playPlace(): void {
  const c = context()
  if (!c) return
  const now = c.currentTime
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(220, now)
  osc.frequency.exponentialRampToValueAtTime(140, now + 0.06)
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.linearRampToValueAtTime(0.11, now + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07)
  osc.connect(gain)
  gain.connect(c.destination)
  osc.start(now)
  osc.stop(now + 0.08)
}

export function playClear(lines: number, combo: number): void {
  const c = context()
  if (!c) return
  const base = 392 + Math.min(8, combo - 1) * 42
  const notes = lines > 1 ? [base, base * 1.25, base * 1.5] : [base, base * 1.25]
  notes.forEach((freq, i) => {
    const now = c.currentTime + i * 0.05
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.14, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)
    osc.connect(gain)
    gain.connect(c.destination)
    osc.start(now)
    osc.stop(now + 0.24)
  })
}

export function playGameOver(): void {
  const c = context()
  if (!c) return
  ;[280, 220, 160].forEach((freq, i) => {
    const now = c.currentTime + i * 0.09
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.09, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
    osc.connect(gain)
    gain.connect(c.destination)
    osc.start(now)
    osc.stop(now + 0.18)
  })
}
