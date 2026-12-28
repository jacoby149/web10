import { sheetId, type SheetRef, type Side } from '../../sheets/course.ts'
import { BOTTOM, LEFT, WIDTH, drawFrame, rect, round, text, type Cell as SheetCell, type Rect } from '../../sheets/frame.ts'
import { distance, hasInk, type Stroke } from '../../sheets/ink.ts'
import { GENERATOR_VERSION, itemsFor, type Item } from './generate.ts'
import { LINES, placeWord, sample, wordWidth, type PenStroke, type PlacedLetter, type Point } from './letters.ts'
import { PICTURES } from './pictures.ts'
import { setOf } from './program.ts'

interface Writing { letters: PlacedLetter[]; traced: boolean[]; x: number; y: number; unit: number }

export interface Cell extends SheetCell { item: Item; writing: Writing[]; picture: Rect | null }

const TOP = 41
/** Room for the tallest letter to the lowest tail, in letter units, with a margin. */
const TALL = LINES.tail + 2.5

/** Centres a word in its box, as large as fits. */
function write(word: string, box: Rect, traced: (index: number) => boolean, largest: number): Writing {
  const unit = Math.min(largest, box.h / TALL, (box.w - 8) / wordWidth(word))
  const x = box.x + (box.w - wordWidth(word) * unit) / 2
  const y = box.y + (box.h - LINES.tail * unit) / 2
  return { letters: placeWord(word, x, y, unit), traced: [...word].map((_, i) => traced(i)), x, y, unit }
}

type WordItem = Extract<Item, { kind: 'word' }>

/** Missing letters all take the width of an o, so the size of a gap gives nothing away. */
const withStandIns = (word: string, missing: number[]) => [...word].map((l, i) => (missing.includes(i) ? 'o' : l)).join('')

function testGrid(items: WordItem[], filled: boolean): Cell[] {
  const rows = Math.ceil(items.length / 2)
  const h = (BOTTOM - TOP) / rows
  const w = WIDTH / 2
  return items.map((item, i) => {
    const x = LEFT + Math.floor(i / rows) * w
    const y = TOP + (i % rows) * h
    const size = Math.min(24, h - 6)
    const picture = { x: x + 9, y: y + (h - size) / 2, w: size, h: size }
    const box = { x: x + 36, y: y + 4, w: w - 40, h: Math.min(h - 6, 40), answer: item.trace.map((n) => item.word[n]).join('') }
    return {
      x, y, w, h, item, boxes: [box], picture, contentX: box.x,
      hear: { x: x - 1, y: y + 9, w: size + 10, h: h - 10 },
      aside: { x: x - 2, y: y + 1, w: 36, h: h - 2 },
      writing: [write(filled ? item.word : withStandIns(item.word, item.trace), box, (n) => item.trace.includes(n), 2.2)],
    }
  })
}

/** `filled` puts the missing letters of a test in place, for the answer key. */
export function layout(ref: SheetRef, side: Side, filled = false): Cell[] {
  const items = itemsFor(ref, side)
  // Words to write in a test are short, so they sit in two columns.
  if (items.every((item) => item.kind === 'word' && item.blank)) return testGrid(items as WordItem[], filled)
  const h = (BOTTOM - TOP) / items.length
  return items.map((item, i): Cell => {
    const y = TOP + i * h
    const base = { x: LEFT, y, w: WIDTH, h, item, contentX: LEFT }
    const hear = (picture: Rect): Rect => ({ x: LEFT - 1, y: picture.y, w: picture.x + picture.w - LEFT + 1, h: picture.h })
    /** Phones show this part above the writing box. */
    const aside = (right: number, tall = h): Rect => ({ x: LEFT - 2, y: y + 1, w: right - LEFT + 2, h: tall - 2 })
    const box = (x: number, w: number, top = 3): Rect => ({ x, y: y + top, w, h: h - top - 3 })

    if (item.kind === 'run') {
      const r = box(LEFT + 9, WIDTH - 9)
      const slot = r.w / 6
      const unit = Math.min(2.4, r.h / TALL)
      const top = r.y + (r.h - LINES.tail * unit) / 2
      const letters = [...(item.blank && !filled ? withStandIns(item.letters, item.trace) : item.letters)].flatMap((letter, n) => placeWord(letter, r.x + slot * (n + 0.5) - (wordWidth(letter) * unit) / 2, top, unit))
      return { ...base, boxes: [item.blank ? { ...r, answer: item.trace.map((n) => item.letters[n]).join(' ') } : r], picture: null,
        ...(item.blank ? {} : { hear: { x: LEFT - 1, y: y + h / 2 - 5, w: 9, h: 10 } }),
        writing: [{ letters, traced: letters.map((_, n) => item.trace.includes(n)), x: r.x, y: top, unit }] }
    }

    if (item.kind === 'sentence') {
      const picture = { x: LEFT + 9, y: y + (h - 32) / 2, w: 32, h: 32 }
      const left = LEFT + 46
      const width = (WIDTH - 46 - (item.trace.length - 1) * 4) / item.trace.length
      const boxes = item.trace.map((word, n) => ({ ...box(left + n * (width + 4), width, 22), ...(item.blank ? { answer: word } : {}) }))
      return { ...base, boxes, picture, ...(item.blank ? {} : { hear: hear(picture) }), aside: aside(LEFT + WIDTH), contentX: left, writing: item.trace.map((word, n) => write(word, boxes[n]!, () => true, 2.6)) }
    }

    if (item.kind === 'letter' && item.big) {
      const picture = { x: LEFT + 10, y: y + h / 2 - 30, w: 44, h: 44 }
      const r = box(LEFT + 78, WIDTH - 78)
      return { ...base, boxes: [r], picture, hear: hear(picture), aside: aside(LEFT + 74), contentX: r.x, writing: [write(item.letter, r, () => true, 7.2)] }
    }

    const picture = { x: LEFT + 10, y: y + h / 2 - 17, w: 28, h: 28 }
    if (item.kind === 'letter') {
      const r = box(LEFT + 46, WIDTH - 46)
      const third = r.w / 3
      return { ...base, boxes: [r], picture, hear: hear(picture), aside: aside(LEFT + 44), contentX: r.x,
        writing: [0, 1, 2].map((n) => write(item.letter, { ...r, x: r.x + n * third, w: third }, () => true, 3.4)) }
    }
    const left = item.parts ? 90 : 46
    const r = box(LEFT + left, WIDTH - left)
    return { ...base, boxes: [r], picture, hear: hear(picture), aside: aside(LEFT + left - 3), contentX: r.x, writing: [write(item.word, r, (n) => item.trace.includes(n), 3.4)] }
  })
}

