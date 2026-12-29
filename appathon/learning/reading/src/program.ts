/** Our own early-reading sequence: named units of sets, each sized to its skill. */

import { makeCourse, type SetInfo, type Stage, type UnitInfo } from '../../sheets/course.ts'

export interface Line {
  text: string
  /** Words to trace: the first time through, then the second. */
  trace: [string, string]
  picture: string
}

export type Rule =
  /** New letters one at a time, then words that start with any letter so far. */
  | { kind: 'letters'; letters: string; known: string }
  /** A first sound joined to an ending. Each set shares a pattern. */
  | { kind: 'sounds'; sets: string[][]; review: string[] }
  | { kind: 'alphabet' }
  | { kind: 'lines'; lines: Line[] }
  /** Three lines that belong together, read on the front and again on the back. */
  | { kind: 'stories'; stories: Line[][] }
  /** One question for each listed set, for the front and the back. A set may be listed more than once. */
  | { kind: 'test'; pages: [string[], string[]] }

export interface ReadingSet extends SetInfo { rule: Rule }
export type ReadingUnit = UnitInfo<ReadingSet>

/** Words for each letter's sound. `x` is heard at the end. */
export const LETTER_WORDS: Record<string, string[]> = {
  l: ['leg', 'lion', 'lemon'], i: ['insect', 'ill'], t: ['tent', 'tiger', 'tooth'], j: ['jeans', 'juice', 'jet'],
  o: ['octopus', 'otter', 'ox'], c: ['cat', 'corn', 'car'], a: ['ant', 'apple', 'ax'], e: ['egg', 'elephant'],
  d: ['dog', 'duck', 'door'], g: ['goat', 'gift'], q: ['queen', 'quiet'], s: ['sun', 'sock', 'soap'],
  n: ['nest', 'nose', 'nut'], m: ['moon', 'milk', 'mouse'], h: ['hat', 'hand', 'house'], r: ['rabbit', 'ring', 'robot'],
  b: ['bed', 'bus', 'ball'], p: ['pig', 'pen', 'pizza'], u: ['umbrella', 'up'], f: ['fish', 'fox', 'foot'],
  v: ['van', 'violin', 'volcano'], w: ['web', 'watch', 'window'], x: ['fox', 'box'], y: ['yarn', 'yo-yo'],
  z: ['zebra', 'zero'], k: ['key', 'kite', 'koala'],
}

const SOUND_SETS = {
  a1: [['cat', 'hat', 'bat', 'rat'], ['van', 'fan', 'can', 'pan'], ['man', 'ran', 'mat', 'tan']],
  a2: [['map', 'cap', 'nap', 'tap'], ['bag', 'tag', 'jam', 'ham'], ['sad', 'mad', 'dad', 'bad']],
  i: [['pig', 'dig', 'big', 'wig'], ['pin', 'win', 'tin', 'fin'], ['sit', 'hit', 'zip', 'lip'], ['six', 'mix', 'kid', 'lid']],
  o: [['pot', 'hot', 'dot', 'not'], ['dog', 'log', 'fog', 'jog'], ['fox', 'box', 'hop', 'mop'], ['top', 'pop', 'rod', 'nod']],
  e: [['pen', 'hen', 'ten', 'men'], ['net', 'wet', 'jet', 'get'], ['bed', 'red', 'leg', 'web']],
  u: [['bug', 'hug', 'mug', 'jug'], ['sun', 'run', 'bun', 'fun'], ['nut', 'cut', 'hut', 'cup'], ['bus', 'tub', 'mud', 'rug']],
}
const flat = (...sets: string[][][]) => sets.flat(2)

/** Only the middle sound changes, so guessing from the first letter stops working. */
const MIDDLES = [['cat', 'cut', 'cot'], ['pan', 'pen', 'pin'], ['bag', 'bug', 'big'], ['hat', 'hot', 'hut'], ['ten', 'tan', 'tin']]

const line = (text: string, first: string, second: string, picture = first): Line => ({ text, trace: [first, second], picture })

