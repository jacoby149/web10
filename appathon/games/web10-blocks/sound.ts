/** Tactile lacquer-click and harmonic marimba chime Web Audio synth for Web10 Blocks. */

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

  // Soft wooden/lacquer body thud
  const body = c.createOscillator()
  const bodyGain = c.createGain()
  body.type = 'sine'
  body.frequency.setValueAtTime(195, now)
  body.frequency.exponentialRampToValueAtTime(92, now + 0.065)
  bodyGain.gain.setValueAtTime(0.0001, now)
  bodyGain.gain.linearRampToValueAtTime(0.14, now + 0.006)
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085)
  body.connect(bodyGain)
  bodyGain.connect(c.destination)
  body.start(now)
  body.stop(now + 0.09)

  // Crisp subtle seat click
  const tick = c.createOscillator()
  const tickGain = c.createGain()
  tick.type = 'triangle'
  tick.frequency.setValueAtTime(640, now)
  tick.frequency.exponentialRampToValueAtTime(280, now + 0.022)
  tickGain.gain.setValueAtTime(0.0001, now)
  tickGain.gain.linearRampToValueAtTime(0.055, now + 0.003)
  tickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03)
  tick.connect(tickGain)
  tickGain.connect(c.destination)
  tick.start(now)
  tick.stop(now + 0.035)
}

export function playClear(lines: number, combo: number): void {
  const c = context()
  if (!c) return
  const scale = [392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99, 880.0]
  const base = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))] ?? 392.0
  const ratios = lines >= 3
    ? [1, 1.25, 1.5, 2]
    : lines === 2
      ? [1, 1.25, 1.5]
      : [1, 1.25]

  const t0 = c.currentTime
  // Low impact punch on multi-line clears
  if (lines >= 2) {
    const sub = c.createOscillator()
    const subGain = c.createGain()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(150, t0)
    sub.frequency.exponentialRampToValueAtTime(58, t0 + 0.14)
    subGain.gain.setValueAtTime(0.0001, t0)
    subGain.gain.linearRampToValueAtTime(0.14, t0 + 0.008)
    subGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16)
    sub.connect(subGain)
    subGain.connect(c.destination)
    sub.start(t0)
    sub.stop(t0 + 0.17)
  }

  ratios.forEach((ratio, i) => {
    const now = t0 + i * 0.042
    const freq = base * ratio
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.13, now + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28)
    osc.connect(gain)
    gain.connect(c.destination)
    osc.start(now)
    osc.stop(now + 0.3)

    // Soft glassy overtone shimmer
    const over = c.createOscillator()
    const overGain = c.createGain()
    over.type = 'sine'
    over.frequency.setValueAtTime(freq * 2, now)
    overGain.gain.setValueAtTime(0.0001, now)
    overGain.gain.linearRampToValueAtTime(0.035, now + 0.01)
    overGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
    over.connect(overGain)
    overGain.connect(c.destination)
    over.start(now)
    over.stop(now + 0.2)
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
    gain.gain.linearRampToValueAtTime(0.08, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
    osc.connect(gain)
    gain.connect(c.destination)
    osc.start(now)
    osc.stop(now + 0.18)
  })
}