const isBlank = (item: Item) => item.kind !== 'letter' && Boolean(item.blank)

/** Whether the pen followed most of every letter it was asked to. */
export function traced(cell: Cell, strokes: Stroke[]): boolean {
  if (isBlank(cell.item)) return cell.boxes.every((box) => hasInk(strokes, box))
  return cell.writing.every(({ letters, traced: wanted, unit }) => letters.every((letter, i) => {
    if (!wanted[i]) return true
    const points = letter.strokes.flatMap((stroke) => sample(stroke, unit * 0.6))
    const near = points.filter((point) => inkNear(strokes, point, Math.max(3, unit * 1.1))).length
    return near / points.length >= 0.75
  }))
}

function inkNear(strokes: Stroke[], [x, y]: Point, reach: number): boolean {
  const px = x * 10
  const py = y * 10
  return strokes.some(({ points }) => {
    for (let i = 0; i < points.length; i += 2) {
      const next = i + 2 < points.length ? i + 2 : i
      if (distance(px, py, points[i]!, points[i + 1]!, points[next]!, points[next + 1]!) <= reach * 10) return true
    }
    return false
  })
}

// ── Drawing ──────────────────────────────────────────────────────────────

const path = (stroke: PenStroke) => `M${stroke.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}`

function drawHints(strokes: PenStroke[], unit: number): string {
  return strokes.map((stroke, i) => {
    const [x, y] = stroke[0]!
    const along = sample(stroke, unit * 0.5)
    const [tx, ty] = along[Math.min(6, along.length - 1)]!
    const length = Math.hypot(tx - x, ty - y)
    let out = `<circle cx="${round(x)}" cy="${round(y)}" r="${round(unit * 0.62)}" class="start-dot"/>`
      + text(x, y + unit * 0.32, round(unit * 0.9), i + 1, 'class="start-number" text-anchor="middle"')
    if (length > unit) {
      // The arrow runs beside the letter, on its outer side, so it never hides the path.
      const dx = (tx - x) / length
      const dy = (ty - y) / length
      const ox = x + dy * unit * -1.5 + dx * unit * 0.4
      const oy = y + dx * unit * (dx < 0 ? 1.5 : -1.5) + dy * unit * 0.4
      const ex = ox + dx * unit * 2.2
      const ey = oy + dy * unit * 2.2
      const barb = (turn: number) => `L${round(ex - (dx * Math.cos(turn) - dy * Math.sin(turn)) * unit * 0.7)} ${round(ey - (dx * Math.sin(turn) + dy * Math.cos(turn)) * unit * 0.7)}`
      out += `<path d="M${round(ox)} ${round(oy)}L${round(ex)} ${round(ey)}${barb(0.6)}M${round(ex)} ${round(ey)}${barb(-0.6)}" class="arrow"/>`
    }
    return out
  }).join('')
}

