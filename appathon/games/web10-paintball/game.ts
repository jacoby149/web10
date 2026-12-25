import '@fontsource-variable/rubik'
import { dialogOpen } from '../../shared/play'
import { Bots, freeSpawn, type Mark } from './bots'
import { CLASSIC, COLORS, PARTS, randomLook, readLook, type Look } from './look'
import { buildMap, MAP_IDS, MAPS, type Arena } from './maps'
import { Match, THROW_MS, type Events } from './match'
import { connect, findLobbies, NetError, Notice, prepare, signIn, tabLine, type Line, type Lobby, type Trouble } from './net'
import { BALL_LIFE, BALLS_EACH, bumpBalls, EYE, hitsBody, moveBall, moveBody, Space, throwFrom, type Ball, type Body, type V3 } from './physics'
import type { Pose } from './protocol'
import { setMuted, sounds } from './sound'
import { Stage } from './stage'

type Screen = 'home' | 'locker' | 'online' | 'play'
const $ = <T extends Element = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!
const { body: page } = document
const canvas = $<HTMLCanvasElement>('#stage'), stick = $('#stick'), hud = $('#hud'), shout = $('#shout')
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const WAVE_MS = 66

let stage: Stage | null = null
let arena: Arena, space: Space, bots: Bots
let match: Match | null = null
let line: Line | null = null
let notice: Notice | null = null
let open = true
let screen: Screen = 'home'
let paused = false, peeking = false
let touch = matchMedia('(pointer: coarse)').matches
let mapId = MAP_IDS[0]!
let look: Look = CLASSIC
let third = false

const me: Body = { p: [0, 0, 0], v: [0, 0, 0], grounded: false }
let yaw = 0, pitch = 0, count = 0, clock = 0
let charging = 0, holding = false, cooling = 0
interface Flying extends Ball { key: string; look: Look }
const balls: Flying[] = []
let ballCount = 0
/** The last two places we heard for each person, to glide between. */
const trails = new Map<string, Array<{ at: number; pose: Pose }>>()
const shown = new Map<string, { p: V3; v: V3; yaw: number; pitch: number }>()

try { look = readLook(JSON.parse(localStorage.getItem('web10-paintball:look') ?? 'null')) ?? CLASSIC } catch { /* The classic cone will do. */ }
const keepLook = (): void => { try { localStorage.setItem('web10-paintball:look', JSON.stringify(look)) } catch { /* It lasts until the page closes. */ } }

// --- Address and screens

function writeUrl(push: boolean): void {
  const url = new URL(location.href), set = (key: string, value: string | null): void => { if (value) url.searchParams.set(key, value); else url.searchParams.delete(key) }
  set('screen', screen === 'locker' || screen === 'online' ? screen : null)
  set('map', mapId)
  if (screen !== 'online' && !line) set('join', null)
  if (url.href !== location.href) history[push ? 'pushState' : 'replaceState'](null, '', url)
}

function show(next: Screen, push = true): void {
  screen = next
  page.dataset.screen = next
  if (next === 'online') openOnline(); else clearInterval(lobbyTimer)
  if (next === 'locker') drawLocker()
  writeUrl(push)
}

function readUrl(): void {
  const query = new URLSearchParams(location.search), wanted = query.get('screen'), map = query.get('map')
  if (match) leave(false)
  if (map && MAP_IDS.includes(map) && map !== mapId) setMap(map)
  show(query.has('join') || wanted === 'online' ? 'online' : wanted === 'locker' ? 'locker' : 'home', false)
}
addEventListener('popstate', readUrl)
for (const button of document.querySelectorAll<HTMLElement>('[data-go]')) button.addEventListener('click', () => show(button.dataset.go as Screen))

function setMap(id: string): void {
  mapId = id
  arena = buildMap(id)
  space = new Space(arena.solids)
  bots = new Bots(space, arena, (bot, p, v) => match?.throwBall(bot, ballCount += 1, p, v))
  balls.length = 0
  trails.clear()
  shown.clear()
  stage?.setArena(arena)
  const { name, blurb } = MAPS.find((map) => map.id === id)!
  $('#map-name').textContent = name
  $('#map-blurb').textContent = blurb
  $<HTMLSelectElement>('#own-map').value = id
}
const turnMap = (by: number): void => { setMap(MAP_IDS[(MAP_IDS.indexOf(mapId) + by + MAP_IDS.length) % MAP_IDS.length]!); writeUrl(false) }
$('#map-back').addEventListener('click', () => turnMap(-1))
$('#map-next').addEventListener('click', () => turnMap(1))
$('#go-online').addEventListener('click', () => show('online'))
$('#go-locker').addEventListener('click', () => show('locker'))

