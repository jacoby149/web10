/** Shared Google-Account-style web10 profile & acting-identity picker.
 *
 * Works across every Appathon surface:
 * - All 12 games and 4 art tools (mounted via `shared/play.ts`)
 * - Launcher shelves: Home, Games, Art (mounted via `shared/launcher.ts`)
 * - Hubs and shared demo (mounted via `shared/app.ts`)
 * - web10 Drive (reused by `drive/src/ui/AccountMenu.tsx`)
 *
 * Design & security invariants (D60, acting-identity.md, design.md):
 * - Zero network calls and zero SDK bundle load when signed out.
 * - Uses the exact same acting-identity storage key as web10-social:
 *   `social:acting:${provider}:${username}` (tab-local sessionStorage snapshot
 *   backed by remembered localStorage preference; identifier only, never a grant).
 * - Eligible group identities are loaded lazily ONLY when the popover opens.
 * - Preview-then-confirm: clicking an identity row previews it; `Use identity`
 *   commits it; Escape / outside click / Close discards the preview.
 * - Every async read is fenced by a generation counter and token fingerprint so
 *   stale responses after sign-out or account switch are discarded.
 */

import './account.css'
import { loadWeb10Sdk, readTokenFromCookie, suiteLinks, web10Origins, type TokenHint, type Web10Client, type Web10Sdk } from './web10-sdk'

const GROUP_IDENTITY_SERVICE = 'web10-social-group-identity'
const ELIGIBLE_SERVICES = ['*', 'posts', 'comments', 'reactions', 'web10_game_scores', 'web10_artworks', 'web10_ink_articles'] as const
const SAFE_USER = /^[a-zA-Z0-9._@+-]{1,64}$/
const SAFE_AUTHOR_KEY = /^[a-zA-Z0-9._@+-]+(?:\/users\/[a-zA-Z0-9._@+-]+)?$/
const SAFE_GROUP_ID = /^[a-zA-Z0-9._:/@+-]{1,256}$/
const FACE_PREPARE = {
  face: { bodyField: 'body', mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' },
}

export interface AccountProfile {
  displayName?: string
  avatarUrl?: string | null
}

export interface IdentityChoice {
  id: string
  name: string
  slug: string
  avatarUrl?: string | null
}

export interface AccountExtraAction {
  label: string
  onClick: () => void
}

export interface LeaderboardMenuEntry {
  rank: number
  name: string
  author: string
  scoreText: string
  avatarUrl?: string | null
}

export interface LeaderboardMenuConfig {
  label: string
  getLocalBest: () => string | null
  openFull: (tab?: 'following' | 'everyone') => void
  loadTop: (tab: 'following' | 'everyone') => Promise<{ rows: LeaderboardMenuEntry[]; error?: string }>
}

let registeredLeaderboard: LeaderboardMenuConfig | null = null

/** Registers the active game's leaderboard so it renders inside the Account menu instead of a separate header icon. */
export function registerLeaderboardMenu(config: LeaderboardMenuConfig): void {
  registeredLeaderboard = config
}

export interface AccountButtonOptions {
  /** Selector or element to append the account control into. */
  mount?: string | Element
  /** Called right after sign-out clears the token cookie. */
  onSignOut?: () => void
  /** Called right after sign-in completes via the popup. */
  onSignIn?: () => void
  /** Optional app-specific menu items (e.g. Drive's theme toggle). */
  extraActions?: AccountExtraAction[]
  /** For an app that asks for its own permission when signing in, such as web10 Learning. */
  app?: {
    signedOut: SignedOutCopy
    /** Signs in and asks for permission. Resolves to what went wrong, or null. */
    signIn: () => Promise<string | null>
    /** How the signed-in person's work is doing, and what to do about it. */
    state: () => { text: string; action?: AccountExtraAction } | null
    /** Everything belongs to the person, so there is no group identity to choose. */
    personalOnly?: boolean
    onOpen?: () => void
  }
}

export interface SignedOutCopy {
  kicker: string
  title: string
  badgeSvg: string
  perks: Array<{ svg: string; title: string; sub: string }>
}

export interface AccountSnapshot {
  user: TokenHint | null
  profile: AccountProfile | null
  actingId: string | null
  actingFace: IdentityChoice | null
}

type AccountListener = (snapshot: AccountSnapshot) => void
const listeners = new Set<AccountListener>()
let cachedProfile: { key: string; value: AccountProfile } | null = null
let cachedGroupFaces = new Map<string, IdentityChoice>()
let lastAuthKey = ''
let cachedSdk: { web10: Web10Sdk; client: Web10Client } | null = null
let sdkLoadPromise: Promise<{ web10: Web10Sdk; client: Web10Client }> | null = null
let authListenerInstalled = false

// ── Pure helpers (exported for unit tests) ──────────────────────────────────

export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password
      ? parsed.href
      : null
  } catch {
    return null
  }
}

export function userFollowersGroup(username: string, provider: string): string | null {
  if (!SAFE_USER.test(username) || !/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/.test(provider)) return null
  return `${provider}/groups/users/${username}/followers`
}

export function buildProfileFaceQuery(authorKey: string): string {
  if (!SAFE_AUTHOR_KEY.test(authorKey)) throw new Error(`Invalid author key: ${authorKey}`)
  const escaped = authorKey.replaceAll("'", "''")
  return `SELECT author_key AS author_key, body AS body FROM profile
WHERE author_key IN ('${escaped}')
QUALIFY row_number() OVER (PARTITION BY author_key ORDER BY created_at DESC) = 1`
}