const PHRASES: Line[] = [
  line('a red hen', 'hen', 'red'), line('a big pig', 'pig', 'big'), line('a wet dog', 'dog', 'wet'), line('a sad cat', 'cat', 'sad'),
  line('a hot pan', 'pan', 'hot'), line('a fat rat', 'rat', 'fat'), line('ten men', 'men', 'ten'), line('a red bus', 'bus', 'red'),
  line('a big bed', 'bed', 'big'), line('a tin can', 'can', 'tin'), line('a bad bug', 'bug', 'bad'), line('a big hat', 'hat', 'big'),
  line('a wet net', 'net', 'wet'), line('a red cup', 'cup', 'red'), line('a hot bun', 'bun', 'hot'), line('a mad fox', 'fox', 'mad'),
  line('a big log', 'log', 'big'), line('a fun kid', 'kid', 'fun'),
]

const SHORT: Line[] = [
  line('The cat is sad.', 'sad', 'cat', 'cat'), line('The dog is wet.', 'wet', 'dog', 'dog'), line('I see a pig.', 'pig', 'see'), line('I see the sun.', 'sun', 'the'),
  line('The pan is hot.', 'hot', 'pan', 'pan'), line('The hen is fat.', 'fat', 'hen', 'hen'), line('I can run.', 'run', 'can'), line('I can win.', 'win', 'can'),
  line('Dad has a map.', 'map', 'has'), line('Mom has a mug.', 'mug', 'has'), line('The bug is red.', 'red', 'bug', 'bug'), line('The man is mad.', 'mad', 'man', 'man'),
  line('I see a jet.', 'jet', 'see'), line('The bus is big.', 'big', 'bus', 'bus'), line('I hug my dog.', 'hug', 'dog'), line('The fox can dig.', 'dig', 'fox', 'fox'),
  line('I can nap.', 'nap', 'can'), line('The kid is hot.', 'hot', 'kid', 'kid'),
]

const LONGER: Line[] = [
  line('The cat is in the hat.', 'hat', 'in'), line('The pig is in the tub.', 'tub', 'pig'), line('The bug is on the log.', 'log', 'on'), line('The pen is in the cup.', 'cup', 'pen'),
  line('The dog is on the bed.', 'bed', 'on'), line('The hen is on the box.', 'box', 'hen'), line('The fox is in the fog.', 'fog', 'in'), line('The nut is in the pan.', 'nut', 'pan'),
  line('The jam is on the bun.', 'jam', 'bun'), line('The man is in the van.', 'van', 'man'), line('The rat is on the rug.', 'rat', 'rug'), line('I see a cat and a dog.', 'dog', 'and'),
  line('I see a hen and a fox.', 'fox', 'hen'), line('The kid has a red hat.', 'kid', 'red'), line('The dog has a red tag.', 'tag', 'has'), line('The map is in the bag.', 'bag', 'map'),
  line('The pot is big and hot.', 'pot', 'and'), line('Mom has ham and jam.', 'ham', 'has'),
]

const STORIES: Line[][] = [
  [line('The pig is hot.', 'hot', 'pig', 'pig'), line('The mud is wet.', 'wet', 'mud'), line('The pig is in the mud.', 'mud', 'in', 'pig')],
  [line('The cat is on my bed.', 'bed', 'my'), line('The cat can nap.', 'nap', 'cat'), line('I nap on the rug.', 'rug', 'on', 'kid')],
  [line('I see a bug.', 'bug', 'see'), line('The bug is on my leg.', 'leg', 'on'), line('The bug can hop.', 'hop', 'can', 'bug')],
  [line('Dad has a pan.', 'pan', 'has'), line('The pan is hot.', 'hot', 'pan'), line('The ham is in the pan.', 'ham', 'in')],
  [line('The dog has my hat.', 'hat', 'dog', 'dog'), line('I run to the dog.', 'run', 'to'), line('I can get my hat.', 'get', 'hat', 'hat')],
  [line('The fox is in the box.', 'box', 'fox'), line('The hen sat on the box.', 'sat', 'hen', 'hen'), line('The fox is mad.', 'mad', 'fox', 'fox')],
  [line('I see the bus.', 'bus', 'see'), line('I run and run.', 'run', 'and'), line('I sit on the bus.', 'sit', 'on', 'bus')],
  [line('Mom has a net.', 'net', 'has'), line('The net is big.', 'big', 'net', 'net'), line('A bat is in the net.', 'bat', 'in')],
  [line('The sun is hot.', 'sun', 'hot'), line('The dog is hot.', 'hot', 'dog', 'dog'), line('The dog is in the tub.', 'tub', 'in')],
  [line('The kid has a nut.', 'nut', 'kid', 'kid'), line('The rat can see the nut.', 'see', 'rat', 'rat'), line('The rat has the nut.', 'has', 'nut', 'nut')],
]

