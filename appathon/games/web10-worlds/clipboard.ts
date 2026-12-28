/** Pure WorldEdit-style copy, cut, rotate, and paste helpers. */
import { AIR } from './blocks'
import { SY } from './terrain'
import { boxCells, type Change } from './wands'
import type { Cell, World } from './world'

export interface Clipboard {
  /** Relative [dx, dy, dz, block] entries, non-air only. */
  cells: Change[]
  /** Bounding size [width, height, depth]. */
  size: Cell
}

/** Copies all non-air blocks in the box between `a` and `b`, shifted relative to its min corner. */
export function copyRegion(world: World, a: Cell, b: Cell): Clipboard | null {
  const box = boxCells(a, b)
  if (!box.length) return null
  const minX = Math.min(a[0], b[0]), minY = Math.min(a[1], b[1]), minZ = Math.min(a[2], b[2])
  const maxX = Math.max(a[0], b[0]), maxY = Math.max(a[1], b[1]), maxZ = Math.max(a[2], b[2])
  const cells: Change[] = []
  for (const [x, y, z] of box) {
    const block = world.get(x, y, z)
    if (block !== AIR) cells.push([x - minX, y - minY, z - minZ, block])
  }
  return {
    cells,
    size: [maxX - minX + 1, maxY - minY + 1, maxZ - minZ + 1],
  }
}

/** Rotates the clipboard clockwise around Y by `steps` quarter-turns (90 deg each). */
export function rotateClipboard(clip: Clipboard, steps: 1 | 2 | 3 = 1): Clipboard {
  let { cells, size } = clip
  for (let s = 0; s < steps; s += 1) {
    const [w, h, d] = size
    cells = cells.map(([x, y, z, block]) => [d - 1 - z, y, x, block])
    size = [d, h, w]
  }
  return { cells, size }
}

/** Places clipboard cells with their min corner at `at`, skipping out-of-height cells. */
export function pasteChanges(clip: Clipboard, at: Cell): Change[] {
  const out: Change[] = []
  for (const [dx, dy, dz, block] of clip.cells) {
    const y = at[1] + dy
    if (y < 0 || y >= SY) continue
    out.push([at[0] + dx, y, at[2] + dz, block])
  }
  return out
}
