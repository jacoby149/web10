/** Shared web10 social art gallery (D60-generic).
 *
 * Uses existing universal web10 primitives only:
 * - Artworks live in `web10_artworks` documents attached to `{provider}/groups/web10/discover`.
 * - "Following" filters by the usernames whose `/followers` group the signed-in reader belongs to.
 * - Author names & avatars join latest `profile` documents via `prepare.face`.
 * - Zero network calls until the user opens the Gallery dialog (or loads `?gallery=...`).
 */

import './gallery.css'
import { getAccountSnapshot, onAccountChange } from './account'
import { buildFaceQuery, followersGroupFor, parseFollowedUsers, safeHttpUrl } from './leaderboard'
import { web10Origins } from './web10-sdk'

export const ART_SERVICE = 'web10_artworks'
const SAFE_TOOL = /^[a-z0-9-]{1,32}$/
const SAFE_USER = /^[a-zA-Z0-9._@+-]+(?:\/users\/[a-zA-Z0-9._@+-]+)?$/
const PREPARE_FACE = {
  face: { bodyField: 'body', mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' },
}

export interface GalleryAdapter {
  label: string
  captureThumb: () => string
  getData?: () => unknown
  loadData?: (data: unknown, thumb: string) => void
}

const TOOL_LABELS: Record<string, string> = {
  'voxel-painter': 'Voxel Painter',
  'painter-studio': 'Painter',
  'art-toys': 'Art Toys',
  'fractal-maker': 'Fractal Maker',
}

export function buildArtworkQuery(tool: string, authors?: readonly string[]): string {
  if (!SAFE_TOOL.test(tool)) throw new Error(`Invalid tool slug: ${tool}`)
  let authorClause = ''
  if (authors) {
    const valid = authors.filter((u) => SAFE_USER.test(u))
    if (!valid.length) throw new Error('No valid authors')
    const list = valid.map((u) => `'${u.replaceAll("'", "''")}'`).join(', ')
    authorClause = ` AND author_key IN (${list})`
  }
  return `SELECT doc_id AS doc_id, author_key AS author_key, body AS body, created_at AS created_at
FROM ${ART_SERVICE}
WHERE JSONExtractString(body, 'tool') = '${tool}'${authorClause}
ORDER BY created_at DESC, doc_id DESC
LIMIT 30`
}

export function canvasToThumb(canvas: HTMLCanvasElement, maxSize = 256, background = '#111210'): string {
  const w = canvas.width || 1
  const h = canvas.height || 1
  const scale = Math.min(1, maxSize / Math.max(w, h))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(w * scale))
  out.height = Math.max(1, Math.round(h * scale))
  const ctx = out.getContext('2d')!
  ctx.fillStyle = background
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(canvas, 0, 0, out.width, out.height)
  return out.toDataURL('image/jpeg', 0.72)
}

export function safeDataImage(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length <= 220_000
    ? value
    : null
}

