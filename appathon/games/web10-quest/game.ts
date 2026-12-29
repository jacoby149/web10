import { ask, dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import { createCloud, type CloudStatus, type ConflictChoice, type ShareState, type SharedWorld } from './cloud'
import {
  BIOME_NAMES,
  ELEMENT_COLORS,
  ELEMENT_LABELS,
  RARITY_COLORS,
  SLOT_LABELS,
  SLOT_ORDER,
  STAT_KEYS,
  STAT_LABELS,
  buyShopAction,
  createInitialState,
  equipToSlotAB,
  getCellAt,
  getQuestProgress,
  getVisibleEntities,
  heroPose,
  isEquippableAB,
  itemPower,
  movePlayer,
  resolveLoot,
  respawnAtVillage,
  switchHeroClass,
  tickWorld,
  type DreamState,
  type HeroClass,
  type Item,
  type RealTimeInput,
  type SoundEvents,
  type WorldCell,
} from './engine'
import { MANUFACTURER_LABELS, RARITY_LABELS, shortWeaponTag } from './loot'
import { MADLIB_PERMUTATION_COUNT } from './quests'
import {
  LOCAL_BACKUP_KEY,
  LOCAL_SAVE_KEY,
  deserializeVisitedWorld,
  deserializeWorld,
  describeSave,
  parseVisitId,
  readLocalSave,
  serializeWorld,
  writeLocalSave,
  type WorldSave,
} from './save'
import {
  isMuted,
  playBomb,
  playDash,
  playDeflect,
  playDoor,
  playEnemyDie,
  playHeal,
  playHit,
  playHurt,
  playKey,
  playLevelUp,
  playLootDrop,
  playPickup,
  playPortal,
  playPotBreak,
  playReaction,
  playShot,
  playSlash,
  playSpin,
  toggleMute,
} from './sound'
import { getAtlas } from './sprites'
import { WORLD_MUTATORS, type ZoneMap, type ZoneTile } from './zones'

const TILE = 48
const VIEW_W = 768
const VIEW_H = 480

const canvas = document.querySelector<HTMLCanvasElement>('#dc-canvas')!
const ctx = canvas.getContext('2d')!
canvas.width = VIEW_W
canvas.height = VIEW_H

const hpEl = document.querySelector<HTMLElement>('#dc-hp')!
const lvlEl = document.querySelector<HTMLElement>('#dc-lvl')!
const worldEl = document.querySelector<HTMLElement>('#dc-world')!
const packEl = document.querySelector<HTMLElement>('#dc-pack')!
const posEl = document.querySelector<HTMLElement>('#dc-pos')!
const koEl = document.querySelector<HTMLElement>('#dc-ko')!
const bannerEl = document.querySelector<HTMLElement>('#dc-banner')!
const slotABtn = document.querySelector<HTMLButtonElement>('#dc-slot-a')!
const slotBBtn = document.querySelector<HTMLButtonElement>('#dc-slot-b')!
const dotA = document.querySelector<HTMLElement>('#dc-dot-a')!
const dotB = document.querySelector<HTMLElement>('#dc-dot-b')!
const labelA = document.querySelector<HTMLElement>('#dc-label-a')!
const labelB = document.querySelector<HTMLElement>('#dc-label-b')!
const rangerBtn = document.querySelector<HTMLButtonElement>('#dc-hero-ranger')!
const alienBtn = document.querySelector<HTMLButtonElement>('#dc-hero-alien')!
const questsChipBtn = document.querySelector<HTMLButtonElement>('#dc-quests-chip')!
const atlasChipBtn = document.querySelector<HTMLButtonElement>('#dc-atlas-chip')!
const gearChipBtn = document.querySelector<HTMLButtonElement>('#dc-gear-chip')!
const muteBtn = document.querySelector<HTMLButtonElement>('#dc-mute')!
const muteWave = document.querySelector<SVGElement>('#dc-mute-wave')!
const restartBtn = document.querySelector<HTMLButtonElement>('#dc-restart')!
const restartDialog = document.querySelector<HTMLDialogElement>('#dc-restart-dialog')!
const gearDialog = document.querySelector<HTMLDialogElement>('#dc-gear-dialog')!
const abCurrentEl = document.querySelector<HTMLElement>('#dc-ab-current')!
const bagGridEl = document.querySelector<HTMLElement>('#dc-bag-grid')!
const statGrid = document.querySelector<HTMLElement>('#dc-stat-grid')!
const gearGrid = document.querySelector<HTMLElement>('#dc-gear-grid')!
const questsDialog = document.querySelector<HTMLDialogElement>('#dc-quests-dialog')!
const questsTitleEl = document.querySelector<HTMLElement>('#dc-quests-title')!
const questSagaEl = document.querySelector<HTMLElement>('#dc-quest-saga')!
const questComboEl = document.querySelector<HTMLElement>('#dc-quest-combo')!
const questListEl = document.querySelector<HTMLUListElement>('#dc-quest-list')!
const atlasDialog = document.querySelector<HTMLDialogElement>('#dc-atlas-dialog')!
const atlasSummaryEl = document.querySelector<HTMLElement>('#dc-atlas-summary')!
const mutatorRowEl = document.querySelector<HTMLElement>('#dc-mutator-row')!
const vaultListEl = document.querySelector<HTMLUListElement>('#dc-vault-list')!
const shopBtn = document.querySelector<HTMLButtonElement>('#dc-shop-btn')!
const shopDialog = document.querySelector<HTMLDialogElement>('#dc-shop-dialog')!
const shopTitleEl = document.querySelector<HTMLElement>('#dc-shop-title')!
const shopNoteEl = document.querySelector<HTMLElement>('#dc-shop-note')!
const shopStatusEl = document.querySelector<HTMLElement>('#dc-shop-status')!
const shopActionsEl = document.querySelector<HTMLElement>('#dc-shop-actions')!

const saveChip = document.querySelector<HTMLButtonElement>('#dc-save-chip')!
const saveChipText = document.querySelector<HTMLElement>('#dc-save-chip-text')!
const saveDialog = document.querySelector<HTMLDialogElement>('#dc-save-dialog')!
const saveLine = document.querySelector<HTMLElement>('#dc-save-line')!
const saveNote = document.querySelector<HTMLElement>('#dc-save-note')!
const savePrimary = document.querySelector<HTMLButtonElement>('#dc-save-primary')!
const saveUnlink = document.querySelector<HTMLButtonElement>('#dc-save-unlink')!
const saveClose = document.querySelector<HTMLButtonElement>('#dc-save-close')!
const shareOpen = document.querySelector<HTMLButtonElement>('#dc-share-open')!
const sharedSection = document.querySelector<HTMLElement>('#dc-shared-section')!
const sharedList = document.querySelector<HTMLUListElement>('#dc-shared-list')!
const shareDialog = document.querySelector<HTMLDialogElement>('#dc-share-dialog')!
const shareForm = document.querySelector<HTMLFormElement>('#dc-share-form')!
const shareInput = document.querySelector<HTMLInputElement>('#dc-share-input')!
const shareAdd = document.querySelector<HTMLButtonElement>('#dc-share-add')!
const shareError = document.querySelector<HTMLElement>('#dc-share-error')!
const sharePeople = document.querySelector<HTMLUListElement>('#dc-share-people')!
const shareLink = document.querySelector<HTMLInputElement>('#dc-share-link')!
const shareLinkNote = document.querySelector<HTMLElement>('#dc-share-link-note')!
const shareCopy = document.querySelector<HTMLButtonElement>('#dc-share-copy')!
const shareClose = document.querySelector<HTMLButtonElement>('#dc-share-close')!
const visitChip = document.querySelector<HTMLElement>('#dc-visit-chip')!
const visitChipText = document.querySelector<HTMLElement>('#dc-visit-chip-text')!
const visitExit = document.querySelector<HTMLButtonElement>('#dc-visit-exit')!
const visitDialog = document.querySelector<HTMLDialogElement>('#dc-visit-dialog')!
const visitTitle = document.querySelector<HTMLElement>('#dc-visit-title')!
const visitMessage = document.querySelector<HTMLElement>('#dc-visit-message')!
const visitSignIn = document.querySelector<HTMLButtonElement>('#dc-visit-signin')!
const visitBack = document.querySelector<HTMLButtonElement>('#dc-visit-back')!
const conflictDialog = document.querySelector<HTMLDialogElement>('#dc-conflict-dialog')!
const conflictLocal = document.querySelector<HTMLElement>('#dc-conflict-local')!
const conflictRemote = document.querySelector<HTMLElement>('#dc-conflict-remote')!

const lootModal = document.querySelector<HTMLElement>('#dc-loot-modal')!
const lootTitle = document.querySelector<HTMLElement>('#dc-loot-title')!
const lootNew = document.querySelector<HTMLElement>('#dc-loot-new')!
const lootOld = document.querySelector<HTMLElement>('#dc-loot-old')!
const lootABtn = document.querySelector<HTMLButtonElement>('#dc-loot-a')!
const lootBBtn = document.querySelector<HTMLButtonElement>('#dc-loot-b')!
const endModal = document.querySelector<HTMLElement>('#dc-end-modal')!
const endSub = document.querySelector<HTMLElement>('#dc-end-sub')!

const params = new URLSearchParams(location.search)
const visitDocId = parseVisitId(location.search)
const initialHero: HeroClass = params.get('hero') === 'alien' ? 'alien' : 'ranger'
const atlas = getAtlas()

let visiting: { docId: string; owner: string } | null = visitDocId ? { docId: visitDocId, owner: '' } : null
let visitReady = false

registerShareProvider(() => {
  const docId = visiting?.docId || shareState?.docId || null
  const url = docId ? visitLinkFor(docId) : location.href.split('#')[0]!
  const heroLabel = state.heroClass === 'alien' ? 'Alien' : 'Ranger'
  const hasProgress = state.clearedDungeonIds.size > 0 || state.level > 1 || state.kills > 0
  return {
    title: visiting
      ? `World by @${visiting.owner.replace(/^@/, '') || 'player'} · Web10 Quest`
      : hasProgress
        ? `Lv.${state.level} ${heroLabel} · World ${state.worldTier} · Web10 Quest`
        : 'Web10 Quest',
    description: visiting
      ? 'Walk through this shared pixel adventure world read-only.'
      : `World ${state.worldTier} · ${state.clearedDungeonIds.size}/8 Vaults cleared · ${state.kills} KO.`,
    url,
    text: visiting
      ? `Exploring @${visiting.owner.replace(/^@/, '') || 'a friend'}'s shared world in Web10 Quest!`
      : hasProgress
        ? `Lv.${state.level} ${heroLabel} in World ${state.worldTier} (${state.clearedDungeonIds.size}/8 Vaults cleared) in Web10 Quest!`
        : 'Playing Web10 Quest on web10 games!',
    liveLabel: 'Live world view',
  }
})
let shareState: ShareState | null = null
let shareBusy = false
let shareLinkPending: boolean | null = null
let shareCopyTimer = 0

const savedAtLoad = visitDocId ? null : readLocalSave(localStorage)
let state: DreamState = savedAtLoad ? deserializeWorld(savedAtLoad) : createInitialState(initialHero, 20150126)
if (savedAtLoad && params.has('hero')) switchHeroClass(state, initialHero)
let latestLocal: WorldSave | null = savedAtLoad
let dirty = false
let storageOk = true
let camX = state.px * TILE
let camY = state.py * TILE
let lastFrameMs = performance.now()
let lastUiSyncMs = 0
let lastSaveCheckMs = 0
let prevSavedKey = ''

const heldKeys = new Set<string>()
const keyHeldSince = new Map<string, number>()
let touchMoveX = 0
let touchMoveY = 0
let touchHoldA = false
let touchHoldB = false
let edgePressA = false
let edgePressB = false
let edgeDash = false
let edgeInteract = false
let edgePotion = false

const motes = Array.from({ length: 20 }, (_, i) => ({
  x: (i * 197) % VIEW_W,
  y: (i * 113) % VIEW_H,
  vx: 3 + (i % 3) * 2,
  vy: -3 - (i % 2) * 2,
  phase: i * 1.1,
}))

function updateMuteIcon(): void {
  const m = isMuted()
  muteWave.style.opacity = m ? '0.2' : '1'
  muteBtn.setAttribute('aria-pressed', String(m))
}
updateMuteIcon()

function drainSounds(s: SoundEvents): void {
  if (s.slash) playSlash()
  if (s.spin) playSpin()
  if (s.shot) playShot(s.shot)
  if (s.crit) playHit(true)
  else if (s.hit) playHit(false)
  if (s.hurt) playHurt()
  if (s.die) playEnemyDie()
  if (s.potBreak) playPotBreak()
  if (s.dash) playDash()
  if (s.bomb) playBomb()
  if (s.door) playDoor()
  if (s.heal) playHeal()
  if (s.lootDrop) playLootDrop(s.lootDrop)
  if (s.pickup) playPickup()
  if (s.reaction) playReaction()
  if (s.key) playKey()
  if (s.levelUp) playLevelUp()
  if (s.portal) playPortal()
  if (s.deflect) playDeflect()
  state.pendingSounds = {}
}

function drawTile(cell: WorldCell, sx: number, sy: number, waterFrame: 0 | 1): void {
  const b = atlas.biomes[cell.biome]
  const px = Math.round(sx)
  const py = Math.round(sy)
  const grass = cell.variant > 0.8 ? b.grassFlower : cell.variant > 0.45 ? b.grass1 : b.grass0
  ctx.drawImage(grass, px, py, TILE, TILE)

  if (cell.tile === 'path') {
    ctx.drawImage(b.path, px, py, TILE, TILE)
  } else if (cell.tile === 'water') {
    ctx.drawImage(waterFrame === 0 ? b.water0 : b.water1, px, py, TILE, TILE)
  } else if (cell.tile === 'tree') {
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
  } else if (cell.tile === 'pot') {
    ctx.drawImage(atlas.props.pot, px, py, TILE, TILE)
  } else if (cell.tile === 'pot_broken') {
    ctx.drawImage(atlas.props.potBroken, px, py, TILE, TILE)
  } else if (cell.tile === 'dungeon_portal') {
    ctx.drawImage(b.path, px, py, TILE, TILE)
    const ent = cell.dungeonIndex !== undefined ? state.dungeonEntrances[cell.dungeonIndex] : undefined
    const cleared = ent ? state.clearedDungeonIds.has(ent.id) : false
    ctx.drawImage(cleared ? atlas.props.portalLocked : atlas.props.portalOpen, px, py, TILE, TILE)
    if (ent) {
      ctx.font = '700 10px "Silkscreen", monospace'
      ctx.textAlign = 'center'
      ctx.fillStyle = cleared ? '#4ade80' : ent.theme.accent
      ctx.fillText(cleared ? `✓${ent.index + 1}` : `V${ent.index + 1}`, px + TILE / 2, py - 4)
      ctx.textAlign = 'left'
    }
  } else if (cell.tile === 'rift_gate') {
    ctx.drawImage(b.path, px, py, TILE, TILE)
    const open = state.clearedDungeonIds.size >= 8
    ctx.drawImage(open ? atlas.props.portalOpen : atlas.props.portalLocked, px, py, TILE, TILE)
    ctx.font = '700 9px "Silkscreen", monospace'
    ctx.textAlign = 'center'
    const label = open ? 'RIFT OPEN' : `${state.clearedDungeonIds.size}/8`
    const lw = ctx.measureText(label).width + 8
    ctx.fillStyle = 'rgba(9, 13, 20, 0.85)'
    ctx.fillRect(px + TILE / 2 - lw / 2, py - 14, lw, 13)
    ctx.fillStyle = open ? '#e879f9' : '#fde68a'
    ctx.fillText(label, px + TILE / 2, py - 4)
    ctx.textAlign = 'left'
  }
}

function drawZoneTile(z: ZoneMap, tile: ZoneTile, tx: number, ty: number, sx: number, sy: number, waterFrame: 0 | 1): void {
  const px = Math.round(sx)
  const py = Math.round(sy)
  const alt = (tx + ty) % 2 === 0
  const floorCol = z.theme ? (alt ? z.theme.floorColor : z.theme.floorAlt) : (z.kind === 'house' ? (alt ? '#6b4423' : '#5e3c1f') : (alt ? '#2d333d' : '#262c35'))
  ctx.fillStyle = floorCol
  ctx.fillRect(px, py, TILE, TILE)

  if (tile === 'floor_wood') {
    ctx.fillStyle = 'rgba(0,0,0,0.16)'
    ctx.fillRect(px, py + 15, TILE, 2)
    ctx.fillRect(px, py + 31, TILE, 2)
  } else if (tile === 'wall_stone') {
    const wallTop = z.theme?.wallTop ?? '#525b6c'
    const wallCol = z.theme?.wallColor ?? '#282f3c'
    ctx.fillStyle = wallTop
    ctx.fillRect(px, py, TILE, 18)
    ctx.fillStyle = wallCol
    ctx.fillRect(px, py + 18, TILE, TILE - 18)
    ctx.strokeStyle = 'rgba(0,0,0,0.32)'
    ctx.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2)
  } else if (tile === 'cracked_wall') {
    ctx.drawImage(atlas.props.crackedWall, px, py, TILE, TILE)
  } else if (tile === 'dungeon_gate') {
    if (!state.unlockedGateIds.has(z.id)) {
      ctx.drawImage(atlas.props.dungeonGate, px, py, TILE, TILE)
    }
  } else if (tile === 'stairs_down') {
    ctx.drawImage(atlas.props.stairsDown, px, py, TILE, TILE)
  } else if (tile === 'stairs_up') {
    ctx.drawImage(atlas.props.stairsUp, px, py, TILE, TILE)
  } else if (tile === 'door_mat') {
    ctx.fillStyle = '#b45309'
    ctx.fillRect(px + 4, py + 14, TILE - 8, TILE - 20)
    ctx.strokeStyle = '#fde68a'
    ctx.lineWidth = 2
    ctx.strokeRect(px + 8, py + 18, TILE - 16, TILE - 28)
  } else if (tile === 'rug') {
    ctx.fillStyle = '#7f1d1d'
    ctx.fillRect(px, py, TILE, TILE)
    ctx.fillStyle = '#f59e0b'
    if (z.tiles[ty - 1]?.[tx] !== 'rug') ctx.fillRect(px, py + 4, TILE, 3)
    if (z.tiles[ty + 1]?.[tx] !== 'rug') ctx.fillRect(px, py + TILE - 7, TILE, 3)
    if (z.tiles[ty]?.[tx - 1] !== 'rug') ctx.fillRect(px + 4, py, 3, TILE)
    if (z.tiles[ty]?.[tx + 1] !== 'rug') ctx.fillRect(px + TILE - 7, py, 3, TILE)
  } else if (tile === 'bed') {
    ctx.drawImage(atlas.props.bed, px, py, TILE, TILE)
  } else if (tile === 'forge_tile') {
    ctx.drawImage(atlas.props.forgeTile, px, py, TILE, TILE)
  } else if (tile === 'alchemy_tile') {
    ctx.drawImage(atlas.props.alchemyTile, px, py, TILE, TILE)
  } else if (tile === 'pot') {
    ctx.drawImage(atlas.props.pot, px, py, TILE, TILE)
  } else if (tile === 'pot_broken') {
    ctx.drawImage(atlas.props.potBroken, px, py, TILE, TILE)
  } else if (tile === 'water') {
    const b = atlas.biomes[z.theme?.biome ?? 'meadow']
    ctx.drawImage(waterFrame === 0 ? b.water0 : b.water1, px, py, TILE, TILE)
  } else if (tile === 'brazier_lit') {
    ctx.drawImage(atlas.props.brazierLit, px, py, TILE, TILE)
  } else if (tile === 'brazier_off') {
    ctx.drawImage(atlas.props.brazierOff, px, py, TILE, TILE)
  } else if (tile === 'key_pedestal') {
    ctx.fillStyle = '#475569'
    ctx.fillRect(px + 8, py + 12, TILE - 16, TILE - 16)
    if (!state.unlockedGateIds.has(`${z.id}:key`)) {
      const bob = Math.sin(state.animTick * 0.1) * 4
      ctx.drawImage(atlas.props.keyIcon, px + 6, py - 4 + bob, 36, 36)
    }
  } else if (tile === 'portal') {
    const bossCleared = z.dungeonIndex !== undefined && state.clearedDungeonIds.has(`w${state.worldTier}-d${z.dungeonIndex}`)
    ctx.drawImage(bossCleared ? atlas.props.portalOpen : atlas.props.portalLocked, px, py, TILE, TILE)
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
  let targetCamX = state.px * TILE
  let targetCamY = state.py * TILE
  if (state.activeZone) {
    const z = state.activeZone
    if (z.width * TILE <= VIEW_W) targetCamX = (z.width * TILE) / 2
    if (z.height * TILE <= VIEW_H) targetCamY = (z.height * TILE) / 2
  }
  camX += (targetCamX - camX) * 0.22
  camY += (targetCamY - camY) * 0.22

  const shakeX = state.shakeTimer > 0 ? (Math.random() - 0.5) * state.shakeIntensity * 2 : 0
  const shakeY = state.shakeTimer > 0 ? (Math.random() - 0.5) * state.shakeIntensity * 2 : 0
  const startX = Math.round(camX - VIEW_W / 2 + shakeX)
  const startY = Math.round(camY - VIEW_H / 2 + shakeY)
  const minTX = Math.floor(startX / TILE) - 1
  const maxTX = Math.ceil((startX + VIEW_W) / TILE) + 1
  const minTY = Math.floor(startY / TILE) - 1
  const maxTY = Math.ceil((startY + VIEW_H) / TILE) + 1
  const waterFrame: 0 | 1 = Math.floor(state.animTick / 26) % 2 === 0 ? 0 : 1

  ctx.fillStyle = '#090d14'
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)

  if (state.activeZone) {
    const z = state.activeZone
    for (let ty = Math.max(0, minTY); ty <= Math.min(z.height - 1, maxTY); ty++) {
      for (let tx = Math.max(0, minTX); tx <= Math.min(z.width - 1, maxTX); tx++) {
        drawZoneTile(z, z.tiles[ty]![tx]!, tx, ty, tx * TILE - startX, ty * TILE - startY, waterFrame)
      }
    }
  } else {
    for (let wy = minTY; wy <= maxTY; wy++) {
      for (let wx = minTX; wx <= maxTX; wx++) {
        const cell = getCellAt(state, wx, wy)
        drawTile(cell, wx * TILE - startX, wy * TILE - startY, waterFrame)
      }
    }
  }

  const vis = getVisibleEntities(state, minTX, minTY, maxTX, maxTY)
  const bob = Math.floor(state.animTick / 22) % 2 === 0 ? 0 : -2

  // Draw chests
  for (const ch of vis.chests) {
    const sx = ch.x * TILE - startX
    const sy = ch.y * TILE - startY
    const img = ch.opened ? atlas.biomes.meadow.chestOpen : atlas.biomes.meadow.chestClosed
    ctx.fillStyle = 'rgba(10, 14, 22, 0.34)'
    ctx.fillRect(sx + 9, sy + 36, 30, 6)
    ctx.drawImage(img, sx, sy, TILE, TILE)
  }

  // Draw ground loot drops + vertical rarity beams!
  const zid = state.activeZone?.id ?? `overworld-w${state.worldTier}`
  for (const d of state.drops) {
    if (d.zoneId !== zid) continue
    const sx = d.x * TILE - startX
    const sy = d.y * TILE - startY
    const hoverY = Math.sin(d.bobPhase) * 3
    if (d.kind === 'item' && d.item) {
      const col = RARITY_COLORS[d.item.rarity]
      const beamH = d.item.rarity === 'mythic' ? 88 : d.item.rarity === 'legendary' ? 76 : d.item.rarity === 'epic' ? 60 : 42
      const grad = ctx.createLinearGradient(sx, sy - beamH, sx, sy)
      grad.addColorStop(0, 'rgba(255,255,255,0)')
      grad.addColorStop(1, col)
      ctx.globalAlpha = 0.72
      ctx.fillStyle = grad
      ctx.fillRect(sx - 5, sy - beamH, 10, beamH)
      ctx.globalAlpha = 1
      ctx.fillStyle = col
      ctx.fillRect(sx - 7, sy - 7 + hoverY, 14, 14)
      ctx.strokeStyle = '#0d1118'
      ctx.lineWidth = 2
      ctx.strokeRect(sx - 7, sy - 7 + hoverY, 14, 14)
      if (Math.hypot(d.x - state.px, d.y - state.py) < 1.55) {
        ctx.font = '700 10px "Silkscreen", monospace'
        ctx.textAlign = 'center'
        ctx.fillStyle = '#0d1118'
        ctx.fillRect(sx - 72, sy - 34, 144, 18)
        ctx.fillStyle = col
        ctx.fillText(`[E] ${d.item.name.slice(0, 18)}`, sx, sy - 22)
        ctx.textAlign = 'left'
      }
    } else {
      ctx.fillStyle = d.kind === 'gold' ? '#facc15' : d.kind === 'heart' ? '#ef4444' : '#fb923c'
      ctx.beginPath()
      ctx.arc(sx, sy + hoverY, d.kind === 'gold' ? 5 : 6, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Dash afterimage ghosts
  for (const g of state.ghosts) {
    const gx = g.x * TILE - startX
    const gy = g.y * TILE - startY + 14
    const sheet = g.heading === 'up'
      ? (state.heroClass === 'ranger' ? atlas.rangerBack : atlas.alienBack)
      : (g.heading === 'left' || g.heading === 'right')
        ? (state.heroClass === 'ranger' ? atlas.rangerSide : atlas.alienSide)
        : atlas[state.heroClass]
    ctx.globalAlpha = Math.max(0.08, g.life * 2.2)
    drawSpriteCrisp(ctx, sheet[0]!, gx, gy, 2.75, g.heading === 'left')
    ctx.globalAlpha = 1
  }

  // Y-sorted actors
  type DrawActor = { y: number; draw: () => void }
  const actors: DrawActor[] = []

  for (const v of vis.villagers) {
    actors.push({
      y: v.y + 0.5,
      draw: () => {
        const cx = (v.x + 0.5) * TILE - startX
        const by = (v.y + 0.92) * TILE - startY
        ctx.fillStyle = 'rgba(10, 14, 22, 0.28)'
        ctx.fillRect(cx - 12, by - 5, 24, 6)
        drawSpriteCrisp(ctx, atlas.villagers[v.role], cx, by, 3)
        if (!state.metVillagerKeys.has(v.key) || v.shop) {
          ctx.fillStyle = '#1a1426'
          ctx.fillRect(cx - 5, by - 60 + bob, 10, 10)
          ctx.fillStyle = v.shop ? '#4ade80' : '#facc15'
          ctx.fillRect(cx - 3, by - 58 + bob, 6, 6)
        }
      },
    })
  }

  for (const e of vis.enemies) {
    actors.push({
      y: e.y,
      draw: () => {
        const cx = e.x * TILE - startX
        const by = e.y * TILE - startY + 14
        const scale = e.boss ? 3.8 : 3
        ctx.fillStyle = 'rgba(10, 14, 22, 0.34)'
        ctx.fillRect(cx - (e.boss ? 22 : 14), by - 5, e.boss ? 44 : 28, 6)
        if (e.charmed) {
          ctx.strokeStyle = '#4ade80'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(cx, by - 16, 18, 0, Math.PI * 2)
          ctx.stroke()
        }
        if (e.cryoTimer > 0) {
          ctx.fillStyle = 'rgba(103, 232, 249, 0.32)'
          ctx.fillRect(cx - 18, by - 46, 36, 46)
        }
        ctx.save()
        if (e.hitFlash > 0) ctx.filter = 'brightness(3.2)'
        drawSpriteCrisp(ctx, atlas.enemies[e.kind], cx, by + (e.boss || e.kind === 'bat' ? bob : 0), scale)
        ctx.restore()
        if (e.hp < e.maxHp || e.boss) {
          const bw = e.boss ? 68 : 34
          ctx.fillStyle = '#0d1118'
          ctx.fillRect(cx - bw / 2, by - (e.boss ? 72 : 54), bw, 6)
          ctx.fillStyle = e.charmed ? '#4ade80' : e.boss ? '#f472b6' : '#ef4444'
          ctx.fillRect(cx - bw / 2 + 1, by - (e.boss ? 71 : 53), Math.max(0, Math.round((bw - 2) * (e.hp / e.maxHp))), 4)
        }
        if (e.burnTimer > 0) {
          ctx.fillStyle = '#fb923c'
          ctx.fillRect(cx - 3 + Math.sin(state.animTick * 0.4) * 6, by - 50, 5, 5)
        }
      },
    })
  }

  actors.push({
    y: state.py,
    draw: () => {
      const cx = state.px * TILE - startX
      const by = state.py * TILE - startY + 14
      ctx.fillStyle = 'rgba(10, 14, 22, 0.36)'
      ctx.fillRect(cx - 14, by - 5, 28, 6)
      const pose = heroPose(state)
      const sheet = pose.sheet === 'back'
        ? (state.heroClass === 'ranger' ? atlas.rangerBack : atlas.alienBack)
        : pose.sheet === 'side'
          ? (state.heroClass === 'ranger' ? atlas.rangerSide : atlas.alienSide)
          : atlas[state.heroClass]
      ctx.save()
      if (state.invulnTimer > 0 && Math.floor(state.animTick / 3) % 2 === 0) ctx.globalAlpha = 0.55
      drawSpriteCrisp(ctx, sheet[pose.frame]!, cx, by, 2.75, pose.flip)
      ctx.restore()
      if (state.chargeA >= 0.55 || state.chargeB >= 0.55) {
        ctx.strokeStyle = '#fde047'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(cx, by - 22, 22 + Math.sin(state.animTick * 0.5) * 4, 0, Math.PI * 2)
        ctx.stroke()
      }
      const tag = `${pose.sheet}-${pose.frame}${pose.flip ? '-flip' : ''}${pose.walking ? '-walking' : ''}`
      if (canvas.dataset.pose !== tag) canvas.dataset.pose = tag
    },
  })

  actors.sort((a, b) => a.y - b.y)
  for (const a of actors) a.draw()

  // Slash arcs & spin rings
  for (const sl of state.slashes) {
    const sx = sl.x * TILE - startX
    const sy = sl.y * TILE - startY
    const r = sl.radius * TILE * 0.65
    ctx.save()
    ctx.globalAlpha = Math.max(0.15, sl.life / sl.maxLife)
    ctx.strokeStyle = sl.color
    ctx.lineWidth = sl.spin ? 10 : 8
    ctx.beginPath()
    if (sl.spin) ctx.arc(sx, sy, r, 0, Math.PI * 2)
    else ctx.arc(sx, sy, r, sl.angle - 1.05, sl.angle + 1.05)
    ctx.stroke()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.restore()
  }

  // Projectiles
  for (const p of state.projectiles) {
    const sx = p.x * TILE - startX
    const sy = p.y * TILE - startY
    ctx.fillStyle = p.color
    if (p.kind === 'bomb' || p.kind === 'mine') {
      const pulse = Math.sin(state.animTick * 0.6) > 0 ? '#ef4444' : '#1e293b'
      ctx.fillStyle = pulse
      ctx.beginPath()
      ctx.arc(sx, sy, p.kind === 'mine' ? 8 : 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#fde047'
      ctx.lineWidth = 2
      ctx.stroke()
    } else if (p.kind === 'beam') {
      ctx.fillStyle = p.color
      ctx.fillRect(sx - 12, sy - 6, 24, 12)
      ctx.fillStyle = '#fff'
      ctx.fillRect(sx - 7, sy - 3, 14, 6)
    } else {
      ctx.beginPath()
      ctx.arc(sx, sy, p.radius * TILE * 0.7, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(sx, sy, p.radius * TILE * 0.3, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Shock lightning bolts
  for (const bolt of state.bolts) {
    ctx.strokeStyle = bolt.color
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(bolt.x1 * TILE - startX, bolt.y1 * TILE - startY)
    const mx = ((bolt.x1 + bolt.x2) / 2) * TILE - startX + (Math.random() - 0.5) * 14
    const my = ((bolt.y1 + bolt.y2) / 2) * TILE - startY + (Math.random() - 0.5) * 14
    ctx.lineTo(mx, my)
    ctx.lineTo(bolt.x2 * TILE - startX, bolt.y2 * TILE - startY)
    ctx.stroke()
  }

  // Particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife)
    ctx.fillStyle = p.color
    ctx.fillRect(Math.round(p.x * TILE - startX), Math.round(p.y * TILE - startY), p.size, p.size)
  }
  ctx.globalAlpha = 1

  // Ambient biome motes
  if (!state.activeZone) {
    const biome = getCellAt(state, state.playerX, state.playerY).biome
    ctx.fillStyle = biome === 'ember' ? '#fb923c' : biome === 'frost' ? '#ffffff' : biome === 'dream' ? '#f0abfc' : '#fef08a'
    for (const m of motes) {
      const mx = Math.round(((m.x + state.animTick * m.vx * 0.08) % VIEW_W + VIEW_W) % VIEW_W)
      const my = Math.round(((m.y + state.animTick * m.vy * 0.08) % VIEW_H + VIEW_H) % VIEW_H)
      if (Math.sin(state.animTick * 0.05 + m.phase) > 0.1) ctx.fillRect(mx, my, 3, 3)
    }
  } else if (state.activeZone.kind === 'dungeon' || state.activeZone.kind === 'cellar') {
    // Cozy warm dungeon darkness vignette centered around the player!
    const grad = ctx.createRadialGradient(state.px * TILE - startX, state.py * TILE - startY, 90, state.px * TILE - startX, state.py * TILE - startY, 390)
    grad.addColorStop(0, 'rgba(0,0,0,0)')
    grad.addColorStop(1, 'rgba(5,6,12,0.52)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  }

  // Floating pixel damage numbers
  ctx.textAlign = 'center'
  for (const t of state.texts) {
    ctx.globalAlpha = Math.max(0, t.life / t.maxLife)
    ctx.font = t.big ? '700 14px "Silkscreen", monospace' : '700 11px "Silkscreen", monospace'
    const tx = Math.round(t.x * TILE - startX)
    const ty = Math.round(t.y * TILE - startY)
    ctx.fillStyle = '#0d1118'
    ctx.fillText(t.text, tx + 1, ty + 1)
    ctx.fillStyle = t.color
    ctx.fillText(t.text, tx, ty)
  }
  ctx.globalAlpha = 1
  ctx.textAlign = 'left'

  // NPC floating speech bubble
  if (state.speechBubble) {
    const bx = Math.round(state.speechBubble.x * TILE - startX)
    const by = Math.round(state.speechBubble.y * TILE - startY - 36)
    const text = `${state.speechBubble.speaker}: ${state.speechBubble.text}`
    ctx.font = '600 11px "Inter", sans-serif'
    const w = Math.min(340, ctx.measureText(text).width + 20)
    ctx.fillStyle = 'rgba(13, 17, 24, 0.92)'
    ctx.fillRect(Math.max(8, bx - w / 2), Math.max(8, by - 22), w, 26)
    ctx.strokeStyle = '#f5b942'
    ctx.lineWidth = 2
    ctx.strokeRect(Math.max(8, bx - w / 2), Math.max(8, by - 22), w, 26)
    ctx.fillStyle = '#f8fafc'
    ctx.fillText(text.slice(0, 58), Math.max(18, bx - w / 2 + 10), Math.max(24, by - 5))
  }

  // Compass pill (next Vault dungeon)
  if (!state.activeZone && vis.nearestDungeon) {
    const d = vis.nearestDungeon
    const dx = d.x - state.px
    const dy = d.y - state.py
    const arrow = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '→' : '←') : (dy > 0 ? '↓' : '↑')
    const label = state.clearedDungeonIds.size >= 8 ? '★ RIFT GATE OPEN (8,5)' : `${arrow} ${d.name} ${d.dist}m`
    ctx.font = '700 11px "Silkscreen", monospace'
    const w = ctx.measureText(label).width + 18
    ctx.fillStyle = 'rgba(13, 17, 24, 0.86)'
    ctx.fillRect(10, 10, w, 24)
    ctx.strokeStyle = state.clearedDungeonIds.size >= 8 ? '#e879f9' : '#f5b942'
    ctx.lineWidth = 2
    ctx.strokeRect(10, 10, w, 24)
    ctx.fillStyle = state.clearedDungeonIds.size >= 8 ? '#f5d0fe' : '#fde68a'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, 19, 22)
    ctx.textBaseline = 'alphabetic'
  }

  // Corner Minimap (8 Vaults on Overworld OR Room Layout inside Dungeons!)
  drawMinimap()
}

function drawMinimap(): void {
  const mw = 96
  const mh = 76
  const mx = VIEW_W - mw - 10
  const my = 10
  ctx.fillStyle = 'rgba(9, 13, 20, 0.84)'
  ctx.fillRect(mx, my, mw, mh)
  ctx.strokeStyle = 'rgba(245, 185, 66, 0.5)'
  ctx.lineWidth = 2
  ctx.strokeRect(mx, my, mw, mh)

  if (state.activeZone) {
    const z = state.activeZone
    const sx = (mw - 8) / z.width
    const sy = (mh - 8) / z.height
    for (let y = 0; y < z.height; y++) {
      for (let x = 0; x < z.width; x++) {
        const t = z.tiles[y]![x]!
        if (t === 'wall_stone') continue
        ctx.fillStyle = t === 'cracked_wall' ? '#facc15' : t === 'dungeon_gate' ? '#fb923c' : t === 'key_pedestal' ? '#fde047' : t === 'portal' ? '#e879f9' : '#475569'
        ctx.fillRect(mx + 4 + x * sx, my + 4 + y * sy, Math.max(1.5, sx), Math.max(1.5, sy))
      }
    }
    ctx.fillStyle = '#4ade80'
    ctx.fillRect(mx + 3 + state.px * sx, my + 3 + state.py * sy, 4, 4)
    return
  }

  const cx = mx + mw / 2
  const cy = my + mh / 2
  const scale = 0.85
  // Spawn village dot
  ctx.fillStyle = '#38bdf8'
  ctx.fillRect(cx + (8 - state.px) * scale - 2, cy + (8 - state.py) * scale - 2, 4, 4)
  // 8 Dungeon Vault dots
  for (const d of state.dungeonEntrances) {
    const cleared = state.clearedDungeonIds.has(d.id)
    const dx = cx + (d.wx - state.px) * scale
    const dy = cy + (d.wy - state.py) * scale
    if (dx < mx + 3 || dx > mx + mw - 5 || dy < my + 3 || dy > my + mh - 5) continue
    ctx.fillStyle = cleared ? '#4ade80' : '#f472b6'
    ctx.fillRect(dx - 2, dy - 2, 5, 5)
  }
  // Player dot
  ctx.fillStyle = '#fde047'
  ctx.fillRect(cx - 2, cy - 2, 5, 5)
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
  const mfg = item.manufacturer ? `${MANUFACTURER_LABELS[item.manufacturer]} · ` : ''
  const elm = item.element ? `${ELEMENT_LABELS[item.element]} · ` : ''
  const red = item.redText ? `<p class="red-text">“${item.redText}”</p>` : ''
  el.innerHTML = `<p class="meta">${label} · ${mfg}${elm}${RARITY_LABELS[item.rarity]} Lv.${item.level}</p><h3>${item.name}</h3>${red}${rows || '<div>No bonuses</div>'}<p class="meta" style="margin-top:6px;">Power ${itemPower(item)}</p>`
}

function syncUi(): void {
  hpEl.textContent = `${Math.round(state.hp)}/${Math.round(state.maxHp)}`
  lvlEl.textContent = `L${state.level} ${state.xp}/${state.xpToNext}`
  worldEl.textContent = `W${state.worldTier} · ${state.clearedDungeonIds.size}/8`
  packEl.textContent = `${state.gold}g · ${state.bombs}b`
  posEl.textContent = `${state.playerX},${state.playerY}`
  koEl.textContent = `${state.kills}`

  labelA.textContent = shortWeaponTag(state.slotA)
  labelB.textContent = shortWeaponTag(state.slotB)
  dotA.style.background = ELEMENT_COLORS[state.slotA.element ?? 'kinetic']
  dotB.style.background = ELEMENT_COLORS[state.slotB.element ?? 'kinetic']
  slotABtn.style.borderColor = RARITY_COLORS[state.slotA.rarity]
  slotBBtn.style.borderColor = RARITY_COLORS[state.slotB.rarity]

  const loc = state.activeZone
    ? `${state.activeZone.title}${state.smallKeys > 0 ? ` · Key×${state.smallKeys}` : ''}`
    : BIOME_NAMES[getCellAt(state, state.playerX, state.playerY).biome]
  bannerEl.textContent = `${loc} · ${state.banner}`
  rangerBtn.setAttribute('aria-pressed', String(state.heroClass === 'ranger'))
  alienBtn.setAttribute('aria-pressed', String(state.heroClass === 'alien'))

  shopBtn.hidden = !state.activeShop || state.mode !== 'explore' || Boolean(visiting)
  if (state.activeShop) {
    shopBtn.textContent = state.activeShop === 'forge' ? 'Forge [E]' : state.activeShop === 'alchemist' ? 'Alchemist [E]' : 'Mystery Chest [E]'
  }

  lootModal.hidden = state.mode !== 'loot' || !state.pendingLoot
  if (state.mode === 'loot' && state.pendingLoot) {
    const { item, sourceName, xpGained, leveledUp } = state.pendingLoot
    lootTitle.textContent = `${sourceName}${xpGained ? ` · +${xpGained} XP` : ''}${leveledUp ? ' · LEVEL UP!' : ''}`
    const current = state.equipped[item.slot]
    renderItemBox(lootNew, `Dropped ${SLOT_LABELS[item.slot]}`, item, current)
    renderItemBox(lootOld, `Equipped ${SLOT_LABELS[item.slot]}`, current)
    const ab = isEquippableAB(item)
    lootABtn.hidden = !ab
    lootBBtn.hidden = !ab
  }

  endModal.hidden = state.mode !== 'defeat'
  if (state.mode === 'defeat') {
    endSub.textContent = `World ${state.worldTier} · Lv.${state.level} · ${state.clearedDungeonIds.size}/8 Vaults · ${state.kills} KO.`
  }
}

function renderGearDialog(): void {
  abCurrentEl.innerHTML = ''
  const aBox = document.createElement('div')
  renderItemBox(aBox, 'Slot A', state.slotA)
  const bBox = document.createElement('div')
  renderItemBox(bBox, 'Slot B', state.slotB)
  abCurrentEl.append(aBox, bBox)

  bagGridEl.replaceChildren()
  if (state.bag.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'save-note'
    empty.textContent = 'Find weapon drops in dungeons & chests to build A/B combos!'
    bagGridEl.append(empty)
  } else {
    for (const item of state.bag) {
      const card = document.createElement('div')
      card.className = 'bag-card'
      card.style.borderColor = RARITY_COLORS[item.rarity]
      const title = document.createElement('strong')
      title.textContent = item.name
      const sub = document.createElement('small')
      sub.textContent = `${RARITY_LABELS[item.rarity]} · ${ELEMENT_LABELS[item.element ?? 'kinetic']} · Lv.${item.level}`
      const btns = document.createElement('div')
      btns.className = 'bag-btns'
      const setA = document.createElement('button')
      setA.type = 'button'; setA.textContent = 'Equip A'
      setA.addEventListener('click', () => { equipToSlotAB(state, item, 'A'); renderGearDialog(); commit() })
      const setB = document.createElement('button')
      setB.type = 'button'; setB.textContent = 'Equip B'
      setB.addEventListener('click', () => { equipToSlotAB(state, item, 'B'); renderGearDialog(); commit() })
      btns.append(setA, setB)
      card.append(title, sub, btns)
      bagGridEl.append(card)
    }
  }

  statGrid.innerHTML = STAT_KEYS.map((k) =>
    `<div class="stat-row"><span>${STAT_LABELS[k]}</span><strong>${state.stats[k]}</strong></div>`,
  ).join('')
  gearGrid.innerHTML = SLOT_ORDER.map((slot) => {
    const it = state.equipped[slot]
    return `<div class="gear-slot"><strong>${SLOT_LABELS[slot]}</strong><span>${it.name} · Lv.${it.level} (${it.rarity})</span></div>`
  }).join('')
}

function renderQuestsDialog(): void {
  const ql = state.questline
  questsTitleEl.textContent = ql.title
  questSagaEl.textContent = ql.saga
  questComboEl.textContent = `Mad-Libs Story #${ql.combinationId} (1 of ${MADLIB_PERMUTATION_COUNT.toLocaleString()} combinations)`
  questListEl.replaceChildren()
  for (const q of ql.quests) {
    const li = document.createElement('li')
    const done = state.completedQuestIds.has(q.id)
    const prog = Math.min(q.target, getQuestProgress(state, q.id))
    if (done) li.className = 'done'
    const text = document.createElement('div')
    const st = document.createElement('strong')
    st.textContent = q.title
    const sm = document.createElement('small')
    sm.textContent = `${q.story} (${q.rewardXp} XP · ${q.rewardGold}g · ${q.rewardRarity})`
    text.append(st, sm)
    const badge = document.createElement('span')
    badge.className = 'quest-badge'
    badge.textContent = done ? 'DONE' : `${prog}/${q.target}`
    li.append(text, badge)
    questListEl.append(li)
  }
}

function renderAtlasDialog(): void {
  atlasSummaryEl.textContent = `World ${state.worldTier} · ${state.clearedDungeonIds.size}/8 Vault Keys claimed. ${state.clearedDungeonIds.size >= 8 ? 'Rift Gate is OPEN at (8,5)!' : 'Clear all 8 to unlock the Rift Gate to World ' + (state.worldTier + 1) + '.'}`
  mutatorRowEl.replaceChildren()
  if (state.mutators.length === 0) {
    const p = document.createElement('span')
    p.className = 'mutator-pill'
    p.textContent = 'World 1: Standard Rules'
    mutatorRowEl.append(p)
  } else {
    for (const id of state.mutators) {
      const m = WORLD_MUTATORS.find((x) => x.id === id)
      if (!m) continue
      const p = document.createElement('span')
      p.className = 'mutator-pill'
      p.textContent = `${m.name}: ${m.desc}`
      mutatorRowEl.append(p)
    }
  }
  vaultListEl.replaceChildren()
  for (const d of state.dungeonEntrances) {
    const cleared = state.clearedDungeonIds.has(d.id)
    const dist = Math.round(Math.hypot(d.wx - state.px, d.wy - state.py))
    const li = document.createElement('li')
    if (cleared) li.className = 'done'
    const text = document.createElement('div')
    const st = document.createElement('strong')
    st.textContent = d.name
    const sm = document.createElement('small')
    sm.textContent = `Boss: ${d.theme.bossName} · Coords (${d.wx},${d.wy}) · ${dist}m away`
    text.append(st, sm)
    const badge = document.createElement('span')
    badge.className = 'quest-badge'
    badge.textContent = cleared ? 'CLEARED' : 'OPEN'
    li.append(text, badge)
    vaultListEl.append(li)
  }
}

function openShop(): void {
  if (!state.activeShop || visiting) return
  shopStatusEl.textContent = ''
  shopActionsEl.replaceChildren()
  const addBtn = (label: string, action: 'upgrade_a' | 'reroll_b' | 'potion' | 'bombs' | 'gamble') => {
    const btn = document.createElement('button')
    btn.className = 'btn'
    btn.type = 'button'
    btn.textContent = label
    btn.addEventListener('click', () => {
      const res = buyShopAction(state, action)
      shopStatusEl.textContent = res.message
      shopNoteEl.textContent = `Your gold: ${state.gold}g · Potions: ${state.potions} · Bombs: ${state.bombs}`
      if (action === 'gamble' && state.mode === 'loot') shopDialog.close()
      commit()
    })
    shopActionsEl.append(btn)
  }
  shopNoteEl.textContent = `Your gold: ${state.gold}g · Potions: ${state.potions} · Bombs: ${state.bombs}`
  if (state.activeShop === 'forge') {
    shopTitleEl.textContent = 'Bram’s Forge'
    addBtn(`Upgrade Slot A (+1 Lv) · ${30 + state.slotA.level * 15}g`, 'upgrade_a')
    addBtn('Chaos Reroll Slot B · 25g', 'reroll_b')
  } else if (state.activeShop === 'alchemist') {
    shopTitleEl.textContent = 'Juno’s Alchemist Lab'
    addBtn('Health Potion (+55% HP) · 15g', 'potion')
    addBtn('Bomb Pack (+4 Bombs) · 15g', 'bombs')
  } else {
    shopTitleEl.textContent = 'Dax’s Mystery Chest'
    addBtn('Roll Mystery Chest (High Epic/Leg or Mimic!) · 40g', 'gamble')
  }
  ask(shopDialog)
}

function stepDir(dx: number, dy: number): void {
  if (dialogOpen() || state.mode !== 'explore') return
  if (visiting) {
    if (!visitReady) return
    movePlayer(state, dx, dy, { readOnly: true })
    camX = state.px * TILE
    camY = state.py * TILE
    syncUi()
    return
  }
  movePlayer(state, dx, dy)
  commit()
}

function restart(): void {
  if (visiting) return
  state = createInitialState(state.heroClass, 20150126 + Math.floor(Math.random() * 99999))
  camX = state.px * TILE
  camY = state.py * TILE
  commit()
}

// ---------------------------------------------------------------------------
// Input: Hybrid crisp tap-to-step + smooth held real-time controls!
// ---------------------------------------------------------------------------

const MOVE_CODES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyS', 'KeyA', 'KeyD'])

window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return
  if (MOVE_CODES.has(e.code)) {
    e.preventDefault()
    if (!e.repeat && state.mode === 'explore') {
      heldKeys.add(e.code)
      keyHeldSince.set(e.code, performance.now())
      if (e.code === 'ArrowUp' || e.code === 'KeyW') stepDir(0, -1)
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') stepDir(0, 1)
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') stepDir(-1, 0)
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') stepDir(1, 0)
    }
    return
  }
  if (e.code === 'KeyZ' || e.code === 'KeyJ' || e.code === 'Space') {
    e.preventDefault()
    if (!heldKeys.has(e.code)) edgePressA = true
    heldKeys.add(e.code)
  } else if (e.code === 'KeyX' || e.code === 'KeyK') {
    e.preventDefault()
    if (!heldKeys.has(e.code)) edgePressB = true
    heldKeys.add(e.code)
  } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    if (!heldKeys.has(e.code)) edgeDash = true
    heldKeys.add(e.code)
  } else if (e.code === 'KeyE') {
    if (state.activeShop && !visiting && state.mode === 'explore') openShop()
    else edgeInteract = true
  } else if (e.code === 'KeyP') {
    edgePotion = true
  } else if (e.code === 'KeyG' || e.code === 'Tab') {
    e.preventDefault()
    renderGearDialog()
    ask(gearDialog)
  } else if (e.code === 'KeyQ') {
    renderQuestsDialog()
    ask(questsDialog)
  } else if (e.code === 'KeyM') {
    renderAtlasDialog()
    ask(atlasDialog)
  } else if (state.mode === 'loot') {
    if (e.code === 'Enter') { resolveLoot(state, true); commit() }
  }
})

window.addEventListener('keyup', (e) => {
  heldKeys.delete(e.code)
  keyHeldSince.delete(e.code)
})
window.addEventListener('blur', () => {
  heldKeys.clear()
  keyHeldSince.clear()
  touchMoveX = 0; touchMoveY = 0; touchHoldA = false; touchHoldB = false
})

// Tap canvas to nudge one step (handy fallback)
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
  const [dx, dy] = btn.dataset.dir!.split(',').map(Number)
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); touchMoveX = dx!; touchMoveY = dy!; stepDir(dx!, dy!) })
  btn.addEventListener('pointerup', () => { touchMoveX = 0; touchMoveY = 0 })
  btn.addEventListener('pointerleave', () => { touchMoveX = 0; touchMoveY = 0 })
})