// --- Locker

let part = PARTS[0]!
const choice = (label: string, pressed: boolean, press: () => void): HTMLButtonElement => {
  const made = document.createElement('button')
  made.type = 'button'
  made.textContent = label
  made.setAttribute('aria-pressed', String(pressed))
  made.addEventListener('click', press)
  return made
}
function drawLocker(): void {
  $('#parts').replaceChildren(...PARTS.map((item) => choice(item.name, item === part, () => { part = item; drawLocker(); $('#parts').querySelector<HTMLElement>('[aria-pressed="true"]')?.focus() })))
  const colors = part.options === COLORS, options = $('#options')
  options.classList.toggle('colors', colors)
  options.setAttribute('aria-label', part.name)
  options.replaceChildren(...part.options.map((name, i) => {
    const made = choice(colors ? '' : name, look[part.key] === i, () => { look = { ...look, [part.key]: i }; keepLook(); drawLocker(); options.querySelectorAll('button')[i]?.focus() })
    if (colors) { made.style.setProperty('--c', name); made.setAttribute('aria-label', `Color ${i + 1}`) }
    return made
  }))
}
$('#surprise').addEventListener('click', () => { look = randomLook(); keepLook(); drawLocker() })

// --- Online

const note = $('#online-note')
let lobbyTimer = 0, asking = 0
const TROUBLE: Record<Trouble | 'full' | 'version' | 'lost', string> = {
  popup: 'Your browser blocked the web10 login window. Allow popups, then try again.', denied: 'You need to log in and approve to play online.', tab: 'You are already playing in another tab.',
  offline: 'web10 cannot be reached right now. You can still play bots.', closed: 'That game has ended.', full: 'That game is full.', version: 'That game is on a different version. Reload and try again.',
  lost: 'Could not connect to that game. Some networks block direct connections.',
}
const invited = (): string | null => { const value = new URLSearchParams(location.search).get('join'); return value && /^[\w.@+-]{1,64}$/.test(value) ? value : null }
const minutes = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

function openOnline(): void {
  const host = invited()
  $('#invite').hidden = !host
  $('#invite span').textContent = host ? `${host} invited you` : ''
  note.textContent = 'Looking for games…'
  $('#lobbies').replaceChildren()
  $('#who').textContent = ''
  clearInterval(lobbyTimer)
  void refresh()
  lobbyTimer = window.setInterval(() => { if (!document.hidden) void refresh() }, 7000)
  void prepare().then((who) => { $('#who').textContent = who ? `Playing as ${who.name}` : '' }, () => {})
}

async function refresh(): Promise<void> {
  const ask = asking += 1
  const found = await findLobbies().catch(() => null)
  if (ask !== asking || screen !== 'online') return
  const list = $('#lobbies'), focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.host : null
  list.replaceChildren(...(found ?? []).sort((a, b) => b.people - a.people).map(lobbyRow))
  if (focused) list.querySelector<HTMLElement>(`[data-host="${CSS.escape(focused)}"]`)?.focus()
  if (!found) note.textContent = TROUBLE.offline
  else if (!joinProblem) note.textContent = found.length ? '' : 'Nobody has a lobby open. Start one and people can jump in.'
}
let joinProblem = false

function lobbyRow({ host, map, people, left }: Lobby): HTMLLIElement {
  const item = document.createElement('li'), button = document.createElement('button'), info = MAPS.find(({ id }) => id === map)!
  const text = (tag: string, value: string): HTMLElement => { const made = document.createElement(tag); made.textContent = value; return made }
  button.type = 'button'
  button.dataset.host = host
  button.style.setProperty('--a', info.sky.top)
  button.style.setProperty('--b', `color-mix(in oklab, ${info.sky.low}, #1d1730 38%)`)
  button.append(text('strong', info.name), text('span', `${people} of 8`), text('span', `with ${host}`), text('span', `${minutes(left)} left`))
  button.addEventListener('click', () => { void goOnline(host) })
  item.append(button)
  return item
}
$<HTMLSelectElement>('#own-map').append(...MAPS.map(({ id, name }) => new Option(name, id)))
$('#own-map').addEventListener('change', ({ target }) => { setMap((target as HTMLSelectElement).value); writeUrl(false) })
$('#own-start').addEventListener('click', () => { open = $<HTMLInputElement>('#own-open').checked; void goOnline(null) })
$('#invite-join').addEventListener('click', () => { const host = invited(); if (host) void goOnline(host) })

