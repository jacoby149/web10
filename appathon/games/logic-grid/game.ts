import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import {
  SIZES,
  applyCellAction,
  buildSolutionRows,
  cellKey,
  checkErrors,
  clearBoard,
  countProgress,
  createGame,
  formatClock,
  isSizeId,
  parseCellKey,
  redoMove,
  revealHint,
  setTool,
  staircaseLayout,
  tickTimer,
  toggleAutoX,
  toggleClueChecked,
  undoMove,
  type LogicGameState,
  type SizeId,
  type ToolMode,
} from './engine'

const $ = <T extends Element>(selector: string): T => document.querySelector<T>(selector)!
const fit = $<HTMLElement>('#logic-fit')
const gridWrap = $<HTMLElement>('#logic-grid')
const timerEl = $<HTMLElement>('#logic-timer')
const progressEl = $<HTMLElement>('#logic-progress')
const titleEl = $<HTMLElement>('#logic-title')
const seedEl = $<HTMLElement>('#logic-seed')
const storyEl = $<HTMLElement>('#logic-story')
const cluesEl = $<HTMLOListElement>('#logic-clues')
const feedbackEl = $<HTMLElement>('#logic-feedback')
const rankedEl = $<HTMLElement>('#logic-ranked')
const statusEl = $<HTMLElement>('#logic-status')
const autoXBtn = $<HTMLButtonElement>('#logic-autox')
const undoBtn = $<HTMLButtonElement>('#logic-undo')
const checkBtn = $<HTMLButtonElement>('#logic-check')
const hintBtn = $<HTMLButtonElement>('#logic-hint')
const clearBtn = $<HTMLButtonElement>('#logic-clear')
const newBtn = $<HTMLButtonElement>('#logic-new')
const confirmDialog = $<HTMLDialogElement>('#logic-confirm-dialog')
const confirmTitle = $<HTMLElement>('#logic-confirm-title')
const confirmCopy = $<HTMLElement>('#logic-confirm-copy')
const confirmYes = $<HTMLButtonElement>('#logic-confirm-yes')
const winDialog = $<HTMLDialogElement>('#logic-win-dialog')
const winKicker = $<HTMLElement>('#logic-win-kicker')
const winTime = $<HTMLElement>('#logic-win-time')
const winSize = $<HTMLElement>('#logic-win-size')
const winRank = $<HTMLElement>('#logic-win-rank')
const solutionTable = $<HTMLTableElement>('#logic-solution-table')
const copyLinkBtn = $<HTMLButtonElement>('#logic-copy-link')
const winNextBtn = $<HTMLButtonElement>('#logic-win-next')
const winNewBtn = $<HTMLButtonElement>('#logic-win-new')
const sizeButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-size]')]
const toolButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-tool]')]

const MARK_X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="mark-x" d="M6 6l12 12M18 6L6 18"/></svg>'
const MARK_O_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="mark-o" cx="12" cy="12" r="7.5"/><circle class="mark-o-dot" cx="12" cy="12" r="2.2"/></svg>'

let state: LogicGameState
let cellButtons = new Map<string, HTMLButtonElement>()
let rowLabelEls = new Map<string, HTMLElement>()
let colLabelEls = new Map<string, HTMLElement>()
let focusedKey: string | null = null
let activeCellCoords: { rowCat: number; rowIdx: number; colCat: number; colIdx: number } | null = null
let pendingAction: (() => void) | null = null
let winShown = false
let feedbackTimer: number | null = null

function showFeedback(text: string, tone: 'ok' | 'warn' | 'info' = 'ok', holdMs = 3600): void {
  if (feedbackTimer !== null) {
    window.clearTimeout(feedbackTimer)
    feedbackTimer = null
  }
  feedbackEl.textContent = text
  feedbackEl.className = `feedback${tone === 'warn' ? ' is-warn' : tone === 'info' ? ' is-info' : ''}`
  feedbackEl.hidden = false
  if (holdMs > 0) {
    feedbackTimer = window.setTimeout(() => {
      feedbackTimer = null
      feedbackEl.hidden = true
    }, holdMs)
  }
}

function clearFeedback(): void {
  if (feedbackTimer !== null) {
    window.clearTimeout(feedbackTimer)
    feedbackTimer = null
  }
  feedbackEl.hidden = true
}

function syncUrl(size: SizeId, seed: number): void {
  const url = new URL(location.href)
  url.searchParams.set('size', size)
  url.searchParams.set('seed', String(seed))
  history.replaceState(null, '', url)
}

