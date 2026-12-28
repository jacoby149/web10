/** Live links between people in the same world. web10 introduces them; after that they talk directly. */
import type { DataConnection, Peer as PeerType } from 'peerjs'
import type { Web10Client } from '../../shared/web10-sdk'
import { parseChatWire, type ChatWire } from './chat'
import { readMarks, type Mark } from './ledger'

export interface Pose { at: [number, number, number]; yaw: number; pitch: number }
export interface Friend extends Pose { name: string; seen: number }
interface Hooks { marks(from: string, marks: Mark[]): void; chat(from: string, message: ChatWire): void; changed(): void; stranger(): void }

const MARKS_AT_ONCE = 2000
/** More people than this still share the world, a few seconds behind. */
const MOST = 12

export class Party {
  readonly friends = new Map<string, Friend>()
  private readonly roads = new Map<string, DataConnection>()
  /** Who each peer is, according to the notes they left in the world's group. */
  private names = new Map<string, string>()
  private closed = false

  private constructor(private readonly peer: PeerType, private readonly me: string, private readonly idOf: (name: string, label: string) => string, private readonly hooks: Hooks) {
    peer.on('connection', (road) => this.adopt(road))
  }

  static async open(client: Web10Client, label: string, secure: boolean, hooks: Hooks): Promise<Party> {
    const [{ Peer }, rtc] = await Promise.all([import('peerjs'), import('../../../sdk/dist/rtc/index.js')])
    const token = client.readToken() as { provider: string; username: string; site?: string } | null
    if (!token) throw new Error('signed out')
    let peer: PeerType | null = null
    rtc.setPeer(class extends Peer {
      constructor(id: string, options: object) {
        super(id, options)
        peer = this
        this.on('error', (error) => { if (error.type !== 'peer-unavailable') console.warn('[worlds] peer', error.type) })
        // Signaling is only needed to meet someone new; come back quietly.
        this.on('disconnected', () => { setTimeout(() => { if (!this.destroyed) this.reconnect() }, 3000) })
      }
    })
    const connector = rtc.createRTC(client as never), site = token.site || location.hostname
    const idOf = (name: string, theirs: string): string => connector.peerId(token.provider, name, site, theirs)
    await connector.initP2P(() => {}, label, secure)
    const line = peer as PeerType | null
    if (!line?.open) { line?.destroy(); throw new Error('no signaling') }
    return new Party(line, idOf(token.username, label), idOf, hooks)
  }

  /** The signaling server checks each web10 login, so a peer id can be matched to the person who left a note. */
  meet(present: Array<{ name: string; label: string }>): void {
    this.names = new Map(present.map(({ name, label }) => [this.idOf(name, label), name] as const).filter(([id]) => id !== this.me))
    for (const id of [...this.names.keys()].slice(0, MOST)) if (!this.roads.has(id) && this.me < id) this.adopt(this.peer.connect(id, { serialization: 'json' }))
    // Someone removed from the world stops being heard at once.
    for (const [id, road] of this.roads) if (road.open && !this.names.has(id) && this.friends.has(id)) this.lose(id, road)
  }

  private adopt(road: DataConnection): void {
    const id = road.peer
    const old = this.roads.get(id)
    this.roads.set(id, road)
    if (old && old !== road) old.close()
    road.on('open', () => { if (!this.names.has(id)) this.hooks.stranger() })
    road.on('data', (data) => this.hear(id, data))
    road.on('close', () => this.lose(id, road))
    road.on('error', () => this.lose(id, road))
    // A road that never opens is tried again at the next roll call.
    setTimeout(() => { if (!road.open) this.lose(id, road) }, 15_000)
  }
  private lose(id: string, road: DataConnection): void {
    if (this.roads.get(id) !== road) return
    this.roads.delete(id)
    road.close()
    if (this.friends.delete(id) && !this.closed) this.hooks.changed()
  }

  private hear(id: string, data: unknown): void {
    const name = this.names.get(id)
    if (!name || !data || typeof data !== 'object') return
    const message = data as { t?: unknown; p?: unknown; m?: unknown; c?: unknown }
    if (message.t === 'marks') this.hooks.marks(name, readMarks(message.m))
    if (message.t === 'chat') {
      const chat = parseChatWire(message.c)
      if (chat) this.hooks.chat(name, chat)
    }
    if (message.t === 'pose' && Array.isArray(message.p) && message.p.length === 5 && message.p.every((v) => Number.isFinite(v) && Math.abs(v as number) < 1_000_000)) {
      const [x, y, z, yaw, pitch] = message.p as number[]
      const fresh = !this.friends.has(id)
      this.friends.set(id, { name, at: [x!, y!, z!], yaw: yaw!, pitch: pitch!, seen: performance.now() })
      if (fresh) this.hooks.changed()
    }
  }

  private send(message: object, droppable: boolean): void {
    for (const road of this.roads.values()) if (road.open && !(droppable && road.dataChannel.bufferedAmount > 60_000)) void road.send(message)
  }
  pose({ at, yaw, pitch }: Pose): void { if (this.roads.size) this.send({ t: 'pose', p: [...at, yaw, pitch].map((v) => Math.round(v * 100) / 100) }, true) }
  marks(marks: Mark[]): void { for (let i = 0; i < marks.length; i += MARKS_AT_ONCE) this.send({ t: 'marks', m: marks.slice(i, i + MARKS_AT_ONCE) }, false) }
  chat(message: ChatWire): void { if (this.roads.size) this.send({ t: 'chat', c: message }, false) }
  close(): void { this.closed = true; this.roads.clear(); this.friends.clear(); this.peer.destroy() }
}