document.querySelector('#dc-touch-a')!.addEventListener('pointerdown', (e) => { e.preventDefault(); edgePressA = true; touchHoldA = true })
document.querySelector('#dc-touch-a')!.addEventListener('pointerup', () => { touchHoldA = false })
document.querySelector('#dc-touch-b')!.addEventListener('pointerdown', (e) => { e.preventDefault(); edgePressB = true; touchHoldB = true })
document.querySelector('#dc-touch-b')!.addEventListener('pointerup', () => { touchHoldB = false })
document.querySelector('#dc-touch-dash')!.addEventListener('click', () => { edgeDash = true })
document.querySelector('#dc-touch-e')!.addEventListener('click', () => {
  if (state.activeShop && !visiting) openShop()
  else edgeInteract = true
})

shopBtn.addEventListener('click', openShop)
document.querySelector('#dc-loot-take')!.addEventListener('click', () => { resolveLoot(state, true); commit() })
lootABtn.addEventListener('click', () => { resolveLoot(state, true, 'A'); commit() })
lootBBtn.addEventListener('click', () => { resolveLoot(state, true, 'B'); commit() })
document.querySelector('#dc-loot-salvage')!.addEventListener('click', () => { resolveLoot(state, false); commit() })
document.querySelector('#dc-end-respawn')!.addEventListener('click', () => { respawnAtVillage(state); camX = state.px * TILE; camY = state.py * TILE; commit() })
document.querySelector('#dc-end-restart')!.addEventListener('click', () => restart())

