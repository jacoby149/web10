import { ask, dialogOpen } from '../../shared/play'
import {
  DIMENSIONS,
  MAP_H,
  MAP_W,
  SLOT_LABELS,
  SLOT_ORDER,
  STAT_KEYS,
  STAT_LABELS,
  createInitialState,
  getActiveEnemy,
  itemPower,
  movePlayer,
  performCombatAction,
  resolveLoot,
  switchHeroClass,
  type DreamState,
  type EnemyKind,
  type HeroClass,
  type Item,
} from './engine'

const TILE = 48
const canvas = document.querySelector<HTMLCanvasElement>('#dc-canvas')!
const ctx = canvas.getContext('2d')!
const hpEl = document.querySelector<HTMLElement>('#dc-hp')!
const lvlEl = document.querySelector<HTMLElement>('#dc-lvl')!
const realmEl = document.querySelector<HTMLElement>('#dc-realm')!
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

const combatModal = document.querySelector<HTMLElement>('#dc-combat-modal')!
const combatTitle = document.querySelector<HTMLElement>('#dc-combat-title')!
const heroPortrait = document.querySelector<HTMLCanvasElement>('#dc-hero-portrait')!.getContext('2d')!
const enemyPortrait = document.querySelector<HTMLCanvasElement>('#dc-enemy-portrait')!.getContext('2d')!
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
const endTitle = document.querySelector<HTMLElement>('#dc-end-title')!
const endSub = document.querySelector<HTMLElement>('#dc-end-sub')!

const params = new URLSearchParams(location.search)
const initialHero: HeroClass = params.get('hero') === 'alien' ? 'alien' : 'saiyan'
let state: DreamState = createInitialState(initialHero, 20150126)

function syncUrl(): void {
  const url = new URL(location.href)
  url.searchParams.set('hero', state.heroClass)
  history.replaceState(null, '', url)
}

function drawHeroSprite(target: CanvasRenderingContext2D, hero: HeroClass, x: number, y: number, size: number, bob = 0): void {
  const u = size / 16
  const py = y + bob
  if (hero === 'saiyan') {
    // Inspired by PortFolio/img/art/saiyan.png! Golden hair, purple headband, crimson tunic, steel sword
    const put = (cx: number, cy: number, cw: number, ch: number, c: string) => {
      target.fillStyle = c
      target.fillRect(Math.round(x + cx * u), Math.round(py + cy * u), Math.ceil(cw * u), Math.ceil(ch * u))
    }
    put(5, 1, 5, 2, '#facc15')
    put(4, 2, 8, 2, '#fde047')
    put(11, 3, 2, 2, '#facc15')
    put(4, 4, 8, 1.5, '#7e22ce') // Purple headband!
    put(5, 5, 6, 5, '#e8f5b8') // Face
    put(6, 7, 1.2, 1.2, '#09090b')
    put(9, 7, 1.2, 1.2, '#09090b')
    put(4, 10, 8, 4, '#be123c') // Tunic
    put(6, 10, 4, 4, '#3b82f6') // Sash/armor
    put(1, 11, 5, 1.4, '#94a3b8') // Blade
    put(5.2, 11, 1.2, 1.2, '#e8f5b8')
    put(5, 14, 2.4, 2, '#1e293b')
    put(8.6, 14, 2.4, 2, '#1e293b')
  } else {
    // Inspired by PortFolio/img/art/alien.png! Lime faceted head, dark eyes, teal jumpsuit
    const put = (cx: number, cy: number, cw: number, ch: number, c: string) => {
      target.fillStyle = c
      target.fillRect(Math.round(x + cx * u), Math.round(py + cy * u), Math.ceil(cw * u), Math.ceil(ch * u))
    }
    put(3, 2, 10, 3, '#bef264')
    put(4, 5, 8, 3, '#a3e635')
    put(6, 8, 4, 1.2, '#bef264')
    put(5, 4.2, 2.2, 1.4, '#09090b') // Alien eyes
    put(8.8, 4.2, 2.2, 1.4, '#09090b')
    put(7, 6.4, 2, 1, '#09090b')
    put(4, 9.2, 8, 4.2, '#1d4ed8')
    put(1.5, 9.5, 2.2, 2.2, '#bef264')
    put(12.3, 9.5, 2.2, 2.2, '#bef264')
    put(5, 13.4, 2.4, 2.4, '#0f766e')
    put(8.6, 13.4, 2.4, 2.4, '#0f766e')
  }
}

