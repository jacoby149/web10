let audio: AudioContext | null = null
let muted = false
try { muted = localStorage.getItem('web10-paintball:muted') === '1' } catch { /* Start unmuted. */ }

export const isMuted = (): boolean => muted
export const setMuted = (value: boolean): void => {
  muted = value
  try { localStorage.setItem('web10-paintball:muted', value ? '1' : '0') } catch { /* Lasts until reload. */ }
}

function start(): AudioContext | null {
  if (muted || typeof AudioContext === 'undefined') return null
  audio ??= new AudioContext()
  if (audio.state === 'suspended') void audio.resume()
  return audio
}
function tone(from: number, to: number, long: number, loud: number, type: OscillatorType = 'sine', wait = 0): void {
  const ctx = start()
  if (!ctx) return
  const at = ctx.currentTime + wait, osc = ctx.createOscillator(), gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(from, at)
  osc.frequency.exponentialRampToValueAtTime(to, at + long)
  gain.gain.setValueAtTime(loud, at)
  gain.gain.exponentialRampToValueAtTime(0.001, at + long)
  osc.connect(gain).connect(ctx.destination)
  osc.start(at)
  osc.stop(at + long)
}
/** Wet noise: a splat is mostly this. */
function squelch(long: number, loud: number, pitch: number): void {
  const ctx = start()
  if (!ctx) return
  const size = Math.floor(ctx.sampleRate * long), buffer = ctx.createBuffer(1, size, ctx.sampleRate), data = buffer.getChannelData(0)
  for (let i = 0; i < size; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / size) ** 2
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
  source.buffer = buffer
  filter.type = 'lowpass'; filter.frequency.setValueAtTime(pitch, ctx.currentTime); filter.frequency.exponentialRampToValueAtTime(pitch * 0.25, ctx.currentTime + long); filter.Q.value = 6
  gain.gain.value = loud
  source.connect(filter).connect(gain).connect(ctx.destination)
  source.start()
}
const fade = (far: number): number => 1 / (1 + far * far * 0.012)
export const sounds = {
  toss: (far: number): void => tone(260, 620, 0.12, 0.09 * fade(far)),
  bounce: (far: number, hard: number): void => tone(190 + hard * 3, 90, 0.09, Math.min(0.12, hard * 0.006) * fade(far)),
  splat: (far: number): void => { squelch(0.22, 0.4 * fade(far), 2400); tone(170, 60, 0.16, 0.16 * fade(far)) },
  hitMe: (): void => { squelch(0.2, 0.34, 900); tone(140, 52, 0.22, 0.18, 'triangle') },
  point: (bank: boolean): void => { tone(660, 670, 0.09, 0.1, 'triangle'); tone(bank ? 1320 : 990, bank ? 1330 : 1000, 0.16, 0.1, 'triangle', 0.08) },
  streak: (count: number): void => {
    const base = 523 * Math.pow(1.06, Math.min(count, 8))
    tone(base, base * 1.01, 0.1, 0.09, 'triangle', 0.1)
    tone(base * 1.25, base * 1.26, 0.14, 0.09, 'triangle', 0.18)
  },
  lead: (): void => {
    tone(587, 587, 0.1, 0.08, 'triangle', 0.05)
    tone(880, 880, 0.18, 0.09, 'triangle', 0.14)
  },
  behind: (): void => { tone(440, 310, 0.16, 0.06, 'sine', 0.05) },
  fullCharge: (): void => { tone(740, 920, 0.06, 0.05, 'triangle') },
  tick: (urgent: boolean): void => { tone(urgent ? 880 : 660, urgent ? 880 : 660, 0.05, urgent ? 0.08 : 0.05, 'triangle') },
  pad: (): void => tone(180, 900, 0.28, 0.1),
  jump: (): void => tone(300, 480, 0.1, 0.035),
  end: (): void => { for (const [i, note] of [523, 659, 784, 1046].entries()) tone(note, note, 0.3, 0.08, 'triangle', i * 0.13) },
}
