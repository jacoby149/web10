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
  itemPower,
  movePlayer,
  performCombatAction,
  resolveLoot,
  switchHeroClass,
  type BiomeId,
  type DreamState,
  type EnemyKind,
  type HeroClass,
  type Item,
  type WorldCell,
} from './engine'

const TILE = 52
const VIEW_W = 832 // 16 tiles wide
const VIEW_H = 520 // 10 tiles high

const canvas = document.querySelector<HTMLCanvasElement>('#dc-canvas')!
const ctx = canvas.getContext('2d')!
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

function configureCanvas(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = VIEW_W * dpr
  canvas.height = VIEW_H * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
configureCanvas()
window.addEventListener('resize', configureCanvas)

const params = new URLSearchParams(location.search)
const initialHero: HeroClass = params.get('hero') === 'alien' ? 'alien' : 'saiyan'
let state: DreamState = createInitialState(initialHero, 20150126)
let camX = state.playerX * TILE
let camY = state.playerY * TILE
let hoverWorld: { x: number; y: number } | null = null

interface BiomePalette {
  grassA: string
  grassB: string
  blade: string
  flowerA: string
  flowerB: string
  pathBorder: string
  pathBase: string
  pathStone: string
  waterDeep: string
  waterLit: string
  shore: string
  bark: string
  leafDark: string
  leafMid: string
  leafLit: string
  wall: string
  wallShade: string
  mote: string
}

const PALETTES: Record<BiomeId, BiomePalette> = {
  meadow: {
    grassA: '#3f8249', grassB: '#377341', blade: '#5ba558',
    flowerA: '#fef08a', flowerB: '#f9a8d4',
    pathBorder: '#8c6943', pathBase: '#c8a475', pathStone: '#dfc092',
    waterDeep: '#1d6fa5', waterLit: '#46a3db', shore: '#e5d0a1',
    bark: '#6b4226', leafDark: '#1e522d', leafMid: '#317d40', leafLit: '#61b55c',
    wall: '#f0e2c6', wallShade: '#c9b48f', mote: '#fef08a',
  },
  ember: {
    grassA: '#6e4033', grassB: '#5c3429', blade: '#96543f',
    flowerA: '#fb923c', flowerB: '#fde047',
    pathBorder: '#472c23', pathBase: '#8f634c', pathStone: '#b07f64',
    waterDeep: '#9a3412', waterLit: '#f97316', shore: '#543125',
    bark: '#3d221c', leafDark: '#4f1e18', leafMid: '#853123', leafLit: '#c25134',
    wall: '#d6c1b2', wallShade: '#9e8474', mote: '#fdba74',
  },
  frost: {
    grassA: '#b8d4e8', grassB: '#a4c4db', blade: '#dff1fc',
    flowerA: '#ffffff', flowerB: '#7dd3fc',
    pathBorder: '#64748b', pathBase: '#94a3b8', pathStone: '#cbd5e1',
    waterDeep: '#0c5c8c', waterLit: '#38bdf8', shore: '#e0f2fe',
    bark: '#3f3b38', leafDark: '#1e4259', leafMid: '#2d6887', leafLit: '#e0f2fe',
    wall: '#e2e8f0', wallShade: '#94a3b8', mote: '#ffffff',
  },
  dream: {
    grassA: '#4a3178', grassB: '#3f2868', blade: '#6f4ca8',
    flowerA: '#f5d0fe', flowerB: '#93c5fd',
    pathBorder: '#3b2463', pathBase: '#8264b0', pathStone: '#b59ce0',
    waterDeep: '#5b21b6', waterLit: '#a855f7', shore: '#c4b5fd',
    bark: '#2d1c47', leafDark: '#301957', leafMid: '#642ea8', leafLit: '#c084fc',
    wall: '#e9d5ff', wallShade: '#a78bfa', mote: '#f0abfc',
  },
}

const motes = Array.from({ length: 26 }, (_, i) => ({
  x: (i * 197) % VIEW_W,
  y: (i * 113) % VIEW_H,
  vx: 5 + (i % 4) * 3,
  vy: -6 - (i % 3) * 3,
  r: 1.5 + (i % 3) * 0.9,
  phase: i * 1.3,
}))

// Crisp, expressive illustrated 2D JRPG characters (NO boxy pixel rectangles!)
function drawHeroArt(t: CanvasRenderingContext2D, hero: HeroClass, cx: number, cy: number, scale = 1, bob = 0, facing: 'left' | 'right' = 'right'): void {
  t.save()
  t.translate(cx, cy + bob)
  // Soft ground shadow
  t.fillStyle = 'rgba(10, 14, 24, 0.34)'
  t.beginPath()
  t.ellipse(0, 18 * scale, 14 * scale, 5 * scale, 0, 0, Math.PI * 2)
  t.fill()
  if (facing === 'left') t.scale(-1, 1)
  t.scale(scale, scale)
  t.lineJoin = 'round'
  t.lineCap = 'round'

  if (hero === 'saiyan') {
    // Flowing violet scarf/headband tail
    const wave = Math.sin(state.animTick * 0.14) * 3
    t.fillStyle = '#7e22ce'
    t.strokeStyle = '#1e1b4b'
    t.lineWidth = 2
    t.beginPath()
    t.moveTo(-6, -12)
    t.quadraticCurveTo(-18, -10 + wave, -22, -2 + wave * 0.8)
    t.lineTo(-17, 2 + wave)
    t.quadraticCurveTo(-13, -6, -5, -7)
    t.closePath()
    t.fill()
    t.stroke()

    // Boots
    t.fillStyle = '#1e293b'
    t.beginPath(); t.roundRect(-9, 10, 7, 9, 3); t.fill(); t.stroke()
    t.beginPath(); t.roundRect(2, 10, 7, 9, 3); t.fill(); t.stroke()

    // Crimson martial gi + blue armor vest
    t.fillStyle = '#be123c'
    t.beginPath(); t.roundRect(-11, -3, 22, 15, 6); t.fill(); t.stroke()
    t.fillStyle = '#2563eb'
    t.beginPath(); t.roundRect(-7, -3, 14, 12, 3); t.fill()
    // Golden belt sash
    t.fillStyle = '#facc15'
    t.fillRect(-10, 7, 20, 3.2)

    // Katana / broadsword held at ready
    t.save()
    t.translate(10, 3)
    t.rotate(-0.45)
    t.fillStyle = '#e2e8f0'
    t.strokeStyle = '#0f172a'
    t.lineWidth = 1.6
    t.beginPath(); t.moveTo(0, -2.5); t.lineTo(18, -1.5); t.lineTo(22, 0); t.lineTo(18, 1.5); t.lineTo(0, 2.5); t.closePath(); t.fill(); t.stroke()
    t.fillStyle = '#f59e0b'
    t.fillRect(-2, -5.5, 3, 11)
    t.restore()

    // Face (warm cel-shaded chibi hero)
    t.fillStyle = '#fae1c3'
    t.strokeStyle = '#1e1b4b'
    t.lineWidth = 2
    t.beginPath()
    t.ellipse(0, -9, 11, 10, 0, 0, Math.PI * 2)
    t.fill()
    t.stroke()
    // Cheek blush
    t.fillStyle = 'rgba(244, 63, 94, 0.28)'
    t.beginPath(); t.arc(-5, -5.5, 2.5, 0, Math.PI * 2); t.arc(6.5, -5.5, 2.5, 0, Math.PI * 2); t.fill()
    // Expressive eyes
    t.fillStyle = '#0f172a'
    t.beginPath(); t.ellipse(-3, -8, 2.1, 2.8, 0, 0, Math.PI * 2); t.ellipse(5, -8, 2.1, 2.8, 0, 0, Math.PI * 2); t.fill()
    t.fillStyle = '#ffffff'
    t.beginPath(); t.arc(-2.3, -9.2, 0.9, 0, Math.PI * 2); t.arc(5.7, -9.2, 0.9, 0, Math.PI * 2); t.fill()
    // Confident smirk
    t.strokeStyle = '#7c2d12'; t.lineWidth = 1.4
    t.beginPath(); t.arc(1.5, -5, 2.5, 0.2, Math.PI - 0.5); t.stroke()

    // Golden spiky Saiyan hair!
    t.fillStyle = '#facc15'
    t.strokeStyle = '#713f12'
    t.lineWidth = 2
    t.beginPath()
    t.moveTo(-12, -11)
    t.lineTo(-16, -18); t.lineTo(-8, -17)
    t.lineTo(-6, -26); t.lineTo(0, -20)
    t.lineTo(6, -27); t.lineTo(8, -19)
    t.lineTo(16, -18); t.lineTo(11, -11)
    t.closePath()
    t.fill()
    t.stroke()
    // Purple headband
    t.fillStyle = '#9333ea'
    t.strokeStyle = '#1e1b4b'
    t.lineWidth = 1.6
    t.beginPath(); t.roundRect(-11.5, -14.5, 23, 4.2, 2); t.fill(); t.stroke()
  } else {
    // Sleek Cosmic Alien Mystic!
    // Hovering glowing plasma orb
    const orbY = -4 + Math.sin(state.animTick * 0.14) * 3
    t.save()
    t.shadowColor = '#22d3ee'
    t.shadowBlur = 14
    t.fillStyle = '#67e8f9'
    t.beginPath(); t.arc(16, orbY, 5.2, 0, Math.PI * 2); t.fill()
    t.fillStyle = '#ecfeff'
    t.beginPath(); t.arc(14.6, orbY - 1.5, 2, 0, Math.PI * 2); t.fill()
    t.restore()

    // Boots
    t.fillStyle = '#0f172a'; t.strokeStyle = '#0f172a'; t.lineWidth = 2
    t.beginPath(); t.roundRect(-8, 10, 6.5, 9, 3); t.fill()
    t.beginPath(); t.roundRect(1.5, 10, 6.5, 9, 3); t.fill()

    // Sleek cosmic jumpsuit + teal core
    t.fillStyle = '#1d4ed8'
    t.strokeStyle = '#082f49'
    t.lineWidth = 2
    t.beginPath(); t.roundRect(-10, -2, 20, 14, 6); t.fill(); t.stroke()
    t.fillStyle = '#0d9488'
    t.beginPath(); t.arc(0, 4, 4.5, 0, Math.PI * 2); t.fill()
    t.fillStyle = '#99f6e4'
    t.beginPath(); t.arc(0, 4, 2.2, 0, Math.PI * 2); t.fill()

    // Sculpted pear-shaped luminous green Alien head
    const headGrad = t.createRadialGradient(-4, -14, 2, 0, -10, 15)
    headGrad.addColorStop(0, '#ecfccb')
    headGrad.addColorStop(0.6, '#a3e635')
    headGrad.addColorStop(1, '#4d7c0f')
    t.fillStyle = headGrad
    t.strokeStyle = '#1a2e05'
    t.lineWidth = 2
    t.beginPath()
    t.moveTo(0, 0)
    t.bezierCurveTo(-13, -4, -15, -22, 0, -23)
    t.bezierCurveTo(15, -22, 13, -4, 0, 0)
    t.closePath()
    t.fill()
    t.stroke()

    // Expressive glossy black almond eyes
    t.fillStyle = '#09090b'
    t.save()
    t.translate(-5, -11); t.rotate(-0.35)
    t.beginPath(); t.ellipse(0, 0, 4.2, 2.6, 0, 0, Math.PI * 2); t.fill()
    t.fillStyle = '#e0f2fe'; t.beginPath(); t.arc(-1.2, -0.7, 1.0, 0, Math.PI * 2); t.fill()
    t.restore()
    t.fillStyle = '#09090b'
    t.save()
    t.translate(5, -11); t.rotate(0.35)
    t.beginPath(); t.ellipse(0, 0, 4.2, 2.6, 0, 0, Math.PI * 2); t.fill()
    t.fillStyle = '#e0f2fe'; t.beginPath(); t.arc(-1.2, -0.7, 1.0, 0, Math.PI * 2); t.fill()
    t.restore()
  }
  t.restore()
}

function drawEnemyArt(t: CanvasRenderingContext2D, kind: EnemyKind, cx: number, cy: number, scale = 1, bob = 0): void {
  t.save()
  t.translate(cx, cy + bob)
  t.fillStyle = 'rgba(10, 14, 24, 0.34)'
  t.beginPath()
  t.ellipse(0, 18 * scale, 14 * scale, 5 * scale, 0, 0, Math.PI * 2)
  t.fill()
  t.scale(scale, scale)
  t.lineJoin = 'round'
  t.lineCap = 'round'

  if (kind === 'slime') {
    const g = t.createRadialGradient(-4, 2, 2, 0, 8, 16)
    g.addColorStop(0, '#cffafe')
    g.addColorStop(0.55, '#22d3ee')
    g.addColorStop(1, '#0e7490')
    t.fillStyle = g
    t.strokeStyle = '#083344'
    t.lineWidth = 2
    t.beginPath()
    t.moveTo(-14, 12)
    t.bezierCurveTo(-15, -6, 15, -6, 14, 12)
    t.quadraticCurveTo(0, 18, -14, 12)
    t.fill(); t.stroke()
    t.fillStyle = 'rgba(255,255,255,0.6)'
    t.beginPath(); t.ellipse(-5, 1, 4, 2.2, -0.4, 0, Math.PI * 2); t.fill()
    t.fillStyle = '#083344'
    t.beginPath(); t.arc(-4.5, 7, 2.1, 0, Math.PI * 2); t.arc(4.5, 7, 2.1, 0, Math.PI * 2); t.fill()
  } else if (kind === 'bandit') {
    t.fillStyle = '#27272a'; t.strokeStyle = '#09090b'; t.lineWidth = 2
    t.beginPath(); t.roundRect(-10, -2, 20, 17, 5); t.fill(); t.stroke()
    // Flowing crimson scarf
    t.fillStyle = '#dc2626'
    t.beginPath(); t.roundRect(-11, -3, 22, 6, 3); t.fill(); t.stroke()
    // Head + hood
    t.fillStyle = '#f3d7b3'
    t.beginPath(); t.arc(0, -9, 9.5, 0, Math.PI * 2); t.fill(); t.stroke()
    t.fillStyle = '#334155'
    t.beginPath(); t.arc(0, -11, 10.5, Math.PI, 0); t.lineTo(10, -7); t.quadraticCurveTo(0, -12, -10, -7); t.closePath(); t.fill(); t.stroke()
    t.fillStyle = '#ef4444'
    t.beginPath(); t.arc(-3.5, -7, 1.8, 0, Math.PI * 2); t.arc(3.5, -7, 1.8, 0, Math.PI * 2); t.fill()
    // Dagger
    t.fillStyle = '#cbd5e1'
    t.beginPath(); t.moveTo(10, 4); t.lineTo(18, -4); t.lineTo(14, 7); t.closePath(); t.fill(); t.stroke()
  } else if (kind === 'cultist') {
    // Tall purple rune robe
    t.fillStyle = '#581c87'; t.strokeStyle = '#1e1038'; t.lineWidth = 2
    t.beginPath(); t.moveTo(-12, 16); t.lineTo(-8, -4); t.lineTo(8, -4); t.lineTo(12, 16); t.closePath(); t.fill(); t.stroke()
    t.fillStyle = '#c084fc'
    t.fillRect(-2, -1, 4, 15)
    // Pointed hood
    t.fillStyle = '#6b21a8'
    t.beginPath(); t.moveTo(-10, -4); t.lineTo(0, -23); t.lineTo(10, -4); t.closePath(); t.fill(); t.stroke()
    t.fillStyle = '#09090b'
    t.beginPath(); t.ellipse(0, -8, 6, 4.5, 0, 0, Math.PI * 2); t.fill()
    t.fillStyle = '#facc15'
    t.beginPath(); t.arc(-2.5, -8, 1.5, 0, Math.PI * 2); t.arc(2.5, -8, 1.5, 0, Math.PI * 2); t.fill()
    // Glowing staff
    t.strokeStyle = '#78350f'; t.lineWidth = 2.6
    t.beginPath(); t.moveTo(12, 15); t.lineTo(14, -12); t.stroke()
    t.save(); t.shadowColor = '#e879f9'; t.shadowBlur = 12; t.fillStyle = '#f0abfc'
    t.beginPath(); t.arc(14, -14, 4, 0, Math.PI * 2); t.fill(); t.restore()
  } else if (kind === 'knight') {
    t.fillStyle = '#475569'; t.strokeStyle = '#0f172a'; t.lineWidth = 2
    t.beginPath(); t.roundRect(-12, -3, 24, 19, 5); t.fill(); t.stroke()
    // Crimson shield
    t.fillStyle = '#b91c1c'
    t.beginPath(); t.moveTo(-13, -1); t.lineTo(-4, -1); t.lineTo(-4, 10); t.lineTo(-8.5, 14); t.lineTo(-13, 10); t.closePath(); t.fill(); t.stroke()
    // Plumed helm
    t.fillStyle = '#dc2626'
    t.beginPath(); t.ellipse(0, -20, 4, 6, 0.25, 0, Math.PI * 2); t.fill(); t.stroke()
    t.fillStyle = '#cbd5e1'
    t.beginPath(); t.arc(0, -10, 9.5, 0, Math.PI * 2); t.fill(); t.stroke()
    t.fillStyle = '#0f172a'; t.fillRect(-6.5, -11, 13, 3.2)
    t.fillStyle = '#38bdf8'; t.fillRect(-4, -10.3, 2.5, 1.8); t.fillRect(1.5, -10.3, 2.5, 1.8)
    // Broadsword
    t.fillStyle = '#e2e8f0'
    t.beginPath(); t.moveTo(11, 6); t.lineTo(15, -14); t.lineTo(17, 6); t.closePath(); t.fill(); t.stroke()
  } else {
    // Floating Crowned Warden Boss!
    t.save()
    t.shadowColor = '#a855f7'; t.shadowBlur = 18
    t.fillStyle = '#1e1b4b'; t.strokeStyle = '#f59e0b'; t.lineWidth = 2.2
    t.beginPath(); t.moveTo(-15, 14); t.lineTo(-11, -8); t.lineTo(11, -8); t.lineTo(15, 14); t.quadraticCurveTo(0, 19, -15, 14); t.fill(); t.stroke()
    t.fillStyle = '#facc15'
    t.beginPath()
    t.moveTo(-11, -10); t.lineTo(-13, -22); t.lineTo(-5, -16); t.lineTo(0, -25); t.lineTo(5, -16); t.lineTo(13, -22); t.lineTo(11, -10); t.closePath()
    t.fill(); t.stroke()
    t.fillStyle = '#ef4444'
    t.beginPath(); t.arc(-4.5, -3, 2.5, 0, Math.PI * 2); t.arc(4.5, -3, 2.5, 0, Math.PI * 2); t.fill()
    t.restore()
  }
  t.restore()
}

function drawVillagerArt(t: CanvasRenderingContext2D, cx: number, cy: number, role: string, bob: number): void {
  t.save()
  t.translate(cx, cy + bob)
  t.fillStyle = 'rgba(10, 14, 24, 0.3)'
  t.beginPath(); t.ellipse(0, 16, 11, 4, 0, 0, Math.PI * 2); t.fill()
  const tunic = role === 'Healer' ? '#0ea5e9' : role === 'Smith' ? '#b45309' : role === 'Elder' ? '#7c3aed' : '#16a34a'
  t.fillStyle = tunic; t.strokeStyle = '#0f172a'; t.lineWidth = 1.8
  t.beginPath(); t.roundRect(-8, -2, 16, 15, 5); t.fill(); t.stroke()
  t.fillStyle = '#fae1c3'
  t.beginPath(); t.arc(0, -8, 8, 0, Math.PI * 2); t.fill(); t.stroke()
  t.fillStyle = '#0f172a'
  t.beginPath(); t.arc(-2.5, -8, 1.4, 0, Math.PI * 2); t.arc(2.5, -8, 1.4, 0, Math.PI * 2); t.fill()
  // Friendly gold indicator bobber
  t.fillStyle = '#facc15'
  t.beginPath(); t.arc(0, -21, 3.2, 0, Math.PI * 2); t.fill()
  t.restore()
}

function drawCell(cell: WorldCell, sx: number, sy: number, pal: BiomePalette): void {
  const h = cell.variant
  // Base meadow
  ctx.fillStyle = h > 0.5 ? pal.grassA : pal.grassB
  ctx.fillRect(sx, sy, TILE + 0.5, TILE + 0.5)

  if (cell.tile === 'grass') {
    if (h > 0.65) {
      ctx.fillStyle = pal.blade
      const bx = sx + 8 + (h * 26)
      const by = sy + 12 + (((h * 7) % 1) * 20)
      ctx.fillRect(bx, by, 2, 7)
      ctx.fillRect(bx + 4, by + 2, 2, 5)
    }
    if (h > 0.85) {
      ctx.fillStyle = h > 0.92 ? pal.flowerA : pal.flowerB
      ctx.beginPath()
      ctx.arc(sx + 16 + (h * 18) % 24, sy + 20 + (h * 31) % 20, 2.8, 0, Math.PI * 2)
      ctx.fill()
    }
    return
  }

  if (cell.tile === 'path') {
    ctx.fillStyle = pal.pathBase
    ctx.fillRect(sx, sy, TILE + 0.5, TILE + 0.5)
    ctx.fillStyle = pal.pathStone
    ctx.beginPath()
    ctx.roundRect(sx + 6 + (h * 6), sy + 8, 15, 11, 4)
    ctx.roundRect(sx + 26, sy + 26 - (h * 5), 16, 11, 4)
    ctx.fill()
    return
  }

  if (cell.tile === 'farm') {
    ctx.fillStyle = '#5c3a21'
    ctx.fillRect(sx + 3, sy + 3, TILE - 6, TILE - 6)
    ctx.fillStyle = '#3b2413'
    for (let ry = 10; ry < TILE - 8; ry += 10) ctx.fillRect(sx + 6, sy + ry, TILE - 12, 4)
    ctx.fillStyle = '#4ade80'
    for (let rx = 11; rx < TILE - 10; rx += 12) {
      ctx.beginPath(); ctx.arc(sx + rx, sy + 14, 3, 0, Math.PI * 2); ctx.arc(sx + rx, sy + 32, 3, 0, Math.PI * 2); ctx.fill()
    }
    return
  }

  if (cell.tile === 'water') {
    ctx.fillStyle = pal.shore
    ctx.fillRect(sx, sy, TILE + 0.5, TILE + 0.5)
    ctx.fillStyle = pal.waterDeep
    ctx.beginPath(); ctx.roundRect(sx + 2, sy + 2, TILE - 4, TILE - 4, 8); ctx.fill()
    ctx.fillStyle = pal.waterLit
    const wx = sx + 10 + Math.sin(state.animTick * 0.05 + cell.x + cell.y) * 5
    ctx.fillRect(wx, sy + 16, 18, 3)
    ctx.fillRect(wx - 3, sy + 32, 13, 2.5)
    return
  }

  if (cell.tile === 'tree') {
    const sway = Math.sin(state.animTick * 0.04 + cell.x * 0.7) * 1.6
    ctx.fillStyle = 'rgba(8, 12, 22, 0.32)'
    ctx.beginPath(); ctx.ellipse(sx + 26, sy + 43, 18, 6.5, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = pal.bark
    ctx.beginPath(); ctx.roundRect(sx + 20, sy + 26, 12, 18, 3); ctx.fill()
    ctx.fillStyle = pal.leafDark
    ctx.beginPath(); ctx.arc(sx + 26 + sway * 0.4, sy + 21, 18, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = pal.leafMid
    ctx.beginPath()
    ctx.arc(sx + 18 + sway, sy + 18, 13, 0, Math.PI * 2)
    ctx.arc(sx + 33 + sway, sy + 19, 13, 0, Math.PI * 2)
    ctx.arc(sx + 26 + sway, sy + 11, 13, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = pal.leafLit
    ctx.beginPath(); ctx.arc(sx + 21 + sway, sy + 10, 6.5, 0, Math.PI * 2); ctx.fill()
    return
  }

  if (cell.tile === 'house_roof') {
    ctx.fillStyle = cell.roofColor ?? '#b45309'
    ctx.fillRect(sx, sy + 6, TILE + 0.5, TILE - 4)
    ctx.fillStyle = 'rgba(0,0,0,0.22)'
    ctx.fillRect(sx, sy + TILE - 7, TILE + 0.5, 9)
    // Shingle lines
    ctx.fillStyle = 'rgba(255,255,255,0.16)'
    ctx.fillRect(sx, sy + 12, TILE + 0.5, 4)
    ctx.fillRect(sx, sy + 26, TILE + 0.5, 4)
    return
  }

  if (cell.tile === 'house_wall') {
    ctx.fillStyle = pal.wall
    ctx.fillRect(sx, sy, TILE + 0.5, TILE - 2)
    ctx.fillStyle = pal.wallShade
    ctx.fillRect(sx, sy + TILE - 10, TILE + 0.5, 8)
    // Warm glowing cottage window!
    ctx.fillStyle = '#451a03'
    ctx.beginPath(); ctx.roundRect(sx + 14, sy + 12, 24, 20, 4); ctx.fill()
    ctx.fillStyle = '#fde68a'
    ctx.fillRect(sx + 17, sy + 15, 8, 6.5)
    ctx.fillRect(sx + 27, sy + 15, 8, 6.5)
    ctx.fillRect(sx + 17, sy + 23.5, 8, 6)
    ctx.fillRect(sx + 27, sy + 23.5, 8, 6)
    return
  }

  if (cell.tile === 'house_door') {
    ctx.fillStyle = pal.wall
    ctx.fillRect(sx, sy, TILE + 0.5, TILE - 2)
    ctx.fillStyle = '#78350f'
    ctx.beginPath(); ctx.roundRect(sx + 13, sy + 10, 26, 40, [12, 12, 0, 0]); ctx.fill()
    ctx.fillStyle = '#facc15'
    ctx.beginPath(); ctx.arc(sx + 33, sy + 30, 3, 0, Math.PI * 2); tCtx(ctx)
    return
  }

  if (cell.tile === 'well') {
    ctx.fillStyle = pal.pathBase
    ctx.fillRect(sx, sy, TILE + 0.5, TILE + 0.5)
    ctx.fillStyle = 'rgba(8,12,22,0.32)'
    ctx.beginPath(); ctx.ellipse(sx + 26, sy + 38, 20, 8, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#64748b'
    ctx.beginPath(); ctx.arc(sx + 26, sy + 26, 17, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#38bdf8'
    ctx.beginPath(); ctx.arc(sx + 26, sy + 26, 12, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#e0f2fe'
    ctx.beginPath(); ctx.arc(sx + 22, sy + 22, 4, 0, Math.PI * 2); ctx.fill()
    return
  }

  if (cell.tile === 'ruin') {
    ctx.fillStyle = '#64748b'
    ctx.beginPath(); ctx.roundRect(sx + 10, sy + 10, 32, 34, 5); ctx.fill()
    ctx.fillStyle = '#94a3b8'
    ctx.fillRect(sx + 10, sy + 10, 32, 8)
    return
  }

  if (cell.tile === 'shrine') {
    const used = state.usedShrineKeys.has(`${cell.x},${cell.y}`)
    ctx.fillStyle = '#475569'
    ctx.beginPath(); ctx.roundRect(sx + 12, sy + 30, 28, 14, 4); ctx.fill()
    if (!used) {
      const fy = sy + 18 + Math.sin(state.animTick * 0.08) * 3
      ctx.save(); ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 16
      ctx.fillStyle = '#38bdf8'
      ctx.beginPath(); ctx.moveTo(sx + 26, fy - 12); ctx.lineTo(sx + 36, fy); ctx.lineTo(sx + 26, fy + 12); ctx.lineTo(sx + 16, fy); ctx.closePath(); ctx.fill()
      ctx.fillStyle = '#e0f2fe'
      ctx.beginPath(); ctx.moveTo(sx + 26, fy - 8); ctx.lineTo(sx + 31, fy); ctx.lineTo(sx + 26, fy + 5); ctx.lineTo(sx + 21, fy); ctx.closePath(); ctx.fill()
      ctx.restore()
    }
  }
}

function tCtx(c: CanvasRenderingContext2D): void { c.fill() }

function drawWorld(): void {
  // Smooth camera follow
  const targetCamX = state.playerX * TILE + TILE / 2
  const targetCamY = state.playerY * TILE + TILE / 2
  camX += (targetCamX - camX) * 0.16
  camY += (targetCamY - camY) * 0.16

  const startWorldX = camX - VIEW_W / 2
  const startWorldY = camY - VIEW_H / 2
  const minTX = Math.floor(startWorldX / TILE) - 1
  const maxTX = Math.ceil((startWorldX + VIEW_W) / TILE) + 1
  const minTY = Math.floor(startWorldY / TILE) - 1
  const maxTY = Math.ceil((startWorldY + VIEW_H) / TILE) + 1

  ctx.clearRect(0, 0, VIEW_W, VIEW_H)
  for (let wy = minTY; wy <= maxTY; wy++) {
    for (let wx = minTX; wx <= maxTX; wx++) {
      const cell = getCellAt(state, wx, wy)
      const sx = wx * TILE - startWorldX
      const sy = wy * TILE - startWorldY
      drawCell(cell, sx, sy, PALETTES[cell.biome])
    }
  }

  if (hoverWorld && state.mode === 'explore') {
    const hsx = hoverWorld.x * TILE - startWorldX
    const hsy = hoverWorld.y * TILE - startWorldY
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)'
    ctx.lineWidth = 2.5
    ctx.beginPath(); ctx.roundRect(hsx + 2, hsy + 2, TILE - 4, TILE - 4, 8); ctx.stroke()
  }

  const vis = getVisibleEntities(state, minTX, minTY, maxTX, maxTY)
  const bob = Math.sin(state.animTick * 0.1) * 2.2

  // Chests
  for (const chest of vis.chests) {
    const sx = chest.x * TILE - startWorldX + TILE / 2
    const sy = chest.y * TILE - startWorldY + TILE / 2
    ctx.fillStyle = 'rgba(8,12,22,0.32)'
    ctx.beginPath(); ctx.ellipse(sx, sy + 14, 15, 5, 0, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = chest.opened ? '#52525b' : '#92400e'
    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.8
    ctx.beginPath(); ctx.roundRect(sx - 14, sy - 6, 28, 20, 4); ctx.fill(); ctx.stroke()
    ctx.fillStyle = chest.opened ? '#71717a' : '#facc15'
    ctx.fillRect(sx - 14, sy, 28, 4)
    ctx.fillRect(sx - 4, sy - 1, 8, 7)
  }

  // Villagers
  for (const v of vis.villagers) {
    const sx = v.x * TILE - startWorldX + TILE / 2
    const sy = v.y * TILE - startWorldY + TILE / 2
    drawVillagerArt(ctx, sx, sy, v.role, bob * 0.7)
  }

  // Enemies
  for (const e of vis.enemies) {
    const sx = e.x * TILE - startWorldX + TILE / 2
    const sy = e.y * TILE - startWorldY + TILE / 2
    drawEnemyArt(ctx, e.kind, sx, sy, e.boss ? 1.12 : 0.96, Math.sin(state.animTick * 0.1 + e.x) * 2.4)
    if (e.boss) {
      ctx.strokeStyle = 'rgba(250,204,21,0.75)'
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(sx, sy + 2, 24, 0, Math.PI * 2); ctx.stroke()
    }
  }

  // Player Hero!
  const psx = state.playerX * TILE - startWorldX + TILE / 2
  const psy = state.playerY * TILE - startWorldY + TILE / 2
  drawHeroArt(ctx, state.heroClass, psx, psy, 1.0, Math.sin(state.animTick * 0.12) * 1.8, state.facing)

  // Floating biome motes
  const curBiome = getCellAt(state, state.playerX, state.playerY).biome
  ctx.fillStyle = PALETTES[curBiome].mote
  for (const m of motes) {
    const mx = ((m.x + state.animTick * m.vx * 0.08) % VIEW_W + VIEW_W) % VIEW_W
    const my = ((m.y + state.animTick * m.vy * 0.08) % VIEW_H + VIEW_H) % VIEW_H
    ctx.globalAlpha = 0.28 + 0.45 * Math.abs(Math.sin(state.animTick * 0.04 + m.phase))
    ctx.beginPath(); ctx.arc(mx, my, m.r, 0, Math.PI * 2); ctx.fill()
  }
  ctx.globalAlpha = 1

  // Warm light & soft vignette
  const light = ctx.createRadialGradient(VIEW_W * 0.15, VIEW_H * 0.12, 20, VIEW_W * 0.5, VIEW_H * 0.5, VIEW_W * 0.78)
  light.addColorStop(0, 'rgba(255, 244, 214, 0.1)')
  light.addColorStop(0.55, 'rgba(0, 0, 0, 0)')
  light.addColorStop(1, 'rgba(6, 9, 18, 0.36)')
  ctx.fillStyle = light
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)

  // Compact nearest-village compass pill inside canvas
  if (vis.nearestVillage && vis.nearestVillage.dist > 5) {
    const dx = vis.nearestVillage.x - state.playerX
    const dy = vis.nearestVillage.y - state.playerY
    const arrow = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '→' : '←') : (dy > 0 ? '↓' : '↑')
    const label = `${arrow} ${vis.nearestVillage.name} · ${vis.nearestVillage.dist}m`
    ctx.save()
    ctx.font = '600 13px "Inter Variable", "Inter", system-ui, sans-serif'
    const w = ctx.measureText(label).width + 24
    ctx.fillStyle = 'rgba(13, 17, 24, 0.78)'
    ctx.beginPath(); ctx.roundRect(14, 14, w, 30, 999); ctx.fill()
    ctx.strokeStyle = 'rgba(245, 185, 66, 0.45)'; ctx.lineWidth = 1.2; ctx.stroke()
    ctx.fillStyle = '#fde68a'; ctx.textBaseline = 'middle'; ctx.fillText(label, 26, 29.5)
    ctx.restore()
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

    heroPortrait.clearRect(0, 0, 128, 128)
    drawHeroArt(heroPortrait, state.heroClass, 64, 72, 2.25, 0, 'right')
    enemyPortrait.clearRect(0, 0, 128, 128)
    drawEnemyArt(enemyPortrait, foe.kind, 64, 72, 2.25, 0)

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
  syncUi()
}

function restart(): void {
  state = createInitialState(state.heroClass, 20150126 + Math.floor(Math.random() * 99999))
  camX = state.playerX * TILE
  camY = state.playerY * TILE
  syncUi()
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
    if (e.key === '1') { performCombatAction(state, 'melee'); syncUi() }
    else if (e.key === '2') { performCombatAction(state, 'magic'); syncUi() }
    else if (e.key === '3') { performCombatAction(state, 'social'); syncUi() }
    else if (e.key === '4') { performCombatAction(state, 'run'); syncUi() }
  } else if (state.mode === 'loot') {
    if (e.code === 'Enter' || e.code === 'Space') { resolveLoot(state, true); syncUi() }
    else if (e.code === 'KeyS') { resolveLoot(state, false); syncUi() }
  }
})

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect()
  const sx = ((e.clientX - rect.left) / rect.width) * VIEW_W
  const sy = ((e.clientY - rect.top) / rect.height) * VIEW_H
  const wx = Math.floor((sx + camX - VIEW_W / 2) / TILE)
  const wy = Math.floor((sy + camY - VIEW_H / 2) / TILE)
  hoverWorld = { x: wx, y: wy }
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

document.querySelector('#dc-act-melee')!.addEventListener('click', () => { performCombatAction(state, 'melee'); syncUi() })
document.querySelector('#dc-act-magic')!.addEventListener('click', () => { performCombatAction(state, 'magic'); syncUi() })
document.querySelector('#dc-act-social')!.addEventListener('click', () => { performCombatAction(state, 'social'); syncUi() })
document.querySelector('#dc-act-run')!.addEventListener('click', () => { performCombatAction(state, 'run'); syncUi() })
document.querySelector('#dc-loot-take')!.addEventListener('click', () => { resolveLoot(state, true); syncUi() })
document.querySelector('#dc-loot-salvage')!.addEventListener('click', () => { resolveLoot(state, false); syncUi() })
document.querySelector('#dc-end-restart')!.addEventListener('click', () => restart())

saiyanBtn.addEventListener('click', () => { switchHeroClass(state, 'saiyan'); const url = new URL(location.href); url.searchParams.set('hero', 'saiyan'); history.replaceState(null, '', url); syncUi() })
alienBtn.addEventListener('click', () => { switchHeroClass(state, 'alien'); const url = new URL(location.href); url.searchParams.set('hero', 'alien'); history.replaceState(null, '', url); syncUi() })
gearChipBtn.addEventListener('click', () => { renderGearDialog(); ask(gearDialog) })
restartBtn.addEventListener('click', () => ask(restartDialog))
restartDialog.addEventListener('close', () => { if (restartDialog.returnValue === 'restart') restart() })

function loop(): void {
  state.animTick++
  drawWorld()
  requestAnimationFrame(loop)
}

syncUi()
loop()
