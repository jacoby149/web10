import '@fontsource-variable/rubik'
import { dialogOpen } from '../../shared/play'
import { registerShareProvider } from '../../shared/share'
import { Bots, freeSpawn, type Mark } from './bots'
import { CLASSIC, COLORS, PARTS, randomLook, readLook, type Look } from './look'
import { buildMap, MAP_IDS, MAPS, type Arena } from './maps'
import { Match, THROW_MS, type Events } from './match'
import { connect, findLobbies, NetError, Notice, prepare, signIn, tabLine, type Line, type Lobby, type Trouble } from './net'
import { BALL_LIFE, BALLS_EACH, bumpBalls, EYE, GRAVITY, hitsBody, moveBall, moveBody, Space, throwFrom, type Ball, type Body, type V3 } from './physics'
import type { Pose } from './protocol'
import { isMuted, setMuted, sounds } from './sound'
import { Stage } from './stage'
import { computeStandings, DEFAULT_MINS, ordinal, rankDeltas, readRoundMins, streakCallout, summarizeLead, visibleBoardRows, type RoundMins, type StandingRow } from './standings'

type Screen = 'home' | 'locker' | 'online' | 'play'
const $ = <T extends Element = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!
const { body: page } = document
const canvas = $<HTMLCanvasElement>('#stage'), stick = $('#stick'), hud = $('#hud'), shout = $('#shout'), subShout = $('#sub-shout')
const radarCanvas = $<HTMLCanvasElement>('#radar'), radarCtx = radarCanvas.getContext('2d')!
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const narrow = matchMedia('(max-width: 640px)')
const WAVE_MS = 66
const CROWN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19 2 8l6 5 4-8 4 8 6-5-1 11H3z"/></svg>'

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

registerShareProvider(() => {
  const info = MAPS.find((m) => m.id === mapId) ?? MAPS[0]!
  const host = invited()
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('map', mapId)
  if (host) url.searchParams.set('join', host)
  const myRow = match ? computeStandings(playerEntries(), match.me).find((r) => r.isMe) : null
  const inMatch = Boolean(myRow && match)
  return {
    title: inMatch
      ? `${myRow!.points} pts on ${info.name} · web10 paintball`
      : `${info.name} · web10 paintball`,
    description: inMatch
      ? `Ranked ${ordinal(myRow!.rank)} · ${info.name} arena (${info.blurb})`
      : info.blurb,
    url: url.href,
    text: inMatch
      ? `Finished ${ordinal(myRow!.rank)} with ${myRow!.points} pts on ${info.name} in web10 paintball!`
      : host
        ? `Join me on ${info.name} in web10 paintball!`
        : `Playing ${info.name} in web10 paintball!`,
    liveLabel: 'Arena snapshot',
  }
})
let roundMins: RoundMins = DEFAULT_MINS
let look: Look = CLASSIC
let third = false
let boardCollapsed = false
let lockerSpin = 0

const me: Body = { p: [0, 0, 0], v: [0, 0, 0], grounded: false }
let yaw = 0, pitch = 0, count = 0, clock = 0
let charging = 0, holding = false, cooling = 0, chargeChiming = false
let hitShake = 0
let prevLeaderId: string | null = null
let cachedLeaderId: string | null = null
let hadSoleLeader = false
let prevRanks = new Map<string, number>()
let moveFlags = new Map<string, { dir: 'up' | 'down'; until: number }>()
let lastTickSec = -1
let wasGrounded = false, prevFallVy = 0

interface Flying extends Ball { key: string; look: Look }
const balls: Flying[] = []
let ballCount = 0
/** The last two places we heard for each person, to glide between. */
const trails = new Map<string, Array<{ at: number; pose: Pose }>>()
const shown = new Map<string, { p: V3; v: V3; yaw: number; pitch: number }>()

try { look = readLook(JSON.parse(localStorage.getItem('web10-paintball:look') ?? 'null')) ?? CLASSIC } catch { /* The classic cone will do. */ }
try { boardCollapsed = localStorage.getItem('web10-paintball:board') === '0' } catch { /* Stay open. */ }
const keepLook = (): void => { try { localStorage.setItem('web10-paintball:look', JSON.stringify(look)) } catch { /* It lasts until the page closes. */ } }

// --- Mute & board preference sync

