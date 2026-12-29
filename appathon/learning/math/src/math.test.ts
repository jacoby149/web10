import { describe, expect, it } from 'vitest'
import { SIDES, sheetId, type SheetRef } from '../../sheets/course.ts'
import { PAGE } from '../../sheets/frame.ts'
import { erase, hasInk, strokePath, type Stroke } from '../../sheets/ink.ts'
import { advise, finishCheck, newWork, totalQuestions } from '../../sheets/progress.ts'
import { place } from '../../sheets/placement.ts'
import { answers, countCarries, problemsFor, sourceOf, type Problem } from './generate.ts'
import { drawPage, layout, pageCode, workings } from './page.ts'
import { besideExample } from './shape.ts'
import { PATH, UNITS, course, nextSheet, parseSheet, setOf, type MathSet } from './program.ts'

const everySet = [...UNITS.flatMap((unit) => unit.sets), ...course.aptitude]
const sets = everySet.filter((s) => !s.test)
const tests = everySet.filter((s) => s.test)
const refs = (set: MathSet): SheetRef[] => Array.from({ length: set.sheets }, (_, i) => ({ unit: set.unit, set: set.code, sheet: i + 1 }))
const sides = (set: MathSet): Problem[][] => refs(set).flatMap((ref) => SIDES.map((side) => problemsFor(ref, side)))
const find = (code: string) => sets.find((s) => s.code === code)!
const sums = (problems: Problem[]) => problems.flatMap((p) => (p.kind === 'sum' ? [p] : []))

describe('program', () => {
  it('uses named units with variable-size sets', () => {
    expect(UNITS.map((u) => u.id)).toEqual(['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10'])
    expect(new Set(sets.map((s) => s.sheets)).size).toBeGreaterThan(2)
    expect(sets.reduce((sum, s) => sum + s.sheets, 0)).toBe(1314)
  })

  it('walks from the first sheet to the last without a gap', () => {
    let ref: SheetRef | null = { unit: 'M1', set: 'M1.1', sheet: 1 }
    let count = 0
    while (ref) { count++; ref = nextSheet(ref) }
    expect(count).toBe(1314 + UNITS.length)
  })

  it('reads only real sheet ids', () => {
    expect(parseSheet('M2.1-01')).toEqual({ unit: 'M2', set: 'M2.1', sheet: 1 })
    for (const bad of [null, '', '4-071', 'M2.1-00', 'M2.1-99', 'M99.1-01', 'M2.1-1', 'M2.1-01a']) expect(parseSheet(bad)).toBeNull()
    expect(sheetId({ unit: 'M2', set: 'M2.1', sheet: 3 })).toBe('M2.1-03')
    expect(setOf({ unit: 'M2', set: 'M2.1', sheet: 1 })?.name).toBe('Plus 1')
  })
})

describe('gentle steps', () => {
  it('gives every added number its own set, counting up in order, before mixing it', () => {
    for (const [op, from, to] of [['+', 1, 10], ['×', 2, 12], ['÷', 2, 9]] as const) for (let b = from; b <= to; b++) {
      const first = sets.find(({ rule }) => rule.kind === 'fixed' && rule.op === op && rule.sets.some((s) => s.b === b))!
      expect(first.example?.b, first.code).toBe(b)
      expect(sums(sides(first)[0]!).map((p) => [p.a, p.b]), first.code).toEqual(Array.from({ length: first.perSide }, (_, i) => [op === '÷' ? (i + 1) * b : i + 1, b]))
    }
  })

  it('mixes new numbers with earlier ones after at most three', () => {
    let alone = 0
    for (const { rule, code } of sets) {
      if (rule.kind === 'run') continue
      const single = rule.kind === 'fixed' && rule.sets.length === 1 && rule.prev === 0
      const extends_ = rule.kind === 'fixed' && rule.sets.length === 1 && rule.prev > 0
      if (!extends_) alone = single ? alone + 1 : 0
      expect(alone, code).toBeLessThanOrEqual(3)
    }
  })

  it('never raises totals or starting numbers by more than five at once', () => {
    for (const op of ['+', '-'] as const) {
      const limits = sets.flatMap(({ rule }) => (rule.kind === 'within' && rule.op === op ? [rule.max] : []))
      limits.slice(1).forEach((max, i) => expect(max - limits[i]!).toBeLessThanOrEqual(5))
    }
  })
})

