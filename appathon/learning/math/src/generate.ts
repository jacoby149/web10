import { SIDES, type SheetRef, type Side } from '../../sheets/course.ts'
import { Bag, range, seeded, shuffle } from '../../sheets/deal.ts'
import { course, setOf, type MathSet, type Op } from './program.ts'

/** Bump when any printed problem would change, so old answer keys stay traceable. */
export const GENERATOR_VERSION = 5

export type Problem =
  | { kind: 'sum'; op: Op; a: number; b: number }
  | { kind: 'run'; numbers: number[]; blanks: number[] }

export function answers(problem: Problem): number[] {
  if (problem.kind === 'run') return problem.blanks.map((i) => problem.numbers[i]!)
  return [problem.op === '+' ? problem.a + problem.b : problem.a - problem.b]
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
      const pool = source.slice(Math.floor((source.length * 2) / 3)).flat()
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

  if (rule.kind === 'fixed') {
    const lowest = (b: number) => (rule.op === '+' ? 1 : b + 1)
    const pool: Problem[] = rule.sets.flatMap(({ b, max }) => range(lowest(b), max).map((a) => ({ kind: 'sum' as const, op: rule.op, a, b })))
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
      return range(base, base + perSide - 1).map((a) => ({ kind: 'sum', op: rule.op, a, b }))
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
  if (!cache.has(set)) cache.set(set, build(set))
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
