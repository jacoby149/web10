export type Suit = 'clubs' | 'diamonds' | 'hearts' | 'spades'
export type DrawMode = 1 | 3

export interface Card {
  id: string
  suit: Suit
  rank: number // 1 (Ace) .. 13 (King)
  faceUp: boolean
}

export interface KlondikeSnapshot {
  stock: Card[]
  waste: Card[]
  foundations: [Card[], Card[], Card[], Card[]]
  tableau: [Card[], Card[], Card[], Card[], Card[], Card[], Card[]]
  moves: number
  score: number
}

export interface KlondikeState extends KlondikeSnapshot {
  drawMode: DrawMode
  seed: number
  won: boolean
  undoStack: KlondikeSnapshot[]
}

export type CardLocation =
  | { zone: 'waste' }
  | { zone: 'foundation'; index: number }
  | { zone: 'tableau'; column: number; cardIndex: number }

export const SUITS: Suit[] = ['clubs', 'diamonds', 'hearts', 'spades']
export const SUIT_SYMBOLS: Record<Suit, string> = {
  clubs: '♣',
  diamonds: '♦',
  hearts: '♥',
  spades: '♠',
}

export function isRed(suit: Suit): boolean {
  return suit === 'diamonds' || suit === 'hearts'
}

export function formatRank(rank: number): string {
  if (rank === 1) return 'A'
  if (rank === 11) return 'J'
  if (rank === 12) return 'Q'
  if (rank === 13) return 'K'
  return String(rank)
}

export function formatCard(card: Pick<Card, 'suit' | 'rank'>): string {
  return `${formatRank(card.rank)}${SUIT_SYMBOLS[card.suit]}`
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function createDeck(seed: number): Card[] {
  const deck: Card[] = []
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({ id: `${suit}-${rank}`, suit, rank, faceUp: false })
    }
  }
  const rng = createRng(seed)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = deck[i]!
    deck[i] = deck[j]!
    deck[j] = tmp
  }
  return deck
}

function cloneCards(cards: Card[]): Card[] {
  return cards.map((card) => ({ ...card }))
}

function snapshotOf(state: KlondikeSnapshot): KlondikeSnapshot {
  return {
    stock: cloneCards(state.stock),
    waste: cloneCards(state.waste),
    foundations: [
      cloneCards(state.foundations[0]),
      cloneCards(state.foundations[1]),
      cloneCards(state.foundations[2]),
      cloneCards(state.foundations[3]),
    ],
    tableau: [
      cloneCards(state.tableau[0]),
      cloneCards(state.tableau[1]),
      cloneCards(state.tableau[2]),
      cloneCards(state.tableau[3]),
      cloneCards(state.tableau[4]),
      cloneCards(state.tableau[5]),
      cloneCards(state.tableau[6]),
    ],
    moves: state.moves,
    score: state.score,
  }
}

function pushUndo(state: KlondikeState): KlondikeSnapshot[] {
  const next = [...state.undoStack, snapshotOf(state)]
  return next.length > 100 ? next.slice(next.length - 100) : next
}

function isWon(foundations: [Card[], Card[], Card[], Card[]]): boolean {
  return foundations.every((pile) => pile.length === 13)
}

export function createGame(drawMode: DrawMode = 1, seed = 2026): KlondikeState {
  const deck = createDeck(seed)
  const tableau: [Card[], Card[], Card[], Card[], Card[], Card[], Card[]] = [[], [], [], [], [], [], []]
  let cursor = 0
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row <= col; row++) {
      const card = deck[cursor++]!
      tableau[col]!.push({ ...card, faceUp: row === col })
    }
  }
  const stock = deck.slice(cursor).map((card) => ({ ...card, faceUp: false }))
  return {
    drawMode,
    seed: seed >>> 0,
    stock,
    waste: [],
    foundations: [[], [], [], []],
    tableau,
    moves: 0,
    score: 0,
    won: false,
    undoStack: [],
  }
}

export function canMoveToFoundation(card: Card, pile: Card[]): boolean {
  if (pile.length === 0) return card.rank === 1
  const top = pile[pile.length - 1]!
  return top.suit === card.suit && card.rank === top.rank + 1
}

export function canMoveToTableau(card: Card, column: Card[]): boolean {
  if (column.length === 0) return card.rank === 13
  const top = column[column.length - 1]!
  return top.faceUp && isRed(card.suit) !== isRed(top.suit) && card.rank === top.rank - 1
}

export function drawFromStock(state: KlondikeState): KlondikeState {
  if (state.won) return state
  if (state.stock.length === 0 && state.waste.length === 0) return state

  const nextUndo = pushUndo(state)
  const snap = snapshotOf(state)

  if (state.stock.length === 0) {
    // Recycle waste back into stock in original order
    snap.stock = snap.waste.reverse().map((card) => ({ ...card, faceUp: false }))
    snap.waste = []
    snap.moves += 1
    snap.score = Math.max(0, snap.score - 20)
    return { ...state, ...snap, won: false, undoStack: nextUndo }
  }

  const count = Math.min(state.drawMode, snap.stock.length)
  for (let i = 0; i < count; i++) {
    const card = snap.stock.pop()!
    snap.waste.push({ ...card, faceUp: true })
  }
  snap.moves += 1
  return { ...state, ...snap, won: false, undoStack: nextUndo }
}

