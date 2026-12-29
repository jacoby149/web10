import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  BOARD_SIZE,
  type CellColor,
  type PieceShape,
  canPlace,
  canPlaceAnywhere,
  createBlocksState,
  placePiece,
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
const scorePillEl = scoreEl.closest<HTMLElement>('.pill')!
const bestEl = $<HTMLElement>('#bb-best')
const comboEl = $<HTMLElement>('#bb-combo')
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
  rot: number
  vRot: number
  color: string
  hi: string
  shape: 'rect' | 'diamond'
  life: number
  maxLife: number
}

interface PlaceAnim {
  row: number
  col: number
  t: number
  dur: number
}

interface ClearCellAnim {
  row: number
  col: number
  color: Exclude<CellColor, 0>
  delay: number
  t: number
  flashDur: number
  popDur: number
  burst: boolean
}

interface ClearSweepAnim {
  kind: 'row' | 'col'
  index: number
  origin: number
  t: number
  dur: number
  color: string
}

interface ShockwaveAnim {
  x: number
  y: number
  t: number
  dur: number
  maxR: number
  color: string
}

interface FloatingCallout {
  text: string
  sub?: string
  x: number
  y: number
  t: number
  dur: number
  color: string
  big: boolean
}

let state = createBlocksState(readBest())
let selectedSlot: number | null = null
let hoverCell: { row: number; col: number } | null = null
let drag: { slot: number; pointerId: number; isTouch: boolean; startX: number; startY: number; moved: boolean } | null = null

let lastAt = performance.now()
let thumpTime = 0
let thumpDur = 0.24
let thumpAmp = 0
let hitstop = 0
let displayScore = state.score
let scoreAnimFrom = state.score
let scoreAnimTarget = state.score
let scoreAnimT = 1
let lastCombo = state.combo
let trayEnterPending = false
let scoreBumpTimer: number | null = null
let comboBumpTimer: number | null = null

const shards: Shard[] = []
const placeAnims: PlaceAnim[] = []
const clearCells: ClearCellAnim[] = []
const clearSweeps: ClearSweepAnim[] = []
const shockwaves: ShockwaveAnim[] = []
const callouts: FloatingCallout[] = []

setMuted(readMute())
syncMuteUi()
resizeCanvas()
renderTray()
syncHud()

registerShareProvider(() => {
  const hasRun = state.score > 0
  const comboNote = state.maxCombo >= 2 ? ` · max combo ×${state.maxCombo}` : ''
  return {
    title: hasRun ? `${state.score.toLocaleString()} pts · Web10 Blocks` : state.best > 0 ? `Best ${state.best.toLocaleString()} · Web10 Blocks` : 'Web10 Blocks',
    description: hasRun
      ? `${state.linesCleared} lines cleared${comboNote} · Best ${state.best.toLocaleString()}`
      : 'Sweep rows and columns on an 8×8 board and stack combos.',
    url: location.href,
    text: hasRun
      ? `Scored ${state.score.toLocaleString()} (${state.linesCleared} lines${comboNote}) in Web10 Blocks!`
      : state.best > 0
        ? `My best in Web10 Blocks is ${state.best.toLocaleString()}. Try to beat it!`
        : 'Playing Web10 Blocks on web10 games!',
    liveLabel: hasRun ? 'My board' : undefined,
  }
})

function easeOutCubic(p: number): number {
  return 1 - (1 - p) ** 3
}

function easeOutBack(p: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2
}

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

function triggerBoardThump(amp: number, dur = 0.24): void {
  if (reducedMotion) return
  if (amp >= thumpAmp * Math.max(0, 1 - thumpTime / Math.max(0.01, thumpDur))) {
    thumpAmp = amp
    thumpDur = dur
    thumpTime = 0
  }
}

function bumpEl(el: HTMLElement, prevTimer: number | null, ms: number): number | null {
  if (reducedMotion) return null
  el.classList.remove('bump')
  void el.offsetWidth
  el.classList.add('bump')
  if (prevTimer !== null) window.clearTimeout(prevTimer)
  return window.setTimeout(() => el.classList.remove('bump'), ms)
}