export function buildGroupFaceQuery(groupIds?: readonly string[]): string {
  if (!groupIds) {
    return `SELECT group_id AS group_id, author_key AS author_key, body AS body FROM \`${GROUP_IDENTITY_SERVICE}\`
QUALIFY row_number() OVER (PARTITION BY group_id ORDER BY created_at DESC) = 1`
  }
  const valid = groupIds.filter((id) => SAFE_GROUP_ID.test(id))
  if (!valid.length) throw new Error('No valid group IDs')
  const list = valid.map((id) => `'${id.replaceAll("'", "''")}'`).join(', ')
  return `SELECT group_id AS group_id, author_key AS author_key, body AS body FROM \`${GROUP_IDENTITY_SERVICE}\`
WHERE group_id IN (${list})
QUALIFY row_number() OVER (PARTITION BY group_id ORDER BY created_at DESC) = 1`
}

export function isGroupEligible(rolePermissions: Record<string, string[]> | undefined): boolean {
  if (!rolePermissions || typeof rolePermissions !== 'object') return false
  return ELIGIBLE_SERVICES.some((service) => {
    const ops = rolePermissions[service]
    return Array.isArray(ops) && ops.includes('create')
  })
}

export function parseJsonBody(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value !== 'string') return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

export function extractDisplayProfile(row: { body?: unknown; avatar_url?: unknown } | undefined): AccountProfile {
  if (!row) return {}
  const body = parseJsonBody(row.body)
  const displayName = typeof body.display_name === 'string' && body.display_name.trim()
    ? body.display_name.trim()
    : typeof body.name === 'string' && body.name.trim()
      ? body.name.trim()
      : undefined
  const avatarUrl = safeUrl(row.avatar_url)
  return { ...(displayName ? { displayName } : {}), ...(avatarUrl ? { avatarUrl } : {}) }
}

/** Matches web10-social's exact acting-identity storage key. */
export function actingStorageKey(user: Pick<TokenHint, 'provider' | 'username'>): string {
  return `social:acting:${user.provider}:${user.username}`
}

export function groupSlug(groupId: string): string {
  const parts = groupId.split('/')
  return parts[parts.length - 1] || groupId
}

export function profileSocialUrl(socialOrigin: string, user: Pick<TokenHint, 'username'>, actingId: string | null): string {
  if (actingId) return `${socialOrigin.replace(/\/$/, '')}/groups/${encodeURIComponent(actingId)}`
  return `${socialOrigin.replace(/\/$/, '')}/u/${encodeURIComponent(user.username)}`
}

export function getActingIdentity(
  user: Pick<TokenHint, 'provider' | 'username'> | null,
  session?: Pick<Storage, 'getItem' | 'setItem'>,
  local?: Pick<Storage, 'getItem'>,
): string | null {
  if (!user) return null
  const key = actingStorageKey(user)
  const sStore = session ?? safeSessionStorage()
  const lStore = local ?? safeLocalStorage()
  try {
    let raw = sStore?.getItem(key) ?? null
    if (raw === null) {
      try { raw = lStore?.getItem(key) ?? '' } catch { raw = '' }
      // Snapshot personal identity too so another tab cannot silently switch this tab.
      try { sStore?.setItem(key, raw) } catch { /* storage optional */ }
    }
    return raw ? raw : null
  } catch {
    return null
  }
}

export function setActingIdentity(
  user: Pick<TokenHint, 'provider' | 'username'>,
  groupId: string | null,
  session?: Pick<Storage, 'setItem'>,
  local?: Pick<Storage, 'setItem'>,
): void {
  const key = actingStorageKey(user)
  const val = groupId ?? ''
  const sStore = session ?? safeSessionStorage()
  const lStore = local ?? safeLocalStorage()
  try { sStore?.setItem(key, val) } catch { /* storage optional */ }
  try { lStore?.setItem(key, val) } catch { /* storage optional */ }
  console.info('[web10-account] acting identity changed', { user: user.username, group: Boolean(groupId) })
  notifyListeners()
}

function safeSessionStorage(): Storage | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage } catch { return null }
}

function safeLocalStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

// ── Shared reactive account state ───────────────────────────────────────────

function userKey(user: TokenHint | null): string {
  return user ? `${user.provider}:${user.username}` : ''
}

export function getAccountSnapshot(): AccountSnapshot {
  const user = readTokenFromCookie()
  const key = userKey(user)
  const profile = user && cachedProfile?.key === key ? cachedProfile.value : null
  const actingId = getActingIdentity(user)
  const actingFace = actingId ? (cachedGroupFaces.get(actingId) ?? { id: actingId, name: groupSlug(actingId), slug: groupSlug(actingId) }) : null
  return { user, profile, actingId, actingFace }
}

