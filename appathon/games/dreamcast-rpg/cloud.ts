/** web10 sync for the DreamCast RPG save (the only network code in the game).
 *
 * Opt-in and quiet: until the player taps "Sign in & sync" once, the SDK is
 * never even fetched and nothing leaves the device. After that this device
 * remembers the choice, signs back in silently and keeps one
 * `web10_dreamcast_worlds` document per world in the player's own private
 * group, written at most every few seconds. `localStorage` stays the source of
 * truth for play; web10 is the copy that follows you to another device.
 */

import { loadWeb10Sdk, web10Origins, type Web10Client, type Web10Sdk } from '../../shared/web10-sdk'
import {
  ANYONE,
  SAVE_SERVICE,
  SHARE_TAG,
  decideSync,
  groupCreator,
  normalizeUsername,
  parseWorldSave,
  shareGroupId,
  shareGroupName,
  type WorldOwner,
  type WorldSave,
} from './save'

export const LINK_KEY = 'web10-dreamcast-rpg:cloud-linked'
const HOME_NAME = 'web10-dreamcast'
const PERMISSIONS = ['readAll', 'create', 'updateOwn', 'deleteOwn']
const OWNER_ROLE = {
  name: 'owner',
  permissions: { [SAVE_SERVICE]: PERMISSIONS, group: ['manageRoles', 'assignRoles', 'revokeRoles', 'deleteGroup'] },
}
const VIEWER_ROLE = {
  name: 'viewer',
  permissions: { [SAVE_SERVICE]: ['readAll'] },
}
const PUSH_DEBOUNCE_MS = 4000
const PAGE = 50
const MEMBERS_PAGE = 500

export type SharePerson = { key: string; role: string }
export type ShareState = { docId: string; groupId: string | null; people: SharePerson[]; link: boolean }
export type SharedWorld = { docId: string; owner: string; groupId: string; save: WorldSave }
export type VisitResult =
  | { ok: true; docId: string; owner: string; save: WorldSave }
  | { ok: false; kind: 'not-found' | 'needs-signin' | 'needs-approval' | 'error'; message: string }

export type CloudStatus =
  | { kind: 'local' }
  | { kind: 'connecting' }
  | { kind: 'needs-signin' }
  | { kind: 'needs-approval'; user: WorldOwner }
  | { kind: 'syncing'; user: WorldOwner }
  | { kind: 'synced'; user: WorldOwner; at: string }
  | { kind: 'conflict'; user: WorldOwner }
  | { kind: 'error'; user: WorldOwner | null; message: string }

export type ConflictChoice = 'remote' | 'local' | 'later'

export interface CloudHooks {
  getLocal(): WorldSave | null
  /** True once the player has acted since this page loaded. */
  isDirty(): boolean
  applyRemote(save: WorldSave): void
  resolveConflict(local: WorldSave, remote: WorldSave): Promise<ConflictChoice>
  onStatus(status: CloudStatus): void
}

export interface Cloud {
  /** Silent re-sync on page load — a no-op unless this device opted in earlier. */
  start(): void
  /** Start fetching the SDK (call from a click so the sign-in popup is not blocked later). */
  preload(): void
  connect(): Promise<void>
  syncNow(): Promise<void>
  /** Schedule a debounced push of the newest local save. No-op when not signed in. */
  queuePush(): void
  /** Stop syncing on this device. Does not sign the account out of web10. */
  disconnect(): void
  user(): WorldOwner | null
  /** Sharing & visiting (modeled on appathon/drive/src/store.ts). */
  getShareState(): Promise<ShareState>
  shareWith(username: string): Promise<ShareState>
  unshareWith(username: string): Promise<ShareState>
  setShareLink(on: boolean): Promise<ShareState>
  listShared(): Promise<SharedWorld[]>
  loadVisit(docId: string): Promise<VisitResult>
  /** Sign in & approve access without forcing a local push (used by visitors opening a private link). */
  connectForRead(): Promise<boolean>
}

