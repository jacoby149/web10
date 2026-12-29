import { cardName, createCard, enableCardDrag, fanSteps } from '../../shared/cards'
import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  autoMoveOneToFoundation, canAutoComplete, createGame, drawFromStock, formatCard, isRed, moveToFoundation, moveToTableau, SUIT_SYMBOLS, SUITS, undoMove,
  type CardLocation, type DrawMode, type KlondikeState,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const board = $<HTMLElement>('#solitaire-board')
const status = $<HTMLElement>('#solitaire-status')
const undoButton = $<HTMLButtonElement>('#solitaire-undo')
const finishButton = $<HTMLButtonElement>('#solitaire-autocomplete')
const won = $<HTMLElement>('#solitaire-won')
const dialog = $<HTMLDialogElement>('#solitaire-restart-dialog')
const drawButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-draw-mode]')]

registerShareProvider(() => {
  const mode = state.drawMode === 3 ? 'Draw 3' : 'Draw 1'
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('draw', String(state.drawMode))
  return {
    title: state.won ? `Won ${mode} in ${state.moves} moves · Solitaire` : `Solitaire (${mode})`,
    description: state.won
      ? `Score ${state.score} · ${state.moves} moves on Klondike ${mode}.`
      : `Klondike ${mode} on green felt.`,
    url: url.href,
    text: state.won
      ? `Won ${mode} Solitaire in ${state.moves} moves (score ${state.score}) on web10!`
      : `Playing ${mode} Solitaire on web10 games!`,
    captureImage: undefined, // DOM-rendered cards; use crisp Solitaire og-image card
  }
})

const deal = (mode: DrawMode): KlondikeState => createGame(mode, Math.floor(Math.random() * 2 ** 32))
let state = deal(new URLSearchParams(location.search).get('draw') === '3' ? 3 : 1)
let pending: DrawMode = state.drawMode
let finishing = 0
let cascade = 0

/** Locations travel through the DOM as "w", "f2" or "t4:7". */
function parse(key: string | undefined): CardLocation | null {
  if (!key) return null
  if (key === 'w') return { zone: 'waste' }
  const [pile, card] = key.slice(1).split(':').map(Number)
  if (key[0] === 'f') return { zone: 'foundation', index: pile! }
  return { zone: 'tableau', column: pile!, cardIndex: card ?? 0 }
}

function place(from: CardLocation, target: string | undefined): KlondikeState {
  const to = parse(target)
  if (to?.zone === 'foundation') return moveToFoundation(state, from, to.index)
  if (to?.zone === 'tableau') return moveToTableau(state, from, to.column)
  return state
}

/** Foundation first, then a built column, then an empty one. */
function bestMove(from: CardLocation): KlondikeState {
  if (from.zone !== 'foundation') {
    const up = moveToFoundation(state, from)
    if (up !== state) return up
  }
  for (const wantEmpty of [false, true]) {
    // Shifting a King from one empty column to another achieves nothing.
    if (wantEmpty && from.zone === 'tableau' && from.cardIndex === 0) break
    for (let column = 0; column < 7; column += 1) {
      if ((state.tableau[column]!.length === 0) !== wantEmpty) continue
      const next = moveToTableau(state, from, column)
      if (next !== state) return next
    }
  }
  return state
}

function slot(label: string, text: string): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'slot'
  element.textContent = text
  element.setAttribute('aria-label', label)
  return element
}

function render(): void {
  const width = board.clientWidth
  const height = board.clientHeight
  const cardWidth = Math.floor(Math.min(128, (width - 6 * 5) / 7, height / 5.6))
  const cardHeight = cardWidth * 1.4
  board.style.setProperty('--card-w', `${cardWidth}px`)

  const stock = slot(state.stock.length ? `Draw from stock, ${state.stock.length} left` : 'Turn the waste over', state.stock.length ? '' : '↻')
  stock.className = `stock ${state.stock.length ? 'card down' : 'slot'}`
  stock.dataset.action = 'draw'
  const waste = document.createElement('div')
  waste.className = 'waste'
  const visible = state.waste.slice(state.drawMode === 3 ? -3 : -1)
  visible.forEach((card, index) => {
    const element = createCard(card)
    // Fanned toward the empty gap before the foundations.
    element.style.left = `${index * cardWidth * 0.36}px`
    if (index === visible.length - 1) element.dataset.card = 'w'
    else { element.tabIndex = -1; element.disabled = true }
    waste.append(element)
  })
  const foundations = state.foundations.map((pile, index) => {
    const card = pile.at(-1)
    const element = card ? createCard(card) : slot(`Empty foundation ${index + 1}`, SUIT_SYMBOLS[SUITS[index]!])
    if (card) element.dataset.card = `f${index}`
    element.dataset.drop = `f${index}`
    element.classList.add(`f${index}`)
    return element
  })
  const room = height - cardHeight - cardWidth * 0.2 - 8
  const columns = state.tableau.map((cards, column) => {
    const pile = document.createElement('div')
    pile.className = 'pile'
    pile.dataset.drop = `t${column}`
    if (cards.length === 0) pile.append(slot(`Empty column ${column + 1}`, ''))
    const steps = fanSteps(cards, cardHeight, room)
    let top = 0
    cards.forEach((card, index) => {
      const element = createCard(card)
      element.style.top = `${top}px`
      if (card.faceUp) element.dataset.card = `t${column}:${index}`
      pile.append(element)
      top += card.faceUp ? steps.up : steps.down
    })
    return pile
  })
  board.replaceChildren(stock, waste, ...foundations, ...columns)

  $('#solitaire-score').textContent = String(state.score)
  $('#solitaire-moves').textContent = String(state.moves)
  undoButton.disabled = state.undoStack.length === 0 || state.won
  finishButton.hidden = !canAutoComplete(state) || finishing !== 0
  drawButtons.forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.drawMode) === state.drawMode)))
}

