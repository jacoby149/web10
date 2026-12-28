/**
 * A world on web10. Each world has its own group, and the group is the door:
 * its members can come in, `anyone` opens it to people with the link,
 * `authenticated` lets any signed-in player build (opt-in), and `discoverable`
 * lists it in Explore. Inside are one world card (written by the owner, holding
 * authoritative roles, dimensions, and portals), a layer per person and device,
 * and per-world chat. Nobody writes to anyone else's layer.
 */
import type { Web10Client, Web10User } from '../../shared/web10-sdk'
import { parseChatWire, type ChatMessage } from './chat'
import { readRuns, type Run } from './ledger'
import {
  canBuildInDimension, canManageMembers, makeOverworld, readDimensions, readPortals, readWarps,
  type DimensionAccess, type DimensionSpec, type Portal, type Warp, type WorldRole,
} from './multiverse'
import { TERRAIN_VERSION } from './terrain'
import { validSeed } from './world'

export const SERVICE = 'web10_worlds'
export const CHAT_SERVICE = 'web10_world_chat'
export const TAG = 'web10-world'
export const ANYONE = 'anyone'
export const AUTHENTICATED = 'authenticated'
export const OPS = ['readAll', 'create', 'updateOwn', 'deleteOwn']
export const CHAT_OPS = ['readAll', 'create', 'deleteOwn']
const ROLES = [
  { name: 'owner', permissions: { [SERVICE]: OPS, [CHAT_SERVICE]: CHAT_OPS, group: ['manageRoles', 'assignRoles', 'revokeRoles', 'deleteGroup'] } },
  // LuckPerms-style moderator: builds, chats, and manages builder/viewer invites.
  { name: 'mod', permissions: { [SERVICE]: OPS, [CHAT_SERVICE]: CHAT_OPS, group: ['assignRoles', 'revokeRoles'] } },
  { name: 'builder', permissions: { [SERVICE]: OPS, [CHAT_SERVICE]: CHAT_OPS } },
  { name: 'viewer', permissions: { [SERVICE]: ['readAll'], [CHAT_SERVICE]: CHAT_OPS } },
  // Public-link passersby stay strictly read-only on both blocks and chat.
  { name: 'link', permissions: { [SERVICE]: ['readAll'], [CHAT_SERVICE]: ['readAll'] } },
]

export type Role = WorldRole
export interface Plan {
  name: string; seed: number; blocks: number
  dimensions?: DimensionSpec[]; portals?: Portal[]; warps?: Warp[]
}
export interface Card extends Plan {
  gid: string; doc: string; owner: string
  mods: string[]; builders: string[]
  publicBuild: boolean; discoverable: boolean
  dimensions: DimensionSpec[]; portals: Portal[]; warps: Warp[]
  at: number
}
export interface Row { doc: string; author: string; kind: string; at: string; age: number; label: string }
export interface Person { name: string; role: Role }
export interface DirectoryPerson { username: string; displayName: string }

export const ownerOf = (gid: string): string => /\/groups\/users\/([^/]+)\/web10-world-[\w-]+$/.exec(gid)?.[1] ?? ''
/** `alice~1f3c…` in the address. */
export const joinCode = (gid: string): string => `${ownerOf(gid)}~${gid.split('/web10-world-')[1] ?? ''}`
export function groupFrom(code: string | null, node: string): string | null {
  const [, owner, id] = /^([a-z0-9][a-z0-9-]{0,29})~([a-z0-9-]{8,64})$/.exec(code ?? '') ?? []
  return owner ? `${node}/groups/users/${owner}/web10-world-${id}` : null
}
export const canBuild = (card: Pick<Card, 'owner' | 'mods' | 'builders' | 'publicBuild'>, name: string | undefined, access: DimensionAccess = 'builders'): boolean =>
  canBuildInDimension(card, name, access)
export const canManage = (card: Pick<Card, 'owner' | 'mods' | 'builders'>, name: string | undefined): boolean =>
  canManageMembers(card, name)
export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, 40)

