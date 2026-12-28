/** Pure deterministic logic-grid puzzle generator, solver, and game state. */

export type SizeId = 'small' | 'medium' | 'large'
export type MarkValue = 'empty' | 'x' | 'o'
export type ToolMode = 'cycle' | 'x' | 'o'

export interface SizeSpec {
  id: SizeId
  label: string
  shortLabel: string
  categories: number
  items: number
  description: string
}

export const SIZES: readonly SizeSpec[] = [
  { id: 'small', label: 'Small', shortLabel: '3×4', categories: 3, items: 4, description: '3 categories · 4 items' },
  { id: 'medium', label: 'Medium', shortLabel: '4×4', categories: 4, items: 4, description: '4 categories · 4 items' },
  { id: 'large', label: 'Large', shortLabel: '4×5', categories: 4, items: 5, description: '4 categories · 5 items' },
]

export const isSizeId = (value: unknown): value is SizeId =>
  value === 'small' || value === 'medium' || value === 'large'

export const sizeSpec = (id: SizeId): SizeSpec =>
  SIZES.find((s) => s.id === id) ?? SIZES[0]!

export interface ThemeItem {
  label: string
  phrase: string
  ordValue?: number
}

export interface ThemeCategory {
  name: string
  ordered?: boolean
  lessWord?: string
  moreWord?: string
  deltaLess?: (diff: number) => string
  deltaMore?: (diff: number) => string
  items: readonly ThemeItem[]
}

export interface PuzzleTheme {
  id: string
  title: string
  story: string
  unitNoun: string
  categories: readonly [ThemeCategory, ThemeCategory, ThemeCategory, ThemeCategory]
}

const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many)