export interface CloudDeps {
  loadSdk?: () => Promise<Web10Sdk>
  origins?: { api: string; auth: string }
  store?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
}

export function isLinked(store: Pick<Storage, 'getItem'> = localStorage): boolean {
  try { return store.getItem(LINK_KEY) === '1' } catch { return false }
}
function setLinked(on: boolean, store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage): void {
  try { if (on) store.setItem(LINK_KEY, '1'); else store.removeItem(LINK_KEY) } catch { /* private mode */ }
}

const errorDetail = (error: unknown): string => {
  const e = error as { message?: unknown; details?: unknown }
  return `${e?.message ?? ''} ${typeof e?.details === 'string' ? e.details : ''}`.trim()
}
const errorStatus = (error: unknown): number => Number((error as { status?: unknown })?.status)
const message = (error: unknown): string => {
  const status = errorStatus(error)
  if (status === 401 || status === 403) return 'web10 no longer allows saving. Authorize again.'
  return error instanceof Error && error.message ? error.message : 'Could not reach your web10 node.'
}

export function createCloud(hooks: CloudHooks, deps: CloudDeps = {}): Cloud {
  const { api, auth } = deps.origins ?? web10Origins()
  const fetchSdk = deps.loadSdk ?? loadWeb10Sdk
  const linkStore = deps.store ?? localStorage
  let sdk: Web10Sdk | null = null
  let client: Web10Client | null = null
  let me: WorldOwner | null = null
  let home = ''
  let homeReady: Promise<void> | null = null
  let timer = 0
  let chain: Promise<void> = Promise.resolve()
  let conflicted = false
  /** Signed in AND approved — the only state in which anything is pushed. */
  let ready = false
  const docIds = new Map<string, string>()

  const set = (status: CloudStatus): void => hooks.onStatus(status)
  const preload = (): void => { void fetchSdk().then((s) => { sdk = s }, () => undefined) }

  async function ensureSdk(): Promise<Web10Sdk> {
    sdk ??= await fetchSdk()
    client ??= sdk.createV3Client({ apiOrigin: api })
    return sdk
  }

  /** Reads the shared sign-in cookie into the client; null when signed out or expired. */
  function readUser(): WorldOwner | null {
    if (!sdk || !client) return null
    const token = sdk.readTokenCookie()
    if (!token || sdk.isTokenExpired(token)) return null
    const who = sdk.decodeJwt(token)
    if (!who?.username || !who.provider) return null
    if (client.state.token !== token) client.setToken(token)
    return { username: who.username, provider: who.provider }
  }

  const approved = (): Promise<boolean> =>
    client!.verifyAccess({ services: [SAVE_SERVICE], operations: ['create', 'readAll'] }).then(({ status }) => status === 'ok', () => false)

  const approvedRead = (): Promise<boolean> =>
    client!.verifyAccess({ services: [SAVE_SERVICE], operations: ['readAll'] }).then(({ status }) => status === 'ok', () => false)

  function ensureHome(): Promise<void> {
    homeReady ??= client!.createGroup(
      HOME_NAME, 'invite', [OWNER_ROLE], [{ member_key: me!.username, role: 'owner' }],
      { discoverable: false, membership_visibility: 'hidden' },
    ).then(() => undefined, (error) => { homeReady = null; throw error })
    return homeReady
  }

  async function fetchRemote(): Promise<WorldSave[]> {
    await ensureHome()
    const docs = await client!.read(SAVE_SERVICE, { groups: [home], limit: PAGE, order: 'desc' })
    const saves: WorldSave[] = []
    for (const doc of docs) {
      const save = parseWorldSave(doc.body)
      if (!save) continue
      saves.push(save)
      // Newest doc per world wins if a world ever has duplicates.
      const prev = docIds.get(save.world_id)
      if (!prev) docIds.set(save.world_id, doc.doc_id)
    }
    return saves
  }

  async function push(save: WorldSave): Promise<void> {
    await ensureHome()
    const body = { ...save, owner: me! } as unknown as Record<string, unknown>
    const known = docIds.get(save.world_id)
    if (known) {
      await client!.update(known, body)
    } else {
      const doc = await client!.create(SAVE_SERVICE, body, { groups: [home] })
      docIds.set(save.world_id, doc.doc_id)
    }
  }

  /** Full reconcile — runs on sign-in, page load and manual "Sync now". */
  async function reconcile(): Promise<void> {
    if (!client || !me) return
    set({ kind: 'syncing', user: me })
    try {
      const remotes = await fetchRemote()
      const local = hooks.getLocal()
      const decision = decideSync(local, remotes, hooks.isDirty())
      if (decision.action === 'pull' && decision.remote) {
        hooks.applyRemote(decision.remote)
      } else if (decision.action === 'push' && local) {
        await push(local)
      } else if (decision.action === 'ask' && local && decision.remote) {
        conflicted = true
        set({ kind: 'conflict', user: me })
        const choice = await hooks.resolveConflict(local, decision.remote)
        if (choice === 'later') return
        conflicted = false
        if (choice === 'remote') hooks.applyRemote(decision.remote)
        else await push(hooks.getLocal() ?? local)
      }
      set({ kind: 'synced', user: me, at: new Date().toISOString() })
    } catch (error) {
      console.warn('[dreamcast] web10 sync failed', error)
      set({ kind: 'error', user: me, message: message(error) })
    }
  }

  const run = (job: () => Promise<void>): Promise<void> => (chain = chain.then(job, job))

  async function resume(): Promise<void> {
    set({ kind: 'connecting' })
    try {
      await ensureSdk()
    } catch (error) {
      console.warn('[dreamcast] web10 SDK unavailable', error)
      set({ kind: 'error', user: null, message: 'Could not load web10 sign-in.' })
      return
    }
    ready = false
    me = readUser()
    if (!me) { set({ kind: 'needs-signin' }); return }
    home = `${me.provider}/groups/users/${me.username}/${HOME_NAME}`
    homeReady = null
    if (!(await approved())) { set({ kind: 'needs-approval', user: me }); return }
    ready = true
    await reconcile()
  }

  async function openAuthAndApprove(): Promise<void> {
    await ensureSdk()
    const popup = sdk!.openAuthPortal(auth)
    if (!popup) throw new Error('Your browser blocked the sign-in window. Allow pop-ups and try again.')
    const consent = new Promise<void>((resolve, reject) => {
      client!.contractRequest(
        [{ kind: 'app', app_origin: location.origin, permissions: { [SAVE_SERVICE]: PERMISSIONS } }],
        auth,
        (reply) => reply.status === 'approved'
          ? resolve()
          : reject(new Error(reply.status === 'denied' ? 'DreamCast needs that permission to keep your world.' : reply.errors?.[0] ?? 'Sign-in did not finish.')),
      )
    })
    const landed = new Promise<void>((resolve) => {
      const poll = window.setInterval(() => {
        if (!readUser()) return
        clearInterval(poll)
        resolve()
      }, 250)
      window.setTimeout(() => clearInterval(poll), 180_000)
    })
    await Promise.all([consent, landed])
  }

  async function connect(): Promise<void> {
    set({ kind: 'connecting' })
    try {
      await openAuthAndApprove()
      setLinked(true, linkStore)
      await run(resume)
    } catch (error) {
      set({ kind: 'error', user: me, message: message(error) })
    }
  }

  async function connectForRead(): Promise<boolean> {
    try {
      await openAuthAndApprove()
      me = readUser()
      return me !== null
    } catch {
      return false
    }
  }

  function needReady(): { client: Web10Client; me: WorldOwner } {
    if (!client || !me || !ready) throw new Error('Sign in and sync your world first.')
    return { client, me }
  }

  async function ensureCurrentDocId(): Promise<string> {
    const { me: owner } = needReady()
    const local = hooks.getLocal()
    if (!local) throw new Error('No world save found yet. Take a step first.')
    let docId = docIds.get(local.world_id)
    if (!docId) {
      await push(local)
      docId = docIds.get(local.world_id)
    }
    if (!docId) {
      await fetchRemote()
      docId = docIds.get(local.world_id)
    }
    if (!docId) throw new Error(`Could not locate your saved world for @${owner.username}.`)
    return docId
  }

  async function ensureShare(docId: string): Promise<string> {
    const { client: c, me: owner } = needReady()
    const slug = shareGroupName(docId)
    const groupId = shareGroupId(owner, docId)
    await c.createGroup(
      slug,
      'invite',
      [OWNER_ROLE, VIEWER_ROLE],
      [{ member_key: owner.username, role: 'owner' }],
      { discoverable: false, tags: [SHARE_TAG], membership_visibility: 'hidden' },
    )
    await c.documentAttachment(docId, groupId, { attached: true })
    return groupId
  }

  async function findShareGroup(docId: string): Promise<string | null> {
    const { client: c, me: owner } = needReady()
    const expected = shareGroupId(owner, docId)
    const groups = await c.getMyGroups({ tags: [SHARE_TAG] })
    return groups.some((g) => g.group_id === expected) ? expected : null
  }

  async function readShareState(docId: string, knownGroupId?: string | null): Promise<ShareState> {
    const { client: c, me: owner } = needReady()
    const groupId = knownGroupId === undefined ? await findShareGroup(docId) : knownGroupId
    if (!groupId) return { docId, groupId: null, people: [], link: false }
    const members = await c.getGroupMembers(groupId, { limit: MEMBERS_PAGE })
    const link = members.some((m) => m.member_key === ANYONE)
    const people = members
      .map((m) => ({ key: m.member_key, role: m.role ?? 'viewer' }))
      .filter((m) => m.key !== owner.username && m.key !== ANYONE)
    return { docId, groupId, people, link }
  }

  async function getShareState(): Promise<ShareState> {
    const local = hooks.getLocal()
    const docId = local ? docIds.get(local.world_id) ?? null : null
    if (!docId) return { docId: '', groupId: null, people: [], link: false }
    return readShareState(docId)
  }

  async function shareWith(username: string): Promise<ShareState> {
    const { client: c, me: owner } = needReady()
    const name = normalizeUsername(username)
    if (!name) throw new Error('Enter a web10 username, like ada.')
    if (name === owner.username.toLowerCase()) throw new Error('You already own this world.')
    const docId = await ensureCurrentDocId()
    const groupId = await ensureShare(docId)
    await c.addGroupMember(groupId, name, 'viewer')
    return readShareState(docId, groupId)
  }

  async function unshareWith(username: string): Promise<ShareState> {
    const { client: c } = needReady()
    const local = hooks.getLocal()
    const docId = local ? docIds.get(local.world_id) : undefined
    if (!docId) return { docId: '', groupId: null, people: [], link: false }
    const groupId = await findShareGroup(docId)
    if (!groupId) return { docId, groupId: null, people: [], link: false }
    await c.removeGroupMember(groupId, username.trim().replace(/^@/, '').toLowerCase())
    return readShareState(docId, groupId)
  }

  async function setShareLink(on: boolean): Promise<ShareState> {
    const { client: c } = needReady()
    if (on) {
      const docId = await ensureCurrentDocId()
      const groupId = await ensureShare(docId)
      await c.addGroupMember(groupId, ANYONE, 'viewer')
      return readShareState(docId, groupId)
    }
    const local = hooks.getLocal()
    const docId = local ? docIds.get(local.world_id) : undefined
    if (!docId) return { docId: '', groupId: null, people: [], link: false }
    const groupId = await findShareGroup(docId)
    if (!groupId) return { docId, groupId: null, people: [], link: false }
    await c.removeGroupMember(groupId, ANYONE)
    return readShareState(docId, groupId)
  }

  async function listShared(): Promise<SharedWorld[]> {
    const { client: c, me: owner } = needReady()
    const groups = await c.getMyGroups({ tags: [SHARE_TAG] })
    const foreign = groups
      .map((g) => g.group_id)
      .filter((id) => {
        const creator = groupCreator(id)
        return creator !== null && creator !== owner.username
      })
    if (!foreign.length) return []
    const found = new Map<string, SharedWorld>()
    for (const groupId of foreign) {
      const expectedOwner = groupCreator(groupId)!
      let docs: Array<{ doc_id: string; author_key?: string; body: unknown }>
      try {
        docs = await c.read(SAVE_SERVICE, { groups: [groupId], limit: PAGE, order: 'desc' })
      } catch (error) {
        console.warn('[dreamcast] could not read shared group', groupId, error)
        continue
      }
      for (const doc of docs) {
        // Any member could attach a document to a group, so only trust records
        // authored by the creator of the share group they appear in.
        if (doc.author_key !== expectedOwner) continue
        const save = parseWorldSave(doc.body)
        if (!save) continue
        if (!found.has(doc.doc_id)) {
          found.set(doc.doc_id, { docId: doc.doc_id, owner: expectedOwner, groupId, save })
        }
      }
    }
    return [...found.values()].sort((a, b) => Date.parse(b.save.updated_at) - Date.parse(a.save.updated_at))
  }

  async function loadVisit(docId: string): Promise<VisitResult> {
    try {
      await ensureSdk()
    } catch (error) {
      console.warn('[dreamcast] web10 SDK unavailable for visit', error)
      return { ok: false, kind: 'error', message: 'Could not load web10 to open this world.' }
    }
    const token = sdk!.readTokenCookie()
    const signedIn = !!token && !sdk!.isTokenExpired(token)
    if (signedIn && token) {
      if (client!.state.token !== token) client!.setToken(token)
      const who = sdk!.decodeJwt(token)
      me = who?.username && who.provider ? { username: who.username, provider: who.provider } : null
    } else if (client!.state.token) {
      // Clear any stale token so public (`anyone`) links read cleanly as anon.
      client!.setToken('')
      me = null
    }
    try {
      const doc = await client!.readById(docId, SAVE_SERVICE)
      const save = parseWorldSave(doc.body)
      if (!save) {
        return { ok: false, kind: 'not-found', message: 'This shared world could not be read.' }
      }
      const owner = doc.author_key || save.owner?.username || 'player'
      return { ok: true, docId: doc.doc_id || docId, owner, save }
    } catch (error) {
      const status = errorStatus(error)
      if (status === 401 || status === 403) {
        if (!signedIn) {
          return { ok: false, kind: 'needs-signin', message: 'Sign in to see if this world is shared with you.' }
        }
        if (/no app contract/i.test(errorDetail(error)) || !(await approvedRead())) {
          return { ok: false, kind: 'needs-approval', message: 'Approve read access to visit shared worlds.' }
        }
        return { ok: false, kind: 'not-found', message: 'This world does not exist, or it is not shared with you.' }
      }
      if (status === 404) {
        return { ok: false, kind: 'not-found', message: 'This world does not exist, or it is not shared with you.' }
      }
      return { ok: false, kind: 'error', message: message(error) }
    }
  }

  function queuePush(): void {
    if (!client || !me || !ready || conflicted) return
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      void run(async () => {
        const local = hooks.getLocal()
        if (!local || !client || !me || !ready || conflicted) return
        set({ kind: 'syncing', user: me })
        try {
          await push(local)
          set({ kind: 'synced', user: me, at: new Date().toISOString() })
        } catch (error) {
          console.warn('[dreamcast] web10 save failed', error)
          set({ kind: 'error', user: me, message: message(error) })
        }
      })
    }, PUSH_DEBOUNCE_MS)
  }

  return {
    start() { if (isLinked(linkStore)) void run(resume) },
    preload,
    connect,
    syncNow: () => run(client && me ? reconcile : resume),
    queuePush,
    disconnect() {
      window.clearTimeout(timer)
      setLinked(false, linkStore)
      conflicted = false
      me = null
      ready = false
      set({ kind: 'local' })
    },
    user: () => me,
    getShareState,
    shareWith,
    unshareWith,
    setShareLink,
    listShared,
    loadVisit,
    connectForRead,
  }
}