function drawEnemySprite(target: CanvasRenderingContext2D, kind: EnemyKind, x: number, y: number, size: number, bob = 0): void {
  const u = size / 16
  const py = y + bob
  const put = (cx: number, cy: number, cw: number, ch: number, c: string) => {
    target.fillStyle = c
    target.fillRect(Math.round(x + cx * u), Math.round(py + cy * u), Math.ceil(cw * u), Math.ceil(ch * u))
  }
  if (kind === 'slime') {
    put(3, 7, 10, 6, '#22d3ee')
    put(4, 5, 8, 3, '#67e8f9')
    put(5, 9, 1.6, 1.6, '#083344')
    put(9.4, 9, 1.6, 1.6, '#083344')
    put(6.5, 11.2, 3, 1, '#083344')
  } else if (kind === 'bandit') {
    put(4, 3, 8, 4, '#334155')
    put(5, 6, 6, 3, '#fde68a')
    put(5.5, 7, 1.4, 1.2, '#ef4444')
    put(9, 7, 1.4, 1.2, '#ef4444')
    put(4, 9, 8, 5, '#451a03')
    put(12, 7, 2, 6, '#cbd5e1')
    put(5, 14, 2.2, 2, '#111827')
    put(8.8, 14, 2.2, 2, '#111827')
  } else if (kind === 'cultist') {
    put(5, 1.5, 6, 4, '#7e22ce')
    put(4, 5, 8, 9, '#581c87')
    put(6, 5.5, 4, 2.6, '#09090b')
    put(6.5, 6.4, 1.1, 1.1, '#facc15')
    put(8.6, 6.4, 1.1, 1.1, '#facc15')
    put(12.2, 3, 1.3, 11, '#a855f7')
    put(11.4, 2, 3, 2, '#f0abfc')
  } else if (kind === 'knight') {
    put(4, 2, 8, 5, '#cbd5e1')
    put(5, 4, 6, 1.4, '#0f172a')
    put(3.5, 7, 9, 6, '#64748b')
    put(6, 7.5, 4, 5, '#dc2626')
    put(12.5, 4, 1.8, 9, '#e2e8f0')
    put(4.8, 13, 2.5, 2.8, '#334155')
    put(8.8, 13, 2.5, 2.8, '#334155')
  } else {
    // Warden Boss!
    put(3, 1, 10, 4, '#f59e0b')
    put(2, 5, 12, 9, '#1e1b4b')
    put(4, 6, 8, 4, '#09090b')
    put(5, 7, 2, 2, '#ef4444')
    put(9, 7, 2, 2, '#ef4444')
    put(5, 10.5, 6, 3, '#a855f7')
    put(13, 2, 2, 12, '#fbbf24')
    put(1, 2, 2, 12, '#fbbf24')
  }
}

