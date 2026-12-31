import type { Course, SheetRef, Side } from './course.ts'
import type { Cell } from './frame.ts'
import type { Stroke } from './ink.ts'

/** What a subject supplies; the app around it (choosing, writing, checking, printing) is shared. */
export interface Subject {
  key: string
  name: string
  tagline: string
  /** Bump when any printed page would change, so saved work never lands on a different page. */
  generator: number
  course: Course
  layout(ref: SheetRef, side: Side): Cell[]
  drawPage(ref: SheetRef, side: Side, options?: { filled?: boolean }): string
  /** Whether the student has done this question. Undone ones start out marked for another try. */
  finished(cell: Cell, strokes: Stroke[]): boolean
  unfinished(count: number): string
  printNote: string
  coach: { write: string; /** To the student, when only a person can mark it. */ hand: string; check: string; fix(count: number): string }
  /** The set each question of a test comes from. */
  sourceOf(ref: SheetRef, side: Side, index: number): string
  /** Every answer is a number, so the device can offer to read and mark them. */
  numbers?: true
  /** What to say aloud for a question, if this subject talks. */
  speech?(ref: SheetRef, side: Side, index: number): string
}
