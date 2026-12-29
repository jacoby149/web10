import { ask, dialogOpen } from '../../shared/play'
import {
  BOARD_SIZE,
  type CellColor,
  type PieceShape,
  canPlace,
  canPlaceAnywhere,
  createBlocksState,
  placePiece,
  previewClears,
} from './engine'
import { isMuted, playClear, playGameOver, playPlace, setMuted } from './sound'

const BEST_KEY = 'web10-games:best:block-blast'
const MUTE_KEY = 'web10-games:mute:block-blast'
const CANVAS_PX = 440
const PAD = 6
const GAP = 4
const CELL = (CANVAS_PX - PAD * 2 - GAP * (BOARD_SIZE - 1)) / BOARD_SIZE

// Vibrant jewel blocks with distinct lightness/edge colors
const COLORS: Record<Exclude<CellColor, 0>, { fill: string; hi: string; lo: string; glyph: string }> = {
  1: { fill: '#f59e0b', hi: '#fde68a', lo: '#b45309', glyph: '●' },
  2: { fill: '#f43f5e', hi: '#fecdd3', lo: '#be123c', glyph: '◆' },
  3: { fill: '#38bdf8', hi: '#e0f2fe', lo: '#0284c7', glyph: '■' },
  4: { fill: '#10b981', hi: '#a7f3d0', lo: '#047857', glyph: '▲' },
  5: { fill: '#a855f7', hi: '#e9d5ff', lo: '#7e22ce', glyph: '★' },
  6: { fill: '#14b8a6', hi: '#ccfbf1', lo: '#0f766e', glyph: '✚' },
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!
const boardWrap = $<HTMLElement>('#bb-board-wrap')
const canvas = $<HTMLCanvasElement>('#bb-canvas')
const ctx = canvas.getContext('2d')!
const trayEl = $<HTMLElement>('#bb-tray')
const ghostEl = $<HTMLElement>('#bb-ghost')
const scoreEl = $<HTMLElement>('#blocks-score')
const bestEl = $<HTMLElement>('#bb-best')
const comboEl = $<HTMLElement>('#bb-combo')
const popEl = $<HTMLElement>('#bb-pop')
const overlayEl = $<HTMLElement>('#bb-overlay')
const finalScoreEl = $<HTMLElement>('#bb-final-score')
const finalBestEl = $<HTMLElement>('#bb-final-best')
const playAgainBtn = $<HTMLButtonElement>('#bb-play-again')
const restartBtn = $<HTMLButtonElement>('#bb-restart')
const muteBtn = $<HTMLButtonElement>('#bb-mute')
const confirmDialog = $<HTMLDialogElement>('#bb-confirm-dialog')
const statusEl = $<HTMLElement>('#bb-status')

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

function readBest(): number {
  try {
    const val = Number(localStorage.getItem(BEST_KEY) ?? '0')
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0
  } catch { return 0 }
}

function saveBest(val: number): void {
  try { localStorage.setItem(BEST_KEY, String(val)) } catch { /* private mode */ }
}

function readMute(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

interface Shard {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  life: number
  maxLife: number
}

let state = createBlocksState(readBest())
let selectedSlot: number | null = null
let hoverCell: { row: number; col: number } | null = null
let drag: { slot: number; pointerId: number; isTouch: boolean; startX: number; startY: number; moved: boolean } | null = null
let shakeTime = 0
let popTimer: number | null = null
const shards: Shard[] = []
let lastAt = performance.now()

setMuted(readMute())
syncMuteUi()
resizeCanvas()
renderTray()
syncHud()

function syncMuteUi(): void {
  const m = isMuted()
  muteBtn.setAttribute('aria-pressed', String(m))
  muteBtn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound')
  muteBtn.title = m ? 'Unmute sound' : 'Mute sound'
  muteBtn.innerHTML = m
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9.5 9.5 0 0 1 0 14"/></svg>'
}

function resizeCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = CANVAS_PX * dpr
  canvas.height = CANVAS_PX * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
window.addEventListener('resize', resizeCanvas)

function cellPos(row: number, col: number): [number, number] {
  return [PAD + col * (CELL + GAP), PAD + row * (CELL + GAP)]
}

function boardCellFromClient(clientX: number, clientY: number, piece: PieceShape, isTouch: boolean): { row: number; col: number } | null {
  const rect = canvas.getBoundingClientRect()
  const liftY = isTouch ? 68 : 0
  const lx = ((clientX - rect.left) / rect.width) * CANVAS_PX
  const ly = ((clientY - liftY - rect.top) / rect.height) * CANVAS_PX
  if (lx < -CELL || ly < -CELL || lx > CANVAS_PX + CELL || ly > CANVAS_PX + CELL) return null
  const col = Math.round((lx - PAD - (piece.w * (CELL + GAP) - GAP) / 2) / (CELL + GAP))
  const row = Math.round((ly - PAD - (piece.h * (CELL + GAP) - GAP) / 2) / (CELL + GAP))
  return { row, col }
}

function showPop(text: string): void {
  if (reducedMotion) return
  popEl.textContent = text
  popEl.classList.remove('show')
  void popEl.offsetWidth
  popEl.classList.add('show')
  if (popTimer !== null) window.clearTimeout(popTimer)
  popTimer = window.setTimeout(() => popEl.classList.remove('show'), 740)
}

function spawnLineShards(rows: number[], cols: number[]): void {
  if (reducedMotion) return
  const seen = new Set<number>()
  const addCell = (r: number, c: number): void => {
    const k = r * BOARD_SIZE + c
    if (seen.has(k)) return
    seen.add(k)
    const [x, y] = cellPos(r, c)
    const pal = Object.values(COLORS)
    const color = pal[(r + c) % pal.length]!.hi
    for (let i = 0; i < 3; i += 1) {
      shards.push({
        x: x + CELL / 2,
        y: y + CELL / 2,
        vx: (Math.random() - 0.5) * 190,
        vy: -50 - Math.random() * 130,
        size: 5 + Math.random() * 5,
        color,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
      })
    }
  }
  for (const r of rows) for (let c = 0; c < BOARD_SIZE; c += 1) addCell(r, c)
  for (const c of cols) for (let r = 0; r < BOARD_SIZE; r += 1) addCell(r, c)
}

function syncHud(): void {
  scoreEl.textContent = String(state.score)
  bestEl.textContent = String(state.best)
  if (state.combo >= 2 && !state.over) {
    comboEl.hidden = false
    comboEl.textContent = `Combo ×${state.combo}`
  } else {
    comboEl.hidden = true
  }
  overlayEl.hidden = !state.over
  if (state.over) {
    finalScoreEl.textContent = String(state.score)
    finalBestEl.textContent = String(state.best)
  }
}

function buildMiniPiece(piece: PieceShape, cellPx: number, gapPx = 2, boardStyle = false): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = boardStyle ? 'mini-piece is-board-scale' : 'mini-piece'
  wrap.style.gridTemplateColumns = `repeat(${piece.w}, ${cellPx}px)`
  wrap.style.gridTemplateRows = `repeat(${piece.h}, ${cellPx}px)`
  wrap.style.gap = `${gapPx}px`
  const active = new Set(piece.cells.map(([r, c]) => r * piece.w + c))
  const c = COLORS[piece.color]
  for (let r = 0; r < piece.h; r += 1) {
    for (let col = 0; col < piece.w; col += 1) {
      const div = document.createElement('div')
      if (active.has(r * piece.w + col)) {
        div.className = boardStyle ? 'mini-cell is-board-scale' : 'mini-cell'
        if (boardStyle) {
          const insetBottom = Math.max(2, Math.round(cellPx * 0.08))
          div.style.background = c.lo
          div.style.borderRadius = `${Math.max(4, Math.round(cellPx * 0.16))}px`
          div.style.setProperty('--face', c.fill)
          div.style.setProperty('--hi', c.hi)
          div.style.setProperty('--bevel', `${insetBottom}px`)
          div.style.fontSize = `${Math.max(10, Math.round(cellPx * 0.28))}px`
          div.textContent = c.glyph
        } else {
          div.style.background = c.fill
          div.style.border = `1px solid ${c.lo}`
        }
      }
      wrap.append(div)
    }
  }
  return wrap
}

function buildGhostPiece(piece: PieceShape): HTMLElement {
  const rect = canvas.getBoundingClientRect()
  const scale = rect.width > 0 ? rect.width / CANVAS_PX : 1
  return buildMiniPiece(piece, CELL * scale, GAP * scale, true)
}

function cancelDrag(): void {
  if (!drag && ghostEl.hidden) return
  drag = null
  ghostEl.hidden = true
  ghostEl.replaceChildren()
  hoverCell = null
  renderTray()
}

function updateDragPosition(clientX: number, clientY: number, piece: PieceShape, isTouch: boolean): void {
  const liftY = isTouch ? 68 : 0
  hoverCell = boardCellFromClient(clientX, clientY, piece, isTouch)
  const snappedValid = hoverCell !== null && canPlace(state.board, piece, hoverCell.row, hoverCell.col)
  if (snappedValid) {
    // Hide the floating DOM copy while snapped to valid board cells so there is never a double image.
    ghostEl.hidden = true
  } else {
    ghostEl.style.left = `${clientX}px`
    ghostEl.style.top = `${clientY - liftY}px`
    ghostEl.hidden = false
  }
}

function renderTray(): void {
  trayEl.replaceChildren()
  state.tray.forEach((slot, idx) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'slot'
    btn.dataset.slot = String(idx)
    btn.setAttribute('aria-label', slot.piece ? `Piece ${idx + 1}: ${slot.piece.id}` : `Empty slot ${idx + 1}`)
    btn.setAttribute('aria-pressed', String(selectedSlot === idx))
    if (slot.used || !slot.piece) {
      btn.disabled = true
    } else {
      const fits = canPlaceAnywhere(state.board, slot.piece)
      if (!fits) btn.classList.add('is-blocked')
      if (drag?.slot === idx && drag.moved) btn.classList.add('is-dragging')
      const maxDim = Math.max(slot.piece.w, slot.piece.h)
      const cellPx = Math.min(20, Math.floor(66 / Math.max(2, maxDim)))
      btn.append(buildMiniPiece(slot.piece, cellPx))
    }

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || dialogOpen() || state.over || slot.used || !slot.piece) return
      e.preventDefault()
      drag = {
        slot: idx,
        pointerId: e.pointerId,
        isTouch: e.pointerType === 'touch',
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      }
      btn.setPointerCapture(e.pointerId)
    })

    btn.addEventListener('pointermove', (e) => {
      if (!drag || drag.pointerId !== e.pointerId || drag.slot !== idx || !slot.piece) return
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6) {
        drag.moved = true
        selectedSlot = idx
        ghostEl.replaceChildren(buildGhostPiece(slot.piece))
        btn.classList.add('is-dragging')
      }
      if (drag.moved) {
        updateDragPosition(e.clientX, e.clientY, slot.piece, drag.isTouch)
      }
    })

    const finishDrag = (e: PointerEvent): void => {
      if (!drag || drag.pointerId !== e.pointerId || drag.slot !== idx) return
      const wasMoved = drag.moved
      const isTouch = drag.isTouch
      drag = null
      ghostEl.hidden = true
      ghostEl.replaceChildren()
      if (wasMoved && slot.piece) {
        const target = boardCellFromClient(e.clientX, e.clientY, slot.piece, isTouch)
        if (target && tryPlace(idx, target.row, target.col)) {
          return
        }
        hoverCell = null
        renderTray()
      } else {
        // Clean click/tap toggles selection for tap-to-place mode
        selectedSlot = selectedSlot === idx ? null : idx
        if (selectedSlot !== null && !hoverCell) hoverCell = { row: 3, col: 3 }
        renderTray()
      }
    }
    btn.addEventListener('pointerup', finishDrag)
    btn.addEventListener('pointercancel', cancelDrag)
    btn.addEventListener('lostpointercapture', () => {
      if (drag && drag.slot === idx) cancelDrag()
    })

    trayEl.append(btn)
  })
}

