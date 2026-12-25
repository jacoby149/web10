export type PaintTool = 'brush' | 'eraser' | 'line' | 'rect' | 'circle' | 'fill'

export interface HistoryStack<T> {
  past: T[]
  present: T
  future: T[]
  maxSize: number
}

export function createHistory<T>(initial: T, maxSize = 25): HistoryStack<T> {
  return { past: [], present: initial, future: [], maxSize }
}

export function pushHistory<T>(history: HistoryStack<T>, next: T): HistoryStack<T> {
  const past = [...history.past, history.present]
  const trimmed = past.length > history.maxSize ? past.slice(past.length - history.maxSize) : past
  return { past: trimmed, present: next, future: [], maxSize: history.maxSize }
}

export function undoHistory<T>(history: HistoryStack<T>): HistoryStack<T> {
  if (history.past.length === 0) return history
  const previous = history.past[history.past.length - 1]!
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    maxSize: history.maxSize,
  }
}

export function redoHistory<T>(history: HistoryStack<T>): HistoryStack<T> {
  if (history.future.length === 0) return history
  const next = history.future[0]!
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
    maxSize: history.maxSize,
  }
}

export function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.trim().replace('#', '')
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16)
    const g = parseInt(clean[1]! + clean[1]!, 16)
    const b = parseInt(clean[2]! + clean[2]!, 16)
    return [r, g, b, 255]
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
      255,
    ]
  }
  return [255, 255, 255, 255]
}

export function floodFillPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fill: [number, number, number, number],
  tolerance = 24,
): number {
  const sx = Math.floor(startX)
  const sy = Math.floor(startY)
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return 0

  const startOffset = (sy * width + sx) * 4
  const tr = data[startOffset]!
  const tg = data[startOffset + 1]!
  const tb = data[startOffset + 2]!
  const ta = data[startOffset + 3]!

  if (
    Math.abs(tr - fill[0]) <= 2 &&
    Math.abs(tg - fill[1]) <= 2 &&
    Math.abs(tb - fill[2]) <= 2 &&
    Math.abs(ta - fill[3]) <= 2
  ) {
    return 0
  }

  const visited = new Uint8Array(width * height)
  const stack: number[] = [sx, sy]
  let filled = 0

  while (stack.length > 0) {
    const y = stack.pop()!
    const x = stack.pop()!
    if (x < 0 || x >= width || y < 0 || y >= height) continue
    const idx = y * width + x
    if (visited[idx]) continue
    const off = idx * 4
    const dr = Math.abs(data[off]! - tr)
    const dg = Math.abs(data[off + 1]! - tg)
    const db = Math.abs(data[off + 2]! - tb)
    const da = Math.abs(data[off + 3]! - ta)
    if (dr > tolerance || dg > tolerance || db > tolerance || da > tolerance) continue

    visited[idx] = 1
    data[off] = fill[0]
    data[off + 1] = fill[1]
    data[off + 2] = fill[2]
    data[off + 3] = fill[3]
    filled++

    stack.push(x - 1, y, x + 1, y, x, y - 1, x, y + 1)
  }
  return filled
}
