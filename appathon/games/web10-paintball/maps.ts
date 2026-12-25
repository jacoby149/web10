import { axesOf, type Kind, type Solid, type V3 } from './physics'

/** What gets drawn. Solids are drawn from the same list they collide with, so nothing lies about its shape. */
export interface Piece { kind: Kind | 'cone' | 'ring'; at: V3; half: V3; yaw: number; tip: number; color: string; glow: boolean; top: number }
export interface Sky { top: string; low: string; sun: V3; light: string; strength: number; shade: string; ground: string; ambient: number; stars: number; clouds: number; fog: number; orb: string }
export interface Arena { id: string; name: string; blurb: string; sky: Sky; sea: { color: string; y: number; kind: 'water' | 'cloud' | 'none' }; gravity: number; floor: number; solids: Solid[]; pieces: Piece[]; spawns: V3[]; spots: V3[]; view: { from: V3; to: V3 } }

interface Extra { yaw?: number; tip?: number; pad?: number; ice?: boolean; glow?: boolean; ghost?: boolean; top?: number }

class Kit {
  solids: Solid[] = []
  pieces: Piece[] = []
  spawns: V3[] = []
  spots: V3[] = []
  put(kind: Piece['kind'], at: V3, half: V3, color: string, { yaw = 0, tip = 0, pad = 0, ice = false, glow = false, ghost = false, top = 1 }: Extra = {}): void {
    this.pieces.push({ kind, at, half, yaw, tip, color, glow, top })
    if (!ghost && kind !== 'cone' && kind !== 'ring') this.solids.push({ kind, at, half, axes: axesOf(yaw, tip), pad, ice })
  }
  /** x, z are the middle; y is where it stands. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, extra?: Extra): void { this.put('box', [x, y + h / 2, z], [w / 2, h / 2, d / 2], color, extra) }
  cyl(x: number, y: number, z: number, r: number, h: number, color: string, extra?: Extra): void { this.put('cyl', [x, y + h / 2, z], [r, h / 2, r], color, extra) }
  ball(x: number, y: number, z: number, r: number, color: string, extra?: Extra): void { this.put('ball', [x, y, z], [r, r, r], color, extra) }
  cone(x: number, y: number, z: number, r: number, h: number, color: string, extra?: Extra): void { this.put('cone', [x, y + h / 2, z], [r, h / 2, r], color, extra) }
  /** A walkway between two points on its top face: a bridge when level, a ramp when not. */
  walk(a: V3, b: V3, width: number, color: string, thick = 0.4, extra?: Extra): void {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
    const flat = Math.hypot(dx, dz), long = Math.hypot(flat, dy)
    const yaw = Math.atan2(dx, dz), tip = -Math.atan2(dy, flat)
    const up = axesOf(yaw, tip)[1]
    this.put('box', [0, 1, 2].map((i) => (a[i]! + b[i]!) / 2 - up[i]! * thick / 2) as V3, [width / 2, thick / 2, long / 2 + 0.15], color, { yaw, tip, ...extra })
  }
  pad(x: number, y: number, z: number, power: number, color: string, r = 1.1): void {
    this.cyl(x, y, z, r + 0.25, 0.18, '#2c2740')
    this.cyl(x, y + 0.1, z, r, 0.24, color, { pad: power, glow: true })
  }
  crate(x: number, y: number, z: number, s: number, color: string, yaw = 0): void { this.box(x, y, z, s, s, s, color, { yaw }) }
  tree(x: number, y: number, z: number, s: number, leaf: string, trunk = '#7a4a30'): void {
    this.cyl(x, y, z, 0.32 * s, 2.6 * s, trunk)
    for (const [dx, dy, dz, r] of [[0, 3.4, 0, 1.6], [1, 2.8, 0.4, 1.1], [-0.9, 2.9, -0.5, 1.15], [0.1, 2.7, -1, 1]] as const) this.ball(x + dx * s, y + dy * s, z + dz * s, r * s, leaf)
  }
  lamps(a: V3, b: V3, count: number, colors: string[], sag = 1): void {
    for (let i = 0; i <= count; i += 1) {
      const t = i / count
      this.put('ball', [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * sag, a[2] + (b[2] - a[2]) * t], [0.17, 0.17, 0.17], colors[i % colors.length]!, { ghost: true, glow: true })
    }
  }
  spawn(...points: V3[]): void { this.spawns.push(...points); this.spots.push(...points) }
}

type Make = Omit<Arena, 'solids' | 'pieces' | 'spawns' | 'spots'> & { build(k: Kit): void }
const around = (n: number, r: number, visit: (x: number, z: number, angle: number, i: number) => void, start = 0): void => {
  for (let i = 0; i < n; i += 1) { const a = start + i / n * Math.PI * 2; visit(Math.sin(a) * r, Math.cos(a) * r, a, i) }
}
/** Steady scatter: the same world for everyone. */
const roll = (i: number, salt: number): number => { const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return v - Math.floor(v) }

