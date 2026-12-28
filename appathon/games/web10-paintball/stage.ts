import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Avatar, ballMaterial } from './avatar'
import { BALL_STYLES, COLORS, type Look } from './look'
import type { Arena, Piece } from './maps'
import { BALL, type Solid, type V3 } from './physics'

const SPLATS = 420, DROPS = 140, ARC_DOTS = 7, UP = new THREE.Vector3(0, 0, 1)
export interface Tag { avatar: Avatar; label: THREE.Sprite; look: string }

function shapeOf({ kind, half: [x, y, z], glow, top }: Piece): THREE.BufferGeometry {
  if (kind === 'cyl') return new THREE.CylinderGeometry(x, x, y * 2, Math.min(40, 14 + Math.round(x * 3)))
  if (kind === 'cone') return new THREE.ConeGeometry(x, y * 2, x < 0.4 ? 5 : 18)
  if (kind === 'ring') return new THREE.TorusGeometry(x, y, 12, 40).rotateX(Math.PI / 2)
  if (kind === 'ball') return new THREE.SphereGeometry(1, x > 3 ? 32 : x < 0.3 ? 8 : 18, x > 3 ? 22 : x < 0.3 ? 6 : 12, 0, Math.PI * 2, 0, Math.PI * top).scale(x, y, z)
  const least = Math.min(x, y, z)
  return least < 0.14 || glow || x > 20 ? new THREE.BoxGeometry(x * 2, y * 2, z * 2) : new RoundedBoxGeometry(x * 2, y * 2, z * 2, 2, Math.min(0.13, least * 0.45))
}

/** The whole map as one mesh, coloured per corner. */
function weld(pieces: Piece[]): THREE.BufferGeometry | null {
  if (!pieces.length) return null
  const color = new THREE.Color()
  return mergeGeometries(pieces.map((piece) => {
    const shape = shapeOf(piece), flat = shape.index ? shape.toNonIndexed() : shape
    flat.deleteAttribute('uv')
    flat.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(piece.tip, piece.yaw, 0, 'YXZ')).setPosition(...piece.at))
    color.set(piece.color)
    const count = flat.attributes.position!.count, tint = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) color.toArray(tint, i * 3)
    flat.setAttribute('color', new THREE.BufferAttribute(tint, 3))
    return flat
  }))
}

/** One lumpy blot with flung droplets, drawn once and reused at every angle. */
function blot(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 128, 128)
  ctx.fillStyle = '#fff'
  const dot = (x: number, y: number, r: number): void => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill() }
  dot(64, 64, 30)
  for (const [i, long] of [44, 34, 50, 38, 46, 32, 53, 40, 36, 48].entries()) {
    const a = i / 10 * Math.PI * 2 + (i % 3) * 0.14, thick = 5 + (i * 7) % 6
    for (let r = 24; r < long; r += 2) dot(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, thick * (1.25 - r / 80))
    dot(64 + Math.cos(a) * long, 64 + Math.sin(a) * long, thick * 0.95)
    if (i % 2) dot(64 + Math.cos(a + 0.2) * 57, 64 + Math.sin(a + 0.2) * 57, 3)
  }
  return new THREE.CanvasTexture(canvas)
}

function nameTag(name: string, color: string, score = 0, leader = false): THREE.Sprite {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!
  const font = '600 38px "Rubik Variable", system-ui, sans-serif'
  const numFont = '700 34px "Rubik Variable", system-ui, sans-serif'
  ctx.font = font
  const crownW = leader && score > 0 ? 36 : 0
  const nameW = Math.ceil(ctx.measureText(name).width)
  const scoreText = score > 0 ? String(score) : ''
  ctx.font = numFont
  const scoreW = scoreText ? Math.ceil(ctx.measureText(scoreText).width) + 26 : 0
  const wide = 44 + crownW + nameW + (scoreW ? scoreW + 10 : 0)
  canvas.width = wide; canvas.height = 62
  ctx.fillStyle = leader && score > 0 ? '#2b1e10e8' : '#1d1730d9'
  ctx.beginPath(); ctx.roundRect(2, 2, wide - 4, 58, 29); ctx.fill()
  if (leader && score > 0) {
    ctx.strokeStyle = '#ffd21f'; ctx.lineWidth = 4; ctx.stroke()
  }
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(26, 31, 9, 0, 7); ctx.fill()
  let x = 42
  if (leader && score > 0) {
    ctx.fillStyle = '#ffd21f'
    ctx.beginPath()
    ctx.moveTo(x, 40)
    ctx.lineTo(x + 2, 20)
    ctx.lineTo(x + 9, 28)
    ctx.lineTo(x + 14, 17)
    ctx.lineTo(x + 19, 28)
    ctx.lineTo(x + 26, 20)
    ctx.lineTo(x + 28, 40)
    ctx.closePath(); ctx.fill()
    x += crownW
  }
  ctx.font = font
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(name, x, 33)
  if (scoreText) {
    const bx = wide - scoreW - 10
    ctx.fillStyle = leader ? '#ffd21f' : 'rgba(255,255,255,0.2)'
    ctx.beginPath(); ctx.roundRect(bx, 13, scoreW, 36, 18); ctx.fill()
    ctx.font = numFont
    ctx.fillStyle = leader ? '#1d1730' : '#fff'
    ctx.textAlign = 'center'
    ctx.fillText(scoreText, bx + scoreW / 2, 33)
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false }))
  tag.scale.set(wide / 62 * 0.39, 0.39, 1)
  return tag
}

