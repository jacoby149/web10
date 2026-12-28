import { describe, expect, it } from 'vitest'
import { SHEETS_PER_BLOCK, SIDES, type SheetRef } from '../../shared/sheets/course.ts'
import { PAGE } from '../../shared/sheets/frame.ts'
import type { Stroke } from '../../shared/sheets/ink.ts'
import { itemsFor, type Item } from './generate.ts'
import { ALPHABET, LINES, sample, wordWidth } from './letters.ts'
import { drawPage, layout, pageCode, traced, type Cell } from './page.ts'
import { PICTURES } from './pictures.ts'
import { LETTER_WORDS, LEVELS, type Block } from './program.ts'

const blocks = LEVELS[0]!.blocks
const refs = (block: Block): SheetRef[] => Array.from({ length: SHEETS_PER_BLOCK }, (_, i) => ({ level: 3, sheet: block.first + i }))
const sides = (block: Block): Item[][] => refs(block).flatMap((ref) => SIDES.map((side) => itemsFor(ref, side)))
const everyCell = () => blocks.flatMap((b) => refs(b).flatMap((ref) => SIDES.flatMap((side) => layout(ref, side))))
const tracedLetters = (item: Item): string[] =>
  item.kind === 'letter' ? [item.letter]
  : item.kind === 'word' ? item.trace.map((i) => item.word[i]!)
  : item.kind === 'run' ? item.trace.map((i) => item.letters[i]!)
  : [...item.trace.join('')]

/** A steady hand following every gray letter. */
const follow = (cell: Cell, keep = (_index: number) => true): Stroke[] =>
  cell.writing.flatMap(({ letters, traced: wanted }) => letters.flatMap((letter, i) => (wanted[i] && keep(i) ? letter.strokes : [])))
    .map((stroke) => ({ color: '#000', points: sample(stroke, 1).flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]) }))

describe('program', () => {
  it('follows the published sections: 7 letter, 8 sound, 1 review and 4 word blocks', () => {
    expect(blocks.map((b) => b.rule.kind)).toEqual([
      ...Array(7).fill('letters'), ...Array(8).fill('sounds'), 'alphabet', ...Array(3).fill('lines'), 'stories'])
    expect(blocks.map((b) => b.first)).toEqual(Array.from({ length: 20 }, (_, i) => i * 10 + 1))
    expect(blocks.every((b) => b.minutes === null)).toBe(true)
  })

  it('teaches each letter once', () => {
    const taught = blocks.flatMap((b) => (b.rule.kind === 'letters' ? [...b.rule.letters] : []))
    expect([...taught].sort().join('')).toBe(ALPHABET)
  })

  it('uses words that really have the letter sound where it is taught', () => {
    for (const [letter, words] of Object.entries(LETTER_WORDS)) {
      expect(words.length).toBeGreaterThanOrEqual(2)
      for (const word of words) {
        expect(letter === 'x' ? word.at(-1) : word[0], word).toBe(letter)
        expect(PICTURES[word], word).toBeTruthy()
      }
    }
  })
})