let attempt = 0
function waiting(text: string | null): void { $('#joining').hidden = text === null; if (text) $('#joining-text').textContent = text }
$('#joining-stop').addEventListener('click', () => { attempt += 1; stopMatch(); waiting(null) })

async function goOnline(host: string | null): Promise<void> {
  const mine = attempt += 1
  joinProblem = false
  note.textContent = ''
  waiting('Waiting for web10 login…')
  try {
    const tab = import.meta.env.DEV ? new URLSearchParams(location.search).get('tab') : null
    if (!tab) await signIn()
    if (mine !== attempt) return
    waiting('Connecting…')
    const next = tab ? tabLine(tab, trouble) : await connect(trouble)
    if (mine !== attempt) { next.close(); return }
    line = next
    begin(host ? next.idOf(host) : undefined)
    line.attach(match!)
    if (match!.hosting) { waiting(null); enter() } else waiting(`Joining ${host}…`)
  } catch (error) { if (mine === attempt) fail(error instanceof NetError ? error.why : 'offline'); if (!(error instanceof NetError)) console.error('[paintball] could not go online', error) }
}
/** Someone was not there. That only matters while we are still trying to join. */
function trouble(why: Trouble): void { if (match && !match.ready) fail(why) }
function fail(why: keyof typeof TROUBLE): void {
  attempt += 1
  stopMatch()
  waiting(null)
  if (screen !== 'online') show('online')
  joinProblem = true
  note.textContent = TROUBLE[why]
}

// --- A game

const events: Events = {
  threw(by, id, p, v) {
    const player = match!.players.get(by)
    if (!player) return
    const own = balls.filter(({ owner }) => owner === by)
    if (own.length >= BALLS_EACH) removeBall(own[0]!)
    balls.push({ key: `${by}/${id}`, id, owner: by, look: player.look, p: [...p], v: [...v], age: 0, bounces: 0, spent: false })
    sounds.toss(near(p))
  },
  splat(by, on, id, at, push, bank) {
    const thrower = match!.players.get(by), victim = match!.players.get(on), color = COLORS[thrower?.look.color ?? 0]!
    const ball = balls.find(({ key }) => key === `${by}/${id}`)
    if (ball) removeBall(ball)
    stage!.burst(at, color, 16, 6)
    sounds.splat(near(at))
    if (on === match!.me) { me.v = [...push]; me.grounded = false; mess(color); navigator.vibrate?.(45) } else stage!.person(on, victim?.name ?? '', victim?.look ?? CLASSIC).avatar.splat(color)
    if (victim?.bot && match!.hosting) bots.push(on, push)
    if (by === match!.me) { sounds.point(bank); say(bank ? 'Bank shot! +2' : 'Splat! +1') }
    if (thrower && victim) feed(thrower.name, color, victim.name, COLORS[victim.look.color]!)
    drawScores()
  },
  table() {
    if (match!.map !== mapId) setMap(match!.map)
    const ids = new Set(match!.players.keys())
    stage!.keep(ids)
    for (const id of trails.keys()) if (!ids.has(id)) { trails.delete(id); shown.delete(id) }
    if (screen !== 'play' && match!.ready) { waiting(null); enter() }
    if (phase !== match!.phase || round !== match!.round) turnPhase()
    if (line) shareGame()
    drawScores()
  },
  posed(id, pose) { const trail = trails.get(id) ?? []; trail.push({ at: performance.now(), pose }); if (trail.length > 6) trail.shift(); trails.set(id, trail) },
  ended(why) { if (match?.ready || screen === 'play') { stopMatch(); show('online'); joinProblem = true; note.textContent = why === 'lost' ? 'The connection to that game was lost.' : TROUBLE[why] } else fail(why) },
}

let phase = 'play', round = 1
function begin(host?: string): void {
  stopMatch(true)
  phase = 'play'
  round = 1
  match = new Match({ me: line?.me ?? 'me', name: line?.name ?? 'You', look, maps: MAP_IDS, map: mapId, wire: line?.wire ?? null, events }, host)
}