const NOISE = `float hash(vec2 p){vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return v/.94;}`

export class Stage {
  readonly camera = new THREE.PerspectiveCamera(74, 1, 0.08, 320)
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly sun = new THREE.DirectionalLight('#fff', 2)
  private readonly fill = new THREE.HemisphereLight('#fff', '#888', 1.5)
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  private readonly sea: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>
  private world = new THREE.Group()
  private readonly splats: THREE.InstancedMesh
  private splatNext = 0
  private readonly drops: THREE.InstancedMesh
  private readonly dropState: Array<{ p: THREE.Vector3; v: THREE.Vector3; life: number; size: number }> = []
  private dropNext = 0
  private readonly tags = new Map<string, Tag>()
  private readonly balls = new Map<string, THREE.Mesh>()
  private readonly ballShape = new THREE.SphereGeometry(BALL, 20, 14)
  private readonly discoShape = new THREE.IcosahedronGeometry(BALL, 2)
  private readonly ballPaint = new Map<string, THREE.Material>()
  private readonly arcDots: THREE.Mesh[] = []
  private readonly arcMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78, depthWrite: false })
  private held: THREE.Mesh | null = null
  private heldKey = ''
  private show: Avatar | null = null
  private readonly showLight = new THREE.PointLight('#ffffff', 9, 9)
  private slow = 0
  private baseFov = 72
  private boost = 0
  private showSpin = 0
  scale = 1
  time = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.camera.rotation.order = 'YXZ'
    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(matchMedia('(pointer: coarse)').matches ? 1024 : 2048)
    this.sun.shadow.normalBias = 0.05
    Object.assign(this.sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 5, far: 150 })
    const side = { depthWrite: false, fog: false }
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(280, 32, 20), new THREE.ShaderMaterial({
      ...side, side: THREE.BackSide, uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, orb: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() }, stars: { value: 0 }, clouds: { value: 0 }, time: { value: 0 } },
      vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `${NOISE} varying vec3 d;uniform vec3 top,low,orb,sun;uniform float stars,clouds,time;void main(){vec3 n=normalize(d);float h=max(n.y,0.);vec3 c=mix(low,top,1.-exp(-h*3.));
        float s=max(dot(n,normalize(sun)),0.);c+=orb*(pow(s,8.)*.18+pow(s,90.)*.35)*(1.-stars*.5);c=mix(c,orb,smoothstep(.9975,.9982,s));
        vec3 q=n*95.;float st=hash(floor(q.xy)+floor(q.z)*17.);c+=stars*step(.988,st)*smoothstep(.5,.1,length(fract(q)-.5))*smoothstep(.02,.3,n.y);
        vec2 p=n.xz/(h+.12)*1.5+time*.006;float w=smoothstep(.5,.74,fbm(p))*smoothstep(.03,.25,n.y)*clouds;c=mix(c,mix(orb,vec3(1.),.4),w*.85);gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
    }))
    this.sea = new THREE.Mesh(new THREE.CircleGeometry(270, 48).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color() }, low: { value: new THREE.Color() }, light: { value: new THREE.Color() }, kind: { value: 0 }, time: { value: 0 } },
      vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
      fragmentShader: `${NOISE} varying vec3 w;uniform vec3 color,low,light;uniform float kind,time;void main(){float far=distance(w,cameraPosition);vec3 c=color;
        if(kind>1.5){float f=fbm(w.xz*.035+time*.02);c=mix(color*.72,mix(color,vec3(1.),.35),smoothstep(.25,.75,f));}
        else if(kind>.5){vec3 v=normalize(cameraPosition-w);float f=pow(1.-max(v.y,0.),4.);float a=noise(w.xz*.7+time*.5)*noise(w.xz*.9-time*.4);c=mix(color*(.85+.3*noise(w.xz*.12)),low,f*.7);c+=light*smoothstep(.5,.56,a)*.45*exp(-far*.014);}
        else c*=.94+.1*fbm(w.xz*.15);
        gl_FragColor=vec4(mix(c,low,1.-exp(-pow(far/130.,2.))),1.);
        #include <colorspace_fragment>
      }`,
    }))
    this.splats = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ alphaMap: blot(), alphaTest: 0.5, roughness: 0.16, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), SPLATS)
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.2 }), DROPS)
    for (const mesh of [this.splats, this.drops]) { mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.setColorAt(0, new THREE.Color('#fff')) }
    for (let i = 0; i < DROPS; i += 1) this.dropState.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, size: 0 })
    this.showLight.position.set(1.5, 1.5, -1)
    this.camera.add(this.showLight)
    const dotGeo = new THREE.SphereGeometry(0.095, 10, 8)
    for (let i = 0; i < ARC_DOTS; i += 1) {
      const mat = this.arcMat.clone()
      mat.opacity = 0.9 - i * 0.09
      const dot = new THREE.Mesh(dotGeo, mat)
      dot.visible = false
      dot.scale.setScalar(1 - i * 0.07)
      this.scene.add(dot)
      this.arcDots.push(dot)
    }
    this.scene.add(this.sun, this.sun.target, this.fill, this.dome, this.sea, this.world, this.splats, this.drops, this.camera)
    this.wipe()
  }

  /** Nothing left over from the last map. */
  wipe(): void {
    const none = new THREE.Matrix4().makeScale(0, 0, 0)
    for (let i = 0; i < SPLATS; i += 1) this.splats.setMatrixAt(i, none)
    for (let i = 0; i < DROPS; i += 1) { this.drops.setMatrixAt(i, none); this.dropState[i]!.life = 0 }
    this.splats.instanceMatrix.needsUpdate = this.drops.instanceMatrix.needsUpdate = true
    for (const ball of this.balls.values()) ball.removeFromParent()
    this.balls.clear()
    this.setArc(null)
  }

  setArena({ sky, sea, pieces }: Arena): void {
    this.world.traverse((thing) => { if (thing instanceof THREE.Mesh) { thing.geometry.dispose(); (thing.material as THREE.Material).dispose() } })
    this.world.clear()
    this.wipe()
    const solid = weld(pieces.filter(({ glow }) => !glow)), lit = weld(pieces.filter(({ glow }) => glow))
    if (solid) {
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })
      // A faint grain gives flat colour a sense of scale.
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;')
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vSpot;${NOISE}`).replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .93 + .1 * noise(vSpot.xz * .55 + vSpot.y * .4) + .05 * noise(vSpot.xz * 4. + vSpot.yy * 4.);')
      }
      const mesh = new THREE.Mesh(solid, material)
      mesh.castShadow = mesh.receiveShadow = true
      this.world.add(mesh)
    }
    if (lit) this.world.add(new THREE.Mesh(lit, new THREE.MeshBasicMaterial({ vertexColors: true })))
    this.sun.color.set(sky.light); this.sun.intensity = sky.strength
    this.sun.position.set(...sky.sun).normalize().multiplyScalar(75)
    this.fill.color.set(sky.shade); this.fill.groundColor.set(sky.ground); this.fill.intensity = sky.ambient * 1.35
    this.scene.fog = new THREE.FogExp2(sky.low, sky.fog)
    const { uniforms } = this.dome.material
    uniforms.top!.value.set(sky.top); uniforms.low!.value.set(sky.low); uniforms.orb!.value.set(sky.orb); uniforms.sun!.value.set(...sky.sun); uniforms.stars!.value = sky.stars; uniforms.clouds!.value = sky.clouds
    const water = this.sea.material.uniforms
    water.color!.value.set(sea.color); water.low!.value.set(sky.low); water.light!.value.set(sky.light); water.kind!.value = { none: 0, water: 1, cloud: 2 }[sea.kind]
    this.sea.position.y = sea.y
  }

  // --- People

  person(id: string, name: string, look: Look, score = 0, leader = false): Tag {
    const key = JSON.stringify([name, look, score, leader]), old = this.tags.get(id)
    if (old?.look === key) return old
    if (old) this.drop(id)
    const avatar = new Avatar(look), label = nameTag(name, COLORS[look.color]!, score, leader)
    label.position.y = 1.48
    avatar.root.add(label)
    this.scene.add(avatar.root)
    const tag = { avatar, label, look: key }
    this.tags.set(id, tag)
    return tag
  }
  drop(id: string): void { const tag = this.tags.get(id); if (!tag) return; tag.label.material.map?.dispose(); tag.label.material.dispose(); tag.avatar.dispose(); this.tags.delete(id) }
  keep(ids: Set<string>): void { for (const id of [...this.tags.keys()]) if (!ids.has(id)) this.drop(id) }

  /** Your own shape, held up to the camera on the menus. */
  present(look: Look | null, x = 0, y = 0, far = 3.6, spin = 0): void {
    const key = look && JSON.stringify(look)
    if (this.show && (!look || this.show.root.userData.key !== key)) { this.show.dispose(); this.show = null }
    this.showLight.visible = !!look
    this.showSpin = spin
    if (!look) return
    if (!this.show) { this.show = new Avatar(look); this.show.root.userData.key = key; this.camera.add(this.show.root) }
    this.show.root.userData.spot = [x, y - 0.92, -far]
  }

  /** Shows a lightweight trajectory preview while charging a throw. */
  setArc(points: V3[] | null, color?: string): void {
    for (let i = 0; i < this.arcDots.length; i += 1) {
      const dot = this.arcDots[i]!, p = points?.[i]
      dot.visible = !!p
      if (p) {
        dot.position.set(p[0], p[1], p[2])
        if (color) (dot.material as THREE.MeshBasicMaterial).color.set(color)
      }
    }
  }

  /** Brief FOV punch on bounce pads (clamped and smoothly eased back). */
  setBoost(amount: number): void { this.boost = Math.max(this.boost, Math.min(10, amount)) }

  // --- Balls and paint

  private paintFor(look: Look): THREE.Material {
    const key = `${look.ball}/${look.color}`
    let made = this.ballPaint.get(key)
    if (!made) { made = ballMaterial(look.ball, COLORS[look.color]!); this.ballPaint.set(key, made) }
    return made
  }
  ball(key: string, look: Look, p: V3, v: V3, dt: number): void {
    let mesh = this.balls.get(key)
    if (!mesh) {
      mesh = new THREE.Mesh(BALL_STYLES[look.ball] === 'disco' ? this.discoShape : this.ballShape, this.paintFor(look))
      mesh.castShadow = true
      this.scene.add(mesh)
      this.balls.set(key, mesh)
    }
    mesh.position.set(...p)
    const speed = Math.hypot(v[0], v[1], v[2])
    const stretch = 1 + Math.min(0.18, speed * 0.0032)
    mesh.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch))
    mesh.rotateX(-v[2] * dt * 1.6); mesh.rotateZ(v[0] * dt * 1.6)
  }
  dropBall(key: string): void { this.balls.get(key)?.removeFromParent(); this.balls.delete(key) }

  hold(look: Look | null, charge: number): void {
    const key = look ? `${look.ball}/${look.color}` : ''
    if (key !== this.heldKey) {
      this.held?.removeFromParent()
      this.held = look ? new THREE.Mesh(BALL_STYLES[look.ball] === 'disco' ? this.discoShape : this.ballShape, this.paintFor(look)) : null
      if (this.held) this.camera.add(this.held)
      this.heldKey = key
    }
    if (!this.held) return
    const shake = charge * charge * 0.012, side = Math.min(0.62, 0.36 + this.camera.aspect * 0.14)
    this.held.position.set(side + Math.sin(this.time * 47) * shake, -0.5 + Math.sin(this.time * 2) * 0.012 + Math.cos(this.time * 53) * shake, -1.05 + charge * 0.32)
    this.held.scale.setScalar(0.78 + charge * 0.22)
    this.held.rotation.set(0.4 + charge * 2, this.time * 0.5, 0)
  }

  /** Paint sticks where the ball struck, kept inside the face it struck. */
  splat(at: V3, normal: V3, size: number, color: string, solid: Solid): void {
    const n = new THREE.Vector3(...normal), spot = new THREE.Vector3(...at).addScaledVector(n, -BALL + 0.012 + (this.splatNext % 12) * 0.0009)
    let wide = size
    if (solid.kind === 'box') {
      const middle = new THREE.Vector3(...solid.at), axes = solid.axes.map((axis) => new THREE.Vector3(...axis))
      const facing = axes.findIndex((axis) => Math.abs(axis.dot(n)) > 0.95)
      if (facing < 0) return
      const across = [0, 1, 2].filter((axis) => axis !== facing)
      wide = Math.min(size, ...across.map((axis) => solid.half[axis]! * 1.9))
      for (const axis of across) {
        const along = spot.clone().sub(middle).dot(axes[axis]!), room = Math.max(0, solid.half[axis]! - wide * 0.5)
        spot.addScaledVector(axes[axis]!, Math.max(-room, Math.min(room, along)) - along)
      }
    } else if (solid.kind === 'cyl') {
      if (Math.abs(n.y) < 0.9) wide = Math.min(size, solid.half[0] * 0.75, solid.half[1] * 1.9)
      else { const out = Math.hypot(spot.x - solid.at[0], spot.z - solid.at[2]), room = Math.max(0, solid.half[0] - size * 0.5); if (out > room) { const k = room / out; spot.x = solid.at[0] + (spot.x - solid.at[0]) * k; spot.z = solid.at[2] + (spot.z - solid.at[2]) * k } wide = Math.min(size, solid.half[0] * 1.9) }
    } else wide = Math.min(size, solid.half[0] * 0.6)
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, n).multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.random() * 6.28))
    this.splats.setMatrixAt(this.splatNext, new THREE.Matrix4().compose(spot, turn, new THREE.Vector3(wide, wide, wide)))
    this.splats.setColorAt(this.splatNext, new THREE.Color(color))
    this.splats.instanceMatrix.needsUpdate = this.splats.instanceColor!.needsUpdate = true
    this.splatNext = (this.splatNext + 1) % SPLATS
  }

  burst(at: V3, color: string, count: number, power: number): void {
    const tint = new THREE.Color(color)
    for (let i = 0; i < count; i += 1) {
      const drop = this.dropState[this.dropNext]!
      drop.p.set(...at)
      drop.v.randomDirection().multiplyScalar(power * (0.4 + Math.random() * 0.8)); drop.v.y += power * 0.5
      drop.life = 0.7 + Math.random() * 0.4
      drop.size = 0.05 + Math.random() * 0.11
      this.drops.setColorAt(this.dropNext, tint)
      this.dropNext = (this.dropNext + 1) % DROPS
    }
    this.drops.instanceColor!.needsUpdate = true
  }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * this.scale)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    // Keep a comfortable width of view on tall phones.
    this.baseFov = w < h ? Math.min(94, 2 * Math.atan(Math.tan(0.46) / this.camera.aspect) * 180 / Math.PI) : 72
    this.camera.fov = this.baseFov + this.boost
    this.camera.updateProjectionMatrix()
  }

  draw(dt: number, spent: number): void {
    this.time += dt
    this.dome.position.copy(this.camera.position)
    this.dome.material.uniforms.time!.value = this.sea.material.uniforms.time!.value = this.time
    const matrix = new THREE.Matrix4()
    for (const [i, drop] of this.dropState.entries()) {
      if (drop.life <= 0) continue
      drop.life -= dt; drop.v.y -= 22 * dt; drop.p.addScaledVector(drop.v, dt)
      const size = drop.life > 0 ? drop.size * Math.min(1, drop.life * 3) : 0
      this.drops.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(drop.p))
      this.drops.instanceMatrix.needsUpdate = true
    }
    if (this.boost > 0.02) {
      this.boost *= Math.exp(-dt * 4.5)
      if (this.boost < 0.05) this.boost = 0
      this.camera.fov = this.baseFov + this.boost
      this.camera.updateProjectionMatrix()
    }
    if (this.show) { const [x, y, z] = this.show.root.userData.spot as V3; this.show.place([x, y, z], Math.PI + this.showSpin + Math.sin(this.time * 0.7) * (this.showSpin ? 0.1 : 0.5), 0, [0, 0, 0], false, this.time, dt) }
    this.renderer.render(this.scene, this.camera)
    this.slow = Math.max(0, this.slow + (spent > 0.028 ? Math.min(14, spent / 0.028) : -2))
    if (this.slow > 45 && this.scale > 0.4) {
      this.slow = 0
      if (this.scale < 0.7) this.renderer.shadowMap.autoUpdate = false
      this.scale = Math.max(0.4, this.scale * 0.8)
      this.resize()
    }
  }
}
