import { SHEETS_PER_BLOCK, blockOf, type Block, type Op, type SheetRef } from './program.ts'

/** Bump when any printed problem would change, so old answer keys stay traceable. */
export const GENERATOR_VERSION = 1

export type Problem =
  | { kind: 'sum'; op: Op; a: number; b: number }
  | { kind: 'run'; numbers: number[]; blanks: number[] }

export type Side = 'a' | 'b'
export const SIDES: Side[] = ['a', 'b']

export function answers(problem: Problem): number[] {
  if (problem.kind === 'run') return problem.blanks.map((i) => problem.numbers[i]!)
  return [problem.op === '+' ? problem.a + problem.b : problem.a - problem.b]
}

const SIDES_PER_BLOCK = SHEETS_PER_BLOCK * 2
/** Sides that count upward in order before the block starts shuffling. */
const IN_ORDER = 8

function seeded(text: string): () => number {
  let h = 2166136261
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** Deals every item once before any repeats, so practice covers the whole set. */
class Bag<T> {
  private queue: T[] = []
  constructor(private readonly items: T[], private readonly random: () => number) {}

  take(count: number): T[] {
    const out = new Set<T>()
    const target = Math.min(count, this.items.length)
    const skipped: T[] = []
    while (out.size < target) {
      if (!this.queue.length) this.queue = shuffle(this.items, this.random)
      const item = this.queue.pop()!
      if (out.has(item)) skipped.push(item)
      else out.add(item)
    }
    this.queue.push(...skipped)
    return [...out]
  }
}

/** Mixes new material with review: 60% new whenever the block extends an earlier one. */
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

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)

/** How far the in-order sides have climbed: from what is known up to the block's limit. */
function climb(side: number, from: number, to: number): number {
  return Math.round(from * (to / from) ** (side / (IN_ORDER - 1)))
}

function build(block: Block): Problem[][] {
  const { rule, perSide } = block
  const random = seeded(`${block.level}-${block.first}-v${GENERATOR_VERSION}`)
  const sides = range(0, SIDES_PER_BLOCK - 1)

  if (rule.kind === 'run') {
    const LENGTH = 5
    const starts = new Dealer(range(1, rule.max - LENGTH + 1), (s) => s + LENGTH - 1 > rule.prev, random)
    return sides.map((side) => {
      const span = perSide * LENGTH
      const base = Math.max(1, climb(side, Math.max(rule.prev, span), rule.max) - span + 1)
      const picked = side < IN_ORDER ? range(0, perSide - 1).map((row) => base + row * LENGTH) : starts.deal(perSide)
      const missing = side < SIDES_PER_BLOCK / 2 ? rule.blanks[0] : rule.blanks[1]
      return picked.map((start) => {
        // Counting on comes first; finding numbers backwards comes with the shuffle.
        const open = side < IN_ORDER ? range(1, LENGTH - 1) : range(0, LENGTH - 1)
        return { kind: 'run', numbers: range(start, start + LENGTH - 1), blanks: shuffle(open, random).slice(0, missing).sort((x, y) => x - y) }
      })
    })
  }

  if (rule.kind === 'fixed') {
    const lowest = (b: number) => (rule.op === '+' ? 1 : b + 1)
    const pool: Problem[] = rule.sets.flatMap(({ b, max }) => range(lowest(b), max).map((a) => ({ kind: 'sum' as const, op: rule.op, a, b })))
    const dealer = new Dealer(pool, (p) => p.kind === 'sum' && p.a > rule.prev, random)
    const [only] = rule.sets
    return sides.map((side) => {
      if (rule.sets.length > 1 || side >= IN_ORDER) return dealer.deal(perSide)
      const { b, max } = only!
      const first = lowest(b)
      const top = climb(side, Math.max(rule.prev, first + perSide - 1), max)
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

const cache = new Map<Block, Problem[][]>()

/** The same sheet always has the same problems, on paper, on screen and in the answer key. */
export function problemsFor(ref: SheetRef, side: Side): Problem[] {
  const block = blockOf(ref)
  if (!block) throw new Error(`No sheet ${ref.level}-${ref.sheet}`)
  if (!cache.has(block)) cache.set(block, build(block))
  return cache.get(block)![(ref.sheet - block.first) * 2 + SIDES.indexOf(side)]!
}