/** Any member can put records in a group, so a card only counts when the world's owner wrote it. */
export function readCard(doc: { doc_id: string; author_key?: string; body: unknown }, gid: string): Card | null {
  const body = doc.body as Record<string, unknown> | null
  if (!body || body.kind !== 'world' || body.world !== gid || doc.author_key !== ownerOf(gid)) return null
  if (body.terrain !== TERRAIN_VERSION || !validSeed(body.seed)) return null
  const dimensions = readDimensions(body.dimensions, body.seed)
  return {
    gid, doc: doc.doc_id, owner: doc.author_key, seed: body.seed,
    name: cleanName(typeof body.name === 'string' ? body.name : '') || 'A world',
    blocks: Number(body.blocks) || 0, at: Number(body.at) || 0,
    mods: Array.isArray(body.mods) ? body.mods.filter((name): name is string => typeof name === 'string') : [],
    builders: Array.isArray(body.builders) ? body.builders.filter((name): name is string => typeof name === 'string') : [],
    publicBuild: body.publicBuild === true,
    discoverable: body.discoverable === true,
    dimensions,
    portals: readPortals(body.portals, dimensions),
    warps: readWarps(body.warps, dimensions),
  }
}

export class Refused extends Error {}
const status = (error: unknown): number => Number((error as { status?: unknown })?.status)

export class Realm {
  /** Without `me` this reads as a stranger, which is enough for worlds open to anyone with the link. */
  constructor(private readonly client: Web10Client | null, readonly me: Web10User | null, private readonly api: string) {}