function nextSize(size: SizeId): SizeId {
  return size === 'small' ? 'medium' : size === 'medium' ? 'large' : 'small'
}

function resizeGrid(): void {
  const { numCats, numItems } = state.puzzle
  const blocks = numCats - 1
  const totalLines = blocks * numItems
  const mobile = window.innerWidth <= 899
  const banner = mobile ? 15 : 18
  const labelW = mobile ? (numItems >= 5 ? 58 : 64) : (numItems >= 5 ? 82 : 86)
  const labelH = mobile ? (numItems >= 5 ? 48 : 54) : (numItems >= 5 ? 64 : 68)
  const availW = Math.max(180, fit.clientWidth - banner - labelW - 18)
  const availH = mobile
    ? Math.max(120, Math.min(window.innerHeight * 0.42, 290) - banner - labelH - 24)
    : Math.max(180, fit.clientHeight - banner - labelH - 20)
  const maxCell = mobile ? 36 : 44
  const cell = Math.max(15, Math.min(maxCell, Math.floor(Math.min(availW / totalLines, availH / totalLines))))
  gridWrap.style.setProperty('--cell', `${cell}px`)
  gridWrap.style.setProperty('--label-w', `${labelW}px`)
  gridWrap.style.setProperty('--label-h', `${labelH}px`)
  gridWrap.style.setProperty('--banner', `${banner}px`)
}

function updateCrosshair(coords: typeof activeCellCoords): void {
  activeCellCoords = coords
  rowLabelEls.forEach((el, k) => el.classList.toggle('is-active', !!coords && k === `${coords.rowCat}:${coords.rowIdx}`))
  colLabelEls.forEach((el, k) => el.classList.toggle('is-active', !!coords && k === `${coords.colCat}:${coords.colIdx}`))
  cellButtons.forEach((btn) => {
    const rCat = Number(btn.dataset.rcat)
    const rIdx = Number(btn.dataset.ridx)
    const cCat = Number(btn.dataset.ccat)
    const cIdx = Number(btn.dataset.cidx)
    const active = !!coords && (
      (rCat === coords.rowCat && rIdx === coords.rowIdx && cCat === coords.colCat) ||
      (cCat === coords.colCat && cIdx === coords.colIdx && rCat === coords.rowCat)
    )
    btn.classList.toggle('is-cross', active)
  })
}

function buildGridDom(): void {
  const { puzzle } = state
  const { numCats, numItems, categories } = puzzle
  const layout = staircaseLayout(numCats)
  const blocks = layout.colCats.length

  cellButtons = new Map()
  rowLabelEls = new Map()
  colLabelEls = new Map()

  const table = document.createElement('div')
  table.className = 'lg-table'
  table.style.gridTemplateColumns = `var(--banner) var(--label-w) repeat(${blocks}, auto)`
  table.style.gridTemplateRows = `var(--banner) var(--label-h) repeat(${blocks}, auto)`

  // Top-left empty corners (2x2)
  const corner = document.createElement('div')
  corner.className = 'lg-corner'
  corner.style.gridColumn = '1 / span 2'
  corner.style.gridRow = '1 / span 2'
  table.append(corner)

  // Column category banners + rotated column item labels
  layout.colCats.forEach((catIdx, colBand) => {
    const cat = categories[catIdx]!
    const banner = document.createElement('div')
    banner.className = `lg-cat-top${colBand === 0 ? ' first' : ''}`
    banner.textContent = cat.name
    banner.style.gridColumn = String(3 + colBand)
    banner.style.gridRow = '1'
    table.append(banner)

    const colLabels = document.createElement('div')
    colLabels.className = `lg-col-labels${colBand === 0 ? ' first' : ''}`
    colLabels.style.gridColumn = String(3 + colBand)
    colLabels.style.gridRow = '2'
    cat.items.forEach((item, idx) => {
      const lbl = document.createElement('span')
      lbl.className = 'lg-col-lbl'
      lbl.textContent = item.label
      lbl.title = item.label
      colLabels.append(lbl)
      colLabelEls.set(`${catIdx}:${idx}`, lbl)
    })
    table.append(colLabels)
  })

  // Row bands (left banner + row labels + staircase sub-grids)
  layout.rowCats.forEach((rowCatIdx, rowBand) => {
    const rowCat = categories[rowCatIdx]!
    const banner = document.createElement('div')
    banner.className = `lg-cat-left${rowBand === 0 ? ' first' : ''}`
    banner.textContent = rowCat.name
    banner.style.gridColumn = '1'
    banner.style.gridRow = String(3 + rowBand)
    table.append(banner)

    const rowLabels = document.createElement('div')
    rowLabels.className = 'lg-row-labels'
    rowLabels.style.gridColumn = '2'
    rowLabels.style.gridRow = String(3 + rowBand)
    rowCat.items.forEach((item, idx) => {
      const lbl = document.createElement('span')
      lbl.className = 'lg-row-lbl'
      lbl.textContent = item.label
      lbl.title = item.label
      rowLabels.append(lbl)
      rowLabelEls.set(`${rowCatIdx}:${idx}`, lbl)
    })
    table.append(rowLabels)

    const subBlocks = layout.blocksForRow(rowBand)
    subBlocks.forEach(({ rowCat: rCat, colCat: cCat }, colBand) => {
      const sub = document.createElement('div')
      sub.className = 'lg-subgrid'
      sub.style.gridColumn = String(3 + colBand)
      sub.style.gridRow = String(3 + rowBand)
      sub.style.gridTemplateColumns = `repeat(${numItems}, var(--cell))`
      sub.style.gridTemplateRows = `repeat(${numItems}, var(--cell))`

      for (let ri = 0; ri < numItems; ri += 1) {
        for (let ci = 0; ci < numItems; ci += 1) {
          const key = cellKey(rCat, ri, cCat, ci)
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = `lg-cell${ci === numItems - 1 ? ' edge-r' : ''}${ri === numItems - 1 ? ' edge-b' : ''}`
          btn.dataset.key = key
          btn.dataset.rcat = String(rCat)
          btn.dataset.ridx = String(ri)
          btn.dataset.ccat = String(cCat)
          btn.dataset.cidx = String(ci)
          btn.setAttribute('role', 'gridcell')
          if (!focusedKey) focusedKey = key
          btn.tabIndex = key === focusedKey ? 0 : -1
          sub.append(btn)
          cellButtons.set(key, btn)
        }
      }
      table.append(sub)
    })
  })

  gridWrap.replaceChildren(table)
}

