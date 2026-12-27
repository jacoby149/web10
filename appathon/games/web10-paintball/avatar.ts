import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BALL_STYLES, COLORS, EXTRAS, FACES, HATS, SHAPES, type Look } from './look'

const INK = '#1d1730'
const paint = (color: string, rough = 0.45, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra })

/** Patterns are worked out from the shape's own coordinates, so any shape can wear any of them. */
function patterned(a: string, b: string, pattern: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const material = paint(a, 0.38, extra)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSecond = { value: new THREE.Color(b) }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOwn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOwn = position;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vOwn; uniform vec3 uSecond;
      float worn() {
        float turn = atan(vOwn.z, vOwn.x) / 6.28318;
        ${[
          'return 0.;', 'return step(.5, fract(vOwn.y * 3.1 + .2));',
          'vec3 q = vOwn * 3.3 + vec3(.5 * mod(floor(vOwn.y * 3.3), 2.), 0., 0.); return step(length(fract(q) - .5), .33);',
          'return step(.5, fract(turn * 3. + vOwn.y * 1.15));', 'return step(.5, fract(vOwn.y * 2.2 + abs(fract(turn * 7.) - .5) * .8));', 'return step(0., vOwn.x);',
          'return step(.5, fract(turn * 3.));', 'return step(.9, -vOwn.z / max(length(vOwn), .001));', 'return step(.55, fract(turn * 7. + sin(vOwn.y * 14.) * .05));',
        ][pattern]}
      }`).replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uSecond, worn());')
  }
  material.customProgramCacheKey = () => `worn${pattern}`
  return material
}

const extrude = (shape: THREE.Shape, depth: number, bevel = 0.09): THREE.BufferGeometry => {
  const made = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 18 })
  made.center()
  return made
}
const joined = (...parts: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(parts.map((part) => { const flat = part.index ? part.toNonIndexed() : part; flat.deleteAttribute('uv'); return flat }))!

/** Where a face and a hat belong on each shape. */
interface Fit { make(): THREE.BufferGeometry; eyes: [number, number]; front: number; top: number; wide: number; flat?: boolean; mouthZ?: number }
const FITS: Record<typeof SHAPES[number], Fit> = {
  cone: { make: () => new THREE.CylinderGeometry(0.56, 0.13, 1.3, 40), eyes: [0, 0.24], front: 0.4, top: 0.64, wide: 0.5, mouthZ: 0.08 },
  ball: { make: () => new THREE.SphereGeometry(0.64, 40, 28), eyes: [0, 0.12], front: 0.61, top: 0.58, wide: 0.42 },
  cube: { make: () => new RoundedBoxGeometry(1.08, 1.08, 1.08, 4, 0.14), eyes: [0, 0.12], front: 0.54, top: 0.54, wide: 0.5 },
  donut: { make: () => new THREE.TorusGeometry(0.44, 0.24, 20, 48), eyes: [0, 0.44], front: 0.23, top: 0.66, wide: 0.4 },
  star: { make: () => { const s = new THREE.Shape(); for (let i = 0; i < 10; i += 1) { const r = i % 2 ? 0.34 : 0.68, a = i * Math.PI / 5; if (i) s.lineTo(Math.sin(a) * r, Math.cos(a) * r); else s.moveTo(0, r) } s.closePath(); return extrude(s, 0.26, 0.1) }, eyes: [0, 0.08], front: 0.23, top: 0.62, wide: 0.28 },
  gem: { make: () => joined(new THREE.CylinderGeometry(0.36, 0.66, 0.36, 8, 1).translate(0, 0.42, 0), new THREE.ConeGeometry(0.66, 0.86, 8).rotateX(Math.PI).translate(0, -0.19, 0)), eyes: [0, 0.12], front: 0.56, top: 0.6, wide: 0.36, flat: true },
  ghost: { make: () => {
    const profile = [[0, 0.68], [0.2, 0.65], [0.38, 0.54], [0.5, 0.36], [0.54, 0.12], [0.55, -0.2], [0.6, -0.6]].map(([x, y]) => new THREE.Vector2(x, y))
    const made = new THREE.LatheGeometry(profile.reverse(), 48), at = made.attributes.position!
    for (let i = 0; i < at.count; i += 1) if (at.getY(i) < -0.4) at.setY(i, -0.56 + Math.sin(Math.atan2(at.getZ(i), at.getX(i)) * 6) * 0.11)
    made.computeVertexNormals()
    return made
  }, eyes: [0, 0.22], front: 0.52, top: 0.64, wide: 0.36 },
  heart: { make: () => { const s = new THREE.Shape(); s.moveTo(0, -0.62); s.bezierCurveTo(-0.3, -0.36, -0.72, -0.05, -0.62, 0.32); s.bezierCurveTo(-0.52, 0.66, -0.12, 0.62, 0, 0.32); s.bezierCurveTo(0.12, 0.62, 0.52, 0.66, 0.62, 0.32); s.bezierCurveTo(0.72, -0.05, 0.3, -0.36, 0, -0.62); return extrude(s, 0.3, 0.12) }, eyes: [0, 0.08], front: 0.27, top: 0.42, wide: 0.34 },
  moon: { make: () => { const s = new THREE.Shape(); s.absarc(0, 0, 0.66, 0.9, Math.PI * 2 - 0.9, false); s.absarc(0.36, 0, 0.52, Math.PI * 2 - 1.62, 1.62, true); return extrude(s, 0.26, 0.09) }, eyes: [-0.12, 0.1], front: 0.22, top: 0.58, wide: 0.3 },
  pretzel: { make: () => new THREE.TorusKnotGeometry(0.4, 0.155, 120, 16, 2, 3), eyes: [0, 0.3], front: 0.44, top: 0.6, wide: 0.36 },
  mushroom: { make: () => joined(new THREE.CylinderGeometry(0.31, 0.4, 0.8, 32).translate(0, -0.28, 0), new THREE.SphereGeometry(0.7, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.85, 1).translate(0, 0.08, 0), new THREE.CylinderGeometry(0.7, 0.4, 0.08, 40).translate(0, 0.04, 0)), eyes: [0, -0.22], front: 0.35, top: 0.64, wide: 0.4 },
  tooth: { make: () => joined(new RoundedBoxGeometry(1.02, 0.82, 0.8, 4, 0.26).translate(0, 0.22, 0), new THREE.CylinderGeometry(0.25, 0.09, 0.62, 24).translate(-0.24, -0.38, 0), new THREE.CylinderGeometry(0.25, 0.09, 0.62, 24).translate(0.24, -0.38, 0)), eyes: [0, 0.24], front: 0.4, top: 0.6, wide: 0.44 },
}

const add = (to: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, turn: [number, number, number] = [0, 0, 0]): THREE.Mesh => {
  const mesh = new THREE.Mesh(shape, material)
  mesh.position.set(x, y, z)
  mesh.rotation.set(...turn)
  mesh.castShadow = true
  to.add(mesh)
  return mesh
}

/** Faces look down -z, the way you do. */
function wearFace(on: THREE.Object3D, face: number, { eyes: [x, y], front, mouthZ = 0 }: Fit): void {
  const kind = FACES[face]!, dark = paint(INK, 0.25), white = paint('#ffffff', 0.25), z = -front
  const mouth = (wide = 0.11, up = Math.PI): void => { add(on, new THREE.TorusGeometry(wide, 0.028, 8, 18, Math.PI), dark, x, y - 0.2, z - 0.03 + mouthZ, [0, 0, up]) }
  if (kind === 'cyclops') { add(on, new THREE.SphereGeometry(0.22, 24, 18), white, x, y + 0.03, z + 0.06); add(on, new THREE.SphereGeometry(0.12, 20, 14), paint('#2f8bff', 0.2), x, y + 0.03, z - 0.09); add(on, new THREE.SphereGeometry(0.065, 16, 12), dark, x, y + 0.03, z - 0.17); mouth(0.09); return }
  if (kind === 'shades') { for (const s of [-1, 1]) add(on, new RoundedBoxGeometry(0.29, 0.17, 0.09, 3, 0.04), paint(INK, 0.08, { metalness: 0.5 }), x + s * 0.17, y + 0.04, z - 0.05, [0, 0, s * -0.06]); add(on, new THREE.BoxGeometry(0.6, 0.045, 0.06), dark, x, y + 0.11, z - 0.03); mouth(0.09); return }
  for (const s of [-1, 1]) {
    if (kind === 'starry') { const star = new THREE.Shape(); for (let i = 0; i < 10; i += 1) { const r = i % 2 ? 0.06 : 0.14, a = i * Math.PI / 5; if (i) star.lineTo(Math.sin(a) * r, Math.cos(a) * r); else star.moveTo(0, r) } add(on, extrude(star, 0.03, 0.015), paint('#ffd21f', 0.2, { emissive: '#a86a00', emissiveIntensity: 0.5 }), x + s * 0.18, y + 0.04, z - 0.05); continue }
    add(on, new THREE.SphereGeometry(0.135, 20, 16), white, x + s * 0.17, y + 0.03, z + 0.02)
    add(on, new THREE.SphereGeometry(0.075, 16, 12), dark, x + s * 0.155, y + 0.02, z - 0.085)
    if (kind === 'sleepy') add(on, new THREE.SphereGeometry(0.148, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), paint('#6b5a92'), x + s * 0.17, y + 0.035, z + 0.02, [-0.25, 0, 0])
    if (kind === 'fierce') add(on, new RoundedBoxGeometry(0.27, 0.065, 0.08, 2, 0.02), dark, x + s * 0.17, y + 0.16, z - 0.07, [0, 0, s * 0.42])
  }
  if (kind === 'starry') add(on, new THREE.SphereGeometry(0.09, 16, 12), dark, x, y - 0.17, z)
  else mouth(0.1, kind === 'fierce' ? 0 : Math.PI)
}

function wearHat(on: THREE.Object3D, hat: number, fit: Fit, accent: string, spin: THREE.Object3D[]): void {
  const g = new THREE.Group(), w = fit.wide / 0.45, dark = paint(INK), gold = paint('#ffc72e', 0.22, { metalness: 0.65 }), band = paint(accent)
  g.position.set(fit.eyes[0] * 0.6, fit.top, 0)
  g.scale.setScalar(w)
  const cyl = (top: number, low: number, h: number, sides = 28): THREE.BufferGeometry => new THREE.CylinderGeometry(top, low, h, sides)
  switch (HATS[hat]) {
    case 'top hat': add(g, cyl(0.5, 0.5, 0.05), dark, 0, 0.02); add(g, cyl(0.33, 0.29, 0.5), dark, 0, 0.27); add(g, cyl(0.31, 0.3, 0.1), band, 0, 0.1); g.rotation.z = -0.12; break
    case 'crown': add(g, cyl(0.38, 0.34, 0.2), gold, 0, 0.09); for (let i = 0; i < 6; i += 1) { const a = i / 6 * Math.PI * 2; add(g, new THREE.ConeGeometry(0.11, 0.22, 4), gold, Math.sin(a) * 0.33, 0.28, Math.cos(a) * 0.33); add(g, new THREE.SphereGeometry(0.05, 10, 8), band, Math.sin(a) * 0.33, 0.41, Math.cos(a) * 0.33) } break
    case 'party hat': add(g, new THREE.ConeGeometry(0.3, 0.65, 28), patterned(accent, '#ffffff', 1), 0, 0.32); add(g, new THREE.SphereGeometry(0.1, 12, 10), paint('#fff6e0'), 0, 0.67); g.rotation.z = 0.14; break
    case 'halo': { const ring = add(g, new THREE.TorusGeometry(0.34, 0.05, 12, 36), paint('#fff0a0', 0.3, { emissive: '#ffd84a', emissiveIntensity: 1 }), 0, 0.32, 0, [Math.PI / 2, 0, 0]); ring.castShadow = false; break }
    case 'propeller': { add(g, new THREE.SphereGeometry(0.37, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), patterned(accent, '#ffffff', 6), 0, -0.04); const blades = new THREE.Group(); blades.position.y = 0.44; for (const s of [0, Math.PI]) add(blades, new RoundedBoxGeometry(0.42, 0.03, 0.12, 2, 0.01), paint('#ff3b5c'), Math.cos(s) * 0.22, 0, 0, [0.35 * Math.cos(s), 0, 0]); add(g, cyl(0.03, 0.03, 0.14), dark, 0, 0.37); g.add(blades); spin.push(blades); break }
    case 'horns': for (const s of [-1, 1]) add(g, new THREE.ConeGeometry(0.11, 0.42, 18), band, s * 0.3, 0.14, 0, [0, 0, s * -0.45]); break
    case 'headphones': add(g, new THREE.TorusGeometry(0.52, 0.05, 10, 28, Math.PI), dark, 0, -0.4); for (const s of [-1, 1]) add(g, cyl(0.17, 0.17, 0.14), band, s * 0.54, -0.42, 0, [0, 0, Math.PI / 2]); break
    case 'flower': add(g, cyl(0.025, 0.025, 0.35), paint('#3fae5a'), 0, 0.14); for (let i = 0; i < 6; i += 1) { const a = i / 6 * Math.PI * 2; add(g, new THREE.SphereGeometry(0.11, 14, 10), band, Math.sin(a) * 0.15, 0.4 + Math.cos(a) * 0.15, 0) } add(g, new THREE.SphereGeometry(0.1, 14, 10), gold, 0, 0.4, -0.04); break
    case 'bucket': add(g, cyl(0.28, 0.38, 0.3), band, 0, 0.12); add(g, cyl(0.38, 0.55, 0.12), band, 0, -0.06); break
    case 'antenna': for (const s of [-1, 1]) { add(g, cyl(0.02, 0.02, 0.45), dark, s * 0.17, 0.18, 0, [0, 0, s * -0.4]); add(g, new THREE.SphereGeometry(0.085, 14, 10), paint(accent, 0.3, { emissive: accent, emissiveIntensity: 0.6 }), s * 0.27, 0.41) } break
    case 'chef': add(g, cyl(0.33, 0.33, 0.24), paint('#ffffff', 0.8), 0, 0.09); for (let i = 0; i < 5; i += 1) { const a = i / 5 * Math.PI * 2; add(g, new THREE.SphereGeometry(0.22, 18, 12), paint('#ffffff', 0.8), Math.sin(a) * 0.2, 0.33, Math.cos(a) * 0.2) } add(g, new THREE.SphereGeometry(0.24, 18, 12), paint('#ffffff', 0.8), 0, 0.43); break
  }
  on.add(g)
}

function wearExtra(on: THREE.Object3D, extra: number, accent: string, spin: THREE.Object3D[], flap: THREE.Object3D[]): void {
  const band = paint(accent), dark = paint(INK), back = 0.55
  switch (EXTRAS[extra]) {
    case 'balloon': add(on, new THREE.SphereGeometry(0.3, 24, 18).scale(1, 1.15, 1), paint(accent, 0.15), 0.62, 1.25, 0.2); add(on, new THREE.CylinderGeometry(0.008, 0.008, 1.1), dark, 0.56, 0.4, 0.2, [0, 0, -0.1]); break
    case 'wings': for (const s of [-1, 1]) { const wing = new THREE.Group(); wing.position.set(s * 0.2, 0.05, back); for (const [i, r] of [0.3, 0.24, 0.17].entries()) add(wing, new THREE.SphereGeometry(r, 18, 12).scale(1.35, 0.8, 0.28), paint('#ffffff', 0.7), s * (0.32 + i * 0.12), 0.16 - i * 0.19, 0, [0, 0, s * 0.35]); wing.userData.side = s; on.add(wing); flap.push(wing) } break
    case 'jetpack': for (const s of [-1, 1]) { add(on, new THREE.CylinderGeometry(0.16, 0.16, 0.55, 20), paint('#cfd6e4', 0.25, { metalness: 0.6 }), s * 0.18, 0, back + 0.1); add(on, new THREE.SphereGeometry(0.16, 18, 10), band, s * 0.18, 0.28, back + 0.1); add(on, new THREE.ConeGeometry(0.13, 0.34, 16), paint('#ffb02e', 0.5, { emissive: '#ff6a00', emissiveIntensity: 1.2 }), s * 0.18, -0.44, back + 0.1, [Math.PI, 0, 0]) } break
    case 'moons': { const ring = new THREE.Group(); for (let i = 0; i < 3; i += 1) { const a = i / 3 * Math.PI * 2; add(ring, new THREE.SphereGeometry(0.12 - i * 0.02, 16, 12), i % 2 ? paint('#fff3d0') : band, Math.sin(a) * 0.95, Math.sin(a * 2) * 0.12, Math.cos(a) * 0.95) } ring.rotation.z = 0.25; on.add(ring); spin.push(ring); break }
    case 'scarf': add(on, new THREE.TorusGeometry(0.47, 0.1, 12, 32), band, 0, -0.12, 0, [Math.PI / 2, 0, 0]); add(on, new RoundedBoxGeometry(0.2, 0.5, 0.09, 2, 0.03), band, 0.3, -0.36, -0.42, [0.2, 0.4, 0.15]); break
    case 'cape': { const cloth = new THREE.PlaneGeometry(1.05, 1.15, 8, 8), at = cloth.attributes.position!; for (let i = 0; i < at.count; i += 1) { const low = 0.5 - at.getY(i) / 1.15; at.setX(i, at.getX(i) * (0.55 + low * 0.6)); at.setZ(i, low * 0.35 - Math.cos(at.getX(i) * 2.4) * 0.14 + Math.sin(at.getX(i) * 9) * 0.03) } cloth.computeVertexNormals(); add(on, cloth, paint(accent, 0.7, { side: THREE.DoubleSide }), 0, -0.05, back + 0.02); break }
    case 'floatie': { add(on, new THREE.TorusGeometry(0.6, 0.17, 16, 40), patterned(accent, '#ffffff', 6), 0, -0.2, 0, [Math.PI / 2, 0, 0]); add(on, new THREE.SphereGeometry(0.17, 16, 12), band, 0, 0.08, -0.72); add(on, new THREE.ConeGeometry(0.06, 0.16, 12), paint('#ff8a1f'), 0, 0.07, -0.93, [-Math.PI / 2, 0, 0]); break }
  }
}

export class Avatar {
  readonly root = new THREE.Group()
  private readonly tilt = new THREE.Group()
  private readonly spin: THREE.Object3D[] = []
  private readonly flap: THREE.Object3D[] = []
  private readonly bubble: THREE.Mesh
  private readonly blobs: THREE.Mesh[] = []
  private squash = 0
  private readonly beat = Math.random() * 9
  constructor(look: Look) {
    const fit = FITS[SHAPES[look.shape]!], color = COLORS[look.color]!, accent = COLORS[look.accent]!
    add(this.tilt, fit.make(), patterned(color, accent, look.pattern, { flatShading: fit.flat ?? false })).receiveShadow = true
    wearFace(this.tilt, look.face, fit)
    wearHat(this.tilt, look.hat, fit, accent, this.spin)
    wearExtra(this.tilt, look.extra, accent, this.spin, this.flap)
    this.root.add(this.tilt)
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1.05, 24, 16), new THREE.MeshBasicMaterial({ color: '#d8f6ff', transparent: true, opacity: 0.22, depthWrite: false }))
    this.bubble.visible = false
    this.tilt.add(this.bubble)
  }
  splat(color: string): void {
    this.squash = 1
    const a = Math.random() * 6.28, up = Math.random() * 0.8 - 0.3
    const blob = add(this.tilt, new THREE.SphereGeometry(0.2 + Math.random() * 0.12, 14, 10), paint(color, 0.15), Math.cos(a) * 0.45, up, Math.sin(a) * 0.45)
    blob.scale.set(1, 1, 0.45)
    blob.lookAt(blob.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(Math.cos(a), 0, Math.sin(a))))
    this.blobs.push(blob)
    if (this.blobs.length > 7) this.tilt.remove(this.blobs.shift()!)
  }
  /** Where the feet are; the shape itself hovers. */
  place(p: ArrayLike<number>, yaw: number, pitch: number, v: ArrayLike<number>, safe: boolean, time: number, dt: number): void {
    this.root.position.set(p[0]!, p[1]! + 0.92 + Math.sin(time * 2.4 + this.beat) * 0.07, p[2]!)
    this.root.rotation.y = yaw
    const c = Math.cos(yaw), s = Math.sin(yaw), ease = 1 - Math.exp(-dt * 9)
    this.tilt.rotation.x += (pitch * 0.35 + (v[0]! * s + v[2]! * c) * 0.026 - this.tilt.rotation.x) * ease
    this.tilt.rotation.z += (-(v[0]! * c - v[2]! * s) * 0.026 - this.tilt.rotation.z) * ease
    this.squash = Math.max(0, this.squash - dt * 2.4)
    const wobble = Math.sin(this.squash * 16) * this.squash * 0.25 + Math.max(-0.12, Math.min(0.16, v[1]! * 0.009))
    this.tilt.scale.set(1 - wobble * 0.6, 1 + wobble, 1 - wobble * 0.6)
    for (const thing of this.spin) thing.rotation.y = time * (thing.position.y > 0.3 ? 14 : 1.6)
    for (const wing of this.flap) wing.rotation.y = wing.userData.side * Math.sin(time * 7 + this.beat) * 0.45
    this.bubble.visible = safe
  }
  dispose(): void { this.root.removeFromParent(); this.root.traverse((thing) => { if (thing instanceof THREE.Mesh) { thing.geometry.dispose(); (thing.material as THREE.Material).dispose() } }) }
}

export function ballMaterial(style: number, color: string): THREE.MeshStandardMaterial {
  switch (BALL_STYLES[style]) {
    case 'beach': return patterned(color, '#ffffff', 6)
    case 'eyeball': return patterned('#ffffff', color, 7)
    case 'melon': return patterned('#3fae4a', '#1f6b35', 8)
    case 'disco': return paint(color, 0.12, { metalness: 0.85, flatShading: true, emissive: color, emissiveIntensity: 0.25 })
    default: return paint(color, 0.18)
  }
}
