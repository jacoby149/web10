import { describe, expect, it } from 'vitest'
import type { Web10Client, Web10Sdk } from '../../shared/web10-sdk'
import { createCloud, LINK_KEY, type CloudStatus } from './cloud'
import { createInitialState } from './engine'
import { ANYONE, SAVE_SERVICE, SHARE_TAG, serializeWorld, shareGroupId, type WorldOwner, type WorldSave } from './save'

interface DocRow {
  doc_id: string
  author_key: string
  body: WorldSave
  groups: Set<string>
}

interface GroupRow {
  group_id: string
  tags: string[]
  join_policy: string
  roles: Record<string, unknown>[]
  discoverable?: boolean
  membership_visibility?: string
  members: Map<string, string>
}

function makeMemoryNode(initialUser: WorldOwner | null, opts?: { approved?: boolean }) {
  const docs = new Map<string, DocRow>()
  const groups = new Map<string, GroupRow>()
  const attachments: Array<{ docId: string; groupId: string; attached: boolean }> = []
  let activeUser: WorldOwner | null = initialUser
  let approved = opts?.approved ?? true
  let nextDoc = 1
  const storeData = new Map<string, string>()
  const store = {
    getItem: (k: string) => storeData.get(k) ?? null,
    setItem: (k: string, v: string) => { storeData.set(k, v) },
    removeItem: (k: string) => { storeData.delete(k) },
  }

  const client: Web10Client = {
    state: { token: null },
    setToken(token: string) { this.state.token = token || null },
    readToken: () => activeUser,
    signOut() { activeUser = null; this.state.token = null },
    contractRequest: (_c, _o, done) => done({ status: 'approved' }),
    async verifyAccess() { return { status: approved ? 'ok' : 'missing' } },
    async createGroup(name, joinPolicy, roles, members, options) {
      const owner = activeUser!
      const gid = `${owner.provider}/groups/users/${owner.username}/${name.toLowerCase().replace(/ /g, '-')}`
      if (!groups.has(gid)) {
        const g: GroupRow = {
          group_id: gid,
          tags: ((options?.tags as string[] | undefined) ?? []).slice(),
          join_policy: joinPolicy,
          roles,
          discoverable: options?.discoverable as boolean | undefined,
          membership_visibility: options?.membership_visibility as string | undefined,
          members: new Map(members.map((m) => [m.member_key, m.role])),
        }
        groups.set(gid, g)
      }
      return { group_id: gid }
    },
    async create(_service, body, options) {
      const docId = `doc-${nextDoc++}`
      docs.set(docId, {
        doc_id: docId,
        author_key: activeUser!.username,
        body: structuredClone(body) as unknown as WorldSave,
        groups: new Set(options.groups),
      })
      return { doc_id: docId }
    },
    async read(_service, options) {
      const wanted = new Set(options.groups)
      return [...docs.values()]
        .filter((d) => [...d.groups].some((g) => wanted.has(g)))
        .map((d) => ({ doc_id: d.doc_id, author_key: d.author_key, body: structuredClone(d.body) }))
    },
    async readById(docId) {
      const doc = docs.get(docId)
      if (!doc) throw Object.assign(new Error('Not found'), { status: 404 })
      if (this.state.token && !approved) throw Object.assign(new Error('No app contract'), { status: 403 })
      const caller = this.state.token && activeUser ? activeUser.username : 'anon'
      const canRead = [...doc.groups].some((gid) => {
        const g = groups.get(gid)
        if (!g) return false
        return g.members.has(caller) || g.members.has(ANYONE)
      })
      if (!canRead) throw Object.assign(new Error('Not found'), { status: 404 }) // what the real node says
      return { doc_id: doc.doc_id, author_key: doc.author_key, body: structuredClone(doc.body) }
    },
    async update(docId, body) {
      const doc = docs.get(docId)
      if (doc) doc.body = structuredClone(body) as unknown as WorldSave
      return doc ?? {}
    },
    async leaveGroup() { return {} },
    async deleteGroup() { return {} },
    async delete(docId) { docs.delete(docId); return {} },
    async query() { return { rows: [] } },
    async getMyGroups(options) {
      const user = activeUser?.username ?? ''
      const tags = options?.tags ?? []
      return [...groups.values()]
        .filter((g) => g.members.has(user) && tags.every((t) => g.tags.includes(t)))
        .map((g) => ({ group_id: g.group_id }))
    },
    async getGroupMembers(groupId) {
      const g = groups.get(groupId)
      if (!g) throw Object.assign(new Error('Not found'), { status: 404 })
      return [...g.members.entries()].map(([member_key, role]) => ({ member_key, role }))
    },
    async addGroupMember(groupId, memberKey, role) {
      const g = groups.get(groupId)
      if (!g) throw Object.assign(new Error('Not found'), { status: 404 })
      g.members.set(memberKey, role)
      return { member_key: memberKey, role }
    },
    async removeGroupMember(groupId, memberKey) {
      groups.get(groupId)?.members.delete(memberKey)
      return { member_key: memberKey }
    },
    async documentAttachment(docId, groupId, options) {
      const attached = options?.attached ?? true
      attachments.push({ docId, groupId, attached })
      const doc = docs.get(docId)
      if (doc) {
        if (attached) doc.groups.add(groupId)
        else doc.groups.delete(groupId)
      }
      return { doc_id: docId, group_id: groupId, attached }
    },
  }

  const sdk: Web10Sdk = {
    createV3Client: () => client,
    openAuthPortal: () => ({} as Window),
    authListen: () => () => undefined,
    readTokenCookie: () => (activeUser ? 'tok' : null),
    decodeJwt: () => activeUser,
    isTokenExpired: () => false,
  }

  return {
    docs,
    groups,
    attachments,
    store,
    sdk,
    setUser: (u: WorldOwner | null) => { activeUser = u },
    setApproved: (on: boolean) => { approved = on },
  }
}

