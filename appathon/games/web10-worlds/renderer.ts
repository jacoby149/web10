import { BLOCKS } from './blocks'
import type { ChunkMesh } from './mesh'
import { GHOST_FRAG, GHOST_VERT, SHADE_FRAG, SHADE_VERT, SKY_FRAG, SKY_VERT, WORLD_FRAG, WORLD_VERT } from './shaders'
import { linearColor, unit, type Sky, type V3 } from './sky'
import { CHUNK, SY } from './terrain'
import type { Change } from './wands'

export interface Figure { at: V3; yaw: number; tint: V3 }
export interface PortalDraw { at: V3; tint: V3 }
export interface View { eye: V3; yaw: number; pitch: number; sky: Sky; sea: boolean; wet: boolean; time: number; frame: V3 | null; fogDist?: number; people?: Figure[]; portals?: PortalDraw[] }
/** A blocky person facing -z, feet at zero: size, middle, and how dark. */
const FIGURE: Array<[size: V3, middle: V3, shade: number]> = [
  [[0.2, 0.7, 0.24], [-0.13, 0.35, 0], 0.42], [[0.2, 0.7, 0.24], [0.13, 0.35, 0], 0.42],
  [[0.52, 0.62, 0.3], [0, 1.01, 0], 1], [[0.14, 0.58, 0.2], [-0.33, 1.02, 0], 0.8], [[0.14, 0.58, 0.2], [0.33, 1.02, 0], 0.8],
  [[0.46, 0.44, 0.44], [0, 1.54, 0], 1.25], [[0.08, 0.1, 0.04], [-0.11, 1.57, -0.22], 0], [[0.08, 0.1, 0.04], [0.11, 1.57, -0.22], 0],
]
type Mat = Float32Array
interface Part { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; quads: number }
interface ChunkEntry { cx: number; cz: number; list: Part[] }
interface Program { id: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }

const SHADOW = 2048
const SHADOW_REACH = 96
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const times = (a: Mat, b: Mat): Mat => Float32Array.from({ length: 16 }, (_, i) => {
  const row = i % 4, column = i - row
  return a[row]! * b[column]! + a[row + 4]! * b[column + 1]! + a[row + 8]! * b[column + 2]! + a[row + 12]! * b[column + 3]!
})
const looking = (eye: V3, f: V3, r: V3, u: V3): Mat => Float32Array.from([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, eye), -dot(u, eye), dot(f, eye), 1])

export function basis(yaw: number, pitch: number): { forward: V3; right: V3; up: V3 } {
  const forward: V3 = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]
  const right: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)]
  return { forward, right, up: cross(right, forward) }
}

/** Half the height and width of the view, one step ahead. Tall screens open upward, not sideways. */
export function spread(aspect: number): [number, number] {
  const tall = Math.min(Math.tan(0.61), Math.max(Math.tan(0.61) * Math.min(1, aspect), 0.36) / aspect)
  return [tall * aspect, tall]
}