function spawnPlacementSparks(piece: PieceShape, row: number, col: number): void {
  if (reducedMotion) return
  const pal = COLORS[piece.color]
  for (const [dr, dc] of piece.cells) {
    const [x, y] = cellPos(row + dr, col + dc)
    const cx = x + CELL / 2
    const cy = y + CELL / 2
    for (let i = 0; i < 2; i += 1) {
      const ang = Math.random() * Math.PI * 2
      const spd = 28 + Math.random() * 44
      shards.push({
        x: cx + Math.cos(ang) * (CELL * 0.36),
        y: cy + Math.sin(ang) * (CELL * 0.36),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 12,
        size: 3 + Math.random() * 2.5,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 6,
        color: pal.hi,
        hi: '#ffffff',
        shape: 'diamond',
        life: 0,
        maxLife: 0.22 + Math.random() * 0.12,
      })
    }
  }
}

function spawnCellBurst(row: number, col: number, color: Exclude<CellColor, 0>): void {
  const [x, y] = cellPos(row, col)
  const cx = x + CELL / 2
  const cy = y + CELL / 2
  const pal = COLORS[color]
  for (let i = 0; i < 5; i += 1) {
    const ang = (Math.PI * 2 * i) / 5 + (Math.random() - 0.5) * 0.7
    const spd = 85 + Math.random() * 145
    shards.push({
      x: cx + (Math.random() - 0.5) * 14,
      y: cy + (Math.random() - 0.5) * 14,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 70,
      size: 4.5 + Math.random() * 5.5,
      rot: Math.random() * Math.PI,
      vRot: (Math.random() - 0.5) * 14,
      color: i % 2 === 0 ? pal.fill : pal.hi,
      hi: pal.hi,
      shape: i === 0 ? 'diamond' : 'rect',
      life: 0,
      maxLife: 0.38 + Math.random() * 0.22,
    })
  }
  // Crisp bright glint diamond right at the popped cell
  shards.push({
    x: cx,
    y: cy,
    vx: 0,
    vy: -14,
    size: 11,
    rot: 0,
    vRot: 2.5,
    color: '#fff9e6',
    hi: '#ffffff',
    shape: 'diamond',
    life: 0,
    maxLife: 0.2,
  })
}

function queueClearEffects(
  snapshot: CellColor[][],
  rows: number[],
  cols: number[],
  anchorRow: number,
  anchorCol: number,
  points: number,
  combo: number,
): void {
  if (reducedMotion) return
  const seen = new Set<number>()
  let sumX = 0
  let sumY = 0
  let count = 0
  const multi = rows.length + cols.length >= 2

  const addCell = (r: number, c: number): void => {
    const k = r * BOARD_SIZE + c
    if (seen.has(k)) return
    seen.add(k)
    const val = snapshot[r]?.[c] ?? 0
    if (val === 0) return
    const dist = Math.hypot(r - anchorRow, c - anchorCol)
    clearCells.push({
      row: r,
      col: c,
      color: val,
      delay: Math.min(0.11, dist * 0.015),
      t: 0,
      flashDur: 0.068,
      popDur: 0.145,
      burst: false,
    })
    const [x, y] = cellPos(r, c)
    sumX += x + CELL / 2
    sumY += y + CELL / 2
    count += 1
  }

  for (const r of rows) for (let c = 0; c < BOARD_SIZE; c += 1) addCell(r, c)
  for (const c of cols) for (let r = 0; r < BOARD_SIZE; r += 1) addCell(r, c)

  const sweepColor = combo >= 2 ? '#ffe07d' : '#f4f8ff'
  for (const r of rows) {
    const [ax] = cellPos(r, Math.max(0, Math.min(BOARD_SIZE - 1, Math.round(anchorCol))))
    clearSweeps.push({ kind: 'row', index: r, origin: ax + CELL / 2, t: 0, dur: 0.25, color: sweepColor })
  }
  for (const c of cols) {
    const [, ay] = cellPos(Math.max(0, Math.min(BOARD_SIZE - 1, Math.round(anchorRow))), c)
    clearSweeps.push({ kind: 'col', index: c, origin: ay + CELL / 2, t: 0, dur: 0.25, color: sweepColor })
  }

  const [ocx, ocy] = cellPos(
    Math.max(0, Math.min(BOARD_SIZE - 1, Math.round(anchorRow))),
    Math.max(0, Math.min(BOARD_SIZE - 1, Math.round(anchorCol))),
  )
  const centerX = count > 0 ? sumX / count : ocx + CELL / 2
  const centerY = count > 0 ? sumY / count : ocy + CELL / 2

  if (multi || combo >= 2) {
    shockwaves.push({
      x: rows.length > 0 && cols.length > 0 ? cellPos(rows[0]!, cols[0]!)[0] + CELL / 2 : centerX,
      y: rows.length > 0 && cols.length > 0 ? cellPos(rows[0]!, cols[0]!)[1] + CELL / 2 : centerY,
      t: 0,
      dur: 0.34,
      maxR: multi ? 170 : 120,
      color: combo >= 2 ? '#ffd166' : '#e0f2fe',
    })
  }

  if (multi) hitstop = 0.038

  const totalLines = rows.length + cols.length
  const text = combo >= 2
    ? `COMBO ×${combo}`
    : totalLines >= 3
      ? `${totalLines} LINES!`
      : totalLines === 2
        ? 'DOUBLE!'
        : `+${points}`
  const sub = combo >= 2 || totalLines >= 2 ? `+${points}` : undefined

  callouts.push({
    text,
    sub,
    x: Math.max(88, Math.min(CANVAS_PX - 88, centerX)),
    y: Math.max(54, Math.min(CANVAS_PX - 46, centerY)),
    t: 0,
    dur: 0.72,
    color: combo >= 2 ? '#ffd166' : totalLines >= 2 ? '#fef08a' : '#ffffff',
    big: multi || combo >= 2,
  })
}