function enter(): void {
  spawn()
  show('play')
  $('#feed').replaceChildren()
  $('#copy').hidden = !line
  if (line) shareGame()
  drawScores()
  setPaused(false)
}

/** Guests need nothing; a host's lobby must be findable, and its link must be right after a change of host. */
function shareGame(): void {
  if (!match || !line || screen !== 'play') return
  const host = [...match.players.values()].find(({ id }) => id === match!.host)
  const url = new URL(location.href)
  if (host) url.searchParams.set('join', host.name)
  history.replaceState(null, '', url)
  if (match.hosting && open && !new URLSearchParams(location.search).has('tab')) { if (notice) notice.post(); else notice = new Notice(match) }
}

function turnPhase(): void {
  phase = match!.phase
  round = match!.round
  if (phase === 'results') { sounds.end(); holding = false } else { spawn(); balls.length = 0; stage!.wipe() }
  drawOverlays()
}

function stopMatch(keepLine = false): void {
  match?.leave()
  match = null
  notice?.take()
  notice = null
  if (!keepLine && line) { const old = line; line = null; setTimeout(() => old.close(), 250) }
  balls.length = 0
  trails.clear()
  shown.clear()
  stage?.keep(new Set())
  stage?.wipe()
  letGo()
}
function leave(go = true): void {
  stopMatch()
  setPaused(false)
  if (document.pointerLockElement) document.exitPointerLock()
  if (go) show('home')
}
addEventListener('pagehide', () => { if (match) { match.leave(); notice?.take() } })

function spawn(): void {
  me.p = [...freeSpawn(arena, [...shown.values()].map(({ p }) => p))]
  me.v = [0, 0, 0]
  yaw = Math.atan2(me.p[0], me.p[2])
  pitch = 0
}

const near = (p: V3): number => Math.hypot(p[0] - me.p[0], p[1] - me.p[1], p[2] - me.p[2])
function removeBall(ball: Flying): void { balls.splice(balls.indexOf(ball), 1); stage!.dropBall(ball.key) }

let shoutTimer = 0
function say(text: string): void { shout.textContent = ''; void shout.offsetWidth; shout.textContent = text; clearTimeout(shoutTimer); shoutTimer = window.setTimeout(() => { shout.textContent = '' }, 1000) }
function feed(by: string, a: string, on: string, b: string): void {
  const item = document.createElement('li'), name = (text: string, color: string): HTMLElement => { const made = document.createElement('b'); made.textContent = text; made.style.setProperty('--c', color === '#39324a' ? '#a99bd0' : color); return made }
  item.append(name(by, a), ' splatted ', name(on, b))
  $('#feed').append(item)
  while ($('#feed').children.length > 3) $('#feed').firstElementChild!.remove()
  setTimeout(() => item.remove(), 4000)
}
function mess(color: string): void {
  for (let i = 0; i < 4; i += 1) {
    const blob = document.createElement('i')
    blob.style.cssText = `--c:${color};--s:${70 + Math.random() * 110}px;left:${Math.random() * 90 - 5}%;top:${Math.random() * 85 - 5}%`
    $('#mess').append(blob)
    setTimeout(() => blob.remove(), 1900)
  }
}

function drawScores(): void {
  if (!match) return
  const ranking = match.ranking, place = ranking.findIndex(({ id }) => id === match!.me)
  $('#rank').textContent = `${['1st', '2nd', '3rd'][place] ?? `${place + 1}th`} · ${ranking[place]?.points ?? 0}`
  $('#table').replaceChildren(...ranking.map(({ id, name, look: { color }, points }) => {
    const item = document.createElement('li'), label = document.createElement('span'), score = document.createElement('strong')
    item.className = id === match!.me ? 'me' : ''
    item.style.setProperty('--c', COLORS[color]!)
    label.textContent = id === match!.me && line ? `${name} (you)` : name
    score.textContent = String(points)
    item.append(label, score)
    return item
  }))
}
function drawOverlays(): void {
  const results = match?.phase === 'results' && screen === 'play'
  $('#scores').hidden = paused || !(results || peeking)
  $('#scores').toggleAttribute('data-peek', !results && !touch)
  $('#paused').hidden = !paused
  if (results) { const best = match!.ranking[0]!; $('#scores-title').textContent = best.id === match!.me ? 'You win!' : `${best.name} wins!` } else $('#scores-title').textContent = 'Scores'
}

// --- Pausing and the mouse