rangerBtn.addEventListener('click', () => {
  if (visiting) return
  switchHeroClass(state, 'ranger')
  const url = new URL(location.href)
  url.searchParams.set('hero', 'ranger')
  history.replaceState(null, '', url)
  commit()
})
alienBtn.addEventListener('click', () => {
  if (visiting) return
  switchHeroClass(state, 'alien')
  const url = new URL(location.href)
  url.searchParams.set('hero', 'alien')
  history.replaceState(null, '', url)
  commit()
})
slotABtn.addEventListener('click', () => { renderGearDialog(); ask(gearDialog) })
slotBBtn.addEventListener('click', () => { renderGearDialog(); ask(gearDialog) })
gearChipBtn.addEventListener('click', () => { renderGearDialog(); ask(gearDialog) })
questsChipBtn.addEventListener('click', () => { renderQuestsDialog(); ask(questsDialog) })
atlasChipBtn.addEventListener('click', () => { renderAtlasDialog(); ask(atlasDialog) })
muteBtn.addEventListener('click', () => { toggleMute(); updateMuteIcon() })
restartBtn.addEventListener('click', () => { if (!visiting) ask(restartDialog) })
restartDialog.addEventListener('close', () => { if (!visiting && restartDialog.returnValue === 'restart') restart() })

