import { onAccountChange } from '../../shared/account'
import { ask, dialogOpen } from '../../shared/play'
import { cleanShareUrl, openShareDialog, registerShareProvider } from '../../shared/share'
import { normalizeUsername } from '../../shared/username'
import { readTokenFromCookie } from '../../shared/web10-sdk'
import { BLOCKS, BLOSSOM, BRICK, GLASS, GRASS, LAMP, LOG, PLANKS, PLANT, PLASTER, SOLID, STONE, WATER } from './blocks'
import { AIR } from './blocks'
import { EYE, moveBody, overlapsBody, stuck, type Body, type Intent } from './body'
import { chatColor, formatChatTime, teleportSpot, type ChatMessage } from './chat'
import { copyRegion, pasteChanges, rotateClipboard, type Clipboard } from './clipboard'
import { HELP_LINES, parseCommand } from './commands'
import { Ledger, unpack, type ChunkChange, type Mark, type Run } from './ledger'
import { Light } from './light'
import { meshChunk } from './mesh'
import {
  ACCESS_LABELS, canBuildInDimension, cleanDimensionName, DIMENSION_ACCESS_LEVELS, dimensionSlug, findWarp, makeOverworld,
  OVERWORLD_ID, portalAt, portalAtCell, readDimensions, readPortals, readWarps, STYLE_LABELS,
  type DimensionAccess, type DimensionSpec, type DimensionStyle, type Portal, type SpawnPoint, type Warp,
} from './multiverse'
import { Online, type Net } from './online'
import { canBuild, cleanName, groupFrom, joinCode, ownerOf, type Card, type DirectoryPerson, type Role } from './realm'
import { basis, Renderer, spread, type Figure, type PortalDraw } from './renderer'
import { blendSky, HOURS, SKIES, type Hour, type V3 } from './sky'
import { knock, setMuted } from './sound'
import * as store from './store'
import { CHUNK, chunkCoord, chunkKey, parseChunkKey, SY } from './terrain'
import { boxCells, plan, raycast, REACH, WAND_REACH, WANDS, type Aim, type Change } from './wands'
import { parseWorld, validSeed, World, type Bounds, type Cell, type WorldDocument } from './world'

const $ = <T extends Element = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!
const canvas = $<HTMLCanvasElement>('#world-canvas')
const { body: page } = document
const undoButton = $<HTMLButtonElement>('#undo'), redoButton = $<HTMLButtonElement>('#redo')
const seedInput = $<HTMLInputElement>('#seed'), startNameInput = $<HTMLInputElement>('#start-name'), startError = $('#start-error'), seedOpt = $<HTMLDetailsElement>('#seed-opt'), openInput = $<HTMLInputElement>('#open-file')
const kit = $<HTMLDialogElement>('#kit'), menu = $<HTMLDialogElement>('#menu')
const clearDialog = $<HTMLDialogElement>('#clear-dialog'), deleteDialog = $<HTMLDialogElement>('#delete-dialog'), inviteDialog = $<HTMLDialogElement>('#invite-dialog'), portalDialog = $<HTMLDialogElement>('#portal-dialog'), pauseDialog = $<HTMLDialogElement>('#pause-dialog')
const screenshotBack = $<HTMLButtonElement>('#screenshot-back')
let screenshotMode = false
const chatHud = $('#chat-dialog'), chatBar = $('#chat-bar'), chatList = $('#chat-list'), chatForm = $<HTMLFormElement>('#chat-form')
const nameInput = $<HTMLInputElement>('#world-name')
const chatInput = $<HTMLInputElement>('#chat-input'), chatStatus = $('#chat-status'), chatBadge = $('#chat-badge'), chatFeed = $('#chat-feed')
let chatOpen = false
const uiOpen = (): boolean => dialogOpen() || chatOpen
let unread = 0
let feedItems: ChatMessage[] = []
let sysLines: Array<{ text: string; at: number }> = []
let feedTimer = 0
const placeBar = $('#place'), toastLine = $('#toast'), stick = $('#stick'), fileStatus = $('#file-status')
const calm = matchMedia('(prefers-reduced-motion: reduce)')

/**
 * Measured on Apple M3 (8 cores, 16 GB RAM): generate 0.53 ms + light 0.80 ms +
 * mesh 2.08 ms = 3.22 ms per chunk. At sprint speed (8.2 cells/s) a player moves
 * 0.026 cells during one chunk build; LOAD_RADIUS = 5 (80 blocks) gives broad
 * sightlines, ~390 ms entry, and ample headroom. Drop radius is always load + 2.
 */
const LOAD_RADIUS = 6
const DROP_RADIUS = LOAD_RADIUS + 2
const FOG_DIST = LOAD_RADIUS * CHUNK * 1.02
const AUTOSAVE_MS = 4000

let storage: Storage | null = null
try { storage = localStorage } catch { /* Play goes on; nothing is kept. */ }

let renderer: Renderer | null = null
let world: World, light: Light, ledger: Ledger
/** Side world state for the active world. */
let dimensions: DimensionSpec[] = []
let portals: Portal[] = []
let warps: Warp[] = []
let activeDimId = OVERWORLD_ID
const dimStates = new Map<string, { world: World; ledger: Ledger; pose: store.Pose | null }>()
let portalCooldown = 0
let pendingPortalSpot: Cell | null = null
let directoryCache: DirectoryPerson[] | null = null
/** Which save this is, when several grow from one world seed. */
let slot0 = ''
let title = ''
/** True once a world has been entered to play, saved, edited, or synced so exploring keeps it in My worlds. */
let persistLocal = false
let seedEdited = false
let lastSavedKey = ''
let autosaveTimer = 0
const dirty = new Set<string>()
const meshed = new Set<string>()
const body: Body = { position: [0, 0, 0], velocity: [0, 0, 0], grounded: false, flying: false }
let hasSavedPose = false
let yaw = 0, pitch = 0
let playing = false
let touch = matchMedia('(pointer: coarse)').matches
let hour: Hour = 'morning', sky = SKIES.morning, skyFrom = SKIES.morning, skyAt = 1
let wand = WANDS[0]!
const slots = [GRASS, STONE, PLANKS, PLASTER, GLASS, LAMP, BRICK, LOG, BLOSSOM]
let slot = 0
let digMode = false
let anchor: { cell: Cell; dig: boolean } | null = null
let pos1: Cell | null = null
let pos2: Cell | null = null
let lastSelection: [Cell, Cell] | null = null
let clipboard: Clipboard | null = null
let clipboardVersion = 0
/** Timestamp of the last UI close so Escape releasing pointer lock never kicks the player to title. */
let uiClosedAt = 0
/** Where a finger last asked for the far corner; it waits there for Build or Cancel. */
let pinned: Aim | null = null
/** Pointer position in -1..1, or null to aim through the middle. */
let cursor: [number, number] | null = null
let clock = 0

// --- Worlds and their addresses

interface Address { name: string; seed: number; slot: string; dim: string; hour: Hour | null }
const nameFor = (seed: number): string => `World ${seed}`
const randomSeed = (): number => Math.floor(Math.random() * 0x100000000) >>> 0
const activeDim = (): DimensionSpec => dimensions.find((d) => d.id === activeDimId) ?? makeOverworld(world?.seed ?? randomSeed())
const currentSpawn = (spec: DimensionSpec = activeDim(), targetWorld: World = world): SpawnPoint => {
  if (spec.spawn) return spec.spawn
  const [x, y, z] = targetWorld.spawn
  return { x, y, z, yaw: targetWorld.spawnYaw, pitch: -0.05 }
}
const hasAccount = (): boolean => Boolean(online.me || online.hint || readTokenFromCookie())
const titleFocus = (): Cell => {
  if (hasAccount() && hasSavedPose) return body.position
  const sp = currentSpawn()
  return [sp.x, sp.y, sp.z]
}
const dimFromUrl = (): string => new URLSearchParams(location.search).get('dim') ?? OVERWORLD_ID
const hourInUrl = (): Hour | null => { const time = new URLSearchParams(location.search).get('time') as Hour; return HOURS.includes(time) ? time : null }
const fromUrl = (): Address | null => {
  const query = new URLSearchParams(location.search)
  const rawName = query.get('world'), rawSeed = query.get('seed'), slot = query.get('save') ?? ''
  if (!store.validSlot(slot) || (rawName === null && rawSeed === null)) return null
  const name = rawName ? cleanName(rawName) : ''
  // Accept exact integers or arbitrary text seed strings in ?seed=...
  const parsedSeed = rawSeed !== null && rawSeed !== '' ? (/^\d+$/.test(rawSeed) ? Number(rawSeed) : NaN) : NaN
  const seed = validSeed(parsedSeed) ? parsedSeed : rawSeed ? store.seedFromName(rawSeed) : name ? store.seedFromName(name) : NaN
  return validSeed(seed) ? { name: name || nameFor(seed), seed, slot, dim: dimFromUrl(), hour: hourInUrl() } : null
}
const invitedTo = (): string | null => groupFrom(new URLSearchParams(location.search).get('join'), online.node)

function writeUrl(push: boolean): void {
  const url = new URL(location.href)
  const set = (key: string, value: string): void => { if (value) url.searchParams.set(key, value); else url.searchParams.delete(key) }
  const { net } = online
  const overworldSeed = dimensions[0]?.seed ?? world.seed
  const explicitSeed = overworldSeed !== store.seedFromName(title)
  set('join', net ? joinCode(net.gid) : '')
  set('world', net ? '' : title)
  set('seed', net || !explicitSeed ? '' : String(overworldSeed))
  set('save', net ? '' : slot0)
  set('dim', activeDimId === OVERWORLD_ID ? '' : activeDimId)
  set('time', hour)
  if (url.href !== location.href) history[push ? 'pushState' : 'replaceState'](null, '', url)
}

const knownListings = (): store.Listing[] => storage ? store.list(storage) : []
const setStartError = (message: string): void => { startError.textContent = message; startError.hidden = !message }

interface Entry { seed: number; slot?: string; dim?: string; hour?: Hour | null; push?: boolean; file?: WorldDocument; card?: Card; name?: string }

const mayBuildHere = (): boolean => {
  if (!online.mayBuild) return false
  if (!online.net || !online.card) return true
  return canBuildInDimension(online.card, online.me?.username, activeDim().access)
}

function buildDimState(spec: DimensionSpec, edits: store.SavedDim['edits'], own?: Run[], others?: Run[]): { world: World; ledger: Ledger; pose: store.Pose | null } {
  const w = new World(spec.seed, [], spec.style)
  const l = new Ledger()
  const runs: Array<[Run[], boolean]> = own
    ? [[others ?? [], false], [own, true]]
    : [[edits.map(([chunk, start, length, block]) => [chunk, start, length, block, 1] as Run), true]]
  for (const [some, mine] of runs) {
    const changes = l.merge(unpack(some), () => -1, mine)
    w.retainEdits(changes)
  }
  w.onWrite = (cells, values) => online.wrote(l.write(cells, values))
  return { world: w, ledger: l, pose: null }
}

function enter({ seed, slot = '', dim: wantedDim = OVERWORLD_ID, hour: wanted = null, push = false, file, card, name }: Entry): void {
  keep()
  const saved = file ? null : storage && store.load(storage, seed, slot)
  slot0 = slot
  title = card?.name ?? name ?? (saved?.name || nameFor(seed))
  persistLocal = Boolean(saved || file || card)
  lastSavedKey = ''
  dimensions = readDimensions(card?.dimensions?.length ? card.dimensions : saved?.dims, seed)
  portals = readPortals(card?.portals?.length ? card.portals : saved?.portals, dimensions)
  warps = readWarps(card?.warps?.length ? card.warps : saved?.warps, dimensions)
  dimStates.clear()
  const overworldSpec = dimensions[0]!
  const overworldEdits = (file ?? saved?.document)?.edits ?? []
  const overworldState = buildDimState(
    overworldSpec,
    overworldEdits,
    saved?.own,
    saved?.others,
  )
  overworldState.pose = saved?.pose ?? null
  dimStates.set(OVERWORLD_ID, overworldState)
  for (const extra of saved?.extraDims ?? []) {
    const spec = dimensions.find((d) => d.id === extra.id)
    if (!spec || spec.id === OVERWORLD_ID) continue
    const st = buildDimState(spec, extra.edits, extra.own, extra.others)
    st.pose = extra.pose ?? null
    dimStates.set(spec.id, st)
  }
  activeDimId = dimensions.some((d) => d.id === wantedDim) ? wantedDim : OVERWORLD_ID
  const current = dimStates.get(activeDimId) ?? (() => {
    const spec = activeDim()
    const created = buildDimState(spec, [])
    dimStates.set(spec.id, created)
    return created
  })()
  world = current.world
  ledger = current.ledger
  light = new Light(world)
  dirty.clear()
  meshed.clear()
  renderer?.clearChunks()
  const pose = current.pose
  hasSavedPose = Boolean(pose)
  const sp = currentSpawn(activeDim(), world)
  body.position = pose ? [...pose.position] : [sp.x, sp.y, sp.z]
  // Guests arrive around spawn, not inside the owner or each other.
  if (card && !pose && activeDimId === OVERWORLD_ID) { const turn = Math.random() * Math.PI * 2; body.position[0] += Math.cos(turn) * 2; body.position[2] += Math.sin(turn) * 2 }
  body.velocity = [0, 0, 0]
  body.flying = pose?.flying ?? false
  yaw = pose?.yaw ?? sp.yaw
  pitch = pose?.pitch ?? sp.pitch
  portalCooldown = 1.5
  // Generate, light and mesh the load radius before the first frame.
  syncChunks(true, playing ? body.position : titleFocus())
  if (playing || (hasAccount() && hasSavedPose)) freeBody()
  cancelCorner()
  pos1 = null
  pos2 = null
  lastSelection = null
  setHour(wanted ?? saved?.hour ?? hour, true)
  gate = ''
  const currentAccount = activeAccountKey()
  const savedNet = saved?.net && (!saved.net.account || !currentAccount || saved.net.account === currentAccount)
    ? saved.net
    : null
  lastSyncedCardMeta = ''
  online.enter(savedNet ?? (card ? { gid: card.gid, account: null, layer: null, pending: false } : null), card ?? null)
  unread = 0
  feedItems = []
  sysLines = []
  clearTimeout(feedTimer)
  renderChatBadge()
  renderChatFeed()
  touched()
  writeUrl(push)
  const explicitSeed = seed !== store.seedFromName(title)
  startNameInput.value = title
  seedInput.value = explicitSeed ? String(seed) : ''
  seedEdited = false
  seedOpt.open = explicitSeed
  setStartError('')
  nameInput.value = title
  canvas.setAttribute('aria-label', title)
}

