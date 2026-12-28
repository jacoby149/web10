import { AIR, AMBER, BLOSSOM, LEAVES, LOG, OPAQUE, PLANT, SOFT, SOLID } from './blocks'
import { hash, SY, treeCells } from './terrain'
import type { Cell, World } from './world'

export type WandId = 'hand' | 'wand' | 'box' | 'walls' | 'ball' | 'line' | 'stretch' | 'paint' | 'grow' | 'portal' | 'copy' | 'paste'
export interface Wand { id: WandId; name: string; hint: string; corners: boolean }
export const WANDS: Wand[] = [
  { id: 'hand', name: 'Hand', hint: 'One block at a time', corners: false },
  { id: 'wand', name: 'Wand', hint: 'Left click pos1, right click pos2', corners: false },
  { id: 'box', name: 'Box', hint: 'Two corners, filled in', corners: true },
  { id: 'walls', name: 'Walls', hint: 'Two corners, four walls', corners: true },
  { id: 'ball', name: 'Ball', hint: 'A middle, then an edge', corners: true },
  { id: 'line', name: 'Line', hint: 'From here to there', corners: true },
  { id: 'stretch', name: 'Stretch', hint: 'Pull a whole face outward', corners: false },
  { id: 'paint', name: 'Paint', hint: 'Recolour what is joined up', corners: false },
  { id: 'grow', name: 'Grow', hint: 'A tree, right there', corners: false },
  { id: 'copy', name: 'Copy', hint: 'Two corners to copy (dig cuts)', corners: true },
  { id: 'paste', name: 'Paste', hint: 'Stamp what you copied', corners: false },
  { id: 'portal', name: 'Portal', hint: 'Link a door to another realm', corners: false },
]
export type Change = [number, number, number, number]
export interface Hit { cell: Cell; normal: Cell; block: number; distance: number }
export const REACH = 7, WAND_REACH = 60
export const MAX_CELLS = 40000
const SIDES: Cell[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
const add = (a: Cell, b: Cell): Cell => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]

/** Walks the grid cell by cell, so thin corners are never skipped. */
export function raycast(world: World, from: Cell, direction: Cell, reach: number): Hit | null {
  const cell = from.map(Math.floor) as Cell
  const step = direction.map(Math.sign) as Cell
  const delta = direction.map((d) => d ? Math.abs(1 / d) : Infinity) as Cell
  const next = direction.map((d, i) => d > 0 ? (cell[i]! + 1 - from[i]!) * delta[i]! : d < 0 ? (from[i]! - cell[i]!) * delta[i]! : Infinity) as Cell
  let normal: Cell = [0, 0, 0]
  let distance = 0
  while (distance <= reach) {
    const block = world.getLoaded(...cell)
    if (SOLID[block] || PLANT[block]) return { cell, normal, block, distance }
    const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2
    distance = next[axis]!
    cell[axis]! += step[axis]!
    next[axis]! += delta[axis]!
    normal = [0, 0, 0]
    normal[axis] = -step[axis]!
  }
  return null
}

export function boxCells(a: Cell, b: Cell, wallsOnly = false): Cell[] {
  const lo = a.map((v, i) => Math.min(v, b[i]!)) as Cell, hi = a.map((v, i) => Math.max(v, b[i]!)) as Cell
  if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > MAX_CELLS * (wallsOnly ? 8 : 1)) return []
  const cells: Cell[] = []
  for (let y = lo[1]; y <= hi[1]; y += 1) for (let z = lo[2]; z <= hi[2]; z += 1) for (let x = lo[0]; x <= hi[0]; x += 1) {
    if (!wallsOnly || x === lo[0] || x === hi[0] || z === lo[2] || z === hi[2]) cells.push([x, y, z])
  }
  return cells.length > MAX_CELLS ? [] : cells
}

export function ballCells(middle: Cell, edge: Cell): Cell[] {
  const r = Math.hypot(edge[0] - middle[0], edge[1] - middle[1], edge[2] - middle[2]) + 0.4
  if (r * r * r * 4.19 > MAX_CELLS) return []
  const reach = Math.floor(r)
  return boxCells(middle.map((v) => v - reach) as Cell, middle.map((v) => v + reach) as Cell)
    .filter(([x, y, z]) => (x - middle[0]) ** 2 + (y - middle[1]) ** 2 + (z - middle[2]) ** 2 <= r * r)
}