// ---------------------------------------------------------------------------
// Saving & Cloud Sync / Sharing / Visiting
// ---------------------------------------------------------------------------

function commit(): void {
  if (visiting) { syncUi(); return }
  dirty = true
  syncUi()
  persist()
}

function persist(): void {
  if (visiting || !dirty || state.mode !== 'explore') return
  const save = serializeWorld(state, cloud.user())
  latestLocal = save
  const ok = writeLocalSave(localStorage, save)
  if (ok !== storageOk) { storageOk = ok; renderSave() }
  cloud.queuePush()
}

function applyRemote(save: WorldSave): void {
  try {
    const old = localStorage.getItem(LOCAL_SAVE_KEY)
    if (old) localStorage.setItem(LOCAL_BACKUP_KEY, old)
  } catch { /* ignore */ }
  state = deserializeWorld(save)
  camX = state.px * TILE
  camY = state.py * TILE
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
      note = 'Your adventure is restored when you refresh. Sign in to keep a copy on your own web10.'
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
      note = 'Allow Web10 Quest to keep one private save document on your web10.'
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
      note = 'Choose which adventure to keep; nothing is overwritten until you do.'
      primary = 'Choose a save'
      break
    case 'error':
      line = st.message
      note = 'Your progress is still saved on this device.'
      primary = 'Retry'
      break
  }
  if (!storageOk) {
    line = 'This browser blocked saving on this device.'
    note = 'Sign in and sync to web10 to keep your progress.'
  }
  saveLine.textContent = line
  saveNote.textContent = note
  savePrimary.hidden = primary === null
  if (primary) savePrimary.textContent = primary
  savePrimary.disabled = st.kind === 'syncing' || st.kind === 'connecting'
  const synced = st.kind === 'synced'
  shareOpen.hidden = !synced
  sharedSection.hidden = !synced
  saveUnlink.hidden = st.kind === 'local' || st.kind === 'connecting'
}