function tryPlace(slotIdx: number, row: number, col: number): boolean {
  const res = placePiece(state, slotIdx, row, col)
  if (!res.placed) return false
  saveBest(state.best)
  selectedSlot = null
  hoverCell = null
  if (res.totalLines > 0) {
    playClear(res.totalLines, res.combo)
    spawnLineShards(res.clearedRows, res.clearedCols)
    shakeTime = res.totalLines > 1 ? 0.22 : 0.12
    const label = res.combo >= 2
      ? `COMBO ×${res.combo}! +${res.points}`
      : res.totalLines > 1 ? `${res.totalLines} LINES! +${res.points}` : `+${res.points}`
    showPop(label)
    statusEl.textContent = `${label}. Score ${state.score}.`
  } else {
    playPlace()
    statusEl.textContent = `Placed. Score ${state.score}.`
  }
  if (res.gameOver) {
    playGameOver()
    statusEl.textContent = `No room left. Final score ${state.score}.`
  }
  renderTray()
  syncHud()
  return true
}

canvas.addEventListener('pointermove', (e) => {
  if (drag || selectedSlot === null || state.over) return
  const piece = state.tray[selectedSlot]?.piece
  if (!piece) return
  hoverCell = boardCellFromClient(e.clientX, e.clientY, piece, e.pointerType === 'touch')
})

