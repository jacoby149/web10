/** Keeps the world on screen and the world on web10 the same, and says who else is in it. */
import { loadWeb10Sdk, readWeb10User, requestWeb10Access, web10Origins, type Web10Client, type Web10Sdk, type Web10User } from '../../shared/web10-sdk'
import { cleanChatText, mergeChats, type ChatMessage } from './chat'
import { unpack, type Mark, type Run } from './ledger'
import { Party, type Friend, type Pose } from './party'
import { canBuild, CHAT_OPS, CHAT_SERVICE, OPS, Realm, SERVICE, TAG, type Card, type Plan } from './realm'

const LINK_KEY = 'web10-worlds-linked'
const SAVE_MS = 2500, LIVE_POLL_MS = 4000, QUIET_POLL_MS = 15_000, BEAT_MS = 15_000, GONE_S = 40

/** `account` stops one person's worlds being saved to the next person who signs in here. */
export interface Net { gid: string; account: string | null; layer: string | null; pending: boolean }
export type Status = 'off' | 'connecting' | 'signed-out' | 'unapproved' | 'ready' | 'trouble'
export interface Stage {
  /** Blocks other people changed. `saved` means they are already on web10. */
  incoming(marks: Mark[]): void
  own(): Run[]
  adopt(marks: Mark[]): void
  plan(): Plan
  /** The world gained a home on web10, or something about that home changed. */
  settled(net: Net, card: Card): void
  /** A poll fetched a newer copy of the world's authoritative card (warps, realms, portals, roles). */
  cardUpdated?(card: Card): void
  chat(fresh: ChatMessage[]): void
  changed(): void
}

const message = (error: unknown): string => error instanceof Error && error.message && !/^web10 answered/.test(error.message) ? error.message : 'Could not reach web10. Your building is safe here, and this will try again.'

export class Online {
  status: Status = 'off'
  problem = ''
  saving = false
  net: Net | null = null
  card: Card | null = null
  me: Web10User | null = null
  /** Signed-in web10 cookie hint when the user has not yet approved Web10 Worlds permissions. */
  hint: Web10User | null = null
  realm: Realm
  party: Party | null = null
  messages: ChatMessage[] = []
  private readonly origins = web10Origins()
  private sdk: Web10Sdk | null = null
  private client: Web10Client | null = null
  /** Goes up whenever the world on screen changes, so answers for the last one are dropped. */
  private visit = 0
  private seen = new Map<string, string>()
  private edits = 0
  private saveTimer = 0
  private pollTimer = 0
  private queue: Promise<unknown> = Promise.resolve()
  private playing = false
  private joining = false
  private note: string | null = null
  private beatAt = 0
  private company = false
  private lastLayerFailed = false
  private readonly label = `web10-worlds-${Math.random().toString(36).slice(2, 10)}`

  constructor(private readonly stage: Stage) { this.realm = new Realm(null, null, this.origins.api) }

  get node(): string { return this.origins.node }
  get linked(): boolean { try { return localStorage.getItem(LINK_KEY) === '1' } catch { return false } }
  get account(): string | null { return this.me && `${this.me.provider}/${this.me.username}` }
  get friends(): Friend[] { return [...this.party?.friends.values() ?? []] }
  /** Your own worlds always; someone else's according to role & publicBuild. */
  get mayBuild(): boolean { return !this.net || (this.card ? canBuild(this.card, this.me?.username) : this.net.account !== null && this.net.account === (this.account ?? this.net.account)) }
  /** Owner or Moderator can manage invites & roles. */
  get mayManage(): boolean { return !this.net || (this.card ? (this.me?.username === this.card.owner || this.card.mods.includes(this.me?.username ?? '')) : false) }
  /** Owner, builders, and invited viewers can chat; link-only passersby stay read-only. */
  get mayChat(): boolean {
    if (this.status !== 'ready' || !this.me || !this.net || !this.card) return false
    return this.isInvitedMember
  }
  private isInvitedMember = false

  private say(status: Status, problem = ''): void { this.status = status; this.problem = problem; this.stage.changed() }

  /** Fetched on the first click, so the sign-in window later opens without being blocked. */
  async load(): Promise<void> {
    this.sdk ??= await loadWeb10Sdk()
    this.client ??= this.sdk.createV3Client({ apiOrigin: this.origins.api, rtcServer: this.origins.rtc })
  }

  async resume(): Promise<void> {
    this.say('connecting')
    try {
      await this.load()
      const me = readWeb10User(this.sdk!, this.client!)
      if (!me) {
        this.me = null
        this.hint = null
        this.realm = new Realm(null, null, this.origins.api)
        this.say('signed-out')
        return
      }
      this.hint = me
      const [worldCheck, chatCheck] = await Promise.all([
        this.client!.verifyAccess({ services: [SERVICE], operations: OPS }),
        this.client!.verifyAccess({ services: [CHAT_SERVICE], operations: CHAT_OPS }),
      ])
      if (worldCheck.status !== 'ok' || chatCheck.status !== 'ok') {
        // Keep `realm` anonymous so public anyone-link worlds stay readable until approved.
        this.me = null
        this.realm = new Realm(null, null, this.origins.api)
        this.say('unapproved')
        return
      }
      this.me = me
      this.realm = new Realm(this.client, me, this.origins.api)
      this.say('ready')
    } catch (error) {
      console.warn('[worlds] web10 unavailable', error)
      this.say('trouble', message(error))
    }
  }

