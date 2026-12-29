import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  cellIndex, chordCell, createGame, isDifficultyId, remainingMines, revealCell, tickTimer, toggleFlag,
  type DifficultyId, type MinesweeperState,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const fit = $<HTMLElement>('#mine-fit')
const frame = $<HTMLElement>('#mine-window')
const field = $<HTMLElement>('#mine-grid')
const minesLed = $<HTMLElement>('#mine-remaining')
const timerLed = $<HTMLElement>('#mine-timer')
const face = $<HTMLButtonElement>('#mine-restart')
const flagButton = $<HTMLButtonElement>('#mine-flag-mode')
const status = $<HTMLElement>('#mine-status')

registerShareProvider(() => {
  const diff = state.difficulty.charAt(0).toUpperCase() + state.difficulty.slice(1)
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('difficulty', state.difficulty)
  const won = state.status === 'won'
  return {
    title: won ? `Cleared ${diff} in ${state.elapsedSeconds}s · Minesweeper` : `Minesweeper (${diff})`,
    description: won
      ? `${diff} (${state.width}×${state.height}) cleared in ${state.elapsedSeconds} seconds!`
      : `${diff} (${state.width}×${state.height}) board on web10 games.`,
    url: url.href,
    text: won
      ? `Cleared ${diff} Minesweeper in ${state.elapsedSeconds} seconds on web10! Can you beat my time?`
      : `Playing ${diff} Minesweeper on web10 games!`,
    captureImage: undefined, // DOM-rendered minefield; use crisp Minesweeper og-image card
  }
})
const dialog = $<HTMLDialogElement>('#mine-restart-dialog')
const difficultyButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-difficulty]')]

const requested = new URLSearchParams(location.search).get('difficulty')
let state: MinesweeperState
let cells: HTMLButtonElement[] = []
let cursor = 0
let flagMode = false
let pressing = false
let pending: DifficultyId = 'beginner'

// Seven segments: top, top-left, top-right, middle, bottom-left, bottom-right, bottom.
const SEGMENTS = [[3, 1, 11, 3], [1, 3, 3, 12], [13, 3, 3, 12], [3, 14.5, 11, 3], [1, 17, 3, 12], [13, 17, 3, 12], [3, 28, 11, 3]]
const DIGITS: Record<string, string> = {
  0: '1110111', 1: '0010010', 2: '1011101', 3: '1011011', 4: '0111010', 5: '1101011', 6: '1101111', 7: '1010010', 8: '1111111', 9: '1111011', '-': '0001000',
}

function led(element: HTMLElement, value: number, label: string): void {
  const text = value < 0 ? `-${String(Math.min(99, -value)).padStart(2, '0')}` : String(Math.min(999, value)).padStart(3, '0')
  element.innerHTML = [...text].map((digit) => `<svg viewBox="0 0 17 32">${SEGMENTS.map(([x, y, w, h], i) =>
    `<rect class="${DIGITS[digit]![i] === '1' ? 'on' : ''}" x="${x}" y="${y}" width="${w}" height="${h}"/>`).join('')}</svg>`).join('')
  element.setAttribute('aria-label', `${value} ${label}`)
}

function drawFace(): void {
  const eyes = state.status === 'won'
    ? '<path d="M5 11h20v2l-3 5h-5l-2-5-2 5H8l-3-5z"/>'
    : state.status === 'lost'
      ? '<path d="m8 9 5 5m0-5-5 5m9-5 5 5m0-5-5 5" stroke="#000" stroke-width="2"/>'
      : '<circle cx="10.500" cy="12" r="2"/><circle cx="19.500" cy="12" r="2"/>'
  const mouth = pressing
    ? '<circle cx="15" cy="20" r="3" fill="none" stroke="#000" stroke-width="1.800"/>'
    : `<path d="${state.status === 'lost' ? 'M9 22q6-6 12 0' : 'M8 18q7 8 14 0'}" fill="none" stroke="#000" stroke-width="1.800" stroke-linecap="round"/>`
  face.innerHTML = `<svg viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="13" fill="#ff0" stroke="#000" stroke-width="1.500"/>${eyes}${mouth}</svg>`
}

function resize(): void {
  const chrome = frame.offsetHeight - field.offsetHeight
  const cell = Math.min(48, (fit.clientWidth - 26) / state.width, (fit.clientHeight - chrome - 4) / state.height)
  field.style.setProperty('--cell', `${Math.max(16, Math.floor(cell))}px`)
}