function setDialogParam(value: string | null): void {
  const url = new URL(location.href)
  if (value) url.searchParams.set('dialog', value)
  else url.searchParams.delete('dialog')
  history.replaceState(null, '', url)
}
function visitLinkFor(docId: string): string {
  const url = new URL(location.href)
  url.search = ''; url.hash = ''; url.searchParams.set('visit', docId)
  return url.toString()
}
function showShareError(msg: string): void { shareError.textContent = msg; shareError.hidden = !msg }

function renderShareDialog(): void {
  const owner = cloud.user()?.username ?? 'you'
  const people = shareState?.people ?? []
  const confirmedLink = shareState?.link === true
  const linkOn = shareLinkPending ?? confirmedLink
  shareAdd.disabled = shareBusy
  shareLink.disabled = shareBusy
  shareLink.checked = linkOn
  shareLinkNote.textContent = confirmedLink ? 'No account needed to walk through read-only.' : 'Off. Only the people above can visit.'
  shareCopy.disabled = shareBusy || (!shareState?.docId && !latestLocal)
  sharePeople.replaceChildren()
  const ownerRow = document.createElement('li')
  const ownerFace = document.createElement('span'); ownerFace.className = 'share-face'; ownerFace.textContent = owner[0]?.toUpperCase() ?? '?'
  const ownerName = document.createElement('b'); ownerName.textContent = owner
  const ownerRole = document.createElement('small'); ownerRole.textContent = 'Owner'
  ownerRow.append(ownerFace, ownerName, ownerRole)
  sharePeople.append(ownerRow)
  if (!shareState) {
    const loading = document.createElement('li'); loading.className = 'shared-empty'; loading.textContent = 'Loading access list…'
    sharePeople.append(loading); return
  }
  for (const person of people) {
    const li = document.createElement('li')
    const face = document.createElement('span'); face.className = 'share-face'; face.textContent = person.key[0]?.toUpperCase() ?? '?'
    const name = document.createElement('b'); name.textContent = person.key
    const remove = document.createElement('button'); remove.className = 'share-remove'; remove.type = 'button'; remove.disabled = shareBusy; remove.textContent = 'Remove'; remove.setAttribute('aria-label', `Remove ${person.key}`)
    remove.addEventListener('click', () => { void runShareAction(async () => { shareState = await cloud.unshareWith(person.key) }) })
    li.append(face, name, remove)
    sharePeople.append(li)
  }
}

