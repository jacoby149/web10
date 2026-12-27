import { ask, dialogOpen } from '../../shared/play'
import {
  BIOME_NAMES,
  SLOT_LABELS,
  SLOT_ORDER,
  STAT_KEYS,
  STAT_LABELS,
  createInitialState,
  getCellAt,
  getVisibleEntities,
  heroPose,
  itemPower,
  movePlayer,
  performCombatAction,
  resolveLoot,
  switchHeroClass,
  type DreamState,
  type HeroClass,
  type Item,
  type WorldCell,
} from './engine'
import { createCloud, type CloudStatus, type ConflictChoice } from './cloud'
import {
  LOCAL_BACKUP_KEY,
  LOCAL_SAVE_KEY,
  deserializeWorld,
  describeSave,
  readLocalSave,
  serializeWorld,
  writeLocalSave,
  type WorldSave,
} from './save'
import { getAtlas } from './sprites'

// Authentic 16-bit SNES pixel scaling: 16x16 tiles rendered at 3x = 48x48 crisp pixels
const TILE = 48
const VIEW_W = 768 // 16 tiles wide
const VIEW_H = 480 // 10 tiles high

const canvas = document.querySelector<HTMLCanvasElement>('#dc-canvas')!
const ctx = canvas.getContext('2d')!
canvas.width = VIEW_W
canvas.height = VIEW_H

const hpEl = document.querySelector<HTMLElement>('#dc-hp')!
const lvlEl = document.querySelector<HTMLElement>('#dc-lvl')!
const posEl = document.querySelector<HTMLElement>('#dc-pos')!
const koEl = document.querySelector<HTMLElement>('#dc-ko')!
const bannerEl = document.querySelector<HTMLElement>('#dc-banner')!
const saiyanBtn = document.querySelector<HTMLButtonElement>('#dc-hero-saiyan')!
const alienBtn = document.querySelector<HTMLButtonElement>('#dc-hero-alien')!
const gearChipBtn = document.querySelector<HTMLButtonElement>('#dc-gear-chip')!
const restartBtn = document.querySelector<HTMLButtonElement>('#dc-restart')!
const restartDialog = document.querySelector<HTMLDialogElement>('#dc-restart-dialog')!
const gearDialog = document.querySelector<HTMLDialogElement>('#dc-gear-dialog')!
const statGrid = document.querySelector<HTMLElement>('#dc-stat-grid')!
const gearGrid = document.querySelector<HTMLElement>('#dc-gear-grid')!
const saveChip = document.querySelector<HTMLButtonElement>('#dc-save-chip')!
const saveChipText = document.querySelector<HTMLElement>('#dc-save-chip-text')!
const saveDialog = document.querySelector<HTMLDialogElement>('#dc-save-dialog')!
const saveLine = document.querySelector<HTMLElement>('#dc-save-line')!
const saveNote = document.querySelector<HTMLElement>('#dc-save-note')!
const savePrimary = document.querySelector<HTMLButtonElement>('#dc-save-primary')!
const saveUnlink = document.querySelector<HTMLButtonElement>('#dc-save-unlink')!
const saveClose = document.querySelector<HTMLButtonElement>('#dc-save-close')!
const conflictDialog = document.querySelector<HTMLDialogElement>('#dc-conflict-dialog')!
const conflictLocal = document.querySelector<HTMLElement>('#dc-conflict-local')!
const conflictRemote = document.querySelector<HTMLElement>('#dc-conflict-remote')!

const combatModal = document.querySelector<HTMLElement>('#dc-combat-modal')!
const combatTitle = document.querySelector<HTMLElement>('#dc-combat-title')!
const heroPortraitEl = document.querySelector<HTMLCanvasElement>('#dc-hero-portrait')!
const enemyPortraitEl = document.querySelector<HTMLCanvasElement>('#dc-enemy-portrait')!
const heroPortrait = heroPortraitEl.getContext('2d')!
const enemyPortrait = enemyPortraitEl.getContext('2d')!
const heroNameEl = document.querySelector<HTMLElement>('#dc-hero-name')!
const enemyNameEl = document.querySelector<HTMLElement>('#dc-enemy-name')!
const heroBar = document.querySelector<HTMLElement>('#dc-hero-bar')!
const enemyBar = document.querySelector<HTMLElement>('#dc-enemy-bar')!
const heroHpLabel = document.querySelector<HTMLElement>('#dc-hero-hp-label')!
const enemyHpLabel = document.querySelector<HTMLElement>('#dc-enemy-hp-label')!
const combatLogEl = document.querySelector<HTMLElement>('#dc-combat-log')!

