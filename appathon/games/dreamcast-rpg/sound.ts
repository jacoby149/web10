/** Synthesized 16-bit Web Audio sound effects (zero external assets, safe offline/headless). */

import type { ElementType, Rarity } from './loot'

const MUTE_KEY = 'web10-dreamcast-rpg:muted'

let audioCtx: AudioContext | null = null
let muted = false

try {
  muted = typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1'
} catch {
  muted = false
}

function getCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    try {
      audioCtx = new Ctor()
    } catch {
      return null
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => undefined)
  }
  return audioCtx
}

export function isMuted(): boolean {
  return muted
}

export function toggleMute(): boolean {
  muted = !muted
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch { /* private mode */ }
  if (!muted) playTone(660, 440, 0.06, 'square', 0.05)
  return muted
}

function playTone(
  startFreq: number,
  endFreq: number,
  duration: number,
  type: OscillatorType = 'square',
  gainPeak = 0.08,
  delay = 0,
): void {
  const ctx = getCtx()
  if (!ctx) return
  try {
    const now = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(Math.max(40, startFreq), now)
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration)
    }
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + duration + 0.01)
  } catch { /* ignore audio errors */ }
}

function playNoise(duration: number, gainPeak = 0.07, delay = 0): void {
  const ctx = getCtx()
  if (!ctx) return
  try {
    const now = ctx.currentTime + delay
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration))
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buffer
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(gainPeak, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    src.connect(gain)
    gain.connect(ctx.destination)
    src.start(now)
  } catch { /* ignore audio errors */ }
}

export function playSlash(): void {
  playTone(540, 180, 0.09, 'sawtooth', 0.06)
  playNoise(0.06, 0.035)
}

export function playSpin(): void {
  playTone(320, 880, 0.16, 'sawtooth', 0.07)
  playTone(640, 220, 0.18, 'square', 0.05, 0.08)
  playNoise(0.14, 0.04, 0.02)
}

export function playShot(element: ElementType): void {
  switch (element) {
    case 'incendiary':
      playTone(380, 120, 0.13, 'sawtooth', 0.06)
      playNoise(0.08, 0.03)
      break
    case 'cryo':
      playTone(1040, 520, 0.11, 'triangle', 0.07)
      break
    case 'shock':
      playTone(980, 310, 0.09, 'square', 0.05)
      playTone(1320, 440, 0.06, 'square', 0.03, 0.03)
      break
    case 'corrosive':
      playTone(260, 190, 0.14, 'sawtooth', 0.06)
      break
    case 'void':
      playTone(220, 90, 0.18, 'sine', 0.08)
      playTone(440, 110, 0.15, 'triangle', 0.05)
      break
    default:
      playTone(720, 260, 0.09, 'square', 0.055)
  }
}

export function playHit(crit = false): void {
  if (crit) {
    playTone(920, 340, 0.1, 'square', 0.09)
    playTone(1260, 620, 0.12, 'triangle', 0.06, 0.02)
    playNoise(0.07, 0.06)
  } else {
    playTone(240, 95, 0.07, 'square', 0.06)
    playNoise(0.045, 0.04)
  }
}

export function playHurt(): void {
  playTone(190, 75, 0.16, 'sawtooth', 0.09)
  playNoise(0.09, 0.05)
}

export function playEnemyDie(): void {
  playTone(320, 110, 0.14, 'square', 0.06)
  playNoise(0.11, 0.05, 0.02)
}

export function playPotBreak(): void {
  playNoise(0.08, 0.05)
  playTone(460, 180, 0.06, 'triangle', 0.04)
}

export function playDash(): void {
  playNoise(0.09, 0.03)
  playTone(360, 620, 0.08, 'triangle', 0.04)
}

export function playBomb(): void {
  playNoise(0.28, 0.12)
  playTone(140, 42, 0.28, 'sawtooth', 0.11)
}

export function playDoor(): void {
  playTone(260, 390, 0.09, 'triangle', 0.06)
  playTone(390, 520, 0.12, 'triangle', 0.06, 0.06)
}

export function playHeal(): void {
  playTone(523, 659, 0.09, 'triangle', 0.06, 0)
  playTone(659, 784, 0.09, 'triangle', 0.06, 0.07)
  playTone(784, 1046, 0.16, 'triangle', 0.07, 0.14)
}

export function playLootDrop(rarity: Rarity): void {
  if (rarity === 'legendary' || rarity === 'mythic') {
    playTone(523, 523, 0.1, 'triangle', 0.08, 0)
    playTone(659, 659, 0.1, 'triangle', 0.08, 0.08)
    playTone(784, 784, 0.1, 'triangle', 0.08, 0.16)
    playTone(1046, 1318, 0.28, 'square', 0.07, 0.24)
  } else if (rarity === 'epic' || rarity === 'rare') {
    playTone(587, 880, 0.12, 'triangle', 0.07, 0)
    playTone(880, 1174, 0.18, 'triangle', 0.06, 0.08)
  } else {
    playTone(660, 880, 0.07, 'triangle', 0.045)
  }
}

export function playPickup(): void {
  playTone(784, 1046, 0.07, 'triangle', 0.055)
}

export function playReaction(): void {
  playTone(660, 1320, 0.09, 'sawtooth', 0.06, 0)
  playTone(990, 440, 0.14, 'square', 0.05, 0.05)
}

export function playKey(): void {
  playTone(587, 587, 0.09, 'square', 0.06, 0)
  playTone(880, 880, 0.1, 'square', 0.06, 0.08)
  playTone(1174, 1568, 0.24, 'triangle', 0.07, 0.16)
}

export function playLevelUp(): void {
  const notes = [523, 659, 784, 1046, 1318]
  notes.forEach((n, i) => playTone(n, n, 0.11, 'square', 0.065, i * 0.07))
}

export function playPortal(): void {
  playTone(220, 880, 0.35, 'triangle', 0.08, 0)
  playTone(330, 1320, 0.35, 'sine', 0.06, 0.06)
}

export function playDeflect(): void {
  playTone(1100, 1760, 0.1, 'square', 0.075)
}