describe('problems', () => {
  it.each(sets.map((s) => [`${s.code} ${s.name}, ${s.detail}`, s] as const))('%s stays inside its limits', (_name, set) => {
    const { rule } = set
    for (const [i, side] of sides(set).entries()) {
      expect(side).toHaveLength(i || !set.example ? set.perSide : Math.min(set.perSide, besideExample(side[0]!)))
      expect(new Set(side.map((p) => JSON.stringify(p))).size).toBe(side.length)
      for (const p of side) {
        for (const n of answers(p)) expect(n).toBeGreaterThan(0)
        if (p.kind === 'run') {
          if (rule.kind !== 'run' && rule.kind !== 'skip') throw new Error('wrong kind')
          const step = p.numbers[1]! - p.numbers[0]!
          expect(p.numbers).toEqual(p.numbers.map((_, i) => p.numbers[0]! + i * step))
          expect(p.numbers[0]).toBeGreaterThan(0)
          if (rule.kind === 'run') expect([step, p.numbers.at(-1)! <= rule.max]).toEqual([1, true])
          else expect([rule.steps.includes(step), p.numbers[0]! % step, p.numbers.at(-1)! <= step * 10]).toEqual([true, 0, true])
          expect(p.blanks.length).toBeGreaterThan(0)
          expect(p.blanks.length).toBeLessThan(p.numbers.length)
        } else if (p.kind === 'column') {
          if (rule.kind !== 'column') throw new Error('wrong kind')
          const within = (n: number, range?: [number, number]) => !range || (n >= range[0] && n <= range[1])
          expect(rule.specs.some((s) => s.op === p.op && within(p.a, s.a) && within(p.b, s.b) && within(answers(p)[0]!, s.answer) && within(countCarries(p.op, p.a, p.b), s.carries)), `${p.a}${p.op}${p.b}`).toBe(true)
        } else if (p.kind === 'long' || p.kind === 'leftover') {
          const [q, r = 0] = answers(p)
          expect(q! * p.b + r).toBe(p.a)
          expect(r).toBeLessThan(p.b)
        } else if (rule.kind === 'fixed') {
          expect(p.op).toBe(rule.op)
          expect(rule.sets.some((s) => s.b === p.b && (p.op === '÷' ? p.a / p.b : p.a) <= s.max)).toBe(true)
          expect(Number.isInteger(answers(p)[0])).toBe(true)
        } else if (rule.kind === 'within') {
          expect(p.op).toBe(rule.op)
          expect(p.op === '+' ? p.a + p.b : p.a).toBeLessThanOrEqual(rule.max)
          expect(p.b).toBeLessThanOrEqual(rule.maxB)
        } else throw new Error('wrong kind')
      }
    }
  })

  it('keeps the added number fixed and counts up in order first', () => {
    const [first] = sides(find('M2.1'))
    expect(sums(first!).map((p) => [p.a, p.b])).toEqual([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]])
  })

  it('never prints the same page more than twice in a set', () => {
    for (const set of sets) {
      const counts = new Map<string, number>()
      for (const side of sides(set)) counts.set(JSON.stringify(side), (counts.get(JSON.stringify(side)) ?? 0) + 1)
      expect(Math.max(...counts.values()), set.code).toBeLessThanOrEqual(2)
    }
  })

  it('reaches the limit of every set', () => {
    for (const set of sets) {
      const { rule } = set
      if (rule.kind !== 'run' && rule.kind !== 'fixed' && rule.kind !== 'within') continue
      const top = Math.max(...sides(set).flat().map((p) => (p.kind === 'run' ? p.numbers.at(-1)! : p.kind !== 'sum' ? 0 : p.op === '÷' ? p.a / p.b : rule.kind === 'within' && p.op === '+' ? p.a + p.b : p.a)))
      const limit = rule.kind === 'fixed' ? Math.max(...rule.sets.map((s) => s.max)) : rule.max
      expect(top, set.code).toBe(limit)
    }
  })

  it('gives most of a shuffled side to the new, larger numbers', () => {
    const side = sums(sides(find('M2.2'))[10]!)
    expect(side.filter((p) => p.a > 10).length).toBeGreaterThanOrEqual(4)
  })

  // Printed pages and stored grades depend on this. Bump GENERATOR_VERSION before changing it.
  it('never changes a published sheet', () => {
    const page = (unit: string, set: string, sheet: number) => sums(problemsFor({ unit, set, sheet }, 'p2')).map((p) => `${p.a}${p.op}${p.b}`).join(' ')
    expect([page('M2', 'M2.1', 8), page('M3', 'M3.25', 16), page('M4', 'M4.11', 12)]).toMatchSnapshot()
  })
})