const rooftops: Make = {
  id: 'rooftops', name: 'Rooftops', blurb: 'Plank bridges at sunset',
  sky: { top: '#4a3a8c', low: '#ff9c6b', sun: [-0.7, 0.42, -0.45], light: '#ffc08a', strength: 2.7, shade: '#8d7bd0', ground: '#6b4a6e', ambient: 1.5, stars: 0.25, clouds: 0.6, fog: 0.006, orb: '#ffe0a8' },
  sea: { color: '#3b2f63', y: -22, kind: 'cloud' }, gravity: 1, floor: -14, view: { from: [27, 17, 25], to: [0, 1, 0] },
  build(k) {
    const roofs: Array<[number, number, number, number, number, string]> = [
      [0, 0, 0, 17, 17, '#c9785a'], [0, 3, -19, 15, 13, '#8f6fb0'], [20, 1.5, -2, 13, 17, '#5f86b8'], [-20, 2.2, 3, 13, 16, '#c99a4e'],
      [2, -1.2, 19, 18, 12, '#6f9c86'], [19, 4.5, -20, 11, 11, '#b65f73'], [-19, 5.5, -17, 11, 11, '#54749a'], [21, 0.4, 18, 11, 11, '#a8744f'], [-19, 0, 20, 11, 10, '#8a5d96'],
    ]
    for (const [x, y, z, w, d, color] of roofs) {
      k.box(x, y - 34, z, w, 33.6, d, color)
      k.box(x, y - 0.4, z, w + 0.6, 0.4, d + 0.6, '#efe0cc')
      for (const side of [-1, 1]) {
        k.box(x + side * w * 0.28, y, z + side * (d / 2), w * 0.42, 0.7, 0.4, '#f3e6d3')
        k.box(x + side * (w / 2), y, z - side * d * 0.28, 0.4, 0.7, d * 0.42, '#f3e6d3')
      }
      for (let row = 0; row < 5; row += 1) for (let i = 0; i < 4; i += 1) for (const side of [-1, 1]) {
        const lit = roll(row * 9 + i + side, x + z) > 0.45
        k.box(x + (i - 1.5) * w / 4.4, y - 4.6 - row * 3.4, z + side * (d / 2 + 0.03), 1.3, 1.8, 0.1, lit ? '#ffd98a' : '#3c3560', { ghost: true, glow: lit })
        k.box(x + side * (w / 2 + 0.03), y - 4.6 - row * 3.4, z + (i - 1.5) * d / 4.4, 0.1, 1.8, 1.3, lit ? '#ffcf78' : '#3c3560', { ghost: true, glow: lit })
      }
    }
    const plank = '#d9a35f'
    k.walk([0, 0, -8], [0, 3, -13], 2.6, plank); k.walk([8, 0, -2], [14, 1.5, -2], 2.6, plank); k.walk([-8, 0, 2], [-14, 2.2, 2], 2.6, plank); k.walk([1, 0, 8], [1, -1.2, 13.4], 2.6, plank)
    k.walk([7, 3, -20], [14, 4.5, -20], 2, plank); k.walk([-7, 3, -18], [-14, 5.5, -18], 2, plank); k.walk([20, 1.5, 6], [20, 0.4, 13], 2, plank); k.walk([-20, 2.2, 10.5], [-20, 0, 15.5], 2, plank)
    k.walk([10.5, -1.2, 19], [16, 0.4, 19], 2, plank); k.walk([-6.5, -1.2, 20], [-14, 0, 20], 2, plank)
    // Water towers
    for (const [x, y, z] of [[-3.5, 3, -21], [22, 1.5, -6]] as V3[]) {
      for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) k.box(x + dx, y, z + dz, 0.25, 2.8, 0.25, '#5a4038')
      k.cyl(x, y + 2.8, z, 1.8, 2.6, '#a3603c'); k.cone(x, y + 5.4, z, 2.1, 1.3, '#6b3f3a')
    }
    for (const [x, y, z, yaw] of [[-4, 0, -4, 0.2], [4.5, 0, 4, 0], [18, 1.5, 3, 0.5], [-22, 2.2, -1, 0], [-1, -1.2, 21, 0.3], [21, 4.5, -22, 0]] as Array<[number, number, number, number]>) {
      k.box(x, y, z, 2.6, 1.7, 1.8, '#d5dbe2', { yaw }); k.cyl(x, y + 1.7, z, 0.65, 0.14, '#4b5568')
    }
    k.box(-1.5, 0, 3.4, 4.4, 2.6, 0.5, '#e0563f'); k.box(3.2, 0, -3.4, 0.5, 2.6, 4.2, '#2f9d92')
    k.crate(-6, 0, 5.5, 1.5, '#c98a49'); k.crate(-6, 1.5, 5.5, 1.1, '#e0a45c', 0.4); k.crate(5, 3, -22, 1.6, '#c98a49')
    // The big sign
    k.box(-19, 5.5, -21.5, 9, 5.5, 0.6, '#28204a'); k.put('ring', [-19, 8.4, -21.1], [1.7, 0.28, 1.7], '#ff5fa2', { tip: Math.PI / 2, glow: true, ghost: true }); k.ball(-19, 8.4, -21, 0.75, '#ffd21f', { ghost: true, glow: true })
    k.pad(5.8, 0, -6, 27, '#ffd21f'); k.pad(-22, 2.2, -3.8, 25, '#1fc8d8'); k.pad(-19, 0, 17.5, 26, '#ff5fc4')
    k.lamps([-8, 3.4, 8], [8, 3.4, 8], 12, ['#ffd98a', '#ff9fc2', '#9fe6ff']); k.lamps([-7, 6, -13.5], [7, 6, -13.5], 10, ['#ffd98a'])
    k.box(-8, 0, 8, 0.2, 3.4, 0.2, '#5a4038'); k.box(8, 0, 8, 0.2, 3.4, 0.2, '#5a4038')
    around(34, 78, (x, z, a, i) => { const h = 16 + roll(i, 1) * 34; k.box(x, -34, z, 9 + roll(i, 2) * 7, h + 8, 9, ['#6a5a9c', '#7d5f97', '#5a5590'][i % 3]!, { yaw: a, ghost: true }) })
    k.spawn([0, 0.2, 6], [-5, 0.2, 0], [2, 3.2, -17], [19, 1.7, -1], [-20, 2.4, 5], [3, -1, 18], [19, 4.7, -18.5], [-19, 5.7, -15], [21, 0.6, 18], [-20, 0.2, 21])
    k.spots.push([6, 0.2, 0], [-1, 3.2, -14.5], [16, 1.7, 5], [-17, 2.4, 8], [-4, -1, 17])
  },
}

