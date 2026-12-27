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
import { SAVE_SERVICE, decideSync, parseWorldSave, type WorldOwner, type WorldSave } from './save'

export const LINK_KEY = 'web10-dreamcast-rpg:cloud-linked'
const HOME_NAME = 'web10-dreamcast'
const PERMISSIONS = ['readAll', 'create', 'updateOwn', 'deleteOwn']
const OWNER_ROLE = {
  name: 'owner',
  permissions: { [SAVE_SERVICE]: PERMISSIONS, group: ['manageRoles', 'assignRoles', 'revokeRoles', 'deleteGroup'] },
}
const PUSH_DEBOUNCE_MS = 4000
const PAGE = 50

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
}

export function isLinked(store: Pick<Storage, 'getItem'> = localStorage): boolean {
  try { return store.getItem(LINK_KEY) === '1' } catch { return false }
}
function setLinked(on: boolean): void {
  try { if (on) localStorage.setItem(LINK_KEY, '1'); else localStorage.removeItem(LINK_KEY) } catch { /* private mode */ }
}

const message = (error: unknown): string => {
  const status = Number((error as { status?: unknown })?.status)
  if (status === 401 || status === 403) return 'web10 no longer allows saving. Authorize again.'
  return error instanceof Error && error.message ? error.message : 'Could not reach your web10 node.'
}

export function createCloud(hooks: CloudHooks): Cloud {
  const { api, auth } = web10Origins()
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
  const preload = (): void => { void loadWeb10Sdk().then((s) => { sdk = s }, () => undefined) }

  async function ensureSdk(): Promise<Web10Sdk> {
    sdk ??= await loadWeb10Sdk()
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

  async function connect(): Promise<void> {
    set({ kind: 'connecting' })
    try {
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
      setLinked(true)
      await run(resume)
    } catch (error) {
      set({ kind: 'error', user: me, message: message(error) })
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
    start() { if (isLinked()) void run(resume) },
    preload,
    connect,
    syncNow: () => run(client && me ? reconcile : resume),
    queuePush,
    disconnect() {
      window.clearTimeout(timer)
      setLinked(false)
      conflicted = false
      me = null
      ready = false
      set({ kind: 'local' })
    },
    user: () => me,
  }
}
