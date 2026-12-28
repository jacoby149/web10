/**
 * Our own print alphabet, stored as pen strokes in writing order. In letter units the
 * tall line is 0, the middle line 5, the base line 10, and tails reach about 14.5.
 */

export type Point = [number, number]
export type PenStroke = Point[]

export const LINES = { top: 0, middle: 5, base: 10, tail: 14.5 }

/** Degrees run clockwise from 3 o'clock, because y points down the page. */
function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number): Point[] {
  const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 15))
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = ((from + ((to - from) * i) / steps) * Math.PI) / 180
    return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]
  })
}

const bowl = (from = -35, to = -330) => arc(2.5, 7.5, 2.5, 2.5, from, to)
const hump = (x: number, r: number) => arc(x + r, 7.2, r, 2.2, 180, 360)
const dot = (x: number): PenStroke => [[x, 2.3], [x, 2.7]]

const LETTERS: Record<string, PenStroke[]> = {
  a: [[...bowl(), [5, 5], [5, 10]]],
  b: [[[0, 0], [0, 10], [0, 7.5], ...arc(2.5, 7.5, 2.5, 2.5, 180, 540)]],
  c: [arc(2.5, 7.5, 2.5, 2.5, -45, -315)],
  d: [[...bowl(), [5, 5], [5, 0], [5, 10]]],
  e: [[[0.1, 7.5], ...arc(2.5, 7.5, 2.5, 2.5, 0, -315)]],
  f: [[...arc(3, 1.9, 1.9, 1.9, -30, -180), [1.1, 10]], [[0, 5], [3.2, 5]]],
  g: [[...bowl(), [5, 5], ...arc(2.6, 12.2, 2.4, 2.3, 0, 150)]],
  h: [[[0, 0], [0, 10], ...hump(0, 2.2), [4.4, 10]]],
  i: [[[0.4, 5], [0.4, 10]], dot(0.4)],
  j: [[[2, 5], ...arc(0.4, 12.7, 1.6, 1.7, 0, 140)], dot(2)],
  k: [[[0, 0], [0, 10]], [[3.8, 5], [0.2, 7.8], [4, 10]]],
  l: [[[0.4, 0], [0.4, 10]]],
  m: [[[0, 5], [0, 10], ...hump(0, 1.9), [3.8, 10], ...hump(3.8, 1.9), [7.6, 10]]],
  n: [[[0, 5], [0, 10], ...hump(0, 2.2), [4.4, 10]]],
  o: [arc(2.5, 7.5, 2.5, 2.5, -60, -420)],
  p: [[[0, 5], [0, 14.5], [0, 7.5], ...arc(2.5, 7.5, 2.5, 2.5, 180, 540)]],
  q: [[...bowl(), [5, 5], [5, 14.5], [6.2, 13.6]]],
  r: [[[0, 5], [0, 10], ...arc(2, 7.2, 2, 2.2, 180, 310)]],
  s: [[...arc(2.2, 6.25, 1.9, 1.25, -30, -270), ...arc(2.2, 8.75, 2.1, 1.25, -90, 150)]],
  t: [[[1.6, 1.6], [1.6, 10]], [[0, 5], [3.2, 5]]],
  u: [[[0, 5], ...arc(2.2, 7.8, 2.2, 2.2, 180, 0), [4.4, 5], [4.4, 10]]],
  v: [[[0, 5], [2.2, 10], [4.4, 5]]],
  w: [[[0, 5], [1.7, 10], [3.4, 5], [5.1, 10], [6.8, 5]]],
  x: [[[0, 5], [4.2, 10]], [[4.2, 5], [0, 10]]],
  y: [[[0, 5], [2.3, 10]], [[4.6, 5], [0.4, 14.2]]],
  z: [[[0, 5], [4.2, 5], [0, 10], [4.2, 10]]],
  '-': [[[0, 7.5], [2.4, 7.5]]],
}

export const ALPHABET = 'abcdefghijklmnopqrstuvwxyz'

const GAP = 2
const widthOf = (letter: string) => Math.max(...LETTERS[letter]!.flat().map(([x]) => x))

export interface PlacedLetter { letter: string; strokes: PenStroke[] }

export const wordWidth = (word: string) => [...word].reduce((sum, letter) => sum + widthOf(letter) + GAP, -GAP)

/** Puts a word on the page. `x` is its left edge, `y` its top line, `unit` millimetres per letter unit. */
export function placeWord(word: string, x: number, y: number, unit: number): PlacedLetter[] {
  let at = 0
  return [...word].map((letter) => {
    const strokes = LETTERS[letter]!.map((stroke) => stroke.map(([px, py]): Point => [x + (at + px) * unit, y + py * unit]))
    at += widthOf(letter) + GAP
    return { letter, strokes }
  })
}

/** Evenly spaced points along a stroke. */
export function sample(stroke: PenStroke, spacing: number): Point[] {
  const out: Point[] = [stroke[0]!]
  let left = spacing
  for (let i = 1; i < stroke.length; i++) {
    let [ax, ay] = stroke[i - 1]!
    const [bx, by] = stroke[i]!
    let length = Math.hypot(bx - ax, by - ay)
    while (length >= left) {
      ax += ((bx - ax) * left) / length
      ay += ((by - ay) * left) / length
      out.push([ax, ay])
      length = Math.hypot(bx - ax, by - ay)
      left = spacing
    }
    left -= length
  }
  return out
}