function drawWorld(): void {
  const theme = DIMENSIONS[state.dimension - 1]!
  const pulse = Math.sin(state.animTick * 0.08)

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const px = x * TILE
      const py = y * TILE
      const tile = state.tiles[y]![x]!
      const checker = (x + y) % 2 === 0

      ctx.fillStyle = checker ? theme.grassA : theme.grassB
      ctx.fillRect(px, py, TILE, TILE)

      if (tile === 'path') {
        ctx.fillStyle = theme.path
        ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4)
        ctx.fillStyle = 'rgba(255,255,255,0.08)'
        ctx.fillRect(px + 6, py + 6, 8, 6)
      } else if (tile === 'water') {
        ctx.fillStyle = theme.water
        ctx.fillRect(px, py, TILE, TILE)
        ctx.fillStyle = 'rgba(255,255,255,0.2)'
        const wx = 8 + Math.round(pulse * 4)
        ctx.fillRect(px + wx, py + 14, 16, 4)
        ctx.fillRect(px + 22 - Math.round(pulse * 3), py + 32, 14, 4)
      } else if (tile === 'tree') {
        ctx.fillStyle = theme.tree
        ctx.fillRect(px + 18, py + 28, 12, 16)
        ctx.fillStyle = theme.treeTop
        ctx.fillRect(px + 6, py + 6, 36, 26)
        ctx.fillRect(px + 12, py + 2, 24, 8)
      } else if (tile === 'ruin') {
        ctx.fillStyle = theme.ruin
        ctx.fillRect(px + 8, py + 10, 32, 32)
        ctx.fillStyle = 'rgba(0,0,0,0.32)'
        ctx.fillRect(px + 12, py + 16, 10, 22)
      } else if (tile === 'shrine') {
        ctx.fillStyle = state.shrineUsed ? '#475569' : '#38bdf8'
        ctx.fillRect(px + 12, py + 8, 24, 32)
        if (!state.shrineUsed) {
          ctx.fillStyle = '#e0f2fe'
          ctx.fillRect(px + 18, py + 14, 12, 12 + Math.round(pulse * 2))
        }
      } else if (tile === 'portal') {
        const bossAlive = state.enemies.some((e) => e.boss && e.alive)
        ctx.fillStyle = bossAlive ? '#334155' : '#9333ea'
        ctx.beginPath()
        ctx.arc(px + TILE / 2, py + TILE / 2, 20, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = bossAlive ? '#64748b' : '#f0abfc'
        ctx.beginPath()
        ctx.arc(px + TILE / 2, py + TILE / 2, 10 + pulse * 2.5, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // Chests
  for (const chest of state.chests) {
    const px = chest.x * TILE
    const py = chest.y * TILE
    ctx.fillStyle = chest.opened ? '#52525b' : '#b45309'
    ctx.fillRect(px + 10, py + 18, 28, 20)
    ctx.fillStyle = chest.opened ? '#71717a' : '#facc15'
    ctx.fillRect(px + 10, py + 22, 28, 4)
    ctx.fillRect(px + 21, py + 21, 6, 8)
  }

  // Villagers
  for (const v of state.villagers) {
    if (v.freed) continue
    const px = v.x * TILE
    const py = v.y * TILE + Math.round(pulse * 2)
    ctx.fillStyle = '#38bdf8'
    ctx.fillRect(px + 16, py + 20, 16, 18)
    ctx.fillStyle = '#fde68a'
    ctx.fillRect(px + 18, py + 10, 12, 12)
    ctx.fillStyle = '#facc15'
    ctx.fillRect(px + 22, py + 1, 4, 7)
  }

  // Enemies
  for (const e of state.enemies) {
    if (!e.alive) continue
    const bob = Math.sin(state.animTick * 0.1 + e.x) * 2
    drawEnemySprite(ctx, e.kind, e.x * TILE + 4, e.y * TILE + 2, 40, bob)
    if (e.boss) {
      ctx.strokeStyle = '#f59e0b'
      ctx.lineWidth = 2
      ctx.strokeRect(e.x * TILE + 2, e.y * TILE + 2, TILE - 4, TILE - 4)
    }
  }

  // Player!
  drawHeroSprite(ctx, state.heroClass, state.playerX * TILE + 2, state.playerY * TILE + 2, 44, Math.sin(state.animTick * 0.12) * 1.5)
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
  const theme = DIMENSIONS[state.dimension - 1]!
  hpEl.textContent = `${state.hp}/${state.maxHp}`
  lvlEl.textContent = `L${state.level} ${state.xp}/${state.xpToNext}`
  realmEl.textContent = `${state.dimension}/${DIMENSIONS.length}`
  koEl.textContent = `${state.kills}`
  bannerEl.textContent = `${theme.name} · ${state.banner}`
  saiyanBtn.setAttribute('aria-pressed', String(state.heroClass === 'saiyan'))
  alienBtn.setAttribute('aria-pressed', String(state.heroClass === 'alien'))

  // Combat modal
  const foe = getActiveEnemy(state)
  combatModal.hidden = state.mode !== 'combat' || !foe
  if (foe && state.mode === 'combat') {
    combatTitle.textContent = foe.boss ? `BOSS · ${foe.name}` : `${foe.name} (LV.${foe.level})`
    heroNameEl.textContent = `${state.heroClass === 'saiyan' ? 'Saiyan' : 'Alien'} L${state.level}`
    enemyNameEl.textContent = `${foe.name} L${foe.level}`
    heroBar.style.width = `${Math.max(0, Math.round((state.hp / state.maxHp) * 100))}%`
    enemyBar.style.width = `${Math.max(0, Math.round((foe.hp / foe.maxHp) * 100))}%`
    heroHpLabel.textContent = `${state.hp}/${state.maxHp}`
    enemyHpLabel.textContent = `${foe.hp}/${foe.maxHp}`

    heroPortrait.clearRect(0, 0, 64, 64)
    drawHeroSprite(heroPortrait, state.heroClass, 4, 4, 56)
    enemyPortrait.clearRect(0, 0, 64, 64)
    drawEnemySprite(enemyPortrait, foe.kind, 4, 4, 56)

    combatLogEl.innerHTML = state.combatLog.slice(-5).map((l) => `<p class="${l.tone}">${l.text}</p>`).join('')
    combatLogEl.scrollTop = combatLogEl.scrollHeight
  }

  // Loot modal
  lootModal.hidden = state.mode !== 'loot' || !state.pendingLoot
  if (state.mode === 'loot' && state.pendingLoot) {
    const { item, sourceName, xpGained, leveledUp } = state.pendingLoot
    lootTitle.textContent = `${sourceName} · +${xpGained} XP${leveledUp ? ' · LEVEL UP!' : ''}`
    const current = state.equipped[item.slot]
    renderItemBox(lootNew, `Dropped ${SLOT_LABELS[item.slot]}`, item, current)
    renderItemBox(lootOld, `Equipped ${SLOT_LABELS[item.slot]}`, current)
  }

  // End modal
  endModal.hidden = state.mode !== 'victory' && state.mode !== 'defeat'
  if (state.mode === 'victory') {
    endTitle.textContent = 'NEPRON IS FREE!'
    endSub.textContent = `Level ${state.level} · ${state.kills} foes defeated · ${state.villagersFreed} villagers freed`
  } else if (state.mode === 'defeat') {
    endTitle.textContent = 'DREAM FADED'
    endSub.textContent = `Reached ${theme.name} at Level ${state.level} with ${state.kills} defeated.`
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
  syncUi()
}

function restart(): void {
  state = createInitialState(state.heroClass, 20150126 + Math.floor(Math.random() * 999))
  syncUi()
}

// Controls
window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  if (state.mode === 'explore') {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); stepDir(0, -1) }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); stepDir(0, 1) }
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); stepDir(-1, 0) }
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); stepDir(1, 0) }
    else if (e.code === 'KeyG') { renderGearDialog(); ask(gearDialog) }
  } else if (state.mode === 'combat') {
    if (e.key === '1') { performCombatAction(state, 'melee'); syncUi() }
    else if (e.key === '2') { performCombatAction(state, 'magic'); syncUi() }
    else if (e.key === '3') { performCombatAction(state, 'social'); syncUi() }
    else if (e.key === '4') { performCombatAction(state, 'run'); syncUi() }
  } else if (state.mode === 'loot') {
    if (e.code === 'Enter' || e.code === 'Space') { resolveLoot(state, true); syncUi() }
    else if (e.code === 'KeyS') { resolveLoot(state, false); syncUi() }
  }
})

