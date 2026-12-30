import { nameOf, type Packet } from './plan.ts'
import { sheetId, type SheetRef } from './course.ts'
import { PAGE, rect, text } from './frame.ts'
import { totalQuestions } from './progress.ts'
import { escapeHtml } from './students.ts'
import type { Subject } from './subject.ts'

/** A sheet of Letter paper inside its margins, in the same units as a half-sheet page. */
export const WIDE = { width: 414, height: 314 }

const centre = 'text-anchor="middle"'
const rule = (x: number, y: number, w: number) => `<path d="M${x} ${y}h${w}" class="line"/>`
const emblem = (x: number, y: number, size: number) => `<image href="icon.svg" x="${x}" y="${y}" width="${size}" height="${size}"/>`
/** Largest type up to `most` that keeps `value` inside `width`. */
const fit = (value: string, width: number, most: number) => Math.min(most, width / Math.max(1, value.length * 0.56))

/** The first and last sheet of a packet. */
export function span(refs: SheetRef[]): string {
  const [first, last] = [sheetId(refs[0]!), sheetId(refs.at(-1)!)]
  return first === last ? first : `${first} to ${last}`
}

/** The front of one day's packet: whose it is, what is in it, and a place to keep score. */
export function drawPacketCover(subject: Subject, { day, refs }: Packet, name: string | null): string {
  const middle = PAGE.width / 2
  const goals = refs.flatMap((ref) => subject.course.setOf(ref)!.minutes ?? [])
  // A set without a time goal leaves the whole packet without one.
  const timed = goals.length === refs.length * 2
  const total = (from: number) => Math.round(goals.reduce((sum, m, i) => (i % 2 === from ? sum + m : sum), 0))
  const top = 166
  const row = Math.min(13, 118 / refs.length)
  return `<rect width="${PAGE.width}" height="${PAGE.height}" class="paper"/>`
    + rect({ x: 4, y: 4, w: PAGE.width - 8, h: PAGE.height - 8 }, 'rx="10" class="cover-edge"')
    + emblem(middle - 14, 18, 28)
    + text(middle, 58, 7, subject.name, `class="label" ${centre}`)
    + text(middle, 94, 40, `Day ${day}`, `class="cover-title" ${centre}`)
    + (name ? text(middle, 124, fit(name, 150, 15), escapeHtml(name), `class="title" ${centre}`) : text(30, 123, 6, 'Name', 'class="label"') + rule(47, 124, 119))
    + text(24, 141, 6, 'Date', 'class="label"') + rule(39, 142, 50)
    + (timed ? text(172, 141, 6, `About ${total(0)} to ${total(1)} minutes`, 'class="label" text-anchor="end"') : '')
    + text(24, top - 7, 5, `${refs.length} ${refs.length === 1 ? 'sheet' : 'sheets'}, both sides`, 'class="label"')
    + text(172, top - 7, 5, 'Right first time', 'class="label" text-anchor="end"')
    + refs.map((ref, i) => {
      const y = top + i * row
      const base = y + row / 2 + 2
      const title = nameOf(subject.course, ref)
      return rule(24, y, 148)
        + rect({ x: 24, y: y + row / 2 - 3.5, w: 7, h: 7 }, 'rx="1.5" class="answer-box"')
        + text(36, base, 6, sheetId(ref), 'class="title"')
        + text(64, base, fit(title, 76, 5.4), title)
        + rule(144, base + 0.8, 12) + text(158, base, 6, `/ ${totalQuestions(subject, ref)}`)
    }).join('')
    + rule(24, top + refs.length * row, 148)
    + text(middle, 297, 5.4, 'Tick a sheet when every answer is right.', `class="label" ${centre}`)
}

const STEPS = [
  ['Mark each packet soon after it is done.', 'Find its pages in the list on this cover.'],
  ['Circle what is wrong.', 'Do not write in the right answer.'],
  ['Write the first score on the packet’s cover.', 'That score stays, even after fixing.'],
  ['Let them fix mistakes until it is all right.', 'Then tick the sheet.'],
  ['Tell web10 Learning how it went.', 'On their page, tap “Enter paper results”.'],
]

export interface Contents { label: string; sheets: string; first: number; last: number }

/** The front of the answer book, for whoever marks. */
export function drawAnswerCover(subject: Subject, contents: Contents[], name: string | null): string {
  const row = Math.min(20, 170 / contents.length)
  return `<rect width="${WIDE.width}" height="${WIDE.height}" class="paper"/>`
    + rect({ x: 2, y: 2, w: WIDE.width - 4, h: WIDE.height - 4 }, 'rx="10" class="cover-edge"')
    + emblem(22, 22, 32)
    + text(64, 48, 32, 'Answer book', 'class="cover-title"')
    + text(24, 78, 9, `${subject.name}${name ? ` · ${escapeHtml(name)}` : ''}`, 'class="title"')
    + text(24, 92, 7, 'For the grown-up. Keep it apart from the sheets.', 'class="label"')
    + text(24, 119, 8, 'What is inside', 'class="title"')
    + contents.map(({ label, sheets, first, last }, i) => {
      const y = 126 + i * row
      const base = y + row / 2 + 2.5
      return rule(24, y, 176) + text(24, base, 7, label, 'class="title"') + text(64, base, fit(sheets, 82, 6.4), sheets)
        + text(200, base, 6.4, first === last ? `Page ${first}` : `Pages ${first} to ${last}`, 'text-anchor="end"')
    }).join('')
    + rule(24, 126 + contents.length * row, 176)
    + text(226, 119, 8, 'How to mark', 'class="title"')
    + STEPS.map(([what, more], i) => {
      const y = 138 + i * 31
      return `<circle cx="233" cy="${y - 2}" r="7" class="cover-edge"/>` + text(233, y + 0.6, 7.5, i + 1, `class="cover-title" ${centre}`)
        + text(246, y, 6.6, what!, 'class="title"') + text(246, y + 9, 6, more!, 'class="label"')
    }).join('')
}