export function onAccountChange(listener: AccountListener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifyListeners(): void {
  const snapshot = getAccountSnapshot()
  for (const listener of listeners) {
    try { listener(snapshot) } catch (err) { console.warn('[web10-account] listener failed', err) }
  }
}

/** Call after signing in some other way than the account card. */
export function accountChanged(): void {
  const user = readTokenFromCookie()
  if (userKey(user) !== lastAuthKey) {
    lastAuthKey = userKey(user)
    cachedProfile = null
    cachedGroupFaces.clear()
  }
  notifyListeners()
  if (user) void refreshProfile(user)
}

async function ensureSdk(): Promise<{ web10: Web10Sdk; client: Web10Client }> {
  if (cachedSdk) return cachedSdk
  const { api } = web10Origins()
  sdkLoadPromise ??= loadWeb10Sdk().then((web10) => {
    const client = web10.createV3Client({ apiOrigin: api })
    if (!authListenerInstalled) {
      authListenerInstalled = true
      web10.authListen(() => {
        const nextUser = readTokenFromCookie()
        const nextKey = userKey(nextUser)
        if (nextKey !== lastAuthKey) {
          lastAuthKey = nextKey
          cachedProfile = null
          cachedGroupFaces.clear()
        }
        notifyListeners()
        if (nextUser) void refreshProfile(nextUser)
      })
    }
    cachedSdk = { web10, client }
    return cachedSdk
  })
  return sdkLoadPromise
}

export async function refreshProfile(user: TokenHint): Promise<AccountProfile | null> {
  const { api } = web10Origins()
  const key = userKey(user)
  const followers = userFollowersGroup(user.username, user.provider)
  if (!followers) return null
  try {
    // Public /followers profile faces are anyone-readable (D58 point 7).
    // Omit the app token so apps whose contract only covers their own service
    // (games, art tools, hubs, Drive) are not rejected with 403 at /v3/query.
    const resp = await fetch(`${api}/v3/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sql: buildProfileFaceQuery(user.username),
        groups: [followers],
        prepare: FACE_PREPARE,
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const data = await resp.json() as { rows?: Array<{ body?: unknown; avatar_url?: unknown }> }
    const latest = readTokenFromCookie()
    if (userKey(latest) !== key) return null
    const profile = extractDisplayProfile(Array.isArray(data.rows) ? data.rows[0] : undefined)
    cachedProfile = { key, value: profile }
    notifyListeners()
    return profile
  } catch (error) {
    console.warn('[web10-account] profile lookup skipped', error)
    return null
  }
}

export async function loadEligibleIdentities(user: TokenHint): Promise<{ choices: IdentityChoice[]; partialError: boolean }> {
  const key = userKey(user)
  const { client } = await ensureSdk()
  if (client.state.token !== user.token) client.setToken(user.token)
  const groups = await client.getMyGroups()
  if (userKey(readTokenFromCookie()) !== key) return { choices: [], partialError: false }

  const checks = await Promise.allSettled(groups.map(async (membership) => {
    if (membership.group_id.endsWith('/followers') || membership.group_id.endsWith('/web10-drive') || membership.group_id.endsWith('/web10-dreamcast')) {
      return null
    }
    if (!client.getGroup) return null
    const group = await client.getGroup(membership.group_id)
    const role = group.roles?.find((r) => r.name === membership.my_role)
    if (!isGroupEligible(role?.permissions)) return null
    return {
      id: membership.group_id,
      name: groupSlug(membership.group_id),
      slug: groupSlug(membership.group_id),
      avatarUrl: null as string | null,
    }
  }))

  const eligible = checks.flatMap((res) => res.status === 'fulfilled' && res.value ? [res.value] : [])
  const partialError = checks.some((res) => res.status === 'rejected')

  if (eligible.length && userKey(readTokenFromCookie()) === key) {
    try {
      const { api } = web10Origins()
      const ids = eligible.map((g) => g.id)
      // Read public group identity faces without the app token so apps without
      // web10-social-group-identity in their contract still resolve public faces;
      // non-public groups remain unreadable and keep their slug fallback.
      const resp = await fetch(`${api}/v3/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sql: buildGroupFaceQuery(),
          groups: ids,
          prepare: FACE_PREPARE,
        }),
        signal: AbortSignal.timeout(8000),
      })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const faceResp = await resp.json() as { rows?: Array<{ group_id?: unknown; body?: unknown; avatar_url?: unknown }> }
      const faceMap = new Map<string, { body?: unknown; avatar_url?: unknown }>()
      for (const row of Array.isArray(faceResp.rows) ? faceResp.rows : []) {
        if (typeof row.group_id === 'string') faceMap.set(row.group_id, row)
      }
      for (const item of eligible) {
        const face = extractDisplayProfile(faceMap.get(item.id))
        if (face.displayName) item.name = face.displayName
        if (face.avatarUrl) item.avatarUrl = face.avatarUrl
        cachedGroupFaces.set(item.id, item)
      }
    } catch (error) {
      console.warn('[web10-account] group face lookup skipped', error)
    }
  }
  return { choices: eligible, partialError }
}

let activeAuthCleanup: (() => void) | null = null

export async function signInWithPortal(onStatus?: (message: string) => void): Promise<boolean> {
  const { auth } = web10Origins()
  const { web10, client } = await ensureSdk()
  activeAuthCleanup?.()
  onStatus?.('Finish signing in in the popup window…')
  const popup = web10.openAuthPortal(auth)
  if (!popup) {
    onStatus?.('Pop-up blocked. Allow pop-ups and try again.')
    return false
  }
  return new Promise<boolean>((resolve) => {
    let settled = false
    let closedTicks = 0
    const finish = (ok: boolean, message?: string) => {
      if (settled) return
      settled = true
      stop()
      window.clearInterval(watch)
      activeAuthCleanup = null
      if (message) onStatus?.(message)
      resolve(ok)
    }
    const check = () => {
      const user = readTokenFromCookie()
      if (!user) return
      if (client.state.token !== user.token) client.setToken(user.token)
      lastAuthKey = userKey(user)
      notifyListeners()
      void refreshProfile(user)
      finish(true, '')
    }
    const stop = web10.authListen(() => check())
    const watch = window.setInterval(() => {
      check()
      if (popup.closed && (closedTicks += 1) > 6) {
        finish(false, 'Sign-in window closed before finishing.')
      }
    }, 400)
    activeAuthCleanup = () => finish(false)
  })
}

export async function signOutAccount(): Promise<void> {
  activeAuthCleanup?.()
  try {
    const { client } = await ensureSdk()
    client.signOut()
  } catch (error) {
    console.warn('[web10-account] SDK signOut fallback', error)
    document.cookie = 'token=; path=/; max-age=0; SameSite=Lax'
  }
  lastAuthKey = ''
  cachedProfile = null
  cachedGroupFaces.clear()
  notifyListeners()
}

// ── DOM popover component (games, art, launcher shelves, hubs) ──────────────