const treehouse: Make = {
  id: 'treehouse', name: 'Treehouse Village', blurb: 'Rope bridges and bouncy mushrooms',
  sky: { top: '#3fa7d6', low: '#d9f2c4', sun: [0.45, 0.8, 0.35], light: '#fff0c4', strength: 2.8, shade: '#a8e0d0', ground: '#4f7a3a', ambient: 1.7, stars: 0, clouds: 0.5, fog: 0.012, orb: '#fff6d0' },
  sea: { color: '#4f9c46', y: -0.4, kind: 'none' }, gravity: 1, floor: -12, view: { from: [24, 15, 24], to: [0, 3, 0] },
  build(k) {
    k.cyl(0, -1, 0, 31, 1, '#6fb84a')
    around(40, 33, (x, z, _a, i) => { const s = 1.5 + roll(i, 3) * 1.3; k.cyl(x, -1, z, 1.3, 13 * s, '#6d4730'); k.cone(x, 3 * s, z, 4.4 * s, 7 * s, ['#3f8c4a', '#357c4c', '#58a04a'][i % 3]!); k.cone(x, 7 * s, z, 3.2 * s, 6 * s, '#4b9a4c') })
    const huts: Array<[number, number, number, number, string]> = [[0, 5, 0, 5.2, '#e2a24f'], [-15, 3.4, -9, 4.3, '#d9764a'], [14, 4.2, -11, 4.3, '#58a8a0'], [15, 3.2, 11, 4.3, '#b36bb0'], [-13, 4.6, 12, 4.3, '#e0bb4a']]
    for (const [x, y, z, r, roof] of huts) {
      k.cyl(x, 0, z, 1.35, y + 7, '#7d5236')
      k.cyl(x, y - 0.5, z, r, 0.5, '#c98f56')
      around(10, r - 0.25, (dx, dz, a, i) => { if (i % 5) k.box(x + dx, y, z + dz, 1.7, 0.75, 0.22, '#e0b277', { yaw: a }) }, 0.3)
      k.cone(x, y + 3.8, z, r + 0.7, 2.8, roof); k.ball(x, y + 8.4, z, 3, '#4c9c49', { ghost: true }); k.ball(x + 2, y + 7.6, z + 1.4, 2.2, '#62b152', { ghost: true })
      around(3, r - 0.6, (dx, dz) => k.box(x + dx, y, z + dz, 0.24, 4.2, 0.24, '#8a5a38'), 0.9)
    }
    const rope = '#d8a468'
    k.walk([-3.8, 5, -2.4], [-11.6, 3.4, -7], 1.9, rope, 0.3); k.walk([3.6, 5, -3], [10.9, 4.2, -8.3], 1.9, rope, 0.3); k.walk([3.8, 5, 2.7], [11.7, 3.2, 8.5], 1.9, rope, 0.3); k.walk([-3.4, 5, 3.2], [-9.9, 4.6, 9.1], 1.9, rope, 0.3)
    k.walk([-14, 0, 2], [-15, 3.4, -5], 2.2, '#b57b48'); k.walk([16, 0, 1], [15.3, 3.2, 7], 2.2, '#b57b48'); k.walk([4, 0, -14], [10.4, 4.2, -12], 2.2, '#b57b48')
    const shroom = (x: number, z: number, r: number, h: number, power: number, color: string): void => {
      k.cyl(x, 0, z, r * 0.42, h, '#f3e4cb'); k.cyl(x, h, z, r, 0.45, color, { pad: power }); k.put('ball', [x, h + 0.42, z], [r, r * 0.36, r], color, { ghost: true, top: 0.5 })
      around(5, r * 0.58, (dx, dz) => k.put('ball', [x + dx, h + 0.68, z + dz], [0.22, 0.1, 0.22], '#fff7e6', { ghost: true }))
    }
    shroom(-5, 7, 1.5, 0.7, 25, '#ef4b4b'); shroom(7, -5, 1.3, 0.5, 23, '#ff8a3c'); shroom(-7, -13, 1.6, 0.9, 25, '#c45ad6'); shroom(6, 15, 1.5, 0.7, 24, '#ef4b4b'); shroom(-22, 3, 1.4, 0.6, 24, '#ff8a3c')
    for (const [x, z, s, yaw] of [[6, 4, 1, 0.3], [-9, 1, 1.2, 1.2], [1, -9, 1.1, 0], [20, -3, 1, 2], [-4, 18, 1.2, 0.8], [-20, -17, 1.1, 0.2], [10, 21, 1, 1]] as Array<[number, number, number, number]>) {
      k.box(x, 0, z, 4.6 * s, 1.5 * s, 1.5 * s, '#8a5a3a', { yaw }); k.box(x, 1.5 * s, z, 4 * s, 0.14, 1.3 * s, '#7cc455', { yaw, ghost: true })
    }
    for (let i = 0; i < 90; i += 1) { const a = roll(i, 5) * 6.28, r = 4 + roll(i, 6) * 25; k.cone(Math.sin(a) * r, 0, Math.cos(a) * r, 0.16 + roll(i, 7) * 0.14, 0.5 + roll(i, 8) * 0.5, ['#8bd05a', '#a5dc66', '#5fae4c'][i % 3]!) }
    k.lamps([-12, 6, -7], [-3, 7.4, -2], 8, ['#ffe08a']); k.lamps([3, 7.4, 3], [12, 5.8, 9], 8, ['#ffe08a'])
    k.spawn([8, 0.2, 9], [-9, 0.2, -3], [2, 0.2, -18], [-16, 3.6, -11], [16.5, 4.4, -13], [16.5, 3.4, 13], [-15, 4.8, 14], [-2.8, 5.2, -2.5], [20, 0.2, -9], [-8, 0.2, 20])
    k.spots.push([3, 0.2, 7], [0, 0.2, 14], [-18, 0.2, 7], [12, 0.2, -2], [-12, 0.2, -18], [2.8, 5.2, 2.2])
  },
}

const pier: Make = {
  id: 'pier', name: 'Beach Pier', blurb: 'Boardwalk, boats and beach balls',
  sky: { top: '#2b8fe0', low: '#c8f0f7', sun: [-0.4, 0.8, 0.45], light: '#fff3d2', strength: 2.9, shade: '#a6dcf5', ground: '#cfa870', ambient: 1.7, stars: 0, clouds: 0.7, fog: 0.005, orb: '#fffbe6' },
  sea: { color: '#1fa3b8', y: -1.4, kind: 'water' }, gravity: 1, floor: -3.2, view: { from: [26, 13, -20], to: [0, 1, 3] },
  build(k) {
    k.box(0, -6, 19, 50, 6, 16, '#f0d79a'); k.walk([0, 0, 11.2], [0, -3.5, 3], 50, '#e8cb8a', 1)
    const wood = ['#c98d55', '#bd8049', '#d49a62']
    for (let i = 0; i < 22; i += 1) k.box(0, 1.6, 12.5 - i * 1.6, 7, 0.4, 1.52, wood[i % 3]!)
    k.walk([0, 0, 17], [0, 2, 12.8], 6, '#b97b45')
    for (let i = 0; i < 6; i += 1) for (const side of [-1, 1]) k.cyl(side * 3.2, -7, 10 - i * 6, 0.32, 8.7, '#7a5236')
    k.box(0, 1.6, -26, 26, 0.4, 12, '#c98d55'); around(8, 1, (_x, _z, _a, i) => k.cyl(-11 + (i % 4) * 7.3, -7, i < 4 ? -21.5 : -30.5, 0.4, 8.7, '#7a5236'))
    k.walk([-3, 2, -8], [-14, 2, -8], 3, '#bd8049'); k.walk([3, 2, -3], [14, 2, -3], 3, '#bd8049')
    k.box(-17.5, 1.6, -8, 8, 0.4, 9, '#d49a62'); k.box(17.5, 1.6, -3, 8, 0.4, 9, '#d49a62')
    const hut = (x: number, y: number, z: number, wall: string, roof: string, yaw = 0): void => {
      k.box(x, y, z, 4.4, 2.8, 3.6, wall, { yaw }); k.box(x, y + 2.8, z, 5.2, 0.35, 4.4, roof, { yaw })
      for (let i = -2; i <= 2; i += 1) k.put('box', [x + Math.cos(yaw) * i * 0.9 + Math.sin(yaw) * 2.1, y + 2.45, z - Math.sin(yaw) * i * 0.9 + Math.cos(yaw) * 2.1], [0.45, 0.35, 0.1], i % 2 ? '#fff7e8' : roof, { yaw, ghost: true })
      k.put('box', [x + Math.sin(yaw) * 1.82, y + 1.5, z + Math.cos(yaw) * 1.82], [1.3, 0.55, 0.05], '#33405e', { yaw, ghost: true })
    }
    hut(-17.5, 2, -9.5, '#ff8f7a', '#e8465a'); hut(18.5, 2, -3, '#7ad3c4', '#1f8f98', -Math.PI / 2); hut(-8, 2, -29, '#ffd166', '#f08a24'); hut(8, 2, -29, '#a7b8ff', '#5466d6'); hut(-15, 0, 22, '#f7f0df', '#2f8bff', Math.PI)
    // The wheel turns nobody's stomach: it stands still.
    k.put('ring', [0, 11.5, -31], [8, 0.35, 8], '#ff5f7a', { ghost: true, tip: Math.PI / 2 }); around(8, 8, (x, z, _a, i) => { k.put('box', [x, 11.5 + z, -31], [0.9, 0.7, 0.8], ['#ffd21f', '#2f8bff', '#1fc77e', '#ff8a1f'][i % 4]!, { ghost: true }); k.put('box', [x / 2, 11.5 + z / 2, -31.1], [0.1, 0.1, 4], '#fff7e8', { ghost: true, yaw: Math.atan2(x, 0.0001), tip: -Math.atan2(z, Math.abs(x) || 0.0001) }) })
    for (const side of [-1, 1]) k.walk([side * 5, 2, -31.5], [side * 0.3, 11.5, -31.5], 0.5, '#f4f0ff', 0.5, { ghost: true })
    // Boats to hop between
    for (const [x, z, yaw, color] of [[-9, -17, 0.3, '#e8465a'], [10, -13, -0.4, '#2f8bff'], [-9, 1, 1.2, '#ffb02e']] as Array<[number, number, number, string]>) { k.box(x, -1.7, z, 3, 1.2, 6, color, { yaw }); k.box(x, -0.5, z, 2.4, 0.12, 5.2, '#f3dfb8', { yaw }); k.box(x, -0.4, z, 1.6, 1.3, 1.5, '#fff7e8', { yaw }) }
    const palm = (x: number, z: number, h: number): void => { k.cyl(x, 0, z, 0.35, h, '#a9774a'); for (let i = 0; i < 7; i += 1) k.put('box', [x + Math.sin(i * 0.9) * 1.5, h + 0.05, z + Math.cos(i * 0.9) * 1.5], [0.45, 0.08, 1.7], i % 2 ? '#35a35a' : '#4cb86a', { yaw: i * 0.9, tip: 0.35, ghost: true }); k.ball(x, h - 0.2, z + 0.4, 0.3, '#7a4a2e', { ghost: true }) }
    palm(-21, 17, 6.5); palm(20, 21, 7.5); palm(12, 14, 5.5); palm(-6, 24.5, 7); palm(23, 14, 6)
    for (const [x, z, c] of [[-9, 16, '#ff5f7a'], [7, 21, '#2f8bff'], [17, 16.5, '#ffd21f']] as Array<[number, number, string]>) { k.cyl(x, 0, z, 0.1, 2.7, '#fff7e8'); k.cone(x, 2.3, z, 2.3, 1, c); k.box(x + 1.2, 0, z + 0.5, 0.9, 0.35, 2.2, '#fff7e8', { yaw: 0.3 }) }
    k.box(-3, 0, 20, 3.6, 1.5, 1.6, '#e8cb8a'); k.cyl(3.5, 0, 25, 1.5, 1.9, '#e8cb8a'); k.cone(3.5, 1.9, 25, 1.5, 1.5, '#f0d79a'); k.ball(-12, 0.7, 13.5, 0.9, '#ff5fc4')
    k.crate(2.3, 2, -14, 1.3, '#a86f40', 0.2); k.crate(-2.3, 2, 2, 1.3, '#a86f40', 0.5); k.crate(-2, 2, -21, 1.5, '#a86f40'); k.crate(0, 2, -27, 1.7, '#a86f40', 0.7); k.cyl(11, 2, -24, 0.7, 1.5, '#c0563c'); k.cyl(-11, 2, -23, 0.7, 1.5, '#c0563c')
    k.pad(-20, 2, -5.5, 24, '#ff5fc4'); k.pad(16, 2, 0, 24, '#ffd21f'); k.pad(-19, 0, 14, 25, '#1fc8d8')
    k.lamps([-3.4, 5, 11], [-3.4, 5, -19], 16, ['#ffd98a', '#ff9fc2', '#9fe6ff'], 0.4)
    k.spawn([0, 0.2, 22], [-19, 0.2, 18], [15, 0.2, 20], [0, 2.2, 4], [0, 2.2, -11], [-16, 2.2, -5.5], [15.5, 2.2, -5.5], [-4, 2.2, -25], [6, 2.2, -24], [10, 0.2, 17])
    k.spots.push([-9, 0.2, 20], [1, 2.2, -2], [11, 2.2, -28], [-11, 2.2, -27], [4, 0.2, 15])
  },
}

