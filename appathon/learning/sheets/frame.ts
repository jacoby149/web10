import qrcode from 'qrcode-generator'
import { sheetId, type SheetRef, type Side } from './course.ts'

/**
 * Two pages sit side by side on landscape Letter paper with 7 mm margins, so this is the
 * shape of half a sheet. One unit prints as 0.64 mm.
 */
export const PAGE = { width: 196, height: 314 }
export const LEFT = 10
export const WIDTH = PAGE.width - LEFT * 2
export const BOTTOM = 306

export interface Rect { x: number; y: number; w: number; h: number }

/** One question. Handwriting, checking and later photo grading all use its boxes. */
export interface Cell extends Rect {
  /** `answer` is shown to whoever checks the sheet, when there is one to show. */
  boxes: Array<Rect & { answer?: string | number; /** Show that answer under the box, where the question does not reach. */ below?: true }>
  /** Left edge when a phone shows this question alone. */
  contentX: number
  /** Right edge in that view; the last box if left out. */
  contentRight?: number
  /** The rest of the question, shown above the boxes in that view. Without it the whole row is shown. */
  aside?: Rect
  /** Tapping here says the question aloud. */
  hear?: Rect
}

export const round = (n: number) => Math.round(n * 100) / 100
export const text = (x: number, y: number, size: number, value: string | number, extra = '') =>
  `<text x="${round(x)}" y="${round(y)}" font-size="${size}" ${extra}>${value}</text>`
export const rect = ({ x, y, w, h }: Rect, extra: string) =>
  `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" ${extra}/>`

function drawQr(value: string, x: number, y: number, size: number): string {
  const code = qrcode(0, 'M')
  code.addData(value)
  code.make()
  const count = code.getModuleCount()
  const unit = size / count
  let path = ''
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) path += `M${round(x + col * unit)} ${round(y + row * unit)}h${round(unit)}v${round(unit)}h-${round(unit)}z`
    }
  }
  return `<path d="${path}" class="solid"/>`
}

export interface FrameOptions {
  ref: SheetRef
  side: Side
  title: string
  instruction: string
  /** What a scanner needs to know which page it is looking at. */
  code: string
  timed: boolean
}

/** Everything around the questions: corner marks, sheet id, blanks to fill in, page code. */
export function drawFrame({ ref, side, title, instruction, code, timed }: FrameOptions): string {
  const corners = [[0, 0], [PAGE.width - 5, 0], [0, PAGE.height - 5], [PAGE.width - 5, PAGE.height - 5]]
    .map(([x, y]) => rect({ x: x!, y: y!, w: 5, h: 5 }, 'class="solid"')).join('')
  const line = (x: number, label: string, width: number) =>
    text(x, 23, 5, label, 'class="label"') + `<path d="M${x + label.length * 2.7 + 2} 23.8h${width}" class="line"/>`
  const id = sheetId(ref)
  const heading = `${title} · ${side === 'p1' ? 'front' : 'back'}`
  const titleX = LEFT + id.length * 4.7 + 4
  return `<rect width="${PAGE.width}" height="${PAGE.height}" class="paper"/>${corners}`
    + text(LEFT, 12.5, 8, id, 'class="title"')
    + text(titleX, 12.5, round(Math.min(5.6, (162 - titleX) / (heading.length * 0.5))), heading, 'class="label"')
    + line(LEFT, 'Name', 48) + (timed ? line(76, 'Start', 20) + line(115, 'Finish', 20) : line(76, 'Date', 40))
    + drawQr(code, 166, 2, 20)
    + text(LEFT, 36, 7, instruction, 'class="title"')
}