export const THEMES: readonly PuzzleTheme[] = [
  {
    id: 'harbor-maps',
    title: 'Harbor Map Auction',
    story: 'collector',
    unitNoun: 'lots',
    categories: [
      {
        name: 'Collector',
        items: [
          { label: 'Elena', phrase: 'Elena' },
          { label: 'Marcus', phrase: 'Marcus' },
          { label: 'Priya', phrase: 'Priya' },
          { label: 'Devon', phrase: 'Devon' },
          { label: 'Soren', phrase: 'Soren' },
        ],
      },
      {
        name: 'Bid',
        ordered: true,
        lessWord: 'less than',
        moreWord: 'more than',
        deltaLess: (d) => `$${d} less than`,
        deltaMore: (d) => `$${d} more than`,
        items: [
          { label: '$120', phrase: 'the $120 bid', ordValue: 120 },
          { label: '$150', phrase: 'the $150 bid', ordValue: 150 },
          { label: '$180', phrase: 'the $180 bid', ordValue: 180 },
          { label: '$210', phrase: 'the $210 bid', ordValue: 210 },
          { label: '$240', phrase: 'the $240 bid', ordValue: 240 },
        ],
      },
      {
        name: 'Map',
        items: [
          { label: 'Atlas', phrase: 'the sea atlas' },
          { label: 'Compass', phrase: 'the compass chart' },
          { label: 'Reef', phrase: 'the reef map' },
          { label: 'Star', phrase: 'the star chart' },
          { label: 'Trade', phrase: 'the trade route' },
        ],
      },
      {
        name: 'Port',
        items: [
          { label: 'Lisbon', phrase: 'the Lisbon lot' },
          { label: 'Genoa', phrase: 'the Genoa lot' },
          { label: 'Kyoto', phrase: 'the Kyoto lot' },
          { label: 'Bruges', phrase: 'the Bruges lot' },
          { label: 'Tangier', phrase: 'the Tangier lot' },
        ],
      },
    ],
  },
  {
    id: 'night-bakery',
    title: 'Night Bakery',
    story: 'baker',
    unitNoun: 'batches',
    categories: [
      {
        name: 'Baker',
        items: [
          { label: 'Nora', phrase: 'Nora' },
          { label: 'Tomas', phrase: 'Tomas' },
          { label: 'Hana', phrase: 'Hana' },
          { label: 'Gabe', phrase: 'Gabe' },
          { label: 'Celine', phrase: 'Celine' },
        ],
      },
      {
        name: 'Time',
        ordered: true,
        lessWord: 'earlier than',
        moreWord: 'later than',
        deltaLess: (d) => `${d} min earlier than`,
        deltaMore: (d) => `${d} min later than`,
        items: [
          { label: '4:00', phrase: 'the 4:00 batch', ordValue: 240 },
          { label: '4:15', phrase: 'the 4:15 batch', ordValue: 255 },
          { label: '4:30', phrase: 'the 4:30 batch', ordValue: 270 },
          { label: '4:45', phrase: 'the 4:45 batch', ordValue: 285 },
          { label: '5:00', phrase: 'the 5:00 batch', ordValue: 300 },
        ],
      },
      {
        name: 'Pastry',
        items: [
          { label: 'Brioche', phrase: 'the brioche' },
          { label: 'Galette', phrase: 'the galette' },
          { label: 'Babka', phrase: 'the babka' },
          { label: 'Eclair', phrase: 'the eclair' },
          { label: 'Tart', phrase: 'the pear tart' },
        ],
      },
      {
        name: 'Glaze',
        items: [
          { label: 'Honey', phrase: 'the honey glaze' },
          { label: 'Citrus', phrase: 'the citrus glaze' },
          { label: 'Maple', phrase: 'the maple glaze' },
          { label: 'Cocoa', phrase: 'the cocoa glaze' },
          { label: 'Berry', phrase: 'the berry glaze' },
        ],
      },
    ],
  },
  {
    id: 'conservatory',
    title: 'Glass Conservatory',
    story: 'gardener',
    unitNoun: 'specimens',
    categories: [
      {
        name: 'Gardener',
        items: [
          { label: 'Arthur', phrase: 'Arthur' },
          { label: 'Mei', phrase: 'Mei' },
          { label: 'Omar', phrase: 'Omar' },
          { label: 'Iris', phrase: 'Iris' },
          { label: 'Felix', phrase: 'Felix' },
        ],
      },
      {
        name: 'Height',
        ordered: true,
        lessWord: 'shorter than',
        moreWord: 'taller than',
        deltaLess: (d) => `${d} cm shorter than`,
        deltaMore: (d) => `${d} cm taller than`,
        items: [
          { label: '30 cm', phrase: 'the 30 cm specimen', ordValue: 30 },
          { label: '45 cm', phrase: 'the 45 cm specimen', ordValue: 45 },
          { label: '60 cm', phrase: 'the 60 cm specimen', ordValue: 60 },
          { label: '75 cm', phrase: 'the 75 cm specimen', ordValue: 75 },
          { label: '90 cm', phrase: 'the 90 cm specimen', ordValue: 90 },
        ],
      },
      {
        name: 'Plant',
        items: [
          { label: 'Fern', phrase: 'the silver fern' },
          { label: 'Orchid', phrase: 'the orchid' },
          { label: 'Bonsai', phrase: 'the bonsai' },
          { label: 'Lotus', phrase: 'the lotus' },
          { label: 'Moss', phrase: 'the velvet moss' },
        ],
      },
      {
        name: 'Wing',
        items: [
          { label: 'North', phrase: 'the North wing' },
          { label: 'East', phrase: 'the East wing' },
          { label: 'South', phrase: 'the South wing' },
          { label: 'West', phrase: 'the West wing' },
          { label: 'Atrium', phrase: 'the Atrium' },
        ],
      },
    ],
  },
  {
    id: 'record-fair',
    title: 'Vinyl Record Fair',
    story: 'buyer',
    unitNoun: 'records',
    categories: [
      {
        name: 'Buyer',
        items: [
          { label: 'Jules', phrase: 'Jules' },
          { label: 'Kenji', phrase: 'Kenji' },
          { label: 'Tessa', phrase: 'Tessa' },
          { label: 'Rami', phrase: 'Rami' },
          { label: 'Vera', phrase: 'Vera' },
        ],
      },
      {
        name: 'Year',
        ordered: true,
        lessWord: 'older than',
        moreWord: 'newer than',
        deltaLess: (d) => `${d} ${plural(d, 'year')} older than`,
        deltaMore: (d) => `${d} ${plural(d, 'year')} newer than`,
        items: [
          { label: '1968', phrase: 'the 1968 pressing', ordValue: 1968 },
          { label: '1972', phrase: 'the 1972 pressing', ordValue: 1972 },
          { label: '1976', phrase: 'the 1976 pressing', ordValue: 1976 },
          { label: '1980', phrase: 'the 1980 pressing', ordValue: 1980 },
          { label: '1984', phrase: 'the 1984 pressing', ordValue: 1984 },
        ],
      },
      {
        name: 'Genre',
        items: [
          { label: 'Jazz', phrase: 'the jazz LP' },
          { label: 'Soul', phrase: 'the soul LP' },
          { label: 'Dub', phrase: 'the dub LP' },
          { label: 'Folk', phrase: 'the folk LP' },
          { label: 'Synth', phrase: 'the synth LP' },
        ],
      },
      {
        name: 'Sleeve',
        items: [
          { label: 'Amber', phrase: 'the amber sleeve' },
          { label: 'Cobalt', phrase: 'the cobalt sleeve' },
          { label: 'Cream', phrase: 'the cream sleeve' },
          { label: 'Coral', phrase: 'the coral sleeve' },
          { label: 'Plum', phrase: 'the plum sleeve' },
        ],
      },
    ],
  },
  {
    id: 'observatory',
    title: 'Ridge Observatory',
    story: 'observer',
    unitNoun: 'sightings',
    categories: [
      {
        name: 'Observer',
        items: [
          { label: 'Clara', phrase: 'Clara' },
          { label: 'Mateo', phrase: 'Mateo' },
          { label: 'Yuki', phrase: 'Yuki' },
          { label: 'Bram', phrase: 'Bram' },
          { label: 'Leila', phrase: 'Leila' },
        ],
      },
      {
        name: 'Night',
        ordered: true,
        lessWord: 'earlier than',
        moreWord: 'later than',
        deltaLess: (d) => `${d} ${plural(d, 'day')} before`,
        deltaMore: (d) => `${d} ${plural(d, 'day')} after`,
        items: [
          { label: 'May 2', phrase: 'the May 2 sighting', ordValue: 2 },
          { label: 'May 4', phrase: 'the May 4 sighting', ordValue: 4 },
          { label: 'May 6', phrase: 'the May 6 sighting', ordValue: 6 },
          { label: 'May 8', phrase: 'the May 8 sighting', ordValue: 8 },
          { label: 'May 10', phrase: 'the May 10 sighting', ordValue: 10 },
        ],
      },
      {
        name: 'Object',
        items: [
          { label: 'Comet', phrase: 'the pale comet' },
          { label: 'Nebula', phrase: 'the ring nebula' },
          { label: 'Binary', phrase: 'the binary star' },
          { label: 'Pulsar', phrase: 'the pulsar' },
          { label: 'Cluster', phrase: 'the cluster' },
        ],
      },
      {
        name: 'Lens',
        items: [
          { label: 'Brass', phrase: 'the brass lens' },
          { label: 'Twin', phrase: 'the twin scope' },
          { label: 'Dome', phrase: 'the dome mirror' },
          { label: 'Wide', phrase: 'the wide finder' },
          { label: 'Field', phrase: 'the field tube' },
        ],
      },
    ],
  },
  {
    id: 'tea-room',
    title: 'Paper Lantern Tea',
    story: 'guest',
    unitNoun: 'orders',
    categories: [
      {
        name: 'Guest',
        items: [
          { label: 'Amina', phrase: 'Amina' },
          { label: 'Jonah', phrase: 'Jonah' },
          { label: 'Mina', phrase: 'Mina' },
          { label: 'Theo', phrase: 'Theo' },
          { label: 'Sadia', phrase: 'Sadia' },
        ],
      },
      {
        name: 'Steep',
        ordered: true,
        lessWord: 'shorter than',
        moreWord: 'longer than',
        deltaLess: (d) => `${d} min shorter than`,
        deltaMore: (d) => `${d} min longer than`,
        items: [
          { label: '2 min', phrase: 'the 2-minute steep', ordValue: 2 },
          { label: '3 min', phrase: 'the 3-minute steep', ordValue: 3 },
          { label: '4 min', phrase: 'the 4-minute steep', ordValue: 4 },
          { label: '5 min', phrase: 'the 5-minute steep', ordValue: 5 },
          { label: '6 min', phrase: 'the 6-minute steep', ordValue: 6 },
        ],
      },
      {
        name: 'Tea',
        items: [
          { label: 'Oolong', phrase: 'the oolong' },
          { label: 'Sencha', phrase: 'the sencha' },
          { label: 'Chai', phrase: 'the spiced chai' },
          { label: 'Mint', phrase: 'the fresh mint' },
          { label: 'Earl', phrase: 'the Earl Grey' },
        ],
      },
      {
        name: 'Teapot',
        items: [
          { label: 'Clay', phrase: 'the clay pot' },
          { label: 'Jade', phrase: 'the jade pot' },
          { label: 'Iron', phrase: 'the iron pot' },
          { label: 'Ivory', phrase: 'the ivory pot' },
          { label: 'Cobalt', phrase: 'the blue pot' },
        ],
      },
    ],
  },
  {
    id: 'book-prize',
    title: 'Bookshop Prize',
    story: 'author',
    unitNoun: 'books',
    categories: [
      {
        name: 'Author',
        items: [
          { label: 'Simon', phrase: 'Simon' },
          { label: 'Farah', phrase: 'Farah' },
          { label: 'Lukas', phrase: 'Lukas' },
          { label: 'Nadia', phrase: 'Nadia' },
          { label: 'Benji', phrase: 'Benji' },
        ],
      },
      {
        name: 'Pages',
        ordered: true,
        lessWord: 'shorter than',
        moreWord: 'longer than',
        deltaLess: (d) => `${d} pages shorter than`,
        deltaMore: (d) => `${d} pages longer than`,
        items: [
          { label: '180 p', phrase: 'the 180-page book', ordValue: 180 },
          { label: '220 p', phrase: 'the 220-page book', ordValue: 220 },
          { label: '260 p', phrase: 'the 260-page book', ordValue: 260 },
          { label: '300 p', phrase: 'the 300-page book', ordValue: 300 },
          { label: '340 p', phrase: 'the 340-page book', ordValue: 340 },
        ],
      },
      {
        name: 'Genre',
        items: [
          { label: 'Mystery', phrase: 'the mystery' },
          { label: 'Essays', phrase: 'the essay book' },
          { label: 'Sci-Fi', phrase: 'the sci-fi novel' },
          { label: 'History', phrase: 'the history' },
          { label: 'Memoir', phrase: 'the memoir' },
        ],
      },
      {
        name: 'City',
        items: [
          { label: 'Dublin', phrase: 'the Dublin reading' },
          { label: 'Oslo', phrase: 'the Oslo reading' },
          { label: 'Seoul', phrase: 'the Seoul reading' },
          { label: 'Cairo', phrase: 'the Cairo reading' },
          { label: 'Lima', phrase: 'the Lima reading' },
        ],
      },
    ],
  },
  {
    id: 'bicycle-club',
    title: 'Coastal Bike Club',
    story: 'rider',
    unitNoun: 'rides',
    categories: [
      {
        name: 'Rider',
        items: [
          { label: 'Owen', phrase: 'Owen' },
          { label: 'Mila', phrase: 'Mila' },
          { label: 'Tariq', phrase: 'Tariq' },
          { label: 'June', phrase: 'June' },
          { label: 'Rico', phrase: 'Rico' },
        ],
      },
      {
        name: 'Miles',
        ordered: true,
        lessWord: 'shorter than',
        moreWord: 'longer than',
        deltaLess: (d) => `${d} mi shorter than`,
        deltaMore: (d) => `${d} mi longer than`,
        items: [
          { label: '12 mi', phrase: 'the 12-mile ride', ordValue: 12 },
          { label: '16 mi', phrase: 'the 16-mile ride', ordValue: 16 },
          { label: '20 mi', phrase: 'the 20-mile ride', ordValue: 20 },
          { label: '24 mi', phrase: 'the 24-mile ride', ordValue: 24 },
          { label: '28 mi', phrase: 'the 28-mile ride', ordValue: 28 },
        ],
      },
      {
        name: 'Frame',
        items: [
          { label: 'Steel', phrase: 'the steel bike' },
          { label: 'Alloy', phrase: 'the alloy bike' },
          { label: 'Carbon', phrase: 'the carbon bike' },
          { label: 'Bamboo', phrase: 'the bamboo bike' },
          { label: 'Cruiser', phrase: 'the cruiser' },
        ],
      },
      {
        name: 'Jersey',
        items: [
          { label: 'Red', phrase: 'the red jersey' },
          { label: 'Gold', phrase: 'the gold jersey' },
          { label: 'Teal', phrase: 'the teal jersey' },
          { label: 'Slate', phrase: 'the slate jersey' },
          { label: 'White', phrase: 'the white jersey' },
        ],
      },
    ],
  },
]