const snow: Make = {
  id: 'snowfort', name: 'Snow Fort', blurb: 'Two forts and a frozen pond',
  sky: { top: '#5a8fd0', low: '#eef4fb', sun: [0.6, 0.5, -0.5], light: '#ffe9cf', strength: 2.3, shade: '#b9d2f5', ground: '#a9bfe0', ambient: 1.75, stars: 0, clouds: 0.8, fog: 0.012, orb: '#fff8ea' },
  sea: { color: '#dfeafb', y: -0.6, kind: 'none' }, gravity: 1, floor: -12, view: { from: [24, 13, 22], to: [0, 1, 0] },
  build(k) {
    k.box(0, -2, 0, 62, 2, 58, '#eef4fd')
    k.cyl(0, -0.08, 0, 8.5, 0.16, '#9fd8f0', { ice: true })
    const ice = '#b4dcf5', packed = '#dbe8f9'
    for (const side of [-1, 1]) {
      const z = side * 19
      k.box(-6.5, 0, z - side * 4, 7, 2.6, 1.3, ice); k.box(6.5, 0, z - side * 4, 7, 2.6, 1.3, ice); k.box(0, 2.6, z - side * 4, 20, 0.6, 1.9, packed)
      for (let i = -4; i <= 4; i += 1) k.box(i * 2.2, 3.2, z - side * 4.6, 1.2, 0.8, 0.6, ice)
      for (const x of [-10.5, 10.5]) {
        k.cyl(x, 0, z - side * 3.5, 2.5, 4.6, packed); around(6, 2, (dx, dz) => k.box(x + dx, 4.6, z - side * 3.5 + dz, 0.9, 0.8, 0.9, ice))
        k.cyl(x, 4.6, z - side * 3.5, 0.1, 4, '#8a5a3a'); k.box(x + 0.9, 7.6, z - side * 3.5, 1.7, 0.9, 0.08, side > 0 ? '#ff5f7a' : '#2f8bff', { ghost: true })
      }
      k.walk([-5, 0, z + side * 5], [-5, 3.2, z - side * 2.8], 2.6, packed, 0.6); k.walk([5, 0, z + side * 5], [5, 3.2, z - side * 2.8], 2.6, packed, 0.6)
      k.walk([-12, 3.2, z - side * 3.9], [12, 3.2, z - side * 3.9], 1.9, packed, 0.4)
      k.crate(0, 0, z + side * 2, 1.7, ice, 0.4); k.pad(-14, 0, z, 25, side > 0 ? '#ff5f7a' : '#2f8bff')
    }
    const snowman = (x: number, z: number, s: number, yaw: number): void => {
      k.ball(x, 0.9 * s, z, 1.1 * s, '#ffffff'); k.ball(x, 2.35 * s, z, 0.8 * s, '#ffffff'); k.ball(x, 3.45 * s, z, 0.55 * s, '#ffffff')
      k.cyl(x, 3.85 * s, z, 0.5 * s, 0.6 * s, '#2c2740'); k.put('cone', [x + Math.sin(yaw) * 0.75 * s, 3.45 * s, z + Math.cos(yaw) * 0.75 * s], [0.12 * s, 0.4 * s, 0.12 * s], '#ff8a1f', { yaw, tip: Math.PI / 2 })
      for (const e of [-1, 1]) k.ball(x + Math.sin(yaw + e * 0.4) * 0.52 * s, 3.6 * s, z + Math.cos(yaw + e * 0.4) * 0.52 * s, 0.07 * s, '#1c1830', { ghost: true })
    }
    snowman(-11, 0, 1.2, 1.5); snowman(12, 3, 1, -1.6); snowman(18, -9, 0.9, -1); snowman(-19, 10, 1, 2)
    for (const [x, z, w, yaw] of [[-6, 9, 5, 0.3], [7, -9, 5, 0.2], [16, 8, 5, 1.2], [-16, -8, 5, 1.1], [-20, 1, 4, 1.5], [21, 0, 4, 1.6], [0, 10.5, 4, 0], [0, -10.5, 4, 0]] as Array<[number, number, number, number]>) k.box(x, 0, z, w, 1.7, 1.2, packed, { yaw })
    const pine = (x: number, z: number, s: number): void => { k.cyl(x, 0, z, 0.4 * s, 1.6 * s, '#6b4a3a'); for (const [y, r] of [[1.2, 2], [2.5, 1.6], [3.7, 1.15]] as const) { k.cone(x, y * s, z, r * s, 1.9 * s, '#3f7f70'); k.cone(x, (y + 0.85) * s, z, r * 0.62 * s, 1.15 * s, '#f6faff') } }
    around(34, 30, (x, z, _a, i) => pine(x * (1 + roll(i, 2) * 0.25), z * (0.95 + roll(i, 4) * 0.25), 1.3 + roll(i, 1) * 1.1)); pine(-24, -13, 1.2); pine(24, 14, 1.3); pine(22, -18, 1.2)
    around(16, 27.5, (x, z, a) => k.box(x, -0.5, z, 11.5, 2.8, 2, '#f7fbff', { yaw: a })); around(9, 62, (x, z, _a, i) => k.cone(x, -3, z, 24, 22 + roll(i, 9) * 14, '#c5d8f2'))
    k.spawn([0, 0.2, 23], [0, 0.2, -23], [-10, 3.6, 15], [10, 3.6, -15], [-17, 0.2, 5], [17, 0.2, -4], [3, 3.5, 15.1], [-3, 3.5, -15.1], [-12, 0.2, -4], [9, 0.2, 7])
    k.spots.push([0, 0.2, 3], [-4, 0.2, -3], [13, 0.2, 12], [-13, 0.2, -12], [0, 0.2, 17.5], [0, 0.2, -17.5])
    // Tower tops are not spawns: their battlements are too tight to land between.
    k.spawns[2] = [-7, 3.5, 15.1]; k.spawns[3] = [7, 3.5, -15.1]; k.spots[2] = k.spawns[2]!; k.spots[3] = k.spawns[3]!
  },
}