function syncMute(): void {
  const off = isMuted()
  $('#mute').textContent = off ? 'Sound: off' : 'Sound: on'
  const barBtn = $('#mute-bar')
  barBtn.setAttribute('aria-pressed', String(off))
  barBtn.setAttribute('aria-label', off ? 'Unmute sound' : 'Mute sound')
}
function toggleMute(): void { setMuted(!isMuted()); syncMute() }
syncMute()

function syncBoardToggle(): void {
  $('#live-board').dataset.collapsed = String(boardCollapsed)
  $('#board-toggle').setAttribute('aria-expanded', String(!boardCollapsed))
}
function toggleBoard(): void {
  boardCollapsed = !boardCollapsed
  try { localStorage.setItem('web10-paintball:board', boardCollapsed ? '0' : '1') } catch { /* Session only. */ }
  syncBoardToggle()
}
syncBoardToggle()

// --- Address and screens

function writeUrl(push: boolean): void {
  const url = new URL(location.href), set = (key: string, value: string | null): void => { if (value) url.searchParams.set(key, value); else url.searchParams.delete(key) }
  set('screen', screen === 'locker' || screen === 'online' ? screen : null)
  set('map', mapId)
  set('mins', roundMins === DEFAULT_MINS ? null : String(roundMins))
  if (screen !== 'online' && !line) set('join', null)
  if (url.href !== location.href) history[push ? 'pushState' : 'replaceState'](null, '', url)
}

function show(next: Screen, push = true): void {
  screen = next
  page.dataset.screen = next
  if (next === 'online') openOnline(); else clearInterval(lobbyTimer)
  if (next === 'locker') { lockerSpin = 0; drawLocker() }
  writeUrl(push)
}

function readUrl(): void {
  const query = new URLSearchParams(location.search), wanted = query.get('screen'), map = query.get('map')
  if (match) leave(false)
  setRoundMins(readRoundMins(query.get('mins')), false)
  if (map && MAP_IDS.includes(map) && map !== mapId) setMap(map)
  show(query.has('join') || wanted === 'online' ? 'online' : wanted === 'locker' ? 'locker' : 'home', false)
}
addEventListener('popstate', readUrl)
for (const button of document.querySelectorAll<HTMLElement>('[data-go]')) button.addEventListener('click', () => show(button.dataset.go as Screen))

function setRoundMins(mins: RoundMins, syncUrl = true): void {
  roundMins = mins
  for (const button of document.querySelectorAll<HTMLButtonElement>('#round-pick button')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.mins) === mins))
  }
  $<HTMLSelectElement>('#own-mins').value = String(mins)
  if (syncUrl) writeUrl(false)
}
for (const button of document.querySelectorAll<HTMLButtonElement>('#round-pick button')) {
  button.addEventListener('click', () => setRoundMins(readRoundMins(button.dataset.mins)))
}
$('#own-mins').addEventListener('change', ({ target }) => setRoundMins(readRoundMins((target as HTMLSelectElement).value)))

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

function playerEntries() {
  return [...match!.players.values()].map((p) => ({
    id: p.id, name: p.name, color: p.look.color, bot: p.bot, slot: p.slot,
    points: p.points, taken: p.taken, banks: p.banks, streak: p.streak, bestStreak: p.bestStreak,
  }))
}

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
    stage!.burst(at, color, bank ? 22 : 16, bank ? 7.2 : 6)
    if (on === match!.me) {
      sounds.hitMe()
      me.v = [...push]
      me.grounded = false
      mess(color)
      showHitDir(push, color)
      if (!calm.matches) hitShake = 0.24
      if (thrower && !shout.textContent) say('', `Splatted by ${thrower.name}`, 1200)
      navigator.vibrate?.(45)
    } else {
      sounds.splat(near(at))
      stage!.person(on, victim?.name ?? '', victim?.look ?? CLASSIC, victim?.points ?? 0, false).avatar.splat(color)
    }
    if (victim?.bot && match!.hosting) bots.push(on, push)
    if (by === match!.me) {
      const streak = thrower?.streak ?? 1
      sounds.point(bank)
      if (streak >= 2) sounds.streak(streak)
      showHitMark(bank)
      showPop(bank ? '+2 BANK!' : '+1', bank)
      const callout = streakCallout(streak, bank)
      say(callout.title, callout.sub)
    }
    if (thrower && victim) {
      feed(thrower.name, color, victim.name, COLORS[victim.look.color]!, bank ? '+2 bank' : undefined)
    }
    drawScores(true)
  },
  table() {
    if (match!.map !== mapId) setMap(match!.map)
    const ids = new Set(match!.players.keys())
    stage!.keep(ids)
    for (const id of trails.keys()) if (!ids.has(id)) { trails.delete(id); shown.delete(id) }
    if (screen !== 'play' && match!.ready) { waiting(null); enter() }
    if (phase !== match!.phase || round !== match!.round) turnPhase()
    if (line) shareGame()
    drawScores(false)
  },
  posed(id, pose) { const trail = trails.get(id) ?? []; trail.push({ at: performance.now(), pose }); if (trail.length > 6) trail.shift(); trails.set(id, trail) },
  ended(why) { if (match?.ready || screen === 'play') { stopMatch(); show('online'); joinProblem = true; note.textContent = why === 'lost' ? 'The connection to that game was lost.' : TROUBLE[why] } else fail(why) },
}

