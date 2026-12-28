import type { Rect } from './frame.ts'

/** Points are tenths of a millimetre on the page, flattened as x, y, x, y. */
export interface Stroke { color: string; points: number[] }

export const PEN_WIDTH = 1.1

export function strokePath({ points }: Stroke): string {
  const at = (i: number) => [points[i]! / 10, points[i + 1]! / 10] as const
  const [x0, y0] = at(0)
  if (points.length < 4) return `M${x0} ${y0}h0.01`
  let d = `M${x0} ${y0}`
  for (let i = 2; i < points.length - 2; i += 2) {
    const [x, y] = at(i)
    const [nx, ny] = at(i + 2)
    d += `Q${x} ${y} ${((x + nx) / 2).toFixed(2)} ${((y + ny) / 2).toFixed(2)}`
  }
  const [x, y] = at(points.length - 2)
  return `${d}L${x} ${y}`
}

export function distance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

export function touches({ points }: Stroke, x: number, y: number, radius: number): boolean {
  const px = x * 10
  const py = y * 10
  if (points.length < 4) return Math.hypot(points[0]! - px, points[1]! - py) <= radius * 10
  for (let i = 0; i < points.length - 2; i += 2) {
    if (distance(px, py, points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!) <= radius * 10) return true
  }
  return false
}

/** Rubs out whole strokes, the way a child thinks of a number. */
export const erase = (strokes: Stroke[], x: number, y: number, radius = 2.5): Stroke[] => {
  const kept = strokes.filter((stroke) => !touches(stroke, x, y, radius))
  return kept.length === strokes.length ? strokes : kept
}

export function hasInk(strokes: Stroke[], box: Rect): boolean {
  return strokes.some(({ points }) => {
    for (let i = 0; i < points.length; i += 2) {
      const x = points[i]! / 10
      const y = points[i + 1]! / 10
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return true
    }
    return false
  })
}