function capture(): void {
  if (touch || screen !== 'play' || paused) return
  const refused = (): void => { page.dataset.free = '' }
  try { (canvas.requestPointerLock() as Promise<void> | undefined)?.catch(refused) } catch { refused() }
}
function letGo(): void { held.clear(); holding = false; charging = 0; thumb.x = thumb.y = 0; stick.firstElementChild!.removeAttribute('style') }
function setPaused(value: boolean): void {
  paused = value && !!match
  letGo()
  peeking = false
  drawOverlays()
  if (paused) { if (document.pointerLockElement) document.exitPointerLock(); $('#resume').focus() } else if (match) { canvas.focus({ preventScroll: true }); capture() }
}
$('#play').addEventListener('click', () => { begin(); enter() })
$('#pause').addEventListener('click', () => setPaused(true))
$('#resume').addEventListener('click', () => setPaused(false))
$('#leave').addEventListener('click', () => leave())
$('#clock').addEventListener('click', () => { peeking = !peeking; drawOverlays() })
$('#scores').addEventListener('click', () => { if (match?.phase === 'play') { peeking = false; drawOverlays() } })
$('#mute').addEventListener('click', ({ currentTarget }) => { const button = currentTarget as HTMLElement, off = button.textContent === 'Sound: on'; button.textContent = off ? 'Sound: off' : 'Sound: on'; setMuted(off) })
const drawCamera = (): void => { $('#camera').textContent = third ? 'Camera: behind you' : 'Camera: your eyes' }
$('#camera').addEventListener('click', () => { third = !third; drawCamera() })
drawCamera()
$('#copy').addEventListener('click', async ({ currentTarget }) => {
  const url = new URL(location.pathname, location.origin), host = [...match!.players.values()].find(({ id }) => id === match!.host)
  url.searchParams.set('join', host?.name ?? line!.name)
  const button = currentTarget as HTMLElement
  await navigator.clipboard.writeText(url.href).then(() => { button.textContent = 'Copied' }, () => { prompt('Invite link', url.href) })
  setTimeout(() => { button.textContent = 'Copy invite link' }, 1600)
})
$('#help-open').addEventListener('click', () => { if (document.pointerLockElement) document.exitPointerLock(); letGo() })
$('#help').addEventListener('close', capture)
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) delete page.dataset.free
  else if (screen === 'play' && !paused && !dialogOpen() && page.dataset.free === undefined) setPaused(true)
})
addEventListener('blur', letGo)

const held = new Set<string>(), thumb = { x: 0, y: 0 }
const live = (): boolean => screen === 'play' && !paused && !dialogOpen()
addEventListener('keydown', (event) => {
  const { code } = event
  if (screen === 'play' && code === 'Escape' && !dialogOpen()) { if (!document.pointerLockElement) setPaused(!paused); return }
  if (!live() || event.ctrlKey || event.metaKey || event.altKey) return
  if (touch) setTouch(false)
  if (/^(Space|Arrow|Tab|Enter)/.test(code)) event.preventDefault()
  held.add(code)
  if (event.repeat) return
  if (code === 'Tab') { peeking = true; drawOverlays() } else if (code === 'KeyV') { third = !third; drawCamera() } else if (code === 'Enter') holding = true
})
addEventListener('keyup', ({ code }) => { held.delete(code); if (code === 'Tab' && peeking) { peeking = false; drawOverlays() } else if (code === 'Enter' && live()) release() })
canvas.addEventListener('contextmenu', (event) => event.preventDefault())

function setTouch(value: boolean): void { touch = value; page.toggleAttribute('data-touch', touch) }
function turn(dx: number, dy: number, speed: number): void { yaw -= dx * speed; pitch = Math.max(-1.5, Math.min(1.5, pitch - dy * speed)) }
let drag: { id: number; x: number; y: number } | null = null
canvas.addEventListener('pointerdown', (event) => {
  if (!live()) return
  if ((event.pointerType === 'touch') !== touch) setTouch(event.pointerType === 'touch')
  if (!touch) { holding = true; if (!document.pointerLockElement && page.dataset.free === undefined) { holding = false; capture(); return } }
  if (document.pointerLockElement || drag) return
  canvas.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
})
canvas.addEventListener('pointermove', (event) => {
  if (!live()) return
  // A captured mouse sometimes reports one absurd jump; drop it.
  if (document.pointerLockElement) { if (Math.abs(event.movementX) + Math.abs(event.movementY) < 500) turn(event.movementX, event.movementY, 0.0022) } else slide(event)
})
function slide(event: PointerEvent): void {
  if (drag?.id !== event.pointerId) return
  turn(event.clientX - drag.x, event.clientY - drag.y, touch ? 0.0058 : 0.004)
  drag.x = event.clientX
  drag.y = event.clientY
}
canvas.addEventListener('pointerup', (event) => { if (drag?.id === event.pointerId) drag = null; if (!touch && live()) release() })
canvas.addEventListener('pointercancel', () => { drag = null; holding = false; charging = 0 })