function switchDimension(dimId: string, push = true): void {
  const spec = dimensions.find((d) => d.id === dimId)
  if (!spec || dimId === activeDimId) return
  const prev = dimStates.get(activeDimId)
  if (prev) prev.pose = { position: body.position.map((v) => Math.round(v * 100) / 100) as Cell, yaw, pitch, flying: body.flying }
  activeDimId = dimId
  let next = dimStates.get(dimId)
  if (!next) {
    next = buildDimState(spec, [])
    dimStates.set(dimId, next)
  }
  world = next.world
  ledger = next.ledger
  light = new Light(world)
  dirty.clear()
  meshed.clear()
  renderer?.clearChunks()
  const pose = next.pose
  hasSavedPose = Boolean(pose)
  const sp = currentSpawn(spec, world)
  body.position = pose ? [...pose.position] : [sp.x, sp.y, sp.z]
  body.velocity = [0, 0, 0]
  body.flying = pose?.flying ?? false
  yaw = pose?.yaw ?? sp.yaw
  pitch = pose?.pitch ?? sp.pitch
  portalCooldown = 1.8
  syncChunks(true)
  freeBody()
  cancelCorner()
  pos1 = null
  pos2 = null
  lastSelection = null
  touched()
  writeUrl(push)
  persistLocal = true
  keep()
  toast(`Entered ${spec.name}`)
}

const activeAccountKey = (): string | null => {
  if (online.account) return online.account
  if (online.hint) return `${online.hint.provider}/${online.hint.username}`
  const cookie = readTokenFromCookie()
  return cookie ? `${cookie.provider}/${cookie.username}` : null
}

/** A world on web10 keeps its own save here, so it opens at once and works offline. */
function enterCard(card: Card, push: boolean): void {
  const activeAccount = activeAccountKey()
  const known = storage && store.list(storage).find((item) =>
    !item.retired && item.gid === card.gid && (!item.account || !activeAccount || item.account === activeAccount))
  enter({ ...(known ? { seed: known.seed, slot: known.slot } : { seed: card.seed, slot: card.gid.split('/web10-world-')[1]! }), hour: hourInUrl(), push, card })
}

let gate = ''
/** Follows an invitation. Until it is answered there is only a view, no world to play. */
async function answerInvite(gid: string, push = false): Promise<void> {
  const activeAccount = activeAccountKey()
  const known = storage && store.list(storage).find((item) =>
    !item.retired && item.gid === gid && (!item.account || !activeAccount || item.account === activeAccount))
  if (!known) {
    gate = `Opening ${ownerOf(gid)}’s world…`
    refresh()
  }
  try {
    const card = await online.realm.card(gid)
    if (invitedTo() !== gid && !push) return
    if (card) { enterCard(card, push); return }
    if (known) { enter({ seed: known.seed, slot: known.slot, hour: hourInUrl(), push }); return }
    const who = online.me?.username ?? online.hint?.username
    gate = online.status === 'unapproved'
      ? `This is ${ownerOf(gid)}’s world. Allow Web10 Worlds access to come in.`
      : who
        ? `This world is gone, or ${ownerOf(gid)} hasn’t let you in yet. Ask them to add ${who}.`
        : `This is ${ownerOf(gid)}’s world. Sign in to come in.`
  } catch (error) {
    console.warn('[worlds] invitation failed', error)
    if (known) { enter({ seed: known.seed, slot: known.slot, hour: hourInUrl(), push }); return }
    gate = 'Could not reach web10. Try again in a moment.'
  }
  refresh()
}

function buildChunk(cx: number, cz: number): void {
  const key = chunkKey(cx, cz)
  world.ensureChunk(cx, cz)
  if (!light.has(cx, cz)) light.solveChunk(cx, cz)
  if (renderer) renderer.setChunk(key, cx, cz, meshChunk(world, light, cx, cz))
  meshed.add(key)
  dirty.delete(key)
}

/** Keeps chunks inside LOAD_RADIUS generated/lit/meshed and drops chunks outside DROP_RADIUS. */
function syncChunks(immediate: boolean, focus: Cell = playing ? body.position : titleFocus()): void {
  if (!world) return
  const pcx = chunkCoord(focus[0]), pcz = chunkCoord(focus[2])

  for (const key of [...world.chunks.keys()]) {
    const coords = parseChunkKey(key)
    if (!coords) continue
    if (Math.max(Math.abs(coords[0] - pcx), Math.abs(coords[1] - pcz)) > DROP_RADIUS) {
      world.dropChunk(coords[0], coords[1])
      light.dropChunk(coords[0], coords[1])
      renderer?.dropChunk(key)
      meshed.delete(key)
      dirty.delete(key)
    }
  }

  if (immediate) {
    const todo: Array<[number, number]> = []
    for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz += 1) {
      for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx += 1) {
        const cx = pcx + dx, cz = pcz + dz
        world.ensureChunk(cx, cz)
        todo.push([cx, cz])
      }
    }
    for (const [cx, cz] of todo) light.solveChunk(cx, cz)
    if (renderer) {
      for (const [cx, cz] of todo) {
        const key = chunkKey(cx, cz)
        renderer.setChunk(key, cx, cz, meshChunk(world, light, cx, cz))
        meshed.add(key)
      }
    }
    dirty.clear()
    return
  }

  for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz += 1) {
    for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx += 1) {
      const cx = pcx + dx, cz = pcz + dz
      const key = chunkKey(cx, cz)
      const near = Math.abs(dx) <= 1 && Math.abs(dz) <= 1
      if (!world.hasChunk(cx, cz) || !light.has(cx, cz) || !meshed.has(key)) {
        if (near) buildChunk(cx, cz)
        else dirty.add(key)
      }
    }
  }
}

/** Marks every currently loaded chunk dirty for re-meshing. */
function redrawAll(): void {
  for (const key of world.chunks.keys()) dirty.add(key)
}

// --- Keeping what was built

let changed = 0
let saveTimer = 0
let warned = false
function touched(): void {
  changed = world.changed()
  $('#world-changed').textContent = String(changed)
  undoButton.disabled = !world.canUndo
  redoButton.disabled = !world.canRedo
  refresh()
}

const poseKey = (): string => `${activeDimId}:${body.position.map((v) => Math.round(v * 100) / 100).join(',')}:${yaw.toFixed(2)}:${pitch.toFixed(2)}:${Number(body.flying)}:${hour}:${changed}:${title}:${dimensions.length}:${portals.length}:${warps.length}`

function keep(): void {
  clearTimeout(saveTimer)
  saveTimer = 0
  if (!world || !storage) return
  if (!changed && !online.net && !persistLocal && dimensions.length <= 1 && !portals.length && !warps.length) { store.forget(storage, dimensions[0]?.seed ?? world.seed, slot0); return }
  const currentState = dimStates.get(activeDimId)
  const activePose: store.Pose = { position: body.position.map((v) => Math.round(v * 100) / 100) as Cell, yaw, pitch, flying: body.flying }
  if (currentState) currentState.pose = activePose
  const overworld = dimStates.get(OVERWORLD_ID) ?? { world, ledger, pose: activePose }
  const extraDims: store.SavedDim[] = []
  for (const [id, st] of dimStates) {
    if (id === OVERWORLD_ID) continue
    extraDims.push({ id, edits: st.world.serialize().edits, own: st.ledger.own(), others: st.ledger.others(), pose: st.pose })
  }
  const ok = store.save(storage, {
    document: overworld.world.serialize(),
    blocks: overworld.world.changed(),
    pose: overworld.pose,
    hour,
    at: Date.now(),
    name: title,
    own: overworld.ledger.own(),
    others: overworld.ledger.others(),
    net: online.net,
    dims: dimensions,
    portals,
    warps,
    extraDims,
  }, slot0)
  if (ok) lastSavedKey = poseKey()
  if (!ok && !warned) { warned = true; toast(online.net ? 'This browser is full, so this world is only on web10.' : 'This browser has no room left. Sign in to keep this on web10.', 6000) }
}

function autosave(): void {
  if (!playing || !world || !storage) return
  if (!changed && !online.net && !persistLocal) return
  if (poseKey() !== lastSavedKey) keep()
}

function relightLoaded(changes: ChunkChange[]): void {
  const touched = new Set<string>()
  for (const [key] of changes) {
    if (!world.chunks.has(key)) continue
    const coords = parseChunkKey(key)
    if (!coords) continue
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const nk = chunkKey(coords[0] + dx, coords[1] + dz)
        if (world.chunks.has(nk)) touched.add(nk)
      }
    }
  }
  for (const key of touched) {
    const coords = parseChunkKey(key)
    if (!coords) continue
    light.solveChunk(coords[0], coords[1])
    dirty.add(key)
  }
}

let lastSyncedCardMeta = ''

function syncCardMeta(card: Card): void {
  const isOwner = card.owner === online.me?.username
  if (isOwner && online.net?.pending) return
  const seed = dimensions[0]?.seed ?? world.seed
  const nextDims = readDimensions(card.dimensions, seed)
  const nextPortals = readPortals(card.portals, nextDims)
  const nextWarps = readWarps(card.warps, nextDims)
  const metaKey = JSON.stringify([card.name, nextDims, nextPortals, nextWarps])
  if (metaKey === lastSyncedCardMeta) return
  lastSyncedCardMeta = metaKey
  const changedMeta = title !== card.name
    || JSON.stringify([dimensions, portals, warps]) !== JSON.stringify([nextDims, nextPortals, nextWarps])
  title = card.name
  startNameInput.value = card.name
  nameInput.value = card.name
  dimensions = nextDims
  portals = nextPortals
  warps = nextWarps
  if (changedMeta) {
    if (!playing && !hasSavedPose) {
      const sp = currentSpawn()
      body.position = [sp.x, sp.y, sp.z]
      yaw = sp.yaw
      pitch = sp.pitch
    }
    if (!playing) syncChunks(true, titleFocus())
    keep()
    writeUrl(false)
    refresh()
  }
}

/** Other people's blocks: shown (if loaded) or retained for chunk generation, never yours to undo. */
function incoming(marks: Mark[]): void {
  const overworld = dimStates.get(OVERWORLD_ID)
  const targetWorld = overworld?.world ?? world
  const targetLedger = overworld?.ledger ?? ledger
  const changes = targetLedger.merge(marks, (chunk, index) => targetWorld.loadedBlock(chunk, index) ?? -1)
  if (!changes.length) return
  targetWorld.retainEdits(changes)
  if (targetWorld === world) {
    relightLoaded(changes)
    freeBody()
    touched()
  }
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(keep, 700)
}

const online: Online = new Online({
  incoming,
  own: () => (dimStates.get(OVERWORLD_ID)?.ledger ?? ledger).own(),
  adopt: (marks) => (dimStates.get(OVERWORLD_ID)?.ledger ?? ledger).adopt(marks),
  plan: () => ({ name: title, seed: dimensions[0]?.seed ?? world.seed, blocks: changed, dimensions, portals, warps }),
  settled: (_net: Net, card: Card) => {
    syncCardMeta(card)
    keep()
    writeUrl(false)
  },
  cardUpdated: (card: Card) => {
    syncCardMeta(card)
  },
  chat: (fresh) => {
    renderChat()
    if (!fresh.length) return
    const others = fresh.filter((m) => !m.mine)
    if (!chatOpen && others.length) {
      unread += others.length
      renderChatBadge()
    }
    if (others.length) {
      feedItems = [...feedItems, ...others].slice(-4)
      renderChatFeed()
      clearTimeout(feedTimer)
      feedTimer = window.setTimeout(() => { feedItems = []; renderChatFeed() }, 6500)
    }
  },
  changed: () => { refresh(); if (chatOpen) renderChat() },
})

/** Everything on the page that depends on who you are and whose world this is. */
function refresh(): void {
  if (!world) return
  const { status, net, card, me, hint, problem } = online
  const who = me ?? hint
  const owner = card?.owner ?? (net ? ownerOf(net.gid) : ''), guest = !!net && owner !== me?.username && !(net.account?.endsWith(`/${owner}`))
  const build = mayBuildHere()
  const manage = online.mayManage
  page.toggleAttribute('data-guest', guest)
  page.toggleAttribute('data-gate', !!gate)
  $('#gate').hidden = !gate
  $('#gate').textContent = gate
  $('#play').textContent = !build ? 'Look around' : changed ? 'Keep building' : 'Play'
  const out = status === 'off' || status === 'signed-out' || status === 'unapproved'
  const act = status === 'unapproved' ? 'Allow worlds access' : out ? 'Sign in to web10' : status === 'trouble' || problem ? 'Try again' : ''
  const saved = online.saving || net?.pending ? 'Saving to web10…' : net ? 'Saved to web10' : 'Build something and it saves to web10'
  const where = status === 'connecting' ? 'Connecting to web10…'
    : problem || (gate ? ''
      : status === 'unapproved' && who ? `Signed in as ${who.username}. Allow Web10 Worlds to save, build, and chat.`
        : guest ? `${title}, by ${owner}. ${build ? saved : 'You can look around.'}`
          : out ? changed ? 'Only saved in this browser.' : 'Keep your worlds and build with friends.'
            : `${title}. ${saved}.`)
  for (const [line, button] of [['#where', '#where-act'], ['#account', '#account-act']] as const) {
    const text = line === '#account' && me && !problem ? `Signed in as ${me.username}. ${saved}.`
      : line === '#account' && status === 'unapproved' && who && !problem ? `Signed in as ${who.username}. Allow Web10 Worlds to save, build, and chat.`
        : where
    if ($(line).textContent !== text) $(line).textContent = text
    $(button).textContent = act
    $(button).hidden = !act
  }
  $<HTMLButtonElement>('#clear').disabled = !changed || !build
  $<HTMLButtonElement>('#invite').disabled = (!manage && !!net) || !!gate
  nameInput.disabled = guest || !!gate
  const { friends } = online
  const names = [...new Set(friends.map(({ name }) => name))]
  $('#here').textContent = names.length ? `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} ${names.length === 1 ? 'is' : 'are'} here` : ''
}

async function signIn(): Promise<void> {
  if (online.status === 'trouble') await online.resume()
  else if (online.status === 'ready') { online.problem = ''; await online.save() }
  else await online.signIn()
  await settleIn()
}
/** Once signed in: answer a waiting invitation, then put worlds made before signing in on web10 too. */
async function settleIn(): Promise<void> {
  if (online.status !== 'ready') return
  const gid = gate && invitedTo()
  if (gid) await answerInvite(gid)
  else { online.saveSoon(0); void online.pull().catch(() => undefined) }
  if (storage) for (const item of store.list(storage)) {
    if (item.retired || item.gid || !item.blocks || (item.seed === world.seed && item.slot === slot0)) continue
    const saved = store.load(storage, item.seed, item.slot)
    if (!saved) continue
    try {
      const card = await online.realm.publish({ name: item.name || nameFor(item.seed), seed: item.seed, blocks: item.blocks })
      const layer = await online.realm.saveLayer(null, card.gid, saved.own ?? saved.document.edits.map(([chunk, start, length, block]) => [chunk, start, length, block, 1]))
      store.save(storage, { ...saved, name: card.name, net: { gid: card.gid, account: online.account, layer, pending: false } }, item.slot)
    } catch (error) { console.warn('[worlds] an older world did not reach web10; it will be tried again', error); return }
  }
  if (menu.open) void fillShelf()
}
for (const id of ['#where-act', '#account-act']) $(id).addEventListener('click', () => void signIn())
addEventListener('pagehide', keep)
document.addEventListener('visibilitychange', () => { if (document.hidden) keep() })

