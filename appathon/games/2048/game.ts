import { ask, dialogOpen } from '../../shared/play'
import {
  type BoardSize,
  type Direction,
  type Game2048State,
  create2048State,
  slide,
  undoMove,
} from './engine'
import { isMuted, playMerge, playSlide, playWin, setMuted } from './sound'

const MUTE_KEY = 'web10-games:mute:2048'
const bestKey = (size: BoardSize): string => `web10-games:best:2048:${size}x${size}`

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!
const boardEl = $<HTMLElement>('#g2048-board')
const bgEl = $<HTMLElement>('#g2048-bg')
const tilesEl = $<HTMLElement>('#g2048-tiles')
const scoreEl = $<HTMLElement>('#g2048-score')
const bestEl = $<HTMLElement>('#g2048-best')
const deltaEl = $<HTMLElement>('#g2048-delta')
const undoBtn = $<HTMLButtonElement>('#g2048-undo')
const restartBtn = $<HTMLButtonElement>('#g2048-restart')
const muteBtn = $<HTMLButtonElement>('#g2048-mute')
const overlayEl = $<HTMLElement>('#g2048-overlay')
const overlayTitle = $<HTMLElement>('#g2048-overlay-title')
const overlayText = $<HTMLElement>('#g2048-overlay-text')
const keepGoingBtn = $<HTMLButtonElement>('#g2048-keep-going')
const newBtn = $<HTMLButtonElement>('#g2048-new-btn')
const unrankedEl = $<HTMLElement>('#g2048-unranked')
const statusEl = $<HTMLElement>('#g2048-status')
const confirmDialog = $<HTMLDialogElement>('#g2048-confirm-dialog')
const sizeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-size]')]

function readSizeFromUrl(): BoardSize {
  return new URLSearchParams(location.search).get('size') === '5' ? 5 : 4
}

function readBest(size: BoardSize): number {
  try {
    const val = Number(localStorage.getItem(bestKey(size)) ?? '0')
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0
  } catch { return 0 }
}

function saveBest(size: BoardSize, val: number): void {
  try { localStorage.setItem(bestKey(size), String(val)) } catch { /* private mode */ }
}