async function runShareAction(work: () => Promise<void>): Promise<void> {
  shareBusy = true; showShareError(''); renderShareDialog()
  try { await work() } catch (error) {
    console.warn('[quest] share action failed', error)
    showShareError(error instanceof Error && error.message ? error.message : 'Could not update sharing.')
  } finally { shareBusy = false; shareLinkPending = null; renderShareDialog() }
}
async function openShareDialog(): Promise<void> {
  if (saveDialog.open) saveDialog.close()
  showShareError(''); shareState = null; setDialogParam('share'); renderShareDialog(); ask(shareDialog)
  await runShareAction(async () => { shareState = await cloud.getShareState() })
}
async function refreshSharedList(): Promise<void> {
  if (cloudStatus.kind !== 'synced') return
  sharedList.replaceChildren()
  const loading = document.createElement('li'); loading.className = 'shared-empty'; loading.textContent = 'Checking shared worlds…'
  sharedList.append(loading)
  let worlds: SharedWorld[]
  try { worlds = await cloud.listShared() } catch {
    const err = document.createElement('li'); err.className = 'shared-empty'; err.textContent = 'Could not load shared worlds.'
    sharedList.replaceChildren(err); return
  }
  sharedList.replaceChildren()
  if (!worlds.length) {
    const empty = document.createElement('li'); empty.className = 'shared-empty'; empty.textContent = 'Nothing shared with you yet.'
    sharedList.append(empty); return
  }
  for (const w of worlds) {
    const li = document.createElement('li')
    const meta = document.createElement('div'); meta.className = 'meta'
    const title = document.createElement('strong'); title.textContent = `@${w.owner}`
    const sub = document.createElement('small'); sub.textContent = describeSave(w.save)
    meta.append(title, sub)
    const go = document.createElement('button'); go.className = 'btn small'; go.type = 'button'; go.textContent = 'Visit'
    go.addEventListener('click', () => location.assign(visitLinkFor(w.docId)))
    li.append(meta, go)
    sharedList.append(li)
  }
}