function edited(bounds: Bounds | null): boolean {
  if (!bounds) return false
  for (const key of light.update(bounds)) dirty.add(key)
  freeBody()
  touched()
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(keep, 700)
  return true
}

/** Undo can bring a wall back around you; step up out of it. */
function freeBody(): void {
  while (body.position[1] < SY && stuck(world, body.position)) body.position[1] = Math.floor(body.position[1]) + 1
}

// --- Aiming

function ray(): { eye: V3; toward: V3 } {
  const { forward, right, up } = basis(yaw, pitch)
  const eye: V3 = [body.position[0], body.position[1] + EYE, body.position[2]]
  if (!cursor) return { eye, toward: forward }
  const [wide, tall] = spread(canvas.clientWidth / canvas.clientHeight)
  const toward = forward.map((v, i) => v + right[i]! * cursor![0] * wide + up[i]! * cursor![1] * tall) as V3
  const length = Math.hypot(...toward)
  return { eye, toward: toward.map((v) => v / length) as V3 }
}

function aimAt(dig: boolean): Aim {
  const { eye, toward } = ray()
  const reach = wand.id !== 'hand' ? WAND_REACH : body.flying ? REACH * 3 : REACH
  const hit = raycast(world, eye, toward, reach)
  let target: Cell | null = null
  if (hit) target = dig || PLANT[hit.block] ? hit.cell : hit.cell.map((v, i) => v + hit.normal[i]!) as Cell
  // With one corner down, open sky means "this high", at the first corner's distance.
  else if (anchor) {
    const far = Math.max(2, Math.hypot(...anchor.cell.map((v, i) => v + 0.5 - eye[i]!)))
    target = eye.map((v, i) => Math.floor(v + toward[i]! * far)) as Cell
  }
  if (target) target = [target[0], Math.max(0, Math.min(SY - 1, target[1])), target[2]]
  return { wand: wand.id, dig, block: slots[slot]!, hit, anchor: anchor?.cell ?? null, target }
}

/** What will really change: a wand never bricks you in. */
const proposal = (aim: Aim): Change[] => {
  if (aim.wand === 'paste') {
    return clipboard && aim.target ? pasteChanges(clipboard, aim.target).filter(([x, y, z, block]) => !SOLID[block] || !overlapsBody(body.position, [x, y, z])) : []
  }
  return plan(world, aim).filter(([x, y, z, block]) => !SOLID[block] || !overlapsBody(body.position, [x, y, z]))
}

function doCopy(a: Cell, b: Cell, cut: boolean): boolean {
  const clip = copyRegion(world, a, b)
  if (!clip || !clip.cells.length) { toast('Nothing to copy there'); return false }
  clipboard = clip
  clipboardVersion += 1
  if (cut) {
    edited(world.edit(boxCells(a, b).map((cell) => [...cell, AIR])))
    toast(`Cut ${clip.cells.length.toLocaleString()} blocks. Paste with Paste wand or /paste`, 2800)
  } else {
    toast(`Copied ${clip.cells.length.toLocaleString()} blocks. Paste with Paste wand or /paste`, 2800)
  }
  return true
}

function doPaste(at: Cell): boolean {
  if (!clipboard) { toast('Nothing copied yet. Use the Copy wand or /copy first.'); return false }
  const changes = pasteChanges(clipboard, at).filter(([x, y, z, block]) => !SOLID[block] || !overlapsBody(body.position, [x, y, z]))
  if (!edited(world.edit(changes))) { toast('Nothing changed there'); return false }
  knock(false, changes.length)
  toast(`Pasted ${changes.length.toLocaleString()} blocks`)
  return true
}

function cancelCorner(): void {
  anchor = null
  pinned = null
  placeBar.hidden = true
}

function commit(aim: Aim): void {
  if (aim.anchor && aim.target) lastSelection = [aim.anchor, aim.target]
  if (aim.wand === 'copy' && aim.anchor && aim.target) {
    doCopy(aim.anchor, aim.target, aim.dig)
    cancelCorner()
    return
  }
  if (aim.wand === 'paste') {
    if (aim.target) doPaste(aim.target)
    cancelCorner()
    return
  }
  const changes = proposal(aim)
  const done = edited(world.edit(changes))
  if (done) {
    knock(aim.dig, changes.length)
    if (changes.length > 1) toast(`${changes.length.toLocaleString()} blocks`)
  } else if (!changes.length && plan(world, aim).length) toast('You are standing there')
  else if (aim.anchor && aim.target && wand.id !== 'line' && !boxCells(aim.anchor, aim.target).length) toast('That is too big for one go')
  else if (aim.wand === 'paint' && aim.dig) toast('Paint only recolours')
  else if (aim.wand === 'grow') toast(aim.dig ? 'Point at a tree' : 'Trees need level ground')
  else if (aim.wand !== 'hand') toast('Nothing to change there')
  cancelCorner()
}

function setSpawnHere(): SpawnPoint {
  const cur = activeDim()
  const sp: SpawnPoint = {
    x: Math.round(body.position[0] * 100) / 100,
    y: Math.round(body.position[1] * 100) / 100,
    z: Math.round(body.position[2] * 100) / 100,
    yaw: Math.round(yaw * 1000) / 1000,
    pitch: Math.round(pitch * 1000) / 1000,
  }
  cur.spawn = sp
  if (online.net) { online.net.pending = true; online.saveSoon(0) }
  persistLocal = true
  keep()
  console.log('[worlds] spawn updated', { dim: cur.id, spawn: sp })
  return sp
}

function goToSpawn(): void {
  const sp = currentSpawn()
  body.position = [sp.x, sp.y, sp.z]
  body.velocity = [0, 0, 0]
  yaw = sp.yaw
  pitch = sp.pitch
  portalCooldown = 1.8
  syncChunks(true, body.position)
  freeBody()
  toast('Teleported to spawn')
}

function saveWarp(rawName: string): Warp | null {
  const name = cleanDimensionName(rawName)
  if (!name) return null
  const existing = warps.find((w) => w.name.toLowerCase() === name.toLowerCase())
  const warp: Warp = {
    id: existing?.id ?? crypto.randomUUID().slice(0, 12),
    name,
    dim: activeDimId,
    x: Math.round(body.position[0] * 100) / 100,
    y: Math.round(body.position[1] * 100) / 100,
    z: Math.round(body.position[2] * 100) / 100,
    yaw: Math.round(yaw * 1000) / 1000,
    pitch: Math.round(pitch * 1000) / 1000,
  }
  warps = [...warps.filter((w) => w.id !== warp.id), warp]
  if (online.net) { online.net.pending = true; online.saveSoon(0) }
  persistLocal = true
  keep()
  return warp
}

function goToWarp(warp: Warp): void {
  if (warp.dim !== activeDimId) switchDimension(warp.dim, true)
  body.position = [warp.x, warp.y, warp.z]
  body.velocity = [0, 0, 0]
  yaw = warp.yaw
  pitch = warp.pitch
  portalCooldown = 1.8
  syncChunks(true)
  freeBody()
  toast(`Warped to ${warp.name}`)
}

function deleteWarp(warp: Warp): void {
  warps = warps.filter((w) => w.id !== warp.id)
  if (online.net) { online.net.pending = true; online.saveSoon(0) }
  persistLocal = true
  keep()
}

function openPortalDialog(spot: Cell): void {
  pendingPortalSpot = spot
  $<HTMLInputElement>('#portal-label').value = ''
  const dest = $<HTMLSelectElement>('#portal-dest')
  const options = dimensions
    .filter((d) => d.id !== activeDimId)
    .map((d) => new Option(`${d.name} (${STYLE_LABELS[d.style]})`, d.id))
  dest.replaceChildren(...options, new Option('+ Create new side world…', '__new__'))
  const showNew = dest.value === '__new__'
  $('#portal-new').hidden = !showNew
  $<HTMLInputElement>('#portal-new-name').value = ''
  openDialog(portalDialog)
}
$('#portal-dest').addEventListener('change', ({ currentTarget }) => {
  $('#portal-new').hidden = (currentTarget as HTMLSelectElement).value !== '__new__'
})
$('#portal-cancel').addEventListener('click', () => { pendingPortalSpot = null; portalDialog.close() })
portalDialog.addEventListener('close', () => { pendingPortalSpot = null; uiClosedAt = performance.now(); canvas.focus({ preventScroll: true }); capture() })
$('#portal-form').addEventListener('submit', (event) => {
  event.preventDefault()
  if (!pendingPortalSpot) { portalDialog.close(); return }
  let toDim = $<HTMLSelectElement>('#portal-dest').value
  if (toDim === '__new__') {
    const rawName = cleanDimensionName($<HTMLInputElement>('#portal-new-name').value) || `World ${dimensions.length}`
    const style = $<HTMLSelectElement>('#portal-new-style').value as DimensionStyle
    const id = dimensionSlug(rawName, new Set(dimensions.map((d) => d.id)))
    dimensions = [...dimensions, { id, name: rawName, seed: randomSeed(), style, access: 'builders' }]
    toDim = id
  }
  const label = cleanDimensionName($<HTMLInputElement>('#portal-label').value)
  const [px, py, pz] = pendingPortalSpot
  const placed: Portal = { id: crypto.randomUUID().slice(0, 12), fromDim: activeDimId, x: px, y: py, z: pz, toDim, ...label ? { name: label } : {} }
  portals = [...portals.filter((p) => !(p.fromDim === activeDimId && p.x === px && p.y === py && p.z === pz)), placed]
  pendingPortalSpot = null
  if (online.net) { online.net.pending = true; online.saveSoon(0) }
  persistLocal = true
  keep()
  portalDialog.close()
  const destName = dimensions.find((d) => d.id === toDim)?.name ?? toDim
  toast(label ? `Portal "${label}" linked to ${destName}` : `Portal linked to ${destName}`)
})

function act(dig: boolean): void {
  if (!mayBuildHere()) { toast(online.me ? `Only looking here. Ask ${online.card?.owner} for build access.` : 'Only looking. Sign in to build.', 2600); return }
  const aim = aimAt(dig)
  if (wand.id === 'portal') {
    if (dig) {
      const hitPortal = (aim.hit && portalAtCell(portals, activeDimId, ...aim.hit.cell))
        ?? (aim.target && portalAtCell(portals, activeDimId, ...aim.target))
      if (!hitPortal) { toast('Point at a portal to remove it'); return }
      portals = portals.filter((p) => p.id !== hitPortal.id)
      if (online.net) { online.net.pending = true; online.saveSoon(0) }
      persistLocal = true
      keep()
      toast('Portal removed')
      return
    }
    if (!aim.target) { toast('Point at the ground to place a portal'); return }
    openPortalDialog(aim.target)
    return
  }
  if (wand.id === 'wand') {
    const picked = aim.hit?.cell ?? aim.target
    if (!picked) { toast('Point at a block to set a corner'); return }
    if (dig) pos1 = [...picked] as Cell
    else pos2 = [...picked] as Cell
    if (pos1 && pos2) {
      lastSelection = [pos1, pos2]
      const count = boxCells(pos1, pos2).length
      toast(`pos${dig ? 1 : 2} (${picked.join(', ')}) — ${count.toLocaleString()} blocks. Try /copy or /set`, 2800)
    } else {
      toast(`pos${dig ? 1 : 2} set (${picked.join(', ')}). ${dig ? 'Right click' : 'Left click'} for pos${dig ? 2 : 1}`, 2400)
    }
    return
  }
  if (!wand.corners) { commit(aim); return }
  if (!anchor) {
    if (!aim.target) { toast('Too far away'); return }
    anchor = { cell: aim.target, dig }
    toast(touch ? 'Now tap the other corner' : 'Now the other corner')
    return
  }
  if (anchor.dig !== dig) { cancelCorner(); toast('Let go'); return }
  if (!touch) { commit(aim); return }
  pinned = aim
  placeBar.hidden = false
  $('#place-yes').textContent = dig ? 'Dig' : 'Build'
}

$('#place-yes').addEventListener('click', () => { if (pinned) commit(pinned) })
$('#place-no').addEventListener('click', cancelCorner)

function copyBlock(): void {
  const { hit } = aimAt(true)
  if (hit) takeBlock(hit.block)
}

let ghostKey = ''
function showGhost(): Cell | null {
  if (!playing || !mayBuildHere()) { if (ghostKey) { renderer!.setGhost([], false); ghostKey = '' } return null }
  if (wand.id === 'wand') {
    const key = `wand:${pos1?.join() ?? ''}:${pos2?.join() ?? ''}`
    if (key !== ghostKey) {
      const cells: Change[] = pos1 && pos2
        ? boxCells(pos1, pos2).slice(0, 4000).map((c) => [...c, GLASS])
        : pos1 ? [[...pos1, GLASS]] : pos2 ? [[...pos2, GLASS]] : []
      renderer!.setGhost(cells, false)
      ghostKey = key
    }
    return aimAt(false).hit?.cell ?? null
  }
  const dig = anchor?.dig ?? (touch && digMode)
  const idle = touch && !anchor
  const aim = pinned ?? aimAt(dig)
  // A finger has no hovering, so before the first tap there is nothing to promise.
  const waiting = wand.corners && !anchor
  const key = idle || wand.id === 'hand' || wand.id === 'portal' || waiting || (wand.id === 'paste' && !clipboard) ? '' : [aim.wand, aim.dig, aim.block, aim.hit?.cell, aim.hit?.normal, aim.anchor, aim.target, changed, clipboardVersion, body.position.map(Math.floor)].join()
  if (key !== ghostKey) {
    const changes = key ? proposal(aim) : []
    renderer!.setGhost(changes, dig)
    ghostKey = key
    if (anchor && changes.length > 1) toast(`${changes.length.toLocaleString()} blocks`, 0)
  }
  if (idle) return null
  if (anchor) return anchor.cell
  return aim.hit?.cell ?? null
}

// --- The bar and the bag