function drawWriting({ letters, traced: wanted, unit, y }: Writing, hints: boolean, blank: boolean, filled: boolean): string {
  return letters.map((letter, i) => {
    const d = letter.strokes.map(path).join('')
    if (!wanted[i]) return `<path d="${d}" class="solid-letters" stroke-width="${round(unit * 0.8)}"/>`
    if (filled) return `<path d="${d}" class="key-letters" stroke-width="${round(unit * 0.8)}"/>`
    if (blank) {
      // A gap among printed letters gets a line to show where the missing one goes.
      if (wanted.every(Boolean)) return ''
      const xs = letter.strokes.flat().map(([x]) => x)
      return `<path d="M${round(Math.min(...xs) - unit * 0.6)} ${round(y + (LINES.base + 1) * unit)}H${round(Math.max(...xs) + unit * 0.6)}" class="gap"/>`
    }
    return `<path d="${d}" class="ghost-letters" stroke-width="${round(unit * 1.5)}"/><path d="${d}" class="middle-letters"/>`
      + (hints ? drawHints(letter.strokes, unit) : '')
  }).join('')
}

function drawRules(box: Rect, { y, unit }: Writing): string {
  const rule = (at: number, extra = '') => `<path d="M${round(box.x + 2)} ${round(y + at * unit)}h${round(box.w - 4)}" class="rule${extra}"/>`
  return rule(LINES.top) + rule(LINES.middle, ' dashed') + rule(LINES.base)
}

const drawPicture = (name: string, { x, y, w }: Rect) =>
  // Its own small canvas, because some source art runs past its edges.
  `<svg x="${round(x)}" y="${round(y)}" width="${w}" height="${w}" viewBox="0 0 128 128">${PICTURES[name]}</svg>`

function drawCell(cell: Cell, index: number, filled: boolean): string {
  const { item, boxes, writing, picture, y, h } = cell
  let out = item.kind === 'run' && !item.blank ? '' : text(cell.x, y + 8, 5, index + 1, 'class="label"')
  if (picture) {
    const name = item.kind === 'sentence' ? item.picture : item.kind === 'run' ? '' : item.word
    if (PICTURES[name]) out += drawPicture(name, picture)
    if (item.kind === 'letter' || (item.kind === 'word' && !PICTURES[name])) {
      const size = item.kind === 'letter' && item.big ? 12 : 8
      const at = PICTURES[name] ? picture.y + picture.h + size * 0.85 : y + h / 2 + 3
      out += text(picture.x + picture.w / 2, at, size, name, 'class="word" text-anchor="middle"')
    }
  }
  if (item.kind === 'sentence') out += text(boxes[0]!.x, y + 15.5, 11, item.blank ? withGap(item.text, item.trace[0]!) : item.text, 'class="word"')
  if (item.kind === 'word' && item.parts) {
    const part = (x: number, w: number, value: string) => {
      const r = { x, y: y + h / 2 - 9, w, h: 18 }
      return rect(r, 'rx="4" class="sound-part"') + text(x + w / 2, r.y + 12.6, 11, value, 'class="word" text-anchor="middle"')
    }
    out += part(LEFT + 42, 16, item.word[0]!) + part(LEFT + 60, 23, item.word.slice(1))
  }
  boxes.forEach((box) => { out += rect(box, 'rx="3" class="answer-box"') })
  // One set of writing lines per box, even when a letter repeats across it.
  boxes.forEach((box, i) => { out += drawRules(box, writing[i]!) })
  return out + writing.map((w) => drawWriting(w, item.kind === 'letter' && item.big, isBlank(item), filled)).join('')
}

const withGap = (text: string, word: string) => text.replace(new RegExp(`\\b${word}\\b(?!.*\\b${word}\\b)`), '_____')

function instruction(item: Item): string {
  if (isBlank(item)) {
    if (item.kind === 'word') return item.trace.length === 1 ? 'Say the word. Write the missing letter.' : 'Say the word. Then write it.'
    return 'Write what is missing. Read each line aloud.'
  }
  if (item.kind === 'letter') return item.letter === 'x' ? 'Say the word. Say its last sound as you trace.' : 'Say the word. Say its first sound as you trace.'
  if (item.kind === 'run') return 'Say each letter. Trace the gray ones.'
  if (item.kind === 'sentence') return 'Read it aloud. Then trace.'
  return item.parts ? 'Say the two sounds. Join them, then trace the word.' : 'Say the word. Trace the gray letters.'
}

export const pageCode = (ref: SheetRef, side: Side) => `W10READ/${GENERATOR_VERSION}/${sheetId(ref)}${side}`

export function drawPage(ref: SheetRef, side: Side, options: { filled?: boolean } = {}): string {
  const set = setOf(ref)!
  const filled = Boolean(options.filled)
  const cells = layout(ref, side, filled)
  return drawFrame({
    ref, side, timed: false,
    title: set.name,
    instruction: instruction(cells[0]!.item),
    code: pageCode(ref, side),
  }) + cells.map((cell, i) => drawCell(cell, i, filled)).join('')
}
