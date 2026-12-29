import { describe, expect, it } from 'vitest'
import { SIDES, type SheetRef } from '../../sheets/course.ts'
import { PAGE } from '../../sheets/frame.ts'
import type { Stroke } from '../../sheets/ink.ts'
import { itemsFor, sourceOf, type Item } from './generate.ts'
import { ALPHABET, LINES, placeWord, sample, wordWidth } from './letters.ts'
import { drawPage, layout, pageCode, traced, type Cell } from './page.ts'
import { PICTURES } from './pictures.ts'
import { LETTER_WORDS, PATH, UNITS, course, type ReadingSet } from './program.ts'

const everySet = [...UNITS.flatMap((unit) => unit.sets), ...course.aptitude]
const sets = everySet.filter((s) => !s.test)
const tests = everySet.filter((s) => s.test)
const refs = (set: ReadingSet): SheetRef[] => Array.from({ length: set.sheets }, (_, i) => ({ unit: set.unit, set: set.code, sheet: i + 1 }))
const sides = (set: ReadingSet): Item[][] => refs(set).flatMap((ref) => SIDES.map((side) => itemsFor(ref, side)))
const everyCell = (from = everySet) => from.flatMap((s) => refs(s).flatMap((ref) => SIDES.flatMap((side) => layout(ref, side))))
const tracedLetters = (item: Item): string[] =>
  item.kind === 'letter' ? [item.letter]
  : item.kind === 'word' ? item.trace.map((i) => item.word[i]!)
  : item.kind === 'run' ? item.trace.map((i) => item.letters[i]!)
  : [...item.trace.join('')]

const wordStrokes = (letter: string) => placeWord(letter, 0, 0, 1)[0]!.strokes.length

/** A steady hand following every gray letter. */
const follow = (cell: Cell, keep = (_index: number) => true): Stroke[] =>
  cell.writing.flatMap(({ letters, traced: wanted }) => letters.flatMap((letter, i) => (wanted[i] && keep(i) ? letter.strokes : [])))
    .map((stroke) => ({ color: '#000', points: sample(stroke, 1).flatMap(([x, y]) => [Math.round(x * 10), Math.round(y * 10)]) }))

