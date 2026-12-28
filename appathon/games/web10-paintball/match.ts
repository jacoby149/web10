import { randomLook, type Look } from './look'
import { BALL_LIFE, BALLS_EACH, FAST, gap, type V3 } from './physics'
import { cleanName, PROTOCOL, readToGuest, readToHost, SEATS, type Phase, type Pose, type Seat, type Table, type ToGuest, type ToHost } from './protocol'

export const MATCH_MS = 10 * 60_000, RESULTS_MS = 14_000
export const SAFE_MS = 1300, THROW_MS = 220
/** Bots keep a quiet lobby lively and give up their seats as people arrive. */
export const LIVELY = 5
const SILENT_MS = 9000, SWAP_MS = 12_000
const BOT_NAMES = ['Blobert', 'Splatrick', 'Dripsy', 'Smudge', 'Sir Drops', 'Inky', 'Puddles', 'Roller', 'Speckle', 'Gloop']

/** The road between browsers. Solo play has none. */
export interface Wire {
  send(to: string, message: ToHost | ToGuest): void
  /** Opens a road to someone we have not spoken to yet. */
  reach(to: string): void
  drop(to: string): void
}
export interface Player extends Seat { pose: Pose | null; safeUntil: number; heard: number; threwAt: number; banks: number; streak: number; bestStreak: number }
interface Thrown { by: string; at: number; from: V3 }

export interface Events {
  threw(by: string, ball: number, p: V3, v: V3): void
  splat(by: string, on: string, ball: number, at: V3, push: V3, bank: boolean, points: number): void
  /** Seats, map, phase or host changed. */
  table(): void
  posed(id: string, pose: Pose): void
  ended(why: 'full' | 'version' | 'lost'): void
}
export interface Options { me: string; name: string; look: Look; maps: readonly string[]; map: string; wire: Wire | null; events: Events; durationMs?: number; now?: () => number; random?: () => number }

/** One game as this browser knows it. Exactly one browser is the host and has the last word. */
export class Match {
  readonly players = new Map<string, Player>()
  readonly durationMs: number
  map: string
  phase: Phase = 'play'
  round = 1
  endsAt: number
  host: string
  over = false
  readonly me: string
  private readonly thrown = new Map<string, Thrown>()
  private readonly now: () => number
  private readonly random: () => number
  private seated = false
  private hostHeard: number
  /** While the old host is gone, how long we wait for the new one. */
  private swapUntil = 0
  private lastHello = 0

  constructor(private readonly o: Options, host?: string) {
    this.now = o.now ?? Date.now
    this.random = o.random ?? Math.random
    this.durationMs = o.durationMs ?? MATCH_MS
    this.me = o.me
    this.map = o.map
    this.host = host ?? o.me
    this.endsAt = this.now() + this.durationMs
    this.hostHeard = this.now()
    if (this.hosting) {
      this.seated = true
      this.seat(o.me, o.name, o.look, false)
      this.fillBots()
    } else { o.wire!.reach(this.host); this.swapUntil = this.now() + SWAP_MS; this.hello() }
  }

  get hosting(): boolean { return this.host === this.me }
  get ready(): boolean { return this.seated }
  get left(): number { return Math.max(0, this.endsAt - this.now()) }
  get people(): Player[] { return [...this.players.values()].filter(({ bot }) => !bot) }
  get ranking(): Player[] { return [...this.players.values()].sort((a, b) => b.points - a.points || a.taken - b.taken || a.slot - b.slot) }
  safe(id: string): boolean { return (this.players.get(id)?.safeUntil ?? 0) > this.now() }

  private hello(): void { this.lastHello = this.now(); this.o.wire!.send(this.host, { t: 'hello', version: PROTOCOL, name: this.o.name, look: this.o.look }) }

