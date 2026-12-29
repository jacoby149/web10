/** Finds the writing that is the student's answer, so whatever reads it sees nothing else. */

import type { Rect } from './frame.ts'
import type { Stroke } from './ink.ts'

interface Span { top: number; bottom: number; left: number; right: number }

function spanOf({ points }: Stroke): Span {
  const span = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity }
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]! / 10
    const y = points[i + 1]! / 10
    span.left = Math.min(span.left, x)
    span.right = Math.max(span.right, x)
    span.top = Math.min(span.top, y)
    span.bottom = Math.max(span.bottom, y)
  }
  return span
}

const join = (a: Span, b: Span): Span => ({
  top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right),
})

/** Writing may spill a little past the box, mostly below it. */
const SPILL = { side: 3, above: 1, below: 7 }
/** Room between the parts of one digit, such as the bar of a 5. Lines are further apart. */
const GAP = 1.5
/** Smaller marks than this are slips of the pen, unless there is nothing else. */
const SPECK = 2.5

/**
 * The lowest line of writing where the answer belongs. A student who crosses an answer
 * out writes the new one underneath, so the lowest line is the one they mean.
 */
export function answerInk(strokes: Stroke[], box: Rect): Stroke[] {
  const lines: Array<{ span: Span; strokes: Stroke[] }> = []
  const near = strokes.map((stroke) => ({ stroke, span: spanOf(stroke) })).filter(({ span }) => {
    const x = (span.left + span.right) / 2
    const y = (span.top + span.bottom) / 2
    return x >= box.x - SPILL.side && x <= box.x + box.w + SPILL.side && y >= box.y - SPILL.above && y <= box.y + box.h + SPILL.below
  })
  for (const { stroke, span } of near.sort((a, b) => a.span.top - b.span.top)) {
    const line = lines.at(-1)
    // Sorted from the top, so a stroke either reaches into the line above or starts a new one.
    if (line && span.top <= line.span.bottom + GAP) {
      line.span = join(line.span, span)
      line.strokes.push(stroke)
    } else lines.push({ span, strokes: [stroke] })
  }
  const solid = lines.filter(({ span }) => Math.max(span.bottom - span.top, span.right - span.left) >= SPECK)
  const kept = new Set((solid.at(-1) ?? lines.at(-1))?.strokes)
  // Back in the order they were written.
  return strokes.filter((stroke) => kept.has(stroke))
}

/** What was tested on 120 numbers by 14 writers: digits this tall, drawn with a pen this wide. */
const PICTURE = { digit: 70, pen: 6, edge: 30, least: 130, most: 640 }

export interface Picture { width: number; height: number; /** Pixels per millimetre. */ scale: number; /** Where the page's corner lands. */ x: number; y: number; pen: number }

/** Frames the answer the same way however large it was written. */
export function frameInk(strokes: Stroke[]): Picture {
  const span = strokes.map(spanOf).reduce(join)
  const w = Math.max(span.right - span.left, 0.1)
  const h = Math.max(span.bottom - span.top, 0.1)
  // A dash is wide and flat; sizing it by height alone would blow it up.
  const scale = Math.min(PICTURE.digit / Math.max(h, 4), (PICTURE.most - PICTURE.edge * 2) / w)
  const width = Math.ceil(Math.max(PICTURE.least, w * scale + PICTURE.edge * 2))
  const height = PICTURE.least
  return { width, height, scale, x: (width - w * scale) / 2 - span.left * scale, y: (height - h * scale) / 2 - span.top * scale, pen: PICTURE.pen }
}

/** The number in a reply, or null when there is no single one. */
export function numberIn(reply: string): number | null {
  const found = reply.replace(/(\d)[ ,](?=\d)/g, '$1').match(/\d+/g)
  return found?.length === 1 && found[0].length <= 7 ? Number(found[0]) : null
}