let toastTimer = 0
function toast(text: string, stay = 1800): void {
  clearTimeout(toastTimer)
  if (toastLine.textContent !== text) toastLine.textContent = text
  toastTimer = window.setTimeout(() => { toastLine.textContent = '' }, stay || 1800)
}

const darker = (hex: string, by: number): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * by).toString(16).padStart(2, '0')).join('')}`
function picture(id: number): string {
  const { color, side = color, kind } = BLOCKS[id]!
  if (kind === 'plant') return `<svg class="cube" viewBox="0 0 40 40" aria-hidden="true">${id === 28 ? `<path d="M8 38 12 14l5 24 4-32 4 32 6-20 2 20z" fill="${color}"/>` : `<path d="M20 38V18M20 34q-8-1-10-8M20 32q8-1 10-7" stroke="#5d9a3a" stroke-width="3" fill="none"/><g fill="${color}" stroke="#0002"><circle cx="20" cy="8" r="6"/><circle cx="27" cy="14" r="6"/><circle cx="24" cy="21" r="6"/><circle cx="16" cy="21" r="6"/><circle cx="13" cy="14" r="6"/></g><circle cx="20" cy="15" r="4" fill="#3a2430"/>`}</svg>`
  const see = kind === 'glass' || kind === 'water' ? ' opacity=".8"' : ''
  return `<svg class="cube" viewBox="0 0 40 40" aria-hidden="true"${see}><path d="m20 2 17 9-17 9L3 11z" fill="${color}"/><path d="m3 11 17 9v18L3 29z" fill="${darker(side, 0.82)}"/><path d="m37 11-17 9v18l17-9z" fill="${darker(side, 0.62)}"/>${kind === 'glass' ? '<path d="m20 2 17 9v18l-17 9L3 29V11zM3 11l17 9 17-9M20 20v18" fill="none" stroke="#fff" stroke-width="2"/>' : ''}</svg>`
}

function button(label: string, html: string, pressed: boolean, press: () => void): HTMLButtonElement {
  const made = document.createElement('button')
  made.type = 'button'
  made.innerHTML = html
  made.setAttribute('aria-label', label)
  made.setAttribute('aria-pressed', String(pressed))
  made.addEventListener('click', press)
  return made
}

function drawBar(): void {
  $('#slots').replaceChildren(...slots.map((id, i) => button(BLOCKS[id]!.name, picture(id), i === slot, () => pickSlot(i))))
  $('#wand').textContent = wand.name
  $('#wand').setAttribute('aria-label', `Wand: ${wand.name}. Change`)
  $('#wands').replaceChildren(...WANDS.map((item) => button(item.name, `<strong>${item.name}</strong>${item.hint}`, item === wand, () => { pickWand(item); kit.close() })))
  $('#blocks').replaceChildren(...BLOCKS.flatMap(({ name }, id) => id ? [button(name, `${picture(id)}${name}`, id === slots[slot], () => { takeBlock(id); kit.close() })] : []))
}

function pickSlot(index: number): void {
  slot = index
  toast(BLOCKS[slots[slot]!]!.name)
  drawBar()
}

function takeBlock(id: number): void {
  const held = slots.indexOf(id)
  if (held >= 0 && getComputedStyle($('#slots').children[held]!).display !== 'none') slot = held
  else slots[slot] = id
  toast(BLOCKS[id]!.name)
  drawBar()
}

function pickWand(next: typeof wand): void {
  wand = next
  cancelCorner()
  toast(`${wand.name}: ${wand.hint.toLowerCase()}`, 2600)
  drawBar()
}

function setDig(value: boolean): void {
  digMode = value
  cancelCorner()
  for (const item of document.querySelectorAll<HTMLElement>('[data-dig]')) item.setAttribute('aria-pressed', String((item.dataset.dig === '1') === value))
}
for (const item of document.querySelectorAll<HTMLElement>('[data-dig]')) item.addEventListener('click', () => setDig(item.dataset.dig === '1'))

function setFlying(value: boolean): void {
  body.flying = value
  if (value && body.grounded) body.velocity[1] = 5
}

function setHour(next: Hour, now = false): void {
  hour = next
  skyFrom = sky
  skyAt = now ? 1 : 0
  if (now) sky = SKIES[next]
}
function nextHour(): void {
  setHour(HOURS[(HOURS.indexOf(hour) + 1) % HOURS.length]!, calm.matches)
  writeUrl(false)
  if (playing) toast(hour[0]!.toUpperCase() + hour.slice(1))
}

const undo = (): void => { cancelCorner(); if (!mayBuildHere() || !edited(world.undo())) toast('Nothing to undo') }
const redo = (): void => { cancelCorner(); if (!mayBuildHere() || !edited(world.redo())) toast('Nothing to redo') }

// --- Playing and pausing

const held = new Set<string>()
const thumb = { x: 0, y: 0 }
let button0: { dig: boolean; next: number } | null = null

function letGo(): void {
  held.clear()
  drag = null
  button0 = null
  thumb.x = thumb.y = 0
  stick.firstElementChild!.removeAttribute('style')
}

/** Browsers may refuse to capture the mouse; dragging then looks and clicking still builds. */
function capture(): void {
  if (touch || !playing || uiOpen()) return
  const refused = (): void => {
    console.warn('[worlds] pointer lock refused; staying in free-cursor mode')
    if (playing) page.dataset.free = ''
  }
  try {
    console.log('[worlds] requesting pointer lock')
    const asked = canvas.requestPointerLock() as Promise<void> | undefined
    asked?.catch(refused)
  } catch { refused() }
}

function play(): void {
  if (!renderer || gate) return
  if (!applyStartForm()) return
  persistLocal = true
  keep()
  clearInterval(autosaveTimer)
  autosaveTimer = window.setInterval(autosave, AUTOSAVE_MS)
  playing = true
  online.setPlaying(true)
  page.dataset.mode = 'play'
  syncChunks(true, body.position)
  freeBody()
  canvas.focus({ preventScroll: true })
  capture()
}

function openPauseMenu(): void {
  if (!playing) return
  if (pauseDialog.open) return
  pauseDialog.returnValue = ''
  keep()
  openDialog(pauseDialog)
}

function exitToTitle(): void {
  if (!playing) return
  if (screenshotMode) setScreenshotMode(false)
  hasSavedPose = true
  playing = false
  clearInterval(autosaveTimer)
  autosaveTimer = 0
  if (pauseDialog.open) pauseDialog.close()
  if (chatOpen) closeChat()
  online.setPlaying(false)
  page.dataset.mode = 'title'
  letGo()
  cancelCorner()
  if (document.pointerLockElement) document.exitPointerLock()
  keep()
  if (!hasAccount()) syncChunks(true, titleFocus())
  $('#play').focus({ preventScroll: true })
}

function pause(): void { exitToTitle() }

function openDialog(dialog: HTMLDialogElement): void {
  letGo()
  if (document.pointerLockElement) document.exitPointerLock()
  ask(dialog)
}
kit.addEventListener('close', () => { uiClosedAt = performance.now(); canvas.focus({ preventScroll: true }); capture() })
pauseDialog.addEventListener('close', () => {
  uiClosedAt = performance.now()
  if (playing && !uiOpen() && pauseDialog.returnValue !== 'nav') {
    canvas.focus({ preventScroll: true })
    capture()
  }
})
function setScreenshotMode(active: boolean): void {
  screenshotMode = active
  screenshotBack.hidden = !active
  page.toggleAttribute('data-screenshot', active)
  if (active) {
    letGo()
    cancelCorner()
    if (document.pointerLockElement) document.exitPointerLock()
    page.dataset.free = ''
  }
}

$('#resume-game').addEventListener('click', () => {
  pauseDialog.returnValue = 'resume'
  pauseDialog.close()
  if (playing && !uiOpen()) { canvas.focus({ preventScroll: true }); capture() }
})
$('#pause-share').addEventListener('click', () => {
  pauseDialog.returnValue = 'nav'
  pauseDialog.close()
  void openShareDialog()
})
$('#pause-screenshot').addEventListener('click', () => {
  pauseDialog.returnValue = 'nav'
  pauseDialog.close()
  setScreenshotMode(true)
})
screenshotBack.addEventListener('click', () => {
  setScreenshotMode(false)
  openPauseMenu()
})
$('#pause-worlds').addEventListener('click', () => { pauseDialog.returnValue = 'nav'; pauseDialog.close(); setPanel('worlds') })
$('#pause-multiverse').addEventListener('click', () => { pauseDialog.returnValue = 'nav'; pauseDialog.close(); setPanel('multiverse') })
$('#pause-wands').addEventListener('click', () => { pauseDialog.returnValue = 'nav'; pauseDialog.close(); openDialog(kit) })
$('#pause-guard').addEventListener('click', async () => {
  pauseDialog.returnValue = 'nav'
  pauseDialog.close()
  if (online.status !== 'ready') await signIn()
  if (online.status !== 'ready') return
  if (!online.card && (online.net || changed)) await online.save()
  if (online.card && online.mayManage) setPanel('invite')
  else setPanel('worlds')
})
$('#pause-title-exit').addEventListener('click', exitToTitle)
$('#help').addEventListener('close', () => {
  uiClosedAt = performance.now()
  if (playing && !uiOpen()) { canvas.focus({ preventScroll: true }); capture() }
})
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) {
    cursor = null
    drag = null
    delete page.dataset.free
    console.log('[worlds] pointer locked')
  } else if (playing && !uiOpen() && page.dataset.free === undefined && performance.now() - uiClosedAt > 600) {
    console.log('[worlds] pointer unlocked; opening game menu')
    openPauseMenu()
  } else {
    console.log('[worlds] pointer unlocked', { playing, uiOpen: uiOpen(), free: page.dataset.free !== undefined })
  }
})
document.addEventListener('pointerlockerror', () => {
  console.warn('[worlds] pointerlockerror; staying in free-cursor mode')
  if (playing && !uiOpen()) page.dataset.free = ''
})
addEventListener('blur', letGo)

$('#play').addEventListener('click', play)
$('#pause').addEventListener('click', pause)
$('#hour').addEventListener('click', nextHour)
undoButton.addEventListener('click', undo)
redoButton.addEventListener('click', redo)
for (const id of ['#wand', '#bag']) $(id).addEventListener('click', () => openDialog(kit))
$('#fly').addEventListener('click', () => setFlying(!body.flying))
$('#shuffle').addEventListener('click', () => {
  const name = store.pickWorldName(knownListings())
  enter({ name, seed: store.seedFromName(name), push: true })
})
function applyStartForm(push = true): boolean {
  const rawName = cleanName(startNameInput.value)
  if (!rawName) {
    startNameInput.value = title
    setStartError('')
    return true
  }
  const sameName = store.worldNameKey(rawName) === store.worldNameKey(title)
  const rawSeed = seedEdited || sameName ? seedInput.value.trim() : ''
  // Accept any seed string: keep exact uint32 integers as-is, hash anything else.
  const asNum = /^\d+$/.test(rawSeed) ? Number(rawSeed) : NaN
  const overworldSeed = dimensions[0]?.seed ?? world.seed
  const targetSeed = rawSeed === '' ? store.seedFromName(rawName) : validSeed(asNum) ? asNum : store.seedFromName(rawSeed)
  if (!sameName && store.isNameTaken(rawName, knownListings(), { seed: overworldSeed, slot: slot0 })) {
    setStartError(`You already have a world named "${rawName}". Pick another name or open it in My worlds.`)
    return false
  }
  setStartError('')
  if (sameName && targetSeed === overworldSeed) {
    if (rawName !== title) {
      title = rawName
      nameInput.value = title
      writeUrl(false)
      if (persistLocal || changed || online.net) keep()
    }
    return true
  }
  const prevSeed = overworldSeed, prevSlot = slot0
  const replaceEmpty = sameName && !changed && !online.net && targetSeed !== prevSeed && dimensions.length <= 1
  const taken = knownListings().some((item) => !item.retired && item.seed === targetSeed && !item.slot)
  if (replaceEmpty) {
    persistLocal = false
    if (storage) store.forget(storage, prevSeed, prevSlot)
  }
  enter({ name: rawName, seed: targetSeed, slot: taken ? crypto.randomUUID().slice(0, 8) : '', push })
  persistLocal = true
  keep()
  return true
}
startNameInput.addEventListener('input', () => setStartError(''))
startNameInput.addEventListener('change', () => { applyStartForm(true) })
seedInput.addEventListener('input', () => { seedEdited = true; setStartError('') })
seedInput.addEventListener('change', () => { seedEdited = true; applyStartForm(true) })
$('#seed-form').addEventListener('submit', (event) => { event.preventDefault(); applyStartForm(true) })
addEventListener('popstate', () => {
  const gid = invitedTo(), wanted = fromUrl(), time = hourInUrl(), dim = dimFromUrl()
  if (gid) { if (gid !== online.net?.gid) void answerInvite(gid) }
  else if (wanted && (online.net || wanted.seed !== (dimensions[0]?.seed ?? world.seed) || wanted.slot !== slot0 || wanted.name !== title)) enter(wanted)
  else if (dim !== activeDimId && dimensions.some((d) => d.id === dim)) switchDimension(dim, false)
  if (time && time !== hour) setHour(time)
  syncPanel()
})

// --- Keyboard and mouse

let lastSpace = -1
addEventListener('keydown', (event) => {
  if (chatOpen && event.code === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeChat()
    return
  }
  if (event.code === 'Escape' && screenshotMode) { event.preventDefault(); setScreenshotMode(false); openPauseMenu(); return }
  if (!playing || uiOpen()) return
  if (touch) { touch = false; delete page.dataset.touch }
  const { code } = event
  const command = event.ctrlKey || event.metaKey
  if (command && code === 'KeyZ') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
  if (command || event.altKey) return
  const onButton = document.activeElement instanceof HTMLButtonElement
  const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLSelectElement
  if (typing) return
  if (onButton && (code === 'Enter' || code === 'Space')) return
  if (/^(Space|Arrow|Enter|Backspace)/.test(code)) event.preventDefault()
  held.add(code)
  if (screenshotMode) {
    if (code === 'KeyF') setFlying(!body.flying)
    return
  }
  if (code.startsWith('Digit') && code !== 'Digit0') pickSlot(Number(code.slice(5)) - 1)
  if (event.repeat && code !== 'KeyZ' && code !== 'KeyY') return
  if (code === 'Space') {
    if (clock - lastSpace < 0.3) { setFlying(!body.flying); lastSpace = -1 } else lastSpace = clock
  } else if (code === 'KeyF') setFlying(!body.flying)
  else if (code === 'KeyE') openDialog(kit)
  else if (code === 'KeyQ') pickWand(WANDS[(WANDS.indexOf(wand) + 1) % WANDS.length]!)
  else if (code === 'KeyT') nextHour()
  else if (code === 'KeyM') setPanel('chat')
  else if (code === 'Slash') { event.preventDefault(); setPanel('chat'); chatInput.value = '/'; chatInput.focus() }
  else if (code === 'KeyZ') undo()
  else if (code === 'KeyY') redo()
  else if (code === 'Enter') { cursor = null; act(false) }
  else if (code === 'Backspace') { cursor = null; act(true) }
  else if (code === 'Escape') {
    event.preventDefault()
    if (screenshotMode) { setScreenshotMode(false); openPauseMenu() }
    else if (anchor) cancelCorner()
    else openPauseMenu()
  }
})
addEventListener('keyup', ({ code }) => held.delete(code))
canvas.addEventListener('wheel', (event) => {
  if (!playing || uiOpen() || screenshotMode || Math.abs(event.deltaY) < 4) return
  event.preventDefault()
  if (clock - lastWheel < 0.06) return
  lastWheel = clock
  pickSlot((slot + (event.deltaY > 0 ? 1 : slots.length - 1)) % slots.length)
}, { passive: false })
let lastWheel = 0
canvas.addEventListener('contextmenu', (event) => event.preventDefault())

function turn(dx: number, dy: number, speed: number): void {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
  yaw -= dx * speed
  pitch = Math.max(-1.55, Math.min(1.55, pitch - dy * speed))
}

/** The one finger or button that is looking around. */
let drag: { id: number; x: number; y: number; far: number; dig: boolean } | null = null
const pointAt = ({ clientX, clientY }: PointerEvent): void => { cursor = [clientX / canvas.clientWidth * 2 - 1, 1 - clientY / canvas.clientHeight * 2] }

canvas.addEventListener('pointerdown', (event) => {
  if (!playing || uiOpen()) return
  const fingers = event.pointerType === 'touch'
  if (fingers !== touch) { touch = fingers; page.toggleAttribute('data-touch', touch); cancelCorner() }
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
  if (event.button === 1) { event.preventDefault(); if (!screenshotMode) { if (!document.pointerLockElement) pointAt(event); copyBlock() } return }
  if (document.pointerLockElement) {
    const dig = event.button === 0 && !event.ctrlKey
    act(dig)
    if (wand.id === 'hand') button0 = { dig, next: clock + 0.32 }
    return
  }
  if (drag) return
  try { canvas.setPointerCapture(event.pointerId) } catch { /* Synthetic or cancelled pointer. */ }
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, far: 0, dig: touch ? digMode : event.button === 0 && !event.ctrlKey }
})
canvas.addEventListener('pointermove', (event) => {
  if (!playing || uiOpen()) return
  // A captured mouse sometimes reports one absurd jump; drop it.
  if (document.pointerLockElement) {
    if (Number.isFinite(event.movementX) && Number.isFinite(event.movementY) && Math.abs(event.movementX) + Math.abs(event.movementY) < 500) {
      turn(event.movementX, event.movementY, 0.0022)
    }
    return
  }
  if (event.pointerType === 'mouse') pointAt(event)
  if (drag?.id !== event.pointerId) return
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y
  drag.far += Math.abs(dx) + Math.abs(dy)
  drag.x = event.clientX
  drag.y = event.clientY
  if (drag.far > 8) turn(dx, dy, touch ? -0.0052 : -0.004)
})
canvas.addEventListener('pointerup', (event) => {
  button0 = null
  if (drag?.id !== event.pointerId) return
  const tapped = drag.far <= 8, { dig } = drag
  drag = null
  if (!tapped || !playing || uiOpen()) return
  pointAt(event)
  if (screenshotMode) return
  act(dig)
  if (!touch && !document.pointerLockElement) capture()
})
canvas.addEventListener('pointercancel', () => { drag = null; button0 = null })
canvas.addEventListener('lostpointercapture', (event) => { if (drag?.id === event.pointerId) drag = null })

stick.addEventListener('pointerdown', (event) => { try { stick.setPointerCapture(event.pointerId) } catch {} push(event) })
stick.addEventListener('pointermove', (event) => { if (stick.hasPointerCapture(event.pointerId)) push(event) })
for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) stick.addEventListener(kind, () => { thumb.x = thumb.y = 0; stick.firstElementChild!.removeAttribute('style') })
function push(event: PointerEvent): void {
  const { left, top, width } = stick.getBoundingClientRect()
  const x = (event.clientX - left) / width * 2 - 1, y = (event.clientY - top) / width * 2 - 1
  const by = 1 / Math.max(1, Math.hypot(x, y))
  thumb.x = x * by
  thumb.y = y * by
  ;(stick.firstElementChild as HTMLElement).style.transform = `translate(${thumb.x * 36}px, ${thumb.y * 36}px)`
}
for (const [id, code] of [['#rise', 'Space'], ['#sink', 'KeyC']] as const) {
  $(id).addEventListener('pointerdown', () => held.add(code))
  for (const kind of ['pointerup', 'pointercancel', 'pointerleave'] as const) $(id).addEventListener(kind, () => held.delete(code))
}

// --- Files

const fileName = (kind: string): string => `web10-worlds-${world.seed}.${kind}`
function download(blob: Blob, name: string): void {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

interface Shelved {
  name: string; about: string; href: string; here: boolean; retired?: boolean; go(): void
  remove: { ask: string; note: string; yes: string; run(): Promise<void> }
}
let shelf = 0
async function fillShelf(): Promise<void> {
  const turn = shelf += 1
  keep()
  const local = (storage ? store.list(storage) : []).filter(({ account }) => !account || !online.account || account === online.account)
  const show = (cards: Card[]): void => {
    if (turn !== shelf) return // A slower, older answer would bring back what was just deleted.
    const byGroup = new Map(cards.map((card) => [card.gid, card]))
    const count = (n: number): string => `${n.toLocaleString()} ${n === 1 ? 'block' : 'blocks'}`
    const members = (card: Card): string => {
      const total = card.mods.length + card.builders.length + 1
      return `${total} ${total === 1 ? 'member' : 'members'}`
    }
    const drop = (item: store.Listing | undefined, known: Card | null) => async (): Promise<void> => {
      if (item?.retired && item.legacyKey && storage) {
        store.forgetLegacy(storage, item.legacyKey)
        await fillShelf()
        return
      }
      // Deleting only this browser's copy would bring the world back from web10.
      if (item?.gid && online.status !== 'ready') { fileStatus.textContent = 'This world is on web10. Sign in to delete it.'; return }
      const card = known ?? (item?.gid ? await online.realm.card(item.gid) : null)
      const here = item ? item.seed === world.seed && item.slot === slot0 : card?.gid === online.net?.gid
      if (card) await online.realm.leave(card)
      if (here) { changed = 0; persistLocal = false; world = new World(world.seed); online.enter(null, null); slot0 = item?.slot ?? slot0 }
      if (item && storage) store.forget(storage, item.seed, item.slot)
      if (here) {
        const nextName = store.pickWorldName(knownListings())
        enter({ name: nextName, seed: store.seedFromName(nextName), push: true })
      }
      await fillShelf()
    }
    const removal = (name: string, owner: string, mine: boolean, run: () => Promise<void>): Shelved['remove'] => !mine
      ? { ask: `Leave ${name}?`, note: `It stays with ${owner}. They can add you again.`, yes: 'Leave', run }
      : { ask: `Delete ${name}?`, note: owner ? 'It goes from web10 and for everyone you invited. This cannot be undone.' : 'This cannot be undone.', yes: 'Delete', run }
    const rows: Shelved[] = [
      ...local.map((item) => {
        if (item.retired) {
          return {
            name: item.name,
            about: 'Retired (version 1)',
            href: '',
            here: false,
            retired: true,
            go: () => undefined,
            remove: { ask: `Delete ${item.name}?`, note: 'This version 1 save is retired and cannot be opened.', yes: 'Delete', run: drop(item, null) },
          }
        }
        const card = item.gid ? byGroup.get(item.gid) ?? null : null
        if (item.gid) byGroup.delete(item.gid)
        const name = card?.name ?? (item.name || nameFor(item.seed)), owner = item.gid ? ownerOf(item.gid) : ''
        const mine = !owner || owner === online.me?.username || !!item.account?.endsWith(`/${owner}`)
        const detail = card ? `${count(item.blocks)} · ${members(card)} · ${mine ? 'on web10' : `by ${owner}`}`
          : `${count(item.blocks)} · seed ${item.seed} · ${mine ? item.gid ? 'on web10' : 'in this browser' : `by ${owner}`}`
        const explicitSeed = item.seed !== store.seedFromName(name)
        return {
          name,
          about: detail,
          href: item.gid ? `?join=${joinCode(item.gid)}` : `?world=${encodeURIComponent(name)}${explicitSeed ? `&seed=${item.seed}` : ''}${item.slot && `&save=${item.slot}`}`,
          here: item.seed === world.seed && item.slot === slot0,
          go: () => enter({ seed: item.seed, slot: item.slot, push: true, ...card ? { card } : {} }),
          remove: removal(name, owner, mine, drop(item, card)),
        }
      }),
      ...[...byGroup.values()].map((card) => ({
        name: card.name,
        about: `${count(card.blocks)} · ${members(card)} · ${card.owner === online.me?.username ? 'on web10' : `by ${card.owner}${canBuild(card, online.me?.username) ? ', you can build' : ''}`}`,
        href: `?join=${joinCode(card.gid)}`,
        here: false,
        go: () => enterCard(card, true),
        remove: removal(card.name, card.owner, card.owner === online.me?.username, drop(undefined, card)),
      })),
    ]
    $('#shelf-wrap').hidden = !rows.length
    $('#worlds').replaceChildren(...rows.map(({ name, about, href, here, retired, go, remove }) => {
      const item = document.createElement('li'), note = document.createElement('span')
      note.textContent = about
      if (retired) {
        const label = document.createElement('div')
        label.className = 'retired'
        label.append(name, note)
        item.append(label, button(remove.yes + ' ' + name, '&times;', false, () => {
          $('#delete-title').textContent = remove.ask
          $('#delete-note').textContent = remove.note
          $('#delete-yes').textContent = remove.yes
          deleteDialog.onclose = () => { if (deleteDialog.returnValue === 'delete') void remove.run().catch((error) => { console.warn('[worlds] delete failed', error); fileStatus.textContent = 'That did not work. Try again in a moment.' }) }
          ask(deleteDialog)
        }))
        return item
      }
      const link = document.createElement('a')
      link.href = href
      if (here) link.setAttribute('aria-current', 'true')
      link.append(name, note)
      link.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        menu.close()
        if (!here) go()
      })
      item.append(link, button(remove.yes + ' ' + name, '&times;', false, () => {
        $('#delete-title').textContent = remove.ask
        $('#delete-note').textContent = remove.note
        $('#delete-yes').textContent = remove.yes
        deleteDialog.onclose = () => { if (deleteDialog.returnValue === 'delete') void remove.run().catch((error) => { console.warn('[worlds] delete failed', error); fileStatus.textContent = 'That did not work. Try again in a moment.' }) }
        ask(deleteDialog)
      }))
      return item
    }))
  }
  show([])
  if (online.status === 'ready') await online.realm.list().then(show, (error) => { console.warn('[worlds] list failed', error); fileStatus.textContent = 'Could not load your worlds from web10.' })
}

function openChat(): void {
  chatOpen = true
  letGo()
  if (document.pointerLockElement) document.exitPointerLock()
  page.setAttribute('data-chat', '')
  chatBar.hidden = false
  chatList.hidden = false
  chatForm.hidden = false
  chatStatus.hidden = false
  chatStatus.textContent = ''
  unread = 0
  renderChatBadge()
  renderChat()
  chatInput.focus()
}

function closeChat(resumeLook = true): void {
  if (!chatOpen) return
  chatOpen = false
  uiClosedAt = performance.now()
  page.removeAttribute('data-chat')
  chatBar.hidden = true
  chatList.hidden = true
  chatForm.hidden = true
  chatStatus.hidden = true
  chatStatus.textContent = ''
  if (new URLSearchParams(location.search).get('panel') === 'chat') setPanel(null)
  if (playing && resumeLook && !uiOpen()) {
    console.log('[worlds] closing chat; re-locking pointer')
    canvas.focus({ preventScroll: true })
    capture()
  }
}

/** The open panel is part of the address, so back closes it and a refresh keeps it. */
function setPanel(panel: 'worlds' | 'multiverse' | 'explore' | 'invite' | 'chat' | null): void {
  const url = new URL(location.href)
  if (panel) url.searchParams.set('panel', panel)
  else url.searchParams.delete('panel')
  if (url.href !== location.href) history[panel ? 'pushState' : 'replaceState'](null, '', url)
  syncPanel()
}
function showMenuTab(tab: 'worlds' | 'multiverse' | 'explore'): void {
  $('#worlds-pane').hidden = tab !== 'worlds'
  $('#realms-pane').hidden = tab !== 'multiverse'
  $('#explore-pane').hidden = tab !== 'explore'
  $('#tab-worlds').setAttribute('aria-selected', String(tab === 'worlds'))
  $('#tab-realms').setAttribute('aria-selected', String(tab === 'multiverse'))
  $('#tab-explore').setAttribute('aria-selected', String(tab === 'explore'))
  $('#menu-title').textContent = tab === 'worlds' ? 'My worlds' : tab === 'multiverse' ? 'Side worlds' : 'Explore'
  if (tab === 'worlds') void fillShelf()
  if (tab === 'multiverse') fillRealms()
  if (tab === 'explore') void fillExplore()
}
function syncPanel(): void {
  const panel = new URLSearchParams(location.search).get('panel')
  const tab = panel === 'worlds' || panel === 'explore' ? panel : panel === 'multiverse' || panel === 'realms' ? 'multiverse' : null
  const openingInvite = panel === 'invite' && !inviteDialog.open && Boolean(online.me && online.mayManage)
  if (!tab && menu.open) menu.close()
  if (panel !== 'invite' && inviteDialog.open) inviteDialog.close()
  if (panel !== 'chat' && chatOpen) closeChat(!tab && !openingInvite)
  if (tab) {
    if (!menu.open) { fileStatus.textContent = ''; openDialog(menu) }
    showMenuTab(tab)
  }
  if (openingInvite) { openDialog(inviteDialog); void fillPeople(); void loadInviteSuggestions() }
  if (panel === 'chat' && !chatOpen) openChat()
}
$('#menu-open').addEventListener('click', () => { void online.load().catch(() => undefined); setPanel('worlds') })
$('#tab-worlds').addEventListener('click', () => setPanel('worlds'))
$('#tab-realms').addEventListener('click', () => setPanel('multiverse'))
$('#tab-explore').addEventListener('click', () => setPanel('explore'))
menu.addEventListener('close', () => {
  uiClosedAt = performance.now()
  const panel = new URLSearchParams(location.search).get('panel')
  if (panel === 'worlds' || panel === 'multiverse' || panel === 'realms' || panel === 'explore') setPanel(null)
  if (playing && !uiOpen()) { canvas.focus({ preventScroll: true }); capture() }
})
inviteDialog.addEventListener('close', () => {
  uiClosedAt = performance.now()
  if (new URLSearchParams(location.search).get('panel') === 'invite') setPanel(null)
  if (playing && !uiOpen()) { canvas.focus({ preventScroll: true }); capture() }
})
$('#chat-open').addEventListener('click', () => setPanel(chatOpen ? null : 'chat'))
$('#chat-close').addEventListener('click', () => closeChat())

function fillRealms(): void {
  const isOwner = !online.net || (online.card ? online.me?.username === online.card.owner : true)
  $('#realms-list').replaceChildren(...dimensions.map((dim) => {
    const li = document.createElement('li')
    if (dim.id === activeDimId) li.setAttribute('aria-current', 'true')
    const meta = document.createElement('div')
    meta.className = 'realm-meta'
    const strong = document.createElement('strong')
    strong.textContent = dim.name
    const small = document.createElement('small')
    small.textContent = `${STYLE_LABELS[dim.style]} · seed ${dim.seed}${dim.spawn ? ` · spawn ${Math.round(dim.spawn.x)}, ${Math.round(dim.spawn.y)}, ${Math.round(dim.spawn.z)}` : ''}`
    meta.append(strong, small)
    const accessSel = document.createElement('select')
    accessSel.className = 'line'
    accessSel.setAttribute('aria-label', `Who can edit ${dim.name}`)
    accessSel.disabled = !isOwner
    for (const level of DIMENSION_ACCESS_LEVELS) accessSel.append(new Option(ACCESS_LABELS[level], level))
    accessSel.value = dim.access
    accessSel.addEventListener('change', () => {
      dim.access = accessSel.value as DimensionAccess
      if (online.net) { online.net.pending = true; online.saveSoon(0) }
      persistLocal = true
      keep()
      refresh()
    })
    const enterBtn = document.createElement('button')
    enterBtn.type = 'button'
    enterBtn.className = 'btn ghost'
    enterBtn.textContent = dim.id === activeDimId ? 'Here' : 'Enter'
    enterBtn.disabled = dim.id === activeDimId
    enterBtn.addEventListener('click', () => { menu.close(); switchDimension(dim.id, true) })
    li.append(meta, accessSel, enterBtn)
    return li
  }))
  $('#realm-form').hidden = !isOwner
  $('#warps-list').replaceChildren(...warps.map((warp) => {
    const li = document.createElement('li')
    const dimName = dimensions.find((d) => d.id === warp.dim)?.name ?? warp.dim
    const meta = document.createElement('div')
    meta.className = 'portal-meta'
    const strong = document.createElement('strong')
    strong.textContent = warp.name
    const small = document.createElement('small')
    small.textContent = `${dimName} · ${Math.round(warp.x)}, ${Math.round(warp.y)}, ${Math.round(warp.z)}`
    meta.append(strong, small)
    const go = document.createElement('button')
    go.type = 'button'
    go.className = 'btn ghost'
    go.textContent = 'Go'
    go.addEventListener('click', () => { menu.close(); goToWarp(warp) })
    li.append(meta, go)
    if (isOwner || mayBuildHere()) {
      const del = button(`Delete warp ${warp.name}`, '&times;', false, () => {
        deleteWarp(warp)
        fillRealms()
      })
      del.className = 'btn ghost'
      li.append(del)
    }
    return li
  }))
  $('#warp-form').hidden = !(isOwner || mayBuildHere())
  $('#portals-head').hidden = !portals.length
  $('#portals-list').replaceChildren(...portals.map((portal) => {
    const li = document.createElement('li')
    const fromName = dimensions.find((d) => d.id === portal.fromDim)?.name ?? portal.fromDim
    const toName = dimensions.find((d) => d.id === portal.toDim)?.name ?? portal.toDim
    const meta = document.createElement('div')
    meta.className = 'portal-meta'
    const strong = document.createElement('strong')
    strong.textContent = portal.name ? `${portal.name} (${fromName} → ${toName})` : `${fromName} → ${toName}`
    const small = document.createElement('small')
    small.textContent = `${portal.x}, ${portal.y}, ${portal.z}`
    meta.append(strong, small)
    const go = document.createElement('button')
    go.type = 'button'
    go.className = 'btn ghost'
    go.textContent = 'Go'
    go.addEventListener('click', () => { menu.close(); switchDimension(portal.toDim, true) })
    li.append(meta, go)
    if (mayBuildHere()) {
      const del = button(`Remove portal to ${toName}`, '&times;', false, () => {
        portals = portals.filter((p) => p.id !== portal.id)
        if (online.net) { online.net.pending = true; online.saveSoon(0) }
        persistLocal = true
        keep()
        fillRealms()
      })
      del.className = 'btn ghost'
      li.append(del)
    }
    return li
  }))
}

$('#realm-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const nameInputEl = $<HTMLInputElement>('#realm-name')
  const rawName = cleanDimensionName(nameInputEl.value)
  if (!rawName) return
  const style = $<HTMLSelectElement>('#realm-style').value as DimensionStyle
  const access = $<HTMLSelectElement>('#realm-access').value as DimensionAccess
  const id = dimensionSlug(rawName, new Set(dimensions.map((d) => d.id)))
  dimensions = [...dimensions, { id, name: rawName, seed: randomSeed(), style, access }]
  nameInputEl.value = ''
  if (online.net) { online.net.pending = true; online.saveSoon(0) }
  persistLocal = true
  keep()
  fillRealms()
  toast(`Created ${rawName}`)
})

$('#warp-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const input = $<HTMLInputElement>('#warp-name')
  const saved = saveWarp(input.value)
  if (!saved) return
  input.value = ''
  fillRealms()
  toast(`Saved warp ${saved.name}`)
})

let exploreTurn = 0
async function fillExplore(): Promise<void> {
  const turn = exploreTurn += 1
  const statusEl = $('#explore-status')
  const listEl = $('#explore-list')
  statusEl.textContent = 'Loading public worlds…'
  listEl.replaceChildren()
  try {
    const cards = await online.realm.explore()
    if (turn !== exploreTurn) return
    if (!cards.length) {
      statusEl.textContent = 'No public worlds listed yet. Publish yours from Permissions & invite.'
      return
    }
    statusEl.textContent = `${cards.length} public ${cards.length === 1 ? 'world' : 'worlds'}.`
    listEl.replaceChildren(...cards.map((card) => {
      const li = document.createElement('li')
      const link = document.createElement('a')
      link.href = `?join=${joinCode(card.gid)}`
      const note = document.createElement('span')
      const members = card.mods.length + card.builders.length + 1
      note.textContent = `${card.blocks.toLocaleString()} ${card.blocks === 1 ? 'block' : 'blocks'} · ${members} ${members === 1 ? 'member' : 'members'} · by ${card.owner}${card.publicBuild ? ' · open build' : ''}`
      link.append(card.name, note)
      link.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        menu.close()
        enterCard(card, true)
      })
      li.append(link)
      return li
    }))
  } catch (error) {
    if (turn !== exploreTurn) return
    console.warn('[worlds] explore failed', error)
    statusEl.textContent = 'Could not load public worlds right now.'
  }
}

function renderChatBadge(): void {
  chatBadge.hidden = unread <= 0
  chatBadge.textContent = unread > 9 ? '9+' : String(unread)
}

function makeChatLine(msg: ChatMessage, withTime: boolean): HTMLLIElement {
  const li = document.createElement('li')
  const who = document.createElement('span')
  who.className = 'chat-name'
  who.style.color = chatColor(msg.author)
  who.textContent = `<${msg.author}>`
  li.append(who, msg.text)
  if (withTime) {
    const time = document.createElement('span')
    time.className = 'chat-time'
    time.textContent = formatChatTime(msg.at)
    li.append(time)
  }
  return li
}

function renderChatFeed(): void {
  chatFeed.replaceChildren(...feedItems.map((msg) => makeChatLine(msg, false)))
}

function pushSysLines(lines: readonly string[]): void {
  const now = Date.now()
  for (const text of lines) sysLines.push({ text, at: now })
  if (sysLines.length > 40) sysLines = sysLines.slice(sysLines.length - 40)
  renderChat()
}

function findDimension(target: string): DimensionSpec | null {
  const q = target.trim().toLowerCase()
  return dimensions.find((d) => d.id.toLowerCase() === q || d.name.toLowerCase() === q)
    ?? dimensions.find((d) => d.name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q))
    ?? null
}

function runChatCommand(raw: string): boolean {
  const cmd = parseCommand(raw)
  if (!cmd) return false
  const isOwner = !online.net || (online.card ? online.me?.username === online.card.owner : true)
  switch (cmd.kind) {
    case 'help':
      pushSysLines(HELP_LINES)
      break
    case 'mv-list':
      pushSysLines([
        'Side worlds:',
        ...dimensions.map((d) => `• ${d.name} (${d.id}) — ${STYLE_LABELS[d.style]}, ${ACCESS_LABELS[d.access]}${d.id === activeDimId ? ' [here]' : ''}`),
      ])
      break
    case 'mv-create': {
      if (!isOwner) { pushSysLines(['Only the world owner can create side worlds.']); break }
      const id = dimensionSlug(cmd.name, new Set(dimensions.map((d) => d.id)))
      const seed = randomSeed()
      dimensions = [...dimensions, { id, name: cmd.name, seed, style: cmd.style, access: cmd.access }]
      if (online.net) { online.net.pending = true; online.saveSoon(0) }
      persistLocal = true
      keep()
      pushSysLines([`Created ${cmd.name} (${id}) — ${STYLE_LABELS[cmd.style]}, seed ${seed}, ${ACCESS_LABELS[cmd.access]}. Use /side tp ${id} to enter.`])
      break
    }
    case 'mv-tp': {
      const dest = findDimension(cmd.target)
      if (!dest) { pushSysLines([`No side world matching "${cmd.target}". Try /side list.`]); break }
      switchDimension(dest.id, true)
      closeChat()
      break
    }
    case 'mv-portal': {
      if (!mayBuildHere()) { pushSysLines(['You do not have build permission in this world.']); break }
      const dest = findDimension(cmd.target)
      if (!dest) { pushSysLines([`No side world matching "${cmd.target}". Try /side list.`]); break }
      if (dest.id === activeDimId) { pushSysLines(['Pick a different destination world than the one you are in.']); break }
      const px = Math.floor(body.position[0] - Math.sin(yaw) * 2)
      const py = Math.max(0, Math.min(SY - 2, Math.floor(body.position[1])))
      const pz = Math.floor(body.position[2] - Math.cos(yaw) * 2)
      portals = [...portals.filter((p) => !(p.fromDim === activeDimId && p.x === px && p.y === py && p.z === pz)), { id: crypto.randomUUID().slice(0, 12), fromDim: activeDimId, x: px, y: py, z: pz, toDim: dest.id }]
      if (online.net) { online.net.pending = true; online.saveSoon(0) }
      persistLocal = true
      keep()
      pushSysLines([`Placed portal to ${dest.name} at ${px}, ${py}, ${pz}.`])
      break
    }
    case 'wand-list':
      pushSysLines([
        `Build wands (active: ${wand.name}):`,
        ...WANDS.map((w) => `• /wand ${w.id} — ${w.hint}`),
      ])
      break
    case 'wand-set': {
      const next = WANDS.find((w) => w.id === cmd.wand)
      if (next) {
        pickWand(next)
        if (next.id === 'wand') {
          closeChat()
          toast('Build wand: left click pos1, right click pos2', 3000)
        } else {
          pushSysLines([`Equipped ${next.name} wand — ${next.hint}.`])
        }
      }
      break
    }
    case 'pos': {
      const cell: Cell = [Math.floor(body.position[0]), Math.max(0, Math.min(SY - 1, Math.floor(body.position[1]))), Math.floor(body.position[2])]
      if (cmd.which === 1) pos1 = cell
      else pos2 = cell
      if (pos1 && pos2) lastSelection = [pos1, pos2]
      pushSysLines([`Set pos${cmd.which} to (${cell.join(', ')})${pos1 && pos2 ? ` — ${boxCells(pos1, pos2).length.toLocaleString()} blocks.` : '.'}`])
      break
    }
    case 'set': {
      if (!mayBuildHere()) { pushSysLines(['You do not have build permission in this world.']); break }
      if (!lastSelection) { pushSysLines(['Select two corners first with /wand (left click pos1, right click pos2).']); break }
      const blockId = BLOCKS.findIndex((b) => b.name.toLowerCase() === cmd.block || b.name.toLowerCase().replace(/\s+/g, '') === cmd.block.replace(/\s+/g, ''))
      if (blockId < 0) { pushSysLines([`Unknown block "${cmd.block}". Try air, stone, grass, glass, planks, brick, or water.`]); break }
      const cells = boxCells(lastSelection[0], lastSelection[1])
      if (!cells.length) { pushSysLines(['Selection is too large (max 40,000 blocks).']); break }
      edited(world.edit(cells.map((c) => [...c, blockId])))
      pushSysLines([`Set ${cells.length.toLocaleString()} blocks to ${BLOCKS[blockId]!.name}.`])
      break
    }
    case 'copy': {
      if (!lastSelection) { pushSysLines(['Select two corners first (Copy, Box, Walls, Ball, or Line wand).']); break }
      if (doCopy(lastSelection[0], lastSelection[1], false)) pushSysLines([`Copied ${clipboard!.cells.length.toLocaleString()} blocks (${clipboard!.size.join('×')}).`])
      break
    }
    case 'cut': {
      if (!mayBuildHere()) { pushSysLines(['You do not have build permission in this world.']); break }
      if (!lastSelection) { pushSysLines(['Select two corners first (Copy, Box, Walls, Ball, or Line wand).']); break }
      if (doCopy(lastSelection[0], lastSelection[1], true)) pushSysLines([`Cut ${clipboard!.cells.length.toLocaleString()} blocks (${clipboard!.size.join('×')}).`])
      break
    }
    case 'paste': {
      if (!mayBuildHere()) { pushSysLines(['You do not have build permission in this world.']); break }
      if (!clipboard) { pushSysLines(['Nothing copied yet. Use the Copy wand or /copy first.']); break }
      const at: Cell = [
        Math.floor(body.position[0] - Math.sin(yaw) * 2),
        Math.max(0, Math.min(SY - 1, Math.floor(body.position[1]))),
        Math.floor(body.position[2] - Math.cos(yaw) * 2),
      ]
      doPaste(at)
      closeChat()
      break
    }
    case 'rotate': {
      if (!clipboard) { pushSysLines(['Nothing copied yet. Use the Copy wand or /copy first.']); break }
      clipboard = rotateClipboard(clipboard, cmd.steps)
      clipboardVersion += 1
      pushSysLines([`Rotated clipboard ${cmd.steps * 90}° (${clipboard.size.join('×')}).`])
      break
    }
    case 'rg-info': {
      const cur = activeDim()
      pushSysLines([`Edit rule for ${cur.name}: ${ACCESS_LABELS[cur.access]} (${cur.access}). You ${mayBuildHere() ? 'can' : 'cannot'} edit here.`])
      break
    }
    case 'rg-set': {
      if (!isOwner) { pushSysLines(['Only the world owner can change edit rules.']); break }
      const cur = activeDim()
      cur.access = cmd.access
      if (online.net) { online.net.pending = true; online.saveSoon(0) }
      persistLocal = true
      keep()
      refresh()
      pushSysLines([`Set edit rule for ${cur.name} to: ${ACCESS_LABELS[cur.access]}.`])
      break
    }
    case 'setspawn': {
      if (online.net && !isOwner) { pushSysLines(['Only the world owner can set the spawn point.']); break }
      const sp = setSpawnHere()
      const msg = `Set spawn for ${activeDim().name} to (${Math.round(sp.x)}, ${Math.round(sp.y)}, ${Math.round(sp.z)}).`
      pushSysLines([msg])
      toast(msg, 2600)
      break
    }
    case 'spawn':
      goToSpawn()
      closeChat()
      break
    case 'setwarp': {
      if (!isOwner && !mayBuildHere()) { pushSysLines(['You do not have permission to set warps here.']); break }
      const saved = saveWarp(cmd.name)
      if (!saved) { pushSysLines(['Usage: /setwarp <name>']); break }
      pushSysLines([`Saved warp "${saved.name}" in ${activeDim().name} at ${Math.round(saved.x)}, ${Math.round(saved.y)}, ${Math.round(saved.z)}.`])
      break
    }
    case 'warp': {
      const target = findWarp(warps, cmd.name)
      if (!target) { pushSysLines([`No warp named "${cmd.name}". Try /warps.`]); break }
      goToWarp(target)
      closeChat()
      break
    }
    case 'warps':
      if (!warps.length) { pushSysLines(['No warps set yet. Stand somewhere and run /setwarp <name>.']); break }
      pushSysLines([
        'Warps:',
        ...warps.map((w) => {
          const dimName = dimensions.find((d) => d.id === w.dim)?.name ?? w.dim
          return `• ${w.name} — ${dimName} (${Math.round(w.x)}, ${Math.round(w.y)}, ${Math.round(w.z)})`
        }),
      ])
      break
    case 'delwarp': {
      if (!isOwner && !mayBuildHere()) { pushSysLines(['You do not have permission to remove warps here.']); break }
      const target = findWarp(warps, cmd.name)
      if (!target) { pushSysLines([`No warp named "${cmd.name}". Try /warps.`]); break }
      deleteWarp(target)
      pushSysLines([`Deleted warp "${target.name}".`])
      break
    }
    case 'perms':
      closeChat(false)
      if (online.status === 'ready' && online.card && online.mayManage) setPanel('invite')
      else setPanel('worlds')
      break
    case 'explore':
      closeChat(false)
      setPanel('explore')
      break
    case 'tp': {
      const target = online.friends.find((f) => f.name.toLowerCase() === cmd.player.toLowerCase())
      if (!target) { pushSysLines([`Player "${cmd.player}" is not online here.`]); break }
      const spot = teleportSpot(target.at, target.yaw)
      body.position = spot.position
      body.velocity = [0, 0, 0]
      yaw = spot.yaw
      pitch = -0.05
      syncChunks(true)
      freeBody()
      closeChat()
      toast(`Jumped to ${target.name}`)
      break
    }
    case 'unknown':
      pushSysLines([cmd.message])
      break
  }
  return true
}

function renderChat(): void {
  // Always keep chat input open so local /commands (like /help, /mv, /wand, /rg) work offline too.
  chatInput.disabled = false
  $<HTMLButtonElement>('#chat-send').disabled = false
  chatInput.placeholder = online.mayChat
    ? 'Say something or type /help…'
    : 'Type /help for commands…'

  // Online friends strip: tap a player to teleport right beside them.
  $('#chat-players').replaceChildren(...online.friends.map((friend) => {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.style.color = chatColor(friend.name)
    chip.textContent = `Go to ${friend.name}`
    chip.addEventListener('click', () => {
      const spot = teleportSpot(friend.at, friend.yaw)
      body.position = spot.position
      body.velocity = [0, 0, 0]
      yaw = spot.yaw
      pitch = -0.05
      syncChunks(true)
      freeBody()
      closeChat()
      toast(`Jumped to ${friend.name}`)
    })
    return chip
  }))

  chatHud.setAttribute('aria-label', title ? `${title} chat` : 'World chat')
  const entries = [
    ...online.messages.map((msg) => ({ at: msg.at, node: makeChatLine(msg, true) })),
    ...sysLines.map((line) => {
      const li = document.createElement('li')
      li.className = 'chat-sys'
      li.textContent = line.text
      return { at: line.at, node: li }
    }),
  ].sort((a, b) => a.at - b.at)
  if (!entries.length) {
    const empty = document.createElement('li')
    empty.className = 'chat-empty'
    empty.textContent = 'Type /help for building, side world and edit rule commands.'
    chatList.replaceChildren(empty)
    return
  }
  chatList.replaceChildren(...entries.map((e) => e.node))
  chatList.scrollTop = chatList.scrollHeight
}

$('#chat-help').addEventListener('click', () => { pushSysLines(HELP_LINES); chatInput.focus() })

$('#chat-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const text = chatInput.value.trim()
  if (!text) return
  chatStatus.textContent = ''
  chatInput.value = ''
  if (runChatCommand(text)) return
  if (!online.mayChat) {
    chatStatus.textContent = online.status === 'unapproved'
      ? 'Allow Web10 Worlds access from My worlds to chat, or start with / for commands.'
      : online.status !== 'ready'
        ? 'Sign in from My worlds to chat, or start with / for commands.'
        : !online.net
          ? 'Build a block to start chat, or start with / for commands.'
          : 'Read-only link. Start with / for local commands.'
    return
  }
  const sendBtn = $<HTMLButtonElement>('#chat-send')
  sendBtn.disabled = true
  try {
    await online.sendChat(text)
    renderChat()
  } catch (error) {
    if (!chatInput.value) chatInput.value = text
    chatStatus.textContent = error instanceof Error && error.message ? error.message : 'Could not send message.'
  } finally {
    sendBtn.disabled = false
  }
})

function rename(): void {
  const overworldSeed = dimensions[0]?.seed ?? world.seed
  const next = cleanName(nameInput.value) || nameFor(overworldSeed)
  if (store.worldNameKey(next) === store.worldNameKey(title)) {
    nameInput.value = title
    return
  }
  if (store.isNameTaken(next, knownListings(), { seed: overworldSeed, slot: slot0 })) {
    fileStatus.textContent = `You already have a world named "${next}". Pick another name.`
    nameInput.value = title
    return
  }
  fileStatus.textContent = ''
  nameInput.value = next
  title = next
  startNameInput.value = next
  if (online.net) { online.net.pending = true; if (online.card) online.card.name = next; online.saveSoon(0) }
  persistLocal = true
  keep()
  writeUrl(false)
  void fillShelf()
}
nameInput.addEventListener('change', rename)
$('#naming').addEventListener('submit', (event) => { event.preventDefault(); rename() })
$('#copy-save').addEventListener('click', () => {
  const copyName = store.uniqueWorldName(`${title.slice(0, 33)} copy`, knownListings())
  enter({ seed: world.seed, slot: crypto.randomUUID().slice(0, 8), file: world.serialize(), name: copyName, push: true })
  persistLocal = true
  keep()
  online.saveSoon(0)
  fileStatus.textContent = 'Saved as a new world. You are in it now.'
  void fillShelf()
})

// --- Inviting people

let inviting: Promise<void> = Promise.resolve()
const trouble = $('#invite-problem')
/** One change at a time, none dropped: these decide who gets in. */
function withPeople(work: (card: Card) => Promise<void>): Promise<void> {
  inviting = inviting.then(async () => {
    if (!online.card) return
    trouble.textContent = ''
    try { await work(online.card) } catch (error) {
      console.warn('[worlds] invite failed', error)
      trouble.textContent = error instanceof Error && !/^web10 answered|fetch/i.test(error.message) ? error.message : 'That did not work. Try again in a moment.'
    }
    await fillPeople()
  })
  return inviting
}
async function loadInviteSuggestions(): Promise<void> {
  if (!directoryCache && online.status === 'ready') {
    directoryCache = await online.realm.directoryPeople()
  }
  renderInviteSuggestions()
}

function renderInviteSuggestions(): void {
  const el = $('#invite-suggestions')
  const query = $<HTMLInputElement>('#invite-name').value.trim().toLowerCase()
  const list = (directoryCache ?? [])
    .filter((u) => u.username !== online.me?.username)
    .filter((u) => !query || u.username.toLowerCase().includes(query) || u.displayName.toLowerCase().includes(query))
    .slice(0, 8)
  el.hidden = !list.length
  el.replaceChildren(...list.map((u) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = u.displayName !== u.username ? `${u.displayName} (@${u.username})` : u.username
    btn.addEventListener('click', () => {
      $<HTMLInputElement>('#invite-name').value = u.username
      el.hidden = true
      $<HTMLInputElement>('#invite-name').focus()
    })
    return btn
  }))
}
$('#invite-name').addEventListener('input', renderInviteSuggestions)

async function fillPeople(): Promise<void> {
  const { card } = online
  if (!card) return
  const isOwner = online.me?.username === card.owner
  const found = await online.realm.people(card.gid).catch((error) => { console.warn('[worlds] people failed', error); trouble.textContent = 'Could not load who can come in.'; return null })
  if (!found) return
  $<HTMLInputElement>('#link-open').checked = found.link
  $<HTMLInputElement>('#link-open').disabled = !isOwner
  $('#link-note').textContent = found.link ? 'No account needed. They cannot build.' : 'Off. Only the people above can come in.'
  $<HTMLInputElement>('#public-build').checked = found.publicBuild
  $<HTMLInputElement>('#public-build').disabled = !isOwner
  $('#public-build-note').textContent = found.publicBuild ? 'On. Any signed-in web10 user can build in builder-open worlds.' : 'Off. Only invited builders and moderators can edit.'
  $<HTMLInputElement>('#discover-open').checked = card.discoverable
  $<HTMLInputElement>('#discover-open').disabled = !isOwner
  $('#discover-note').textContent = card.discoverable ? 'On. Listed in Explore for everyone to find.' : 'Off. Hidden from Explore.'
  const modOption = $<HTMLSelectElement>('#invite-role').querySelector('option[value="mod"]') as HTMLOptionElement | null
  if (modOption) modOption.hidden = !isOwner
  $('#people').replaceChildren(...found.people.map(({ name, role }) => {
    const row = document.createElement('li'), who = document.createElement('b'), can = document.createElement('select')
    who.textContent = name
    can.className = 'line'
    can.setAttribute('aria-label', `What ${name} can do`)
    can.append(new Option('Can build', 'builder'), new Option('Can look', 'viewer'))
    if (isOwner || role === 'mod') can.append(new Option('Moderator', 'mod'))
    can.value = role
    can.disabled = !isOwner && role === 'mod'
    can.addEventListener('change', () => {
      const next = can.value as Role
      void withPeople((card) => next === 'viewer' ? online.demote(name, (card) => online.realm.allow(card, name, next)) : online.realm.allow(card, name, next))
    })
    const removeBtn = Object.assign(button(`Remove ${name}`, 'Remove', false, () => void withPeople(() => online.demote(name, (card) => online.realm.remove(card, name)))), { className: 'btn ghost' })
    removeBtn.disabled = !isOwner && role === 'mod'
    row.append(who, can, removeBtn)
    return row
  }))
}
$('#invite').addEventListener('click', async () => {
  if (online.status !== 'ready') await signIn()
  if (online.status !== 'ready') return
  if (!online.net && !changed) { fileStatus.textContent = 'Build something first, then invite people to it.'; return }
  if (!online.card) await online.save()
  if (!online.card) { fileStatus.textContent = online.problem || 'Could not save this world to web10 yet.'; return }
  setPanel('invite')
})
$('#inviting').addEventListener('submit', (event) => {
  event.preventDefault()
  const input = $<HTMLInputElement>('#invite-name'), name = normalizeUsername(input.value), role = $<HTMLSelectElement>('#invite-role').value as Role
  if (!name || name === online.me?.username) { trouble.textContent = name ? 'This is your world already.' : 'Enter a web10 username, like ada.'; return }
  void withPeople(async (card) => { await online.realm.allow(card, name, role); input.value = ''; renderInviteSuggestions() })
})
$('#link-open').addEventListener('change', ({ currentTarget }) => { const { checked } = currentTarget as HTMLInputElement; void withPeople((card) => online.realm.setLink(card.gid, checked)) })
$('#public-build').addEventListener('change', ({ currentTarget }) => { const { checked } = currentTarget as HTMLInputElement; void withPeople((card) => online.realm.setPublicBuild(card, checked)) })
$('#discover-open').addEventListener('change', ({ currentTarget }) => { const { checked } = currentTarget as HTMLInputElement; void withPeople((card) => online.realm.setDiscoverable(card, checked)) })
$('#copy-link').addEventListener('click', async ({ currentTarget }) => {
  const button = currentTarget as HTMLElement, link = `${location.origin}${location.pathname}?join=${joinCode(online.net!.gid)}`
  try { await navigator.clipboard.writeText(link); button.textContent = 'Copied'; setTimeout(() => { button.textContent = 'Copy link' }, 2000) } catch { trouble.textContent = link }
})
$('#invite-share').addEventListener('click', () => {
  inviteDialog.close()
  void openShareDialog()
})
$('#invite-done').addEventListener('click', () => inviteDialog.close())

$('#save-file').addEventListener('click', () => { download(new Blob([JSON.stringify(world.serialize())], { type: 'application/json' }), fileName('json')); fileStatus.textContent = 'Saved.' })
$('#save-picture').addEventListener('click', () => {
  draw(true)
  canvas.toBlob((blob) => { if (blob) download(blob, fileName('png')); fileStatus.textContent = blob ? 'Saved.' : 'The picture did not come out.' })
})
$('#mute').addEventListener('click', ({ currentTarget }) => {
  const button = currentTarget as HTMLElement
  const off = button.getAttribute('aria-pressed') !== 'true'
  button.setAttribute('aria-pressed', String(off))
  button.textContent = off ? 'Sound: off' : 'Sound: on'
  setMuted(off)
})
$('#clear').addEventListener('click', () => {
  $('#clear-note').textContent = online.card?.builders.length ? 'The ground goes back to how it was, for everyone in this world. Undo brings it back until you leave.' : 'The ground goes back to how you found it. Undo brings it back until you leave.'
  ask(clearDialog)
})
clearDialog.addEventListener('close', () => {
  if (clearDialog.returnValue !== 'clear') return
  world.reset()
  for (const key of world.chunks.keys()) {
    const coords = parseChunkKey(key)
    if (coords) { light.solveChunk(coords[0], coords[1]); dirty.add(key) }
  }
  freeBody()
  touched()
  keep()
  menu.close()
})

/** A file never replaces a build; it opens as its own save. */
openInput.addEventListener('change', async () => {
  const [file] = openInput.files ?? []
  openInput.value = ''
  if (!file) return
  const result = parseWorld(await file.text().catch(() => ''))
  if (!result.ok) { fileStatus.textContent = result.error; return }
  const { seed } = result.document
  keep()
  const taken = !!storage && store.list(storage).some((item) => !item.retired && item.seed === seed && !item.slot)
  enter({ seed, slot: taken ? crypto.randomUUID().slice(0, 8) : '', file: result.document, push: true })
  keep()
  online.saveSoon(0)
  menu.close()
})

// --- Every frame

function intent(): Intent {
  const on = (...codes: string[]): number => Number(codes.some((code) => held.has(code)))
  return {
    forward: on('KeyW') - on('KeyS') - thumb.y, right: on('KeyD') - on('KeyA') + thumb.x, up: on('Space') - on('KeyC'),
    yaw, fast: held.has('ShiftLeft') || held.has('ShiftRight') || (touch && Math.hypot(thumb.x, thumb.y) > 0.96), hop: touch,
  }
}

function walk(dt: number): void {
  const looking = dt * 1.9
  yaw += (Number(held.has('ArrowLeft')) - Number(held.has('ArrowRight'))) * looking
  pitch = Math.max(-1.55, Math.min(1.55, pitch + (Number(held.has('ArrowUp')) - Number(held.has('ArrowDown'))) * looking))
  const want = intent()
  for (let left = dt; left > 0; left -= 1 / 60) moveBody(world, body, want, Math.min(left, 1 / 60))
  body.position[1] = Math.min(SY + 40, body.position[1])
  if (body.position[1] < -22) {
    const sp = currentSpawn()
    body.position = [sp.x, sp.y, sp.z]
    body.velocity = [0, 0, 0]
    yaw = sp.yaw
    pitch = sp.pitch
    syncChunks(true, body.position)
    freeBody()
    toast('The clouds put you back')
  }
  page.toggleAttribute('data-flying', body.flying)
  $('#fly').setAttribute('aria-pressed', String(body.flying))
  if (button0 && clock >= button0.next) { act(button0.dig); button0.next = clock + 0.16 }
}

/** On the title screen: frame the player's saved position (when signed in with one) or the custom spawn
 *  along its look direction so builds stay in view; fresh default worlds keep the high aerial orbit. */
function titleView(): { eye: V3; yaw: number; pitch: number } {
  const custom = activeDim().spawn
  const [cx, cy, cz] = titleFocus()
  const useSaved = hasAccount() && hasSavedPose
  if (useSaved || custom) {
    const viewBaseYaw = useSaved ? yaw : custom!.yaw
    const viewBasePitch = useSaved ? pitch : custom!.pitch
    const sway = calm.matches ? 0 : Math.sin(clock * 0.22) * 0.14
    const viewYaw = viewBaseYaw + sway
    const fx = -Math.sin(viewBaseYaw), fz = -Math.cos(viewBaseYaw)
    const eyeY = cy + EYE + 2.4
    // Step back gently for framing, stopping before any solid block behind the camera.
    let back = 0
    for (let d = 1; d <= 6; d += 1) {
      const tx = cx - fx * d, tz = cz - fz * d
      if (SOLID[world.get(Math.floor(tx), Math.floor(eyeY), Math.floor(tz))] || SOLID[world.get(Math.floor(tx), Math.floor(eyeY - 1), Math.floor(tz))]) break
      back = d
    }
    const eye: V3 = [cx - fx * back, back > 0 ? eyeY : cy + EYE, cz - fz * back]
    return { eye, yaw: viewYaw, pitch: Math.max(-0.45, Math.min(0.45, viewBasePitch - (back > 0 ? 0.08 : 0))) }
  }
  const around = -1.75 + (calm.matches ? 0 : clock * 0.035)
  const narrow = canvas.clientWidth < canvas.clientHeight
  const far = 56 * (narrow ? 1.3 : 1)
  const eye: V3 = [cx + Math.sin(around) * far, Math.max(cy + 24, 48) * (narrow ? 1.2 : 1), cz + Math.cos(around) * far]
  return { eye, yaw: around + (narrow ? 0 : 0.17), pitch: -Math.atan2(eye[1] - cy - 4 + (narrow ? 16 : 0), far) }
}

const PORTAL_TINTS: Record<DimensionStyle, V3> = {
  biomes: [0.35, 0.85, 0.98],
  flat: [0.72, 0.45, 0.98],
  peaks: [0.65, 0.92, 1.0],
  oasis: [1.0, 0.72, 0.3],
}

function draw(clean = false): void {
  const hideUi = clean || screenshotMode
  const view = playing || clean ? { eye: [body.position[0], body.position[1] + EYE, body.position[2]] as V3, yaw, pitch } : titleView()
  const frame = hideUi ? null : showGhost()
  if (hideUi) { renderer!.setGhost([], false); ghostKey = '' }
  const wet = world.get(Math.floor(view.eye[0]), Math.floor(view.eye[1] + 0.12), Math.floor(view.eye[2])) === WATER
  const people = clean ? [] : drawNames(view)
  const portalDraws: PortalDraw[] = portals
    .filter((p) => p.fromDim === activeDimId)
    .map((p) => {
      const destStyle = dimensions.find((d) => d.id === p.toDim)?.style ?? 'biomes'
      return { at: [p.x, p.y, p.z], tint: PORTAL_TINTS[destStyle] }
    })
  renderer!.draw({ ...view, sky, sea: true, wet, time: calm.matches ? 0 : clock, frame, fogDist: FOG_DIST, people, portals: portalDraws })
}

/** Glides everyone toward where they last said they were, and floats their names over them. */
const shown = new Map<string, { at: V3; yaw: number; label: HTMLElement; tint: V3 }>()
function drawNames({ eye, yaw, pitch }: { eye: V3; yaw: number; pitch: number }): Figure[] {
  const { friends } = online
  const here = new Set(friends.map(({ name }) => name))
  for (const [name, { label }] of shown) if (!here.has(name)) { label.remove(); shown.delete(name) }
  return friends.flatMap((friend) => {
    let figure = shown.get(friend.name)
    if (!figure) {
      const hue = [...friend.name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7) / 60
      figure = { at: [...friend.at], yaw: friend.yaw, label: document.createElement('b'), tint: [5, 3, 1].map((n) => { const k = (n + hue) % 6; return 0.86 - 0.62 * Math.max(0, Math.min(1, Math.min(k, 4 - k))) }) as V3 }
      figure.label.textContent = friend.name
      figure.label.style.color = chatColor(friend.name)
      $('#names').append(figure.label)
      shown.set(friend.name, figure)
    }
    const far = Math.hypot(...friend.at.map((v, i) => v - figure.at[i]!)) > 12
    figure.at = figure.at.map((v, i) => far ? friend.at[i]! : v + (friend.at[i]! - v) * 0.22) as V3
    figure.yaw += Math.atan2(Math.sin(friend.yaw - figure.yaw), Math.cos(friend.yaw - figure.yaw)) * 0.25
    const spot = Renderer.onScreen([figure.at[0], figure.at[1] + 2.1, figure.at[2]], eye, yaw, pitch, canvas.clientWidth / canvas.clientHeight)
    figure.label.hidden = !spot
    if (spot) figure.label.style.transform = `translate(${(spot[0] + 1) / 2 * canvas.clientWidth}px, ${(1 - spot[1]) / 2 * canvas.clientHeight}px) translate(-50%, -100%)`
    // Someone standing in the same spot would fill the whole view.
    return Math.hypot(figure.at[0] - eye[0], figure.at[2] - eye[2]) < 0.6 ? [] : [figure]
  })
}

let before = 0
let slow = 0
let posed = 0
function tick(now: number): void {
  requestAnimationFrame(tick)
  if (!renderer) return
  const spent = (now - before) / 1000
  before = now
  const dt = Math.min(spent, 0.1)
  clock += dt
  if (skyAt < 1) { skyAt = Math.min(1, skyAt + dt / 1.4); sky = blendSky(skyFrom, SKIES[hour], skyAt * skyAt * (3 - 2 * skyAt)) }
  if (playing && !uiOpen()) {
    walk(dt)
    if (portalCooldown > 0) portalCooldown -= dt
    else {
      const hit = portalAt(portals, activeDimId, body.position[0], body.position[1], body.position[2])
      if (hit) switchDimension(hit.toDim, true)
    }
  }
  syncChunks(false)
  if (dirty.size) {
    const pcx = chunkCoord(body.position[0]), pcz = chunkCoord(body.position[2])
    const ordered = [...dirty].map((key) => {
      const coords = parseChunkKey(key)!
      const dist = (coords[0] - pcx) ** 2 + (coords[1] - pcz) ** 2
      return [key, coords[0], coords[1], dist] as const
    }).sort((a, b) => a[3] - b[3])
    const until = performance.now() + 12
    for (const [key, cx, cz] of ordered) {
      if (performance.now() >= until && meshed.size > 0) break
      if (!dirty.has(key)) continue
      buildChunk(cx, cz)
    }
  }
  // Trade sharpness for smoothness once a machine has shown it is struggling.
  // One long gap is a hidden tab or a new world, so it never counts for more than a third.
  if (!dirty.size) slow = Math.max(0, slow + (spent > 0.028 ? Math.min(14, spent / 0.028) : -2))
  if (slow > 40 && renderer.scale > 0.3) { renderer.scale = Math.max(0.3, renderer.scale * 0.75); slow = 0 }
  draw()
  if (playing && clock - posed > 0.1) { posed = clock; online.pose({ at: [...body.position], yaw, pitch }) }
  if (playing) $('#world-place').textContent = body.position.map((v) => v.toFixed(1)).join(' ')
}

function start(): void {
  try { renderer = new Renderer(canvas) } catch (error) {
    console.error('[worlds] renderer failed', error)
    renderer = null
    const broken = $('#broken')
    broken.hidden = false
    broken.textContent = 'This browser cannot draw 3D worlds. Try a newer one, or turn on hardware graphics.'
    $('#title').hidden = true
  }
}
canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); pause() })
canvas.addEventListener('webglcontextrestored', () => { start(); ghostKey = ''; redrawAll() })

const isEmbed = new URLSearchParams(location.search).get('embed') === '1'
const embedBadge = $<HTMLElement>('#embed-badge')
const embedTitleEl = $<HTMLElement>('#embed-title')
const embedMetaEl = $<HTMLElement>('#embed-meta')
const embedOpenEl = $<HTMLAnchorElement>('#embed-open')

function currentWorldShareUrl(): string {
  if (online.net?.gid) {
    return `${location.origin}${location.pathname}?join=${joinCode(online.net.gid)}`
  }
  const explicitSeed = world.seed !== store.seedFromName(title)
  const params = new URLSearchParams({ world: title })
  if (explicitSeed) params.set('seed', String(world.seed))
  return `${location.origin}${location.pathname}?${params.toString()}`
}

function syncEmbedBadge(): void {
  if (!isEmbed) return
  embedBadge.hidden = false
  embedTitleEl.textContent = online.card?.name || title || 'Web10 Worlds'
  embedMetaEl.textContent = online.card?.owner
    ? `by @${online.card.owner}`
    : online.net?.gid
      ? `by @${ownerOf(online.net.gid)}`
      : `Seed ${world.seed}`
  embedOpenEl.href = cleanShareUrl(currentWorldShareUrl())
}

registerShareProvider(() => {
  const worldName = online.card?.name || title || 'My world'
  const url = currentWorldShareUrl()
  const owner = online.card?.owner || (online.net?.gid ? ownerOf(online.net.gid) : '')
  return {
    title: `${worldName} · Web10 Worlds`,
    description: owner ? `Explore @${owner}'s world in Web10 Worlds.` : 'An endless world of biomes, blocks, and eight wands.',
    url,
    text: `Check out my world "${worldName}" in Web10 Worlds!`,
    fileName: `${fileName('png')}`,
    liveLabel: 'Live world snapshot',
    captureImage: () => new Promise<Blob | null>((resolve) => {
      try {
        draw(true)
        canvas.toBlob((blob) => {
          if (blob && blob.size > 0) { resolve(blob); return }
          resolve(null)
        }, 'image/png')
      } catch (err) {
        console.warn('[worlds] share snapshot failed', err)
        resolve(null)
      }
    }),
  }
})