export interface Term {
  cat: number
  idx: number
}

export type Clue =
  | { id: string; kind: 'match'; a: Term; b: Term; text: string }
  | { id: string; kind: 'not'; a: Term; b: Term; text: string }
  | { id: string; kind: 'before'; a: Term; b: Term; text: string }
  | { id: string; kind: 'delta'; a: Term; b: Term; diff: number; text: string }
  | { id: string; kind: 'either'; x: Term; y: Term; p: Term; q: Term; text: string }
  | { id: string; kind: 'distinct'; terms: readonly [Term, Term, Term]; text: string }

export interface PuzzleCategory {
  name: string
  ordered: boolean
  lessWord?: string
  moreWord?: string
  deltaLess?: (diff: number) => string
  deltaMore?: (diff: number) => string
  items: readonly ThemeItem[]
}

export interface Puzzle {
  size: SizeId
  seed: number
  themeId: string
  title: string
  story: string
  unitNoun: string
  numCats: number
  numItems: number
  /** Category index holding the ordered numeric/time domain (always 1). */
  ordCat: number
  ordValues: readonly number[]
  categories: readonly PuzzleCategory[]
  /** solution[cat][idx] = canonical entity id (0..numItems-1). */
  solution: readonly (readonly number[])[]
  clues: readonly Clue[]
}

export interface CellMark {
  value: 'x' | 'o'
  auto: boolean
}

export interface HistorySnapshot {
  marks: Record<string, CellMark>
  hintUsed: boolean
  hintCount: number
}

export interface LogicGameState {
  puzzle: Puzzle
  marks: Record<string, CellMark>
  checkedClues: Record<string, boolean>
  autoX: boolean
  tool: ToolMode
  status: 'playing' | 'won'
  elapsedSeconds: number
  mistakesFound: number
  checkCount: number
  hintUsed: boolean
  hintCount: number
  lastHintKey: string | null
  errorKeys: readonly string[]
  undoStack: readonly HistorySnapshot[]
  redoStack: readonly HistorySnapshot[]
}

/** Fast deterministic PRNG (mulberry32). */
export function createRng(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let x = Math.imul(t ^ (t >>> 15), 1 | t)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = out[i]!
    out[i] = out[j]!
    out[j] = tmp
  }
  return out
}

const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export function cellKey(a: number, i: number, b: number, j: number): string {
  return a < b ? `${a}:${i}:${b}:${j}` : `${b}:${j}:${a}:${i}`
}

export function parseCellKey(key: string): [number, number, number, number] {
  const parts = key.split(':').map(Number)
  return [parts[0]!, parts[1]!, parts[2]!, parts[3]!]
}

/** Upper-triangular staircase layout matching classic Puzzle Baron grids. */
export function staircaseLayout(numCats: number): {
  rowCats: number[]
  colCats: number[]
  blocksForRow: (rowBand: number) => Array<{ rowCat: number; colCat: number }>
} {
  // Primary (0) on top row, ordered (1) on left column, remaining reversed so
  // column headers and row headers mirror each other diagonally.
  const colCats: number[] = []
  for (let c = 1; c < numCats; c += 1) colCats.push(c)
  const rowCats: number[] = [0]
  for (let c = numCats - 1; c >= 2; c -= 1) rowCats.push(c)
  return {
    rowCats,
    colCats,
    blocksForRow: (rowBand: number) => {
      const rowCat = rowCats[rowBand]!
      const count = colCats.length - rowBand
      return colCats.slice(0, count).map((colCat) => ({ rowCat, colCat }))
    },
  }
}

export function isTruePair(puzzle: Puzzle, a: number, i: number, b: number, j: number): boolean {
  return puzzle.solution[a]![i] === puzzle.solution[b]![j]
}

export function buildSolutionRows(puzzle: Puzzle): string[][] {
  const rows: string[][] = []
  for (let entity = 0; entity < puzzle.numItems; entity += 1) {
    const row: string[] = []
    for (let c = 0; c < puzzle.numCats; c += 1) {
      const idx = puzzle.solution[c]!.indexOf(entity)
      row.push(puzzle.categories[c]!.items[idx]!.label)
    }
    rows.push(row)
  }
  return rows
}

/** Bitmask solver matrix: mask[a][i][b] is the bitmask of still-possible indices in category b. */
type MaskGrid = number[][][]