  async signIn(): Promise<void> {
    this.say('connecting')
    try {
      await this.load()
      await requestWeb10Access(this.sdk!, this.client!, this.origins.auth, { [SERVICE]: OPS, [CHAT_SERVICE]: CHAT_OPS })
      try { localStorage.setItem(LINK_KEY, '1') } catch { /* Lasts until the page closes. */ }
      await this.resume()
    } catch (error) { this.say(this.me ? 'ready' : 'signed-out', message(error)) }
  }

  /** Follow this world from now on. */
  enter(net: Net | null, card: Card | null): void {
    this.leaveRoom()
    this.visit += 1
    this.net = net
    this.card = card
    this.seen.clear()
    this.messages = []
    this.isInvitedMember = false
    this.edits = 0
    this.company = false
    this.lastLayerFailed = false
    clearTimeout(this.saveTimer)
    this.stage.changed()
    if (net?.pending) this.saveSoon(0)
    this.poll(0)
  }

  wrote(marks: Mark[]): void {
    this.edits += 1
    if (this.net) this.net.pending = true
    this.party?.marks(marks)
    this.saveSoon()
  }
  saveSoon(wait = SAVE_MS): void {
    if (this.status !== 'ready') return
    clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => void this.save(), wait)
  }

  /** One at a time and in order, or a slow old save could land on top of a new one. */
  save(): Promise<void> {
    const { visit } = this
    const job = this.queue.then(async () => {
      if (visit !== this.visit || this.status !== 'ready') return
      const plan = this.stage.plan()
      if (this.net ? !this.net.pending || !this.mayBuild || (this.net.account && this.net.account !== this.account) : !plan.blocks) return
      const runs = this.stage.own(), { edits } = this
      this.saving = true
      this.stage.changed()
      try {
        let { net, card } = this
        if (!net || !card) {
          card = net ? await this.realm.card(net.gid) : await this.realm.publish(plan)
          if (!card) throw new Error('This world is no longer on web10. Save a copy to keep it.')
          net ??= { gid: card.gid, account: this.account, layer: null, pending: true }
          if (visit !== this.visit) return
          this.net = net
          this.card = card
          this.stage.settled(net, card)
        }
        net.account = this.account
        net.layer = await this.realm.saveLayer(net.layer, net.gid, runs)
        if (card.owner === this.me!.username) {
          await this.realm.saveCard(Object.assign(card, {
            blocks: plan.blocks,
            at: Date.now(),
            name: plan.name,
            ...plan.dimensions ? { dimensions: plan.dimensions } : {},
            ...plan.portals ? { portals: plan.portals } : {},
            ...plan.warps ? { warps: plan.warps } : {},
          }))
        }
        net.pending = visit === this.visit && edits !== this.edits
        if (visit === this.visit) this.stage.settled(net, card)
        this.problem = ''
      } catch (error) {
        console.warn('[worlds] save failed', error)
        if (visit === this.visit) { this.problem = message(error); this.saveSoon(12_000) }
      } finally {
        this.saving = false
        this.stage.changed()
      }
      if (visit === this.visit && this.net?.pending && !this.problem) this.saveSoon()
    })
    this.queue = job.catch(() => undefined)
    return job
  }

  private poll(wait: number): void {
    clearTimeout(this.pollTimer)
    this.pollTimer = window.setTimeout(() => void this.pull().catch((error) => console.warn('[worlds] could not look for changes', error)).finally(() => this.poll(this.lastLayerFailed ? 2500 : this.playing && this.company ? LIVE_POLL_MS : QUIET_POLL_MS)), wait)
  }

  /** Picks up what everyone else has saved since last time, and meets whoever is here now. */
  async pull(): Promise<void> {
    const { net, visit } = this
    if (!net || document.hidden || (this.net?.account && this.status === 'connecting')) return
    const card = await this.realm.card(net.gid)
    if (visit !== this.visit) return
    if (!card) return
    this.card = card
    this.stage.cardUpdated?.(card)
    if (this.me) {
      if (card.owner === this.me.username || card.mods.includes(this.me.username) || card.builders.includes(this.me.username)) {
        this.isInvitedMember = true
      } else if (this.status === 'ready') {
        const mine = await this.client!.getMyGroups({ tags: [TAG] }).catch(() => [])
        if (visit !== this.visit) return
        this.isInvitedMember = mine.some((g) => g.group_id === net.gid)
      }
    } else {
      this.isInvitedMember = false
    }
    const rows = await this.realm.rows(net.gid)
    const ownLayer = net.account && net.account === this.account ? net.layer : null
    let layerFailed = false
    for (const row of rows) {
      if (row.kind !== 'layer' || row.doc === ownLayer || this.seen.get(row.doc) === row.at || !canBuild(card, row.author)) continue
      const runs = await this.realm.layer(row.doc, net.gid).catch((error) => {
        console.warn('[worlds] layer fetch failed; will retry on next poll', { doc: row.doc, author: row.author, error })
        return null
      })
      if (visit !== this.visit) return
      // Never mark failed/rejected layers as seen, or a single transient error hides the structure forever.
      if (!runs) { layerFailed = true; continue }
      this.seen.set(row.doc, row.at)
      this.stage.incoming([...unpack(runs)])
    }
    this.lastLayerFailed = layerFailed
    const chats = await this.realm.chats(net.gid).catch(() => [])
    if (visit !== this.visit) return
    this.absorbChats(chats, false)
    this.company = rows.some(({ kind, author, doc, age }) => (kind === 'here' && doc !== this.note && age < GONE_S) || (kind === 'layer' && author !== this.me?.username))
    if (this.playing && this.me && visit === this.visit) await this.attend(net.gid, visit)
    const present = rows.filter(({ kind, age, doc }) => kind === 'here' && age < GONE_S && doc !== this.note).map(({ author, label }) => ({ name: author, label }))
    this.party?.meet(present)
    this.stage.changed()
  }

  private absorbChats(incoming: ChatMessage[], announce: boolean): void {
    if (!incoming.length) return
    const had = new Set(this.messages.map((m) => m.id))
    const next = mergeChats(this.messages, incoming)
    const fresh = next.filter((m) => !had.has(m.id))
    if (!fresh.length) return
    this.messages = next
    this.stage.chat(announce || had.size > 0 ? fresh : [])
  }

  async sendChat(raw: string): Promise<void> {
    const text = cleanChatText(raw)
    if (!text) return
    if (this.status !== 'ready' || !this.me) throw new Error('Sign in from My worlds to chat.')
    if (!this.net || !this.card) throw new Error('Build a block first to start this world’s chat.')
    if (!this.isInvitedMember) throw new Error('Only people invited to this world can send messages.')
    const msg: ChatMessage = { id: crypto.randomUUID(), author: this.me.username, text, at: Date.now(), mine: true }
    this.absorbChats([msg], false)
    this.party?.chat({ id: msg.id, text: msg.text, at: msg.at })
    await this.realm.sendChat(this.net.gid, msg.id, msg.text, msg.at)
  }

  private async attend(gid: string, visit: number): Promise<void> {
    if (Date.now() - this.beatAt > BEAT_MS) {
      this.beatAt = Date.now()
      this.note = await this.realm.beat(this.note, gid, this.label)
    }
    if (this.party || this.joining) return
    this.joining = true
    try {
      const party = await Party.open(this.client!, this.label, this.origins.api.startsWith('https'), {
        // Live blocks are held to the same rule as saved ones.
        marks: (from, marks) => { if (visit === this.visit && this.card && canBuild(this.card, from)) this.stage.incoming(marks) },
        chat: (from, msg) => {
          if (visit !== this.visit || !this.card) return
          this.absorbChats([{ ...msg, author: from, mine: from === this.me?.username }], true)
        },
        changed: () => this.stage.changed(),
        stranger: () => { if (visit === this.visit) this.poll(0) },
      })
      if (visit !== this.visit || !this.playing) party.close()
      else this.party = party
    } catch (error) { console.warn('[worlds] no live link; changes still arrive every few seconds', error) } finally { this.joining = false }
  }

  setPlaying(playing: boolean): void {
    this.playing = playing
    if (playing) this.poll(0)
    else this.leaveRoom()
  }
  pose(pose: Pose): void { this.party?.pose(pose) }
  private leaveRoom(): void {
    this.party?.close()
    this.party = null
    if (this.note) void this.realm.forget(this.note).catch(() => undefined)
    this.note = null
    this.beatAt = 0
  }

  /** What someone built stays when they lose the right to build; the owner's layer takes it over first. */
  async demote(name: string, then: (card: Card) => Promise<void>): Promise<void> {
    const net = this.net!, card = this.card!
    if (card.builders.includes(name) || card.mods.includes(name)) {
      for (const row of await this.realm.rows(net.gid)) if (row.kind === 'layer' && row.author === name) {
        const runs = await this.realm.layer(row.doc, net.gid)
        if (runs) { const marks = [...unpack(runs)]; this.stage.incoming(marks); this.stage.adopt(marks) }
      }
      net.pending = true
      await this.save()
      if (net.pending) throw new Error('Could not keep their building yet. Try again in a moment.')
    }
    await then(card)
  }
}
