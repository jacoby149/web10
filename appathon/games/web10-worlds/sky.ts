export type V3 = [number, number, number]
export const HOURS = ['morning', 'noon', 'dusk', 'night'] as const
export type Hour = typeof HOURS[number]

/** `sun` points at whichever light casts shadows; at night that is the moon. */
export interface Sky { sun: V3; direct: V3; ambient: V3; bounce: V3; zenith: V3; horizon: V3; glow: V3; cloud: V3; water: V3; lamps: number; stars: number }

const linear = (hex: string, gain = 1): V3 => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2 * gain) as V3
export const linearColor = linear
export const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

export const SKIES: Record<Hour, Sky> = {
  morning: {
    sun: unit([-0.72, 0.52, -0.42]), direct: linear('#ffdca6', 1.05), ambient: linear('#a9c8ea', 0.62), bounce: linear('#b89a88', 0.42),
    zenith: linear('#3f8fdc'), horizon: linear('#d3e4ee'), glow: linear('#ffb870', 0.6), cloud: linear('#fdf3ec'), water: linear('#1f7f9c'), lamps: 0.55, stars: 0,
  },
  noon: {
    sun: unit([-0.42, 0.86, -0.3]), direct: linear('#fff4dc', 0.98), ambient: linear('#b4d6f5', 0.6), bounce: linear('#a8a890', 0.4),
    zenith: linear('#2f86d8'), horizon: linear('#cdebf7'), glow: linear('#fff2cc', 0.35), cloud: linear('#ffffff'), water: linear('#1787ab'), lamps: 0.4, stars: 0,
  },
  dusk: {
    sun: unit([0.8, 0.34, -0.5]), direct: linear('#ff9a5c', 1.15), ambient: linear('#9a8fd0', 0.46), bounce: linear('#8a5f78', 0.36),
    zenith: linear('#3c4a9c'), horizon: linear('#ffa878'), glow: linear('#ff7a48', 1), cloud: linear('#f5a99a'), water: linear('#3a5f92'), lamps: 1, stars: 0.12,
  },
  night: {
    sun: unit([0.35, 0.72, 0.6]), direct: linear('#8fabee', 0.62), ambient: linear('#6a80c4', 0.42), bounce: linear('#2f3866', 0.3),
    zenith: linear('#0b1238'), horizon: linear('#2c4078'), glow: linear('#5f7fd0', 0.25), cloud: linear('#42568f'), water: linear('#142c5c'), lamps: 1.35, stars: 1,
  },
}

export function blendSky(a: Sky, b: Sky, t: number): Sky {
  const mix = (from: V3, to: V3): V3 => from.map((v, i) => v + (to[i]! - v) * t) as V3
  return {
    sun: unit(mix(a.sun, b.sun)), direct: mix(a.direct, b.direct), ambient: mix(a.ambient, b.ambient), bounce: mix(a.bounce, b.bounce), zenith: mix(a.zenith, b.zenith),
    horizon: mix(a.horizon, b.horizon), glow: mix(a.glow, b.glow), cloud: mix(a.cloud, b.cloud), water: mix(a.water, b.water),
    lamps: a.lamps + (b.lamps - a.lamps) * t, stars: a.stars + (b.stars - a.stars) * t,
  }
}