describe('written methods', () => {
  it('counts carrying and borrowing', () => {
    expect([countCarries('+', 37, 5), countCarries('+', 67, 58), countCarries('+', 24, 5), countCarries('+', 257, 168)]).toEqual([1, 1, 0, 2])
    expect([countCarries('-', 42, 7), countCarries('-', 403, 158), countCarries('-', 88, 25)]).toEqual([1, 2, 0])
    expect([countCarries('×', 32, 3), countCarries('×', 27, 4), countCarries('×', 487, 6)]).toEqual([0, 1, 2])
  })

  it('works out long division line by line', () => {
    const lines = (a: number, b: number) => workings(a, b).map(({ value, end }) => [value, end])
    expect(lines(72, 3)).toEqual([[6, 0], [12, 1], [12, 1], [0, 1]])
    expect(lines(618, 6)).toEqual([[6, 0], [18, 2], [18, 2], [0, 2]])
    expect(lines(170, 40)).toEqual([[160, 2], [10, 2]])
  })
})

describe('tests', () => {
  it('ends every unit with a test and offers aptitude tests over the whole built range', () => {
    for (const unit of UNITS) expect(unit.sets.at(-1)!.test).toEqual({ kind: 'unit', covers: [unit.id] })
    expect(nextSheet({ unit: 'M1', set: 'M1.T', sheet: 1 })).toEqual({ unit: 'M2', set: 'M2.1', sheet: 1 })
    expect([...new Set(course.aptitude.flatMap((t) => t.test!.covers))]).toEqual(UNITS.map((u) => u.id))
    expect(parseSheet('M2.T')).toEqual({ unit: 'M2', set: 'M2.T', sheet: 1 })
    expect(parseSheet('M.A1')?.set).toBe('M.A1')
    for (const bad of ['M2.T-01', 'M.A9', 'M2.1', 'M.A1-01']) expect(parseSheet(bad)).toBeNull()
  })

  it.each(tests.map((t) => [t.code, t] as const))('%s asks about every set it covers, without repeats', (_code, set) => {
    const ref = { unit: set.unit, set: set.code, sheet: 1 }
    const asked = SIDES.flatMap((side) => problemsFor(ref, side).map((problem, i) => ({ problem, source: sourceOf(ref, side, i) })))
    const covered = UNITS.filter((u) => set.test!.covers.includes(u.id)).flatMap((u) => u.sets).filter((s) => !s.test)
    const missing = covered.map((s) => s.code).filter((code) => !asked.some((a) => a.source === code))
    expect(missing).toEqual(set.code === 'M.A6' ? ['M10.1'] : [])
    expect(new Set(asked.map((a) => JSON.stringify(a.problem))).size).toBe(asked.length)
    for (const { problem, source } of asked) expect(sides(find(source)).flat()).toContainEqual(problem)
  })

  it('shows every built unit on the path, in order', () => {
    const path = PATH.flatMap((stage) => stage.units)
    expect(path.map((u) => u.id)).toEqual(path.map((_, i) => `M${i}`))
    for (const unit of UNITS) expect(path.find((u) => u.id === unit.id)?.name).toBe(unit.name)
  })

  it('places a student comfortably before the edge of what they know', () => {
    const order = ['M1.1', 'M1.2', 'M1.3', 'M1.4', 'M1.5', 'M2.1', 'M2.2']
    const start = (missed: string[]) => place(course, order, missed).start?.set
    expect(start(['M1.4', 'M1.5', 'M2.1', 'M2.2'])).toBe('M1.3')
    expect(start(order)).toBe('M1.1')
    expect(start(['M1.2'])).toBe('M1.2')
    expect(start(['M1.1', 'M2.1'])).toBe('M2.1')
    expect(start([])).toBe('M3.1')
    expect(place(course, ['M10.1'], []).start).toBeNull()
  })

  it('ends at the first check and remembers what was missed', () => {
    const done = finishCheck({ ...newWork(3), phase: 'check', wrong: ['p1-1'], ms: 1 }, 10, '2026-12-28T00:00:00Z', ['M1.2'])
    expect(done).toMatchObject({ phase: 'done', history: [{ right: 9, total: 10, missed: ['M1.2'] }] })
  })
})