function getMovableRun(state: KlondikeState, from: CardLocation): Card[] | null {
  if (from.zone === 'waste') {
    if (state.waste.length === 0) return null
    return [state.waste[state.waste.length - 1]!]
  }
  if (from.zone === 'foundation') {
    const pile = state.foundations[from.index]
    if (!pile || pile.length === 0) return null
    return [pile[pile.length - 1]!]
  }
  const col = state.tableau[from.column]
  if (!col || from.cardIndex < 0 || from.cardIndex >= col.length) return null
  const run = col.slice(from.cardIndex)
  if (!run[0]!.faceUp) return null
  for (let i = 0; i < run.length - 1; i++) {
    const upper = run[i]!
    const lower = run[i + 1]!
    if (!lower.faceUp || isRed(upper.suit) === isRed(lower.suit) || upper.rank !== lower.rank + 1) {
      return null
    }
  }
  return run
}

function flipTopIfNeeded(column: Card[]): boolean {
  if (column.length > 0 && !column[column.length - 1]!.faceUp) {
    column[column.length - 1]!.faceUp = true
    return true
  }
  return false
}

export function moveToFoundation(state: KlondikeState, from: CardLocation, foundationIndex?: number): KlondikeState {
  if (state.won) return state
  const run = getMovableRun(state, from)
  if (!run || run.length !== 1) return state
  const card = run[0]!

  const targets = foundationIndex !== undefined ? [foundationIndex] : [0, 1, 2, 3]
  const chosen = targets.find((idx) => {
    const pile = state.foundations[idx]
    return pile !== undefined && canMoveToFoundation(card, pile)
  })
  if (chosen === undefined) return state
  if (from.zone === 'foundation' && from.index === chosen) return state

  const nextUndo = pushUndo(state)
  const snap = snapshotOf(state)
  let deltaScore = 10

  if (from.zone === 'waste') {
    snap.foundations[chosen]!.push(snap.waste.pop()!)
  } else if (from.zone === 'foundation') {
    snap.foundations[chosen]!.push(snap.foundations[from.index]!.pop()!)
    deltaScore = 0
  } else {
    const col = snap.tableau[from.column]!
    snap.foundations[chosen]!.push(col.pop()!)
    if (flipTopIfNeeded(col)) deltaScore += 5
  }

  snap.moves += 1
  snap.score = Math.max(0, snap.score + deltaScore)
  return { ...state, ...snap, won: isWon(snap.foundations), undoStack: nextUndo }
}

export function moveToTableau(state: KlondikeState, from: CardLocation, targetColumn: number): KlondikeState {
  if (state.won) return state
  const dest = state.tableau[targetColumn]
  if (!dest) return state
  if (from.zone === 'tableau' && from.column === targetColumn) return state

  const run = getMovableRun(state, from)
  if (!run || run.length === 0) return state
  if (!canMoveToTableau(run[0]!, dest)) return state

  const nextUndo = pushUndo(state)
  const snap = snapshotOf(state)
  const destCol = snap.tableau[targetColumn]!
  let deltaScore = 0

  if (from.zone === 'waste') {
    destCol.push(snap.waste.pop()!)
    deltaScore = 5
  } else if (from.zone === 'foundation') {
    destCol.push(snap.foundations[from.index]!.pop()!)
    deltaScore = -10
  } else {
    const srcCol = snap.tableau[from.column]!
    const moved = srcCol.splice(from.cardIndex)
    destCol.push(...moved)
    if (flipTopIfNeeded(srcCol)) deltaScore = 5
  }

  snap.moves += 1
  snap.score = Math.max(0, snap.score + deltaScore)
  return { ...state, ...snap, won: isWon(snap.foundations), undoStack: nextUndo }
}

export function autoMoveOneToFoundation(state: KlondikeState): KlondikeState {
  if (state.won) return state
  if (state.waste.length > 0) {
    const next = moveToFoundation(state, { zone: 'waste' })
    if (next !== state) return next
  }
  for (let col = 0; col < 7; col++) {
    const pile = state.tableau[col]!
    if (pile.length === 0) continue
    const next = moveToFoundation(state, { zone: 'tableau', column: col, cardIndex: pile.length - 1 })
    if (next !== state) return next
  }
  return state
}

export function canAutoComplete(state: KlondikeState): boolean {
  if (state.won) return false
  if (state.stock.length > 0 || state.waste.length > 0) return false
  return state.tableau.every((col) => col.every((card) => card.faceUp))
}

export function autoComplete(state: KlondikeState): KlondikeState {
  let current = state
  for (let guard = 0; guard < 52; guard++) {
    const next = autoMoveOneToFoundation(current)
    if (next === current || next.won) return next
    current = next
  }
  return current
}

export function undoMove(state: KlondikeState): KlondikeState {
  if (state.undoStack.length === 0) return state
  const previous = state.undoStack[state.undoStack.length - 1]!
  return {
    ...state,
    ...snapshotOf(previous),
    won: isWon(previous.foundations),
    undoStack: state.undoStack.slice(0, -1),
  }
}

export function countFoundationCards(state: KlondikeState): number {
  return state.foundations.reduce((sum, pile) => sum + pile.length, 0)
}