const lootModal = document.querySelector<HTMLElement>('#dc-loot-modal')!
const lootTitle = document.querySelector<HTMLElement>('#dc-loot-title')!
const lootNew = document.querySelector<HTMLElement>('#dc-loot-new')!
const lootOld = document.querySelector<HTMLElement>('#dc-loot-old')!

const endModal = document.querySelector<HTMLElement>('#dc-end-modal')!
const endSub = document.querySelector<HTMLElement>('#dc-end-sub')!

const params = new URLSearchParams(location.search)
const initialHero: HeroClass = params.get('hero') === 'alien' ? 'alien' : 'saiyan'
const atlas = getAtlas()

// Resume from the autosave (works signed out). An explicit ?hero= still wins.
const savedAtLoad = readLocalSave(localStorage)
let state: DreamState = savedAtLoad ? deserializeWorld(savedAtLoad) : createInitialState(initialHero, 20150126)
if (savedAtLoad && params.has('hero')) switchHeroClass(state, initialHero)
let latestLocal: WorldSave | null = savedAtLoad
/** True once the player has acted since the page loaded. Nothing is saved before that. */
let dirty = false
let storageOk = true
let camX = state.playerX * TILE + TILE / 2
let camY = state.playerY * TILE + TILE / 2
let hoverWorld: { x: number; y: number } | null = null

const motes = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 197) % VIEW_W,
  y: (i * 113) % VIEW_H,
  vx: 3 + (i % 3) * 2,
  vy: -3 - (i % 2) * 2,
  phase: i * 1.1,
}))

function drawTile(cell: WorldCell, sx: number, sy: number, waterFrame: 0 | 1): void {
  const b = atlas.biomes[cell.biome]
  const px = Math.round(sx)
  const py = Math.round(sy)

  // Always lay down matching grass ground first so transparent sprite borders sit seamlessly
  const grass = cell.variant > 0.8 ? b.grassFlower : cell.variant > 0.45 ? b.grass1 : b.grass0
  ctx.drawImage(grass, px, py, TILE, TILE)

  if (cell.tile === 'path') {
    ctx.drawImage(b.path, px, py, TILE, TILE)
  } else if (cell.tile === 'water') {
    ctx.drawImage(waterFrame === 0 ? b.water0 : b.water1, px, py, TILE, TILE)
  } else if (cell.tile === 'tree') {
    // Ground contact shadow
    ctx.fillStyle = 'rgba(10, 16, 20, 0.28)'
    ctx.fillRect(px + 9, py + 39, 30, 6)
    ctx.drawImage(b.tree, px, py, TILE, TILE)
  } else if (cell.tile === 'farm') {
    ctx.drawImage(b.farm, px, py, TILE, TILE)
  } else if (cell.tile === 'well') {
    ctx.drawImage(b.path, px, py, TILE, TILE)
    ctx.fillStyle = 'rgba(10, 16, 20, 0.28)'
    ctx.fillRect(px + 9, py + 39, 30, 6)
    ctx.drawImage(b.well, px, py, TILE, TILE)
  } else if (cell.tile === 'ruin') {
    ctx.fillStyle = 'rgba(10, 16, 20, 0.28)'
    ctx.fillRect(px + 6, py + 39, 36, 6)
    ctx.drawImage(b.ruin, px, py, TILE, TILE)
  } else if (cell.tile === 'shrine') {
    const used = state.usedShrineKeys.has(`${cell.x},${cell.y}`)
    ctx.fillStyle = 'rgba(10, 16, 20, 0.26)'
    ctx.fillRect(px + 9, py + 39, 30, 6)
    ctx.drawImage(used ? b.shrineOff : b.shrineOn, px, py, TILE, TILE)
  } else if (cell.tile === 'house_roof') {
    const roof = cell.roofColor === '#1d4ed8' || cell.roofColor === '#0369a1'
      ? b.roofBlue
      : cell.roofColor === '#6d28d9' || cell.roofColor === '#4f46e5' || cell.roofColor === '#312e81'
        ? b.roofSlate
        : b.roofRed
    ctx.drawImage(roof, px, py, TILE, TILE)
  } else if (cell.tile === 'house_wall') {
    ctx.drawImage(b.wallWindow, px, py, TILE, TILE)
  } else if (cell.tile === 'house_door') {
    ctx.drawImage(b.wallDoor, px, py, TILE, TILE)
  }
}

