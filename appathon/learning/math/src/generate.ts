import { SIDES, type SheetRef, type Side } from '../../sheets/course.ts'
import { Bag, range, seeded, shuffle } from '../../sheets/deal.ts'
import { course, setOf, type ColumnSpec, type LongSpec, type MathSet, type Op } from './program.ts'
import { besideExample } from './shape.ts'

/** Bump when any printed problem would change, so old answer keys stay traceable. */
export const GENERATOR_VERSION = 6

export type Problem =
  | { kind: 'sum'; op: Op; a: number; b: number }
  | { kind: 'run'; numbers: number[]; blanks: number[] }
  /** Written one above the other. `carry` leaves small spaces for carried digits. */
  | { kind: 'column'; op: '+' | '-' | '×'; a: number; b: number; carry: boolean }
  | { kind: 'long'; a: number; b: number }
  /** On one line, with a remainder. */
  | { kind: 'leftover'; a: number; b: number }

export function answers(problem: Problem): number[] {
  if (problem.kind === 'run') return problem.blanks.map((i) => problem.numbers[i]!)
  const { a, b } = problem
  if (problem.kind === 'long' || problem.kind === 'leftover') return a % b || problem.kind === 'leftover' ? [Math.floor(a / b), a % b] : [a / b]
  return [solve(problem.op, a, b)]
}

const solve = (op: Op, a: number, b: number) => ({ '+': a + b, '-': a - b, '×': a * b, '÷': a / b })[op]

const digits = (n: number) => [...String(n)].reverse().map(Number)

/** How often a column sum carries or borrows. Multiplying counts the bottom ones digit only. */
export function countCarries(op: '+' | '-' | '×', a: number, b: number): number {
  const top = digits(a)
  const bottom = digits(b)
  let carry = 0
  let count = 0
  top.forEach((digit, i) => {
    const other = op === '×' ? bottom[0]! : bottom[i] ?? 0
    const value = op === '-' ? digit - other - carry : op === '×' ? digit * other + carry : digit + other + carry
    carry = op === '-' ? Number(value < 0) : Math.floor(value / 10)
    // The last carry is simply written down.
    if (carry && (op === '-' || i < top.length - 1)) count++
  })
  return count
}

const inside = (n: number, range?: [number, number]) => !range || (n >= range[0] && n <= range[1])

function fitsColumn(spec: ColumnSpec, a: number, b: number): boolean {
  const answer = solve(spec.op, a, b)
  if (answer <= 0 || !inside(answer, spec.answer) || !inside(countCarries(spec.op, a, b), spec.carries)) return false
  if (spec.tens && b % 10) return false
  if (spec.op === '×' && !spec.tens && b > 9 && b % 10 < 2) return false
  return !spec.acrossZero || (digits(a)[1] === 0 && digits(a)[0]! < digits(b)[0]!)
}

function fitsLong(spec: LongSpec, a: number, b: number): boolean {
  const q = Math.floor(a / b)
  if (a % b > 0 !== spec.remainder || q < 2) return false
  if (spec.tens) return b % 10 === 0 && q < 10
  if (b > 9) return b % 10 !== 0 && q > 9
  if (q < 10) return false
  if (Boolean(spec.clean) !== digits(a).every((d) => d % b === 0)) return false
  return Boolean(spec.zero) === digits(q).includes(0)
}

/** Draws from the specs in turn. A sum comes back only when a small spec has run dry. */
function draw<S extends { a: [number, number]; b: [number, number] }>(specs: S[], fits: (spec: S, a: number, b: number) => boolean, random: () => number) {
  const used = new Set<string>()
  const between = ([lo, hi]: [number, number]) => lo + Math.floor(random() * (hi - lo + 1))
  let turn = 0
  return (count: number): Array<{ spec: S; a: number; b: number }> => {
    const side = new Map<string, { spec: S; a: number; b: number }>()
    while (side.size < count) {
      const spec = specs[turn++ % specs.length]!
      for (let tries = 0; ; tries++) {
        if (tries > 20_000) throw new Error('No sum fits this set')
        const a = between(spec.a)
        const b = between(spec.b)
        const key = `${a},${b}`
        if (!fits(spec, a, b) || side.has(key) || (used.has(key) && tries < 4000)) continue
        used.add(key)
        side.set(key, { spec, a, b })
        break
      }
    }
    return shuffle([...side.values()], random)
  }
}