describe('sheets', () => {
  it.each(blocks.map((b) => [b.name, b] as const))('%s fills 20 sides without repeating a line on a side', (_name, block) => {
    const all = sides(block)
    expect(all).toHaveLength(20)
    for (const side of all) {
      expect(side.length).toBeGreaterThanOrEqual(2)
      for (const item of side) expect(tracedLetters(item).length).toBeGreaterThan(0)
      if (block.rule.kind !== 'letters') expect(new Set(side.map((i) => JSON.stringify(i))).size).toBe(side.length)
    }
  })

  it('never asks for a letter before it has been taught', () => {
    let known = ''
    for (const block of blocks) {
      if (block.rule.kind !== 'letters') break
      sides(block).forEach((side, i) => {
        const letters = known + (block.rule.kind === 'letters' ? block.rule.letters.slice(0, Math.floor(i / 4) + 1) : '')
        for (const letter of side.flatMap(tracedLetters)) expect(letters, `${block.name} side ${i + 1}`).toContain(letter)
      })
      known += block.rule.letters
    }
  })

  it('only asks for sounding out words with simple three-letter spellings', () => {
    const simple = /^[bcdfghjklmnprstvwyz][aeiou][bdgklmnptx]$/
    const words = blocks.flatMap((b) => (b.rule.kind === 'sounds' ? sides(b).flat() : [])).flatMap((i) => (i.kind === 'word' ? [i.word] : []))
    // These end in s, sounded plainly.
    for (const word of new Set(words)) expect(simple.test(word) || word === 'bus', word).toBe(true)
  })

  it('writes sentences only from sounded-out words and a short list learned by sight', () => {
    const sight = ['a', 'the', 'i', 'is', 'in', 'on', 'and', 'see', 'has', 'my', 'to']
    const simple = /^[bcdfghjklmnprstvwz][aeiou][bdgkmnptx]$/
    for (const block of blocks) {
      if (block.rule.kind !== 'lines' && block.rule.kind !== 'stories') continue
      const lines = block.rule.kind === 'lines' ? block.rule.lines : block.rule.stories.flat()
      for (const { text, trace, picture } of lines) {
        const words = text.toLowerCase().replace(/[.]/g, '').split(' ')
        for (const word of words) expect(sight.includes(word) || simple.test(word) || word === 'bus', `${word} in "${text}"`).toBe(true)
        for (const word of trace) expect(text.replace('.', '').split(' '), text).toContain(word)
        expect(trace[0]).not.toBe(trace[1])
        expect(picture === 'none' || PICTURES[picture], `${picture} for "${text}"`).toBeTruthy()
      }
    }
  })

  // Printed pages and saved handwriting depend on this. Bump GENERATOR_VERSION before changing it.
  it('never changes a published sheet', () => {
    const page = (sheet: number) => itemsFor({ level: 3, sheet }, 'b').map((i) => (i.kind === 'sentence' ? `${i.text} [${i.trace}]` : JSON.stringify(i)))
    expect([page(10), page(70), page(100), page(150), page(190), page(200)]).toMatchSnapshot()
  })
})

describe('page', () => {
  it('keeps every letter inside its box and every box on the page', () => {
    for (const cell of everyCell()) {
      for (const box of cell.boxes) {
        expect(box.x).toBeGreaterThan(5)
        expect(box.x + box.w).toBeLessThan(PAGE.width - 5)
        expect(box.y + box.h).toBeLessThan(PAGE.height - 5)
      }
      for (const { letters } of cell.writing) {
        for (const [x, y] of letters.flatMap((l) => l.strokes.flat())) {
          expect(cell.boxes.some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h), JSON.stringify(cell.item)).toBe(true)
        }
      }
    }
  })

  it('carries a code naming the page', () => {
    expect(pageCode({ level: 3, sheet: 7 }, 'b')).toBe('W10READ/1/3-007b')
    expect(drawPage({ level: 3, sheet: 7 }, 'b')).not.toContain('undefined')
  })
})

describe('tracing', () => {
  it('accepts a careful trace of every question and nothing else', () => {
    for (const cell of everyCell()) {
      expect(traced(cell, follow(cell)), JSON.stringify(cell.item)).toBe(true)
      expect(traced(cell, [])).toBe(false)
    }
  })

  it('notices a missing letter', () => {
    const cell = layout({ level: 3, sheet: 71 }, 'a')[0]!
    expect(traced(cell, follow(cell, (i) => i !== 1))).toBe(false)
  })

  it('has a drawable shape for every letter', () => {
    for (const letter of ALPHABET) expect(wordWidth(letter)).toBeGreaterThan(0)
    expect(LINES.tail).toBeGreaterThan(LINES.base)
  })
})