const toss = $('#throw')
let aiming: { id: number; x: number; y: number } | null = null
toss.addEventListener('pointerdown', (event) => { if (!live()) return; toss.setPointerCapture(event.pointerId); aiming = { id: event.pointerId, x: event.clientX, y: event.clientY }; holding = true })
toss.addEventListener('pointermove', (event) => { if (aiming?.id !== event.pointerId) return; turn(event.clientX - aiming.x, event.clientY - aiming.y, 0.0058); aiming.x = event.clientX; aiming.y = event.clientY })
toss.addEventListener('pointerup', () => { aiming = null; if (live()) release() })
toss.addEventListener('pointercancel', () => { aiming = null; holding = false; charging = 0 })
$('#jump').addEventListener('pointerdown', () => held.add('Space'))
for (const kind of ['pointerup', 'pointercancel', 'pointerleave'] as const) $('#jump').addEventListener(kind, () => held.delete('Space'))
stick.addEventListener('pointerdown', (event) => { stick.setPointerCapture(event.pointerId); lean(event) })
stick.addEventListener('pointermove', (event) => { if (stick.hasPointerCapture(event.pointerId)) lean(event) })
for (const kind of ['pointerup', 'pointercancel'] as const) stick.addEventListener(kind, () => { thumb.x = thumb.y = 0; stick.firstElementChild!.removeAttribute('style') })
function lean(event: PointerEvent): void {
  const { left, top, width } = stick.getBoundingClientRect(), x = (event.clientX - left) / width * 2 - 1, y = (event.clientY - top) / width * 2 - 1, by = 1 / Math.max(1, Math.hypot(x, y))
  thumb.x = x * by
  thumb.y = y * by
  ;(stick.firstElementChild as HTMLElement).style.transform = `translate(${thumb.x * 38}px, ${thumb.y * 38}px)`
}

function release(): void {
  if (!holding) return
  holding = false
  if (match?.phase === 'play' && cooling <= 0) {
    const { p, v } = throwFrom(me.p, me.v, yaw, pitch, charging)
    // Never start a ball on the far side of a wall you are leaning on.
    const start: V3 = space.clear([me.p[0], me.p[1] + EYE, me.p[2]], p) && !space.blocked(p, 0.2) ? p : [me.p[0], me.p[1] + EYE, me.p[2]]
    match.throwBall(match.me, ballCount += 1, start, v)
    cooling = THROW_MS / 1000
  }
  charging = 0
}

// --- Every step