export class Renderer {
  private readonly gl: WebGL2RenderingContext
  private readonly sky: Program
  private readonly world: Program
  private readonly shade: Program
  private readonly ghost: Program
  private readonly quads: WebGLBuffer
  private readonly empty: WebGLVertexArrayObject
  private readonly parts = new Map<string, ChunkEntry>()
  private readonly shadowMap: WebGLTexture
  private readonly shadowTarget: WebGLFramebuffer
  private readonly ghostVao: WebGLVertexArrayObject
  private readonly ghostCells: WebGLBuffer
  private ghosts = 0
  private digging = false
  private shadowFor = ''
  private shadeMatrix: Mat = new Float32Array(16)
  /** Dropped on slow machines to keep walking smooth. */
  scale = 1

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
    if (!gl) throw new Error('WebGL2 is unavailable')
    this.gl = gl
    this.sky = this.program(SKY_VERT, SKY_FRAG)
    this.world = this.program(WORLD_VERT, WORLD_FRAG)
    this.shade = this.program(SHADE_VERT, SHADE_FRAG)
    this.ghost = this.program(GHOST_VERT, GHOST_FRAG)
    this.empty = gl.createVertexArray()!
    this.quads = gl.createBuffer()!
    gl.bindVertexArray(null)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quads)
    // Glass and water woven together can show all six faces of every cell.
    const index = new Uint32Array(CHUNK * CHUNK * SY * 6 * 6)
    for (let q = 0, i = 0; i < index.length; q += 4) for (const corner of [0, 1, 2, 0, 2, 3]) index[i++] = q + corner
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW)

    const tops = BLOCKS.flatMap(({ color }) => linearColor(color)), sides = BLOCKS.flatMap(({ color, side }) => linearColor(side ?? color))
    gl.useProgram(this.world.id)
    gl.uniform3fv(this.world.at('uTops'), tops)
    gl.uniform3fv(this.world.at('uSides'), sides)
    gl.useProgram(this.ghost.id)
    gl.uniform3fv(this.ghost.at('uTops'), tops)

    this.shadowMap = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW)
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]] as const) gl.texParameteri(gl.TEXTURE_2D, key, value)
    this.shadowTarget = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)

    this.ghostVao = gl.createVertexArray()!
    this.ghostCells = gl.createBuffer()!
    gl.bindVertexArray(this.ghostVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    const cube: number[] = []
    for (let axis = 0; axis < 3; axis += 1) for (const side of [0, 1]) for (const [a, b] of side ? [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] : [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]]) {
      const corner = [0, 0, 0]
      corner[axis] = side; corner[(axis + 1) % 3] = a!; corner[(axis + 2) % 3] = b!
      cube.push(...corner)
    }
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cube), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostCells)
    // Float32 handles negative and large world coordinates without wrapping.
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0)
    gl.vertexAttribDivisor(1, 1)
    gl.bindVertexArray(null)
  }

  private program(vertex: string, fragment: string): Program {
    const { gl } = this
    const id = gl.createProgram()!
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed')
      gl.attachShader(id, shader)
    }
    gl.linkProgram(id)
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(id) ?? 'Program failed')
    const known = new Map<string, WebGLUniformLocation | null>()
    return { id, at: (name) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(id, name)); return known.get(name)! } }
  }

  setChunk(key: string, cx: number, cz: number, { solid, plants, clear }: ChunkMesh): void {
    const { gl } = this
    let entry = this.parts.get(key)
    if (!entry) {
      entry = {
        cx,
        cz,
        list: [0, 1, 2].map(() => {
          const vao = gl.createVertexArray()!, buffer = gl.createBuffer()!
          gl.bindVertexArray(vao)
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
          gl.enableVertexAttribArray(0)
          gl.enableVertexAttribArray(1)
          gl.vertexAttribPointer(0, 4, gl.UNSIGNED_BYTE, false, 8, 0)
          gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, false, 8, 4)
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quads)
          return { vao, buffer, quads: 0 }
        }),
      }
      this.parts.set(key, entry)
    }
    gl.bindVertexArray(null)
    for (const [i, bytes] of [solid, plants, clear].entries()) {
      const part = entry.list[i]!
      gl.bindBuffer(gl.ARRAY_BUFFER, part.buffer)
      gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW)
      part.quads = bytes.length / 32
    }
    this.shadowFor = ''
  }

  dropChunk(key: string): void {
    const entry = this.parts.get(key)
    if (!entry) return
    const { gl } = this
    for (const { vao, buffer } of entry.list) {
      gl.deleteBuffer(buffer)
      gl.deleteVertexArray(vao)
    }
    this.parts.delete(key)
    this.shadowFor = ''
  }

  clearChunks(): void {
    for (const key of [...this.parts.keys()]) this.dropChunk(key)
  }

  /** Cells walled in by other ghosts are left out; they could never be seen. */
  setGhost(changes: Change[], digging: boolean): void {
    const { gl } = this
    const cellKey = (x: number, y: number, z: number): string => `${x},${y},${z}`
    const all = new Set(changes.map(([x, y, z]) => cellKey(x, y, z)))
    const shown = changes.filter(([x, y, z]) => !(
      all.has(cellKey(x - 1, y, z)) && all.has(cellKey(x + 1, y, z))
      && all.has(cellKey(x, y, z - 1)) && all.has(cellKey(x, y, z + 1))
      && all.has(cellKey(x, y - 1, z)) && all.has(cellKey(x, y + 1, z))
    ))
    const data = new Float32Array(shown.length * 4)
    shown.forEach(([x, y, z, block], i) => {
      data[i * 4] = x
      data[i * 4 + 1] = y
      data[i * 4 + 2] = z
      data[i * 4 + 3] = block
    })
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostCells)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
    this.ghosts = shown.length
    this.digging = digging
  }

  private castShadows(sun: V3, eye: V3): void {
    const { gl } = this
    const mx = Math.floor(eye[0] / 8) * 8
    const mz = Math.floor(eye[2] / 8) * 8
    const key = `${sun.map((v) => v.toFixed(4)).join()},${mx},${mz}`
    if (key === this.shadowFor) return
    this.shadowFor = key
    const middle: V3 = [mx, SY / 2, mz]
    const f = sun.map((v) => -v) as V3
    const r = unit(cross(f, [0, 1, 0])), u = cross(r, f)
    const box = new Float32Array([1 / SHADOW_REACH, 0, 0, 0, 0, 1 / SHADOW_REACH, 0, 0, 0, 0, -1 / SHADOW_REACH, 0, 0, 0, 0, 1])
    this.shadeMatrix = times(box, looking(middle, f, r, u))
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget)
    gl.viewport(0, 0, SHADOW, SHADOW)
    gl.depthMask(true)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    gl.disable(gl.BLEND)
    gl.enable(gl.POLYGON_OFFSET_FILL)
    gl.polygonOffset(1.5, 3)
    gl.useProgram(this.shade.id)
    gl.uniformMatrix4fv(this.shade.at('uShade'), false, this.shadeMatrix)
    const offsetLoc = this.shade.at('uChunkOffset')
    for (const entry of this.parts.values()) {
      const part = entry.list[0]!
      if (!part.quads) continue
      gl.uniform2f(offsetLoc, entry.cx * CHUNK, entry.cz * CHUNK)
      this.drawPart(part)
    }
    gl.disable(gl.POLYGON_OFFSET_FILL)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  private drawPart({ vao, quads }: Part): void {
    if (!quads) return
    this.gl.bindVertexArray(vao)
    this.gl.drawElements(this.gl.TRIANGLES, quads * 6, this.gl.UNSIGNED_INT, 0)
  }

  /** Where a point in the world lands on screen in -1..1, or null when it is behind you. */
  static onScreen([x, y, z]: V3, eye: V3, yaw: number, pitch: number, aspect: number): [number, number] | null {
    const { forward, right, up } = basis(yaw, pitch), [wide, tall] = spread(aspect)
    const to: V3 = [x - eye[0], y - eye[1], z - eye[2]], ahead = dot(to, forward)
    return ahead < 0.3 ? null : [dot(to, right) / ahead / wide, dot(to, up) / ahead / tall]
  }

  draw({ eye, yaw, pitch, sky, sea, wet, time, frame, fogDist = 96, people = [], portals = [] }: View): void {
    const { gl, canvas } = this
    if (gl.isContextLost()) return
    const ratio = Math.min(devicePixelRatio || 1, 2) * this.scale
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio)), height = Math.max(1, Math.round(canvas.clientHeight * ratio))
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
    this.castShadows(sky.sun, eye)

    const [wide, tall] = spread(width / height)
    const { forward, right, up } = basis(yaw, pitch)
    const near = 0.08, far = 420
    const lens = new Float32Array([1 / wide, 0, 0, 0, 0, 1 / tall, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0])
    const camera = times(lens, looking(eye, forward, right, up))

    gl.viewport(0, 0, width, height)
    gl.depthMask(true)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    const airOf = (program: Program): void => {
      gl.useProgram(program.id)
      for (const [name, value] of [['uEye', eye], ['uSun', sky.sun], ['uDirect', sky.direct], ['uAmbient', sky.ambient], ['uBounce', sky.bounce], ['uZenith', sky.zenith], ['uHorizon', sky.horizon], ['uGlow', sky.glow], ['uCloud', sky.cloud], ['uWater', sky.water]] as const) gl.uniform3fv(program.at(name), value)
      gl.uniform1f(program.at('uTime'), time)
      gl.uniform1f(program.at('uStars'), sky.stars)
      gl.uniform1f(program.at('uLamps'), sky.lamps)
      gl.uniform1f(program.at('uWet'), Number(wet))
      gl.uniform1f(program.at('uFogDist'), fogDist)
      gl.uniform1i(program.at('uFloor'), Number(sea))
    }

    const chunks = this.visible(camera, eye)
    airOf(this.world)
    gl.uniformMatrix4fv(this.world.at('uCamera'), false, camera)
    gl.uniformMatrix4fv(this.world.at('uShade'), false, this.shadeMatrix)
    const offsetLoc = this.world.at('uChunkOffset')
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.disable(gl.BLEND)
    gl.enable(gl.CULL_FACE)
    gl.uniform1i(this.world.at('uPass'), 0)
    for (const entry of chunks) {
      if (!entry.list[0]!.quads) continue
      gl.uniform2f(offsetLoc, entry.cx * CHUNK, entry.cz * CHUNK)
      this.drawPart(entry.list[0]!)
    }
    gl.disable(gl.CULL_FACE)
    gl.uniform1i(this.world.at('uPass'), 1)
    for (const entry of chunks) {
      if (!entry.list[1]!.quads) continue
      gl.uniform2f(offsetLoc, entry.cx * CHUNK, entry.cz * CHUNK)
      this.drawPart(entry.list[1]!)
    }

    airOf(this.sky)
    gl.uniform3fv(this.sky.at('uForward'), forward)
    gl.uniform3fv(this.sky.at('uRight'), right.map((v) => v * wide))
    gl.uniform3fv(this.sky.at('uUp'), up.map((v) => v * tall))
    gl.bindVertexArray(this.empty)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    gl.useProgram(this.world.id)
    gl.uniform1i(this.world.at('uPass'), 2)
    for (let i = chunks.length - 1; i >= 0; i -= 1) {
      const entry = chunks[i]!
      if (!entry.list[2]!.quads) continue
      gl.uniform2f(offsetLoc, entry.cx * CHUNK, entry.cz * CHUNK)
      this.drawPart(entry.list[2]!)
    }

    gl.useProgram(this.ghost.id)
    gl.uniformMatrix4fv(this.ghost.at('uCamera'), false, camera)
    gl.uniform1f(this.ghost.at('uTime'), time)
    gl.enable(gl.CULL_FACE)
    gl.bindVertexArray(this.ghostVao)
    if (people.length) {
      gl.disableVertexAttribArray(1)
      gl.disable(gl.BLEND)
      gl.depthMask(true)
      gl.uniform1i(this.ghost.at('uMode'), 4)
      gl.uniform1f(this.ghost.at('uSwell'), 0)
      const light = 0.35 + 0.65 * Math.min(1, dot(sky.ambient, [0.4, 0.4, 0.4]) + dot(sky.direct, [0.2, 0.2, 0.2]))
      for (const { at: feet, yaw: turn, tint } of people) for (const [size, [x, y, z], shade] of FIGURE) {
        const c = Math.cos(turn), s = Math.sin(turn)
        gl.uniform3fv(this.ghost.at('uSize'), size)
        gl.uniform2f(this.ghost.at('uTurn'), c, s)
        gl.uniform3fv(this.ghost.at('uTint'), tint.map((v) => Math.min(1, v * shade * light + (shade ? 0 : 0.05))))
        gl.vertexAttrib4f(1, feet[0] + x * c + z * s - 0.5, feet[1] + y - 0.5, feet[2] + z * c - x * s - 0.5, 0)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, 1)
      }
      gl.enable(gl.BLEND)
      gl.depthMask(false)
      gl.enableVertexAttribArray(1)
    }
    if (portals.length) {
      // Shimmering 2-block-tall multiverse doorway drawn through the existing ghost pass (no block-ID changes).
      gl.disableVertexAttribArray(1)
      gl.enable(gl.BLEND)
      gl.depthMask(true)
      gl.uniform1i(this.ghost.at('uMode'), 4)
      gl.uniform1f(this.ghost.at('uSwell'), 0)
      gl.uniform2f(this.ghost.at('uTurn'), 1, 0)
      const pulse = 0.78 + 0.22 * Math.sin(time * 3.2)
      for (const { at: [px, py, pz], tint } of portals) {
        // Inner glowing doorway slab
        gl.uniform3f(this.ghost.at('uSize'), 0.72, 1.82, 0.26)
        gl.uniform3f(this.ghost.at('uTint'), Math.min(1, tint[0] * pulse), Math.min(1, tint[1] * pulse), Math.min(1, tint[2] * pulse))
        gl.vertexAttrib4f(1, px, py + 0.48, pz, 0)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, 1)
        // Dark obsidian-like side pillars and top lintel
        gl.uniform3f(this.ghost.at('uTint'), 0.14, 0.11, 0.24)
        gl.uniform3f(this.ghost.at('uSize'), 0.16, 2.08, 0.34)
        gl.vertexAttrib4f(1, px - 0.42, py + 0.54, pz, 0)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, 1)
        gl.vertexAttrib4f(1, px + 0.42, py + 0.54, pz, 0)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, 1)
        gl.uniform3f(this.ghost.at('uSize'), 1.0, 0.2, 0.36)
        gl.vertexAttrib4f(1, px, py + 1.5, pz, 0)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, 1)
      }
      gl.enableVertexAttribArray(1)
    }
    gl.uniform3f(this.ghost.at('uSize'), 1, 1, 1)
    gl.uniform2f(this.ghost.at('uTurn'), 1, 0)
    if (this.ghosts) {
      gl.uniform1f(this.ghost.at('uSwell'), this.digging ? 0.02 : -0.004)
      gl.depthMask(true)
      gl.colorMask(false, false, false, false)
      gl.uniform1i(this.ghost.at('uMode'), 0)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.ghosts)
      gl.colorMask(true, true, true, true)
      gl.depthMask(false)
      gl.uniform1i(this.ghost.at('uMode'), this.digging ? 2 : 1)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, this.ghosts)
    }
    if (frame) {
      // Borrow a constant attribute so one frame needs no buffer of its own.
      gl.disableVertexAttribArray(1)
      gl.vertexAttrib4f(1, ...frame, 0)
      gl.uniform1f(this.ghost.at('uSwell'), 0.012)
      gl.uniform1i(this.ghost.at('uMode'), 3)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, 1)
      gl.enableVertexAttribArray(1)
    }
    gl.bindVertexArray(null)
    gl.depthMask(true)
  }

  /** Chunks in view, nearest first. */
  private visible(m: Mat, eye: V3): ChunkEntry[] {
    const found: Array<{ entry: ChunkEntry; far: number }> = []
    for (const entry of this.parts.values()) {
      const x = entry.cx * CHUNK, z = entry.cz * CHUNK
      const out = [0, 0, 0, 0, 0]
      for (let i = 0; i < 8; i += 1) {
        const px = x + (i & 1) * CHUNK, py = (i >> 1 & 1) * SY, pz = z + (i >> 2) * CHUNK
        const [cx, cy, , cw] = [0, 1, 2, 3].map((row) => m[row]! * px + m[row + 4]! * py + m[row + 8]! * pz + m[row + 12]!) as [number, number, number, number]
        if (cx < -cw) out[0]! += 1
        if (cx > cw) out[1]! += 1
        if (cy < -cw) out[2]! += 1
        if (cy > cw) out[3]! += 1
        if (cw < 0) out[4]! += 1
      }
      if (!out.includes(8)) found.push({ entry, far: Math.hypot(x + CHUNK / 2 - eye[0], z + CHUNK / 2 - eye[2]) })
    }
    return found.sort((a, b) => a.far - b.far).map(({ entry }) => entry)
  }
}