function createFullMasks(numCats: number, numItems: number): MaskGrid {
  const full = (1 << numItems) - 1
  return Array.from({ length: numCats }, (_, a) =>
    Array.from({ length: numItems }, (_, i) =>
      Array.from({ length: numCats }, (_, b) => (a === b ? 1 << i : full))))
}

function popCount(mask: number): number {
  let m = mask
  let count = 0
  while (m) { m &= m - 1; count += 1 }
  return count
}

function firstBit(mask: number): number {
  return 31 - Math.clz32(mask & -mask)
}

function clearPoss(grid: MaskGrid, a: number, i: number, b: number, j: number): boolean {
  if (a === b) return false
  const bitB = 1 << j
  const bitA = 1 << i
  let changed = false
  if (grid[a]![i]![b]! & bitB) {
    grid[a]![i]![b]! &= ~bitB
    changed = true
  }
  if (grid[b]![j]![a]! & bitA) {
    grid[b]![j]![a]! &= ~bitA
    changed = true
  }
  return changed
}

function fixMatch(grid: MaskGrid, numItems: number, a: number, i: number, b: number, j: number): boolean {
  if (a === b) return false
  let changed = false
  for (let m = 0; m < numItems; m += 1) {
    if (m !== j) changed = clearPoss(grid, a, i, b, m) || changed
    if (m !== i) changed = clearPoss(grid, a, m, b, j) || changed
  }
  return changed
}

function ordIndicesFor(
  grid: MaskGrid,
  ordCat: number,
  ordValues: readonly number[],
  term: Term,
): number[] {
  const mask = term.cat === ordCat ? (1 << term.idx) : grid[term.cat]![term.idx]![ordCat]!
  const out: number[] = []
  for (let k = 0; k < ordValues.length; k += 1) {
    if (mask & (1 << k)) out.push(k)
  }
  return out
}

function isContradiction(grid: MaskGrid, numCats: number, numItems: number): boolean {
  for (let a = 0; a < numCats; a += 1) {
    for (let i = 0; i < numItems; i += 1) {
      for (let b = 0; b < numCats; b += 1) {
        if (grid[a]![i]![b] === 0) return true
      }
    }
  }
  return false
}

function isSolved(grid: MaskGrid, numCats: number, numItems: number): boolean {
  for (let a = 0; a < numCats; a += 1) {
    for (let b = a + 1; b < numCats; b += 1) {
      for (let i = 0; i < numItems; i += 1) {
        if (popCount(grid[a]![i]![b]!) !== 1) return false
      }
    }
  }
  return true
}

function remainingPossibilities(grid: MaskGrid, numCats: number, numItems: number): number {
  let sum = 0
  for (let a = 0; a < numCats; a += 1) {
    for (let b = a + 1; b < numCats; b += 1) {
      for (let i = 0; i < numItems; i += 1) {
        sum += popCount(grid[a]![i]![b]!) - 1
      }
    }
  }
  return sum
}

function applyClue(
  grid: MaskGrid,
  clue: Clue,
  numItems: number,
  ordCat: number,
  ordValues: readonly number[],
): boolean {
  let changed = false
  switch (clue.kind) {
    case 'match':
      return fixMatch(grid, numItems, clue.a.cat, clue.a.idx, clue.b.cat, clue.b.idx)
    case 'not':
      return clearPoss(grid, clue.a.cat, clue.a.idx, clue.b.cat, clue.b.idx)
    case 'distinct': {
      const [t0, t1, t2] = clue.terms
      changed = clearPoss(grid, t0.cat, t0.idx, t1.cat, t1.idx) || changed
      changed = clearPoss(grid, t0.cat, t0.idx, t2.cat, t2.idx) || changed
      changed = clearPoss(grid, t1.cat, t1.idx, t2.cat, t2.idx) || changed
      return changed
    }
    case 'before': {
      if (clue.a.cat !== clue.b.cat) changed = clearPoss(grid, clue.a.cat, clue.a.idx, clue.b.cat, clue.b.idx) || changed
      const aOrds = ordIndicesFor(grid, ordCat, ordValues, clue.a)
      const bOrds = ordIndicesFor(grid, ordCat, ordValues, clue.b)
      if (!aOrds.length || !bOrds.length) return changed
      const minA = ordValues[aOrds[0]!]!
      const maxB = ordValues[bOrds[bOrds.length - 1]!]!
      for (const k of aOrds) {
        if (ordValues[k]! >= maxB) changed = clearPoss(grid, clue.a.cat, clue.a.idx, ordCat, k) || changed
      }
      for (const k of bOrds) {
        if (ordValues[k]! <= minA) changed = clearPoss(grid, clue.b.cat, clue.b.idx, ordCat, k) || changed
      }
      return changed
    }
    case 'delta': {
      if (clue.a.cat !== clue.b.cat) changed = clearPoss(grid, clue.a.cat, clue.a.idx, clue.b.cat, clue.b.idx) || changed
      const aOrds = ordIndicesFor(grid, ordCat, ordValues, clue.a)
      const bOrds = ordIndicesFor(grid, ordCat, ordValues, clue.b)
      const bSet = new Set(bOrds.map((k) => ordValues[k]!))
      const aSet = new Set(aOrds.map((k) => ordValues[k]!))
      // ord(a) = ord(b) + diff
      for (const k of aOrds) {
        if (!bSet.has(ordValues[k]! - clue.diff)) {
          changed = clearPoss(grid, clue.a.cat, clue.a.idx, ordCat, k) || changed
        }
      }
      for (const k of bOrds) {
        if (!aSet.has(ordValues[k]! + clue.diff)) {
          changed = clearPoss(grid, clue.b.cat, clue.b.idx, ordCat, k) || changed
        }
      }
      return changed
    }
    case 'either': {
      const { x, y, p, q } = clue
      if (x.cat !== y.cat) changed = clearPoss(grid, x.cat, x.idx, y.cat, y.idx) || changed
      if (p.cat !== q.cat) changed = clearPoss(grid, p.cat, p.idx, q.cat, q.idx) || changed
      // Domain restriction when options share a category (e.g. both are prices/items in same cat).
      if (p.cat === q.cat) {
        for (let m = 0; m < numItems; m += 1) {
          if (m !== p.idx && m !== q.idx) {
            if (x.cat !== p.cat) changed = clearPoss(grid, x.cat, x.idx, p.cat, m) || changed
            if (y.cat !== p.cat) changed = clearPoss(grid, y.cat, y.idx, p.cat, m) || changed
          }
        }
      }
      if (x.cat === y.cat) {
        for (let m = 0; m < numItems; m += 1) {
          if (m !== x.idx && m !== y.idx) {
            if (p.cat !== x.cat) changed = clearPoss(grid, p.cat, p.idx, x.cat, m) || changed
            if (q.cat !== x.cat) changed = clearPoss(grid, q.cat, q.idx, x.cat, m) || changed
          }
        }
      }
      const xCanP = x.cat === p.cat ? x.idx === p.idx : (grid[x.cat]![x.idx]![p.cat]! & (1 << p.idx)) !== 0
      const yCanQ = y.cat === q.cat ? y.idx === q.idx : (grid[y.cat]![y.idx]![q.cat]! & (1 << q.idx)) !== 0
      const xCanQ = x.cat === q.cat ? x.idx === q.idx : (grid[x.cat]![x.idx]![q.cat]! & (1 << q.idx)) !== 0
      const yCanP = y.cat === p.cat ? y.idx === p.idx : (grid[y.cat]![y.idx]![p.cat]! & (1 << p.idx)) !== 0
      const branch1 = xCanP && yCanQ
      const branch2 = xCanQ && yCanP
      if (branch1 && !branch2) {
        changed = fixMatch(grid, numItems, x.cat, x.idx, p.cat, p.idx) || changed
        changed = fixMatch(grid, numItems, y.cat, y.idx, q.cat, q.idx) || changed
      } else if (branch2 && !branch1) {
        changed = fixMatch(grid, numItems, x.cat, x.idx, q.cat, q.idx) || changed
        changed = fixMatch(grid, numItems, y.cat, y.idx, p.cat, p.idx) || changed
      }
      return changed
    }
  }
}

