import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  type BoardSize,
  type Direction,
  type Game2048State,
  type MergeEvent,
  type MergeSource,
  create2048State,
  maxTileValue,
  slide,
  undoMove,
} from './engine'
import { isMuted, playMerge, playSlide, playWin, setMuted } from './sound'

const MUTE_KEY = 'web10-games:mute:2048'
const bestKey = (size: BoardSize): string => `web10-games:best:2048:${size}x${size}`
const SLIDE_MS = 115
const SPAWN_DELAY_MS = 85
const OVERLAY_DELAY_MS = 330

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!
const boardEl = $<HTMLElement>('#g2048-board')
const bgEl = $<HTMLElement>('#g2048-bg')
const tilesEl = $<HTMLElement>('#g2048-tiles')
const scoreEl = $<HTMLElement>('#g2048-score')
const scoreStatEl = scoreEl.closest<HTMLElement>('.stat')!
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

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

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
let pendingGhosts: HTMLElement[] = []
let mergeRevealTimer: number | null = null
let spawnRevealTimer: number | null = null
let overlayTimer: number | null = null
let bumpTimer: number | null = null
let pendingSize: BoardSize | null = null
let winShown = false
let deltaTimer: number | null = null
let statBumpTimer: number | null = null

setMuted(readMute())
syncMuteUi()
buildGridBg()
syncUi({ animateFreshImmediately: true })

registerShareProvider(() => {
  const peak = maxTileValue(state)
  const score = Math.max(state.score, state.best)
  const url = new URL(location.pathname, location.origin)
  if (state.size === 5) url.searchParams.set('size', '5')
  const hasScore = state.score > 0
  return {
    title: hasScore
      ? `${state.score.toLocaleString()} pts (${peak} tile) · 2048`
      : score > 0
        ? `Best ${score.toLocaleString()} · 2048 (${state.size}×${state.size})`
        : `2048 (${state.size}×${state.size})`,
    description: hasScore
      ? `${state.size}×${state.size} board · Highest tile ${peak} · Best ${state.best.toLocaleString()}`
      : `Slide and merge ceramic tiles on a ${state.size}×${state.size} board.`,
    url: url.href,
    text: hasScore
      ? `Reached ${peak} with ${state.score.toLocaleString()} points in 2048 (${state.size}×${state.size}) on web10!`
      : score > 0
        ? `My best in 2048 (${state.size}×${state.size}) is ${score.toLocaleString()}. Can you beat it?`
        : `Playing 2048 (${state.size}×${state.size}) on web10 games!`,
    captureImage: undefined, // DOM-rendered tiles; use crisp bespoke 2048 og-image card
  }
})

