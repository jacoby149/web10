import type { DataConnection, Peer as PeerType } from 'peerjs'
import type { Match, Wire } from './match'
import { MAP_IDS } from './maps'
import { SEATS } from './protocol'

const SERVICE = 'web10_paintball_lobbies', LABEL = 'web10-paintball'
const OPS = ['create', 'readAll', 'updateOwn', 'deleteOwn']
/** A lobby says "still here" this often, and is forgotten after missing three. */
const BEAT_MS = 20_000, STALE_S = 65

const local = /(^|\.)localhost$|^127\.0\.0\.1$/.test(location.hostname), dev = /(^|\.)dev\.web10\.app$/.test(location.hostname)
const at = (name: string): string => local ? `http://${name}.localhost` : dev ? `https://${name}.dev.web10.app` : `https://${name}.web10.app`
const API = at('api'), AUTH = at('auth'), RTC = new URL(at('rtc')).host, NODE = new URL(API).hostname

interface Client {
  state: { token: string | null }
  readToken(): { provider: string; username: string; site?: string } | null
  contractRequest(contracts: unknown[], origin: string, done: (answer: { status: string }) => void): unknown
  verifyAccess(want: { services: string[]; operations: string[] }): Promise<{ status: string }>
  create(service: string, body: object, options: { groups: string[] }): Promise<{ doc_id: string }>
  update(id: string, body: object, options: { groups: string[] }): Promise<unknown>
  delete(id: string): Promise<unknown>
  signOut(): void
}
interface Sdk { createV3Client(options: object): Client; openAuthPortal(origin: string): Window | null; authListen(done: () => void): () => void }

export interface Lobby { host: string; map: string; people: number; left: number }
export type Trouble = 'popup' | 'denied' | 'tab' | 'offline' | 'closed'
export class NetError extends Error { constructor(readonly why: Trouble) { super(why) } }

/** Open lobbies live on web10's public discover board, so looking around needs no login. */
export async function findLobbies(): Promise<Lobby[]> {
  const sql = `SELECT author_key, body, dateDiff('second', updated_at, now64(3, 'UTC')) AS age FROM ${SERVICE} WHERE updated_at > now64(3, 'UTC') - INTERVAL ${STALE_S} SECOND ORDER BY updated_at DESC LIMIT 60`
  const response = await fetch(`${API}/v3/query`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, groups: [`${NODE}/groups/web10/discover`] }), signal: AbortSignal.timeout(9000) })
  if (!response.ok) throw new NetError('offline')
  const { rows } = await response.json() as { rows: Array<{ author_key?: unknown; body?: unknown; age?: unknown }> }
  const seen = new Set<string>()
  return rows.flatMap(({ author_key: host, body, age }) => {
    const lobby = (typeof body === 'string' ? safe(body) : body) as { map?: unknown; people?: unknown; left?: unknown; site?: unknown; open?: unknown } | null
    // The row's author is who the node says wrote it; the body is only what they claim.
    if (typeof host !== 'string' || !/^[\w.@+-]{1,64}$/.test(host) || seen.has(host) || !lobby || typeof lobby !== 'object') return []
    seen.add(host)
    const { map, people, left, site, open } = lobby
    if (open !== true || typeof map !== 'string' || !MAP_IDS.includes(map) || !Number.isInteger(people) || (people as number) < 1 || (people as number) > SEATS || typeof left !== 'number' || site !== location.hostname) return []
    return [{ host, map, people: people as number, left: Math.max(0, left - (Number(age) || 0) * 1000) }]
  })
}
const safe = (text: string): unknown => { try { return JSON.parse(text) } catch { return null } }

let sdk: Promise<{ web10: Sdk; client: Client }> | null = null
/** Loading the client announces this page to the node, so it waits until someone wants company. */
function load(): Promise<{ web10: Sdk; client: Client }> {
  sdk ??= import('../../../sdk/dist/wapi.js').then(() => {
    const { web10 } = window as unknown as { web10: Sdk }
    return { web10, client: web10.createV3Client({ apiOrigin: API, rtcServer: RTC }) }
  })
  return sdk
}

let approved = false
/** Call when the online screen opens: popups are only allowed straight from a click, so the slow parts happen first. */
export async function prepare(): Promise<{ name: string } | null> {
  const { client } = await load()
  const token = client.readToken()
  if (!token) { approved = false; return null }
  approved = await client.verifyAccess({ services: [SERVICE], operations: OPS }).then(({ status }) => status === 'ok', () => false)
  return approved ? { name: token.username } : null
}

export async function signIn(): Promise<void> {
  const { web10, client } = await load()
  if (approved && client.readToken()) return
  await new Promise<void>((done, fail) => {
    const popup = web10.openAuthPortal(AUTH)
    if (!popup) { fail(new NetError('popup')); return }
    let yes = false
    const finish = (error?: NetError): void => { stop(); clearInterval(watch); if (error) fail(error); else { approved = true; done() } }
    const check = (): void => { if (yes && client.readToken()) finish() }
    const stop = web10.authListen(check)
    let shut = 0
    const watch = setInterval(() => { check(); if (popup.closed && (shut += 1) > 6) finish(new NetError('denied')) }, 400)
    client.contractRequest([{ kind: 'app', app_origin: location.origin, permissions: { [SERVICE]: OPS } }], AUTH, ({ status }) => { if (status === 'approved') { yes = true; check() } else finish(new NetError('denied')) })
  })
}

