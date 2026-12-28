import { describe, expect, it } from 'vitest'
import { SHEETS_PER_BLOCK, SHEETS_PER_LEVEL, SIDES, sheetId, type SheetRef } from '../../shared/sheets/course.ts'
import { PAGE } from '../../shared/sheets/frame.ts'
import { erase, hasInk, strokePath, type Stroke } from '../../shared/sheets/ink.ts'
import { advise, finishCheck, newWork, totalQuestions } from '../../shared/sheets/progress.ts'
import { answers, problemsFor, type Problem } from './generate.ts'
import { drawPage, layout, pageCode } from './page.ts'
import { LEVELS, blockOf, nextSheet, parseSheet, type Block } from './program.ts'

const blocks = LEVELS.flatMap((level) => level.blocks)
const refs = (block: Block): SheetRef[] => Array.from({ length: SHEETS_PER_BLOCK }, (_, i) => ({ level: block.level, sheet: block.first + i }))
const sides = (block: Block): Problem[][] => refs(block).flatMap((ref) => SIDES.map((side) => problemsFor(ref, side)))
const find = (level: number, sheet: number) => blockOf({ level, sheet })!
const sums = (problems: Problem[]) => problems.flatMap((p) => (p.kind === 'sum' ? [p] : []))

describe('program', () => {
  it('has 20 blocks of 10 sheets in every level', () => {
    for (const level of LEVELS) {
      expect(level.blocks.map((b) => b.first)).toEqual(Array.from({ length: 20 }, (_, i) => i * 10 + 1))
    }
    expect(blocks.length * SHEETS_PER_BLOCK).toBe(600)
  })

  it('walks from the first sheet to the last without a gap', () => {
    let ref: SheetRef | null = { level: 4, sheet: 1 }
    let count = 0
    while (ref) { count++; ref = nextSheet(ref) }
    expect(count).toBe(LEVELS.length * SHEETS_PER_LEVEL)
  })

  it('reads only real sheet ids', () => {
    expect(parseSheet('4-071')).toEqual({ level: 4, sheet: 71 })
    for (const bad of [null, '', '4-000', '4-201', '9-001', '4-71', '4-071a']) expect(parseSheet(bad)).toBeNull()
    expect(sheetId({ level: 5, sheet: 3 })).toBe('5-003')
  })
})

describe('problems', () => {
  it.each(blocks.map((b) => [`${b.level}-${b.first} ${b.name}, ${b.detail}`, b] as const))('%s stays inside its limits', (_name, block) => {
    const { rule } = block
    for (const side of sides(block)) {
      expect(side).toHaveLength(block.perSide)
      expect(new Set(side.map((p) => JSON.stringify(p))).size).toBe(block.perSide)
      for (const p of side) {
        for (const n of answers(p)) expect(n).toBeGreaterThan(0)
        if (p.kind === 'run') {
          if (rule.kind !== 'run') throw new Error('wrong kind')
          expect(p.numbers).toEqual(p.numbers.map((_, i) => p.numbers[0]! + i))
          expect(p.numbers[0]).toBeGreaterThan(0)
          expect(p.numbers.at(-1)).toBeLessThanOrEqual(rule.max)
          expect(p.blanks.length).toBeGreaterThan(0)
          expect(p.blanks.length).toBeLessThan(p.numbers.length)
        } else if (rule.kind === 'fixed') {
          expect(p.op).toBe(rule.op)
          expect(rule.sets.some((s) => s.b === p.b && p.a <= s.max)).toBe(true)
        } else if (rule.kind === 'within') {
          expect(p.op).toBe(rule.op)
          expect(p.op === '+' ? p.a + p.b : p.a).toBeLessThanOrEqual(rule.max)
          expect(p.b).toBeLessThanOrEqual(rule.maxB)
        } else throw new Error('wrong kind')
      }
    }
  })

  it('keeps the added number fixed and counts up in order first', () => {
    const [first] = sides(find(4, 71))
    expect(sums(first!).map((p) => [p.a, p.b])).toEqual([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]])
  })

  it('reaches the limit of every block', () => {
    for (const block of blocks) {
      const all = sides(block).flat()
      const top = Math.max(...all.map((p) => (p.kind === 'run' ? p.numbers.at(-1)! : block.rule.kind === 'within' && p.op === '+' ? p.a + p.b : p.a)))
      const limit = block.rule.kind === 'fixed' ? Math.max(...block.rule.sets.map((s) => s.max)) : block.rule.max
      expect(top, `${block.level}-${block.first}`).toBe(limit)
    }
  })

  it('gives most of a shuffled side to the new, larger numbers', () => {
    const side = sums(sides(find(4, 81))[12]!)
    expect(side.filter((p) => p.a > 12).length).toBeGreaterThanOrEqual(4)
  })

  // Printed pages and stored grades depend on this. Bump GENERATOR_VERSION before changing it.
  it('never changes a published sheet', () => {
    const page = (level: number, sheet: number) => sums(problemsFor({ level, sheet }, 'b')).map((p) => `${p.a}${p.op}${p.b}`).join(' ')
    expect([page(4, 80), page(5, 200), page(6, 200)]).toMatchSnapshot()
  })
})

describe('page', () => {
  it('keeps every answer box on the page and apart from the others', () => {
    for (const block of blocks) {
      for (const ref of [refs(block)[0]!, refs(block)[9]!]) {
        for (const side of SIDES) {
          const boxes = layout(ref, side).flatMap((cell) => cell.boxes)
          boxes.forEach((box, i) => {
            expect(box.x).toBeGreaterThan(5)
            expect(box.x + box.w).toBeLessThan(PAGE.width - 5)
            expect(box.y + box.h).toBeLessThan(PAGE.height - 5)
            expect(Math.min(box.w, box.h)).toBeGreaterThanOrEqual(14)
            for (const other of boxes.slice(i + 1)) {
              expect(box.x + box.w <= other.x || other.x + other.w <= box.x || box.y + box.h <= other.y || other.y + other.h <= box.y).toBe(true)
            }
          })
        }
      }
    }
  })

  it('shows answers only on the key', () => {
    const ref = { level: 5, sheet: 60 }
    expect(drawPage(ref, 'a')).not.toContain('class="digits key"')
    expect(drawPage(ref, 'a', { filled: true }).match(/class="digits key"/g)).toHaveLength(10)
    expect(pageCode(ref, 'a')).toBe('W10MATH/1/5-060a')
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
    const ref = { level: 5, sheet: 60 }
    const total = totalQuestions({ layout }, ref)
    expect(total).toBe(20)
    const fixing = finishCheck({ ...newWork(1), phase: 'check', wrong: ['a1', 'b2'], ms: 60_000 }, total)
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
