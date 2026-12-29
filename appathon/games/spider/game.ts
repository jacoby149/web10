import { createCard, enableCardDrag, fanSteps } from '../../shared/cards'
import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  canDealRow, createGame, dealRow, findHint, isMovableSequence, moveSequence, undoMove,
  type SpiderHint, type SpiderState, type SuitCount,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const board = $<HTMLElement>('#spider-board')
const status = $<HTMLElement>('#spider-status')
const dealButton = $<HTMLButtonElement>('#spider-deal')
const undoButton = $<HTMLButtonElement>('#spider-undo')
const won = $<HTMLElement>('#spider-won')
const dialog = $<HTMLDialogElement>('#spider-restart-dialog')
const suitButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-suit-count]')]

const suitCount = (value: string | null | undefined): SuitCount => value === '2' ? 2 : value === '4' ? 4 : 1
const deal = (suits: SuitCount): SpiderState => createGame(suits, Math.floor(Math.random() * 2 ** 32))
let state = deal(suitCount(new URLSearchParams(location.search).get('suits')))
let pending: SuitCount = state.suitCount

registerShareProvider(() => {
  const suitLabel = `${state.suitCount}-suit`
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('suits', String(state.suitCount))
  const cleared = state.completedSuits.length
  return {
    title: state.won ? `Cleared ${suitLabel} in ${state.moves} moves · Spider` : `Spider Solitaire (${suitLabel})`,
    description: state.won
      ? `Score ${state.score} · All 8 runs cleared in ${state.moves} moves.`
      : `${cleared}/8 runs cleared · ${state.moves} moves · Score ${state.score}.`,
    url: url.href,
    text: state.won
      ? `Beat ${suitLabel} Spider Solitaire in ${state.moves} moves (score ${state.score}) on web10!`
      : cleared > 0
        ? `${cleared}/8 runs cleared in ${suitLabel} Spider Solitaire on web10!`
        : `Playing ${suitLabel} Spider Solitaire on web10 games!`,
    captureImage: undefined, // DOM-rendered cards; use crisp Spider og-image card
  }
})
let hint: SpiderHint | null = null
let toastTimer = 0

function say(message: string): void {
  status.textContent = message
  status.classList.add('show')
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => status.classList.remove('show'), 2200)
}

function locate(card: HTMLElement): [number, number] {
  const [column, index] = card.dataset.card!.split(':').map(Number)
  return [column!, index!]
}

/** Same suit first, then any fit, then an empty column. */
function bestMove(column: number, index: number): SpiderState {
  const moving = state.tableau[column]![index]!
  const rank = (target: number): number => {
    const top = state.tableau[target]!.at(-1)
    return !top ? 2 : top.suit === moving.suit ? 0 : 1
  }
  const targets = Array.from({ length: 10 }, (_, i) => i).sort((a, b) => rank(a) - rank(b))
  for (const target of targets) {
    if (index === 0 && state.tableau[target]!.length === 0) continue
    const next = moveSequence(state, column, index, target)
    if (next !== state) return next
  }
  return state
}

function render(): void {
  const cardWidth = Math.floor(Math.min(104, (board.clientWidth - 9 * 3) / 10, board.clientHeight / 4.6))
  board.style.setProperty('--card-w', `${cardWidth}px`)
  board.replaceChildren(...state.tableau.map((cards, column) => {
    const pile = document.createElement('div')
    pile.className = 'pile'
    pile.dataset.drop = String(column)
    if (cards.length === 0) {
      const slot = document.createElement('div')
      slot.className = `slot${hint?.toCol === column ? ' hint' : ''}`
      pile.append(slot)
    }
    const steps = fanSteps(cards, cardWidth * 1.4, board.clientHeight - 8)
    let top = 0
    cards.forEach((card, index) => {
      const element = createCard(card)
      element.style.top = `${top}px`
      if (card.faceUp) element.dataset.card = `${column}:${index}`
      if (hint && ((hint.fromCol === column && index >= hint.fromIndex) || (hint.toCol === column && index === cards.length - 1))) element.classList.add('hint')
      pile.append(element)
      top += card.faceUp ? steps.up : steps.down
    })
    return pile
  }))
  $('#spider-score').textContent = String(state.score)
  $('#spider-moves').textContent = String(state.moves)
  $('#spider-sets').textContent = `${state.completedSuits.length}/8`
  const rows = state.stock.length / 10
  dealButton.textContent = `Deal ${rows}`
  dealButton.setAttribute('aria-label', `Deal a row, ${rows} left`)
  dealButton.disabled = rows === 0
  undoButton.disabled = state.undoStack.length === 0 || state.won
  won.hidden = !state.won
  suitButtons.forEach((button) => button.setAttribute('aria-pressed', String(suitCount(button.dataset.suitCount) === state.suitCount)))
}

function commit(next: SpiderState): boolean {
  if (next === state) return false
  if (next.completedSuits.length > state.completedSuits.length) say('Run cleared')
  state = next
  hint = null
  render()
  return true
}

function start(suits: SuitCount): void {
  state = deal(suits)
  hint = null
  const url = new URL(location.href)
  url.searchParams.set('suits', String(suits))
  history.replaceState(null, '', url)
  render()
  console.info('[games-spider] new deal', { suits })
}

function requestNew(suits: SuitCount): void {
  pending = suits
  if (state.moves > 0 && !state.won) ask(dialog)
  else start(suits)
}

function dealNext(): void {
  const check = canDealRow(state)
  if (check.ok) commit(dealRow(state))
  else say(state.stock.length ? 'Put a card in every column first' : 'No rows left')
}

function showHint(): void {
  hint = findHint(state)
  render()
  say(hint ? 'Try this one' : canDealRow(state).ok ? 'No moves here. Deal a row' : 'No moves here. Try undo')
}

board.addEventListener('click', (event) => {
  const card = (event.target as HTMLElement).closest<HTMLElement>('[data-card]')
  if (!card) return
  const [column, index] = locate(card)
  if (commit(bestMove(column, index))) return
  card.classList.remove('nope')
  void card.offsetWidth
  card.classList.add('nope')
})
enableCardDrag(board, {
  pick: (card) => {
    const [column, index] = locate(card)
    if (!isMovableSequence(state.tableau[column]!, index)) return null
    return [...card.parentElement!.querySelectorAll<HTMLElement>('.card')].slice(index)
  },
  drop: (card, target) => {
    if (target) commit(moveSequence(state, ...locate(card), Number(target.dataset.drop)))
  },
})
dealButton.addEventListener('click', dealNext)
undoButton.addEventListener('click', () => commit(undoMove(state)))
$('#spider-hint').addEventListener('click', showHint)
$('#spider-restart').addEventListener('click', () => requestNew(state.suitCount))
$('#spider-again').addEventListener('click', () => start(state.suitCount))
dialog.addEventListener('close', () => { if (dialog.returnValue === 'restart') start(pending) })
suitButtons.forEach((button) => button.addEventListener('click', () => {
  const suits = suitCount(button.dataset.suitCount)
  if (suits !== state.suitCount) requestNew(suits)
}))
window.addEventListener('keydown', (event) => {
  if (dialogOpen() || state.won) return
  const key = event.key.toLowerCase()
  if (key === 'u' || (key === 'z' && (event.metaKey || event.ctrlKey))) { event.preventDefault(); commit(undoMove(state)) }
  else if (event.metaKey || event.ctrlKey) return
  else if (key === 'd') dealNext()
  else if (key === 'h') showHint()
})
new ResizeObserver(render).observe(board)
render()
console.info('[games-spider] ready', { suits: state.suitCount })