  private seat(id: string, name: string, look: Look, bot: boolean): Player {
    const taken = new Set([...this.players.values()].map(({ slot }) => slot))
    let slot = 0
    while (taken.has(slot)) slot += 1
    const player: Player = { id, name, look, bot, slot, points: 0, taken: 0, pose: null, safeUntil: this.now() + SAFE_MS, heard: this.now(), threwAt: 0, banks: 0, streak: 0, bestStreak: 0 }
    this.players.set(id, player)
    return player
  }

  private fillBots(): void {
    const bots = [...this.players.values()].filter(({ bot }) => bot)
    while (this.players.size < LIVELY) {
      const used = new Set([...this.players.values()].map(({ name }) => name))
      const names = BOT_NAMES.filter((name) => !used.has(name))
      const name = names[Math.floor(this.random() * names.length)]!
      this.seat(`bot:${name}`, name, randomLook(this.random), true)
    }
    while (this.players.size > LIVELY && bots.length) this.players.delete(bots.pop()!.id)
  }

  // --- Telling people

  private table(you: string): ToGuest {
    const seats = [...this.players.values()].map(({ id, name, look, bot, slot, points, taken }): Seat => ({ id, name, look, bot, slot, points, taken }))
    const table: Table = { map: this.map, phase: this.phase, left: Math.round(this.left), round: this.round, seats, host: this.host }
    return { t: 'table', you, table }
  }
  private tell(message: ToGuest, except?: string): void { for (const { id } of this.people) if (id !== this.me && id !== except) this.o.wire?.send(id, message) }
  private tellTable(): void { for (const { id } of this.people) if (id !== this.me) this.o.wire?.send(id, this.table(id)); this.o.events.table() }

  /** Called about fifteen times a second on the host, and by guests to send their own place. */
  tick(mine: Pose | null, bots: Array<{ id: string; pose: Pose }>): void {
    if (this.over) return
    const now = this.now()
    if (mine) { const me = this.players.get(this.me); if (me) me.pose = mine }
    if (!this.hosting) {
      if (this.seated && !this.swapUntil) {
        if (mine) this.o.wire!.send(this.host, { t: 'pose', pose: mine })
        if (now - this.hostHeard > SILENT_MS) this.hostGone()
      } else if (now > this.swapUntil) this.finish('lost')
      else if (now - this.lastHello > 1500) this.hello()
      return
    }
    for (const { id, pose } of bots) { const bot = this.players.get(id); if (bot) bot.pose = pose }
    for (const { id, heard } of this.people) if (id !== this.me && now - heard > SILENT_MS) this.removed(id)
    const all = [...this.players.values()].flatMap(({ id, pose }) => pose ? [{ id, pose }] : [])
    for (const { id } of this.people) if (id !== this.me) this.o.wire?.send(id, { t: 'poses', all: all.filter((item) => item.id !== id) })
    for (const [key, { at }] of this.thrown) if (now - at > (BALL_LIFE + 1) * 1000) this.thrown.delete(key)
    if (now >= this.endsAt) this.turnOver()
  }

  private turnOver(): void {
    if (this.phase === 'play') { this.phase = 'results'; this.endsAt = this.now() + RESULTS_MS } else {
      this.phase = 'play'
      this.round += 1
      this.map = this.o.maps[(this.o.maps.indexOf(this.map) + 1) % this.o.maps.length]!
      this.endsAt = this.now() + this.durationMs
      this.thrown.clear()
      for (const player of this.players.values()) { player.points = 0; player.taken = 0; player.pose = null; player.banks = 0; player.streak = 0; player.bestStreak = 0 }
    }
    this.tellTable()
  }

  /** Lets a solo player or host skip the post-round wait and launch the next map immediately. */
  skipResults(): void {
    if (!this.over && this.hosting && this.phase === 'results') this.turnOver()
  }

  // --- Throwing and hitting

