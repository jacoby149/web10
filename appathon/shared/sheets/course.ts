/** The shape every sheet subject shares: levels of 20 blocks, blocks of 10 double-sided sheets. */

export const SHEETS_PER_BLOCK = 10
export const SHEETS_PER_LEVEL = 200

export type Side = 'a' | 'b'
export const SIDES: Side[] = ['a', 'b']

/** Minutes for one sheet, both sides, corrections included: [fast, slow]. */
export type Minutes = [number, number]

export interface BlockInfo {
  level: number
  /** First of its 10 sheets. */
  first: number
  name: string
  detail: string
  /** Null where speed should not count. */
  minutes: Minutes | null
}

export interface LevelInfo<B extends BlockInfo = BlockInfo> { id: number; name: string; blocks: B[] }

export interface SheetRef { level: number; sheet: number }

export const sheetId = ({ level, sheet }: SheetRef): string => `${level}-${String(sheet).padStart(3, '0')}`

export interface Course<B extends BlockInfo = BlockInfo> {
  levels: Array<LevelInfo<B>>
  blockOf(ref: SheetRef): B | null
  nextSheet(ref: SheetRef): SheetRef | null
  parseSheet(value: string | null): SheetRef | null
}

export function makeCourse<B extends BlockInfo>(levels: Array<LevelInfo<B>>): Course<B> {
  const blockOf = ({ level, sheet }: SheetRef): B | null =>
    levels.find((l) => l.id === level)?.blocks.find((b) => sheet >= b.first && sheet < b.first + SHEETS_PER_BLOCK) ?? null
  return {
    levels,
    blockOf,
    nextSheet({ level, sheet }) {
      const next = sheet < SHEETS_PER_LEVEL ? { level, sheet: sheet + 1 } : { level: level + 1, sheet: 1 }
      return blockOf(next) ? next : null
    },
    parseSheet(value) {
      const match = /^(\d+)-(\d{3})$/.exec(value ?? '')
      if (!match) return null
      const ref = { level: Number(match[1]), sheet: Number(match[2]) }
      return blockOf(ref) ? ref : null
    },
  }
}