function drawSpriteCrisp(
  target: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  centerX: number,
  bottomY: number,
  scale: number,
  flip = false,
): void {
  const dw = img.width * scale
  const dh = img.height * scale
  target.save()
  target.imageSmoothingEnabled = false
  if (flip) {
    target.translate(Math.round(centerX + dw / 2), Math.round(bottomY - dh))
    target.scale(-1, 1)
    target.drawImage(img, 0, 0, dw, dh)
  } else {
    target.drawImage(img, Math.round(centerX - dw / 2), Math.round(bottomY - dh), dw, dh)
  }
  target.restore()
}

function drawWorld(): void {
  ctx.imageSmoothingEnabled = false
  const targetCamX = state.playerX * TILE + TILE / 2
  const targetCamY = state.playerY * TILE + TILE / 2
  camX += (targetCamX - camX) * 0.2
  camY += (targetCamY - camY) * 0.2

  const startX = Math.round(camX - VIEW_W / 2)
  const startY = Math.round(camY - VIEW_H / 2)
  const minTX = Math.floor(startX / TILE) - 1
  const maxTX = Math.ceil((startX + VIEW_W) / TILE) + 1
  const minTY = Math.floor(startY / TILE) - 1
  const maxTY = Math.ceil((startY + VIEW_H) / TILE) + 1
  const waterFrame: 0 | 1 = Math.floor(state.animTick / 28) % 2 === 0 ? 0 : 1

  ctx.clearRect(0, 0, VIEW_W, VIEW_H)
  for (let wy = minTY; wy <= maxTY; wy++) {
    for (let wx = minTX; wx <= maxTX; wx++) {
      const cell = getCellAt(state, wx, wy)
      drawTile(cell, wx * TILE - startX, wy * TILE - startY, waterFrame)
    }
  }

  // Hover tile pixel frame
  if (hoverWorld && state.mode === 'explore') {
    const hsx = hoverWorld.x * TILE - startX
    const hsy = hoverWorld.y * TILE - startY
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)'
    ctx.lineWidth = 3
    ctx.strokeRect(hsx + 2, hsy + 2, TILE - 4, TILE - 4)
  }

  const vis = getVisibleEntities(state, minTX, minTY, maxTX, maxTY)
  const bob = Math.floor(state.animTick / 26) % 2 === 0 ? 0 : -2

  // Draw chests
  for (const ch of vis.chests) {
    const sx = ch.x * TILE - startX
    const sy = ch.y * TILE - startY
    const img = ch.opened ? atlas.biomes.meadow.chestOpen : atlas.biomes.meadow.chestClosed
    ctx.fillStyle = 'rgba(10, 14, 22, 0.3)'
    ctx.fillRect(sx + 9, sy + 36, 30, 6)
    ctx.drawImage(img, sx, sy, TILE, TILE)
  }

  // Sort characters vertically for proper SNES 3/4 depth overlap
  type DrawActor = { y: number; draw: () => void }
  const actors: DrawActor[] = []

  for (const v of vis.villagers) {
    actors.push({
      y: v.y,
      draw: () => {
        const cx = v.x * TILE - startX + TILE / 2
        const by = v.y * TILE - startY + TILE - 3
        ctx.fillStyle = 'rgba(10, 14, 22, 0.28)'
        ctx.fillRect(cx - 12, by - 5, 24, 6)
        drawSpriteCrisp(ctx, atlas.villagers[v.role], cx, by, 3)
        // Tiny golden pixel indicator over un-met villagers
        if (!state.metVillagerKeys.has(v.key)) {
          ctx.fillStyle = '#1a1426'
          ctx.fillRect(cx - 4, by - 60 + bob, 8, 8)
          ctx.fillStyle = '#facc15'
          ctx.fillRect(cx - 2, by - 58 + bob, 4, 4)
        }
      },
    })
  }

  for (const e of vis.enemies) {
    actors.push({
      y: e.y,
      draw: () => {
        const cx = e.x * TILE - startX + TILE / 2
        const by = e.y * TILE - startY + TILE - 3
        const scale = e.boss ? 3.5 : 3
        ctx.fillStyle = 'rgba(10, 14, 22, 0.32)'
        ctx.fillRect(cx - 15, by - 5, 30, 6)
        drawSpriteCrisp(ctx, atlas.enemies[e.kind], cx, by + (e.boss ? bob : 0), scale)
        if (e.boss) {
          ctx.strokeStyle = '#facc15'
          ctx.lineWidth = 2
          ctx.strokeRect(e.x * TILE - startX + 3, e.y * TILE - startY + 3, TILE - 6, TILE - 6)
        }
      },
    })
  }

  actors.push({
    y: state.playerY,
    draw: () => {
      const cx = state.playerX * TILE - startX + TILE / 2
      const by = state.playerY * TILE - startY + TILE - 2
      ctx.fillStyle = 'rgba(10, 14, 22, 0.34)'
      ctx.fillRect(cx - 14, by - 5, 28, 6)
      const pose = heroPose(state)
      const sheet = pose.sheet === 'side'
        ? (state.heroClass === 'saiyan' ? atlas.saiyanSide : atlas.alienSide)
        : atlas[state.heroClass]
      drawSpriteCrisp(ctx, sheet[pose.frame]!, cx, by, 2.75, pose.flip)
      const tag = `${pose.sheet}-${pose.frame}${pose.flip ? '-flip' : ''}${pose.walking ? '-walking' : ''}`
      if (canvas.dataset.pose !== tag) canvas.dataset.pose = tag // test + assistant hook
    },
  })

  actors.sort((a, b) => a.y - b.y)
  for (const a of actors) a.draw()

  // Crisp pixel motes (fireflies / snow / embers / starlight)
  const biome = getCellAt(state, state.playerX, state.playerY).biome
  ctx.fillStyle = biome === 'ember' ? '#fb923c' : biome === 'frost' ? '#ffffff' : biome === 'dream' ? '#f0abfc' : '#fef08a'
  for (const m of motes) {
    const mx = Math.round(((m.x + state.animTick * m.vx * 0.08) % VIEW_W + VIEW_W) % VIEW_W)
    const my = Math.round(((m.y + state.animTick * m.vy * 0.08) % VIEW_H + VIEW_H) % VIEW_H)
    if (Math.sin(state.animTick * 0.05 + m.phase) > 0.1) {
      ctx.fillRect(mx, my, 3, 3)
    }
  }

  // Nearest-village pixel compass pill
  if (vis.nearestVillage && vis.nearestVillage.dist > 6) {
    const dx = vis.nearestVillage.x - state.playerX
    const dy = vis.nearestVillage.y - state.playerY
    const arrow = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '→' : '←') : (dy > 0 ? '↓' : '↑')
    const label = `${arrow} ${vis.nearestVillage.name} ${vis.nearestVillage.dist}m`
    ctx.font = '700 12px "Silkscreen", monospace'
    const w = ctx.measureText(label).width + 20
    ctx.fillStyle = 'rgba(13, 17, 24, 0.85)'
    ctx.fillRect(12, 12, w, 26)
    ctx.strokeStyle = '#f5b942'
    ctx.lineWidth = 2
    ctx.strokeRect(12, 12, w, 26)
    ctx.fillStyle = '#fde68a'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, 22, 25)
  }
}