const moon: Make = {
  id: 'moonbase', name: 'Moon Base', blurb: 'Low gravity, very long throws',
  sky: { top: '#05060f', low: '#1a1c38', sun: [0.65, 0.5, 0.4], light: '#fff6e6', strength: 3.2, shade: '#6b78c8', ground: '#55506e', ambient: 1.1, stars: 1, clouds: 0, fog: 0.002, orb: '#fff8e6' },
  sea: { color: '#9a96ab', y: -0.6, kind: 'none' }, gravity: 0.4, floor: -14, view: { from: [27, 15, 22], to: [0, 1, 0] },
  build(k) {
    k.cyl(0, -3, 0, 36, 3, '#aaa6ba')
    const crater = (x: number, z: number, r: number): void => { k.cyl(x, -0.02, z, r * 0.94, 0.05, '#7f7a94', { ghost: true }); around(Math.round(r * 3.2), r, (dx, dz, a, i) => k.put('box', [x + dx, 0.14, z + dz], [1.05, 0.5 + roll(i, x) * 0.14, 0.7], '#b9b5c8', { yaw: a, tip: 0.35 })) }
    crater(-14, 12, 5); crater(17, 4, 4); crater(4, -20, 4.5); crater(-21, -9, 3.5); crater(12, 22, 3.6)
    // The dome you can climb, and the rings round it
    k.ball(0, -1.5, 0, 7, '#dfe6f5'); k.cyl(0, 0, 0, 7.4, 0.8, '#7d8fb8'); k.cyl(0, 5.2, 0, 1.9, 0.6, '#ff8a1f'); k.cyl(0, 5.8, 0, 0.12, 3.5, '#e6e9f2'); k.ball(0, 9.4, 0, 0.3, '#ff3b5c', { ghost: true, glow: true })
    around(4, 6.9, (x, z, a) => { k.box(x, 0, z, 2.8, 2.9, 2.2, '#c4cde2', { yaw: a }); k.put('box', [x * 1.17, 1.3, z * 1.17], [0.85, 1.05, 0.05], '#2f7dff', { yaw: a, ghost: true, glow: true }) }, 0.785)
    const pod = (x: number, z: number, yaw: number, color: string): void => { k.box(x, 0.6, z, 8, 3, 4, '#e8ecf6', { yaw }); k.box(x, 1.7, z, 8.06, 0.6, 4.06, color, { yaw, ghost: true }); for (const s of [-1, 1]) k.box(x + Math.cos(yaw) * s * 3, 0, z - Math.sin(yaw) * s * 3, 0.8, 0.6, 4, '#6f7894', { yaw }); k.box(x, 3.6, z, 2, 0.7, 2, '#8a94b0', { yaw }) }
    pod(-13, -9, 0.4, '#ff8a1f'); pod(14, -10, -0.5, '#1fc8d8'); pod(13, 13, 0.7, '#b84dff'); pod(-10, 19, -0.2, '#8bdc2f')
    k.walk([-13, 3.6, -6.5], [-5, 4.4, -3.5], 1.8, '#7d8fb8', 0.3); k.walk([10.5, 3.6, -8.5], [4, 4.4, -4], 1.8, '#7d8fb8', 0.3)
    for (const [x, z, yaw] of [[-23, 4, 0.3], [-24, 9, 0.3], [23, -3, -0.2], [24, -8, -0.2]] as Array<[number, number, number]>) { k.cyl(x, 0, z, 0.2, 2, '#8a94b0'); k.put('box', [x, 2.3, z], [2.2, 0.1, 1.4], '#2747a8', { yaw, tip: 0.5 }) }
    for (let i = 0; i < 26; i += 1) { const a = roll(i, 1) * 6.28, r = 11 + roll(i, 2) * 23, s = 0.5 + roll(i, 3) * 1.2; k.put('ball', [Math.sin(a) * r, s * 0.3, Math.cos(a) * r], [s, s, s], '#918ca6') }
    // Rover
    k.box(-3, 0.8, 13, 3.6, 0.8, 2.2, '#ffd21f'); k.box(-3.6, 1.6, 13, 1.5, 0.8, 1.5, '#3a4566'); for (const dx of [-1.3, 0, 1.3]) for (const dz of [-1.2, 1.2]) k.put('ball', [-3 + dx, 0.5, 13 + dz], [0.5, 0.5, 0.5], '#2c2740')
    k.pad(8.5, 0, 8, 19, '#1fc8d8'); k.pad(-9, 0, 4, 19, '#ff5fc4'); k.pad(0, 0, -13, 20, '#ffd21f')
    k.ball(-60, 46, -90, 15, '#3f8fe0', { ghost: true, glow: true }); k.put('ball', [-54, 50, -77.5], [8, 5, 3], '#5fc07a', { ghost: true, glow: true, yaw: 0.5 }); k.put('ball', [-66, 40, -77], [6, 3.5, 3], '#5fc07a', { ghost: true, glow: true })
    around(26, 41, (x, z, _a, i) => k.put('ball', [x, -2, z], [8, 4.5 + roll(i, 8) * 5, 7], '#8d88a0', { ghost: true, yaw: i }))
    around(18, 34.5, (x, z, a) => k.box(x, -0.5, z, 12.5, 2.3, 1.5, '#9a95ae', { yaw: a }))
    k.spawn([0, 0.2, 17], [-17, 0.2, 1], [19, 0.2, 10], [6, 0.2, -12.5], [-20, 0.2, -16], [20, 0.2, -16], [-18, 0.2, 20], [6, 0.2, 21], [-9, 0.2, -3], [10, 0.2, 2])
    k.spots.push([-12, 3.8, -10], [15, 3.8, -10], [-14, 0.2, 12], [0, 0.2, 11], [24, 0.2, 3])
    // Pods carry a hatch in the middle, so roof spots sit beside it.
    k.spots[10] = [-15.2, 3.8, -8.2]; k.spots[11] = [16.2, 3.8, -8.9]
  },
}