describe('page', () => {
  it('keeps every answer box on the page and apart from the others', () => {
    for (const set of everySet) {
      const list = refs(set)
      for (const ref of [list[0]!, list.at(-1)!]) {
        for (const side of SIDES) {
          const boxes = layout(ref, side).flatMap((cell) => cell.boxes)
          boxes.forEach((box, i) => {
            expect(box.x).toBeGreaterThan(5)
            expect(box.x + box.w).toBeLessThan(PAGE.width - 5)
            expect(box.y + box.h).toBeLessThan(PAGE.height - 5)
            expect(Math.min(box.w, box.h)).toBeGreaterThanOrEqual(set.test ? 14 : 16)
            for (const other of boxes.slice(i + 1)) {
              expect(box.x + box.w <= other.x || other.x + other.w <= box.x || box.y + box.h <= other.y || other.y + other.h <= box.y).toBe(true)
            }
          })
        }
      }
    }
  })

  it('has an answer key for every page', () => {
    for (const set of everySet) for (const ref of refs(set)) for (const side of SIDES) {
      const shown = (drawPage(ref, side, { filled: true }).match(/class="digits key"/g) ?? []).length
      expect(shown, `${set.code}-${ref.sheet} ${side}`).toBeGreaterThanOrEqual(layout(ref, side).flatMap((c) => c.boxes).length)
    }
  })

  it('shows answers only on the key', () => {
    const ref: SheetRef = { unit: 'M3', set: 'M3.5', sheet: 3 }
    expect(drawPage(ref, 'p1')).not.toContain('class="digits key"')
    expect(drawPage(ref, 'p1', { filled: true }).match(/class="digits key"/g)).toHaveLength(10)
    expect(pageCode(ref, 'p1')).toBe('W10MATH/6/M3.5-03p1')
  })
})

describe('ink', () => {
  const line: Stroke = { color: '#000', points: [100, 100, 200, 100] }
  const dot: Stroke = { color: '#000', points: [500, 500] }

  it('rubs out only the strokes it touches', () => {
    expect(erase([line, dot], 15, 11)).toEqual([dot])
    const strokes = [line, dot]
    expect(erase(strokes, 90, 90)).toBe(strokes)
  })

  it('knows which boxes have writing', () => {
    expect(hasInk([line], { x: 18, y: 8, w: 10, h: 10 })).toBe(true)
    expect(hasInk([line], { x: 30, y: 8, w: 10, h: 10 })).toBe(false)
  })

  it('draws dots and lines', () => {
    expect(strokePath(dot)).toBe('M50 50h0.01')
    expect(strokePath(line)).toBe('M10 10L20 10')
  })
})

describe('checking', () => {
  it('keeps the first score through corrections', () => {
    const ref: SheetRef = { unit: 'M3', set: 'M3.5', sheet: 3 }
    const total = totalQuestions({ layout }, ref)
    expect(total).toBe(20)
    const fixing = finishCheck({ ...newWork(3), phase: 'check', wrong: ['p1-1', 'p2-2'], ms: 60_000 }, total)
    expect(fixing).toMatchObject({ phase: 'fix', first: { right: 18, total: 20 }, history: [] })
    const done = finishCheck({ ...fixing, phase: 'check', wrong: [], ms: 80_000 }, total, '2026-12-28T00:00:00Z')
    expect(done).toMatchObject({ phase: 'done', history: [{ right: 18, total: 20, ms: 80_000 }] })
  })

  it('needs both speed and accuracy to move on', () => {
    const at = (right: number, minutes: number) => advise({ right, total: 20, ms: minutes * 60_000 }, [1, 2])
    expect(at(20, 1)).toBe('next')
    expect(at(18, 0.5)).toBe('next')
    expect(at(20, 1.5)).toBe('choose')
    expect(at(17, 0.5)).toBe('choose')
    expect(at(20, 2)).toBe('again')
    expect(at(15, 0.5)).toBe('again')
  })

  it('ignores speed where there is no target time', () => {
    const at = (right: number) => advise({ right, total: 20, ms: 3_600_000 }, null)
    expect([at(18), at(17), at(15)]).toEqual(['next', 'choose', 'again'])
  })
})
