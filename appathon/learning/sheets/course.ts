/** The shape every sheet subject shares: named units of sets, each sized to its skill. */

export type Side = 'p1' | 'p2'
export const SIDES: Side[] = ['p1', 'p2']

/** Minutes for one double-sided sheet, corrections included: [fast, slow]. */
export type Minutes = [number, number]

export interface SetInfo {
  unit: string
  /** Short unique code such as `M2.1` or `R1.3`. */
  code: string
  name: string
  detail: string
  /** Number of double-sided sheets in this set. */
  sheets: number
  /** Null where speed should not count. */
  minutes: Minutes | null
  test?: TestInfo
}

export interface TestInfo {
  /** `aptitude` finds a starting point; `unit` closes a unit. */
  kind: 'aptitude' | 'unit'
  /** Unit ids, easiest first. */
  covers: string[]
}

/** One stop on the whole path. Units without sheets yet are still shown, marked as planned. */
export interface PathUnit { id: string; name: string; summary: string }
export interface Stage { name: string; units: PathUnit[] }

export interface UnitInfo<S extends SetInfo = SetInfo> { id: string; name: string; sets: S[] }

export interface SheetRef { unit: string; set: string; sheet: number }

const isTestCode = (code: string) => /\.(?:T|A\d+)$/.test(code)

/** `M2.1-03` for a sheet, or just the code for a test: `M2.T`, `M.A1`. */
export const sheetId = ({ set, sheet }: SheetRef): string => (isTestCode(set) ? set : `${set}-${String(sheet).padStart(2, '0')}`)

export interface Course<S extends SetInfo = SetInfo> {
  units: Array<UnitInfo<S>>
  /** Aptitude tests, easiest first. */
  aptitude: S[]
  path: Stage[]
  setOf(ref: SheetRef): S | null
  nextSheet(ref: SheetRef): SheetRef | null
  parseSheet(value: string | null): SheetRef | null
}

export function makeCourse<S extends SetInfo>(units: Array<UnitInfo<S>>, aptitude: S[], path: Stage[]): Course<S> {
  const flat = units.flatMap((u) => u.sets)
  const byCode = new Map([...flat, ...aptitude].map((s) => [s.code, s]))
  const setOf = (ref: SheetRef): S | null => {
    const found = byCode.get(ref.set)
    if (!found || found.unit !== ref.unit) return null
    return ref.sheet >= 1 && ref.sheet <= found.sheets ? found : null
  }
  return {
    units,
    aptitude,
    path,
    setOf,
    nextSheet(ref) {
      const current = setOf(ref)
      if (!current || current.test?.kind === 'aptitude') return null
      if (ref.sheet < current.sheets) return { ...ref, sheet: ref.sheet + 1 }
      const next = flat[flat.indexOf(current) + 1]
      return next ? { unit: next.unit, set: next.code, sheet: 1 } : null
    },
    parseSheet(value) {
      const match = /^([A-Z]\d*\.[A-Z]?\d*)(?:-(\d{2}))?$/.exec(value ?? '')
      const found = match && byCode.get(match[1]!)
      if (!found || Boolean(found.test) === Boolean(match[2])) return null
      const ref: SheetRef = { unit: found.unit, set: found.code, sheet: found.test ? 1 : Number(match[2]) }
      return setOf(ref) ? ref : null
    },
  }
}