const kitchen: Make = {
  id: 'kitchen', name: "Giant's Kitchen", blurb: 'Mugs, cheese and a very long drop',
  sky: { top: '#f7d9a8', low: '#fff1d6', sun: [0.4, 0.75, 0.55], light: '#fff0cf', strength: 2.5, shade: '#ffe2bd', ground: '#a87a58', ambient: 1.7, stars: 0, clouds: 0, fog: 0.004, orb: '#fff1d6' },
  sea: { color: '#b5623f', y: -30, kind: 'none' }, gravity: 1, floor: -16, view: { from: [25, 17, 23], to: [0, 1, -3] },
  build(k) {
    k.box(0, -1.5, 0, 56, 1.5, 36, '#e9e2d6'); k.box(0, -30, -2, 54, 28.5, 30, '#5f8f8a')
    for (let i = 0; i < 7; i += 1) { k.box(-24 + i * 8, -14, 13.1, 7.2, 11, 0.4, '#6fa39c', { ghost: true }); k.box(-24 + i * 8, -5.5, 13.5, 2, 0.5, 0.6, '#f2c14e', { ghost: true }) }
    for (let x = 0; x < 12; x += 1) for (let y = 0; y < 5; y += 1) k.box(-27.5 + x * 5, y * 4, -18.3, 4.8, 3.8, 0.6, (x + y) % 2 ? '#f6efe2' : '#a9d6cf', { ghost: true })
    k.box(0, 0, -18.6, 62, 22, 0.8, '#dcd3c2')
    // Chopping board, cheese, and a knife for a bridge
    k.box(-13, 0, 4, 14, 0.9, 10, '#c98d55'); k.box(-13, 0.9, 7.8, 2.4, 0.1, 1.2, '#8a5a36', { ghost: true })
    k.walk([-7, 0, -4], [-10, 0.9, 0], 3, '#d9a56a', 0.3)
    k.box(-14, 0.9, 3, 5, 3, 4, '#ffcf3f'); k.box(-17.5, 0.9, 4, 2, 1.5, 4, '#ffd95c'); for (const [dx, dy, dz, r] of [[2.51, 2, 0.6, 0.55], [2.51, 1.1, -0.9, 0.4], [-1, 3.01, 0, 0.6], [1, 3.01, 1, 0.4]] as const) k.put('ball', [-14 + dx, 0.9 + dy, 3 + dz], [dx > 2 ? 0.06 : r, dx > 2 ? r : 0.06, r], '#e8ab22', { ghost: true })
    k.walk([-11.5, 3.9, 3], [2, 4.2, 1.5], 1.7, '#cfd8e3', 0.25); k.walk([2, 4.26, 1.5], [7, 4.5, 1], 1.3, '#3a3f58', 0.6)
    const mug = (x: number, z: number, color: string, tea: string, yaw: number): void => { k.cyl(x, 0, z, 2.8, 4.4, color); k.cyl(x, 4.4, z, 2.5, 0.06, tea, { ghost: true }); k.put('ring', [x + Math.cos(yaw) * 3.2, 2.2, z - Math.sin(yaw) * 3.2], [1.4, 0.35, 1.4], color, { yaw, tip: Math.PI / 2 }) }
    mug(8, 1, '#ff6b6b', '#8a4a2a', 0.4); mug(20, -9, '#4aa3df', '#c98d55', 2.6)
    k.cyl(-1, 0, 11, 4.5, 0.35, '#fdfbf6'); k.cyl(-1, 0.35, 11, 3, 0.15, '#e6eef5'); k.put('ring', [0.2, 1.05, 10.5], [1.5, 0.55, 1.5], '#e58aa8'); k.cyl(0.2, 0.5, 10.5, 1.9, 1, '#e58aa8'); k.ball(-2.6, 1, 12, 0.7, '#d64545')
    // Cookbook stairs
    for (const [i, c] of ['#d64545', '#2f8f7f', '#4a5fc4', '#f0a030'].entries()) { k.box(17 + i * 0.5, i * 1.1, 9 + i * 0.7, 10 - i * 1.4, 1, 8 - i * 1.4, c); k.box(17 + i * 0.5, i * 1.1 + 0.12, 9.05 + i * 0.7, 9.8 - i * 1.4, 0.75, 8.06 - i * 1.4, '#fff7e6', { ghost: true }) }
    k.walk([9.5, 0, 9], [12.2, 1, 9], 3, '#d9a56a', 0.25)
    // Toaster, which does what toasters do
    k.box(-20, 0, -11, 8, 4.5, 5, '#e2574c'); k.box(-20, 4.5, -11, 7, 0.3, 4, '#c9ced8'); k.box(-20, 4.5, -12.2, 5.5, 0.9, 0.7, '#e0a45c'); k.pad(-20, 4.8, -10, 25, '#ffd21f'); k.walk([-12.5, 0, -13], [-16.2, 4.5, -11.5], 2, '#d9a56a', 0.3)
    k.cyl(-6, 0, -13, 1.7, 5.5, '#f6f2ea'); k.ball(-6, 5.7, -13, 1.65, '#9aa3b3'); k.cyl(-1.5, 0, -13.5, 1.7, 5, '#4b3d38'); k.ball(-1.5, 5.2, -13.5, 1.65, '#9aa3b3')
    for (const [x, y, z, yaw] of [[4, 0, -9, 0.2], [6.2, 0, -10, 0.8], [5, 1.6, -9.6, 0.5], [-3, 0, -5, 0.4], [12, 0, -3, 0.9], [23, 0, 1, 0.2]] as Array<[number, number, number, number]>) k.box(x, y, z, 1.9, 1.6, 1.9, '#ffffff', { yaw })
    k.cyl(12.5, 0, -13, 2.2, 7, '#8bd0b0'); k.cyl(12.5, 7, -13, 2.4, 0.8, '#f2c14e'); k.box(12.5, 2.2, -10.8, 2.4, 2.2, 0.1, '#fff7e6', { ghost: true })
    k.ball(-24, 1.9, 11, 2, '#e5433d'); k.cyl(-24, 3.7, 11, 0.12, 1, '#5a4038', { ghost: true }); k.ball(-22, 1.1, 14, 1.2, '#8bc34a'); k.ball(24, 1.7, -2.5, 1.7, '#ff9f2e')
    k.pad(1.5, 0, -2, 25, '#1fc8d8'); k.pad(25, 0, 12, 25, '#ff5fc4')
    k.spawn([-4, 0.2, 5], [4, 0.2, 7], [-20, 0.2, -4], [13, 0.2, 3], [24, 0.2, 6], [16, 0.2, -4], [-16, 1.1, 7.5], [-10, 0.2, -9], [2, 0.2, -13], [-5, 0.2, 14.5])
    k.spots.push([8, 4.6, 1], [20, 4.6, -9], [18.5, 4.5, 11], [-14, 4.1, 3], [0, 0.2, 2], [-22, 0.2, 5])
  },
}