function buildCluesDom(): void {
  const { puzzle } = state
  titleEl.textContent = puzzle.title
  seedEl.textContent = `#${puzzle.seed}`
  storyEl.textContent = puzzle.story
  const frag = document.createDocumentFragment()
  puzzle.clues.forEach((clue, index) => {
    const li = document.createElement('li')
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'clue-item'
    btn.dataset.clueId = clue.id
    const num = document.createElement('span')
    num.className = 'clue-num'
    num.textContent = String(index + 1)
    const copy = document.createElement('span')
    copy.textContent = clue.text
    btn.append(num, copy)
    li.append(btn)
    frag.append(li)
  })
  cluesEl.replaceChildren(frag)
}

function render(): void {
  const { puzzle, marks, errorKeys, lastHintKey } = state
  const errSet = new Set(errorKeys)
  const { categories } = puzzle

  cellButtons.forEach((btn, key) => {
    const mark = marks[key]
    const rCat = Number(btn.dataset.rcat)
    const rIdx = Number(btn.dataset.ridx)
    const cCat = Number(btn.dataset.ccat)
    const cIdx = Number(btn.dataset.cidx)
    const isEdgeR = cIdx === puzzle.numItems - 1
    const isEdgeB = rIdx === puzzle.numItems - 1

    const classes = ['lg-cell']
    if (isEdgeR) classes.push('edge-r')
    if (isEdgeB) classes.push('edge-b')
    if (activeCellCoords && (
      (rCat === activeCellCoords.rowCat && rIdx === activeCellCoords.rowIdx && cCat === activeCellCoords.colCat) ||
      (cCat === activeCellCoords.colCat && cIdx === activeCellCoords.colIdx && rCat === activeCellCoords.rowCat)
    )) {
      classes.push('is-cross')
    }

    let html = ''
    let desc = 'blank'
    if (mark?.value === 'x') {
      classes.push(mark.auto ? 'is-auto' : 'is-x')
      html = MARK_X_SVG
      desc = mark.auto ? 'auto crossed out' : 'crossed out'
    } else if (mark?.value === 'o') {
      classes.push('is-o')
      html = MARK_O_SVG
      desc = 'matched'
    }
    if (errSet.has(key)) classes.push('is-error')
    if (lastHintKey === key) classes.push('is-hint')

    btn.className = classes.join(' ')
    if (btn.innerHTML !== html) btn.innerHTML = html
    btn.tabIndex = key === focusedKey ? 0 : -1
    const rowLabel = categories[rCat]!.items[rIdx]!.label
    const colLabel = categories[cCat]!.items[cIdx]!.label
    btn.setAttribute('aria-label', `${rowLabel} and ${colLabel}, ${desc}`)
  })

  // Clues check-off state
  cluesEl.querySelectorAll<HTMLButtonElement>('[data-clue-id]').forEach((btn) => {
    const done = !!state.checkedClues[btn.dataset.clueId!]
    btn.classList.toggle('is-done', done)
    btn.setAttribute('aria-pressed', String(done))
  })

  // HUD & controls
  const { placed, total } = countProgress(state)
  progressEl.textContent = `${placed}/${total}`
  timerEl.textContent = formatClock(state.elapsedSeconds)
  autoXBtn.setAttribute('aria-pressed', String(state.autoX))
  undoBtn.disabled = state.undoStack.length === 0
  checkBtn.disabled = state.status !== 'playing'
  hintBtn.disabled = state.status !== 'playing'
  clearBtn.disabled = Object.keys(marks).length === 0
  sizeButtons.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.size === puzzle.size)))
  toolButtons.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.tool === state.tool)))

  rankedEl.textContent = state.hintUsed ? 'Unranked (hint used)' : 'Ranked'
  rankedEl.classList.toggle('is-unranked', state.hintUsed)

  if (state.status === 'won') {
    // Shared leaderboard regex watches #logic-status for /Solved in (\d+) seconds/ — only emit when unassisted.
    statusEl.textContent = state.hintUsed
      ? `Solved in ${state.elapsedSeconds} seconds with hints.`
      : `Solved in ${state.elapsedSeconds} seconds.`
    if (!winShown) {
      winShown = true
      openWinDialog()
    }
  } else {
    statusEl.textContent = ''
  }
}

