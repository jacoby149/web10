import { SIDES, type SheetRef, type Side } from '../../sheets/course.ts'
import { Bag, range, seeded, shuffle } from '../../sheets/deal.ts'
import { ALPHABET } from './letters.ts'
import { PICTURES } from './pictures.ts'
import { LETTER_WORDS, course, setOf, type ReadingSet } from './program.ts'

/** Bump when any printed page would change. */
export const GENERATOR_VERSION = 6

/** `blank` items are for tests: the letters to write are left out instead of shown in gray. */
export type Item =
  /** One letter: very large with its pen strokes numbered, or a row of three. */
  | { kind: 'letter'; letter: string; word: string; big: boolean }
  /** A whole word with some of its letters left to trace. */
  | { kind: 'word'; word: string; trace: number[]; parts: boolean; blank?: true }
  /** Letters in alphabet order with some left to trace. */
  | { kind: 'run'; letters: string; trace: number[]; blank?: true }
  | { kind: 'sentence'; text: string; trace: string[]; picture: string; blank?: true }

const ROWS = 4

const places = (word: string, letter: string) => [...word].flatMap((l, i) => (l === letter ? [i] : []))
/** The place where a letter makes the sound being taught: the start, except for x. */
const soundPlace = (word: string, letter: string) => (letter === 'x' ? word.length - 1 : 0)
const wholeWord = (word: string, parts = false): Item => ({ kind: 'word', word, trace: range(0, word.length - 1), parts })
const cycle = <T>(items: T[], count: number) => range(0, count - 1).map((i) => items[i % items.length]!)

function build(set: ReadingSet): Item[][] {
  const { rule, sheets } = set
  const totalSides = sheets * 2
  const random = seeded(`reading-${set.code}-v${GENERATOR_VERSION}`)

  if (rule.kind === 'test') return buildTest(rule.pages, set.code)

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
    // Dealt by letter, not by word, so the review reaches every letter.
    const bag = new Bag([...rule.known + rule.letters], random)
    while (sides.length < totalSides) sides.push(bag.take(ROWS).map((letter) => sound({ letter, word: shuffle(LETTER_WORDS[letter]!, random)[0]! })))
    return sides.slice(0, totalSides)
  }

  if (rule.kind === 'sounds') {
    const fresh = [...new Set(rule.sets.flat())]
    const freshBag = new Bag(fresh, random)
    const reviewBag = new Bag(rule.review.filter((word) => !fresh.includes(word)), random)
    // Walk through each pattern gently first (join, ending, start), then fill remaining sides with mixed practice.
    const intro = rule.sets.flatMap((subset) => {
      const ending = (word: string): Item => ({ kind: 'word', word, trace: [1, 2], parts: false })
      const start = (word: string): Item => ({ kind: 'word', word, trace: [0], parts: false })
      const middle = (word: string): Item => ({ kind: 'word', word, trace: [1], parts: false })
      return new Set(subset.map((word) => word[0]! + word[2]!)).size === 1
        ? [subset.map((w) => wholeWord(w, true)), shuffle(subset, random).map(middle)]
        : [subset.map((w) => wholeWord(w, true)), subset.map(ending), shuffle(subset, random).map(start)]
    })
    const sides = intro.slice(0, totalSides)
    while (sides.length < totalSides) {
      const reviewCount = !fresh.length ? ROWS : rule.review.length ? 1 + (sides.length % 2) : 0
      const words = shuffle([...freshBag.take(ROWS - reviewCount), ...reviewBag.take(reviewCount)], random)
      sides.push(words.map((word) => wholeWord(word)))
    }
    return sides
  }

  if (rule.kind === 'alphabet') {
    const rows = [0, 5, 10, 15, 20].map((from) => ALPHABET.slice(from, from === 20 ? 26 : from + 5))
    return range(0, totalSides - 1).map((side) => rows.map((letters): Item => {
      const count = side < 3 ? 2 : side < 6 ? 3 : side < 10 ? 4 : letters.length
      return { kind: 'run', letters, trace: shuffle(range(0, letters.length - 1), random).slice(0, count).sort((a, b) => a - b) }
    }))
  }

  if (rule.kind === 'stories') {
    return rule.stories.slice(0, sheets).flatMap((story) => [0, 1].map((time) =>
      story.map(({ text, trace, picture }): Item => ({ kind: 'sentence', text, trace: [trace[time]!], picture }))))
  }

  const pass = (time: number, lines = rule.lines) => lines.map(({ text, trace, picture }): Item =>
    ({ kind: 'sentence', text, trace: time < 2 ? [trace[time]!] : inOrder(text, trace), picture }))
  const deck = [...pass(0), ...pass(1), ...pass(2, shuffle(rule.lines, random)), ...pass(2, shuffle(rule.lines, random))]
  return range(0, totalSides - 1).map((side) => deck.slice(side * 3, side * 3 + 3))
}