canvas.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'explore') return
  const rect = canvas.getBoundingClientRect()
  const gx = Math.floor(((e.clientX - rect.left) / rect.width) * MAP_W)
  const gy = Math.floor(((e.clientY - rect.top) / rect.height) * MAP_H)
  const dx = gx - state.playerX
  const dy = gy - state.playerY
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

document.querySelector('#dc-act-melee')!.addEventListener('click', () => { performCombatAction(state, 'melee'); syncUi() })
document.querySelector('#dc-act-magic')!.addEventListener('click', () => { performCombatAction(state, 'magic'); syncUi() })
document.querySelector('#dc-act-social')!.addEventListener('click', () => { performCombatAction(state, 'social'); syncUi() })
document.querySelector('#dc-act-run')!.addEventListener('click', () => { performCombatAction(state, 'run'); syncUi() })
document.querySelector('#dc-loot-take')!.addEventListener('click', () => { resolveLoot(state, true); syncUi() })
document.querySelector('#dc-loot-salvage')!.addEventListener('click', () => { resolveLoot(state, false); syncUi() })
document.querySelector('#dc-end-restart')!.addEventListener('click', () => restart())

saiyanBtn.addEventListener('click', () => { switchHeroClass(state, 'saiyan'); syncUrl(); syncUi() })
alienBtn.addEventListener('click', () => { switchHeroClass(state, 'alien'); syncUrl(); syncUi() })
gearChipBtn.addEventListener('click', () => { renderGearDialog(); ask(gearDialog) })
restartBtn.addEventListener('click', () => ask(restartDialog))
restartDialog.addEventListener('close', () => { if (restartDialog.returnValue === 'restart') restart() })

function loop(): void {
  state.animTick++
  ctx.imageSmoothingEnabled = false
  drawWorld()
  requestAnimationFrame(loop)
}

syncUi()
loop()