export interface SolveResult {
  solved: boolean
  contradiction: boolean
  remaining: number
  passes: number
  matchesSolution: boolean
}

/** Pure constraint-propagation solver (no guessing / no backtracking). */
export function solveByLogic(
  numCats: number,
  numItems: number,
  ordCat: number,
  ordValues: readonly number[],
  clues: readonly Clue[],
  solution?: readonly (readonly number[])[],
): SolveResult {
  const grid = createFullMasks(numCats, numItems)
  let passes = 0
  let progress = true
  while (progress && passes < 80) {
    progress = false
    passes += 1

    // 1. Apply every clue rule.
    for (const clue of clues) {
      progress = applyClue(grid, clue, numItems, ordCat, ordValues) || progress
    }

    // 2. Hidden singles (if column j in sub(a,b) only fits row i, match them).
    for (let a = 0; a < numCats; a += 1) {
      for (let b = a + 1; b < numCats; b += 1) {
        for (let i = 0; i < numItems; i += 1) {
          const m = grid[a]![i]![b]!
          if (popCount(m) === 1) {
            progress = fixMatch(grid, numItems, a, i, b, firstBit(m)) || progress
          }
        }
        for (let j = 0; j < numItems; j += 1) {
          const m = grid[b]![j]![a]!
          if (popCount(m) === 1) {
            progress = fixMatch(grid, numItems, a, firstBit(m), b, j) || progress
          }
        }
      }
    }

    // 3. Generalized transitivity: cand(a:i, c) ⊆ ⋃_{j ∈ cand(a:i, b)} cand(b:j, c).
    for (let a = 0; a < numCats; a += 1) {
      for (let i = 0; i < numItems; i += 1) {
        for (let b = 0; b < numCats; b += 1) {
          if (b === a) continue
          const ab = grid[a]![i]![b]!
          for (let c = 0; c < numCats; c += 1) {
            if (c === a || c === b) continue
            let allowed = 0
            for (let j = 0; j < numItems; j += 1) {
              if (ab & (1 << j)) allowed |= grid[b]![j]![c]!
            }
            const cur = grid[a]![i]![c]!
            const drop = cur & ~allowed
            if (drop) {
              for (let k = 0; k < numItems; k += 1) {
                if (drop & (1 << k)) progress = clearPoss(grid, a, i, c, k) || progress
              }
            }
          }
        }
      }
    }

    if (isContradiction(grid, numCats, numItems)) {
      return {
        solved: false,
        contradiction: true,
        remaining: remainingPossibilities(grid, numCats, numItems),
        passes,
        matchesSolution: false,
      }
    }
  }

  const solved = isSolved(grid, numCats, numItems)
  let matchesSolution = solved
  if (solved && solution) {
    for (let a = 0; a < numCats && matchesSolution; a += 1) {
      for (let b = a + 1; b < numCats && matchesSolution; b += 1) {
        for (let i = 0; i < numItems; i += 1) {
          const j = firstBit(grid[a]![i]![b]!)
          if (solution[a]![i] !== solution[b]![j]) {
            matchesSolution = false
            break
          }
        }
      }
    }
  }

  return {
    solved,
    contradiction: false,
    remaining: remainingPossibilities(grid, numCats, numItems),
    passes,
    matchesSolution,
  }
}