const market: Make = {
  id: 'market', name: 'Night Market', blurb: 'Lanterns, noodles and springy awnings',
  sky: { top: '#0f1033', low: '#4a2b63', sun: [-0.4, 0.75, 0.4], light: '#a9b4ff', strength: 1.5, shade: '#7a6fd0', ground: '#6b3f5a', ambient: 1.55, stars: 0.8, clouds: 0.25, fog: 0.012, orb: '#f4efff' },
  sea: { color: '#2a2347', y: -0.5, kind: 'none' }, gravity: 1, floor: -12, view: { from: [18, 12, 25], to: [0, 1.5, 0] },
  build(k) {
    k.box(0, -2, 0, 50, 2, 56, '#5a5078')
    for (let x = -6; x <= 6; x += 1) for (let z = -7; z <= 7; z += 1) if ((x + z) % 2) k.box(x * 3.8, -0.02, z * 3.8, 3.7, 0.05, 3.7, '#665b88', { ghost: true })
    const walls = ['#8c4a6b', '#4a6a9c', '#9c6a44', '#5a4a94', '#3f7f86']
    for (const side of [-1, 1]) for (let i = 0; i < 6; i += 1) {
      const z = -23.5 + i * 9.4, h = 9 + roll(i, side) * 6
      k.box(side * 27, 0, z, 6, h, 9.2, walls[(i + (side > 0 ? 2 : 0)) % 5]!)
      for (let w = 0; w < 6; w += 1) k.box(side * 23.95, 4.7 + Math.floor(w / 3) * 3, z - 3 + (w % 3) * 3, 0.1, 1.7, 1.5, roll(w + i * 7, side) > 0.4 ? '#ffc56b' : '#2b2450', { ghost: true, glow: roll(w + i * 7, side) > 0.4 })
      k.box(side * 23.3, 3.5, z, 1.7, 0.25, 6, ['#ff5f7a', '#1fc8d8', '#ffd21f'][i % 3]!)
    }
    for (const side of [-1, 1]) { k.box(0, 0, side * 29, 50, 7, 3, '#4d3f74'); k.box(side * 5, 0, side * 27, 1, 7, 1.5, '#d6453d'); k.box(-side * 5, 0, side * 27, 1, 7, 1.5, '#d6453d'); k.box(0, 7, side * 27, 14, 1, 2, '#d6453d'); k.box(0, 8, side * 27, 16, 0.6, 2.6, '#8f2f3a') }
    const stall = (x: number, z: number, yaw: number, color: string, goods: string): void => {
      const c = Math.cos(yaw), s = Math.sin(yaw), put = (dx: number, y: number, dz: number, w: number, h: number, d: number, paint: string, extra: Extra = {}): void => k.box(x + c * dx + s * dz, y, z - s * dx + c * dz, w, h, d, paint, { yaw, ...extra })
      put(0, 0, 0, 5.2, 1.3, 1.5, '#8a5a3c'); put(0, 1.3, 0, 5.5, 0.15, 1.8, '#c98d55')
      for (const dx of [-2.5, 2.5]) for (const dz of [-1.1, 1.1]) put(dx, 0, dz, 0.2, 3.3, 0.2, '#5a4038')
      put(0, 3.3, 0, 6, 0.3, 3.3, color, { pad: 21 })
      for (let i = -2; i <= 2; i += 1) { put(i * 1.2, 2.95, 1.66, 0.6, 0.45, 0.1, i % 2 ? '#fff4e0' : color, { ghost: true }); k.ball(x + c * i * 0.95, 1.7, z - s * i * 0.95, 0.32, goods, { ghost: true }) }
      k.ball(x + s * 1.3, 2.7, z + c * 1.3, 0.4, '#ffdf9a', { ghost: true, glow: true })
    }
    stall(-12, -14, 0, '#ff5f7a', '#ffb02e'); stall(-3.5, -14, 0, '#ffd21f', '#e5433d'); stall(12, -12, 0.5, '#1fc8d8', '#8bdc2f'); stall(-14, 12, Math.PI, '#8bdc2f', '#ff8a1f'); stall(5, 14, Math.PI, '#b84dff', '#ffd21f'); stall(15, 12, Math.PI - 0.4, '#ff8a1f', '#ff5fc4'); stall(-15, -1, Math.PI / 2, '#2f8bff', '#f7f3e8'); stall(16, 0, -Math.PI / 2, '#ff5fc4', '#1fc77e')
    // The noodle bar in the middle
    k.cyl(0, 0, 0, 3.4, 1.4, '#b0483d'); k.cyl(0, 1.4, 0, 3.7, 0.2, '#e8b26a'); k.cyl(0, 1.6, 0, 0.9, 3.4, '#5a4038'); k.cyl(0, 5, 0, 4.3, 0.4, '#8f2f3a'); k.cone(0, 5.4, 0, 4, 1.9, '#c9473d'); k.put('ball', [0, 7.7, 0], [1.5, 0.9, 1.5], '#fff4e0', { ghost: true, glow: true })
    for (const [x, z, yaw] of [[-6, 6, 0.4], [7, 5, 1], [6, -6, 0.2], [-7, -6, 0.8], [-20, 18, 0.1], [20, -19, 0.6], [0, 21, 0.3], [2, -21, 0]] as Array<[number, number, number]>) { k.crate(x, 0, z, 1.6, '#9c6a44', yaw); if (roll(x, z) > 0.4) k.crate(x + 0.2, 1.6, z, 1.1, '#c98d55', yaw + 0.5) }
    k.walk([-20, 0, 5], [-23, 3.75, 12], 1.8, '#a9744a', 0.3); k.walk([20, 0, -4], [23, 3.75, -11], 1.8, '#a9744a', 0.3)
    const colors = ['#ff6b5c', '#ffb347', '#ffdf7a', '#ff8fc0']
    for (let i = -3; i <= 3; i += 1) k.lamps([-23.5, 7.5, i * 7], [23.5, 7.5, i * 7 + 2], 13, colors, 1.9)
    around(24, 52, (x, z, a, i) => k.box(x, -2, z, 12, 16 + roll(i, 4) * 22, 8, '#2c2450', { yaw: a, ghost: true }))
    k.spawn([0, 0.2, 9], [0, 0.2, -9], [-19, 0.2, -18], [19, 0.2, 19], [-10, 0.2, 3], [10, 0.2, -4], [-8, 0.2, 18], [8, 0.2, -20], [-17, 0.2, 6], [20, 0.2, 7])
    k.spots.push([0, 1.8, 2.4], [-9, 0.2, -19], [5, 0.2, 9], [15, 0.2, -18], [-14, 0.2, 20], [-6, 0.2, 0], [7, 0.2, 1])
  },
}

