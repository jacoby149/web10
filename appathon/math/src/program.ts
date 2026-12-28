/** The program is data: every block is 10 double-sided sheets that change one small thing. */

export type Op = '+' | '-'

export type Rule =
  /** Five numbers in a row with some missing. `prev` is how far the student has already been. */
  | { kind: 'run'; max: number; prev: number; blanks: [number, number] }
  /** The second number stays fixed while the first one grows. */
  | { kind: 'fixed'; op: Op; sets: Array<{ b: number; max: number }>; prev: number }
  /** Any pair whose total (adding) or first number (subtracting) is within `max`. */
  | { kind: 'within'; op: Op; max: number; prev: number; maxB: number }

export interface Block {
  level: number
  /** First of its 10 sheets. */
  first: number
  name: string
  detail: string
  rule: Rule
  perSide: number
  /** Minutes for one sheet, both sides, corrections included: [fast, slow]. */
  minutes: [number, number]
  /** Worked example at the top of the first sheet. */
  example?: { op: Op; a: number; b: number }
}

export interface Level { id: number; name: string; blocks: Block[] }

type Draft = Omit<Block, 'level' | 'first' | 'minutes'> & { minutes?: [number, number] }

const run = (max: number, prev: number, blanks: [number, number], minutes: [number, number] = [0.5, 2]): Draft => ({
  name: `Numbers to ${max}`, detail: blanks[1] > 3 ? 'mostly missing' : 'fill the gaps', perSide: 6, minutes,
  rule: { kind: 'run', max, prev, blanks },
})

const fixed = (op: Op, b: number, max: number, prev = 0, perSide = 10): Draft => ({
  name: `${op === '+' ? 'Add' : 'Take away'} ${b}`, detail: `from numbers up to ${max}`, perSide,
  rule: { kind: 'fixed', op, sets: [{ b, max }], prev },
  ...(prev ? {} : { example: { op, a: op === '+' ? 3 : b + 3, b } }),
})

const mixed = (op: Op, from: number, to: number, max: number, name?: string): Draft => ({
  name: name ?? `${op === '+' ? 'Add' : 'Take away'} ${from} to ${to}`, detail: 'mixed', perSide: 10,
  rule: { kind: 'fixed', op, prev: 0, sets: Array.from({ length: to - from + 1 }, (_, i) => ({ b: from + i, max })) },
})

const within = (op: Op, max: number, prev: number, maxB: number, summary = false): Draft => ({
  name: op === '+' ? `Totals to ${max}` : `Take away from up to ${max}`,
  detail: summary ? 'everything so far' : prev ? 'a little bigger' : 'any pair', perSide: 10,
  rule: { kind: 'within', op, max, prev, maxB },
  ...(summary ? { minutes: [2, 3] as [number, number] } : {}),
})

const level = (id: number, name: string, drafts: Draft[]): Level => ({
  id, name,
  blocks: drafts.map((draft, i) => ({ minutes: [1, 2], ...draft, level: id, first: i * 10 + 1 })),
})

// Levels 1-3 (counting, reading and tracing numbers) come before these.
export const LEVELS: Level[] = [
  level(4, 'Add 1, 2 and 3', [
    run(60, 50, [2, 2]), run(70, 60, [2, 3]), run(80, 70, [2, 3]), run(90, 80, [3, 3]), run(100, 90, [3, 3]),
    run(100, 0, [3, 4]), run(120, 100, [3, 4], [1, 2]),
    fixed('+', 1, 12, 0, 6), fixed('+', 1, 18, 12, 6), fixed('+', 1, 24, 18, 8), fixed('+', 1, 30, 24, 8), fixed('+', 1, 60, 30), fixed('+', 1, 1000, 60),
    fixed('+', 2, 14, 0, 8), fixed('+', 2, 18, 14), fixed('+', 2, 32, 18),
    fixed('+', 3, 14, 0, 8), fixed('+', 3, 21, 14),
    mixed('+', 1, 3, 14), mixed('+', 1, 3, 21),
  ]),
  level(5, 'Add 4 to 10', [
    mixed('+', 1, 3, 21, 'Warm up: add 1 to 3'),
    fixed('+', 4, 12), fixed('+', 4, 16, 12), fixed('+', 5, 12), fixed('+', 5, 15, 12), mixed('+', 1, 5, 12), mixed('+', 1, 5, 15),
    fixed('+', 6, 12), fixed('+', 6, 14, 12), fixed('+', 7, 11), fixed('+', 7, 13, 11), mixed('+', 1, 7, 11), mixed('+', 1, 7, 13),
    fixed('+', 8, 11), fixed('+', 8, 12, 11), fixed('+', 9, 12),
    { name: 'Add 9 and 10', detail: 'from numbers up to 15', perSide: 10, rule: { kind: 'fixed', op: '+', prev: 0, sets: [{ b: 9, max: 12 }, { b: 10, max: 15 }] }, example: { op: '+', a: 3, b: 10 } },
    mixed('+', 1, 10, 10), mixed('+', 1, 10, 12), mixed('+', 4, 10, 12),
  ]),
  level(6, 'Bigger totals and taking away', [
    mixed('+', 1, 10, 12, 'Warm up: add 1 to 10'),
    within('+', 12, 0, 10), within('+', 15, 12, 10), within('+', 18, 15, 10), within('+', 20, 18, 10), within('+', 24, 20, 12), within('+', 28, 24, 14), within('+', 28, 0, 14, true),
    fixed('-', 1, 10, 0, 8), fixed('-', 2, 11, 0, 8), fixed('-', 3, 12, 0, 8), mixed('-', 1, 3, 12), mixed('-', 1, 5, 12),
    within('-', 10, 0, 9), within('-', 11, 10, 10), within('-', 12, 11, 10), within('-', 14, 12, 10), within('-', 16, 14, 10), within('-', 20, 16, 10), within('-', 20, 0, 10, true),
  ]),
]

export const SHEETS_PER_BLOCK = 10
export const SHEETS_PER_LEVEL = 200

export interface SheetRef { level: number; sheet: number }

export const sheetId = ({ level, sheet }: SheetRef): string => `${level}-${String(sheet).padStart(3, '0')}`

export function parseSheet(value: string | null): SheetRef | null {
  const match = /^(\d+)-(\d{3})$/.exec(value ?? '')
  if (!match) return null
  const ref = { level: Number(match[1]), sheet: Number(match[2]) }
  return blockOf(ref) ? ref : null
}

export function blockOf({ level, sheet }: SheetRef): Block | null {
  return LEVELS.find((l) => l.id === level)?.blocks.find((b) => sheet >= b.first && sheet < b.first + SHEETS_PER_BLOCK) ?? null
}

export function nextSheet({ level, sheet }: SheetRef): SheetRef | null {
  const next = sheet < SHEETS_PER_LEVEL ? { level, sheet: sheet + 1 } : { level: level + 1, sheet: 1 }
  return blockOf(next) ? next : null
}