function readMute(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

let state: Game2048State = create2048State(readSizeFromUrl(), readBest(readSizeFromUrl()))
const tileNodes = new Map<number, HTMLElement>()
let pendingSize: BoardSize | null = null
let winShown = false
let deltaTimer: number | null = null

setMuted(readMute())
syncMuteUi()
buildGridBg()
syncUi()

function syncMuteUi(): void {
  const m = isMuted()
  muteBtn.setAttribute('aria-pressed', String(m))
  muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound')
  muteBtn.title = m ? 'Unmute sound' : 'Mute sound'
  muteBtn.innerHTML = m
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9.5 9.5 0 0 1 0 14"/></svg>'
}

function buildGridBg(): void {
  boardEl.style.setProperty('--n', String(state.size))
  bgEl.replaceChildren()
  for (let i = 0; i < state.size * state.size; i += 1) {
    const cell = document.createElement('div')
    cell.className = 'cell'
    bgEl.append(cell)
  }
  tileNodes.clear()
  tilesEl.replaceChildren()
}

function valueClass(value: number): string {
  return value <= 2048 ? `v-${value}` : 'v-super'
}

function digitClass(value: number): string {
  const len = String(value).length
  if (len >= 4) return 'is-4d'
  if (len === 3) return 'is-3d'
  return ''
}

function renderTiles(): void {
  const alive = new Set<number>()
  for (const tile of state.tiles) {
    alive.add(tile.id)
    let node = tileNodes.get(tile.id)
    if (!node) {
      node = document.createElement('div')
      const inner = document.createElement('div')
      inner.className = 'tile-inner'
      node.append(inner)
      tileNodes.set(tile.id, node)
      tilesEl.append(node)
    }
    const inner = node.firstElementChild as HTMLElement
    node.className = `tile ${valueClass(tile.value)} ${digitClass(tile.value)}${tile.fresh ? ' is-fresh' : ''}${tile.merged ? ' is-merged' : ''}`
    node.style.setProperty('--x', String(tile.col))
    node.style.setProperty('--y', String(tile.row))
    node.dataset.value = String(tile.value)
    node.dataset.row = String(tile.row)
    node.dataset.col = String(tile.col)
    inner.textContent = String(tile.value)
    if (tile.merged) {
      inner.style.animation = 'none'
      void inner.offsetWidth
      inner.style.animation = ''
    }
  }
  for (const [id, node] of tileNodes) {
    if (!alive.has(id)) {
      node.remove()
      tileNodes.delete(id)
    }
  }
}

function syncUi(): void {
  sizeButtons.forEach((btn) => btn.setAttribute('aria-pressed', String(Number(btn.dataset.size) === state.size)))
  scoreEl.textContent = String(state.score)
  scoreEl.dataset.ranked = String(state.ranked)
  bestEl.textContent = String(state.best)
  undoBtn.disabled = state.history.length === 0
  unrankedEl.hidden = state.ranked
  renderTiles()

  if (state.won && !state.keepGoing && !winShown) {
    overlayTitle.textContent = 'You hit 2048!'
    overlayText.textContent = 'Nice slide. Keep going for a bigger tile or start fresh.'
    keepGoingBtn.hidden = false
    overlayEl.hidden = false
  } else if (state.over) {
    overlayTitle.textContent = 'No moves left'
    overlayText.textContent = `Final score: ${state.score.toLocaleString()}`
    keepGoingBtn.hidden = true
    overlayEl.hidden = false
  } else {
    overlayEl.hidden = true
  }
}

function showDelta(amount: number): void {
  if (amount <= 0) return
  deltaEl.textContent = `+${amount}`
  deltaEl.classList.remove('show')
  void deltaEl.offsetWidth
  deltaEl.classList.add('show')
  if (deltaTimer !== null) window.clearTimeout(deltaTimer)
  deltaTimer = window.setTimeout(() => deltaEl.classList.remove('show'), 640)
}

function startGame(size: BoardSize): void {
  const url = new URL(location.href)
  url.searchParams.set('size', String(size))
  history.replaceState(null, '', url)
  winShown = false
  state = create2048State(size, readBest(size))
  buildGridBg()
  syncUi()
  statusEl.textContent = `New ${size} by ${size} game started`
  console.info('[games-2048] new game', { size, best: state.best })
}

function requestNewGame(size: BoardSize): void {
  if (state.score > 0 && !state.over) {
    pendingSize = size
    ask(confirmDialog)
    return
  }
  startGame(size)
}

function handleMove(dir: Direction): void {
  if (dialogOpen() || !overlayEl.hidden) return
  const res = slide(state, dir)
  if (!res.moved) return
  if (state.ranked) saveBest(state.size, state.best)
  if (res.maxMerge > 0) {
    playMerge(res.maxMerge)
    showDelta(res.delta)
  } else {
    playSlide()
  }
  if (res.reached2048) playWin()
  syncUi()
  statusEl.textContent = res.gameOver
    ? `No moves left. Score ${state.score}.`
    : `Score ${state.score}${res.delta > 0 ? `, merged plus ${res.delta}` : ''}`
}

confirmDialog.addEventListener('close', () => {
  if (confirmDialog.returnValue === 'confirm') {
    startGame(pendingSize ?? state.size)
  }
  pendingSize = null
})

sizeButtons.forEach((btn) => btn.addEventListener('click', () => {
  const next: BoardSize = btn.dataset.size === '5' ? 5 : 4
  if (next === state.size) return
  requestNewGame(next)
}))

restartBtn.addEventListener('click', () => requestNewGame(state.size))
newBtn.addEventListener('click', () => startGame(state.size))
keepGoingBtn.addEventListener('click', () => {
  state.keepGoing = true
  winShown = true
  syncUi()
  boardEl.focus({ preventScroll: true })
})
undoBtn.addEventListener('click', () => {
  if (undoMove(state)) {
    syncUi()
    statusEl.textContent = 'Undid last move. Run is now unranked.'
  }
})
muteBtn.addEventListener('click', () => {
  const next = !isMuted()
  setMuted(next)
  try { localStorage.setItem(MUTE_KEY, next ? '1' : '0') } catch { /* private mode */ }
  syncMuteUi()
})

const KEY_DIRS: Record<string, Direction> = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
}

window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  const dir = KEY_DIRS[e.code]
  if (dir) {
    e.preventDefault()
    handleMove(dir)
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    if (undoMove(state)) syncUi()
  }
})

// Crisp swipe support across mobile & trackpads
let swipeStart: { x: number; y: number; id: number } | null = null
boardEl.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('button')) return
  swipeStart = { x: e.clientX, y: e.clientY, id: e.pointerId }
  boardEl.setPointerCapture(e.pointerId)
})
boardEl.addEventListener('pointerup', (e) => {
  if (!swipeStart || swipeStart.id !== e.pointerId) return
  const dx = e.clientX - swipeStart.x
  const dy = e.clientY - swipeStart.y
  swipeStart = null
  const dist = Math.hypot(dx, dy)
  if (dist < 22) return
  const dir: Direction = Math.abs(dx) > Math.abs(dy)
    ? (dx > 0 ? 'right' : 'left')
    : (dy > 0 ? 'down' : 'up')
  handleMove(dir)
})
boardEl.addEventListener('pointercancel', () => { swipeStart = null })