const SVG_PERSON = '<svg class="w10-acc-trigger-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>'
const SVG_TROPHY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg>'
const SVG_SAVE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>'
const SVG_SPARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/></svg>'
const SVG_SOCIAL = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/></svg>'
const SVG_GAMES = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="10" rx="4"/><path d="M7.5 12h3M9 10.5v3M15.5 11h.01M17.5 13h.01"/></svg>'
const SVG_ART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0 0 18h1a2.5 2.5 0 0 0 0-5h-1a2 2 0 0 1 0-4h4a5 5 0 0 0 5-5c0-2.2-4-4-9-4Z"/><circle cx="8" cy="10" r="1"/><circle cx="11" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/></svg>'
const SVG_DRIVE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>'
const SVG_HUBS = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/></svg>'

function signedOutCopy(): SignedOutCopy {
  const path = typeof location !== 'undefined' ? location.pathname : ''
  const isGames = path.startsWith('/games') || (typeof document !== 'undefined' && document.querySelector('#scores-dialog') !== null)
  const isArt = path.startsWith('/art')
  if (isGames) {
    return {
      kicker: 'web10 Games',
      title: 'Claim your spot on the board!',
      badgeSvg: SVG_GAMES,
      perks: [
        { svg: SVG_TROPHY, title: 'Climb the leaderboard', sub: 'Beat everyone and friends you follow.' },
        { svg: SVG_SAVE, title: 'Save every best', sub: 'Keep your high scores across devices.' },
        { svg: SVG_SPARK, title: 'One player card', sub: 'Use your profile in every web10 game.' },
      ],
    }
  }
  if (isArt) {
    return {
      kicker: 'web10 Art',
      title: 'Sign in to save your art',
      badgeSvg: SVG_ART,
      perks: [
        { svg: SVG_SPARK, title: 'Publish to the Gallery', sub: 'Share your creations on Discover and with followers.' },
        { svg: SVG_SAVE, title: 'Own what you make', sub: 'Saved straight to your own web10.' },
        { svg: SVG_GAMES, title: 'One web10 identity', sub: 'Carry your profile across Games, Art, and Social.' },
      ],
    }
  }
  return {
    kicker: 'web10',
    title: 'Your web10 account',
    badgeSvg: SVG_SPARK,
    perks: [
      { svg: SVG_TROPHY, title: 'Save scores & get ranked', sub: 'Show up on game leaderboards across web10.' },
      { svg: SVG_SAVE, title: 'Own your data', sub: 'Scores, art, and files stay on your own node.' },
      { svg: SVG_GAMES, title: 'One identity everywhere', sub: 'Switch between you and your groups anytime.' },
    ],
  }
}

const loadedAvatarUrls = new Set<string>()

function makeAvatar(className: string, label: string, avatarUrl?: string | null): HTMLElement {
  const fallback = document.createElement('span')
  fallback.className = className
  fallback.setAttribute('aria-hidden', 'true')
  fallback.textContent = (label || '?').slice(0, 1).toUpperCase()
  const safe = safeUrl(avatarUrl)
  if (safe) {
    const img = document.createElement('img')
    img.className = className
    img.alt = ''
    img.referrerPolicy = 'no-referrer'
    img.onerror = () => {
      loadedAvatarUrls.delete(safe)
      if (img.parentNode) img.replaceWith(fallback)
    }
    img.onload = () => {
      loadedAvatarUrls.add(safe)
      if (fallback.parentNode) fallback.replaceWith(img)
    }
    img.src = safe
    if (loadedAvatarUrls.has(safe) || (img.complete && img.naturalWidth > 0)) {
      loadedAvatarUrls.add(safe)
      return img
    }
  }
  return fallback
}

function defaultMountTarget(): Element | null {
  return document.querySelector('.bar .actions')
    ?? document.querySelector('.site-header .header-tools')
    ?? document.querySelector('header')
}

let mountedInstances = new WeakSet<Element>()