const allSets = new Map(course.units.flatMap((u) => u.sets).map((s) => [s.code, s]))

/** Pictures that could fairly be called something else when nobody says the word. */
const UNCLEAR = new Set(['bun', 'jug', 'hug', 'mug', 'kid', 'man', 'men', 'rat', 'can', 'win', 'nap', 'dig', 'hit', 'fog'])

function buildTest(pages: string[][], code: string): Item[][] {
  const used = new Set<string>()
  const pools = new Map<string, Item[]>()
  const pool = (source: string): Item[] => {
    const { rule } = allSets.get(source)!
    const random = seeded(`reading-${code}-${source}-v${GENERATOR_VERSION}`)
    if (rule.kind === 'letters') {
      return shuffle([...rule.letters], random).map((letter) => {
        const word = [...LETTER_WORDS[letter]!].sort((a, b) => a.length - b.length)[0]!
        return { kind: 'word', word, trace: [soundPlace(word, letter)], parts: false, blank: true }
      })
    }
    if (rule.kind === 'sounds') {
      const words = rule.sets.length ? rule.sets.flat() : rule.review
      return shuffle([...new Set(words)].filter((word) => PICTURES[word]), random)
        .map((word) => ({ kind: 'word', word, trace: range(0, word.length - 1), parts: false, blank: true }))
    }
    if (rule.kind === 'alphabet') {
      return shuffle(['abcde', 'fghij', 'klmno', 'pqrst', 'uvwxyz'], random)
        .map((letters) => ({ kind: 'run', letters, trace: [1, 2, 4], blank: true }))
    }
    // Only lines whose picture clearly shows the missing word, and that do not print it elsewhere.
    const lines = rule.kind === 'lines' ? rule.lines : rule.kind === 'stories' ? rule.stories.flat() : []
    return shuffle(lines.filter((l) => l.picture === l.trace[0] && l.text.split(l.trace[0]).length === 2 && !UNCLEAR.has(l.picture)), random)
      .map((l) => ({ kind: 'sentence', text: l.text, trace: [l.trace[0]], picture: l.picture, blank: true }))
  }
  return pages.map((codes) => codes.map((source) => {
    if (!pools.has(source)) pools.set(source, pool(source))
    const key = (item: Item) => (item.kind === 'sentence' ? item.trace[0]! : JSON.stringify(item))
    const item = pools.get(source)!.find((candidate) => !used.has(key(candidate)))!
    used.add(key(item))
    return item
  }))
}

/** The set a test question was drawn from. */
export function sourceOf(ref: SheetRef, side: Side, index: number): string {
  const rule = setOf(ref)?.rule
  return rule?.kind === 'test' ? rule.pages[SIDES.indexOf(side)]![index]! : ref.set
}

const inOrder = (text: string, words: string[]) => [...words].sort((a, b) => text.lastIndexOf(a) - text.lastIndexOf(b))

const cache = new Map<ReadingSet, Item[][]>()

/** The same sheet always has the same questions, on paper and on screen. */
export function itemsFor(ref: SheetRef, side: Side): Item[] {
  const set = setOf(ref)
  if (!set) throw new Error(`No sheet ${ref.set}-${ref.sheet}`)
  if (!cache.has(set)) cache.set(set, build(set))
  return cache.get(set)![(ref.sheet - 1) * 2 + SIDES.indexOf(side)]!
}

/** What the student should end up saying. Letter sounds need a person: devices say letter names. */
export function spoken(item: Item): string {
  if (item.kind === 'run') return [...item.letters].join(', ')
  return item.kind === 'sentence' ? item.text : item.word
}