  private async ask<T>(path: string, body: object): Promise<T> {
    const response = await fetch(`${this.api}/v3/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) })
    if (!response.ok) throw Object.assign(new Error(`web10 answered ${response.status}`), { status: response.status })
    return response.json() as Promise<T>
  }

  /** Every world this person made or was let into, newest first. */
  async list(): Promise<Card[]> {
    const groups = (await this.client!.getMyGroups({ tags: [TAG] })).map(({ group_id }) => group_id).filter(ownerOf)
    const found = await Promise.all(groups.map((gid) => this.card(gid).catch(() => null)))
    return found.filter((card): card is Card => !!card).sort((a, b) => b.at - a.at)
  }

  /** Public discoverable worlds (works signed in or signed out). */
  async explore(): Promise<Card[]> {
    const response = await fetch(`${this.api}/v3/groups/directory?limit=50&sort=newest`, { signal: AbortSignal.timeout(12_000) })
    if (!response.ok) throw Object.assign(new Error(`web10 answered ${response.status}`), { status: response.status })
    const data = await response.json() as { groups?: Array<{ group_id?: string; slug?: string }> }
    const gids = (data.groups ?? [])
      .filter((g) => typeof g.group_id === 'string' && typeof g.slug === 'string' && g.slug.startsWith('web10-world-'))
      .map((g) => g.group_id!)
    const found = await Promise.all(gids.map((gid) => this.card(gid).catch(() => null)))
    return found.filter((card): card is Card => !!card).sort((a, b) => b.at - a.at)
  }

  /** Directory usernames for Invite people search (returns [] if unavailable). */
  async directoryPeople(): Promise<DirectoryPerson[]> {
    if (!this.client?.listPeopleDirectory) return []
    const page = await this.client.listPeopleDirectory({ limit: 80, offset: 0, sort: 'popular' }).catch(() => null)
    if (!page?.users) return []
    return page.users
      .filter((u) => typeof u.username === 'string' && u.username.length > 0)
      .map((u) => ({ username: u.username, displayName: typeof u.display_name === 'string' && u.display_name ? u.display_name : u.username }))
  }

  /** Null when the world is not there, or not open to this person. The node does not say which. */
  async card(gid: string): Promise<Card | null> {
    const ask = { groups: [gid], tags: ['world'], limit: 20 }
    const docs = this.me ? await this.client!.read(SERVICE, ask).catch((error) => { if (status(error) === 403) return []; throw error })
      : await this.ask<Array<{ doc_id: string; author_key: string; body: unknown }>>('read', { service: SERVICE, ...ask })
    for (const doc of docs) { const card = readCard(doc, gid); if (card) return card }
    return null
  }

  /** What is in the world and how fresh it is, without the blocks. */
  async rows(gid: string): Promise<Row[]> {
    const sql = `SELECT doc_id AS doc, author_key AS author, JSONExtractString(body, 'kind') AS kind, JSONExtractString(body, 'label') AS label, toString(updated_at) AS at, dateDiff('second', updated_at, now64(3, 'UTC')) AS age FROM ${SERVICE} ORDER BY updated_at DESC LIMIT 500`
    const { rows } = this.me ? await this.client!.query(sql, { groups: [gid] }) : await this.ask<{ rows: Record<string, unknown>[] }>('query', { sql, groups: [gid] })
    return rows.map((row) => ({ doc: String(row.doc), author: String(row.author), kind: String(row.kind), label: String(row.label), at: String(row.at), age: Number(row.age) }))
  }

  async layer(doc: string, gid: string): Promise<Run[] | null> {
    const found = this.me ? await this.client!.readById(doc, SERVICE) : await this.ask<{ body: unknown }>('read', { service: SERVICE, doc_id: doc })
    const body = found?.body as { kind?: unknown; world?: unknown; runs?: unknown } | null
    if (body?.kind !== 'layer' || body.world !== gid) return null
    const runs = readRuns(body.runs)
    if (!runs) console.warn('[worlds] rejected layer runs', { doc, count: Array.isArray(body.runs) ? body.runs.length : -1 })
    return runs
  }

  async publish(plan: Plan): Promise<Card> {
    const { group_id: gid } = await this.client!.createGroup(`web10-world-${crypto.randomUUID()}`, 'invite', ROLES,
      [{ member_key: this.me!.username, role: 'owner' }], { discoverable: false, tags: [TAG], membership_visibility: 'hidden' }) as { group_id: string }
    const card: Card = {
      ...plan,
      gid, doc: '', owner: this.me!.username,
      mods: [], builders: [],
      publicBuild: false, discoverable: false,
      dimensions: plan.dimensions ?? [makeOverworld(plan.seed)],
      portals: plan.portals ?? [],
      warps: plan.warps ?? [],
      at: Date.now(),
    }
    card.doc = (await this.client!.create(SERVICE, this.cardBody(card), { groups: [gid] })).doc_id
    return card
  }

  private cardBody({ gid, name, seed, blocks, mods, builders, publicBuild, discoverable, dimensions, portals, warps, at }: Card): Record<string, unknown> {
    return {
      kind: 'world', v: 1, tags: ['world'], world: gid, name, seed, terrain: TERRAIN_VERSION,
      blocks, mods, builders, publicBuild, discoverable, dimensions, portals, warps, at,
    }
  }
  async saveCard(card: Card): Promise<void> { await this.client!.update(card.doc, this.cardBody(card)) }

  async saveLayer(doc: string | null, gid: string, runs: Run[]): Promise<string> {
    const body = { kind: 'layer', v: 1, world: gid, runs }
    if (doc) { await this.client!.update(doc, body); return doc }
    return (await this.client!.create(SERVICE, body, { groups: [gid] })).doc_id
  }

  /** "I am here, and this is how to reach me." */
  async beat(doc: string | null, gid: string, label: string): Promise<string> {
    const body = { kind: 'here', v: 1, world: gid, label, beat: Date.now() }
    if (doc) { await this.client!.update(doc, body); return doc }
    return (await this.client!.create(SERVICE, body, { groups: [gid] })).doc_id
  }
  async forget(doc: string): Promise<void> { await this.client!.delete(doc) }

  /** Recent chat messages inside this world's group, author pinned by the node. */
  async chats(gid: string): Promise<ChatMessage[]> {
    const ask = { groups: [gid], limit: 100, order: 'desc' as const }
    const docs = this.me
      ? await this.client!.read(CHAT_SERVICE, ask).catch((error) => { if (status(error) === 403 || status(error) === 404) return []; throw error })
      : await this.ask<Array<{ doc_id: string; author_key?: string; body: unknown }>>('read', { service: CHAT_SERVICE, ...ask }).catch((error) => { if (status(error) === 403 || status(error) === 404) return []; throw error })
    const out: ChatMessage[] = []
    for (const doc of docs) {
      const body = doc.body as Record<string, unknown> | null
      if (!body || body.kind !== 'chat' || body.world !== gid || typeof doc.author_key !== 'string') continue
      const wire = parseChatWire(body)
      if (!wire) continue
      out.push({ ...wire, author: doc.author_key, mine: doc.author_key === this.me?.username })
    }
    return out
  }

  async sendChat(gid: string, id: string, text: string, at: number): Promise<string> {
    const body = { kind: 'chat', v: 1, world: gid, id, text, at }
    return (await this.client!.create(CHAT_SERVICE, body, { groups: [gid] })).doc_id
  }

  async people(gid: string): Promise<{ people: Person[]; link: boolean; publicBuild: boolean }> {
    const members = await this.client!.getGroupMembers(gid, { limit: 500 })
    return {
      people: members
        .filter(({ member_key }) => member_key !== ANYONE && member_key !== AUTHENTICATED && member_key !== ownerOf(gid))
        .map(({ member_key, role }) => ({ name: member_key, role: role === 'mod' ? 'mod' : role === 'builder' ? 'builder' : 'viewer' })),
      link: members.some(({ member_key }) => member_key === ANYONE),
      publicBuild: members.some(({ member_key }) => member_key === AUTHENTICATED),
    }
  }

  async allow(card: Card, name: string, role: Role): Promise<void> {
    await this.client!.addGroupMember(card.gid, name, role)
    // Owner's card is authoritative for whose blocks count (mods + builders).
    if (card.owner === this.me?.username) {
      card.mods = [...card.mods.filter((other) => other !== name), ...role === 'mod' ? [name] : []]
      card.builders = [...card.builders.filter((other) => other !== name), ...role === 'builder' ? [name] : []]
      await this.saveCard(card)
    }
  }
  async remove(card: Card, name: string): Promise<void> {
    await this.client!.removeGroupMember(card.gid, name)
    if (card.owner === this.me?.username && (card.mods.includes(name) || card.builders.includes(name))) {
      card.mods = card.mods.filter((other) => other !== name)
      card.builders = card.builders.filter((other) => other !== name)
      await this.saveCard(card)
    }
  }
  async setLink(gid: string, open: boolean): Promise<void> {
    if (open) await this.client!.addGroupMember(gid, ANYONE, 'link')
    else await this.client!.removeGroupMember(gid, ANYONE)
  }
  async setPublicBuild(card: Card, open: boolean): Promise<void> {
    if (open) await this.client!.addGroupMember(card.gid, AUTHENTICATED, 'builder')
    else await this.client!.removeGroupMember(card.gid, AUTHENTICATED)
    if (card.owner === this.me?.username) {
      card.publicBuild = open
      await this.saveCard(card)
    }
  }
  async setDiscoverable(card: Card, open: boolean): Promise<void> {
    if (!this.client?.updateGroup) throw new Error('Updating world visibility needs the latest web10 SDK.')
    await this.client.updateGroup(card.gid, { discoverable: open })
    if (card.owner === this.me?.username) {
      card.discoverable = open
      await this.saveCard(card)
    }
  }

  /** The owner takes the world down for everyone; a guest just leaves. */
  async leave(card: Card): Promise<void> {
    if (card.owner !== this.me!.username) { await this.client!.leaveGroup(card.gid); return }
    for (const { doc, author } of await this.rows(card.gid)) if (author === card.owner) await this.forget(doc).catch(() => undefined)
    const chatDocs = await this.client!.read(CHAT_SERVICE, { groups: [card.gid], limit: 200 }).catch(() => [])
    for (const doc of chatDocs) if (doc.author_key === card.owner) await this.forget(doc.doc_id).catch(() => undefined)
    await this.client!.deleteGroup(card.gid)
  }
}
