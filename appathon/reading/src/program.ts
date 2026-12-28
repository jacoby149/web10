import { makeCourse, type BlockInfo, type LevelInfo } from '../../shared/sheets/course.ts'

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

export interface Block extends BlockInfo { rule: Rule }
export type Level = LevelInfo<Block>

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
  line('a big log', 'log', 'big'), line('a fun kid', 'kid', 'fun'), line('a big van', 'van', 'big'), line('a tan bag', 'bag', 'tan'),
]

const SHORT: Line[] = [
  line('The cat is sad.', 'sad', 'cat', 'cat'), line('The dog is wet.', 'wet', 'dog', 'dog'), line('I see a pig.', 'pig', 'see'), line('I see the sun.', 'sun', 'the'),
  line('The pan is hot.', 'hot', 'pan', 'pan'), line('The hen is fat.', 'fat', 'hen', 'hen'), line('I can run.', 'run', 'can'), line('I can win.', 'win', 'can'),
  line('Dad has a map.', 'map', 'has'), line('Mom has a mug.', 'mug', 'has'), line('The bug is red.', 'red', 'bug', 'bug'), line('The man is mad.', 'mad', 'man', 'man'),
  line('I see a jet.', 'jet', 'see'), line('The bus is big.', 'big', 'bus', 'bus'), line('I hug my dog.', 'hug', 'dog'), line('The fox can dig.', 'dig', 'fox', 'fox'),
  line('I can nap.', 'nap', 'can'), line('The kid is hot.', 'hot', 'kid', 'kid'), line('I see a bat.', 'bat', 'see'), line('The rat can run.', 'run', 'rat', 'rat'),
]

const LONGER: Line[] = [
  line('The cat is in the hat.', 'hat', 'in'), line('The pig is in the tub.', 'tub', 'pig'), line('The bug is on the log.', 'log', 'on'), line('The pen is in the cup.', 'cup', 'pen'),
  line('The dog is on the bed.', 'bed', 'on'), line('The hen is on the box.', 'box', 'hen'), line('The fox is in the fog.', 'fog', 'in'), line('The nut is in the pan.', 'nut', 'pan'),
  line('The jam is on the bun.', 'jam', 'bun'), line('The man is in the van.', 'van', 'man'), line('The rat is on the rug.', 'rat', 'rug'), line('I see a cat and a dog.', 'dog', 'and'),
  line('I see a hen and a fox.', 'fox', 'hen'), line('The kid has a red hat.', 'kid', 'red'), line('The dog has a red tag.', 'tag', 'has'), line('The map is in the bag.', 'bag', 'map'),
  line('The pot is big and hot.', 'pot', 'and'), line('Mom has ham and jam.', 'ham', 'has'), line('The bat is in the hut.', 'hut', 'bat'), line('Dad is on the jet.', 'jet', 'on'),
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

// Straight strokes, then round ones, then humps, loops and slants. Kumon's published
// table gives the order of the sections but not of the letters; this order is ours.
const LETTER_GROUPS = ['litj', 'ocae', 'dgqs', 'nmhr', 'bpuf', 'vwxy', 'zk']

type Draft = Pick<Block, 'name' | 'detail' | 'rule'>

const letterBlocks: Draft[] = LETTER_GROUPS.map((letters, i) => ({
  name: `Letters ${[...letters].join(' ')}`, detail: i === LETTER_GROUPS.length - 1 ? 'then every letter' : 'say the sound, trace the letter',
  rule: { kind: 'letters', letters, known: LETTER_GROUPS.slice(0, i).join('') },
}))

const { a1, a2, i, o, e, u } = SOUND_SETS
const sounds = (name: string, detail: string, sets: string[][], review: string[]): Draft => ({ name, detail, rule: { kind: 'sounds', sets, review } })

const drafts: Draft[] = [
  ...letterBlocks,
  sounds('Middle sound a', 'as in cat and fan', a1, []),
  sounds('More a', 'as in map, bag and sad', a2, flat(a1)),
  sounds('Middle sound i', 'as in pig and pin', i, flat(a1, a2)),
  sounds('Middle sound o', 'as in pot and dog', o, flat(a1, a2, i)),
  sounds('Middle sound e', 'as in pen and net', e, flat(a1, a2, i, o)),
  sounds('Middle sound u', 'as in bug and sun', u, flat(a1, a2, i, o, e)),
  sounds('Change the middle', 'cat, cut, cot', MIDDLES, flat(a1, a2, i, o, e, u)),
  sounds('All the middle sounds', 'mixed', [], flat(a1, a2, i, o, e, u)),
  { name: 'The alphabet', detail: 'a to z in order', rule: { kind: 'alphabet' } },
  { name: 'Two words together', detail: 'a red hen', rule: { kind: 'lines', lines: PHRASES } },
  { name: 'Short sentences', detail: 'The cat is sad.', rule: { kind: 'lines', lines: SHORT } },
  { name: 'Longer sentences', detail: 'The pig is in the tub.', rule: { kind: 'lines', lines: LONGER } },
  { name: 'Tiny stories', detail: 'three sentences each', rule: { kind: 'stories', stories: STORIES } },
]

// Levels 1-2 (repeating and reciting) come before this one. It has no target time.
export const LEVELS: Level[] = [{
  id: 3, name: 'Letters, sounds and first sentences',
  blocks: drafts.map((draft, index) => ({ ...draft, level: 3, first: index * 10 + 1, minutes: null })),
}]

export const course = makeCourse(LEVELS)
export const { blockOf } = course