function render(): void {
  const lost = state.status === 'lost'
  state.cells.forEach((cell, index) => {
    const button = cells[index]!
    let look = 'cell'
    let text = ''
    let label = 'hidden'
    if (cell.state === 'flagged') {
      look += lost && !cell.isMine ? ' flag wrong' : ' flag'
      label = 'flagged'
    } else if (cell.state === 'revealed') {
      look += ' open'
      label = 'clear'
      if (cell.isMine) {
        look += cell.exploded ? ' mine boom' : ' mine'
        label = 'mine'
      } else if (cell.adjacent) {
        text = String(cell.adjacent)
        look += ` n${text}`
        label = `${text} nearby`
      }
    }
    button.className = look
    button.textContent = text
    button.tabIndex = index === cursor ? 0 : -1
    button.setAttribute('aria-label', `Row ${cell.row + 1}, column ${cell.col + 1}, ${label}`)
  })
  led(minesLed, remainingMines(state), 'mines left')
  led(timerLed, state.elapsedSeconds, 'seconds')
  drawFace()
  status.textContent = lost ? 'Boom.' : state.status === 'won' ? `Cleared in ${state.elapsedSeconds} seconds.` : ''
}

function start(difficulty: DifficultyId): void {
  const portrait = fit.clientHeight > fit.clientWidth
  state = createGame(difficulty, Math.floor(Math.random() * 2 ** 32), portrait)
  cursor = cellIndex(state, Math.floor(state.height / 2), Math.floor(state.width / 2))
  cells = state.cells.map((_, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.index = String(index)
    button.setAttribute('role', 'gridcell')
    return button
  })
  field.style.setProperty('--cols', String(state.width))
  field.replaceChildren(...cells)
  difficultyButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.difficulty === difficulty)))
  const url = new URL(location.href)
  url.searchParams.set('difficulty', difficulty)
  history.replaceState(null, '', url)
  render()
  resize()
  console.info('[games-minesweeper] new board', { difficulty, width: state.width, height: state.height })
}

function requestNew(difficulty: DifficultyId): void {
  pending = difficulty
  if (state.status === 'playing') ask(dialog)
  else start(difficulty)
}

function dig(index: number): void {
  const { row, col, state: cellState } = state.cells[index]!
  cursor = index
  if (cellState === 'revealed') state = chordCell(state, row, col)
  else state = flagMode ? toggleFlag(state, row, col) : revealCell(state, row, col)
  render()
}

function flag(index: number): void {
  const { row, col } = state.cells[index]!
  cursor = index
  state = toggleFlag(state, row, col)
  render()
}

const indexOf = (event: Event): number => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('.cell')
  return button ? Number(button.dataset.index) : -1
}

let holdTimer = 0
let held = false
field.addEventListener('pointerdown', (event) => {
  const index = indexOf(event)
  if (index < 0) return
  held = false
  pressing = event.button === 0
  drawFace()
  if (event.pointerType !== 'mouse') {
    holdTimer = window.setTimeout(() => {
      held = true
      flag(index)
      navigator.vibrate?.(20)
    }, 330)
  }
})
const release = (): void => {
  window.clearTimeout(holdTimer)
  if (pressing) { pressing = false; drawFace() }
}
window.addEventListener('pointerup', release)
window.addEventListener('pointercancel', release)
field.addEventListener('click', (event) => {
  const index = indexOf(event)
  if (index >= 0 && !held) dig(index)
  held = false
})
field.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  window.clearTimeout(holdTimer)
  const index = indexOf(event)
  if (index >= 0 && !held) flag(index)
  held = true
  if (event.button === 2) held = false
})
field.addEventListener('keydown', (event) => {
  const { row, col } = state.cells[cursor]!
  const steps: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
  const step = steps[event.key]
  if (step) {
    event.preventDefault()
    const nextRow = Math.max(0, Math.min(state.height - 1, row + step[0]))
    const nextCol = Math.max(0, Math.min(state.width - 1, col + step[1]))
    cells[cursor]!.tabIndex = -1
    cursor = cellIndex(state, nextRow, nextCol)
    cells[cursor]!.tabIndex = 0
    cells[cursor]!.focus()
  } else if (event.key.toLowerCase() === 'f') flag(cursor)
})

flagButton.addEventListener('click', () => {
  flagMode = !flagMode
  flagButton.setAttribute('aria-pressed', String(flagMode))
})
face.addEventListener('click', () => requestNew(state.difficulty))
difficultyButtons.forEach((button) => button.addEventListener('click', () => {
  const next = button.dataset.difficulty
  if (isDifficultyId(next)) requestNew(next)
}))
dialog.addEventListener('close', () => { if (dialog.returnValue === 'restart') start(pending) })
window.setInterval(() => {
  if (state.status !== 'playing' || dialogOpen() || document.hidden) return
  state = tickTimer(state)
  led(timerLed, state.elapsedSeconds, 'seconds')
}, 1000)

start(isDifficultyId(requested) ? requested : 'beginner')
new ResizeObserver(resize).observe(fit)