describe('DreamCast RPG cloud sharing & visiting', () => {
  const ALICE: WorldOwner = { username: 'alice', provider: 'api.localhost' }
  const BOB: WorldOwner = { username: 'bob', provider: 'api.localhost' }

  const makeSave = (owner: WorldOwner, id: string, iso = '2026-12-27T12:00:00Z') => {
    const s = createInitialState('saiyan', 4242, id)
    s.openedChestKeys.add('chest-9')
    return serializeWorld(s, owner, new Date(iso))
  }

  it('creates an invite-only per-world share group with viewer role, without opening the home group', async () => {
    const node = makeMemoryNode(ALICE)
    node.store.setItem(LINK_KEY, '1')
    const local = makeSave(ALICE, 'world-1')
    let status: CloudStatus = { kind: 'local' }
    const cloud = createCloud(
      { getLocal: () => local, isDirty: () => false, applyRemote: () => undefined, resolveConflict: async () => 'local', onStatus: (s) => { status = s } },
      { loadSdk: async () => node.sdk, origins: { api: 'http://api.localhost', auth: 'http://auth.localhost' }, store: node.store },
    )
    await cloud.syncNow()
    expect(status.kind).toBe('synced')

    const shared = await cloud.shareWith('@Bob')
    const gid = shareGroupId(ALICE, 'doc-1')
    expect(shared).toEqual({ docId: 'doc-1', groupId: gid, people: [{ key: 'bob', role: 'viewer' }], link: false })
    expect(node.attachments).toEqual([{ docId: 'doc-1', groupId: gid, attached: true }])

    // Share group has invite policy, hidden membership, SHARE_TAG and viewer readAll role.
    const shareGroup = node.groups.get(gid)!
    expect(shareGroup.join_policy).toBe('invite')
    expect(shareGroup.tags).toEqual([SHARE_TAG])
    expect(shareGroup.discoverable).toBe(false)
    expect(shareGroup.membership_visibility).toBe('hidden')
    expect(shareGroup.roles).toContainEqual({ name: 'viewer', permissions: { [SAVE_SERVICE]: ['readAll'] } })
    expect(shareGroup.members.get('bob')).toBe('viewer')
    expect(shareGroup.members.has(ANYONE)).toBe(false)

    // Private home group stays private (owner only).
    const homeGroup = node.groups.get('api.localhost/groups/users/alice/web10-dreamcast')!
    expect([...homeGroup.members.keys()]).toEqual(['alice'])

    // Rejects invalid / reserved / self usernames.
    await expect(cloud.shareWith('anyone')).rejects.toThrow()
    await expect(cloud.shareWith('alice')).rejects.toThrow()
    await expect(cloud.shareWith('bad name!')).rejects.toThrow()

    // Unsharing removes the viewer.
    const afterRemove = await cloud.unshareWith('bob')
    expect(afterRemove.people).toEqual([])
    expect(shareGroup.members.has('bob')).toBe(false)
  })

  it('toggles anyone-with-the-link viewer access explicitly and supports anonymous visiting', async () => {
    const node = makeMemoryNode(ALICE)
    node.store.setItem(LINK_KEY, '1')
    const local = makeSave(ALICE, 'world-public')
    const ownerCloud = createCloud(
      { getLocal: () => local, isDirty: () => false, applyRemote: () => undefined, resolveConflict: async () => 'local', onStatus: () => undefined },
      { loadSdk: async () => node.sdk, origins: { api: 'http://api.localhost', auth: 'http://auth.localhost' }, store: node.store },
    )
    await ownerCloud.syncNow()

    // Private before link is enabled: signed-out visitor gets needs-signin.
    const anonNode = makeMemoryNode(null)
    // Share backing maps between owner and anon.
    const anonCloud = createCloud(
      { getLocal: () => null, isDirty: () => false, applyRemote: () => undefined, resolveConflict: async () => 'later', onStatus: () => undefined },
      { loadSdk: async () => ({ ...node.sdk, readTokenCookie: () => null, decodeJwt: () => null }), origins: { api: 'http://api.localhost', auth: 'http://auth.localhost' }, store: anonNode.store },
    )
    const denied = await anonCloud.loadVisit('doc-1')
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.kind).toBe('needs-signin')

    // Turn link ON → anonymous visitor can load seed + world_deltas.
    const on = await ownerCloud.setShareLink(true)
    expect(on.link).toBe(true)
    const ok = await anonCloud.loadVisit('doc-1')
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.owner).toBe('alice')
      expect(ok.save.seed).toBe(4242)
      expect(ok.save.world_deltas.openedChestKeys).toEqual(['chest-9'])
    }

    // Turn link OFF → anonymous visitor is denied again.
    const off = await ownerCloud.setShareLink(false)
    expect(off.link).toBe(false)
    const deniedAgain = await anonCloud.loadVisit('doc-1')
    expect(deniedAgain.ok).toBe(false)
    expect((await anonCloud.loadVisit('does-not-exist')).ok).toBe(false)
  })

  it('lists worlds shared with me and ignores spoofed docs from non-creators', async () => {
    const node = makeMemoryNode(BOB)
    node.store.setItem(LINK_KEY, '1')
    const bobSave = makeSave(BOB, 'world-bob', '2026-12-27T11:00:00Z')
    const bobCloud = createCloud(
      { getLocal: () => bobSave, isDirty: () => false, applyRemote: () => undefined, resolveConflict: async () => 'local', onStatus: () => undefined },
      { loadSdk: async () => node.sdk, origins: { api: 'http://api.localhost', auth: 'http://auth.localhost' }, store: node.store },
    )
    await bobCloud.syncNow()
    const bobShare = await bobCloud.shareWith('alice')

    // Spoofed doc authored by mallory attached to bob's share group must be ignored!
    node.docs.set('doc-spoof', {
      doc_id: 'doc-spoof',
      author_key: 'mallory',
      body: makeSave({ username: 'mallory', provider: 'api.localhost' }, 'world-spoof', '2026-12-28T00:00:00Z'),
      groups: new Set([bobShare.groupId!]),
    })

    // Switch to Alice.
    node.setUser(ALICE)
    const aliceSave = makeSave(ALICE, 'world-alice')
    const aliceCloud = createCloud(
      { getLocal: () => aliceSave, isDirty: () => false, applyRemote: () => undefined, resolveConflict: async () => 'local', onStatus: () => undefined },
      { loadSdk: async () => node.sdk, origins: { api: 'http://api.localhost', auth: 'http://auth.localhost' }, store: node.store },
    )
    await aliceCloud.syncNow()
    const shared = await aliceCloud.listShared()
    expect(shared.map((w) => ({ docId: w.docId, owner: w.owner }))).toEqual([{ docId: 'doc-1', owner: 'bob' }])
  })
})