const islands: Make = {
  id: 'islands', name: 'Floating Islands', blurb: 'Mind the gap',
  sky: { top: '#3a86d8', low: '#ffe3ee', sun: [-0.55, 0.7, 0.45], light: '#fff0d8', strength: 2.7, shade: '#c5c8f7', ground: '#d8a8c8', ambient: 1.7, stars: 0, clouds: 0.8, fog: 0.005, orb: '#fffbe8' },
  sea: { color: '#fff1f7', y: -26, kind: 'cloud' }, gravity: 0.85, floor: -20, view: { from: [27, 16, 25], to: [0, 0, 0] },
  build(k) {
    const isle = (x: number, y: number, z: number, r: number, grass: string): void => {
      k.cyl(x, y - 0.9, z, r, 0.9, grass); k.cyl(x, y - 2.1, z, r * 0.93, 1.2, '#b98a66'); k.cyl(x, y - 4, z, r * 0.74, 1.9, '#a07a78'); k.put('cone', [x, y - 4 - r * 0.6, z], [r * 0.72, r * 0.6, r * 0.72], '#8a6c80', { tip: Math.PI })
      for (let i = 0; i < r * 4; i += 1) { const a = roll(i, x) * 6.28, d = roll(i, z + 1) * r * 0.9; k.cone(x + Math.sin(a) * d, y, z + Math.cos(a) * d, 0.14, 0.45, i % 4 ? '#a9e07a' : '#ff9fd0') }
    }
    const spots: Array<[number, number, number, number, string]> = [[0, 0, 0, 8.5, '#7fd06a'], [17, 2.5, -8, 6, '#8fd873'], [-17, 1.5, -9, 6, '#6cc78a'], [14, -1.5, 14, 6.5, '#a0d868'], [-13, 3.5, 14, 5.5, '#7fd06a'], [1, 5, -20, 5.5, '#8fd873'], [27, 5.5, 4, 4, '#6cc78a'], [-27, 5, 3, 4, '#a0d868'], [1, 1, 26, 4.5, '#6cc78a']]
    for (const [x, y, z, r, grass] of spots) isle(x, y, z, r, grass)
    const plank = '#e6b073'
    const link = (i: number, j: number, width = 1.9): void => {
      const [ax, ay, az, ar] = spots[i]!, [bx, by, bz, br] = spots[j]!, far = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / far, uz = (bz - az) / far
      k.walk([ax + ux * (ar - 0.7), ay, az + uz * (ar - 0.7)], [bx - ux * (br - 0.7), by, bz - uz * (br - 0.7)], width, plank, 0.35)
    }
    link(0, 1); link(0, 2); link(0, 3); link(0, 4); link(1, 5); link(2, 5); link(1, 6); link(2, 7); link(3, 8); link(4, 8); link(3, 6, 1.5); link(4, 7, 1.5)
    k.tree(3.5, 0, -4, 1.1, '#ff9ec8'); k.tree(-19, 1.5, -12, 1, '#ffb7d6'); k.tree(17, 2.5, -11.5, 0.9, '#8fd66a'); k.tree(16.5, -1.5, 17.5, 1.1, '#ffd36a'); k.tree(-15, 3.5, 16.5, 0.9, '#ff9ec8'); k.tree(3, 5, -22.5, 0.9, '#ffb7d6'); k.tree(-27.5, 5, 4.5, 0.7, '#8fd66a')
    const arch = (x: number, y: number, z: number, yaw: number): void => { for (const s of [-1, 1]) k.box(x + Math.cos(yaw) * s * 1.9, y, z - Math.sin(yaw) * s * 1.9, 1, 3.3, 1.1, '#d9cfe6', { yaw }); k.box(x, y + 3.3, z, 5.6, 0.9, 1.3, '#ece4f5', { yaw }) }
    arch(-3.5, 0, 3, 0.8); arch(13, -1.5, 12, 0.2); arch(-15.5, 1.5, -7, 1.9)
    for (const [x, y, z, yaw] of [[4.5, 0, 3.5, 0.3], [-5, 0, -3, 0.9], [18.5, 2.5, -5.5, 0.2], [10.5, -1.5, 16.5, 0.6], [-11, 3.5, 12, 0.1], [-1.5, 5, -18.5, 0.7]] as Array<[number, number, number, number]>) k.box(x, y, z, 2.5, 1.5, 1.3, '#cbbfe0', { yaw })
    k.pad(0, 0, -6.5, 28, '#ff5fc4'); k.pad(-20.5, 1.5, -6.5, 25, '#ffd21f'); k.pad(17.5, -1.5, 10.5, 29, '#1fc8d8'); k.pad(2.5, 1, 27.5, 26, '#b84dff')
    k.box(-8.2, -14, 1.5, 0.2, 14, 1.6, '#a8e4fa', { ghost: true, yaw: 0.1 }); k.cyl(-5.5, -0.02, 1.5, 1.7, 0.08, '#6fcdf0', { ghost: true }); k.walk([-5.5, 0.04, 1.5], [-8.2, 0.04, 1.5], 1.5, '#6fcdf0', 0.06, { ghost: true })
    around(14, 66, (x, z, _a, i) => { const y = -8 + roll(i, 2) * 26, r = 4 + roll(i, 3) * 5; k.cyl(x, y, z, r, 1.2, '#9ad49a', { ghost: true }); k.put('cone', [x, y - r * 0.7, z], [r * 0.95, r * 0.7, r * 0.95], '#a58fb0', { tip: Math.PI }) })
    k.spawn([3, 0.2, 1], [-1, 0.2, 6], [15, 2.7, -7], [-18, 1.7, -8], [12, -1.3, 15.5], [-12, 3.7, 15], [0, 5.2, -21], [26.5, 5.7, 4], [-26, 5.2, 2], [0, 1.2, 25.5])
    k.spots.push([-2, 0.2, -2], [6, 0.2, 0], [-16, 1.7, -11], [15, -1.3, 13.5], [3, 5.2, -19])
  },
}

const MAKES = [rooftops, treehouse, pier, snow, moon, kitchen, market, islands]
export const MAPS = MAKES.map(({ id, name, blurb, sky }) => ({ id, name, blurb, sky }))
export const MAP_IDS = MAKES.map(({ id }) => id)
export function buildMap(id: string): Arena {
  const { build, ...rest } = MAKES.find((make) => make.id === id) ?? rooftops
  const kit = new Kit()
  build(kit)
  return { ...rest, solids: kit.solids, pieces: kit.pieces, spawns: kit.spawns, spots: kit.spots }
}