page.toggleAttribute('data-touch', touch)
if (isEmbed) page.dataset.embed = '1'
const arrived = location.href
start()
const invitation = invitedTo()
const bootHint = readTokenFromCookie()
const bootAccount = bootHint ? `${bootHint.provider}/${bootHint.username}` : null
const last: store.Listing | undefined = storage ? store.list(storage).find((item) => !item.retired && (!item.account || !bootAccount || item.account === bootAccount)) : undefined
const fresh = !invitation && !fromUrl() && !last ? store.pickWorldName([]) : ''
enter({ ...(invitation ? { seed: randomSeed(), slot: 'waiting' } : fromUrl() ?? (last ? { seed: last.seed, slot: last.slot } : { name: fresh, seed: store.seedFromName(fresh) })), hour: hourInUrl() })
syncEmbedBadge()
drawBar()
requestAnimationFrame((now) => { before = now; tick(now) })
let watchedAuthKey = bootAccount
onAccountChange(({ user }) => {
  const nextKey = user ? `${user.provider}/${user.username}` : null
  if (nextKey === watchedAuthKey) return
  watchedAuthKey = nextKey
  void (async () => {
    await online.resume()
    const gid = invitedTo()
    if (gid) await answerInvite(gid)
    else await settleIn()
    syncEmbedBadge()
    refresh()
  })()
})
void (async () => {
  if (invitation) history.replaceState(null, '', arrived)
  // Zero network calls when signed out, unless following an invite link or already signed in to web10 games.
  if (online.linked || bootHint) {
    await online.resume()
    watchedAuthKey = activeAccountKey()
  }
  if (invitation) await answerInvite(invitation)
  await settleIn()
  syncEmbedBadge()
  syncPanel()
})()