function detectTool(): string | null {
  const match = location.pathname.match(/\/art\/([^/]+)\//)
  const slug = match?.[1]
  return slug && SAFE_TOOL.test(slug) ? slug : null
}

function parseJson(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value !== 'string') return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

export interface GalleryFace {
  display_name?: string
  avatar_url?: string | null
}

interface GalleryFaceRow {
  author_key?: unknown
  body?: unknown
  avatar_url?: unknown
}

export function extractGalleryFaces(rows: ReadonlyArray<GalleryFaceRow>): Map<string, GalleryFace> {
  const out = new Map<string, GalleryFace>()
  for (const row of rows) {
    if (!row || typeof row.author_key !== 'string') continue
    const body = parseJson(row.body)
    const face: GalleryFace = {}
    if (typeof body.display_name === 'string' && body.display_name.trim()) face.display_name = body.display_name.trim()
    const url = safeHttpUrl(row.avatar_url)
    if (url) face.avatar_url = url
    out.set(row.author_key, face)
  }
  return out
}

/** Reads public `/followers` profile faces for gallery authors (D73).
 * Omits the app token so /v3/query never rejects with 403 for apps without
 * an explicit `profile` grant (D58 point 7). */
export async function fetchGalleryFaces(
  api: string,
  authors: readonly string[],
  provider: string,
): Promise<Map<string, GalleryFace>> {
  const safeAuthors = [...new Set(authors.filter((a) => SAFE_USER.test(a)))]
  const faceGroups = [...new Set(safeAuthors.map((a) => followersGroupFor(a, provider)).filter((g): g is string => Boolean(g)))]
  if (!safeAuthors.length || !faceGroups.length) return new Map()
  const faceResp = await fetch(`${api}/v3/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sql: buildFaceQuery(safeAuthors),
      groups: faceGroups,
      prepare: PREPARE_FACE,
    }),
    signal: AbortSignal.timeout(6000),
  })
  if (!faceResp.ok) throw new Error(`HTTP ${faceResp.status}`)
  const faceData = await faceResp.json() as { rows?: GalleryFaceRow[] }
  return extractGalleryFaces(Array.isArray(faceData.rows) ? faceData.rows : [])
}

function makeAvatar(className: string, label: string, avatarUrl?: string | null): HTMLElement {
  const fallback = document.createElement('span')
  fallback.className = className
  fallback.setAttribute('aria-hidden', 'true')
  fallback.textContent = (label || '?').slice(0, 1).toUpperCase()
  const safe = safeHttpUrl(avatarUrl)
  if (safe) {
    const img = document.createElement('img')
    img.className = className
    img.alt = ''
    img.referrerPolicy = 'no-referrer'
    img.onload = () => {
      if (fallback.parentNode) fallback.replaceWith(img)
    }
    img.onerror = () => {
      if (img.parentNode) img.replaceWith(fallback)
    }
    img.src = safe
    if (img.complete && img.naturalWidth > 0) return img
  }
  return fallback
}

interface SdkClient {
  state: { token: string | null }
  readToken(): { provider: string; username: string } | null
  contractRequest(contracts: unknown[], origin: string, done: (answer: { status: string }) => void): unknown
  verifyAccess(want: { services: string[]; operations: string[] }): Promise<{ status: string }>
  listMyGroups(): Promise<Array<{ group_id: string }>>
  create(service: string, body: object, options: { groups: string[] }): Promise<{ doc_id: string }>
}
interface SdkGlobal {
  createV3Client(options: { apiOrigin: string }): SdkClient
  openAuthPortal(origin: string): Window | null
  authListen(done: (signedIn: boolean) => void): () => void
  readTokenCookie?: () => string | null
}

type Tab = 'following' | 'everyone'
let registeredAdapter: GalleryAdapter | null = null
let initialized = false

export function registerGalleryAdapter(adapter: GalleryAdapter): void {
  registeredAdapter = adapter
}

export function initGallery(): void {
  if (initialized || typeof document === 'undefined') return
  const tool = detectTool()
  const actions = document.querySelector('.bar .actions')
  const helpButton = document.querySelector('#help-open')
  if (!tool || !actions) return
  initialized = true

  const label = TOOL_LABELS[tool] ?? tool
  const button = document.createElement('button')
  button.className = 'icon'
  button.id = 'gallery-open'
  button.type = 'button'
  button.setAttribute('aria-label', 'Gallery')
  button.title = 'Save & share on web10'
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-6 6-2-2-5 5"/></svg>'
  if (helpButton?.parentElement === actions) actions.insertBefore(button, helpButton)
  else actions.append(button)

  const dialog = document.createElement('dialog')
  dialog.id = 'gallery-dialog'
  dialog.setAttribute('aria-labelledby', 'gallery-dialog-title')
  dialog.innerHTML = `
    <div class="gl-head">
      <h2 id="gallery-dialog-title">${label} gallery</h2>
      <button class="gl-close" id="gl-close" type="button" aria-label="Close">×</button>
    </div>
    <div class="gl-publish">
      <img class="gl-preview" id="gl-preview" alt="Preview of your creation" />
      <div class="gl-publish-fields">
        <input id="gl-title" type="text" maxlength="64" placeholder="Name your creation..." aria-label="Creation title" />
        <div class="gl-publish-row">
          <div class="gl-me">
            <span id="gl-me-avatar-slot"></span>
            <span id="gl-account">Sign in to share &amp; follow</span>
          </div>
          <button class="btn" id="gl-action" type="button">Sign in</button>
        </div>
      </div>
    </div>
    <div class="gl-tabs" role="tablist" aria-label="Gallery scope">
      <button type="button" id="gl-tab-following" role="tab" aria-pressed="true">Following</button>
      <button type="button" id="gl-tab-everyone" role="tab" aria-pressed="false">Everyone</button>
    </div>
    <p class="gl-status" id="gl-status" role="status"></p>
    <ul class="gl-grid" id="gl-grid"></ul>
    <p class="gl-foot">Shared art posts publicly on your node's Discover board so friends can view and remix it.</p>
  `
  document.body.append(dialog)

  const closeBtn = dialog.querySelector<HTMLButtonElement>('#gl-close')!
  const previewImg = dialog.querySelector<HTMLImageElement>('#gl-preview')!
  const titleInput = dialog.querySelector<HTMLInputElement>('#gl-title')!
  const meAvatarSlot = dialog.querySelector<HTMLElement>('#gl-me-avatar-slot')!
  const accountEl = dialog.querySelector<HTMLElement>('#gl-account')!
  const actionBtn = dialog.querySelector<HTMLButtonElement>('#gl-action')!
  const tabFollowing = dialog.querySelector<HTMLButtonElement>('#gl-tab-following')!
  const tabEveryone = dialog.querySelector<HTMLButtonElement>('#gl-tab-everyone')!
  const statusEl = dialog.querySelector<HTMLElement>('#gl-status')!
  const gridEl = dialog.querySelector<HTMLUListElement>('#gl-grid')!

  const { api, auth, social, node } = web10Origins()
  let sdkPromise: Promise<{ web10: SdkGlobal; client: SdkClient }> | null = null
  let loadedSdk: { web10: SdkGlobal; client: SdkClient } | null = null
  let approved = false
  let saving = false
  let reqId = 0
  let authCleanup: (() => void) | null = null

  function loadSdk(): Promise<{ web10: SdkGlobal; client: SdkClient }> {
    sdkPromise ??= import('../../sdk/dist/wapi.js').then(() => {
      const { web10 } = window as unknown as { web10: SdkGlobal }
      const client = web10.createV3Client({ apiOrigin: api })
      web10.authListen(() => {
        if (dialog.open) void refresh()
      })
      loadedSdk = { web10, client }
      return loadedSdk
    })
    return sdkPromise
  }

  function currentThumb(): string {
    if (registeredAdapter) {
      try { return registeredAdapter.captureThumb() } catch { /* fallback */ }
    }
    const canvas = document.querySelector('canvas')
    return canvas ? canvasToThumb(canvas) : ''
  }

  function currentTab(): Tab {
    return new URLSearchParams(location.search).get('gallery') === 'everyone' ? 'everyone' : 'following'
  }

  function setGalleryParam(value: Tab | null, push: boolean): void {
    const url = new URL(location.href)
    if (value) url.searchParams.set('gallery', value)
    else url.searchParams.delete('gallery')
    if (push) history.pushState(null, '', url)
    else history.replaceState(null, '', url)
  }

  function updatePublishBar(client: SdkClient | null): void {
    const token = client?.readToken()
    const snap = getAccountSnapshot()
    meAvatarSlot.replaceChildren()
    if (token) {
      const label = snap.profile?.displayName || token.username
      meAvatarSlot.append(makeAvatar('gl-me-avatar', label, snap.profile?.avatarUrl))
    }
    if (!token) {
      accountEl.textContent = 'Sign in to share & follow'
      actionBtn.textContent = 'Sign in'
      actionBtn.disabled = false
    } else if (!approved) {
      accountEl.textContent = `@${token.username} · approval needed`
      actionBtn.textContent = 'Authorize'
      actionBtn.disabled = false
    } else {
      accountEl.textContent = `Sharing as @${token.username}`
      actionBtn.textContent = saving ? 'Sharing…' : 'Share'
      actionBtn.disabled = saving
    }
  }

  function renderCards(
    rows: Array<{ author_key?: unknown; body?: unknown }>,
    faces: Map<string, GalleryFace>,
  ): void {
    gridEl.replaceChildren()
    for (const row of rows) {
      const author = typeof row.author_key === 'string' ? row.author_key : 'creator'
      const body = parseJson(row.body)
      const face = faces.get(author)
      const displayName = face?.display_name || author
      const thumb = safeDataImage(body.thumb)
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Untitled'

      const li = document.createElement('li')
      li.className = 'gl-card'
      if (thumb) {
        const img = document.createElement('img')
        img.className = 'gl-thumb'
        img.src = thumb
        img.alt = title
        li.append(img)
      }
      const authorRow = document.createElement('div')
      authorRow.className = 'gl-author'
      authorRow.append(makeAvatar('gl-avatar', displayName, face?.avatar_url))
      const meta = document.createElement('div')
      meta.className = 'gl-card-meta'
      const strong = document.createElement('strong')
      strong.textContent = title
      const link = document.createElement('a')
      link.textContent = displayName === author ? `@${author}` : `${displayName} (@${author})`
      const wall = safeHttpUrl(`${social}/u/${encodeURIComponent(author)}`)
      if (wall) { link.href = wall; link.target = '_blank'; link.rel = 'noopener noreferrer' }
      meta.append(strong, link)
      authorRow.append(meta)
      li.append(authorRow)

      if (registeredAdapter?.loadData && body.data !== undefined && thumb) {
        const openBtn = document.createElement('button')
        openBtn.type = 'button'
        openBtn.className = 'btn ghost'
        openBtn.textContent = 'Open'
        openBtn.addEventListener('click', () => {
          registeredAdapter!.loadData!(body.data, thumb)
          dialog.close()
        })
        li.append(openBtn)
      }
      gridEl.append(li)
    }
  }

  async function refresh(): Promise<void> {
    const id = ++reqId
    const tab = currentTab()
    tabFollowing.setAttribute('aria-pressed', String(tab === 'following'))
    tabEveryone.setAttribute('aria-pressed', String(tab === 'everyone'))
    gridEl.replaceChildren()
    statusEl.textContent = 'Loading gallery…'
    const thumb = currentThumb()
    if (thumb) previewImg.src = thumb
    // Re-capture on the next frame in case the dialog opened via URL before first paint.
    window.requestAnimationFrame(() => {
      const nextThumb = currentThumb()
      if (dialog.open && nextThumb) previewImg.src = nextThumb
    })

    let web10: SdkGlobal | null = null
    let client: SdkClient | null = null
    try {
      const loaded = await loadSdk()
      web10 = loaded.web10
      client = loaded.client
      const token = client.readToken()
      if (token) {
        approved = await client.verifyAccess({ services: [ART_SERVICE], operations: ['create', 'readAll'] })
          .then(({ status }) => status === 'ok', () => approved)
      } else {
        approved = false
      }
    } catch (error) {
      console.warn('[gallery] SDK unavailable', error)
    }
    if (id !== reqId) return
    updatePublishBar(client)

    const token = client?.readToken()
    const rawToken = web10?.readTokenCookie?.() ?? client?.state.token ?? null
    const discover = `${(token?.provider || node)}/groups/web10/discover`

    try {
      let authors: string[] | undefined
      if (tab === 'following') {
        if (!client || !token) {
          statusEl.textContent = 'Sign in to see creations from people you follow, or switch to Everyone.'
          return
        }
        const groups = await client.listMyGroups()
        if (id !== reqId) return
        authors = [...new Set([token.username, ...parseFollowedUsers(groups)])]
      }
      const sql = buildArtworkQuery(tool!, authors)
      const payload: Record<string, unknown> = { sql, groups: [discover] }
      if (rawToken) payload.token = rawToken
      const resp = await fetch(`${api}/v3/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(9000),
      })
      if (id !== reqId) return
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const data = await resp.json() as { rows?: Array<{ author_key?: unknown; body?: unknown }> }
      const rows = Array.isArray(data.rows) ? data.rows : []

      // Second read for author display names & avatars: `profile` docs live in each user's `/followers` group.
      const rowAuthors = [...new Set(rows.map((r) => typeof r.author_key === 'string' ? r.author_key : '').filter(Boolean))]
      let faces = new Map<string, GalleryFace>()
      if (rowAuthors.length) {
        try {
          faces = await fetchGalleryFaces(api, rowAuthors, token?.provider || node)
        } catch (error) {
          console.warn('[gallery] face lookup skipped', error)
        }
      }
      if (id !== reqId) return
      renderCards(rows, faces)
      statusEl.textContent = rows.length
        ? ''
        : tab === 'following'
          ? 'Nothing yet from you or people you follow. Share your first piece!'
          : 'No shared pieces yet. Be the first to share!'
    } catch (error) {
      if (id !== reqId) return
      console.warn('[gallery] fetch failed', error)
      statusEl.textContent = 'Could not load gallery from your web10 node right now.'
    }
  }

  async function onAction(): Promise<void> {
    const { web10, client } = loadedSdk ?? await loadSdk()
    const token = client.readToken()
    if (!token || !approved) {
      authCleanup?.()
      statusEl.textContent = 'Waiting for web10 sign-in and approval…'
      try {
        const popup = web10.openAuthPortal(auth)
        if (!popup) {
          statusEl.textContent = 'Could not open sign-in window. Allow popups and try again.'
          return
        }
        let gotApproval = false
        let settled = false
        let closedTicks = 0
        const finish = (ok: boolean, message?: string): void => {
          if (settled) return
          settled = true
          stop()
          clearInterval(watch)
          authCleanup = null
          if (ok) { approved = true; void refresh() }
          else if (message) statusEl.textContent = message
        }
        const check = (): void => {
          if (gotApproval && client.readToken()) finish(true)
          else if (client.readToken()) updatePublishBar(client)
        }
        const stop = web10.authListen(() => check())
        const watch = window.setInterval(() => {
          check()
          if (popup.closed && (closedTicks += 1) > 6) {
            if (client.readToken()) { finish(false, 'Signed in — click Authorize to finish.'); void refresh() }
            else finish(false, 'Sign-in window closed before finishing.')
          }
        }, 400)
        authCleanup = () => finish(false)
        client.contractRequest([{
          kind: 'app',
          app_origin: location.origin,
          permissions: { [ART_SERVICE]: ['create', 'readAll'], profile: ['readAll'] },
        }], auth, (answer) => {
          if (answer.status === 'approved') { gotApproval = true; check() }
          else finish(false, 'Approval was cancelled or denied.')
        })
      } catch (error) {
        console.warn('[gallery] auth failed', error)
        statusEl.textContent = 'Could not open sign-in window. Allow popups and try again.'
      }
      return
    }

    if (saving) return
    const thumb = currentThumb()
    if (!thumb) { statusEl.textContent = 'Nothing to share yet.'; return }
    saving = true
    updatePublishBar(client)
    statusEl.textContent = 'Sharing to web10…'
    try {
      const payload: Record<string, unknown> = {
        tool,
        title: titleInput.value.trim() || `My ${label}`,
        thumb,
        ts: new Date().toISOString(),
      }
      if (registeredAdapter?.getData) payload.data = registeredAdapter.getData()
      await client.create(ART_SERVICE, payload, { groups: [`${token.provider}/groups/web10/discover`] })
      titleInput.value = ''
      statusEl.textContent = 'Shared to web10!'
      await refresh()
    } catch (error) {
      console.warn('[gallery] share failed', error)
      const code = Number((error as { status?: unknown })?.status)
      if (code === 401 || code === 403) approved = false
      statusEl.textContent = code === 401 || code === 403
        ? 'Approval was revoked. Click Authorize to try again.'
        : 'Could not share right now. Try again in a moment.'
    } finally {
      saving = false
      updatePublishBar(client)
    }
  }

  function syncFromUrl(): void {
    const wanted = new URLSearchParams(location.search).get('gallery')
    if (wanted === 'following' || wanted === 'everyone') {
      if (!dialog.open) dialog.showModal()
      void refresh()
    } else if (dialog.open) {
      dialog.close()
    }
  }

  button.addEventListener('click', () => { setGalleryParam(currentTab(), true); syncFromUrl() })
  closeBtn.addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => {
    if (new URLSearchParams(location.search).has('gallery')) setGalleryParam(null, false)
  })
  tabFollowing.addEventListener('click', () => { setGalleryParam('following', true); void refresh() })
  tabEveryone.addEventListener('click', () => { setGalleryParam('everyone', true); void refresh() })
  actionBtn.addEventListener('click', () => { void onAction() })
  window.addEventListener('popstate', syncFromUrl)
  onAccountChange(() => {
    if (dialog.open) void refresh()
    else updatePublishBar(loadedSdk?.client ?? null)
  })
  syncFromUrl()
}