function syncHud(): void {
  if (reducedMotion || state.score === 0 || state.score < scoreAnimTarget) {
    displayScore = state.score
    scoreAnimFrom = state.score
    scoreAnimTarget = state.score
    scoreAnimT = 1
    scoreEl.textContent = String(state.score)
  } else if (state.score !== scoreAnimTarget) {
    scoreAnimFrom = displayScore
    scoreAnimTarget = state.score
    scoreAnimT = 0
    // Guarantee an immediate visible change on frame 0 (never stay stuck at 0 after a move).
    displayScore = Math.max(displayScore + 1, Math.min(state.score, Math.round(scoreAnimFrom + (scoreAnimTarget - scoreAnimFrom) * 0.25)))
    scoreEl.textContent = String(displayScore)
    scoreBumpTimer = bumpEl(scorePillEl, scoreBumpTimer, 220)
  }

  bestEl.textContent = String(state.best)
  if (state.combo >= 2 && !state.over) {
    comboEl.hidden = false
    comboEl.textContent = `Combo ×${state.combo}`
    if (state.combo > lastCombo) {
      comboBumpTimer = bumpEl(comboEl, comboBumpTimer, 280)
    }
  } else {
    comboEl.hidden = true
  }
  lastCombo = state.combo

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
  const animateEnter = trayEnterPending && !reducedMotion
  trayEnterPending = false
  trayEl.replaceChildren()
  state.tray.forEach((slot, idx) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = animateEnter ? 'slot is-entering' : 'slot'
    if (animateEnter) btn.style.setProperty('--enter-delay', `${idx * 50}ms`)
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
  const piece = state.tray[slotIdx]?.piece
  if (!piece || !canPlace(state.board, piece, row, col)) return false

  // Snapshot real colors (including the piece we're about to drop) so cleared lines burst in their true colors.
  const preClear = state.board.map((r) => r.slice())
  for (const [dr, dc] of piece.cells) {
    preClear[row + dr]![col + dc] = piece.color
  }

  const res = placePiece(state, slotIdx, row, col)
  if (!res.placed) return false
  saveBest(state.best)
  selectedSlot = null
  hoverCell = null

  if (!reducedMotion) {
    for (const [dr, dc] of piece.cells) {
      placeAnims.push({ row: row + dr, col: col + dc, t: 0, dur: 0.165 })
    }
  }

  if (res.totalLines > 0) {
    const anchorRow = row + (piece.h - 1) / 2
    const anchorCol = col + (piece.w - 1) / 2
    playClear(res.totalLines, res.combo)
    queueClearEffects(preClear, res.clearedRows, res.clearedCols, anchorRow, anchorCol, res.points, res.combo)
    triggerBoardThump(Math.min(7, 2.8 + res.totalLines * 1.15), res.totalLines >= 2 ? 0.3 : 0.22)
    const label = res.combo >= 2
      ? `COMBO ×${res.combo}! +${res.points}`
      : res.totalLines > 1 ? `${res.totalLines} LINES! +${res.points}` : `+${res.points}`
    statusEl.textContent = `${label}. Score ${state.score}.`
    console.info('[games-web10-blocks] clear', { lines: res.totalLines, combo: res.combo, points: res.points, score: state.score })
  } else {
    playPlace()
    spawnPlacementSparks(piece, row, col)
    triggerBoardThump(1.6, 0.12)
    statusEl.textContent = `Placed. Score ${state.score}.`
  }

  if (res.refilled) trayEnterPending = true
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
  placeAnims.length = 0
  clearCells.length = 0
  clearSweeps.length = 0
  shockwaves.length = 0
  callouts.length = 0
  thumpAmp = 0
  thumpTime = 0
  hitstop = 0
  boardWrap.style.transform = ''
  trayEnterPending = true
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

function drawCellBlock(
  x: number,
  y: number,
  color: Exclude<CellColor, 0>,
  alpha = 1,
  scale = 1,
  flash = 0,
  rot = 0,
  outline = false,
): void {
  const c = COLORS[color]
  ctx.save()
  ctx.globalAlpha = alpha
  if (scale !== 1 || rot !== 0) {
    const cx = x + CELL / 2
    const cy = y + CELL / 2
    ctx.translate(cx, cy)
    if (rot !== 0) ctx.rotate(rot)
    if (scale !== 1) ctx.scale(scale, scale)
    ctx.translate(-cx, -cy)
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

  if (flash > 0) {
    ctx.globalAlpha = alpha * Math.min(1, flash)
    ctx.fillStyle = '#fffdf2'
    ctx.beginPath()
    ctx.roundRect(x, y, CELL, CELL, 8)
    ctx.fill()
  }

  if (outline) {
    ctx.globalAlpha = Math.min(1, alpha + 0.1)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(x + 1, y + 1, CELL - 2, CELL - 2, 7.5)
    ctx.stroke()
  }
  ctx.restore()
}

function drawDiamond(x: number, y: number, r: number, rot: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.beginPath()
  ctx.moveTo(0, -r)
  ctx.lineTo(r * 0.65, 0)
  ctx.lineTo(0, r)
  ctx.lineTo(-r * 0.65, 0)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function render(): void {
  ctx.save()
  ctx.fillStyle = '#121830'
  ctx.fillRect(0, 0, CANVAS_PX, CANVAS_PX)

  // Map active placement pop-settle animations by cell key.
  const placeScale = new Map<number, { scale: number; flash: number }>()
  for (const p of placeAnims) {
    const progress = Math.min(1, p.t / p.dur)
    const inv = 1 - progress
    const scale = 1 + 0.13 * Math.cos(progress * Math.PI * 1.4) * inv
    const flash = Math.max(0, 0.42 * inv * inv)
    placeScale.set(p.row * BOARD_SIZE + p.col, { scale, flash })
  }

  // Board grid cells — calm, crisp, NO noisy clear-line preview glow!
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
        const anim = placeScale.get(r * BOARD_SIZE + c)
        drawCellBlock(x, y, val, 1, anim?.scale ?? 1, anim?.flash ?? 0)
      }
    }
  }

  // Subtle fading light-ribbon sweep across just-cleared lanes
  for (const sw of clearSweeps) {
    const p = Math.min(1, sw.t / sw.dur)
    const eased = easeOutCubic(p)
    const alpha = (1 - p) * 0.58
    const halfSpan = eased * (CANVAS_PX * 0.65)
    ctx.save()
    ctx.globalAlpha = alpha
    if (sw.kind === 'row') {
      const [, y] = cellPos(sw.index, 0)
      const x0 = Math.max(PAD, sw.origin - halfSpan)
      const x1 = Math.min(CANVAS_PX - PAD, sw.origin + halfSpan)
      const grad = ctx.createLinearGradient(x0, 0, x1, 0)
      grad.addColorStop(0, 'rgba(255, 255, 255, 0)')
      grad.addColorStop(0.5, sw.color)
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = grad
      const thickness = (CELL + 4) * (1 - p * 0.45)
      ctx.beginPath()
      ctx.roundRect(x0, y + (CELL - thickness) / 2, Math.max(0, x1 - x0), thickness, 8)
      ctx.fill()
    } else {
      const [x] = cellPos(0, sw.index)
      const y0 = Math.max(PAD, sw.origin - halfSpan)
      const y1 = Math.min(CANVAS_PX - PAD, sw.origin + halfSpan)
      const grad = ctx.createLinearGradient(0, y0, 0, y1)
      grad.addColorStop(0, 'rgba(255, 255, 255, 0)')
      grad.addColorStop(0.5, sw.color)
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = grad
      const thickness = (CELL + 4) * (1 - p * 0.45)
      ctx.beginPath()
      ctx.roundRect(x + (CELL - thickness) / 2, y0, thickness, Math.max(0, y1 - y0), 8)
      ctx.fill()
    }
    ctx.restore()
  }

  // Cleared cells: flash, swell, then pop & dissolve outward from placement point
  for (const cc of clearCells) {
    const localT = cc.t - cc.delay
    const [x, y] = cellPos(cc.row, cc.col)
    if (localT < 0) {
      // Waiting its ripple turn — stay brightly poised
      drawCellBlock(x, y, cc.color, 1, 1.02, 0.25)
    } else if (localT < cc.flashDur) {
      const fp = localT / cc.flashDur
      drawCellBlock(x, y, cc.color, 1, 1 + 0.1 * Math.sin(fp * Math.PI * 0.5), 0.72 * fp)
    } else {
      const pp = Math.min(1, (localT - cc.flashDur) / cc.popDur)
      const scale = Math.max(0.01, (1 - easeOutCubic(pp)) * 1.1)
      drawCellBlock(x, y, cc.color, 1 - pp, scale, (1 - pp) * 0.8, pp * 0.18)
    }
  }

  // Clean snapped placement preview (only the piece cells themselves — no row/col highlights)
  const activePiece = selectedSlot !== null ? state.tray[selectedSlot]?.piece ?? null : null
  const validPreview = activePiece && hoverCell && canPlace(state.board, activePiece, hoverCell.row, hoverCell.col)
  if (activePiece && hoverCell) {
    for (const [dr, dc] of activePiece.cells) {
      const r = hoverCell.row + dr
      const c = hoverCell.col + dc
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) continue
      const [x, y] = cellPos(r, c)
      if (validPreview) {
        drawCellBlock(x, y, activePiece.color, drag?.moved ? 0.88 : 0.55, 1, 0, 0, true)
      } else {
        ctx.fillStyle = 'rgba(244, 63, 94, 0.26)'
        ctx.beginPath()
        ctx.roundRect(x, y, CELL, CELL, 8)
        ctx.fill()
      }
    }
  }

  // Expanding shockwave rings on multi-line & combo clears
  for (const sw of shockwaves) {
    const p = Math.min(1, sw.t / sw.dur)
    const r = 12 + easeOutCubic(p) * sw.maxR
    ctx.save()
    ctx.globalAlpha = (1 - p) * 0.68
    ctx.strokeStyle = sw.color
    ctx.lineWidth = Math.max(1, 5.5 * (1 - p))
    ctx.beginPath()
    ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // Color-matched shattering shards & glints
  for (const s of shards) {
    const p = Math.min(1, s.life / s.maxLife)
    const a = 1 - p * p
    const sz = s.size * (1 - p * 0.45)
    ctx.save()
    ctx.globalAlpha = Math.max(0, a)
    ctx.fillStyle = s.color
    if (s.shape === 'diamond') {
      drawDiamond(s.x, s.y, sz, s.rot)
    } else {
      ctx.translate(s.x, s.y)
      ctx.rotate(s.rot)
      ctx.beginPath()
      ctx.roundRect(-sz / 2, -sz / 2, sz, sz, Math.max(1, sz * 0.25))
      ctx.fill()
    }
    ctx.restore()
  }

  // Floating in-world clear/combo callouts
  for (const co of callouts) {
    const p = Math.min(1, co.t / co.dur)
    const scale = p < 0.24 ? easeOutBack(p / 0.24) : 1 + (p - 0.24) * 0.06
    const alpha = p < 0.68 ? 1 : Math.max(0, 1 - (p - 0.68) / 0.32)
    const dy = -easeOutCubic(p) * 38
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(co.x, co.y + dy)
    ctx.scale(scale, scale)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'

    const size = co.big ? 28 : 24
    ctx.font = `800 ${size}px "Rubik Variable", system-ui, sans-serif`
    ctx.lineWidth = 6
    ctx.strokeStyle = 'rgba(18, 16, 36, 0.85)'
    ctx.strokeText(co.text, 0, co.sub ? -9 : 0)
    ctx.fillStyle = co.color
    ctx.fillText(co.text, 0, co.sub ? -9 : 0)

    if (co.sub) {
      ctx.font = '800 18px "Rubik Variable", system-ui, sans-serif'
      ctx.lineWidth = 5
      ctx.strokeText(co.sub, 0, 15)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(co.sub, 0, 15)
    }
    ctx.restore()
  }

  ctx.restore()
}

function tick(now: number): void {
  const rawDt = Math.min(0.05, Math.max(0, (now - lastAt) / 1000))
  lastAt = now

  // Crisp score counter roll-up
  if (scoreAnimT < 1) {
    scoreAnimT = Math.min(1, scoreAnimT + rawDt / 0.2)
    const next = Math.round(scoreAnimFrom + (scoreAnimTarget - scoreAnimFrom) * easeOutCubic(scoreAnimT))
    if (next !== displayScore) {
      displayScore = next
      scoreEl.textContent = String(displayScore)
    }
  }

  // Damped physical spring board thump (vertical punch, no random buzzing)
  if (thumpAmp > 0 && !reducedMotion) {
    thumpTime += rawDt
    if (thumpTime >= thumpDur) {
      thumpAmp = 0
      boardWrap.style.transform = ''
    } else {
      const p = thumpTime / thumpDur
      const dy = Math.sin(p * Math.PI * 2.5) * thumpAmp * Math.exp(-p * 4.5)
      boardWrap.style.transform = `translate3d(0, ${dy.toFixed(2)}px, 0)`
    }
  }

  // Micro-hitstop pauses clear shatter briefly for crunchy multi-line impact
  let dt = rawDt
  if (hitstop > 0) {
    hitstop = Math.max(0, hitstop - rawDt)
    dt = rawDt * 0.22
  }

  for (let i = placeAnims.length - 1; i >= 0; i -= 1) {
    const p = placeAnims[i]!
    p.t += rawDt
    if (p.t >= p.dur) placeAnims.splice(i, 1)
  }

  for (let i = clearCells.length - 1; i >= 0; i -= 1) {
    const cc = clearCells[i]!
    cc.t += dt
    if (!cc.burst && cc.t >= cc.delay + cc.flashDur * 0.7) {
      cc.burst = true
      spawnCellBurst(cc.row, cc.col, cc.color)
    }
    if (cc.t >= cc.delay + cc.flashDur + cc.popDur) clearCells.splice(i, 1)
  }

  for (let i = clearSweeps.length - 1; i >= 0; i -= 1) {
    const sw = clearSweeps[i]!
    sw.t += dt
    if (sw.t >= sw.dur) clearSweeps.splice(i, 1)
  }

  for (let i = shockwaves.length - 1; i >= 0; i -= 1) {
    const sw = shockwaves[i]!
    sw.t += dt
    if (sw.t >= sw.dur) shockwaves.splice(i, 1)
  }

  for (let i = callouts.length - 1; i >= 0; i -= 1) {
    const co = callouts[i]!
    co.t += rawDt
    if (co.t >= co.dur) callouts.splice(i, 1)
  }

  for (let i = shards.length - 1; i >= 0; i -= 1) {
    const s = shards[i]!
    s.life += dt
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.vx *= Math.pow(0.22, dt)
    s.vy += 420 * dt
    s.rot += s.vRot * dt
    if (s.life >= s.maxLife) shards.splice(i, 1)
  }

  render()
  requestAnimationFrame(tick)
}

render()
requestAnimationFrame(tick)