function renderItemBox(el: HTMLElement, label: string, item: Item, compare?: Item): void {
  el.className = `item-box rarity-${item.rarity}`
  const rows = STAT_KEYS.map((k) => {
    const val = item.stats[k] ?? 0
    const other = compare?.stats[k] ?? 0
    if (val === 0 && (!compare || other === 0)) return ''
    const delta = compare ? val - other : 0
    const deltaHtml = compare && delta !== 0
      ? ` <span class="${delta > 0 ? 'delta-pos' : 'delta-neg'}">(${delta > 0 ? '+' : ''}${delta})</span>`
      : ''
    return `<div>${STAT_LABELS[k]}: <strong>+${val}</strong>${deltaHtml}</div>`
  }).filter(Boolean).join('')
  el.innerHTML = `<p class="meta">${label} · ${item.rarity} Lv.${item.level}</p><h3>${item.name}</h3>${rows || '<div>No bonuses</div>'}<p class="meta" style="margin-top:6px;">Power ${itemPower(item)}</p>`
}

function syncUi(): void {
  const cell = getCellAt(state, state.playerX, state.playerY)
  hpEl.textContent = `${state.hp}/${state.maxHp}`
  lvlEl.textContent = `L${state.level} ${state.xp}/${state.xpToNext}`
  posEl.textContent = `${state.playerX},${state.playerY}`
  koEl.textContent = `${state.kills}`
  bannerEl.textContent = `${BIOME_NAMES[cell.biome]} · ${state.banner}`
  saiyanBtn.setAttribute('aria-pressed', String(state.heroClass === 'saiyan'))
  alienBtn.setAttribute('aria-pressed', String(state.heroClass === 'alien'))

  const foe = state.activeEnemy
  combatModal.hidden = state.mode !== 'combat' || !foe
  if (foe && state.mode === 'combat') {
    combatTitle.textContent = foe.boss ? `Boss · ${foe.name}` : `${foe.name} (Lv.${foe.level})`
    heroNameEl.textContent = `${state.heroClass === 'saiyan' ? 'Saiyan' : 'Alien'} L${state.level}`
    enemyNameEl.textContent = `${foe.name} L${foe.level}`
    heroBar.style.width = `${Math.max(0, Math.round((state.hp / state.maxHp) * 100))}%`
    enemyBar.style.width = `${Math.max(0, Math.round((foe.hp / foe.maxHp) * 100))}%`
    heroHpLabel.textContent = `${state.hp}/${state.maxHp}`
    enemyHpLabel.textContent = `${foe.hp}/${foe.maxHp}`

    heroPortrait.imageSmoothingEnabled = false
    heroPortrait.clearRect(0, 0, heroPortraitEl.width, heroPortraitEl.height)
    drawSpriteCrisp(heroPortrait, atlas[state.heroClass][0], 64, 122, 4.5)

    enemyPortrait.imageSmoothingEnabled = false
    enemyPortrait.clearRect(0, 0, enemyPortraitEl.width, enemyPortraitEl.height)
    drawSpriteCrisp(enemyPortrait, atlas.enemies[foe.kind], 64, 118, 5.5)

    combatLogEl.innerHTML = state.combatLog.slice(-5).map((l) => `<p class="${l.tone}">${l.text}</p>`).join('')
    combatLogEl.scrollTop = combatLogEl.scrollHeight
  }

  lootModal.hidden = state.mode !== 'loot' || !state.pendingLoot
  if (state.mode === 'loot' && state.pendingLoot) {
    const { item, sourceName, xpGained, leveledUp } = state.pendingLoot
    lootTitle.textContent = `${sourceName} · +${xpGained} XP${leveledUp ? ' · LEVEL UP!' : ''}`
    const current = state.equipped[item.slot]
    renderItemBox(lootNew, `Dropped ${SLOT_LABELS[item.slot]}`, item, current)
    renderItemBox(lootOld, `Equipped ${SLOT_LABELS[item.slot]}`, current)
  }

  endModal.hidden = state.mode !== 'defeat'
  if (state.mode === 'defeat') {
    endSub.textContent = `Reached Lv.${state.level} with ${state.kills} foes defeated and ${state.villagesFound.size} villages discovered.`
  }
}