  /** For me, or for a bot when hosting. */
  throwBall(by: string, ball: number, p: V3, v: V3): void {
    if (this.hosting) this.acceptThrow(by, ball, p, v)
    else { this.o.events.threw(by, ball, p, v); this.o.wire!.send(this.host, { t: 'throw', ball, p, v }) }
  }

  private acceptThrow(by: string, ball: number, p: V3, v: V3): void {
    const player = this.players.get(by), now = this.now()
    if (!player || this.phase !== 'play' || now - player.threwAt < THROW_MS * 0.6 || Math.hypot(...v) > FAST + 25) return
    if (player.pose && gap(player.pose.p, p) > 7) return
    const key = `${by}/${ball}`
    if (this.thrown.has(key)) return
    player.threwAt = now
    const own = [...this.thrown].filter(([, item]) => item.by === by)
    if (own.length >= BALLS_EACH) this.thrown.delete(own[0]![0])
    this.thrown.set(key, { by, at: now, from: p })
    this.o.events.threw(by, ball, p, v)
    this.tell({ t: 'threw', by, ball, p, v }, by)
  }

  /** The thrower sees the hit; the host decides whether it could have happened. */
  claimHit(by: string, ball: number, on: string, at: V3, bank: boolean): void {
    if (this.hosting) this.acceptHit(by, ball, on, at, bank)
    else this.o.wire!.send(this.host, { t: 'hit', ball, on, at, bank })
  }

  private acceptHit(by: string, ball: number, on: string, at: V3, bank: boolean): void {
    const thrown = this.thrown.get(`${by}/${ball}`), victim = this.players.get(on), thrower = this.players.get(by), now = this.now()
    if (!thrown || !victim || !thrower || by === on || this.phase !== 'play' || victim.safeUntil > now) return
    if (victim.pose && gap(victim.pose.p, at) > 5) return
    const flat = Math.hypot(at[0] - thrown.from[0], at[2] - thrown.from[2])
    if (flat > (FAST + 25) * (now - thrown.at) / 1000 + 6) return
    this.thrown.delete(`${by}/${ball}`)
    const away = thrown.from.map((v, k) => at[k]! - v) as V3
    const length = Math.hypot(away[0], away[2]) || 1
    const push: V3 = [away[0] / length * 11, 8, away[2] / length * 11]
    const points = thrower.points + (bank ? 2 : 1)
    this.apply(by, on, ball, at, push, bank, points)
    this.tell({ t: 'splat', by, on, ball, at, push, bank, points })
  }

  private apply(by: string, on: string, ball: number, at: V3, push: V3, bank: boolean, points: number): void {
    const thrower = this.players.get(by), victim = this.players.get(on)
    if (thrower) {
      thrower.points = points
      if (bank) thrower.banks += 1
      thrower.streak += 1
      if (thrower.streak > thrower.bestStreak) thrower.bestStreak = thrower.streak
    }
    if (victim) { victim.taken += 1; victim.streak = 0; victim.safeUntil = this.now() + SAFE_MS }
    this.o.events.splat(by, on, ball, at, push, bank, points)
  }

  // --- Hearing people

  receive(from: string, raw: unknown): void {
    if (this.over) return
    if (this.hosting) this.hostHears(from, raw); else if (from === this.host) this.guestHears(raw)
  }

  private hostHears(from: string, raw: unknown): void {
    const message = readToHost(raw)
    if (!message) return
    const player = this.players.get(from)
    if (message.t === 'hello') {
      if (message.version !== PROTOCOL) { this.o.wire!.send(from, { t: 'no', why: 'version' }); return }
      if (!player) {
        if (this.people.length >= SEATS) { this.o.wire!.send(from, { t: 'no', why: 'full' }); return }
        const bot = [...this.players.values()].find((seat) => seat.bot)
        if (bot && this.players.size >= LIVELY) this.players.delete(bot.id)
        this.seat(from, cleanName(message.name), message.look, false)
      } else player.heard = this.now()
      this.tellTable()
      return
    }
    if (!player || player.bot) return
    player.heard = this.now()
    if (message.t === 'bye') this.removed(from)
    // Roads may deliver out of order; an older place is never news.
    else if (message.t === 'pose') { if (!player.pose || message.pose.n > player.pose.n) { player.pose = message.pose; this.o.events.posed(from, message.pose) } }
    else if (message.t === 'throw') this.acceptThrow(from, message.ball, message.p, message.v)
    else this.acceptHit(from, message.ball, message.on, message.at, message.bank)
  }

