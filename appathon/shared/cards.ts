/** Card faces and dragging, shared by the two solitaires. */

export interface FaceCard {
  suit: 'clubs' | 'diamonds' | 'hearts' | 'spades'
  rank: number
  faceUp: boolean
}

const SYMBOLS = { clubs: '♣', diamonds: '♦', hearts: '♥', spades: '♠' } as const
const COURTS: Record<number, string> = { 11: '♞', 12: '♛', 13: '♚' }
const LETTERS: Record<number, string> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }

// [column %, row %] for each number card, as on a printed deck.
const L = 32, C = 52, R = 72
const PIPS: Record<number, Array<[number, number]>> = {
  2: [[C, 10], [C, 90]],
  3: [[C, 10], [C, 50], [C, 90]],
  4: [[L, 10], [R, 10], [L, 90], [R, 90]],
  5: [[L, 10], [R, 10], [C, 50], [L, 90], [R, 90]],
  6: [[L, 10], [R, 10], [L, 50], [R, 50], [L, 90], [R, 90]],
  7: [[L, 10], [R, 10], [C, 30], [L, 50], [R, 50], [L, 90], [R, 90]],
  8: [[L, 10], [R, 10], [C, 30], [L, 50], [R, 50], [C, 70], [L, 90], [R, 90]],
  9: [[L, 10], [R, 10], [L, 37], [R, 37], [C, 50], [L, 63], [R, 63], [L, 90], [R, 90]],
  10: [[L, 10], [R, 10], [C, 23], [L, 37], [R, 37], [L, 63], [R, 63], [C, 77], [L, 90], [R, 90]],
}

function span(className: string, text: string): HTMLSpanElement {
  const element = document.createElement('span')
  element.className = className
  element.textContent = text
  return element
}

export function cardName(card: FaceCard): string {
  return `${LETTERS[card.rank] ?? card.rank} of ${card.suit}`
}

export function createCard(card: FaceCard): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = `card ${card.faceUp ? 'up' : 'down'}`
  if (!card.faceUp) {
    button.disabled = true
    button.setAttribute('aria-label', 'Face-down card')
    return button
  }
  const symbol = SYMBOLS[card.suit]
  if (card.suit === 'hearts' || card.suit === 'diamonds') button.classList.add('red')
  button.setAttribute('aria-label', cardName(card))
  const corner = span('corner', LETTERS[card.rank] ?? String(card.rank))
  corner.append(span('', symbol))
  button.append(corner)

  const pips = PIPS[card.rank]
  if (pips) {
    const field = span('pips', '')
    for (const [x, y] of pips) {
      const pip = span(y > 50 ? 'flip' : '', symbol)
      pip.style.left = `${x}%`
      pip.style.top = `${y}%`
      field.append(pip)
    }
    button.append(field, span('big', symbol))
  } else if (card.rank === 1) {
    button.append(span('ace', symbol))
  } else {
    const court = span('court', COURTS[card.rank]!)
    court.append(span('', symbol))
    button.append(court)
  }
  return button
}

/** Fans a column so that even a long one stays inside the space it has. */
export function fanSteps(cards: FaceCard[], cardHeight: number, available: number): { up: number; down: number } {
  const downCount = cards.filter((card) => !card.faceUp).length
  const upCount = Math.max(0, cards.length - downCount - 1)
  // Phones have height to spare, so give fingers more of each card.
  const roomy = available > cardHeight * 6
  const up = cardHeight * (roomy ? 0.42 : 0.29)
  const down = cardHeight * (roomy ? 0.17 : 0.1)
  const needed = up * upCount + down * downCount
  const room = Math.max(0, available - cardHeight)
  const scale = needed > room && needed > 0 ? room / needed : 1
  return { up: up * scale, down: down * scale }
}

interface DragOptions {
  /** Cards that lift with this one, or null when it cannot move. */
  pick: (card: HTMLElement) => HTMLElement[] | null
  drop: (card: HTMLElement, target: HTMLElement | null) => void
}

export function enableCardDrag(board: HTMLElement, { pick, drop }: DragOptions): void {
  board.addEventListener('pointerdown', (down) => {
    if (down.button !== 0 || !down.isPrimary) return
    const card = (down.target as HTMLElement).closest<HTMLElement>('.card.up')
    const lifted = card && pick(card)
    if (!card || !lifted) return

    let ghost: HTMLElement | null = null
    const move = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return
      const dx = event.clientX - down.clientX
      const dy = event.clientY - down.clientY
      if (!ghost) {
        if (Math.hypot(dx, dy) < 7) return
        ghost = document.createElement('div')
        ghost.className = 'drag-ghost'
        ghost.style.cssText = board.style.cssText
        for (const source of lifted) {
          const rect = source.getBoundingClientRect()
          const copy = source.cloneNode(true) as HTMLElement
          copy.classList.remove('selected')
          copy.style.left = `${rect.left}px`
          copy.style.top = `${rect.top}px`
          ghost.append(copy)
          source.style.visibility = 'hidden'
        }
        document.body.append(ghost)
      }
      ghost.style.transform = `translate(${dx}px, ${dy}px)`
    }
    const end = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      if (!ghost) return
      ghost.remove()
      for (const source of lifted) source.style.visibility = ''
      // The browser may still emit a click for this gesture.
      const swallow = (click: Event): void => { click.stopPropagation(); click.preventDefault() }
      window.addEventListener('click', swallow, { capture: true, once: true })
      window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
      const under = event.type === 'pointerup' ? document.elementFromPoint(event.clientX, event.clientY) : null
      drop(card, under?.closest<HTMLElement>('[data-drop]') ?? null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  })
}