function renderGearDialog(): void {
  statGrid.innerHTML = STAT_KEYS.map((k) =>
    `<div class="stat-row"><span>${STAT_LABELS[k]}</span><strong>${state.stats[k]}</strong></div>`,
  ).join('')
  gearGrid.innerHTML = SLOT_ORDER.map((slot) => {
    const it = state.equipped[slot]
    return `<div class="gear-slot"><strong>${SLOT_LABELS[slot]}</strong><span>${it.name} · Lv.${it.level} (${it.rarity})</span></div>`
  }).join('')
}

function stepDir(dx: number, dy: number): void {
  if (dialogOpen() || state.mode !== 'explore') return
  movePlayer(state, dx, dy)
  commit()
}

function restart(): void {
  state = createInitialState(state.heroClass, 20150126 + Math.floor(Math.random() * 99999))
  camX = state.playerX * TILE + TILE / 2
  camY = state.playerY * TILE + TILE / 2
  commit()
}

window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  if (state.mode === 'explore') {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); stepDir(0, -1) }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); stepDir(0, 1) }
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); stepDir(-1, 0) }
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); stepDir(1, 0) }
    else if (e.code === 'KeyG') { renderGearDialog(); ask(gearDialog) }
  } else if (state.mode === 'combat') {
    if (e.key === '1') { performCombatAction(state, 'melee'); commit() }
    else if (e.key === '2') { performCombatAction(state, 'magic'); commit() }
    else if (e.key === '3') { performCombatAction(state, 'social'); commit() }
    else if (e.key === '4') { performCombatAction(state, 'run'); commit() }
  } else if (state.mode === 'loot') {
    if (e.code === 'Enter' || e.code === 'Space') { resolveLoot(state, true); commit() }
    else if (e.code === 'KeyS') { resolveLoot(state, false); commit() }
  }
})

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect()
  const sx = ((e.clientX - rect.left) / rect.width) * VIEW_W
  const sy = ((e.clientY - rect.top) / rect.height) * VIEW_H
  hoverWorld = {
    x: Math.floor((sx + camX - VIEW_W / 2) / TILE),
    y: Math.floor((sy + camY - VIEW_H / 2) / TILE),
  }
})
canvas.addEventListener('pointerleave', () => { hoverWorld = null })

canvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'explore') return
  const rect = canvas.getBoundingClientRect()
  const sx = ((e.clientX - rect.left) / rect.width) * VIEW_W
  const sy = ((e.clientY - rect.top) / rect.height) * VIEW_H
  const wx = Math.floor((sx + camX - VIEW_W / 2) / TILE)
  const wy = Math.floor((sy + camY - VIEW_H / 2) / TILE)
  const dx = wx - state.playerX
  const dy = wy - state.playerY
  if (dx === 0 && dy === 0) return
  if (Math.abs(dx) >= Math.abs(dy)) stepDir(dx > 0 ? 1 : -1, 0)
  else stepDir(0, dy > 0 ? 1 : -1)
})

document.querySelectorAll<HTMLButtonElement>('.dpad button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const [dx, dy] = btn.dataset.dir!.split(',').map(Number)
    stepDir(dx!, dy!)
  })
})

document.querySelector('#dc-act-melee')!.addEventListener('click', () => { performCombatAction(state, 'melee'); commit() })
document.querySelector('#dc-act-magic')!.addEventListener('click', () => { performCombatAction(state, 'magic'); commit() })
document.querySelector('#dc-act-social')!.addEventListener('click', () => { performCombatAction(state, 'social'); commit() })
document.querySelector('#dc-act-run')!.addEventListener('click', () => { performCombatAction(state, 'run'); commit() })
document.querySelector('#dc-loot-take')!.addEventListener('click', () => { resolveLoot(state, true); commit() })
document.querySelector('#dc-loot-salvage')!.addEventListener('click', () => { resolveLoot(state, false); commit() })
document.querySelector('#dc-end-restart')!.addEventListener('click', () => restart())

saiyanBtn.addEventListener('click', () => {
  switchHeroClass(state, 'saiyan')
  const url = new URL(location.href)
  url.searchParams.set('hero', 'saiyan')
  history.replaceState(null, '', url)
  commit()
})
alienBtn.addEventListener('click', () => {
  switchHeroClass(state, 'alien')
  const url = new URL(location.href)
  url.searchParams.set('hero', 'alien')
  history.replaceState(null, '', url)
  commit()
})
gearChipBtn.addEventListener('click', () => { renderGearDialog(); ask(gearDialog) })
restartBtn.addEventListener('click', () => ask(restartDialog))
restartDialog.addEventListener('close', () => { if (restartDialog.returnValue === 'restart') restart() })

// ---------------------------------------------------------------------------
// Saving: instant localStorage autosave at every safe step, web10 sync on top
// ---------------------------------------------------------------------------

/** Re-render, then autosave. Called after every player action. */
function commit(): void {
  dirty = true
  syncUi()
  persist()
}

/** Only explore is a safe save point: a fight or loot prompt is not saved, so a
 * refresh there resumes from the last step and no chest or kill is lost. */
function persist(): void {
  if (!dirty || state.mode !== 'explore') return
  const save = serializeWorld(state, cloud.user())
  latestLocal = save
  const ok = writeLocalSave(localStorage, save)
  if (ok !== storageOk) { storageOk = ok; renderSave() }
  cloud.queuePush()
}

function applyRemote(save: WorldSave): void {
  // Keep the replaced device save recoverable.
  try {
    const old = localStorage.getItem(LOCAL_SAVE_KEY)
    if (old) localStorage.setItem(LOCAL_BACKUP_KEY, old)
  } catch { /* storage unavailable */ }
  state = deserializeWorld(save)
  camX = state.playerX * TILE + TILE / 2
  camY = state.playerY * TILE + TILE / 2
  latestLocal = save
  storageOk = writeLocalSave(localStorage, save)
  dirty = false
  const url = new URL(location.href)
  if (url.searchParams.has('hero')) { url.searchParams.set('hero', state.heroClass); history.replaceState(null, '', url) }
  syncUi()
}