function step(dt: number): void {
  if (!match) return
  clock += dt
  cooling -= dt
  if (holding) charging += dt
  const on = (...codes: string[]): number => Number(codes.some((code) => held.has(code))), looking = dt * 2.2
  yaw += (on('ArrowLeft') - on('ArrowRight')) * looking
  pitch = Math.max(-1.5, Math.min(1.5, pitch + (on('ArrowUp') - on('ArrowDown')) * looking))
  const ahead = on('KeyW') - on('KeyS') - thumb.y, across = on('KeyD') - on('KeyA') + thumb.x, by = 1 / Math.max(1, Math.hypot(ahead, across))
  const c = Math.cos(yaw), s = Math.sin(yaw), jump = held.has('Space'), stood = me.grounded
  if (screen === 'play') {
    const { padded } = moveBody(space, me, { x: (-s * ahead + c * across) * by, z: (-c * ahead - s * across) * by, jump }, dt, arena.gravity)
    if (padded) sounds.pad(); else if (jump && stood && !me.grounded) sounds.jump()
    if (me.p[1] < arena.floor) { stage!.burst([me.p[0], arena.floor + 1, me.p[2]], '#ffffff', 14, 7); spawn() }
  }

  const now = performance.now(), marks: Mark[] = [{ id: match.me, feet: me.p, v: me.v, safe: match.safe(match.me) }]
  for (const { id, bot } of match.players.values()) {
    if (id === match.me || (bot && match.hosting)) continue
    const at = glide(trails.get(id), now)
    if (at) { shown.set(id, at); marks.push({ id, feet: at.p, v: at.v, safe: match.safe(id) }) }
  }
  if (match.hosting) {
    const ids = [...match.players.values()].filter(({ bot }) => bot).map(({ id }) => id)
    for (const id of ids) { const pose = bots.pose(id); if (pose) marks.push({ id, feet: pose.p, v: pose.v, safe: match.safe(id) }) }
    bots.step(dt, ids, marks, match.phase === 'play')
    for (const id of ids) { const pose = bots.pose(id)!; shown.set(id, pose) }
  }

  for (const ball of [...balls]) {
    moveBall(space, ball, dt, arena.gravity, (at, { normal, solid }, hard) => {
      if (ball.bounces <= 4) stage!.splat(at, normal, Math.min(2.3, 0.75 + hard * 0.05) * (ball.bounces === 1 ? 1 : 0.6), COLORS[ball.look.color]!, solid)
      if (ball.bounces === 1) stage!.burst(at, COLORS[ball.look.color]!, 5, 3)
      sounds.bounce(near(at), hard)
    })
    if (ball.age > BALL_LIFE || ball.p[1] < arena.floor - 12) { removeBall(ball); continue }
    // Each browser judges only the balls it threw, so what you see hit is what counts.
    const mine = ball.owner === match.me || (match.hosting && match.players.get(ball.owner)?.bot)
    if (!mine || ball.spent || Math.hypot(...ball.v) < 4) continue
    const hit = marks.find((mark) => mark.id !== ball.owner && !mark.safe && hitsBody(ball.p, mark.feet))
    if (hit) { ball.spent = true; match.claimHit(ball.owner, ball.id, hit.id, [...ball.p], ball.bounces > 0) }
  }
  bumpBalls(balls)
}

/** People are drawn a moment in the past, between two places we really heard. */
function glide(trail: Array<{ at: number; pose: Pose }> | undefined, now: number): { p: V3; v: V3; yaw: number; pitch: number } | null {
  if (!trail?.length) return null
  const when = now - 110, after = trail.findIndex(({ at }) => at > when), last = trail[trail.length - 1]!
  if (after === 0) return trail[0]!.pose
  if (after < 0) { const late = Math.min(0.15, (when - last.at) / 1000), { p, v } = last.pose; return { ...last.pose, p: p.map((value, k) => value + v[k]! * late) as V3 } }
  const a = trail[after - 1]!, b = trail[after]!, t = (when - a.at) / Math.max(1, b.at - a.at)
  // A respawn is a jump, not a flight across the map.
  if (Math.hypot(a.pose.p[0] - b.pose.p[0], a.pose.p[2] - b.pose.p[2]) > 9) return b.pose
  const mix = (x: number, y: number): number => x + (y - x) * t, swing = Math.atan2(Math.sin(b.pose.yaw - a.pose.yaw), Math.cos(b.pose.yaw - a.pose.yaw))
  return { p: a.pose.p.map((value, k) => mix(value, b.pose.p[k]!)) as V3, v: b.pose.v, yaw: a.pose.yaw + swing * t, pitch: mix(a.pose.pitch, b.pose.pitch) }
}

function wave(): void {
  if (!match) return
  const round3 = (v: V3): V3 => v.map((value) => Math.round(value * 1000) / 1000) as V3
  const mine: Pose | null = screen === 'play' ? { p: round3(me.p), v: round3(me.v), yaw: Math.round(yaw * 1000) / 1000, pitch: Math.round(pitch * 1000) / 1000, n: count += 1 } : null
  match.tick(mine, match.hosting ? [...match.players.values()].flatMap(({ id, bot }) => { const pose = bot ? bots.pose(id) : null; return pose ? [{ id, pose: { ...pose, p: round3(pose.p), v: round3(pose.v) } }] : [] }) : [])
}