describe('program', () => {
  it('uses named units with variable-size sets and no target time', () => {
    expect(UNITS.map((u) => u.id)).toEqual(['R1', 'R2', 'R3'])
    expect(new Set(sets.map((s) => s.sheets)).size).toBeGreaterThan(2)
    expect(sets.every((s) => s.minutes === null)).toBe(true)
    expect(sets.reduce((sum, s) => sum + s.sheets, 0)).toBe(200)
  })

  it('teaches each letter once', () => {
    const taught = sets.flatMap((s) => (s.rule.kind === 'letters' ? [...s.rule.letters] : []))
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
  it.each(sets.map((s) => [`${s.code} ${s.name}`, s] as const))('%s fills all sides without repeating a line on a side', (_name, set) => {
    const all = sides(set)
    expect(all).toHaveLength(set.sheets * 2)
    for (const side of all) {
      expect(side.length).toBeGreaterThanOrEqual(2)
      for (const item of side) expect(tracedLetters(item).length).toBeGreaterThan(0)
      if (set.rule.kind !== 'letters') expect(new Set(side.map((i) => JSON.stringify(i))).size).toBe(side.length)
    }
  })

  it('never asks for a letter before it has been taught', () => {
    let known = ''
    for (const set of sets) {
      if (set.rule.kind !== 'letters') break
      sides(set).forEach((side, i) => {
        const letters = known + (set.rule.kind === 'letters' ? set.rule.letters.slice(0, Math.floor(i / 4) + 1) : '')
        for (const letter of side.flatMap(tracedLetters)) expect(letters, `${set.code} side ${i + 1}`).toContain(letter)
      })
      known += set.rule.letters
    }
  })

  it('reviews all 26 letters before moving on to words', () => {
    const last = sets.filter((s) => s.rule.kind === 'letters').at(-1)!
    const review = sides(last).slice(last.rule.kind === 'letters' ? last.rule.letters.length * 4 : 0)
    expect([...new Set(review.flat().flatMap(tracedLetters))].sort().join('')).toBe(ALPHABET)
  })

  it('only asks for sounding out words with simple three-letter spellings', () => {
    const simple = /^[bcdfghjklmnprstvwyz][aeiou][bdgklmnptx]$/
    const words = sets.flatMap((s) => (s.rule.kind === 'sounds' ? sides(s).flat() : [])).flatMap((i) => (i.kind === 'word' ? [i.word] : []))
    // These end in s, sounded plainly.
    for (const word of new Set(words)) expect(simple.test(word) || word === 'bus', word).toBe(true)
  })

  it('ends every sound family with mixed whole words, bringing back earlier families', () => {
    let first = true
    for (const set of sets) {
      if (set.rule.kind !== 'sounds') continue
      const taught = new Set(set.rule.sets.flat())
      const whole = sides(set).filter((side) => side.every((i) => i.kind === 'word' && !i.parts && i.trace.length === i.word.length))
      expect(whole.length, set.code).toBeGreaterThanOrEqual(6)
      const review = whole.flat().filter((i) => i.kind === 'word' && !taught.has(i.word))
      expect(review.length, set.code).toBeGreaterThanOrEqual(first ? 0 : 8)
      first = false
    }
  })

  it('writes sentences only from sounded-out words and a short list learned by sight', () => {
    const sight = ['a', 'the', 'i', 'is', 'in', 'on', 'and', 'see', 'has', 'my', 'to']
    const simple = /^[bcdfghjklmnprstvwz][aeiou][bdgkmnptx]$/
    for (const set of sets) {
      if (set.rule.kind !== 'lines' && set.rule.kind !== 'stories') continue
      const lines = set.rule.kind === 'lines' ? set.rule.lines : set.rule.stories.flat()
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
    const page = (unit: string, set: string, sheet: number) =>
      itemsFor({ unit, set, sheet }, 'p2').map((i) => (i.kind === 'sentence' ? `${i.text} [${i.trace}]` : JSON.stringify(i)))
    expect([page('R1', 'R1.1', 8), page('R1', 'R1.7', 10), page('R2', 'R2.1', 6), page('R3', 'R3.1', 5), page('R3', 'R3.5', 10)]).toMatchSnapshot()
  })
})

describe('tests', () => {
  it.each(tests.map((t) => [t.code, t] as const))('%s asks about every set it covers, without repeats or giveaways', (_code, set) => {
    const ref = { unit: set.unit, set: set.code, sheet: 1 }
    const asked = SIDES.flatMap((side) => itemsFor(ref, side).map((item, i) => ({ item, source: sourceOf(ref, side, i) })))
    const covered = UNITS.filter((u) => set.test!.covers.includes(u.id)).flatMap((u) => u.sets).filter((s) => !s.test)
    expect(new Set(asked.map((a) => a.source))).toEqual(new Set(covered.map((s) => s.code)))
    expect(new Set(asked.map((a) => JSON.stringify(a.item))).size).toBe(asked.length)
    for (const { item } of asked) {
      if (item.kind === 'letter') throw new Error('tests leave letters out')
      expect(item.blank).toBe(true)
      if (item.kind === 'word') expect(PICTURES[item.word], item.word).toBeTruthy()
      if (item.kind === 'sentence') {
        expect(item.picture).toBe(item.trace[0])
        expect(item.text.split(item.trace[0]!), item.text).toHaveLength(2)
      }
    }
    for (const side of SIDES) {
      const page = drawPage(ref, side)
      expect(page).not.toContain('ghost-letters')
      for (const cell of layout(ref, side)) {
        expect(cell.boxes.every((box) => box.answer)).toBe(true)
        expect(cell.boxes.every((box) => box.h >= 14)).toBe(true)
        if (cell.item.kind === 'sentence') expect(page).not.toContain(`>${cell.item.text}<`)
        if (cell.item.kind !== 'word') expect(cell.hear).toBeUndefined()
      }
    }
  })

  it('checks all 26 letters at the end of the letter unit', () => {
    const letters = SIDES.flatMap((side) => itemsFor({ unit: 'R1', set: 'R1.T', sheet: 1 }, side)).flatMap(tracedLetters)
    expect(letters.sort().join('')).toBe(ALPHABET)
  })

  it('shows every built unit on the path, in order', () => {
    const path = PATH.flatMap((stage) => stage.units)
    expect(path.map((u) => u.id)).toEqual(path.map((_, i) => `R${i}`))
    for (const unit of UNITS) expect(path.find((u) => u.id === unit.id)?.name).toBe(unit.name)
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

  it('has an answer key for every page, with nothing left out', () => {
    for (const set of everySet) for (const ref of refs(set)) for (const side of SIDES) {
      const key = drawPage(ref, side, { filled: true })
      const asked = itemsFor(ref, side).flatMap((i) => (i.kind === 'letter' && !i.big ? [i.letter, i.letter, i.letter] : tracedLetters(i)))
      expect(key.match(/class="key-letters"/g), `${set.code} ${side}`).toHaveLength(asked.length)
      expect(key).not.toMatch(/ghost-letters|class="gap"/)
      expect(drawPage(ref, side)).not.toContain('key-letters')
    }
    const cells = layout({ unit: 'R1', set: 'R1.T', sheet: 1 }, 'p1', true)
    const spelled = cells.map((cell) => cell.writing[0]!.letters.map((l) => l.strokes.length))
    expect(spelled).toEqual(cells.map(({ item }) => (item.kind === 'word' ? [...item.word].map((l) => wordStrokes(l)) : [])))
  })

  it('carries a code naming the page', () => {
    expect(pageCode({ unit: 'R1', set: 'R1.1', sheet: 7 }, 'p2')).toBe('W10READ/6/R1.1-07p2')
    expect(drawPage({ unit: 'R1', set: 'R1.1', sheet: 7 }, 'p2')).not.toContain('undefined')
  })
})

describe('tracing', () => {
  it('accepts a careful trace of every question and nothing else', () => {
    for (const cell of everyCell(sets)) {
      expect(traced(cell, follow(cell)), JSON.stringify(cell.item)).toBe(true)
      expect(traced(cell, [])).toBe(false)
    }
  })

  it('notices a missing letter', () => {
    const cell = layout({ unit: 'R2', set: 'R2.1', sheet: 1 }, 'p1')[0]!
    expect(traced(cell, follow(cell, (i) => i !== 1))).toBe(false)
  })

  it('has a drawable shape for every letter', () => {
    for (const letter of ALPHABET) expect(wordWidth(letter)).toBeGreaterThan(0)
    expect(LINES.tail).toBeGreaterThan(LINES.base)
  })
})
