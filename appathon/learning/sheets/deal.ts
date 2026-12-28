/** Seeded shuffling, so a sheet is the same every time it is opened or printed. */

export function seeded(text: string): () => number {
  let h = 2166136261
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** Deals every item once before any repeats, so practice covers the whole set. */
export class Bag<T> {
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

export const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
