import { SHEETS_PER_BLOCK, SIDES, type SheetRef, type Side } from '../../shared/sheets/course.ts'
import { Bag, range, seeded, shuffle } from '../../shared/sheets/deal.ts'
import { ALPHABET } from './letters.ts'
import { LETTER_WORDS, blockOf, type Block } from './program.ts'

/** Bump when any printed page would change. */
export const GENERATOR_VERSION = 1

export type Item =
  /** One letter: very large with its pen strokes numbered, or a row of three. */
  | { kind: 'letter'; letter: string; word: string; big: boolean }
  /** A whole word with some of its letters left to trace. */
  | { kind: 'word'; word: string; trace: number[]; parts: boolean }
  /** Letters in alphabet order with some left to trace. */
  | { kind: 'run'; letters: string; trace: number[] }
  | { kind: 'sentence'; text: string; trace: string[]; picture: string }

const SIDES_PER_BLOCK = SHEETS_PER_BLOCK * 2
const ROWS = 4

const places = (word: string, letter: string) => [...word].flatMap((l, i) => (l === letter ? [i] : []))
/** The place where a letter makes the sound being taught: the start, except for x. */
const soundPlace = (word: string, letter: string) => (letter === 'x' ? word.length - 1 : 0)
const wholeWord = (word: string, parts = false): Item => ({ kind: 'word', word, trace: range(0, word.length - 1), parts })
const cycle = <T>(items: T[], count: number) => range(0, count - 1).map((i) => items[i % items.length]!)

function build({ rule, level, first }: Block): Item[][] {
  const random = seeded(`reading-${level}-${first}-v${GENERATOR_VERSION}`)

  if (rule.kind === 'letters') {
    const pairs = (letters: string) => [...letters].flatMap((letter) => LETTER_WORDS[letter]!.map((word) => ({ letter, word })))
    const sound = ({ letter, word }: { letter: string; word: string }): Item => ({ kind: 'word', word, trace: [soundPlace(word, letter)], parts: false })
    const sides = [...rule.letters].flatMap((letter, i) => {
      const words = LETTER_WORDS[letter]!
      const before = pairs(rule.known + rule.letters.slice(0, i))
      const own: Item[] = words.map((word) => ({ kind: 'word', word, trace: places(word, letter), parts: false }))
      const mixed = before.length ? new Bag(before, random).take(ROWS - 2).map(sound) : own
      return [
        words.slice(0, 2).map((word): Item => ({ kind: 'letter', letter, word, big: true })),
        cycle(words, ROWS).map((word): Item => ({ kind: 'letter', letter, word, big: false })),
        cycle(own, ROWS),
        shuffle(cycle([...own.slice(0, 2), ...mixed], ROWS), random),
      ]
    })
    const bag = new Bag(pairs(rule.known + rule.letters), random)
    while (sides.length < SIDES_PER_BLOCK) sides.push(bag.take(ROWS).map(sound))
    return sides
  }

  if (rule.kind === 'sounds') {
    const sides = rule.sets.flatMap((set) => {
      // Join the parts, then supply the ending, then the start, then the whole word.
      const ending = (word: string): Item => ({ kind: 'word', word, trace: [1, 2], parts: false })
      const start = (word: string): Item => ({ kind: 'word', word, trace: [0], parts: false })
      const middle = (word: string): Item => ({ kind: 'word', word, trace: [1], parts: false })
      return new Set(set.map((word) => word[0]! + word[2]!)).size === 1
        ? [set.map((w) => wholeWord(w, true)), shuffle(set, random).map(middle), shuffle(set, random).map((w) => wholeWord(w))]
        : [set.map((w) => wholeWord(w, true)), set.map(ending), shuffle(set, random).map(start), shuffle(set, random).map((w) => wholeWord(w))]
    })
    const fresh = [...new Set(rule.sets.flat())]
    const freshBag = new Bag(fresh, random)
    const reviewBag = new Bag(rule.review.filter((word) => !fresh.includes(word)), random)
    while (sides.length < SIDES_PER_BLOCK) {
      const reviewCount = !fresh.length ? ROWS : rule.review.length ? 1 : 0
      const words = shuffle([...freshBag.take(ROWS - reviewCount), ...reviewBag.take(reviewCount)], random)
      sides.push(words.map((word) => wholeWord(word)))
    }
    return sides
  }

  if (rule.kind === 'alphabet') {
    const rows = [0, 5, 10, 15, 20].map((from) => ALPHABET.slice(from, from === 20 ? 26 : from + 5))
    return range(0, SIDES_PER_BLOCK - 1).map((side) => rows.map((letters): Item => {
      const count = side < 4 ? 2 : side < 8 ? 3 : side < 14 ? 4 : letters.length
      return { kind: 'run', letters, trace: shuffle(range(0, letters.length - 1), random).slice(0, count).sort((a, b) => a - b) }
    }))
  }

  if (rule.kind === 'stories') {
    return rule.stories.flatMap((story) => [0, 1].map((time) =>
      story.map(({ text, trace, picture }): Item => ({ kind: 'sentence', text, trace: [trace[time]!], picture }))))
  }

  const pass = (time: number, lines = rule.lines) => lines.map(({ text, trace, picture }): Item =>
    ({ kind: 'sentence', text, trace: time < 2 ? [trace[time]!] : inOrder(text, trace), picture }))
  const deck = [...pass(0), ...pass(1), ...pass(2, shuffle(rule.lines, random))]
  return range(0, SIDES_PER_BLOCK - 1).map((side) => deck.slice(side * 3, side * 3 + 3))
}

const inOrder = (text: string, words: string[]) => [...words].sort((a, b) => text.lastIndexOf(a) - text.lastIndexOf(b))

const cache = new Map<Block, Item[][]>()

/** The same sheet always has the same questions, on paper and on screen. */
export function itemsFor(ref: SheetRef, side: Side): Item[] {
  const block = blockOf(ref)
  if (!block) throw new Error(`No sheet ${ref.level}-${ref.sheet}`)
  if (!cache.has(block)) cache.set(block, build(block))
  return cache.get(block)![(ref.sheet - block.first) * 2 + SIDES.indexOf(side)]!
}

/** What the student should end up saying. Letter sounds need a person: devices say letter names. */
export function spoken(item: Item): string {
  if (item.kind === 'run') return [...item.letters].join(', ')
  return item.kind === 'sentence' ? item.text : item.word
}