/** Mixes new material with review: 60% new whenever the set extends an earlier one. */
class Dealer<T> {
  private readonly fresh: Bag<T>
  private readonly review: Bag<T>
  private readonly sizes: [number, number]
  constructor(items: T[], isNew: (item: T) => boolean, private readonly random: () => number) {
    const fresh = items.filter(isNew)
    const review = items.filter((item) => !isNew(item))
    this.fresh = new Bag(fresh, random)
    this.review = new Bag(review, random)
    this.sizes = [fresh.length, review.length]
  }

  deal(count: number): T[] {
    const [fresh, review] = this.sizes
    const newCount = Math.min(fresh, Math.max(Math.ceil(count * 0.6), count - review))
    return shuffle([...this.fresh.take(newCount), ...this.review.take(count - newCount)], this.random)
  }
}

/** How far the in-order sides have climbed: from what is known up to the set's limit. */
function climb(side: number, inOrder: number, from: number, to: number): number {
  if (inOrder <= 1) return to
  return Math.round(from * (to / from) ** (side / (inOrder - 1)))
}

/** Times or divided to 1 or 10: right answers that say little about knowing the table. */
const isGiveaway = (p: Problem) => p.kind === 'sum' && (p.op === '×' || p.op === '÷') && [1, 10].includes(p.op === '×' ? p.a : p.a / p.b)

