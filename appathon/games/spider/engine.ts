export type Suit = 'spades' | 'hearts' | 'clubs' | 'diamonds'
export type SuitCount = 1 | 2 | 4

export interface SpiderCard {
  id: string
  suit: Suit
  rank: number // 1 (Ace) .. 13 (King)
  faceUp: boolean
}

export interface SpiderSnapshot {
  tableau: SpiderCard[][]
  stock: SpiderCard[]
  completedSuits: Suit[]
  moves: number
  score: number
}

export interface SpiderState extends SpiderSnapshot {
  suitCount: SuitCount
  seed: number
  won: boolean
  undoStack: SpiderSnapshot[]
}

export interface SpiderHint {
  fromCol: number
  fromIndex: number
  toCol: number
}

export const SUIT_SYMBOLS: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  clubs: '♣',
  diamonds: '♦',
}

export function isRed(suit: Suit): boolean {
  return suit === 'hearts' || suit === 'diamonds'
}

export function formatRank(rank: number): string {
  if (rank === 1) return 'A'
  if (rank === 11) return 'J'
  if (rank === 12) return 'Q'
  if (rank === 13) return 'K'
  return String(rank)
}

export function formatCard(card: Pick<SpiderCard, 'suit' | 'rank'>): string {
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

export function suitsForMode(suitCount: SuitCount): Suit[] {
  if (suitCount === 1) return ['spades', 'spades', 'spades', 'spades', 'spades', 'spades', 'spades', 'spades']
  if (suitCount === 2) return ['spades', 'spades', 'spades', 'spades', 'hearts', 'hearts', 'hearts', 'hearts']
  return ['spades', 'spades', 'hearts', 'hearts', 'clubs', 'clubs', 'diamonds', 'diamonds']
}

export function createDeck(suitCount: SuitCount, seed: number): SpiderCard[] {
  const suits = suitsForMode(suitCount)
  const deck: SpiderCard[] = []
  suits.forEach((suit, setIndex) => {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({ id: `s${setIndex}-${suit}-${rank}`, suit, rank, faceUp: false })
    }
  })
  const rng = createRng(seed)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = deck[i]!
    deck[i] = deck[j]!
    deck[j] = tmp
  }
  return deck
}

function cloneCards(cards: SpiderCard[]): SpiderCard[] {
  return cards.map((card) => ({ ...card }))
}

function snapshotOf(state: SpiderSnapshot): SpiderSnapshot {
  return {
    tableau: state.tableau.map(cloneCards),
    stock: cloneCards(state.stock),
    completedSuits: [...state.completedSuits],
    moves: state.moves,
    score: state.score,
  }
}

function pushUndo(state: SpiderState): SpiderSnapshot[] {
  const next = [...state.undoStack, snapshotOf(state)]
  return next.length > 100 ? next.slice(next.length - 100) : next
}

export function createGame(suitCount: SuitCount = 1, seed = 404): SpiderState {
  const deck = createDeck(suitCount, seed)
  const tableau: SpiderCard[][] = Array.from({ length: 10 }, () => [])
  let cursor = 0
  for (let col = 0; col < 10; col++) {
    const count = col < 4 ? 6 : 5
    for (let row = 0; row < count; row++) {
      const card = deck[cursor++]!
      tableau[col]!.push({ ...card, faceUp: row === count - 1 })
    }
  }
  const stock = deck.slice(cursor).map((card) => ({ ...card, faceUp: false }))
  return {
    suitCount,
    seed: seed >>> 0,
    tableau,
    stock,
    completedSuits: [],
    moves: 0,
    score: 500,
    won: false,
    undoStack: [],
  }
}

export function isMovableSequence(column: SpiderCard[], startIndex: number): boolean {
  if (startIndex < 0 || startIndex >= column.length) return false
  if (!column[startIndex]!.faceUp) return false
  const suit = column[startIndex]!.suit
  for (let i = startIndex; i < column.length - 1; i++) {
    const upper = column[i]!
    const lower = column[i + 1]!
    if (!lower.faceUp || lower.suit !== suit || upper.rank !== lower.rank + 1) {
      return false
    }
  }
  return true
}

export function canDropOnColumn(movingTop: SpiderCard, destination: SpiderCard[]): boolean {
  if (destination.length === 0) return true
  const target = destination[destination.length - 1]!
  return target.faceUp && movingTop.rank === target.rank - 1
}