export function lineCells(a: Cell, b: Cell): Cell[] {
  const steps = Math.max(...a.map((v, i) => Math.abs(b[i]! - v)))
  return Array.from({ length: steps + 1 }, (_, i) => a.map((v, axis) => Math.round(v + (b[axis]! - v) * (steps ? i / steps : 0))) as Cell)
}

function flood(start: Cell, sides: Cell[], limit: number, radius: number, accept: (cell: Cell) => boolean): Cell[] {
  const seen = new Set([start.join()])
  const found: Cell[] = [start]
  for (let i = 0; i < found.length && found.length < limit; i += 1) for (const side of sides) {
    const cell = add(found[i]!, side)
    const key = cell.join()
    if (seen.has(key) || cell.some((v, axis) => Math.abs(v - start[axis]!) > radius)) continue
    seen.add(key)
    if (accept(cell)) found.push(cell)
  }
  return found.slice(0, limit)
}

/** Same-block neighbours whose shared face is open to the air. */
export const faceCells = (world: World, hit: Hit): Cell[] =>
  flood(hit.cell, SIDES.filter((side) => !side.some((v, i) => v && hit.normal[i])), 1024, 16, (cell) => world.get(...cell) === hit.block && !OPAQUE[world.get(...add(cell, hit.normal))])

export interface Aim { wand: WandId; dig: boolean; block: number; hit: Hit | null; anchor: Cell | null; target: Cell | null }

const inHeight = (y: number): boolean => y >= 0 && y < SY

/** The single source for both the ghost preview and the edit, so what you see is what you get. */
export function plan(world: World, { wand, dig, block, hit, anchor, target }: Aim): Change[] {
  const fill = (cells: Cell[]): Change[] => cells
    .filter((cell) => inHeight(cell[1]) && (dig ? world.get(...cell) !== AIR : SOFT[world.get(...cell)]))
    .map((cell) => [...cell, dig ? AIR : block])
  if (anchor && target) {
    if (wand === 'box' || wand === 'copy') return fill(boxCells(anchor, target))
    if (wand === 'walls') return fill(boxCells(anchor, target, true))
    if (wand === 'ball') return fill(ballCells(anchor, target))
    if (wand === 'line') return fill(lineCells(anchor, target))
  }
  if (!hit || !target) return []
  if (wand === 'portal' || wand === 'paste' || wand === 'wand') return []
  if (wand === 'stretch' && !PLANT[hit.block]) {
    const face = faceCells(world, hit)
    return dig ? fill(face) : face.map((cell) => add(cell, hit.normal)).filter((cell) => inHeight(cell[1]) && SOFT[world.get(...cell)]).map((cell) => [...cell, hit.block])
  }
  if (wand === 'paint' && !dig) {
    if (PLANT[hit.block] || PLANT[block] || !SOLID[block]) return []
    return flood(hit.cell, SIDES, 2000, 12, (cell) => world.get(...cell) === hit.block).filter(() => hit.block !== block).map((cell) => [...cell, block])
  }
  if (wand === 'grow') {
    const wood = (cell: Cell): boolean => [LOG, LEAVES, BLOSSOM, AMBER].includes(world.get(...cell))
    if (dig) return wood(hit.cell) ? fill(flood(hit.cell, SIDES, 1500, 8, wood)) : []
    if (hit.normal[1] !== 1) return []
    const leaf = [LEAVES, BLOSSOM, AMBER].includes(block) ? block : [LEAVES, BLOSSOM, AMBER][Math.floor(hash(target[0], target[2], 77) * 3)]!
    // Seeded by the spot, so the tree in the preview is the tree that grows.
    return treeCells(...target, leaf, target[1] * 131 + 7, false).filter(([, y]) => inHeight(y)).filter(([x, y, z]) => SOFT[world.get(x, y, z)])
  }
  if (PLANT[block] && !dig && (wand !== 'hand' || !SOLID[world.get(target[0], target[1] - 1, target[2])])) return []
  return fill([target])
}