function syncMuteUi(): void {
  const m = isMuted()
  muteBtn.setAttribute('aria-pressed', String(m))
  muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound')
  muteBtn.title = m ? 'Unmute sound' : 'Mute sound'
  muteBtn.innerHTML = m
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9.5 9.5 0 0 1 0 14"/></svg>'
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

function makeTileNode(className: string, value: number, row: number, col: number): HTMLElement {
  const node = document.createElement('div')
  const inner = document.createElement('div')
  inner.className = 'tile-inner'
  inner.textContent = String(value)
  node.append(inner)
  node.className = `${className} ${valueClass(value)} ${digitClass(value)}`.trim()
  node.style.setProperty('--x', String(col))
  node.style.setProperty('--y', String(row))
  node.dataset.value = String(value)
  node.dataset.row = String(row)
  node.dataset.col = String(col)
  return node
}

function clearTimers(): void {
  if (mergeRevealTimer !== null) { window.clearTimeout(mergeRevealTimer); mergeRevealTimer = null }
  if (spawnRevealTimer !== null) { window.clearTimeout(spawnRevealTimer); spawnRevealTimer = null }
  if (overlayTimer !== null) { window.clearTimeout(overlayTimer); overlayTimer = null }
}

/** Finish any in-flight ghosts / delayed pops immediately so rapid input stays snappy. */
function flushPendingAnimations(): boolean {
  let flushed = false
  clearTimers()
  if (pendingGhosts.length > 0) {
    for (const g of pendingGhosts) g.remove()
    pendingGhosts = []
    flushed = true
  }
  for (const node of tileNodes.values()) {
    if (node.classList.contains('is-pending')) {
      node.classList.remove('is-pending')
      flushed = true
    }
    if (node.classList.contains('is-fresh') || node.classList.contains('is-merged') || node.classList.contains('is-big-merge')) {
      node.classList.remove('is-fresh', 'is-merged', 'is-big-merge')
    }
  }
  return flushed
}

function buildGridBg(): void {
  clearTimers()
  pendingGhosts = []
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

function spawnMergeGhosts(merges: readonly MergeEvent[]): Array<{ el: HTMLElement; toRow: number; toCol: number }> {
  const created: Array<{ el: HTMLElement; toRow: number; toCol: number }> = []
  const queueSource = (src: MergeSource, toRow: number, toCol: number): void => {
    const moving = src.row !== toRow || src.col !== toCol
    // Reuse and detach the source tile's existing DOM node if present so its visual start is seamless.
    const existing = tileNodes.get(src.id)
    if (existing) {
      tileNodes.delete(src.id)
      existing.className = `tile-ghost ${valueClass(src.value)} ${digitClass(src.value)}${moving ? ' is-moving' : ''}`.trim()
      existing.style.setProperty('--x', String(src.col))
      existing.style.setProperty('--y', String(src.row))
      existing.classList.add('no-transition')
      created.push({ el: existing, toRow, toCol })
      pendingGhosts.push(existing)
      return
    }
    const ghost = makeTileNode(
      `tile-ghost no-transition${moving ? ' is-moving' : ''}`,
      src.value,
      src.row,
      src.col,
    )
    tilesEl.append(ghost)
    created.push({ el: ghost, toRow, toCol })
    pendingGhosts.push(ghost)
  }

  for (const m of merges) {
    queueSource(m.fromA, m.toRow, m.toCol)
    queueSource(m.fromB, m.toRow, m.toCol)
  }
  return created
}

function renderTiles(merges: readonly MergeEvent[] = [], animateFreshImmediately = false): void {
  const useMotion = !reducedMotion
  const ghostMoves = useMotion && merges.length > 0 ? spawnMergeGhosts(merges) : []
  const mergedIds = new Set(merges.map((m) => m.resultId))
  const pendingMergeNodes: Array<{ node: HTMLElement; value: number }> = []
  const pendingFreshNodes: HTMLElement[] = []
  const alive = new Set<number>()

  for (const tile of state.tiles) {
    alive.add(tile.id)
    const isMerged = mergedIds.has(tile.id) || Boolean(tile.merged)
    const isFresh = Boolean(tile.fresh)
    let node = tileNodes.get(tile.id)

    // For a merged result tile, spawn a fresh node so the pre-merge ghosts keep sliding at their old values.
    if (node && isMerged && useMotion) {
      node.remove()
      tileNodes.delete(tile.id)
      node = undefined
    }

    if (!node) {
      const waitForSlide = useMotion && (isMerged || (isFresh && !animateFreshImmediately))
      const cls = waitForSlide
        ? 'tile is-pending no-transition'
        : isFresh && useMotion
          ? 'tile is-fresh'
          : 'tile'
      node = makeTileNode(cls, tile.value, tile.row, tile.col)
      tileNodes.set(tile.id, node)
      tilesEl.append(node)
      if (waitForSlide && isMerged) pendingMergeNodes.push({ node, value: tile.value })
      else if (waitForSlide && isFresh) pendingFreshNodes.push(node)
    } else {
      node.className = `tile ${valueClass(tile.value)} ${digitClass(tile.value)}`.trim()
      node.style.setProperty('--x', String(tile.col))
      node.style.setProperty('--y', String(tile.row))
      node.dataset.value = String(tile.value)
      node.dataset.row = String(tile.row)
      node.dataset.col = String(tile.col)
      const inner = node.firstElementChild as HTMLElement
      inner.textContent = String(tile.value)
    }
  }

  for (const [id, node] of tileNodes) {
    if (!alive.has(id)) {
      node.remove()
      tileNodes.delete(id)
    }
  }

  // Trigger a single layout flush for all ghost slides at once so every tile glides in lockstep.
  if (ghostMoves.length > 0) {
    void tilesEl.offsetWidth
    for (const g of ghostMoves) {
      g.el.classList.remove('no-transition')
      g.el.style.setProperty('--x', String(g.toCol))
      g.el.style.setProperty('--y', String(g.toRow))
    }
  }

  if (pendingFreshNodes.length > 0) {
    if (merges.length > 0) {
      spawnRevealTimer = window.setTimeout(() => {
        spawnRevealTimer = null
        for (const n of pendingFreshNodes) {
          n.classList.remove('is-pending', 'no-transition')
          n.classList.add('is-fresh')
        }
      }, SPAWN_DELAY_MS)
    } else {
      spawnRevealTimer = window.setTimeout(() => {
        spawnRevealTimer = null
        for (const n of pendingFreshNodes) {
          n.classList.remove('is-pending', 'no-transition')
          n.classList.add('is-fresh')
        }
      }, Math.max(40, SLIDE_MS - 35))
    }
  }

  if (pendingMergeNodes.length > 0 || pendingGhosts.length > 0) {
    mergeRevealTimer = window.setTimeout(() => {
      mergeRevealTimer = null
      for (const g of pendingGhosts) g.remove()
      pendingGhosts = []
      for (const { node, value } of pendingMergeNodes) {
        node.classList.remove('is-pending', 'no-transition')
        node.classList.add('is-merged')
        if (value >= 128) node.classList.add('is-big-merge')
      }
    }, SLIDE_MS)
  }
}

function showOverlayIfNeeded(): void {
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

function syncUi(opts: { merges?: readonly MergeEvent[]; animateFreshImmediately?: boolean; delayOverlay?: boolean } = {}): void {
  sizeButtons.forEach((btn) => btn.setAttribute('aria-pressed', String(Number(btn.dataset.size) === state.size)))
  scoreEl.textContent = String(state.score)
  scoreEl.dataset.ranked = String(state.ranked)
  bestEl.textContent = String(state.best)
  undoBtn.disabled = state.history.length === 0
  unrankedEl.hidden = state.ranked
  renderTiles(opts.merges ?? [], Boolean(opts.animateFreshImmediately))

  const needsOverlay = (state.won && !state.keepGoing && !winShown) || state.over
  if (needsOverlay && opts.delayOverlay && !reducedMotion) {
    overlayEl.hidden = true
    overlayTimer = window.setTimeout(() => {
      overlayTimer = null
      showOverlayIfNeeded()
    }, OVERLAY_DELAY_MS)
  } else {
    showOverlayIfNeeded()
  }
}

function bumpBoard(dir: Direction): void {
  if (reducedMotion) return
  boardEl.classList.remove('bump-left', 'bump-right', 'bump-up', 'bump-down')
  void boardEl.offsetWidth
  boardEl.classList.add(`bump-${dir}`)
  if (bumpTimer !== null) window.clearTimeout(bumpTimer)
  bumpTimer = window.setTimeout(() => {
    boardEl.classList.remove('bump-left', 'bump-right', 'bump-up', 'bump-down')
    bumpTimer = null
  }, 150)
}

function showDelta(amount: number): void {
  if (amount <= 0) return
  deltaEl.textContent = `+${amount}`
  deltaEl.classList.remove('show')
  void deltaEl.offsetWidth
  deltaEl.classList.add('show')
  if (deltaTimer !== null) window.clearTimeout(deltaTimer)
  deltaTimer = window.setTimeout(() => deltaEl.classList.remove('show'), 640)

  if (!reducedMotion) {
    scoreStatEl.classList.remove('bump')
    void scoreStatEl.offsetWidth
    scoreStatEl.classList.add('bump')
    if (statBumpTimer !== null) window.clearTimeout(statBumpTimer)
    statBumpTimer = window.setTimeout(() => scoreStatEl.classList.remove('bump'), 210)
  }
}

function startGame(size: BoardSize): void {
  const url = new URL(location.href)
  url.searchParams.set('size', String(size))
  history.replaceState(null, '', url)
  winShown = false
  state = create2048State(size, readBest(size))
  buildGridBg()
  syncUi({ animateFreshImmediately: true })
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
  if (dialogOpen() || !overlayEl.hidden || overlayTimer !== null) return
  const flushed = flushPendingAnimations()
  if (flushed) void tilesEl.offsetWidth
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
  bumpBoard(dir)
  syncUi({ merges: res.merges, delayOverlay: res.reached2048 || res.gameOver })
  console.info('[games-2048] move', { dir, delta: res.delta, merges: res.merges.length, score: state.score, over: res.gameOver })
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
  flushPendingAnimations()
  syncUi()
  boardEl.focus({ preventScroll: true })
})
undoBtn.addEventListener('click', () => {
  flushPendingAnimations()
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
    flushPendingAnimations()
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