let phase = 'play', round = 1
function resetScoreTracking(): void {
  prevLeaderId = null
  cachedLeaderId = null
  hadSoleLeader = false
  prevRanks = new Map()
  moveFlags = new Map()
  lastTickSec = -1
}

function begin(host?: string): void {
  stopMatch(true)
  phase = 'play'
  round = 1
  resetScoreTracking()
  console.log('[paintball] begin', { host: host ?? 'solo', map: mapId, mins: roundMins })
  match = new Match({ me: line?.me ?? 'me', name: line?.name ?? 'You', look, maps: MAP_IDS, map: mapId, wire: line?.wire ?? null, durationMs: roundMins * 60_000, events }, host)
}

function enter(): void {
  spawn()
  show('play')
  $('#feed').replaceChildren()
  $('#copy').hidden = !line
  $('#restart-solo').hidden = !!line
  if (line) shareGame()
  drawScores(false)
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
  if (phase === 'results') {
    sounds.end()
    holding = false
    stage?.setArc(null)
  } else {
    resetScoreTracking()
    spawn()
    balls.length = 0
    stage!.wipe()
    $('#feed').replaceChildren()
  }
  drawScores(false)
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
  resetScoreTracking()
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

let shoutTimer = 0, hitMarkTimer = 0, hitDirTimer = 0, popTimer = 0
function say(title: string, sub = '', ms = 1150): void {
  if (title) { shout.textContent = ''; void shout.offsetWidth; shout.textContent = title }
  subShout.textContent = sub
  clearTimeout(shoutTimer)
  shoutTimer = window.setTimeout(() => { shout.textContent = ''; subShout.textContent = '' }, ms)
}
function showHitMark(bank: boolean): void {
  const el = $('#hit-mark')
  el.removeAttribute('data-show')
  void el.getBoundingClientRect()
  el.setAttribute('data-show', bank ? 'bank' : 'hit')
  clearTimeout(hitMarkTimer)
  hitMarkTimer = window.setTimeout(() => el.removeAttribute('data-show'), 360)
}
function showHitDir(push: V3, color: string): void {
  // push points away from the thrower toward us, so the thrower is in direction -push.
  const fromX = -push[0], fromZ = -push[2]
  const worldAngle = Math.atan2(-fromX, -fromZ)
  const rel = worldAngle - yaw
  const deg = -rel * 180 / Math.PI
  const el = $('#hit-dir')
  el.style.setProperty('--dir-deg', `${deg.toFixed(1)}deg`)
  el.style.setProperty('--dir-color', color === '#39324a' ? '#ff3b6b' : color)
  el.removeAttribute('data-show')
  void el.getBoundingClientRect()
  el.setAttribute('data-show', 'true')
  clearTimeout(hitDirTimer)
  hitDirTimer = window.setTimeout(() => el.removeAttribute('data-show'), 680)
}
function showPop(text: string, bank: boolean): void {
  const el = $('#pop')
  el.textContent = text
  el.removeAttribute('data-show')
  void el.offsetWidth
  el.setAttribute('data-show', bank ? 'bank' : 'hit')
  clearTimeout(popTimer)
  popTimer = window.setTimeout(() => { el.removeAttribute('data-show'); el.textContent = '' }, bank ? 860 : 660)
}
function feed(by: string, a: string, on: string, b: string, tag?: string, tagClass?: string): void {
  const item = document.createElement('li')
  const name = (text: string, color: string): HTMLElement => { const made = document.createElement('b'); made.textContent = text; made.style.setProperty('--c', color === '#39324a' ? '#a99bd0' : color); return made }
  if (on) item.append(name(by, a), ' splatted ', name(on, b))
  else item.append(name(by, a))
  if (tag) {
    const em = document.createElement('em')
    em.textContent = tag
    if (tagClass) em.className = tagClass
    item.append(em)
  }
  $('#feed').append(item)
  while ($('#feed').children.length > 3) $('#feed').firstElementChild!.remove()
  setTimeout(() => item.remove(), 4200)
}
function mess(color: string): void {
  for (let i = 0; i < 4; i += 1) {
    const blob = document.createElement('i')
    blob.style.cssText = `--c:${color};--s:${70 + Math.random() * 110}px;left:${Math.random() * 90 - 5}%;top:${Math.random() * 85 - 5}%`
    $('#mess').append(blob)
    setTimeout(() => blob.remove(), 1900)
  }
}

// --- Standings & full scoreboard

function buildLiveRow(row: StandingRow, now: number): HTMLLIElement {
  const li = document.createElement('li')
  const classes = ['board-row']
  if (row.isMe) classes.push('me')
  if (row.isLeader) classes.push('leader')
  li.className = classes.join(' ')
  li.style.setProperty('--c', COLORS[row.color]!)
  li.style.setProperty('--share', row.barShare.toFixed(3))

  const move = moveFlags.get(row.id)
  if (move && move.until > now) li.dataset.move = move.dir

  const rankEl = document.createElement('span')
  rankEl.className = 'b-rank'
  if (row.isLeader) rankEl.innerHTML = CROWN_SVG
  else rankEl.textContent = String(row.rank)

  const dotEl = document.createElement('span')
  dotEl.className = 'b-dot'

  const nameEl = document.createElement('span')
  nameEl.className = 'b-name'
  nameEl.textContent = row.isMe && line ? `${row.name} (you)` : row.name
  if (move && move.until > now) {
    const arrow = document.createElement('span')
    arrow.className = `b-move ${move.dir}`
    arrow.textContent = move.dir === 'up' ? '▲' : '▼'
    nameEl.append(arrow)
  }

  const deltaEl = document.createElement('span')
  deltaEl.className = `b-delta ${row.isLeader ? (row.leadMargin > 0 ? 'lead' : 'tie') : 'behind'}`
  deltaEl.textContent = row.deltaLabel || '—'

  const ptsEl = document.createElement('span')
  ptsEl.className = 'b-pts'
  ptsEl.textContent = String(row.points)

  li.append(rankEl, dotEl, nameEl, deltaEl, ptsEl)
  return li
}

function drawPodium(rows: readonly StandingRow[]): void {
  const podium = $('#podium')
  const showPod = match?.phase === 'results' && rows.length > 0
  podium.hidden = !showPod
  if (!showPod) return
  // Order visually: 2nd, 1st, 3rd
  const order = [rows[1], rows[0], rows[2]].filter((r): r is StandingRow => !!r)
  podium.replaceChildren(...order.map((row) => {
    const slot = document.createElement('div')
    slot.className = `pod-step p${Math.min(3, row.place)}`
    slot.style.setProperty('--c', COLORS[row.color]!)
    const nameEl = document.createElement('span')
    nameEl.className = 'pod-name'
    nameEl.textContent = row.isMe && line ? `${row.name} (you)` : row.name
    const barEl = document.createElement('div')
    barEl.className = 'pod-bar'
    barEl.textContent = String(row.place)
    const ptsEl = document.createElement('span')
    ptsEl.className = 'pod-pts'
    ptsEl.textContent = `${row.points} pts`
    slot.append(nameEl, barEl, ptsEl)
    return slot
  }))
}

function drawScores(fromSplat: boolean): void {
  if (!match) return
  const rows = computeStandings(playerEntries(), match.me)
  const meRow = rows.find((r) => r.isMe)
  const now = performance.now()

  // Track rank movement & lead changes
  if (fromSplat) {
    const deltas = rankDeltas(prevRanks, rows)
    for (const [id, diff] of deltas) moveFlags.set(id, { dir: diff > 0 ? 'up' : 'down', until: now + 2200 })

    const top = rows[0]
    const soleLeaderNow = !!top && top.isLeader && top.leadMargin > 0
    if (soleLeaderNow && top) {
      const changed = top.id !== prevLeaderId || !hadSoleLeader
      if (changed && prevLeaderId !== null && match.phase === 'play') {
        const myLead = top.id === match.me
        if (myLead) {
          sounds.lead()
          say('In the lead!', `+${top.leadMargin} ahead`, 1350)
          feed('You', COLORS[top.color]!, '', '', 'took the lead', 'lead-tag')
        } else {
          if (prevLeaderId === match.me) sounds.behind()
          feed(top.name, COLORS[top.color]!, '', '', 'took the lead', 'lead-tag')
        }
      }
      prevLeaderId = top.id
      hadSoleLeader = true
    } else if (top && top.points > 0) {
      hadSoleLeader = false
    }
  }
  prevRanks = new Map(rows.map((r) => [r.id, r.rank]))
  cachedLeaderId = rows[0]?.isLeader ? rows[0].id : null

  // Keep `#rank` text matching `shared/leaderboard.ts` regex `/·\s*(\d+)/`.
  $('#rank').textContent = `${ordinal(meRow?.rank ?? 1)} · ${meRow?.points ?? 0}`

  // Live standings HUD
  const summary = summarizeLead(rows)
  const pill = $('#lead-pill')
  pill.textContent = summary.text
  pill.dataset.tone = summary.tone
  const shownRows = visibleBoardRows(rows, narrow.matches ? 4 : 8)
  $('#board-rows').replaceChildren(...shownRows.map((row) => buildLiveRow(row, now)))

  // Full scoreboard table
  drawPodium(rows)
  $('#table').replaceChildren(...rows.map((row) => {
    const item = document.createElement('li')
    item.className = [row.isMe ? 'me' : '', row.isLeader ? 'leader' : ''].filter(Boolean).join(' ')
    item.style.setProperty('--c', COLORS[row.color]!)

    const rankEl = document.createElement('span')
    rankEl.className = 't-rank'
    rankEl.textContent = String(row.rank)

    const who = document.createElement('span')
    who.className = 't-who'
    const nameEl = document.createElement('span')
    nameEl.className = 't-name'
    nameEl.textContent = row.isMe && line ? `${row.name} (you)` : row.name
    who.append(nameEl)
    if (row.bot) {
      const botTag = document.createElement('span')
      botTag.className = 't-bot'
      botTag.textContent = 'bot'
      who.append(botTag)
    }

    const score = document.createElement('strong')
    score.textContent = String(row.points)

    const banks = document.createElement('span')
    banks.className = 'stat'
    banks.textContent = String(row.banks)

    const taken = document.createElement('span')
    taken.className = 'stat'
    taken.textContent = String(row.taken)

    const best = document.createElement('span')
    best.className = 'stat'
    best.textContent = String(row.bestStreak)

    item.append(rankEl, who, score, banks, taken, best)
    return item
  }))
}

function drawOverlays(): void {
  const results = match?.phase === 'results' && screen === 'play'
  $('#scores').hidden = paused || !(results || peeking)
  $('#scores').toggleAttribute('data-peek', !results && !touch)
  $('#paused').hidden = !paused
  $('#next-now').hidden = !(results && match?.hosting)
  if (results) {
    const rows = computeStandings(playerEntries(), match!.me)
    const best = rows[0]!
    $('#scores-title').textContent = best.isMe && best.leadMargin > 0 ? 'You win!' : best.isMe ? 'Tied for 1st!' : `${best.name} wins!`
  } else {
    $('#scores-title').textContent = 'Scores'
  }
}

// --- Mini-radar

function drawRadar(): void {
  if (!match || !radarCtx || touch || screen !== 'play') return
  const w = radarCanvas.width, h = radarCanvas.height, r = w / 2 - 4, cx = w / 2, cy = h / 2, range = 36
  radarCtx.clearRect(0, 0, w, h)
  // Soft rings
  radarCtx.strokeStyle = 'rgba(255,255,255,0.16)'
  radarCtx.lineWidth = 1
  for (const frac of [0.35, 0.7]) {
    radarCtx.beginPath()
    radarCtx.arc(cx, cy, r * frac, 0, Math.PI * 2)
    radarCtx.stroke()
  }
  // Forward cone matching camera yaw
  radarCtx.fillStyle = 'rgba(255,255,255,0.09)'
  radarCtx.beginPath()
  radarCtx.moveTo(cx, cy)
  radarCtx.arc(cx, cy, r * 0.92, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55)
  radarCtx.closePath()
  radarCtx.fill()

  const leaderId = cachedLeaderId
  const c = Math.cos(yaw), s = Math.sin(yaw)
  for (const player of match.players.values()) {
    if (player.id === match.me) continue
    const at = shown.get(player.id)
    if (!at) continue
    const dx = at.p[0] - me.p[0], dz = at.p[2] - me.p[2]
    // Rotate into player's local view: ahead = -z, right = +x
    const lx = dx * c - dz * s
    const lz = dx * s + dz * c
    const dist = Math.hypot(lx, lz)
    const clamped = Math.min(r - 7, (dist / range) * (r - 7))
    const scale = dist > 0.001 ? clamped / dist : 0
    const px = cx + lx * scale
    const py = cy + lz * scale
    const isLeader = player.id === leaderId
    if (isLeader) {
      radarCtx.strokeStyle = '#ffd21f'
      radarCtx.lineWidth = 2.5
      radarCtx.beginPath()
      radarCtx.arc(px, py, 7, 0, Math.PI * 2)
      radarCtx.stroke()
    }
    radarCtx.fillStyle = COLORS[player.look.color]!
    radarCtx.beginPath()
    radarCtx.arc(px, py, isLeader ? 4.5 : 4, 0, Math.PI * 2)
    radarCtx.fill()
    radarCtx.strokeStyle = '#1d1730'
    radarCtx.lineWidth = 1.2
    radarCtx.stroke()
  }
  // Self chevron
  radarCtx.fillStyle = '#fff'
  radarCtx.beginPath()
  radarCtx.moveTo(cx, cy - 6)
  radarCtx.lineTo(cx + 4.5, cy + 4)
  radarCtx.lineTo(cx, cy + 2)
  radarCtx.lineTo(cx - 4.5, cy + 4)
  radarCtx.closePath()
  radarCtx.fill()
}

// --- Pausing and the mouse

function capture(): void {
  if (touch || screen !== 'play' || paused) return
  const refused = (): void => { page.dataset.free = '' }
  try { (canvas.requestPointerLock() as Promise<void> | undefined)?.catch(refused) } catch { refused() }
}
function letGo(): void { held.clear(); holding = false; charging = 0; chargeChiming = false; thumb.x = thumb.y = 0; stick.firstElementChild!.removeAttribute('style'); stage?.setArc(null) }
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
$('#restart-solo').addEventListener('click', () => { if (!line) { begin(); enter() } })
$('#next-now').addEventListener('click', () => { match?.skipResults() })
$('#leave').addEventListener('click', () => leave())
$('#clock').addEventListener('click', () => { peeking = !peeking; drawOverlays() })
$('#board-peek').addEventListener('click', () => { peeking = !peeking; drawOverlays() })
$('#board-toggle').addEventListener('click', () => toggleBoard())
$('#scores').addEventListener('click', (event) => { if ((event.target as HTMLElement).closest('#next-now')) return; if (match?.phase === 'play') { peeking = false; drawOverlays() } })
$('#mute').addEventListener('click', toggleMute)
$('#mute-bar').addEventListener('click', toggleMute)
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
narrow.addEventListener('change', () => drawScores(false))

const held = new Set<string>(), thumb = { x: 0, y: 0 }
const live = (): boolean => screen === 'play' && !paused && !dialogOpen()
addEventListener('keydown', (event) => {
  const { code } = event
  if (code === 'KeyM' && !dialogOpen() && !event.ctrlKey && !event.metaKey && !event.altKey) { toggleMute(); return }
  if (screen === 'play' && code === 'Escape' && !dialogOpen()) { if (!document.pointerLockElement) setPaused(!paused); return }
  if (!live() || event.ctrlKey || event.metaKey || event.altKey) return
  if (touch) setTouch(false)
  if (/^(Space|Arrow|Tab|Enter)/.test(code)) event.preventDefault()
  held.add(code)
  if (event.repeat) return
  if (code === 'Tab') { peeking = true; drawOverlays() }
  else if (code === 'KeyV') { third = !third; drawCamera() }
  else if (code === 'KeyL') toggleBoard()
  else if (code === 'Enter') { holding = true; chargeChiming = false }
})
addEventListener('keyup', ({ code }) => { held.delete(code); if (code === 'Tab' && peeking) { peeking = false; drawOverlays() } else if (code === 'Enter' && live()) release() })
canvas.addEventListener('contextmenu', (event) => event.preventDefault())

function setTouch(value: boolean): void { touch = value; page.toggleAttribute('data-touch', touch) }
function turn(dx: number, dy: number, speed: number): void { yaw -= dx * speed; pitch = Math.max(-1.5, Math.min(1.5, pitch - dy * speed)) }
let drag: { id: number; x: number; y: number } | null = null
let lockerDrag: { id: number; x: number } | null = null
canvas.addEventListener('pointerdown', (event) => {
  if (screen === 'locker' && !dialogOpen()) {
    canvas.setPointerCapture(event.pointerId)
    lockerDrag = { id: event.pointerId, x: event.clientX }
    return
  }
  if (!live()) return
  if ((event.pointerType === 'touch') !== touch) setTouch(event.pointerType === 'touch')
  if (!touch) { holding = true; chargeChiming = false; if (!document.pointerLockElement && page.dataset.free === undefined) { holding = false; capture(); return } }
  if (document.pointerLockElement || drag) return
  canvas.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
})
canvas.addEventListener('pointermove', (event) => {
  if (lockerDrag?.id === event.pointerId) {
    lockerSpin += (event.clientX - lockerDrag.x) * 0.014
    lockerDrag.x = event.clientX
    return
  }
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
canvas.addEventListener('pointerup', (event) => {
  if (lockerDrag?.id === event.pointerId) { lockerDrag = null; return }
  if (drag?.id === event.pointerId) drag = null
  if (!touch && live()) release()
})
canvas.addEventListener('pointercancel', () => { lockerDrag = null; drag = null; holding = false; charging = 0; chargeChiming = false; stage?.setArc(null) })

const toss = $('#throw')
let aiming: { id: number; x: number; y: number } | null = null
toss.addEventListener('pointerdown', (event) => { if (!live()) return; toss.setPointerCapture(event.pointerId); aiming = { id: event.pointerId, x: event.clientX, y: event.clientY }; holding = true; chargeChiming = false })
toss.addEventListener('pointermove', (event) => { if (aiming?.id !== event.pointerId) return; turn(event.clientX - aiming.x, event.clientY - aiming.y, 0.0058); aiming.x = event.clientX; aiming.y = event.clientY })
toss.addEventListener('pointerup', () => { aiming = null; if (live()) release() })
toss.addEventListener('pointercancel', () => { aiming = null; holding = false; charging = 0; chargeChiming = false; stage?.setArc(null) })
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
  stage?.setArc(null)
  if (match?.phase === 'play' && cooling <= 0) {
    const { p, v } = throwFrom(me.p, me.v, yaw, pitch, charging)
    // Never start a ball on the far side of a wall you are leaning on.
    const start: V3 = space.clear([me.p[0], me.p[1] + EYE, me.p[2]], p) && !space.blocked(p, 0.2) ? p : [me.p[0], me.p[1] + EYE, me.p[2]]
    match.throwBall(match.me, ballCount += 1, start, v)
    cooling = THROW_MS / 1000
  }
  charging = 0
  chargeChiming = false
}

// --- Trajectory preview

function sampleArc(): V3[] {
  const { p, v } = throwFrom(me.p, me.v, yaw, pitch, charging)
  const pos: V3 = [...p], vel: V3 = [...v], points: V3[] = []
  const stepDt = 0.045, drag = Math.exp(-0.25 * stepDt)
  for (let i = 0; i < 14 && points.length < 7; i += 1) {
    vel[1] -= GRAVITY * arena.gravity * stepDt
    vel[0] *= drag; vel[1] *= drag; vel[2] *= drag
    pos[0] += vel[0] * stepDt; pos[1] += vel[1] * stepDt; pos[2] += vel[2] * stepDt
    if (space.blocked(pos, 0.24)) break
    if (i % 2 === 1) points.push([pos[0], pos[1], pos[2]])
  }
  return points
}

// --- Every step

function step(dt: number): void {
  if (!match) return
  clock += dt
  cooling -= dt
  if (holding) {
    charging += dt
    const pct = 1 - Math.exp(-charging * 1.9)
    if (pct >= 0.95 && !chargeChiming) { chargeChiming = true; sounds.fullCharge() }
  }
  const on = (...codes: string[]): number => Number(codes.some((code) => held.has(code))), looking = dt * 2.2
  yaw += (on('ArrowLeft') - on('ArrowRight')) * looking
  pitch = Math.max(-1.5, Math.min(1.5, pitch + (on('ArrowUp') - on('ArrowDown')) * looking))
  const ahead = on('KeyW') - on('KeyS') - thumb.y, across = on('KeyD') - on('KeyA') + thumb.x, by = 1 / Math.max(1, Math.hypot(ahead, across))
  const c = Math.cos(yaw), s = Math.sin(yaw), jump = held.has('Space'), stood = me.grounded
  if (screen === 'play') {
    const { padded } = moveBody(space, me, { x: (-s * ahead + c * across) * by, z: (-c * ahead - s * across) * by, jump }, dt, arena.gravity)
    if (padded) { sounds.pad(); if (!calm.matches) stage?.setBoost(7.5) }
    else if (jump && stood && !me.grounded) sounds.jump()
    if (!wasGrounded && me.grounded && prevFallVy < -14) stage?.burst([me.p[0], me.p[1] + 0.1, me.p[2]], '#ffffff', 6, 3.2)
    wasGrounded = me.grounded
    prevFallVy = me.v[1]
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
    hitShake = Math.max(0, hitShake - dt)
    const shakeAmt = hitShake > 0 ? hitShake * 0.65 : 0
    const eye: V3 = [me.p[0] + (Math.random() - 0.5) * shakeAmt, me.p[1] + EYE + (Math.random() - 0.5) * shakeAmt, me.p[2]]
    camera.rotation.set(pitch, yaw, 0)
    if (third) {
      const c = Math.cos(pitch), back: V3 = [Math.sin(yaw) * c, -Math.sin(pitch) + 0.22, Math.cos(yaw) * c]
      let far = 0.4
      while (far < 4.6 && !space.blocked([eye[0] + back[0] * far, eye[1] + 0.4 + back[1] * far, eye[2] + back[2] * far], 0.3)) far += 0.2
      camera.position.set(eye[0] + back[0] * far, eye[1] + 0.4 + back[1] * far, eye[2] + back[2] * far)
    } else camera.position.set(...eye)
    stage!.present(null)
    const pct = holding ? 1 - Math.exp(-charging * 1.9) : 0
    stage!.hold(third || match.phase === 'results' || cooling > 0.08 ? null : look, pct)
    if (holding && match.phase === 'play' && !paused) stage!.setArc(sampleArc(), COLORS[look.color]!)
    else stage!.setArc(null)
    const leaderId = cachedLeaderId
    for (const { id, name, look: worn, points } of match.players.values()) {
      const mine = id === match.me
      const { avatar, label } = stage!.person(id, name, worn, points, id === leaderId), at = mine ? { p: me.p, v: me.v, yaw, pitch } : shown.get(id)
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
    stage!.setArc(null)
    const wide = Math.tan(camera.fov * Math.PI / 360) * camera.aspect * 3.6
    if (screen === 'locker') stage!.present(look, tall ? 0 : -wide * 0.36, tall ? 1.25 : 0, tall ? 4.2 : 2.9, lockerSpin)
    else stage!.present(look, tall ? 0 : wide * 0.5, tall ? 0.95 : -0.15, tall ? 4.6 : 3.6, 0)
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
    const left = match.left, time = minutes(left)
    const urgent = match.phase === 'play' && left <= 10_000
    $('#clock').dataset.urgent = String(urgent)
    if (urgent) {
      const sec = Math.ceil(left / 1000)
      if (sec !== lastTickSec && sec > 0) { lastTickSec = sec; sounds.tick(sec <= 3) }
    }
    if (time !== second) {
      second = time
      $('#time').textContent = time
      if (match.phase === 'results') $('#scores-note').textContent = `Next up: ${MAPS[(MAP_IDS.indexOf(match.map) + 1) % MAPS.length]!.name} in ${Math.ceil(left / 1000)}s`
      else $('#scores-note').textContent = ''
    }
    const pct = holding ? Math.round((1 - Math.exp(-charging * 1.9)) * 100) : 0
    hud.style.setProperty('--charge', String(pct))
    hud.style.setProperty('--shown', holding ? '1' : '0')
    hud.style.setProperty('--ring-color', pct >= 90 ? '#ff3b6b' : pct >= 60 ? '#ffd21f' : pct >= 30 ? '#b7ec2f' : '#ffffff')
    hud.dataset.safe = String(match.safe(match.me))
    drawRadar()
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