// `review` is how many sheets then mix every letter so far.
// Straight strokes, round ones, curves & tails, humps, loops, slants, zigzags.
const LETTER_GROUPS: Array<{ label: string; letters: string; review: number }> = [
  { label: 'Straight strokes', letters: 'litj', review: 1 },
  { label: 'Round strokes', letters: 'ocae', review: 1 },
  { label: 'Curves & tails', letters: 'dgqs', review: 2 },
  { label: 'Humps & arches', letters: 'nmhr', review: 2 },
  { label: 'Loops & stems', letters: 'bpuf', review: 3 },
  { label: 'Slants', letters: 'vwxy', review: 3 },
  { label: 'Zigzags', letters: 'zk', review: 6 },
]

type Draft = Pick<ReadingSet, 'name' | 'detail' | 'sheets' | 'rule'>

const unit = (id: string, name: string, drafts: Draft[], pages: [string[], string[]]): ReadingUnit => ({
  id, name,
  sets: [
    ...drafts.map((draft, i) => ({ ...draft, unit: id, code: `${id}.${i + 1}`, minutes: null })),
    { unit: id, code: `${id}.T`, name: `${id} unit test`, detail: name, sheets: 1, minutes: null, rule: { kind: 'test', pages }, test: { kind: 'unit', covers: [id] } },
  ],
})

const codes = (id: string, count: number, each = 1) => Array.from({ length: count * each }, (_, i) => `${id}.${Math.floor(i / each) + 1}`)
/** Every letter once, 13 to a side. */
const everyLetter = LETTER_GROUPS.flatMap(({ letters }, i) => [...letters].map(() => `R1.${i + 1}`))

const { a1, a2, i, o, e, u } = SOUND_SETS
const sounds = (name: string, detail: string, sheets: number, sets: string[][], review: string[]): Draft => ({
  name, detail, sheets, rule: { kind: 'sounds', sets, review },
})

export const UNITS: ReadingUnit[] = [
  unit('R1', 'Letter Shapes & Sounds', LETTER_GROUPS.map(({ label, letters, review }, idx) => ({
    name: `${label}: ${[...letters].join(' ')}`,
    detail: idx === LETTER_GROUPS.length - 1 ? 'then review all 26' : 'say the sound, trace the letter',
    sheets: letters.length * 2 + review,
    rule: { kind: 'letters', letters, known: LETTER_GROUPS.slice(0, idx).map((g) => g.letters).join('') },
  })), [everyLetter.slice(0, 13), everyLetter.slice(13)]),
  unit('R2', 'Sound Families', [
    sounds('Short a', 'cat, hat, fan, man', 10, a1, []),
    sounds('More short a', 'map, bag, sad', 10, a2, flat(a1)),
    sounds('Short i', 'pig, pin, sit, six', 11, i, flat(a1, a2)),
    sounds('Short o', 'pot, dog, fox, top', 11, o, flat(a1, a2, i)),
    sounds('Short e', 'pen, net, bed', 10, e, flat(a1, a2, i, o)),
    sounds('Short u', 'bug, sun, nut, bus', 11, u, flat(a1, a2, i, o, e)),
    sounds('One sound changes', 'cat, cut, cot', 9, MIDDLES, flat(a1, a2, i, o, e, u)),
    sounds('All short vowels', 'mixed review', 8, [], flat(a1, a2, i, o, e, u)),
  ], [codes('R2', 8), codes('R2', 8)]),
  unit('R3', 'Alphabet & First Reading', [
    { name: 'Alphabet order', detail: 'a to z in order', sheets: 7, rule: { kind: 'alphabet' } },
    { name: 'Short phrases', detail: 'a red hen', sheets: 11, rule: { kind: 'lines', lines: PHRASES } },
    { name: 'Short sentences', detail: 'The cat is sad.', sheets: 11, rule: { kind: 'lines', lines: SHORT } },
    { name: 'Longer sentences', detail: 'The pig is in the tub.', sheets: 11, rule: { kind: 'lines', lines: LONGER } },
    { name: 'Mini-stories', detail: 'three sentences each', sheets: 10, rule: { kind: 'stories', stories: STORIES } },
  ], [codes('R3', 5), codes('R3', 5)]),
]