export interface Line { me: string; name: string; wire: Wire; idOf(user: string): string; attach(match: Match): void; close(): void }

/** Joins web10's signaling and turns peer connections into the plain road the match uses. */
export async function connect(trouble: (why: Trouble) => void): Promise<Line> {
  const [{ client }, { Peer }, rtc] = await Promise.all([load(), import('peerjs'), import('../../../sdk/dist/rtc/index.js')])
  const token = client.readToken()
  if (!token) throw new NetError('denied')
  let peer: PeerType | null = null
  let refused: Trouble | null = null
  // The web10 connector builds the peer with the right login; we keep hold of it for its errors and channels.
  rtc.setPeer(class extends Peer {
    constructor(id: string, options: object) {
      super(id, options)
      peer = this
      this.on('error', (error) => {
        console.warn('[paintball] peer', error.type)
        if (error.type === 'unavailable-id') refused = 'tab'
        else if (error.type === 'peer-unavailable') trouble('closed')
      })
      // Signaling is only needed to meet someone new; come back quietly.
      this.on('disconnected', () => { if (!this.destroyed && !refused) setTimeout(() => { if (!this.destroyed) this.reconnect() }, 2000) })
    }
  })
  const connector = rtc.createRTC(client as never), site = token.site || location.hostname
  const me = connector.peerId(token.provider, token.username, site, LABEL)
  let match: Match | null = null
  const roads = new Map<string, DataConnection>(), waiting = new Map<string, unknown>()
  const adopt = (road: DataConnection): void => {
    const old = roads.get(road.peer)
    roads.set(road.peer, road)
    if (old && old !== road) old.close()
    road.on('open', () => { const first = waiting.get(road.peer); waiting.delete(road.peer); if (first) void road.send(first) })
    const lost = (): void => { if (roads.get(road.peer) === road) { roads.delete(road.peer); match?.gone(road.peer) } }
    road.on('close', lost)
    road.on('error', lost)
  }
  const ready = connector.initP2P(() => {}, LABEL, API.startsWith('https'))
  await ready
  const line = peer as PeerType | null
  if (!line?.open) { line?.destroy(); throw new NetError(refused ?? 'offline') }
  line.on('connection', (road) => { adopt(road); road.on('data', (data) => match?.receive(road.peer, data)) })
  console.log('[paintball] online')
  return {
    me, name: token.username,
    idOf: (user) => connector.peerId(NODE, user, site, LABEL),
    attach: (next) => { match = next },
    close: () => { match = null; line.destroy() },
    wire: {
      reach(to) { if (roads.get(to)?.open) return; const road = line.connect(to, { serialization: 'json' }); adopt(road); road.on('data', (data) => match?.receive(to, data)) },
      send(to, message) {
        const road = roads.get(to)
        if (road?.open) {
          // On a clogged road, stale positions are worth less than nothing.
          if ((message.t === 'poses' || message.t === 'pose') && road.dataChannel.bufferedAmount > 60_000) return
          void road.send(message)
        } else if (message.t === 'hello') waiting.set(to, message)
      },
      drop(to) { const road = roads.get(to); roads.delete(to); road?.close() },
    },
  }
}

/** The notice on the discover board. Only the host keeps one, and only for open lobbies. */
export class Notice {
  private id: string | null = null
  private busy: Promise<unknown> = Promise.resolve()
  private timer = 0
  private stopped = false
  constructor(private readonly match: Match) { this.post(); this.timer = window.setInterval(() => this.post(), BEAT_MS) }
  post(): void {
    this.busy = this.busy.then(async () => {
      if (this.stopped) return
      const { client } = await load()
      const { match } = this, groups = [`${client.readToken()!.provider}/groups/web10/discover`]
      const body = { open: true, map: match.map, people: match.people.length, left: Math.round(match.left), site: location.hostname }
      if (this.id) await client.update(this.id, body, { groups }); else this.id = (await client.create(SERVICE, body, { groups })).doc_id
    }).catch((error: { status?: number }) => console.warn('[paintball] lobby notice failed', error?.status ?? 0))
  }
  take(): void {
    this.stopped = true
    clearInterval(this.timer)
    this.busy = this.busy.then(async () => { if (this.id) await (await load()).client.delete(this.id) }).catch(() => {})
  }
}

/** Two tabs of one browser, for trying multiplayer without a node. Development only. */
export function tabLine(name: string, trouble: (why: Trouble) => void): Line {
  const channel = new BroadcastChannel('web10-paintball')
  let match: Match | null = null
  channel.onmessage = ({ data }) => { if (data.to === name) match?.receive(data.from, data.message) }
  void trouble
  return { me: name, name, idOf: (user) => user, attach: (next) => { match = next }, close: () => { setTimeout(() => channel.close(), 50) }, wire: { reach() {}, drop() {}, send: (to, message) => channel.postMessage({ from: name, to, message }) } }
}