function applyVisitChrome(active: boolean, ownerLabel = ''): void {
  rangerBtn.hidden = active; alienBtn.hidden = active; saveChip.hidden = active; restartBtn.hidden = active
  visitChip.hidden = !active; visitExit.hidden = !active
  if (active) visitChipText.textContent = ownerLabel ? `Visiting @${ownerLabel.replace(/^@/, '')}` : 'Loading world…'
}
function leaveVisit(): void {
  const url = new URL(location.href)
  url.searchParams.delete('visit'); url.searchParams.delete('dialog')
  location.assign(url.toString())
}
async function openVisit(docId: string): Promise<void> {
  applyVisitChrome(true, '')
  visitTitle.textContent = 'Opening shared world…'
  visitMessage.textContent = 'Loading world data from web10.'
  visitSignIn.hidden = true
  if (!visitDialog.open) ask(visitDialog)
  const res = await cloud.loadVisit(docId)
  if (res.ok) {
    visiting = { docId: res.docId, owner: res.owner }; visitReady = true
    state = deserializeVisitedWorld(res.save, res.owner)
    camX = state.px * TILE; camY = state.py * TILE
    applyVisitChrome(true, res.owner)
    if (visitDialog.open) visitDialog.close()
    syncUi(); return
  }
  visitReady = false
  visitTitle.textContent = res.kind === 'needs-signin' ? 'Sign in to visit' : res.kind === 'needs-approval' ? 'Approval needed' : 'Can’t open this world'
  visitMessage.textContent = res.message
  visitSignIn.hidden = res.kind !== 'needs-signin' && res.kind !== 'needs-approval'
  if (!visitDialog.open) ask(visitDialog)
}