const aptitude = (n: number, covers: string[], detail: string, pages: [string[], string[]]): ReadingSet => ({
  unit: covers[0]!, code: `R.A${n}`, name: `Aptitude test ${n}`, detail, sheets: 1, minutes: null,
  rule: { kind: 'test', pages }, test: { kind: 'aptitude', covers },
})

export const APTITUDE: ReadingSet[] = [
  aptitude(1, ['R1', 'R2'], 'Letters and short words', [codes('R1', 7, 2), codes('R2', 8)]),
  aptitude(2, ['R2', 'R3'], 'Short words and first reading', [codes('R2', 8), codes('R3', 5)]),
]

/** The whole path, built or not. */
export const PATH: Stage[] = [
  { name: 'First letters & words', units: [
    { id: 'R0', name: 'Listening & Rhyme', summary: 'Hear sounds, match pictures, clap syllables' },
    { id: 'R1', name: 'Letter Shapes & Sounds', summary: 'All 26 letters, traced by stroke' },
    { id: 'R2', name: 'Sound Families', summary: 'Short vowels in three-letter words' },
    { id: 'R3', name: 'Alphabet & First Reading', summary: 'Phrases, sentences and mini-stories' },
  ] },
  { name: 'Fluent reading', units: [
    { id: 'R4', name: 'Letter Teams', summary: 'sh, ch, th, and blends like st and br' },
    { id: 'R5', name: 'Long Vowels', summary: 'Magic e, and pairs like ai, ee and oa' },
    { id: 'R6', name: 'Capitals & Punctuation', summary: 'Write whole sentences on your own' },
    { id: 'R7', name: 'Longer Words', summary: 'Syllables, endings and compound words' },
    { id: 'R8', name: 'Reading Aloud', summary: 'Smooth reading of one-page stories' },
  ] },
  { name: 'Understanding', units: [
    { id: 'R9', name: 'Facts & Details', summary: 'Who, what, where, when and why' },
    { id: 'R10', name: 'How Stories Work', summary: 'Characters, problems, turning points' },
    { id: 'R11', name: 'Word Parts & Meaning', summary: 'Roots, prefixes, and clues in context' },
    { id: 'R12', name: 'Main Ideas', summary: 'Find the point and what supports it' },
    { id: 'R13', name: 'Reading to Learn', summary: 'Articles, charts, maps and sources' },
  ] },
  { name: 'Thinking & writing', units: [
    { id: 'R14', name: 'In Your Own Words', summary: 'Retell, shorten and combine' },
    { id: 'R15', name: 'Claims & Evidence', summary: 'Judge an argument, then write one' },
    { id: 'R16', name: 'Poems & Plays', summary: 'Sound, image and voice' },
    { id: 'R17', name: 'Books & Essays', summary: 'Whole books, and what you make of them' },
  ] },
]

export const course = makeCourse(UNITS, APTITUDE, PATH)
export const { setOf } = course