  private guestHears(raw: unknown): void {
    const message = readToGuest(raw, this.o.maps)
    if (!message) return
    this.hostHeard = this.now()
    if (message.t === 'no') this.finish(message.why)
    else if (message.t === 'bye') this.hostGone()
    else if (message.t === 'table') this.takeTable(message.table)
    else if (message.t === 'poses') {
      for (const { id, pose } of message.all) {
        const player = this.players.get(id)
        if (id === this.me || !player || (player.pose && pose.n <= player.pose.n)) continue
        player.pose = pose
        this.o.events.posed(id, pose)
      }
    } else if (message.t === 'threw') { if (message.by !== this.me) this.o.events.threw(message.by, message.ball, message.p, message.v) }
    else this.apply(message.by, message.on, message.ball, message.at, message.push, message.bank, message.points)
  }

  private takeTable({ map, phase, left, round, seats }: Table): void {
    if (!seats.some(({ id }) => id === this.me)) return
    this.seated = true
    this.swapUntil = 0
    const fresh = round !== this.round || map !== this.map
    this.map = map; this.phase = phase; this.round = round
    this.endsAt = this.now() + left
    const here = new Set(seats.map(({ id }) => id))
    for (const id of this.players.keys()) if (!here.has(id)) this.players.delete(id)
    for (const seat of seats) {
      const old = this.players.get(seat.id)
      this.players.set(seat.id, {
        ...seat,
        pose: fresh ? null : old?.pose ?? null,
        safeUntil: old?.safeUntil ?? 0,
        heard: this.now(),
        threwAt: old?.threwAt ?? 0,
        banks: fresh ? 0 : old?.banks ?? 0,
        streak: fresh ? 0 : old?.streak ?? 0,
        bestStreak: fresh ? 0 : old?.bestStreak ?? 0,
      })
    }
    this.o.events.table()
  }

  // --- Coming and going

  /** A road closed under us. */
  gone(id: string): void {
    if (this.over) return
    if (this.hosting) { if (this.players.get(id)?.bot === false && id !== this.me) this.removed(id) } else if (id === this.host && this.seated && !this.swapUntil) this.hostGone()
  }

  private removed(id: string): void {
    this.players.delete(id)
    this.o.wire?.drop(id)
    this.fillBots()
    this.tellTable()
  }

  /** Everyone holds the same table, so everyone picks the same next host: the lowest seat still here. */
  private hostGone(): void {
    if (!this.seated) { this.finish('lost'); return }
    const old = this.host
    this.players.delete(old)
    this.o.wire!.drop(old)
    const next = this.people.sort((a, b) => a.slot - b.slot)[0]
    if (!next) { this.finish('lost'); return }
    this.host = next.id
    this.hostHeard = this.now()
    if (this.hosting) {
      this.swapUntil = 0
      for (const player of this.players.values()) player.heard = this.now()
      this.fillBots()
      this.tellTable()
    } else {
      this.swapUntil = this.now() + SWAP_MS
      this.o.wire!.reach(this.host)
      this.hello()
      this.o.events.table()
    }
  }

  private finish(why: 'full' | 'version' | 'lost'): void { this.over = true; this.o.events.ended(why) }

  leave(): void {
    if (this.over) return
    this.over = true
    if (!this.o.wire) return
    if (this.hosting) this.tell({ t: 'bye' }); else this.o.wire.send(this.host, { t: 'bye' })
  }
}