function flipTop(column: SpiderCard[]): void {
  if (column.length > 0 && !column[column.length - 1]!.faceUp) {
    column[column.length - 1]!.faceUp = true
  }
}

function clearCompletedRuns(snap: SpiderSnapshot): void {
  for (const col of snap.tableau) {
    if (col.length < 13) continue
    const start = col.length - 13
    const first = col[start]!
    if (first.rank !== 13 || !first.faceUp) continue
    if (!isMovableSequence(col, start)) continue
    if (col[col.length - 1]!.rank !== 1) continue
    col.splice(start, 13)
    snap.completedSuits.push(first.suit)
    snap.score += 100
    flipTop(col)
  }
}

export function moveSequence(state: SpiderState, fromCol: number, fromIndex: number, toCol: number): SpiderState {
  if (state.won || fromCol === toCol) return state
  const src = state.tableau[fromCol]
  const dest = state.tableau[toCol]
  if (!src || !dest) return state
  if (!isMovableSequence(src, fromIndex)) return state
  if (!canDropOnColumn(src[fromIndex]!, dest)) return state

  const nextUndo = pushUndo(state)
  const snap = snapshotOf(state)
  const moving = snap.tableau[fromCol]!.splice(fromIndex)
  snap.tableau[toCol]!.push(...moving)
  flipTop(snap.tableau[fromCol]!)
  snap.moves += 1
  snap.score = Math.max(0, snap.score - 1)
  clearCompletedRuns(snap)

  return {
    ...state,
    ...snap,
    won: snap.completedSuits.length === 8,
    undoStack: nextUndo,
  }
}

export function canDealRow(state: SpiderState): { ok: boolean; reason?: string } {
  if (state.won) return { ok: false, reason: 'Deal already won.' }
  if (state.stock.length === 0) return { ok: false, reason: 'No cards left in stock.' }
  if (state.tableau.some((col) => col.length === 0)) {
    return { ok: false, reason: 'Fill every empty column before dealing a new row.' }
  }
  return { ok: true }
}

export function dealRow(state: SpiderState): SpiderState {
  if (!canDealRow(state).ok) return state
  const nextUndo = pushUndo(state)
  const snap = snapshotOf(state)
  for (let col = 0; col < 10; col++) {
    const card = snap.stock.pop()
    if (!card) break
    snap.tableau[col]!.push({ ...card, faceUp: true })
  }
  snap.moves += 1
  clearCompletedRuns(snap)
  return {
    ...state,
    ...snap,
    won: snap.completedSuits.length === 8,
    undoStack: nextUndo,
  }
}

export function undoMove(state: SpiderState): SpiderState {
  if (state.undoStack.length === 0) return state
  const previous = state.undoStack[state.undoStack.length - 1]!
  return {
    ...state,
    ...snapshotOf(previous),
    won: previous.completedSuits.length === 8,
    undoStack: state.undoStack.slice(0, -1),
  }
}

export function findHint(state: SpiderState): SpiderHint | null {
  let fallback: SpiderHint | null = null
  for (let fromCol = 0; fromCol < 10; fromCol++) {
    const col = state.tableau[fromCol]!
    for (let i = 0; i < col.length; i++) {
      if (!isMovableSequence(col, i)) continue
      const movingTop = col[i]!
      const prev = i > 0 ? col[i - 1] : null
      for (let toCol = 0; toCol < 10; toCol++) {
        if (toCol === fromCol) continue
        const dest = state.tableau[toCol]!
        if (!canDropOnColumn(movingTop, dest)) continue
        // Avoid pointless move of whole column to empty column
        if (dest.length === 0 && i === 0) continue
        const destTop = dest[dest.length - 1]
        if (destTop && destTop.suit === movingTop.suit) {
          // Prefer building same-suit runs
          if (prev && prev.faceUp && prev.suit === movingTop.suit && prev.rank === movingTop.rank + 1) continue
          return { fromCol, fromIndex: i, toCol }
        }
        if (!fallback && (!prev || !prev.faceUp || prev.rank !== movingTop.rank + 1)) {
          fallback = { fromCol, fromIndex: i, toCol }
        }
      }
      break // only check the longest movable run from this column
    }
  }
  return fallback
}