canvas.addEventListener('pointerdown', (e) => {
  if (dialogOpen() || state.over || selectedSlot === null) return
  const piece = state.tray[selectedSlot]?.piece
  if (!piece) return
  const target = boardCellFromClient(e.clientX, e.clientY, piece, false)
  if (target) tryPlace(selectedSlot, target.row, target.col)
})

function startNewGame(): void {
  state = createBlocksState(readBest())
  drag = null
  ghostEl.hidden = true
  ghostEl.replaceChildren()
  selectedSlot = null
  hoverCell = null
  shards.length = 0
  renderTray()
  syncHud()
  statusEl.textContent = 'New game started'
  console.info('[games-web10-blocks] new game', { best: state.best })
}

window.addEventListener('blur', cancelDrag)
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelDrag() })

restartBtn.addEventListener('click', () => {
  if (state.score > 0 && !state.over) {
    ask(confirmDialog)
    return
  }
  startNewGame()
})
playAgainBtn.addEventListener('click', startNewGame)
confirmDialog.addEventListener('close', () => {
  if (confirmDialog.returnValue === 'confirm') startNewGame()
})
muteBtn.addEventListener('click', () => {
  const next = !isMuted()
  setMuted(next)
  try { localStorage.setItem(MUTE_KEY, next ? '1' : '0') } catch { /* private mode */ }
  syncMuteUi()
})

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && drag) {
    e.preventDefault()
    cancelDrag()
    return
  }
  if (dialogOpen() || state.over) return
  if (e.key === '1' || e.key === '2' || e.key === '3') {
    const idx = Number(e.key) - 1
    if (!state.tray[idx]?.used) {
      selectedSlot = idx
      hoverCell = hoverCell ?? { row: 3, col: 3 }
      renderTray()
    }
  } else if (selectedSlot !== null && hoverCell) {
    const piece = state.tray[selectedSlot]?.piece
    if (!piece) return
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); hoverCell.row = Math.max(0, hoverCell.row - 1) }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); hoverCell.row = Math.min(BOARD_SIZE - piece.h, hoverCell.row + 1) }
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); hoverCell.col = Math.max(0, hoverCell.col - 1) }
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); hoverCell.col = Math.min(BOARD_SIZE - piece.w, hoverCell.col + 1) }
    else if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); tryPlace(selectedSlot, hoverCell.row, hoverCell.col) }
  }
})