function build(set: MathSet): Problem[][] {
  const { rule, perSide } = set
  const totalSides = set.sheets * 2
  const inOrder = Math.min(Math.ceil(totalSides * 0.4), 6)
  const random = seeded(`${set.code}-v${GENERATOR_VERSION}`)
  const sides = range(0, totalSides - 1)

  if (rule.kind === 'test') {
    const used = new Set<string>()
    return rule.pages.map((codes) => codes.map((code) => {
      const source = built(allSets.get(code)!)
      // The last third of a set is where its hardest numbers are.
      const hardest = source.slice(Math.floor((source.length * 2) / 3)).flat()
      const telling = hardest.filter((p) => !isGiveaway(p))
      const pool = telling.length ? telling : hardest
      const problem = shuffle(pool, random).find((p) => !used.has(JSON.stringify(p)))!
      used.add(JSON.stringify(problem))
      return problem
    }))
  }

  if (rule.kind === 'run') {
    const LENGTH = 5
    const starts = new Dealer(range(1, rule.max - LENGTH + 1), (s) => s + LENGTH - 1 > rule.prev, random)
    return sides.map((side) => {
      const span = perSide * LENGTH
      const base = Math.max(1, climb(side, inOrder, Math.max(rule.prev, span), rule.max) - span + 1)
      const picked = side < inOrder ? range(0, perSide - 1).map((row) => base + row * LENGTH) : starts.deal(perSide)
      const missing = side < totalSides / 2 ? rule.blanks[0] : rule.blanks[1]
      return picked.map((start) => {
        // Counting on comes first; finding numbers backwards comes with the shuffle.
        const open = side < inOrder ? range(1, LENGTH - 1) : range(0, LENGTH - 1)
        return { kind: 'run', numbers: range(start, start + LENGTH - 1), blanks: shuffle(open, random).slice(0, missing).sort((x, y) => x - y) }
      })
    })
  }

  if (rule.kind === 'skip') {
    const starts = new Bag(rule.steps.flatMap((step) => range(1, 6).map((from) => ({ step, from }))), random)
    return sides.map((side) => {
      const picked = side < rule.steps.length
        ? [1, 6, 1, 6, 1, 6].map((from, i) => ({ step: rule.steps[(side + Math.floor(i / 2)) % rule.steps.length]!, from }))
        : starts.take(perSide)
      return picked.map(({ step, from }) => {
        const open = side < rule.steps.length ? range(2, 4) : range(0, 4)
        return { kind: 'run', numbers: range(from, from + 4).map((n) => n * step), blanks: shuffle(open, random).slice(0, side < totalSides / 2 ? 2 : 3).sort((x, y) => x - y) }
      })
    })
  }

  if (rule.kind === 'column') {
    const next = draw(rule.specs, fitsColumn, random)
    // Room for carried digits, unless this set never needs it.
    return sides.map(() => next(perSide).map(({ spec, a, b }) => ({ kind: 'column', op: spec.op, a, b, carry: spec.op !== '-' && (spec.tens || b < 10 || spec.op === '+') && spec.carries?.[1] !== 0 })))
  }

  if (rule.kind === 'long') {
    const next = draw(rule.specs, fitsLong, random)
    return sides.map(() => next(perSide).map(({ a, b }) => ({ kind: 'long', a, b })))
  }

  if (rule.kind === 'leftover') {
    const pool = range(...rule.b).flatMap((b) => range(1, 9).flatMap((q) => range(1, b - 1).map((r) => ({ kind: 'leftover' as const, a: q * b + r, b }))))
    const bag = new Bag<Problem>(pool, random)
    return sides.map(() => bag.take(perSide))
  }

  if (rule.kind === 'fixed') {
    const lowest = (b: number) => (rule.op === '-' ? b + 1 : 1)
    const sum = (n: number, b: number): Problem => ({ kind: 'sum', op: rule.op, a: rule.op === '÷' ? n * b : n, b })
    const pool = rule.sets.flatMap(({ b, max }) => range(lowest(b), max).map((n) => sum(n, b)))
    const dealer = new Dealer(pool, (p) => p.kind === 'sum' && p.a > rule.prev, random)
    const { b, max } = rule.sets[0]!
    const first = lowest(b)
    const start = Math.max(rule.prev, first + perSide - 1)
    // With little room to climb, more sides in order would only repeat the same page.
    const ordered = rule.sets.length > 1 ? 0 : Math.min(inOrder, 2 + Math.max(0, max - start))
    return sides.map((side) => {
      if (side >= ordered) return dealer.deal(perSide)
      const top = climb(side, ordered, start, max)
      const base = Math.max(first, top - perSide + 1)
      return range(base, base + perSide - 1).map((n) => sum(n, b))
    })
  }

  const pool: Problem[] = rule.op === '+'
    ? range(1, rule.max - 1).flatMap((a) => range(1, Math.min(rule.maxB, rule.max - a)).map((b) => ({ kind: 'sum' as const, op: rule.op, a, b })))
    : range(2, rule.max).flatMap((a) => range(1, Math.min(rule.maxB, a - 1)).map((b) => ({ kind: 'sum' as const, op: rule.op, a, b })))
  const size = (p: Problem) => (p.kind !== 'sum' ? 0 : p.op === '+' ? p.a + p.b : p.a)
  const dealer = new Dealer(pool, (p) => size(p) > rule.prev, random)
  return sides.map(() => dealer.deal(perSide))
}

const allSets = new Map(course.units.flatMap((u) => u.sets).map((s) => [s.code, s]))
const cache = new Map<MathSet, Problem[][]>()

function built(set: MathSet): Problem[][] {
  if (!cache.has(set)) {
    const [first, ...rest] = build(set)
    // The worked example takes some of the first side's room.
    cache.set(set, [set.example ? first!.slice(0, besideExample(first![0]!)) : first!, ...rest])
  }
  return cache.get(set)!
}

/** The set a test question was drawn from. */
export function sourceOf(ref: SheetRef, side: Side, index: number): string {
  const rule = setOf(ref)?.rule
  return rule?.kind === 'test' ? rule.pages[SIDES.indexOf(side)]![index]! : ref.set
}

/** The same sheet always has the same problems, on paper, on screen and in the answer key. */
export function problemsFor(ref: SheetRef, side: Side): Problem[] {
  const set = setOf(ref)
  if (!set) throw new Error(`No sheet ${ref.set}-${ref.sheet}`)
  return built(set)[(ref.sheet - 1) * 2 + SIDES.indexOf(side)]!
}