let lastStep = performance.now()
function advance(): void {
  const now = performance.now()
  let left = Math.min(0.25, (now - lastStep) / 1000)
  lastStep = now
  // Alone, pausing really stops the world. With others it cannot.
  if (match && !line && (paused || dialogOpen())) { match.endsAt += left * 1000; return }
  for (; left > 0; left -= 1 / 60) step(Math.min(left, 1 / 60))
}
// Browsers slow timers in hidden tabs, but not in workers; a host in another tab must keep the game going.
const beat = new Worker(URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${WAVE_MS})`], { type: 'text/javascript' })))
beat.onmessage = () => { if (document.hidden) advance(); if (match && (line || !paused)) wave() }

function look3d(dt: number): void {
  const { camera } = stage!
  if (screen === 'play' && match) {
    const eye: V3 = [me.p[0], me.p[1] + EYE, me.p[2]]
    camera.rotation.set(pitch, yaw, 0)
    if (third) {
      const c = Math.cos(pitch), back: V3 = [Math.sin(yaw) * c, -Math.sin(pitch) + 0.22, Math.cos(yaw) * c]
      let far = 0.4
      while (far < 4.6 && !space.blocked([eye[0] + back[0] * far, eye[1] + 0.4 + back[1] * far, eye[2] + back[2] * far], 0.3)) far += 0.2
      camera.position.set(eye[0] + back[0] * far, eye[1] + 0.4 + back[1] * far, eye[2] + back[2] * far)
    } else camera.position.set(...eye)
    stage!.present(null)
    stage!.hold(third || match.phase === 'results' || cooling > 0.08 ? null : look, holding ? 1 - Math.exp(-charging * 1.9) : 0)
    for (const { id, name, look: worn } of match.players.values()) {
      const mine = id === match.me
      const { avatar, label } = stage!.person(id, name, worn), at = mine ? { p: me.p, v: me.v, yaw, pitch } : shown.get(id)
      avatar.root.visible = !!at && (!mine || third)
      label.visible = !mine
      if (at) avatar.place(at.p, at.yaw, at.pitch, at.v, match.safe(id), stage!.time, dt)
    }
    for (const ball of balls) stage!.ball(ball.key, ball.look, ball.p, ball.v, dt)
  } else {
    const { from, to } = arena.view, around = calm.matches ? 0 : Math.sin(clock * 0.09) * 0.5, tall = camera.aspect < 1
    clock += dt
    const c = Math.cos(around), s = Math.sin(around)
    camera.position.set(from[0] * c - from[2] * s, from[1], from[0] * s + from[2] * c)
    camera.lookAt(to[0], to[1] - (tall ? 4 : 0), to[2])
    stage!.hold(null, 0)
    const wide = Math.tan(camera.fov * Math.PI / 360) * camera.aspect * 3.6
    if (screen === 'locker') stage!.present(look, tall ? 0 : -wide * 0.36, tall ? 1.25 : 0, tall ? 4.2 : 2.9)
    else stage!.present(look, tall ? 0 : wide * 0.5, tall ? 0.95 : -0.15, tall ? 4.6 : 3.6)
    if (screen === 'online') stage!.present(null)
  }
}

let before = performance.now(), second = ''
function frame(now: number): void {
  requestAnimationFrame(frame)
  if (!stage) return
  const spent = (now - before) / 1000, dt = Math.min(spent, 0.1)
  before = now
  advance()
  look3d(dt)
  if (match && screen === 'play') {
    const time = minutes(match.left)
    if (time !== second) { second = time; $('#time').textContent = time; if (match.phase === 'results') $('#scores-note').textContent = `Next up: ${MAPS[(MAP_IDS.indexOf(match.map) + 1) % MAPS.length]!.name} in ${Math.ceil(match.left / 1000)}`; else $('#scores-note').textContent = '' }
    hud.style.setProperty('--charge', String(holding ? Math.round((1 - Math.exp(-charging * 1.9)) * 100) : 0))
    hud.style.setProperty('--shown', holding ? '1' : '0')
    $('#debug').textContent = `${me.p.map((v) => v.toFixed(1)).join(' ')} balls ${balls.length} seen ${shown.size}`
  }
  stage.draw(dt, spent)
}

setTouch(touch)
try { stage = new Stage(canvas) } catch (error) {
  console.error('[paintball] stage failed', error)
  $('#broken').hidden = false
  $('#broken').textContent = 'This browser cannot draw 3D games. Try a newer one, or turn on hardware graphics.'
  $('#home').hidden = true
}
canvas.addEventListener('webglcontextlost', () => { setPaused(true) })
setMap(MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)]!)
if (stage) {
  readUrl()
  stage.resize()
  new ResizeObserver(() => stage!.resize()).observe(canvas)
  // Name tags are painted once, so the lettering has to be here first.
  void document.fonts.load('600 40px "Rubik Variable"')
  requestAnimationFrame(frame)
}