function chooseConflict(local: WorldSave, remote: WorldSave): Promise<ConflictChoice> {
  conflictLocal.textContent = describeSave(local)
  conflictRemote.textContent = describeSave(remote)
  return new Promise((resolve) => {
    conflictDialog.addEventListener('close', () => {
      const v = conflictDialog.returnValue
      resolve(v === 'remote' || v === 'local' ? v : 'later')
    }, { once: true })
    if (saveDialog.open) saveDialog.close()
    ask(conflictDialog)
  })
}

let cloudStatus: CloudStatus = { kind: 'local' }
const cloud = createCloud({
  getLocal: () => latestLocal ?? readLocalSave(localStorage),
  isDirty: () => dirty,
  applyRemote,
  resolveConflict: chooseConflict,
  onStatus: (status) => { cloudStatus = status; renderSave() },
})

const CHIP_TEXT: Record<CloudStatus['kind'], string> = {
  local: 'Saved',
  connecting: 'Connecting…',
  'needs-signin': 'Sign in',
  'needs-approval': 'Authorize',
  syncing: 'Syncing…',
  synced: 'Synced',
  conflict: 'Conflict',
  error: 'Sync error',
}

function renderSave(): void {
  const st = cloudStatus
  const user = 'user' in st && st.user ? `@${st.user.username}` : null
  saveChip.dataset.state = storageOk ? st.kind : 'error'
  saveChipText.textContent = storageOk ? CHIP_TEXT[st.kind] : 'Not saved'

  let line = ''
  let note = 'Nothing is sent anywhere until you sign in.'
  let primary: string | null = null
  switch (st.kind) {
    case 'local':
      line = 'Saved on this device.'
      note = 'Your adventure is restored when you refresh. Sign in to keep a copy on your own web10 and pick it up on another device. Nothing is sent until you do.'
      primary = 'Sign in & sync'
      break
    case 'connecting':
      line = 'Waiting for web10 sign-in…'
      note = 'Finish in the sign-in window. Your game keeps saving here meanwhile.'
      break
    case 'needs-signin':
      line = 'Saved on this device. Sign in to sync with web10.'
      primary = 'Sign in & sync'
      break
    case 'needs-approval':
      line = `${user} · approval needed`
      note = 'Allow DreamCast RPG to keep one private save document on your web10.'
      primary = 'Authorize'
      break
    case 'syncing':
      line = `Syncing as ${user}…`
      break
    case 'synced':
      line = `Synced to web10 as ${user}.`
      note = `Last sync ${new Date(st.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Saves follow you every few seconds while you play.`
      primary = 'Sync now'
      break
    case 'conflict':
      line = 'Your saves differ.'
      note = 'This device and web10 hold different adventures. Choose which to keep; nothing is overwritten until you do.'
      primary = 'Choose a save'
      break
    case 'error':
      line = st.message
      note = 'Your progress is still saved on this device. We will retry on the next step.'
      primary = 'Retry'
      break
  }
  if (!storageOk) {
    line = 'This browser blocked saving on this device.'
    note = 'Progress will be lost on refresh unless you sign in and sync to web10.'
  }
  saveLine.textContent = line
  saveNote.textContent = note
  savePrimary.hidden = primary === null
  if (primary) savePrimary.textContent = primary
  savePrimary.disabled = st.kind === 'syncing' || st.kind === 'connecting'
  saveUnlink.hidden = st.kind === 'local' || st.kind === 'connecting'
}

saveChip.addEventListener('click', () => {
  cloud.preload() // fetched on this click so the sign-in popup is not blocked later
  renderSave()
  ask(saveDialog)
})
saveClose.addEventListener('click', () => saveDialog.close())
saveUnlink.addEventListener('click', () => { cloud.disconnect(); saveDialog.close() })
savePrimary.addEventListener('click', () => {
  const st = cloudStatus
  if (st.kind === 'synced' || st.kind === 'conflict' || (st.kind === 'error' && st.user)) void cloud.syncNow()
  else void cloud.connect()
})

function loop(): void {
  state.animTick++
  drawWorld()
  requestAnimationFrame(loop)
}

syncUi()
renderSave()
cloud.start() // silent, and only if this device opted in before
loop()