export function initAccountButton(options: AccountButtonOptions = {}): (() => void) | null {
  if (typeof document === 'undefined') return null
  if (new URLSearchParams(location.search).get('embed') === '1') return null
  const host = typeof options.mount === 'string'
    ? document.querySelector(options.mount)
    : options.mount ?? defaultMountTarget()
  if (!host || mountedInstances.has(host)) return null
  mountedInstances.add(host)

  const { social, node } = web10Origins()
  const links = suiteLinks()
  const { app } = options
  const outCopy = () => app?.signedOut ?? signedOutCopy()
  const current = (snap = getAccountSnapshot()): AccountSnapshot => (app?.personalOnly ? { ...snap, actingId: null, actingFace: null } : snap)

  const root = document.createElement('div')
  root.className = 'w10-acc-root'

  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.className = 'w10-acc-trigger'
  trigger.id = 'web10-account-open'
  trigger.setAttribute('aria-haspopup', 'dialog')
  trigger.setAttribute('aria-expanded', 'false')
  trigger.setAttribute('aria-label', 'Account')
  trigger.title = 'web10 account'

  const backdrop = document.createElement('div')
  backdrop.className = 'w10-acc-backdrop'
  backdrop.hidden = true

  const panel = document.createElement('section')
  panel.className = 'w10-acc-panel'
  panel.id = 'web10-account-panel'
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', 'Account and identity')
  panel.hidden = true

  root.append(trigger)
  host.append(root)
  // Portal both backdrop and panel to body so header backdrop-filter/transform stacking
  // contexts can never clip them, trap them behind game layers, or break position: fixed.
  document.body.append(backdrop, panel)

  let isOpen = false
  let groupsLoading = false
  let groupsError = ''
  let groupsLoadedForKey = ''
  let eligibleGroups: IdentityChoice[] = []
  let pendingSelection: string | null | undefined = undefined
  let statusMessage = ''
  let statusTone: 'info' | 'error' = 'info'
  let signingIn = false
  let loadGeneration = 0
  let identityExpanded = false
  let lbTab: 'everyone' | 'following' = 'everyone'
  let lbLoading = false
  let lbError = ''
  let lbRows: LeaderboardMenuEntry[] | null = null
  let lbGen = 0

  async function ensureLeaderboardLoaded(tab: 'everyone' | 'following' = lbTab): Promise<void> {
    if (!registeredLeaderboard) return
    const gen = ++lbGen
    lbTab = tab
    lbLoading = true
    lbError = ''
    if (isOpen) renderPanel()
    try {
      const result = await registeredLeaderboard.loadTop(tab)
      if (gen !== lbGen) return
      lbRows = result.rows
      lbError = result.error ?? ''
    } catch {
      if (gen !== lbGen) return
      lbRows = []
      lbError = 'Could not load scores right now.'
    } finally {
      if (gen === lbGen) {
        lbLoading = false
        if (isOpen) renderPanel()
      }
    }
  }

  function leaderboardSection(signedIn: boolean): HTMLElement | null {
    if (!registeredLeaderboard) return null
    const cfg = registeredLeaderboard
    const section = document.createElement('div')
    section.className = 'w10-acc-section w10-acc-lb'

    const head = document.createElement('div')
    head.className = 'w10-acc-section-head'
    const title = document.createElement('span')
    title.textContent = `${cfg.label} leaderboard`
    const fullBtn = document.createElement('button')
    fullBtn.type = 'button'
    fullBtn.className = 'w10-acc-lb-link'
    fullBtn.setAttribute('aria-label', 'Leaderboard')
    fullBtn.textContent = 'Full board →'
    fullBtn.addEventListener('click', () => {
      close(false)
      trigger.blur()
      cfg.openFull(lbTab)
    })
    head.append(title, fullBtn)
    section.append(head)

    if (signedIn) {
      const tabs = document.createElement('div')
      tabs.className = 'w10-acc-lb-tabs'
      for (const tab of ['everyone', 'following'] as const) {
        const b = document.createElement('button')
        b.type = 'button'
        b.setAttribute('aria-pressed', String(lbTab === tab))
        b.textContent = tab === 'everyone' ? 'Everyone' : 'Following'
        b.addEventListener('click', () => { void ensureLeaderboardLoaded(tab) })
        tabs.append(b)
      }
      section.append(tabs)
    }

    const best = cfg.getLocalBest()
    if (best) {
      const bestRow = document.createElement('div')
      bestRow.className = 'w10-acc-lb-best'
      bestRow.innerHTML = `<span>Your best</span><strong></strong>`
      bestRow.querySelector('strong')!.textContent = best
      section.append(bestRow)
    }

    if (lbLoading) {
      const skel = document.createElement('div')
      skel.className = 'w10-acc-skel'
      skel.setAttribute('aria-label', 'Loading leaderboard')
      section.append(skel)
    } else if (lbError) {
      const empty = document.createElement('div')
      empty.className = 'w10-acc-empty'
      empty.textContent = lbError
      section.append(empty)
    } else if (lbRows && lbRows.length > 0) {
      const ol = document.createElement('ol')
      ol.className = 'w10-acc-lb-list'
      for (const entry of lbRows.slice(0, 5)) {
        const li = document.createElement('li')
        li.className = 'w10-acc-lb-row'
        const rank = document.createElement('span')
        rank.className = 'w10-acc-lb-rank'
        rank.dataset.top = entry.rank <= 3 ? String(entry.rank) : ''
        rank.textContent = String(entry.rank)
        const who = document.createElement('span')
        who.className = 'w10-acc-lb-who'
        who.textContent = entry.name
        const score = document.createElement('span')
        score.className = 'w10-acc-lb-score'
        score.textContent = entry.scoreText
        li.append(rank, makeAvatar('w10-acc-lb-avatar', entry.name, entry.avatarUrl), who, score)
        ol.append(li)
      }
      section.append(ol)
    } else if (lbRows !== null) {
      const empty = document.createElement('div')
      empty.className = 'w10-acc-empty'
      empty.textContent = lbTab === 'following'
        ? 'No scores from people you follow yet.'
        : 'No scores yet — play a round to claim #1!'
      section.append(empty)
    }
    return section
  }

  function renderTrigger(snap: AccountSnapshot): void {
    trigger.replaceChildren()
    if (!snap.user) {
      trigger.dataset.acting = 'none'
      trigger.setAttribute('aria-label', 'Sign in to web10')
      trigger.title = app ? app.signedOut.title : 'Sign in to save scores & get on the leaderboard'
      trigger.innerHTML = `${SVG_PERSON}<span class="w10-acc-trigger-label">Sign in</span>`
      return
    }
    const label = snap.actingFace?.name || snap.profile?.displayName || snap.user.username
    const avatarUrl = snap.actingFace ? snap.actingFace.avatarUrl : snap.profile?.avatarUrl
    trigger.dataset.acting = snap.actingId ? 'group' : 'personal'
    trigger.setAttribute('aria-label', snap.actingId ? `Account: acting as ${label}` : `Account: ${label}`)
    trigger.title = snap.actingId ? `Acting as ${label} (@${snap.user.username})` : `${label} (@${snap.user.username})`
    trigger.append(makeAvatar('w10-acc-avatar', label, avatarUrl))
    if (snap.actingId) {
      const badge = document.createElement('span')
      badge.className = 'w10-acc-badge'
      badge.setAttribute('aria-hidden', 'true')
      trigger.append(badge)
    }
  }

  function appSwitcherSection(): HTMLElement {
    const section = document.createElement('div')
    section.className = 'w10-acc-section'
    const head = document.createElement('div')
    head.className = 'w10-acc-section-head'
    head.textContent = 'Your web10 apps'
    const grid = document.createElement('div')
    grid.className = 'w10-acc-apps'
    const items: Array<{ label: string; href: string; svg: string; external?: boolean }> = [
      { label: 'Social', href: links.social, svg: SVG_SOCIAL, external: true },
      { label: 'Games', href: links.games, svg: SVG_GAMES },
      { label: 'Art', href: links.art, svg: SVG_ART },
      { label: 'Drive', href: links.drive, svg: SVG_DRIVE, external: true },
      { label: 'Hubs', href: links.hubs, svg: SVG_HUBS },
    ]
    for (const item of items) {
      const a = document.createElement('a')
      a.className = 'w10-acc-app'
      a.href = item.href
      if (item.external) {
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
      }
      a.innerHTML = item.svg
      const span = document.createElement('span')
      span.textContent = item.label
      a.append(span)
      grid.append(a)
    }
    section.append(head, grid)
    return section
  }

  function extrasSection(): HTMLElement | null {
    if (!options.extraActions?.length) return null
    const section = document.createElement('div')
    section.className = 'w10-acc-section'
    const list = document.createElement('div')
    list.className = 'w10-acc-extras'
    for (const action of options.extraActions) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'w10-acc-extra-btn'
      btn.textContent = action.label
      btn.addEventListener('click', () => {
        close()
        action.onClick()
      })
      list.append(btn)
    }
    section.append(list)
    return section
  }

  function renderPanel(): void {
    const snap = current()
    panel.replaceChildren()

    const top = document.createElement('div')
    top.className = 'w10-acc-top'
    const nodeLabel = document.createElement('span')
    nodeLabel.className = 'w10-acc-node'
    nodeLabel.textContent = snap.user ? `@${snap.user.username}` : outCopy().kicker
    void node
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'w10-acc-close'
    closeBtn.setAttribute('aria-label', 'Close account menu')
    closeBtn.textContent = '×'
    closeBtn.addEventListener('click', () => close())
    top.append(nodeLabel, closeBtn)
    panel.append(top)

    const hero = document.createElement('div')
    hero.className = 'w10-acc-hero'

    if (!snap.user) {
      const pitch = outCopy()
      const badge = document.createElement('span')
      badge.className = 'w10-acc-hero-avatar w10-acc-hero-badge'
      badge.setAttribute('aria-hidden', 'true')
      badge.innerHTML = pitch.badgeSvg
      const name = document.createElement('h2')
      name.className = 'w10-acc-hero-name'
      name.textContent = pitch.title
      const perks = document.createElement('ul')
      perks.className = 'w10-acc-perks'
      for (const perk of pitch.perks) {
        const li = document.createElement('li')
        li.className = 'w10-acc-perk'
        const icon = document.createElement('span')
        icon.className = 'w10-acc-perk-icon'
        icon.setAttribute('aria-hidden', 'true')
        icon.innerHTML = perk.svg
        const text = document.createElement('div')
        text.className = 'w10-acc-perk-text'
        const strong = document.createElement('strong')
        strong.textContent = perk.title
        const sub = document.createElement('span')
        sub.textContent = perk.sub
        text.append(strong, sub)
        li.append(icon, text)
        perks.append(li)
      }
      const signInBtn = document.createElement('button')
      signInBtn.type = 'button'
      signInBtn.className = 'w10-acc-cta primary'
      signInBtn.disabled = signingIn
      signInBtn.textContent = signingIn ? 'Waiting for sign-in…' : 'Sign in with web10'
      signInBtn.addEventListener('click', () => {
        signingIn = true
        statusTone = 'info'
        renderPanel()
        const attempt = app
          ? app.signIn().then((problem) => {
            statusMessage = problem ?? ''
            statusTone = problem ? 'error' : 'info'
            return !problem
          })
          : signInWithPortal((msg) => {
            statusMessage = msg
            statusTone = msg.includes('blocked') || msg.includes('closed') ? 'error' : 'info'
            if (isOpen) renderPanel()
          })
        void attempt.then((ok) => {
          signingIn = false
          if (ok) {
            options.onSignIn?.()
            if (isOpen && !app?.personalOnly) void ensureGroupsLoaded()
          }
          if (isOpen) renderPanel()
        })
      })
      hero.append(badge, name, perks, signInBtn)
      panel.append(hero)
      const lbSec = leaderboardSection(false)
      if (lbSec) panel.append(lbSec)
      if (statusMessage) {
        const status = document.createElement('p')
        status.className = 'w10-acc-status'
        status.dataset.tone = statusTone
        status.setAttribute('role', 'status')
        status.textContent = statusMessage
        panel.append(status)
      }
      panel.append(appSwitcherSection())
      const extras = extrasSection()
      if (extras) panel.append(extras)
      return
    }

    const activeName = snap.actingFace?.name || snap.profile?.displayName || snap.user.username
    const activeAvatar = snap.actingFace ? snap.actingFace.avatarUrl : snap.profile?.avatarUrl
    hero.append(makeAvatar('w10-acc-hero-avatar', activeName, activeAvatar))
    const nameEl = document.createElement('h2')
    nameEl.className = 'w10-acc-hero-name'
    nameEl.textContent = activeName
    const subEl = document.createElement('p')
    subEl.className = 'w10-acc-hero-sub'
    subEl.textContent = snap.actingId ? `Acting as @${snap.actingFace?.slug || groupSlug(snap.actingId)}` : `@${snap.user.username}`
    hero.append(nameEl, subEl)

    if (snap.actingId) {
      const pill = document.createElement('span')
      pill.className = 'w10-acc-pill'
      pill.textContent = `Signed in as @${snap.user.username}`
      hero.append(pill)
    }

    const viewProfile = document.createElement('a')
    viewProfile.className = 'w10-acc-cta'
    viewProfile.href = profileSocialUrl(social, snap.user, snap.actingId)
    viewProfile.target = '_blank'
    viewProfile.rel = 'noopener noreferrer'
    viewProfile.textContent = snap.actingId ? 'View group on Social' : 'View profile on Social'
    hero.append(viewProfile)
    panel.append(hero)

    const state = app?.state()
    if (state) {
      const line = document.createElement('p')
      line.className = 'w10-acc-status'
      line.setAttribute('role', 'status')
      line.textContent = statusTone === 'error' && statusMessage ? statusMessage : state.text
      panel.append(line)
      if (state.action) {
        const { label, onClick } = state.action
        const fix = document.createElement('button')
        fix.type = 'button'
        fix.className = 'w10-acc-cta primary'
        fix.textContent = label
        fix.addEventListener('click', onClick)
        panel.append(fix)
      }
    }

    const lbSec = leaderboardSection(true)
    if (lbSec) panel.append(lbSec)

    // Switch identity section — collapsed by default so players see the leaderboard first.
    const idSection = document.createElement('div')
    idSection.className = 'w10-acc-section'
    const idToggle = document.createElement('button')
    idToggle.type = 'button'
    idToggle.className = 'w10-acc-id-toggle'
    idToggle.setAttribute('aria-expanded', String(identityExpanded))
    const activeLabel = snap.actingId
      ? (snap.actingFace?.name || groupSlug(snap.actingId))
      : `@${snap.user.username}`
    idToggle.innerHTML = `<span class="w10-acc-id-toggle-copy"><strong>Switch identity</strong><span></span></span><span class="w10-acc-id-chevron" aria-hidden="true">${identityExpanded ? '▾' : '▸'}</span>`
    idToggle.querySelector('.w10-acc-id-toggle-copy span')!.textContent = activeLabel
    idToggle.addEventListener('click', () => {
      identityExpanded = !identityExpanded
      if (identityExpanded) void ensureGroupsLoaded()
      renderPanel()
    })
    idSection.append(idToggle)

    if (identityExpanded) {
      const idHead = document.createElement('div')
      idHead.className = 'w10-acc-section-head'
      const idTitle = document.createElement('span')
      idTitle.textContent = 'Choose identity'
      const manageLink = document.createElement('a')
      manageLink.href = `${social}/groups?tab=my-groups`
      manageLink.target = '_blank'
      manageLink.rel = 'noopener noreferrer'
      manageLink.textContent = 'My Groups'
      idHead.append(idTitle, manageLink)
      idSection.append(idHead)

      const list = document.createElement('div')
      list.className = 'w10-acc-list'
      list.setAttribute('role', 'listbox')
      list.setAttribute('aria-label', 'Choose identity')

      const activeChoice = snap.actingId
      const effectiveChoice = pendingSelection !== undefined ? pendingSelection : activeChoice

      const addRow = (choiceId: string | null, rowName: string, rowSub: string, avatarUrl?: string | null) => {
        const row = document.createElement('button')
        row.type = 'button'
        row.className = 'w10-acc-row'
        row.setAttribute('role', 'option')
        row.setAttribute('aria-selected', String(effectiveChoice === choiceId))
        if (activeChoice === choiceId) row.setAttribute('aria-current', 'true')
        if (pendingSelection !== undefined && pendingSelection === choiceId && choiceId !== activeChoice) {
          row.dataset.pending = 'true'
        }
        row.dataset.identityId = choiceId ?? ''
        row.append(makeAvatar('w10-acc-row-avatar', rowName, avatarUrl))
        const text = document.createElement('span')
        text.className = 'w10-acc-row-text'
        const title = document.createElement('span')
        title.className = 'w10-acc-row-name'
        title.textContent = rowName
        const sub = document.createElement('span')
        sub.className = 'w10-acc-row-sub'
        sub.textContent = rowSub
        text.append(title, sub)
        const check = document.createElement('span')
        check.className = 'w10-acc-check'
        check.setAttribute('aria-hidden', 'true')
        check.textContent = effectiveChoice === choiceId ? '✓' : ''
        row.append(text, check)
        row.addEventListener('click', () => {
          pendingSelection = choiceId === activeChoice ? undefined : choiceId
          renderPanel()
        })
        list.append(row)
      }

      addRow(
        null,
        snap.profile?.displayName || snap.user.username,
        `Personal · @${snap.user.username}`,
        snap.profile?.avatarUrl,
      )

      for (const group of eligibleGroups) {
        addRow(group.id, group.name, `Group · ${group.slug}`, group.avatarUrl)
      }
      idSection.append(list)

      if (groupsLoading) {
        const skel = document.createElement('div')
        skel.className = 'w10-acc-skel'
        skel.setAttribute('aria-label', 'Loading group identities')
        idSection.append(skel)
      } else if (groupsError) {
        const errBox = document.createElement('div')
        errBox.className = 'w10-acc-empty'
        const msg = document.createElement('span')
        msg.textContent = groupsError
        const retry = document.createElement('button')
        retry.type = 'button'
        retry.textContent = 'Retry'
        retry.addEventListener('click', () => void ensureGroupsLoaded(true))
        errBox.append(msg, retry)
        idSection.append(errBox)
      } else if (!eligibleGroups.length && groupsLoadedForKey === userKey(snap.user)) {
        const empty = document.createElement('div')
        empty.className = 'w10-acc-empty'
        const strong = document.createElement('strong')
        strong.textContent = 'Create a new identity!'
        const desc = document.createElement('span')
        desc.textContent = 'Create a group in Social to post or share as it.'
        const link = document.createElement('a')
        link.href = `${social}/groups?tab=my-groups`
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        link.textContent = 'Open My Groups'
        empty.append(strong, desc, link)
        idSection.append(empty)
      }

      if (pendingSelection !== undefined && pendingSelection !== activeChoice) {
        const confirmBar = document.createElement('div')
        confirmBar.className = 'w10-acc-confirm'
        const cancelBtn = document.createElement('button')
        cancelBtn.type = 'button'
        cancelBtn.textContent = 'Cancel'
        cancelBtn.addEventListener('click', () => {
          pendingSelection = undefined
          renderPanel()
        })
        const useBtn = document.createElement('button')
        useBtn.type = 'button'
        useBtn.className = 'primary'
        useBtn.textContent = 'Use identity'
        useBtn.addEventListener('click', () => {
          const next = pendingSelection ?? null
          pendingSelection = undefined
          setActingIdentity(snap.user!, next)
          identityExpanded = false
          renderPanel()
        })
        confirmBar.append(cancelBtn, useBtn)
        idSection.append(confirmBar)
      }
    }

    if (!app?.personalOnly) panel.append(idSection)
    panel.append(appSwitcherSection())

    const extras = extrasSection()
    if (extras) panel.append(extras)

    const footer = document.createElement('div')
    footer.className = 'w10-acc-footer'
    const signOutBtn = document.createElement('button')
    signOutBtn.type = 'button'
    signOutBtn.className = 'w10-acc-signout'
    signOutBtn.textContent = `Sign out @${snap.user.username}`
    signOutBtn.addEventListener('click', () => {
      void signOutAccount().then(() => {
        eligibleGroups = []
        groupsLoadedForKey = ''
        pendingSelection = undefined
        close()
        options.onSignOut?.()
      })
    })
    footer.append(signOutBtn)
    panel.append(footer)
  }

  async function ensureGroupsLoaded(force = false): Promise<void> {
    const user = readTokenFromCookie()
    const key = userKey(user)
    if (!user) return
    if (!force && groupsLoadedForKey === key) return
    const gen = ++loadGeneration
    groupsLoading = true
    groupsError = ''
    if (isOpen) renderPanel()
    try {
      const { choices, partialError } = await loadEligibleIdentities(user)
      if (gen !== loadGeneration || userKey(readTokenFromCookie()) !== key) return
      eligibleGroups = choices
      groupsLoadedForKey = key
      groupsError = partialError ? 'Some group identities could not be loaded.' : ''
    } catch (error) {
      if (gen !== loadGeneration) return
      console.warn('[web10-account] failed to load eligible identities', error)
      groupsError = 'Could not load group identities right now.'
    } finally {
      if (gen === loadGeneration) {
        groupsLoading = false
        if (isOpen) renderPanel()
      }
    }
  }

  function isMobile(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 560px)').matches
  }

  function positionPanel(): void {
    if (!isOpen) return
    if (isMobile()) {
      panel.style.top = ''
      panel.style.right = ''
      backdrop.hidden = false
      return
    }
    backdrop.hidden = true
    const rect = trigger.getBoundingClientRect()
    panel.style.top = `${Math.round(rect.bottom + 8)}px`
    panel.style.right = `${Math.max(12, Math.round(window.innerWidth - rect.right))}px`
  }

  function open(): void {
    isOpen = true
    pendingSelection = undefined
    identityExpanded = false
    statusMessage = ''
    trigger.setAttribute('aria-expanded', 'true')
    panel.hidden = false
    positionPanel()
    renderPanel()
    app?.onOpen?.()
    const user = readTokenFromCookie()
    if (user && (!cachedProfile || cachedProfile.key !== userKey(user))) void refreshProfile(user)
    if (registeredLeaderboard) void ensureLeaderboardLoaded(lbTab)
  }

  function close(restoreFocus = true): void {
    if (!isOpen) return
    isOpen = false
    pendingSelection = undefined
    trigger.setAttribute('aria-expanded', 'false')
    panel.hidden = true
    backdrop.hidden = true
    if (restoreFocus) trigger.focus()
  }

  const onTriggerClick = (event: MouseEvent) => {
    event.stopPropagation()
    if (isOpen) close()
    else open()
  }
  const onDocPointer = (event: PointerEvent) => {
    if (!isOpen) return
    const target = event.target as Node | null
    if (target && (root.contains(target) || panel.contains(target))) return
    close(false)
  }
  const onDocKey = (event: KeyboardEvent) => {
    if (isOpen && event.key === 'Escape') {
      event.preventDefault()
      close(true)
    }
  }
  const onBackdropClick = () => close(false)

  trigger.addEventListener('click', onTriggerClick)
  document.addEventListener('pointerdown', onDocPointer)
  document.addEventListener('keydown', onDocKey)
  backdrop.addEventListener('click', onBackdropClick)
  window.addEventListener('resize', positionPanel)

  const unsubscribe = onAccountChange((snap) => {
    renderTrigger(current(snap))
    if (isOpen) renderPanel()
  })

  // Initial render — zero network calls when signed out.
  const initialUser = readTokenFromCookie()
  lastAuthKey = userKey(initialUser)
  renderTrigger(current())
  if (initialUser) void refreshProfile(initialUser)

  return () => {
    unsubscribe()
    trigger.removeEventListener('click', onTriggerClick)
    document.removeEventListener('pointerdown', onDocPointer)
    document.removeEventListener('keydown', onDocKey)
    backdrop.removeEventListener('click', onBackdropClick)
    window.removeEventListener('resize', positionPanel)
    root.remove()
    panel.remove()
    backdrop.remove()
    mountedInstances.delete(host)
  }
}