function celebrate(): void {
  won.hidden = false
  const canvas = $<HTMLCanvasElement>('#solitaire-cascade')
  const ctx = canvas.getContext('2d')!
  canvas.width = window.innerWidth
  canvas.height = window.innerHeight
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const cardWidth = parseFloat(board.style.getPropertyValue('--card-w'))
  const cardHeight = cardWidth * 1.4
  const starts = [...board.querySelectorAll('[data-drop^="f"]')].map((element) => element.getBoundingClientRect())
  const queue = Array.from({ length: 52 }, (_, i) => ({ card: state.foundations[i % 4]![12 - Math.floor(i / 4)]!, start: starts[i % 4]! }))
  let flying: { x: number; y: number; vx: number; vy: number; label: string; color: string } | null = null
  const fly = (): void => {
    for (let step = 0; step < 2; step += 1) {
      if (!flying || flying.x < -cardWidth || flying.x > canvas.width) {
        const next = queue.shift()
        if (!next) return
        flying = { x: next.start.left, y: next.start.top, vx: (Math.random() < 0.7 ? -1 : 1) * (2 + Math.random() * 5), vy: -Math.random() * 6, label: formatCard(next.card), color: isRed(next.card.suit) ? '#c4161c' : '#1c1b1a' }
      }
      flying.vy += 0.6
      flying.x += flying.vx
      flying.y += flying.vy
      if (flying.y > canvas.height - cardHeight) { flying.y = canvas.height - cardHeight; flying.vy *= -0.82 }
      ctx.fillStyle = '#fffdf6'
      ctx.strokeStyle = 'rgb(0 0 0 / 0.5)'
      ctx.beginPath()
      ctx.roundRect(flying.x, flying.y, cardWidth, cardHeight, cardWidth * 0.075)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = flying.color
      ctx.font = `700 ${cardWidth * 0.34}px Georgia, serif`
      ctx.fillText(flying.label, flying.x + cardWidth * 0.08, flying.y + cardWidth * 0.36)
    }
    cascade = window.requestAnimationFrame(fly)
  }
  fly()
}

function commit(next: KlondikeState, message: string): boolean {
  if (next === state) return false
  state = next
  status.textContent = message
  render()
  if (state.won) { console.info('[games-solitaire] won', { moves: state.moves }); celebrate() }
  return true
}

function start(mode: DrawMode): void {
  window.clearInterval(finishing)
  window.cancelAnimationFrame(cascade)
  finishing = 0
  won.hidden = true
  state = deal(mode)
  const url = new URL(location.href)
  url.searchParams.set('draw', String(mode))
  history.replaceState(null, '', url)
  render()
  console.info('[games-solitaire] new deal', { mode })
}

function requestNew(mode: DrawMode): void {
  pending = mode
  if (state.moves > 0 && !state.won) ask(dialog)
  else start(mode)
}

board.addEventListener('click', (event) => {
  if (finishing) return
  const target = event.target as HTMLElement
  if (target.closest('[data-action="draw"]')) { commit(drawFromStock(state), 'Drew.'); return }
  const card = target.closest<HTMLElement>('[data-card]')
  const from = parse(card?.dataset.card)
  if (!card || !from) return
  if (!commit(bestMove(from), 'Moved.')) {
    status.textContent = 'No move for that card.'
    card.classList.remove('nope')
    void card.offsetWidth
    card.classList.add('nope')
  }
})
enableCardDrag(board, {
  pick: (card) => {
    const from = finishing ? null : parse(card.dataset.card)
    if (!from) return null
    if (from.zone !== 'tableau') return [card]
    return [...card.parentElement!.querySelectorAll<HTMLElement>('.card')].slice(from.cardIndex)
  },
  drop: (card, target) => {
    const from = parse(card.dataset.card)
    if (from) commit(place(from, target?.dataset.drop), 'Moved.')
  },
})

const undo = (): void => { if (!finishing && !state.won) commit(undoMove(state), 'Undone.') }
undoButton.addEventListener('click', undo)
finishButton.addEventListener('click', () => {
  finishing = window.setInterval(() => {
    if (!commit(autoMoveOneToFoundation(state), 'Finishing.') || state.won) { window.clearInterval(finishing); finishing = 0 }
  }, 90)
  finishButton.hidden = true
})
$('#solitaire-restart').addEventListener('click', () => requestNew(state.drawMode))
$('#solitaire-again').addEventListener('click', () => start(state.drawMode))
dialog.addEventListener('close', () => { if (dialog.returnValue === 'restart') start(pending) })
drawButtons.forEach((button) => button.addEventListener('click', () => {
  const mode: DrawMode = button.dataset.drawMode === '3' ? 3 : 1
  if (mode !== state.drawMode) requestNew(mode)
}))
window.addEventListener('keydown', (event) => {
  if (dialogOpen() || finishing) return
  const key = event.key.toLowerCase()
  if (key === 'u' || (key === 'z' && (event.metaKey || event.ctrlKey))) { event.preventDefault(); undo() }
  else if (key === 'd' && !event.metaKey && !event.ctrlKey) commit(drawFromStock(state), 'Drew.')
})
new ResizeObserver(render).observe(board)
render()
console.info('[games-solitaire] ready', { top: state.tableau.map((pile) => cardName(pile.at(-1)!)) })