function buildCluePool(
  categories: readonly PuzzleCategory[],
  numCats: number,
  numItems: number,
  ordCat: number,
  ordValues: readonly number[],
  solution: readonly (readonly number[])[],
  unitNoun: string,
  rng: () => number,
): Clue[] {
  const pool: Clue[] = []
  const ordCategory = categories[ordCat]!
  const phrase = (t: Term): string => categories[t.cat]!.items[t.idx]!.phrase
  const entityOf = (t: Term): number => solution[t.cat]![t.idx]!
  const ordValOfEntity = (e: number): number => ordValues[solution[ordCat]!.indexOf(e)]!

  let seq = 0
  const nextId = (prefix: string): string => `${prefix}-${seq++}`

  // Helper: pick a random term for a given entity from a non-ordered or specific category set.
  const termForEntity = (e: number, excludeCat?: number, preferNonOrd = false): Term => {
    const cats: number[] = []
    for (let c = 0; c < numCats; c += 1) {
      if (c === excludeCat) continue
      if (preferNonOrd && c === ordCat) continue
      cats.push(c)
    }
    const cat = cats[Math.floor(rng() * cats.length)]!
    return { cat, idx: solution[cat]!.indexOf(e) }
  }

  // 1. Delta clues (ordered category numeric differences) — iconic Puzzle Baron clues.
  for (let eA = 0; eA < numItems; eA += 1) {
    for (let eB = 0; eB < numItems; eB += 1) {
      if (eA === eB) continue
      const diff = ordValOfEntity(eA) - ordValOfEntity(eB)
      if (diff <= 0) continue
      const a = termForEntity(eA, ordCat, true)
      const b = termForEntity(eB, ordCat, true)
      const flip = rng() < 0.5
      const text = flip
        ? `${cap(phrase(a))} was ${ordCategory.deltaMore!(diff)} ${phrase(b)}.`
        : `${cap(phrase(b))} was ${ordCategory.deltaLess!(diff)} ${phrase(a)}.`
      pool.push({ id: nextId('delta'), kind: 'delta', a, b, diff, text })
    }
  }

  // 2. Before / After clues (strict ordering between two distinct entities).
  for (let eA = 0; eA < numItems; eA += 1) {
    for (let eB = 0; eB < numItems; eB += 1) {
      if (eA === eB) continue
      if (ordValOfEntity(eA) >= ordValOfEntity(eB)) continue
      const a = termForEntity(eA, ordCat, true)
      const b = termForEntity(eB, ordCat, true)
      if (rng() < 0.5) {
        pool.push({
          id: nextId('before'),
          kind: 'before',
          a,
          b,
          text: `${cap(phrase(a))} was ${ordCategory.lessWord!} ${phrase(b)}.`,
        })
      } else {
        pool.push({
          id: nextId('before'),
          kind: 'before',
          a,
          b,
          text: `${cap(phrase(b))} was ${ordCategory.moreWord!} ${phrase(a)}.`,
        })
      }
    }
  }

  // 3. Either / Or clues ("Of X and Y, one was P and the other was Q").
  // Prefer same-category pairs for effortless Puzzle Baron readability.
  const eitherAttempts = numItems * numCats * 6
  const seenEither = new Set<string>()
  for (let attempt = 0; attempt < eitherAttempts; attempt += 1) {
    const e1 = Math.floor(rng() * numItems)
    let e2 = Math.floor(rng() * (numItems - 1))
    if (e2 >= e1) e2 += 1
    const cX = Math.floor(rng() * numCats)
    const cY = rng() < 0.8 ? cX : Math.floor(rng() * numCats)
    const cP = Math.floor(rng() * numCats)
    if (cP === cX || cP === cY) continue
    const cQ = rng() < 0.8 ? cP : Math.floor(rng() * numCats)
    if (cQ === cX || cQ === cY) continue
    const x: Term = { cat: cX, idx: solution[cX]!.indexOf(e1) }
    const y: Term = { cat: cY, idx: solution[cY]!.indexOf(e2) }
    const swapped = rng() < 0.5
    const p: Term = { cat: cP, idx: solution[cP]!.indexOf(swapped ? e2 : e1) }
    const q: Term = { cat: cQ, idx: solution[cQ]!.indexOf(swapped ? e1 : e2) }
    const key = [x, y, p, q].map((t) => `${t.cat}:${t.idx}`).sort().join('|')
    if (seenEither.has(key)) continue
    seenEither.add(key)
    pool.push({
      id: nextId('either'),
      kind: 'either',
      x,
      y,
      p,
      q,
      text: `Of ${phrase(x)} and ${phrase(y)}, one was ${phrase(p)} and the other was ${phrase(q)}.`,
    })
  }

  // 4. Distinct-triple clues ("A, B, and C are three different lots.").
  const distinctCount = Math.min(18, numItems * 4)
  for (let attempt = 0; attempt < distinctCount; attempt += 1) {
    const entities = shuffle(Array.from({ length: numItems }, (_, i) => i), rng).slice(0, 3)
    const terms: [Term, Term, Term] = [
      termForEntity(entities[0]!),
      termForEntity(entities[1]!),
      termForEntity(entities[2]!),
    ]
    // Skip if all 3 are in the same category (trivial / already distinct by rules).
    if (terms[0].cat === terms[1].cat && terms[1].cat === terms[2].cat) continue
    pool.push({
      id: nextId('distinct'),
      kind: 'distinct',
      terms,
      text: `${cap(phrase(terms[0]))}, ${phrase(terms[1])}, and ${phrase(terms[2])} are three different ${unitNoun}.`,
    })
  }

  // 5. Direct negative clues (false pairs across distinct categories).
  for (let a = 0; a < numCats; a += 1) {
    for (let b = a + 1; b < numCats; b += 1) {
      for (let i = 0; i < numItems; i += 1) {
        for (let j = 0; j < numItems; j += 1) {
          if (solution[a]![i] === solution[b]![j]) continue
          if (rng() > 0.45) continue
          const tA: Term = { cat: a, idx: i }
          const tB: Term = { cat: b, idx: j }
          const flip = rng() < 0.5
          const first = flip ? tB : tA
          const second = flip ? tA : tB
          pool.push({
            id: nextId('not'),
            kind: 'not',
            a: first,
            b: second,
            text: `${cap(phrase(first))} is not ${phrase(second)}.`,
          })
        }
      }
    }
  }

  // 6. Direct positive clues (fallback / occasional anchor).
  for (let a = 0; a < numCats; a += 1) {
    for (let b = a + 1; b < numCats; b += 1) {
      for (let i = 0; i < numItems; i += 1) {
        const j = solution[b]!.indexOf(solution[a]![i]!)
        const tA: Term = { cat: a, idx: i }
        const tB: Term = { cat: b, idx: j }
        pool.push({
          id: nextId('match'),
          kind: 'match',
          a: tA,
          b: tB,
          text: `${cap(phrase(tA))} is ${phrase(tB)}.`,
        })
      }
    }
  }

  // Double-check every single clue holds against the generated solution.
  return pool.filter((clue) => {
    switch (clue.kind) {
      case 'match': return entityOf(clue.a) === entityOf(clue.b)
      case 'not': return entityOf(clue.a) !== entityOf(clue.b)
      case 'distinct': return new Set(clue.terms.map(entityOf)).size === 3
      case 'before': return ordValOfEntity(entityOf(clue.a)) < ordValOfEntity(entityOf(clue.b))
      case 'delta': return ordValOfEntity(entityOf(clue.a)) - ordValOfEntity(entityOf(clue.b)) === clue.diff
      case 'either': {
        const eX = entityOf(clue.x)
        const eY = entityOf(clue.y)
        const eP = entityOf(clue.p)
        const eQ = entityOf(clue.q)
        return (eX === eP && eY === eQ) || (eX === eQ && eY === eP)
      }
    }
  })
}

const CLUE_STYLE_BONUS: Record<Clue['kind'], number> = {
  delta: 2.2,
  either: 2.0,
  before: 1.9,
  distinct: 1.85,
  not: 1.25,
  match: 0.55,
}

const CLUE_KIND_CAPS: Record<SizeId, Record<Clue['kind'], number>> = {
  small: { delta: 2, either: 2, before: 2, distinct: 1, not: 3, match: 1 },
  medium: { delta: 2, either: 2, before: 2, distinct: 2, not: 4, match: 1 },
  large: { delta: 3, either: 2, before: 3, distinct: 2, not: 5, match: 2 },
}

function buildStory(subject: string, categories: readonly PuzzleCategory[]): string {
  const rest = categories.slice(1).map((c) => c.name.toLowerCase())
  const list = rest.length <= 2
    ? rest.join(' and ')
    : `${rest.slice(0, -1).join(', ')}, and ${rest[rest.length - 1]}`
  return `Match each ${subject} to their ${list}.`
}

