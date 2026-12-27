export type ToyMode = 'kaleidoscope' | 'flow' | 'waves'
export type ToyPalette = 'aurora' | 'sunset' | 'mono'

export interface FlowParticle {
  x: number
  y: number
  vx: number
  vy: number
  colorIndex: number
}

export interface Ripple {
  x: number
  y: number
  birth: number
}

export function isToyMode(value: string | null | undefined): value is ToyMode {
  return value === 'kaleidoscope' || value === 'flow' || value === 'waves'
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function symmetricPoints(
  x: number,
  y: number,
  cx: number,
  cy: number,
  folds: number,
): Array<[number, number]> {
  const safeFolds = Math.max(2, Math.min(24, Math.floor(folds)))
  const dx = x - cx
  const dy = y - cy
  const points: Array<[number, number]> = []
  for (let i = 0; i < safeFolds; i++) {
    const angle = (i * Math.PI * 2) / safeFolds
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    points.push([cx + dx * cos - dy * sin, cy + dx * sin + dy * cos])
    points.push([cx + dx * cos + dy * sin, cy + dx * sin - dy * cos])
  }
  return points
}

export function flowAngle(x: number, y: number, seed: number, scale = 0.008): number {
  const s = (seed % 997) * 0.13
  return (
    Math.sin(x * scale + s) * 2.1 +
    Math.cos(y * scale - s * 0.7) * 2.1 +
    Math.sin((x + y) * scale * 0.5 + s) * 1.4
  )
}

export function spawnParticles(count: number, width: number, height: number, seed: number): FlowParticle[] {
  const rng = createRng(seed)
  return Array.from({ length: count }, (_, i) => ({
    x: rng() * width,
    y: rng() * height,
    vx: 0,
    vy: 0,
    colorIndex: i % 5,
  }))
}

export function stepParticles(
  particles: FlowParticle[],
  width: number,
  height: number,
  seed: number,
  speed: number,
): FlowParticle[] {
  return particles.map((p) => {
    const angle = flowAngle(p.x, p.y, seed)
    const vx = Math.cos(angle) * speed
    const vy = Math.sin(angle) * speed
    let x = p.x + vx
    let y = p.y + vy
    if (x < 0) x += width
    if (x >= width) x -= width
    if (y < 0) y += height
    if (y >= height) y -= height
    return { ...p, x, y, vx, vy }
  })
}

export function waveAmplitude(x: number, y: number, time: number, ripples: Ripple[]): number {
  let value = Math.sin(x * 0.025 + time * 1.8) * 0.5 + Math.cos(y * 0.025 - time * 1.3) * 0.5
  for (const ripple of ripples) {
    const age = time - ripple.birth
    if (age < 0 || age > 8) continue
    const dist = Math.hypot(x - ripple.x, y - ripple.y)
    value += Math.sin(dist * 0.06 - age * 5.2) * Math.exp(-age * 0.45) * 1.4
  }
  return value
}