function openWinDialog(): void {
  const { puzzle } = state
  const spec = SIZES.find((s) => s.id === puzzle.size) ?? SIZES[0]!
  winKicker.textContent = state.hintUsed ? 'Puzzle complete · assisted' : 'Solved by pure logic'
  winTime.textContent = formatClock(state.elapsedSeconds)
  winSize.textContent = spec.label
  winRank.textContent = state.hintUsed ? 'Unranked' : 'Ranked'

  const headRow = `<thead><tr>${puzzle.categories.map((c) => `<th>${c.name}</th>`).join('')}</tr></thead>`
  const rows = buildSolutionRows(puzzle)
    .map((r) => `<tr>${r.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
    .join('')
  solutionTable.innerHTML = `${headRow}<tbody>${rows}</tbody>`
  const next = nextSize(puzzle.size)
  const nextLabel = SIZES.find((s) => s.id === next)!.label
  winNextBtn.textContent = `Try ${nextLabel}`
  copyLinkBtn.textContent = 'Copy link'
  ask(winDialog)
  console.info('[games-logic-grid] puzzle solved', {
    size: puzzle.size,
    seed: puzzle.seed,
    seconds: state.elapsedSeconds,
    hintUsed: state.hintUsed,
    checks: state.checkCount,
  })
}

function start(size: SizeId, seed?: number): void {
  state = createGame(size, seed)
  focusedKey = null
  activeCellCoords = null
  winShown = false
  clearFeedback()
  if (winDialog.open) winDialog.close()
  buildGridDom()
  buildCluesDom()
  syncUrl(state.puzzle.size, state.puzzle.seed)
  render()
  resizeGrid()
  console.info('[games-logic-grid] new puzzle', {
    size: state.puzzle.size,
    seed: state.puzzle.seed,
    theme: state.puzzle.themeId,
    clues: state.puzzle.clues.length,
  })
}

function confirmIfActive(title: string, copy: string, yesLabel: string, action: () => void): void {
  const hasMarks = Object.keys(state.marks).length > 0 && state.status === 'playing'
  if (!hasMarks) {
    action()
    return
  }
  confirmTitle.textContent = title
  confirmCopy.textContent = copy
  confirmYes.textContent = yesLabel
  pendingAction = action
  ask(confirmDialog)
}

function markCell(btn: HTMLButtonElement, action: 'primary' | 'secondary' | 'x' | 'o' | 'empty'): void {
  const rCat = Number(btn.dataset.rcat)
  const rIdx = Number(btn.dataset.ridx)
  const cCat = Number(btn.dataset.ccat)
  const cIdx = Number(btn.dataset.cidx)
  focusedKey = btn.dataset.key ?? focusedKey
  state = applyCellAction(state, rCat, rIdx, cCat, cIdx, action)
  render()
}

function moveFocus(dx: number, dy: number): void {
  const ordered = [...cellButtons.values()]
  if (!ordered.length) return
  const current = focusedKey ? cellButtons.get(focusedKey) : ordered[0]
  if (!current) return
  const curRect = current.getBoundingClientRect()
  const cx = curRect.left + curRect.width / 2
  const cy = curRect.top + curRect.height / 2
  let best: HTMLButtonElement | null = null
  let bestScore = Infinity
  for (const btn of ordered) {
    if (btn === current) continue
    const r = btn.getBoundingClientRect()
    const vx = r.left + r.width / 2 - cx
    const vy = r.top + r.height / 2 - cy
    if (dx > 0 && vx <= 4) continue
    if (dx < 0 && vx >= -4) continue
    if (dy > 0 && vy <= 4) continue
    if (dy < 0 && vy >= -4) continue
    const primary = dx !== 0 ? Math.abs(vx) : Math.abs(vy)
    const secondary = dx !== 0 ? Math.abs(vy) : Math.abs(vx)
    const score = primary + secondary * 2.5
    if (score < bestScore) {
      bestScore = score
      best = btn
    }
  }
  if (best) {
    focusedKey = best.dataset.key ?? null
    best.focus()
    updateCrosshair({
      rowCat: Number(best.dataset.rcat),
      rowIdx: Number(best.dataset.ridx),
      colCat: Number(best.dataset.ccat),
      colIdx: Number(best.dataset.cidx),
    })
  }
}

// Grid pointer interactions
gridWrap.addEventListener('pointerover', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('.lg-cell')
  if (!btn) return
  updateCrosshair({
    rowCat: Number(btn.dataset.rcat),
    rowIdx: Number(btn.dataset.ridx),
    colCat: Number(btn.dataset.ccat),
    colIdx: Number(btn.dataset.cidx),
  })
})
gridWrap.addEventListener('pointerleave', () => updateCrosshair(null))
gridWrap.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('.lg-cell')
  if (btn) markCell(btn, 'primary')
})
gridWrap.addEventListener('contextmenu', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('.lg-cell')
  if (!btn) return
  event.preventDefault()
  markCell(btn, 'secondary')
})
gridWrap.addEventListener('focusin', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('.lg-cell')
  if (!btn) return
  focusedKey = btn.dataset.key ?? null
  updateCrosshair({
    rowCat: Number(btn.dataset.rcat),
    rowIdx: Number(btn.dataset.ridx),
    colCat: Number(btn.dataset.ccat),
    colIdx: Number(btn.dataset.cidx),
  })
})

// Keyboard controls
window.addEventListener('keydown', (event) => {
  if (dialogOpen()) return
  const key = event.key.toLowerCase()
  if ((event.ctrlKey || event.metaKey) && key === 'z') {
    event.preventDefault()
    state = event.shiftKey ? redoMove(state) : undoMove(state)
    render()
    return
  }
  if ((event.ctrlKey || event.metaKey) && key === 'y') {
    event.preventDefault()
    state = redoMove(state)
    render()
    return
  }
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
  const focused = focusedKey ? cellButtons.get(focusedKey) : undefined
  if (event.key === 'ArrowRight') { event.preventDefault(); moveFocus(1, 0) }
  else if (event.key === 'ArrowLeft') { event.preventDefault(); moveFocus(-1, 0) }
  else if (event.key === 'ArrowDown') { event.preventDefault(); moveFocus(0, 1) }
  else if (event.key === 'ArrowUp') { event.preventDefault(); moveFocus(0, -1) }
  else if (key === 'x' && focused) { event.preventDefault(); markCell(focused, 'x') }
  else if (key === 'o' && focused) { event.preventDefault(); markCell(focused, 'o') }
  else if ((event.key === 'Backspace' || event.key === 'Delete') && focused) { event.preventDefault(); markCell(focused, 'empty') }
})

// Clues check-off
cluesEl.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-clue-id]')
  if (!btn?.dataset.clueId) return
  state = toggleClueChecked(state, btn.dataset.clueId)
  render()
})

// Size tabs
sizeButtons.forEach((btn) => btn.addEventListener('click', () => {
  const next = btn.dataset.size
  if (!isSizeId(next) || next === state.puzzle.size) return
  confirmIfActive('Switch puzzle size?', 'Your current marks will be replaced.', 'Switch', () => start(next))
}))

// Tool toggles
toolButtons.forEach((btn) => btn.addEventListener('click', () => {
  const tool = btn.dataset.tool as ToolMode | undefined
  if (tool === 'cycle' || tool === 'x' || tool === 'o') {
    state = setTool(state, tool)
    render()
  }
}))

autoXBtn.addEventListener('click', () => {
  state = toggleAutoX(state)
  showFeedback(state.autoX ? 'Auto-X enabled.' : 'Auto-X paused.', 'info', 2000)
  render()
})
undoBtn.addEventListener('click', () => { state = undoMove(state); render() })
checkBtn.addEventListener('click', () => {
  state = checkErrors(state)
  const count = state.errorKeys.length
  if (count === 0) showFeedback('All marks match the solution so far.', 'ok', 3200)
  else showFeedback(`${count} ${count === 1 ? 'mark does' : 'marks do'} not match the solution.`, 'warn', 4500)
  render()
})
hintBtn.addEventListener('click', () => {
  state = revealHint(state)
  if (state.lastHintKey) {
    const [a, i, b, j] = parseCellKey(state.lastHintKey)
    const labelA = state.puzzle.categories[a]!.items[i]!.label
    const labelB = state.puzzle.categories[b]!.items[j]!.label
    showFeedback(`Hint: ${labelA} = ${labelB} (unranked).`, 'info', 4500)
  }
  render()
})
clearBtn.addEventListener('click', () => {
  confirmIfActive('Clear all marks?', 'This clears your grid marks (Undo can restore them).', 'Clear', () => {
    state = clearBoard(state)
    clearFeedback()
    render()
  })
})
newBtn.addEventListener('click', () => {
  confirmIfActive('Start a new puzzle?', 'Your current marks and timer will reset.', 'New puzzle', () => start(state.puzzle.size))
})

confirmDialog.addEventListener('close', () => {
  if (confirmDialog.returnValue === 'confirm' && pendingAction) pendingAction()
  pendingAction = null
})

winNewBtn.addEventListener('click', () => start(state.puzzle.size))
winNextBtn.addEventListener('click', () => start(nextSize(state.puzzle.size)))

registerShareProvider(() => {
  const size = state.puzzle.size
  const seed = state.puzzle.seed
  const sizeName = SIZES.find((s) => s.id === size)?.label ?? size
  const shareUrl = `${location.origin}${location.pathname}?size=${size}&seed=${seed}`
  const won = state.status === 'won'
  const clock = formatClock(state.elapsedSeconds)
  return {
    title: won ? `Solved ${sizeName} in ${clock} · Logic Grid` : `${sizeName} Logic Grid · Seed ${seed}`,
    description: won
      ? `${sizeName} puzzle (seed ${seed}) solved in ${clock}${state.hintUsed ? ' with hints' : ' by pure deduction'}.`
      : `Try this exact ${sizeName} deduction puzzle (seed ${seed})!`,
    url: shareUrl,
    text: won
      ? `Solved ${sizeName} Logic Grid (seed ${seed}) in ${clock}${state.hintUsed ? '' : ' with no hints'}! Try this exact puzzle:`
      : `Can you solve this ${sizeName} Logic Grid puzzle (seed ${seed})?`,
    captureImage: undefined, // DOM-rendered grid; use crisp Logic Grid og-image card
  }
})
copyLinkBtn.addEventListener('click', async () => {
  const shareUrl = `${location.origin}${location.pathname}?size=${state.puzzle.size}&seed=${state.puzzle.seed}`
  try {
    await navigator.clipboard.writeText(shareUrl)
    copyLinkBtn.textContent = 'Copied!'
  } catch {
    copyLinkBtn.textContent = 'Link in bar'
  }
  window.setTimeout(() => { copyLinkBtn.textContent = 'Copy link' }, 2000)
})

window.setInterval(() => {
  if (state.status !== 'playing' || dialogOpen() || document.hidden) return
  state = tickTimer(state)
  timerEl.textContent = formatClock(state.elapsedSeconds)
}, 1000)

const params = new URLSearchParams(location.search)
const initialSize: SizeId = isSizeId(params.get('size')) ? params.get('size') as SizeId : 'small'
const rawSeed = params.get('seed')
const parsedSeed = rawSeed && /^\d+$/.test(rawSeed) ? Number(rawSeed) : undefined
start(initialSize, parsedSeed)
new ResizeObserver(resizeGrid).observe(fit)
window.addEventListener('resize', resizeGrid)