saveChip.addEventListener('click', () => { if (visiting) return; cloud.preload(); renderSave(); ask(saveDialog); void refreshSharedList() })
saveClose.addEventListener('click', () => saveDialog.close())
saveUnlink.addEventListener('click', () => { cloud.disconnect(); saveDialog.close() })
savePrimary.addEventListener('click', () => {
  const st = cloudStatus
  if (st.kind === 'synced' || st.kind === 'conflict' || (st.kind === 'error' && st.user)) void cloud.syncNow()
  else void cloud.connect()
})
shareOpen.addEventListener('click', () => { void openShareDialog() })
shareClose.addEventListener('click', () => shareDialog.close())
shareDialog.addEventListener('close', () => { if (!visiting) setDialogParam(null) })
shareForm.addEventListener('submit', (e) => {
  e.preventDefault()
  const raw = shareInput.value.trim(); if (!raw) return
  void runShareAction(async () => { shareState = await cloud.shareWith(raw); shareInput.value = '' })
})
shareLink.addEventListener('change', () => {
  const on = shareLink.checked; shareLinkPending = on
  void runShareAction(async () => { shareState = await cloud.setShareLink(on) })
})
shareCopy.addEventListener('click', () => {
  void runShareAction(async () => {
    const docId = shareState?.docId || (await cloud.getShareState()).docId
    if (!docId) throw new Error('Sync your world first to get a link.')
    const link = visitLinkFor(docId)
    try {
      await navigator.clipboard.writeText(link)
      shareCopy.textContent = 'Copied'
      window.clearTimeout(shareCopyTimer)
      shareCopyTimer = window.setTimeout(() => { shareCopy.textContent = 'Copy link' }, 2000)
    } catch { showShareError(link) }
  })
})
visitExit.addEventListener('click', leaveVisit)
visitBack.addEventListener('click', leaveVisit)
visitSignIn.addEventListener('click', () => {
  if (!visitDocId) return
  visitSignIn.disabled = true
  void cloud.connectForRead().then(() => { visitSignIn.disabled = false; return openVisit(visitDocId) })
})
visitDialog.addEventListener('cancel', (e) => { if (!visitReady) { e.preventDefault(); leaveVisit() } })

// ---------------------------------------------------------------------------
// 60fps Real-Time Game Loop
// ---------------------------------------------------------------------------

function heldLongEnough(now: number, ...codes: string[]): boolean {
  return codes.some((c) => {
    if (!heldKeys.has(c)) return false
    const since = keyHeldSince.get(c) ?? now
    return now - since > 140
  })
}

function loop(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000))
  lastFrameMs = now

  if (!dialogOpen() && (!visiting || visitReady)) {
    let moveX = touchMoveX
    let moveY = touchMoveY
    if (heldLongEnough(now, 'ArrowLeft', 'KeyA')) moveX -= 1
    if (heldLongEnough(now, 'ArrowRight', 'KeyD')) moveX += 1
    if (heldLongEnough(now, 'ArrowUp', 'KeyW')) moveY -= 1
    if (heldLongEnough(now, 'ArrowDown', 'KeyS')) moveY += 1

    const input: RealTimeInput = {
      moveX,
      moveY,
      holdA: touchHoldA || heldKeys.has('KeyZ') || heldKeys.has('KeyJ') || heldKeys.has('Space'),
      holdB: touchHoldB || heldKeys.has('KeyX') || heldKeys.has('KeyK'),
      pressA: edgePressA,
      pressB: edgePressB,
      pressDash: edgeDash,
      pressInteract: edgeInteract,
      pressPotion: edgePotion,
    }
    edgePressA = false; edgePressB = false; edgeDash = false; edgeInteract = false; edgePotion = false

    tickWorld(state, dt, input, { readOnly: Boolean(visiting) })
    drainSounds(state.pendingSounds)

    if (now - lastUiSyncMs > 100) {
      lastUiSyncMs = now
      syncUi()
    }
    if (!visiting && now - lastSaveCheckMs > 1500 && state.mode === 'explore') {
      lastSaveCheckMs = now
      const key = `${state.worldTier}:${state.playerX},${state.playerY}:${state.kills}:${state.clearedDungeonIds.size}:${state.gold}:${state.potsSmashed}`
      if (key !== prevSavedKey && dirty) {
        prevSavedKey = key
        persist()
      }
    }
  }

  drawWorld()
  requestAnimationFrame(loop)
}

syncUi()
renderSave()
if (visitDocId) {
  void openVisit(visitDocId)
} else {
  cloud.start()
  if (params.get('dialog') === 'share') {
    const wait = window.setInterval(() => {
      if (cloudStatus.kind === 'synced') { clearInterval(wait); void openShareDialog() }
      else if (cloudStatus.kind === 'local' || cloudStatus.kind === 'needs-signin' || cloudStatus.kind === 'error') clearInterval(wait)
    }, 150)
    window.setTimeout(() => clearInterval(wait), 10_000)
  }
}
requestAnimationFrame(loop)