function buildPuzzleAttempt(size: SizeId, seed: number): Puzzle | null {
  const spec = sizeSpec(size)
  const rng = createRng(seed)
  const theme = THEMES[Math.floor(rng() * THEMES.length)]!
  const numCats = spec.categories
  const numItems = spec.items
  const ordCat = 1

  const categories: PuzzleCategory[] = theme.categories.slice(0, numCats).map((cat) => {
    const picked = cat.ordered
      ? [...cat.items.slice(0, numItems)]
      : shuffle(cat.items, rng).slice(0, numItems)
    return {
      name: cat.name,
      ordered: !!cat.ordered,
      lessWord: cat.lessWord,
      moreWord: cat.moreWord,
      deltaLess: cat.deltaLess,
      deltaMore: cat.deltaMore,
      items: picked,
    }
  })

  const ordValues = categories[ordCat]!.items.map((item) => item.ordValue ?? 0)
  // Secret mapping: entity 0..numItems-1 is shuffled independently per category.
  const identity = Array.from({ length: numItems }, (_, i) => i)
  const solution: number[][] = categories.map((_, c) => (c === 0 ? identity : shuffle(identity, rng)))

  const pool = shuffle(
    buildCluePool(categories, numCats, numItems, ordCat, ordValues, solution, theme.unitNoun, rng),
    rng,
  )

  const chosen: Clue[] = []
  let currentRemaining = solveByLogic(numCats, numItems, ordCat, ordValues, chosen).remaining
  const caps = CLUE_KIND_CAPS[size]
  const counts: Record<Clue['kind'], number> = {
    delta: 0,
    either: 0,
    before: 0,
    distinct: 0,
    not: 0,
    match: 0,
  }

  for (let round = 0; round < 36 && currentRemaining > 0; round += 1) {
    let bestClue: Clue | null = null
    let bestScore = -1
    let bestRemaining = currentRemaining

    // Evaluate a bounded sample of candidates per step with kind diversity so clues feel rich and varied.
    const available = pool.filter((c) => !chosen.includes(c))
    const cappedSample = available.filter((c) => counts[c.kind] < caps[c.kind]).slice(0, 72)
    const sample = cappedSample.length ? cappedSample : available.slice(0, 72)
    for (const candidate of sample) {
      const res = solveByLogic(numCats, numItems, ordCat, ordValues, [...chosen, candidate])
      if (res.contradiction) continue
      const gain = currentRemaining - res.remaining
      if (gain <= 0) continue
      const diversity = 1 / (1 + counts[candidate.kind] * 0.9)
      const style = CLUE_STYLE_BONUS[candidate.kind] * diversity
      const score = gain * style + rng() * 0.8
      if (score > bestScore) {
        bestScore = score
        bestClue = candidate
        bestRemaining = res.remaining
      }
    }

    if (!bestClue) {
      const fallback = pool.find((c) => !chosen.includes(c) && c.kind === 'match')
      if (!fallback) return null
      chosen.push(fallback)
      counts[fallback.kind] += 1
      currentRemaining = solveByLogic(numCats, numItems, ordCat, ordValues, chosen).remaining
    } else {
      chosen.push(bestClue)
      counts[bestClue.kind] += 1
      currentRemaining = bestRemaining
    }
  }

  const verified = solveByLogic(numCats, numItems, ordCat, ordValues, chosen, solution)
  if (!verified.solved || !verified.matchesSolution) return null

  // Prune redundant clues so every single clue earns its place on the page.
  const minimal = [...chosen]
  for (let i = minimal.length - 1; i >= 0; i -= 1) {
    const without = [...minimal.slice(0, i), ...minimal.slice(i + 1)]
    const check = solveByLogic(numCats, numItems, ordCat, ordValues, without, solution)
    if (check.solved && check.matchesSolution) {
      minimal.splice(i, 1)
    }
  }

  // Re-number clues cleanly after pruning and shuffle presentation order gently.
  const orderedClues = shuffle(minimal, rng).map((clue, idx) => ({ ...clue, id: `c-${idx + 1}` }))

  return {
    size,
    seed: seed >>> 0,
    themeId: theme.id,
    title: theme.title,
    story: buildStory(theme.story, categories),
    unitNoun: theme.unitNoun,
    numCats,
    numItems,
    ordCat,
    ordValues,
    categories,
    solution,
    clues: orderedClues,
  }
}

export function generatePuzzle(size: SizeId, rawSeed = Math.floor(Math.random() * 1_000_000)): Puzzle {
  const baseSeed = Math.abs(Math.trunc(rawSeed)) >>> 0
  for (let offset = 0; offset < 40; offset += 1) {
    const candidate = buildPuzzleAttempt(size, (baseSeed + offset * 2654435761) >>> 0)
    if (candidate) {
      // Keep the requested seed recorded so ?seed=<n> reproduces this exact puzzle.
      return { ...candidate, seed: baseSeed }
    }
  }
  throw new Error(`Could not generate a unique ${size} logic puzzle for seed ${baseSeed}`)
}

export function createGame(size: SizeId, seed?: number): LogicGameState {
  const puzzle = generatePuzzle(size, seed)
  return {
    puzzle,
    marks: {},
    checkedClues: {},
    autoX: true,
    tool: 'cycle',
    status: 'playing',
    elapsedSeconds: 0,
    mistakesFound: 0,
    checkCount: 0,
    hintUsed: false,
    hintCount: 0,
    lastHintKey: null,
    errorKeys: [],
    undoStack: [],
    redoStack: [],
  }
}

function cloneMarks(marks: Record<string, CellMark>): Record<string, CellMark> {
  const out: Record<string, CellMark> = {}
  for (const [k, v] of Object.entries(marks)) out[k] = { value: v.value, auto: v.auto }
  return out
}

function pushUndo(state: LogicGameState): readonly HistorySnapshot[] {
  const snap: HistorySnapshot = {
    marks: cloneMarks(state.marks),
    hintUsed: state.hintUsed,
    hintCount: state.hintCount,
  }
  return [...state.undoStack.slice(-199), snap]
}

/** Recompute all auto-X marks inside a sub-grid while preserving every manual mark. */
function syncAutoXInSubgrid(
  marks: Record<string, CellMark>,
  numItems: number,
  aRaw: number,
  bRaw: number,
): void {
  const a = Math.min(aRaw, bRaw)
  const b = Math.max(aRaw, bRaw)

  // Clear existing auto-X in this sub-grid first.
  for (let i = 0; i < numItems; i += 1) {
    for (let j = 0; j < numItems; j += 1) {
      const k = cellKey(a, i, b, j)
      if (marks[k]?.auto) delete marks[k]
    }
  }

  // Re-apply auto-X from every active O in this sub-grid.
  for (let i = 0; i < numItems; i += 1) {
    for (let j = 0; j < numItems; j += 1) {
      const k = cellKey(a, i, b, j)
      if (marks[k]?.value !== 'o') continue
      for (let m = 0; m < numItems; m += 1) {
        if (m !== j) {
          const rowKey = cellKey(a, i, b, m)
          if (!marks[rowKey]) marks[rowKey] = { value: 'x', auto: true }
        }
        if (m !== i) {
          const colKey = cellKey(a, m, b, j)
          if (!marks[colKey]) marks[colKey] = { value: 'x', auto: true }
        }
      }
    }
  }
}

function hasWon(puzzle: Puzzle, marks: Record<string, CellMark>): boolean {
  for (let a = 0; a < puzzle.numCats; a += 1) {
    for (let b = a + 1; b < puzzle.numCats; b += 1) {
      for (let i = 0; i < puzzle.numItems; i += 1) {
        for (let j = 0; j < puzzle.numItems; j += 1) {
          const mark = marks[cellKey(a, i, b, j)]?.value
          const shouldMatch = isTruePair(puzzle, a, i, b, j)
          if (shouldMatch && mark !== 'o') return false
          if (!shouldMatch && mark === 'o') return false
        }
      }
    }
  }
  return true
}

function fillRemainingX(puzzle: Puzzle, marks: Record<string, CellMark>): void {
  for (let a = 0; a < puzzle.numCats; a += 1) {
    for (let b = a + 1; b < puzzle.numCats; b += 1) {
      for (let i = 0; i < puzzle.numItems; i += 1) {
        for (let j = 0; j < puzzle.numItems; j += 1) {
          const k = cellKey(a, i, b, j)
          if (!marks[k] && !isTruePair(puzzle, a, i, b, j)) {
            marks[k] = { value: 'x', auto: true }
          }
        }
      }
    }
  }
}

