let audio: AudioContext | null = null
let muted = false
export const setMuted = (value: boolean): void => { muted = value }

/** A wooden knock going down, a drier one coming up. Bigger jobs sound a little deeper. */
export function knock(digging: boolean, count: number): void {
  if (muted || typeof AudioContext === 'undefined') return
  audio ??= new AudioContext()
  if (audio.state === 'suspended') void audio.resume()
  const now = audio.currentTime
  const tone = audio.createOscillator(), gain = audio.createGain()
  const pitch = (digging ? 210 : 330) * (0.94 + Math.random() * 0.12) / (1 + Math.log10(Math.max(1, count)) * 0.22)
  tone.type = 'triangle'
  tone.frequency.setValueAtTime(pitch * (digging ? 1.5 : 1), now)
  tone.frequency.exponentialRampToValueAtTime(pitch * (digging ? 0.55 : 0.7), now + 0.09)
  gain.gain.setValueAtTime(0.16, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
  tone.connect(gain).connect(audio.destination)
  tone.start(now)
  tone.stop(now + 0.14)
}
