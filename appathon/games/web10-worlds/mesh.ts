import { AIR, OPAQUE, PLANT, WATER } from './blocks'
import type { Light } from './light'
import { CHUNK, chunkKey, SY } from './terrain'
import type { World } from './world'

/**
 * Eight bytes per corner: local x y z face | block shade daylight lamplight.
 * Coordinates are chunk-local (0..16), offset in the shader by `uChunkOffset`.
 */
export interface ChunkMesh { solid: Uint8Array; plants: Uint8Array; clear: Uint8Array }

type V = [number, number, number]
const P = CHUNK + 2, PP = P * P
const FACES: Array<{ n: V; corners: V[] }> = [
  { n: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
]
const step = ([x, y, z]: V): number => y * PP + z * P + x
const PLAN = FACES.map(({ n, corners }) => ({
  out: step(n),
  corners: corners.map((corner) => {
    const [a, b] = [0, 1, 2].filter((axis) => !n[axis]).map((axis) => { const v: V = [0, 0, 0]; v[axis] = corner[axis] ? 1 : -1; return step(v) })
    return { at: corner, a: a!, b: b! }
  }),
}))
const CROSS: V[][] = [[[0, 0, 0], [1, 0, 1], [1, 1, 1], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 1], [1, 1, 0]]]

const cells = new Uint8Array(PP * (SY + 2)), sky = new Uint8Array(cells.length), lamp = new Uint8Array(cells.length)

export function meshChunk(world: World, light: Light, cx: number, cz: number): ChunkMesh {
  cells.fill(AIR); sky.fill(15); lamp.fill(0)

  // Fetch the chunk and its 8 neighbors (generating absent ones into scratch without retaining).
  const around: Uint8Array[] = []
  const skyAround: Array<Uint8Array | undefined> = []
  const lampAround: Array<Uint8Array | undefined> = []
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      around.push(world.getChunkReadOnly(cx + dx, cz + dz))
      const nk = chunkKey(cx + dx, cz + dz)
      skyAround.push(light.sky.get(nk))
      lampAround.push(light.lamp.get(nk))
    }
  }

  for (let z = -1; z <= CHUNK; z += 1) {
    const oz = z < 0 ? 0 : z >= CHUNK ? 2 : 1
    const lz = (z + CHUNK) & 15
    for (let x = -1; x <= CHUNK; x += 1) {
      const ox = x < 0 ? 0 : x >= CHUNK ? 2 : 1
      const lx = (x + CHUNK) & 15
      const slot = oz * 3 + ox
      const blkArr = around[slot]!
      const skyArr = skyAround[slot]
      const lmpArr = lampAround[slot]
      const colOffset = (lz << 4) | lx
      const pCol = (z + 1) * P + x + 1
      for (let y = 0; y < SY; y += 1) {
        const ci = (y << 8) | colOffset
        const p = (y + 1) * PP + pCol
        cells[p] = blkArr[ci]!
        sky[p] = skyArr ? skyArr[ci]! : 15
        lamp[p] = lmpArr ? lmpArr[ci]! : 0
      }
    }
  }

  const solid: number[] = [], plants: number[] = [], clear: number[] = []
  for (let y = 0; y < SY; y += 1) {
    for (let z = 0; z < CHUNK; z += 1) {
      for (let x = 0; x < CHUNK; x += 1) {
        const p = (y + 1) * PP + (z + 1) * P + x + 1
        const block = cells[p]!
        if (block === AIR) continue
        if (PLANT[block]) {
          for (const quad of CROSS) for (const [dx, dy, dz] of quad) {
            plants.push(x + dx, y + dy, z + dz, 6 + dy, block, dx * 3, sky[p]! * 17, lamp[p]! * 17)
          }
          continue
        }
        const list = OPAQUE[block] ? solid : clear
        for (let f = 0; f < 6; f += 1) {
          const face = PLAN[f]!
          const front = p + face.out
          const next = cells[front]!
          if (OPAQUE[next] || next === block) continue
          const quad: number[][] = []
          for (const corner of face.corners) {
            const a = front + corner.a, b = front + corner.b, c = a + corner.b
            const wallA = OPAQUE[cells[a]!]!, wallB = OPAQUE[cells[b]!]!
            const wallC = wallA && wallB ? 1 : OPAQUE[cells[c]!]!
            let s = sky[front]!, l = lamp[front]!, n = 1
            if (!wallA) { s += sky[a]!; l += lamp[a]!; n += 1 }
            if (!wallB) { s += sky[b]!; l += lamp[b]!; n += 1 }
            if (!wallC) { s += sky[c]!; l += lamp[c]!; n += 1 }
            const lowered = block === WATER && corner.at[1] === 1 && cells[p + PP] !== WATER ? 8 : 0
            quad.push([x + corner.at[0], y + corner.at[1], z + corner.at[2], f + lowered, block, 3 - wallA - wallB - wallC, s / n * 17, l / n * 17])
          }
          // Split along the brighter diagonal, otherwise corner shade smears.
          const first = quad[0]![5]! + quad[2]![5]! >= quad[1]![5]! + quad[3]![5]! ? 0 : 1
          for (let i = 0; i < 4; i += 1) list.push(...quad[(first + i) % 4]!)
        }
      }
    }
  }
  return { solid: Uint8Array.from(solid), plants: Uint8Array.from(plants), clear: Uint8Array.from(clear) }
}