export function applyCellAction(
  state: LogicGameState,
  aRaw: number,
  iRaw: number,
  bRaw: number,
  jRaw: number,
  action: 'primary' | 'secondary' | 'x' | 'o' | 'empty',
): LogicGameState {
  if (state.status !== 'playing') return state
  const a = aRaw < bRaw ? aRaw : bRaw
  const i = aRaw < bRaw ? iRaw : jRaw
  const b = aRaw < bRaw ? bRaw : aRaw
  const j = aRaw < bRaw ? jRaw : iRaw
  const key = cellKey(a, i, b, j)
  const existing = state.marks[key]
  const current: MarkValue = existing?.value ?? 'empty'

  let next: MarkValue
  if (action === 'primary') {
    if (state.tool === 'x') next = current === 'x' && !existing?.auto ? 'empty' : 'x'
    else if (state.tool === 'o') next = current === 'o' ? 'empty' : 'o'
    else next = !existing || existing.auto ? 'x' : existing.value === 'x' ? 'o' : 'empty'
  } else if (action === 'secondary') {
    next = current === 'o' ? 'empty' : 'o'
  } else {
    next = action
  }

  if (next === current && !(existing?.auto && next === 'x')) return state

  const marks = cloneMarks(state.marks)
  if (next === 'empty') {
    delete marks[key]
  } else {
    marks[key] = { value: next, auto: false }
  }

  if (state.autoX) {
    syncAutoXInSubgrid(marks, state.puzzle.numItems, a, b)
  }

  const won = hasWon(state.puzzle, marks)
  if (won) fillRemainingX(state.puzzle, marks)

  return {
    ...state,
    marks,
    status: won ? 'won' : 'playing',
    lastHintKey: state.lastHintKey === key ? null : state.lastHintKey,
    errorKeys: state.errorKeys.filter((k) => k !== key),
    undoStack: pushUndo(state),
    redoStack: [],
  }
}

export function setTool(state: LogicGameState, tool: ToolMode): LogicGameState {
  return state.tool === tool ? state : { ...state, tool }
}

export function toggleAutoX(state: LogicGameState): LogicGameState {
  const autoX = !state.autoX
  const marks = cloneMarks(state.marks)
  if (autoX) {
    for (let a = 0; a < state.puzzle.numCats; a += 1) {
      for (let b = a + 1; b < state.puzzle.numCats; b += 1) {
        syncAutoXInSubgrid(marks, state.puzzle.numItems, a, b)
      }
    }
  }
  return { ...state, autoX, marks }
}

export function toggleClueChecked(state: LogicGameState, clueId: string): LogicGameState {
  const checkedClues = { ...state.checkedClues }
  if (checkedClues[clueId]) delete checkedClues[clueId]
  else checkedClues[clueId] = true
  return { ...state, checkedClues }
}

export function undoMove(state: LogicGameState): LogicGameState {
  if (!state.undoStack.length) return state
  const prev = state.undoStack[state.undoStack.length - 1]!
  const currentSnap: HistorySnapshot = {
    marks: cloneMarks(state.marks),
    hintUsed: state.hintUsed,
    hintCount: state.hintCount,
  }
  return {
    ...state,
    marks: cloneMarks(prev.marks),
    hintUsed: prev.hintUsed,
    hintCount: prev.hintCount,
    status: 'playing',
    errorKeys: [],
    lastHintKey: null,
    undoStack: state.undoStack.slice(0, -1),
    redoStack: [...state.redoStack.slice(-199), currentSnap],
  }
}

export function redoMove(state: LogicGameState): LogicGameState {
  if (!state.redoStack.length) return state
  const next = state.redoStack[state.redoStack.length - 1]!
  const currentSnap: HistorySnapshot = {
    marks: cloneMarks(state.marks),
    hintUsed: state.hintUsed,
    hintCount: state.hintCount,
  }
  const marks = cloneMarks(next.marks)
  const won = hasWon(state.puzzle, marks)
  if (won) fillRemainingX(state.puzzle, marks)
  return {
    ...state,
    marks,
    hintUsed: next.hintUsed,
    hintCount: next.hintCount,
    status: won ? 'won' : 'playing',
    errorKeys: [],
    undoStack: [...state.undoStack, currentSnap],
    redoStack: state.redoStack.slice(0, -1),
  }
}

export function checkErrors(state: LogicGameState): LogicGameState {
  const errors: string[] = []
  for (const [key, mark] of Object.entries(state.marks)) {
    const [a, i, b, j] = parseCellKey(key)
    const truth = isTruePair(state.puzzle, a, i, b, j)
    if (mark.value === 'o' && !truth) errors.push(key)
    if (mark.value === 'x' && truth) errors.push(key)
  }
  return {
    ...state,
    errorKeys: errors,
    checkCount: state.checkCount + 1,
    mistakesFound: state.mistakesFound + errors.length,
  }
}

export function revealHint(state: LogicGameState): LogicGameState {
  if (state.status !== 'playing') return state
  const { puzzle } = state
  // First fix a wrong manual mark if one exists; otherwise reveal an unsolved true match.
  let targetKey: string | null = null
  for (let a = 0; a < puzzle.numCats && !targetKey; a += 1) {
    for (let b = a + 1; b < puzzle.numCats && !targetKey; b += 1) {
      for (let i = 0; i < puzzle.numItems && !targetKey; i += 1) {
        const j = puzzle.solution[b]!.indexOf(puzzle.solution[a]![i]!)
        const k = cellKey(a, i, b, j)
        if (state.marks[k]?.value !== 'o') {
          targetKey = k
        }
      }
    }
  }
  if (!targetKey) return state
  const [a, i, b, j] = parseCellKey(targetKey)
  const marks = cloneMarks(state.marks)
  marks[targetKey] = { value: 'o', auto: false }
  if (state.autoX) syncAutoXInSubgrid(marks, puzzle.numItems, a, b)
  const won = hasWon(puzzle, marks)
  if (won) fillRemainingX(puzzle, marks)
  return {
    ...state,
    marks,
    status: won ? 'won' : 'playing',
    hintUsed: true,
    hintCount: state.hintCount + 1,
    lastHintKey: targetKey,
    errorKeys: state.errorKeys.filter((k) => k !== targetKey),
    undoStack: pushUndo(state),
    redoStack: [],
  }
}

export function clearBoard(state: LogicGameState): LogicGameState {
  if (!Object.keys(state.marks).length && state.status === 'playing') return state
  return {
    ...state,
    marks: {},
    status: 'playing',
    errorKeys: [],
    lastHintKey: null,
    undoStack: pushUndo(state),
    redoStack: [],
  }
}

export function tickTimer(state: LogicGameState): LogicGameState {
  if (state.status !== 'playing') return state
  return { ...state, elapsedSeconds: state.elapsedSeconds + 1 }
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

export function countProgress(state: LogicGameState): { placed: number; total: number } {
  const { numCats, numItems } = state.puzzle
  const total = ((numCats * (numCats - 1)) / 2) * numItems
  let placed = 0
  for (const mark of Object.values(state.marks)) {
    if (mark.value === 'o') placed += 1
  }
  return { placed, total }
}