function drawCellBlock(x: number, y: number, color: Exclude<CellColor, 0>, alpha = 1, glow = false): void {
  const c = COLORS[color]
  ctx.save()
  ctx.globalAlpha = alpha
  if (glow) {
    ctx.shadowColor = c.hi
    ctx.shadowBlur = 12
  }
  ctx.fillStyle = c.lo
  ctx.beginPath()
  ctx.roundRect(x, y, CELL, CELL, 8)
  ctx.fill()

  ctx.fillStyle = c.fill
  ctx.beginPath()
  ctx.roundRect(x + 1, y + 1, CELL - 2, CELL - 4, 7)
  ctx.fill()

  // Crisp glossy top facet
  ctx.fillStyle = c.hi
  ctx.globalAlpha = alpha * 0.34
  ctx.beginPath()
  ctx.roundRect(x + 4, y + 3, CELL - 8, 9, 4)
  ctx.fill()

  // Subtle geometric glyph for color-independent contrast
  ctx.globalAlpha = alpha * 0.24
  ctx.fillStyle = '#fff'
  ctx.font = '700 13px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(c.glyph, x + CELL / 2, y + CELL / 2 + 1)
  ctx.restore()
}

function render(): void {
  ctx.save()
  if (shakeTime > 0 && !reducedMotion) {
    const s = 4.5 * (shakeTime / 0.22)
    ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2)
  }

  ctx.fillStyle = '#121830'
  ctx.fillRect(0, 0, CANVAS_PX, CANVAS_PX)

  const activePiece = selectedSlot !== null ? state.tray[selectedSlot]?.piece ?? null : null
  const validPreview = activePiece && hoverCell && canPlace(state.board, activePiece, hoverCell.row, hoverCell.col)
  const clears = validPreview && activePiece && hoverCell
    ? previewClears(state.board, activePiece, hoverCell.row, hoverCell.col)
    : { rows: [], cols: [] }
  const clearRowSet = new Set(clears.rows)
  const clearColSet = new Set(clears.cols)

  // Board grid cells
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const [x, y] = cellPos(r, c)
      const val = state.board[r]![c]!
      if (val === 0) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#1d2648' : '#202a4f'
        ctx.beginPath()
        ctx.roundRect(x, y, CELL, CELL, 7)
        ctx.fill()
      } else {
        drawCellBlock(x, y, val, 1, clearRowSet.has(r) || clearColSet.has(c))
      }
    }
  }

  // Highlight clearing lanes
  if (clears.rows.length > 0 || clears.cols.length > 0) {
    ctx.fillStyle = 'rgba(255, 224, 120, 0.18)'
    for (const r of clears.rows) {
      const [, y] = cellPos(r, 0)
      ctx.beginPath()
      ctx.roundRect(PAD - 2, y - 2, CANVAS_PX - PAD * 2 + 4, CELL + 4, 8)
      ctx.fill()
    }
    for (const c of clears.cols) {
      const [x] = cellPos(0, c)
      ctx.beginPath()
      ctx.roundRect(x - 2, PAD - 2, CELL + 4, CANVAS_PX - PAD * 2 + 4, 8)
      ctx.fill()
    }
  }

  // Hover ghost preview (snapped cleanly to the grid; brighter while dragging)
  if (activePiece && hoverCell) {
    for (const [dr, dc] of activePiece.cells) {
      const r = hoverCell.row + dr
      const c = hoverCell.col + dc
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) continue
      const [x, y] = cellPos(r, c)
      if (validPreview) {
        drawCellBlock(x, y, activePiece.color, drag?.moved ? 0.9 : 0.52, Boolean(drag?.moved))
      } else {
        ctx.fillStyle = 'rgba(244, 63, 94, 0.28)'
        ctx.beginPath()
        ctx.roundRect(x, y, CELL, CELL, 8)
        ctx.fill()
      }
    }
  }

  // Shattering line-clear shards
  for (const s of shards) {
    const a = Math.max(0, 1 - s.life / s.maxLife)
    ctx.globalAlpha = a
    ctx.fillStyle = s.color
    ctx.beginPath()
    ctx.roundRect(s.x - s.size / 2, s.y - s.size / 2, s.size, s.size, 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  ctx.restore()
}

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastAt) / 1000))
  lastAt = now
  if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt)
  for (let i = shards.length - 1; i >= 0; i -= 1) {
    const s = shards[i]!
    s.life += dt
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.vy += 380 * dt
    if (s.life >= s.maxLife) shards.splice(i, 1)
  }
  render()
  requestAnimationFrame(tick)
}

void boardWrap
render()
requestAnimationFrame(tick)
