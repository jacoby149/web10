/** Shared web10 social leaderboard (D60-generic).
 *
 * Uses existing universal web10 primitives only:
 * - Scores live in `web10_game_scores` documents attached to `{provider}/groups/web10/discover`.
 * - Multi-mode games keep separate high-score boards per mode/difficulty (e.g. Beginner/Intermediate/Expert).
 * - "Following" filters by the usernames whose `/followers` group the signed-in reader belongs to.
 * - Display names & avatars come from a SECOND face read — the canonical D73
 *   pattern (`marketing/shared/discover/src/face.ts`): `profile` documents live
 *   in each user's own followers group, never on the discover board, so a
 *   single discover-scoped query cannot join them. The face read is scoped to
 *   the row authors' followers groups and lets `prepare.face` mint the avatar
 *   (public profiles — `anyone` readAll on `profile` — resolve even for anon).
 * - Zero network calls until the player opens the Scores dialog (or loads `?scores=...`).
 */

import './leaderboard.css'

export const SCORE_SERVICE = 'web10_game_scores'
const SAFE_GAME = /^[a-z0-9-]{1,32}$/
const SAFE_MODE = /^[a-z0-9-]{1,32}$/
const SAFE_USER = /^[a-zA-Z0-9._@+-]{1,64}$/
// Author keys returned by score rows: a bare username (local node) or a
// cross-node qualified key `{provider}/users/{username}` (D84).
const SAFE_AUTHOR_KEY = /^[a-zA-Z0-9._@+-]+(?:\/users\/[a-zA-Z0-9._@+-]+)?$/
// The prepare pass mints the avatar from the profile doc's `avatar_ref`
// (the same face spec web10-social uses: `facePrepare('avatar_ref', 'avatar_url')`).
const FACE_PREPARE = {
  face: { bodyField: 'body', mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' },
}

export interface ScoreModeOption {
  id: string
  label: string
}

export interface GameScoreConfig {
  slug: string
  label: string
  unit: string
  direction: 'desc' | 'asc'
  modes?: readonly ScoreModeOption[]
  currentMode?: () => string
  read: () => { score: number; mode?: string } | null
}

function intFrom(selector: string, pattern?: RegExp): number | null {
  const text = document.querySelector(selector)?.textContent ?? ''
  const raw = pattern ? text.match(pattern)?.[1] : text.replaceAll(',', '').match(/-?\d+/)?.[0]
  if (!raw) return null
  const value = Number(raw)
  return Number.isFinite(value) ? Math.round(value) : null
}

function paramValue(name: string): string | null {
  return typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(name)
}

const minesweeperMode = (): string => {
  const pressed = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLElement>('[data-difficulty][aria-pressed="true"]')?.dataset.difficulty
  const raw = pressed ?? paramValue('difficulty')
  return raw === 'intermediate' || raw === 'expert' ? raw : 'beginner'
}

const snakeMode = (): string => (paramValue('edges') === 'wrap' ? 'wrap' : 'walls')

const solitaireMode = (): string => (paramValue('draw') === '3' ? 'draw-3' : 'draw-1')

const spiderMode = (): string => {
  const raw = paramValue('suits')
  return raw === '2' ? '2-suit' : raw === '4' ? '4-suit' : '1-suit'
}

const diggityMode = (): string => (paramValue('mode') === 'read' ? 'read' : 'run')

const mathRunMode = (): string => {
  const num = Number(paramValue('table'))
  return Number.isInteger(num) && num >= 2 && num <= 12 ? `${num}x` : 'mix'
}

const MATH_RUN_MODES: readonly ScoreModeOption[] = [
  { id: 'mix', label: 'Mix' },
  ...Array.from({ length: 11 }, (_, i) => {
    const n = i + 2
    return { id: `${n}x`, label: `${n}×` }
  }),
]

export const GAMES: Record<string, GameScoreConfig> = {
  snake: {
    slug: 'snake', label: 'Snake', unit: 'pts', direction: 'desc',
    modes: [{ id: 'walls', label: 'Walls' }, { id: 'wrap', label: 'Wrap' }],
    currentMode: snakeMode,
    read: () => {
      const score = intFrom('#snake-score')
      return score !== null && score > 0 ? { score, mode: snakeMode() } : null
    },
  },
  tetris: {
    slug: 'tetris', label: 'Tetris', unit: 'pts', direction: 'desc',
    read: () => { const score = intFrom('#tetris-score'); return score !== null && score > 0 ? { score } : null },
  },
  'brick-breaker': {
    slug: 'brick-breaker', label: 'Brick Breaker', unit: 'pts', direction: 'desc',
    read: () => { const score = intFrom('#breaker-score'); return score !== null && score > 0 ? { score } : null },
  },
  'bubble-shooter': {
    slug: 'bubble-shooter', label: 'Bubble Shooter', unit: 'pts', direction: 'desc',
    read: () => { const score = intFrom('#score-value'); return score !== null && score > 0 ? { score } : null },
  },
  'diggity-run': {
    slug: 'diggity-run', label: 'Diggity Run', unit: 'pts', direction: 'desc',
    modes: [{ id: 'run', label: 'Run' }, { id: 'read', label: 'Read' }],
    currentMode: diggityMode,
    read: () => {
      const score = intFrom('#diggity-score')
      return score !== null && score > 0 ? { score, mode: diggityMode() } : null
    },
  },
  'math-run': {
    slug: 'math-run', label: 'Math Run', unit: 'pts', direction: 'desc',
    modes: MATH_RUN_MODES,
    currentMode: mathRunMode,
    read: () => {
      const score = intFrom('#math-score')
      return score !== null && score > 0 ? { score, mode: mathRunMode() } : null
    },
  },
  solitaire: {
    slug: 'solitaire', label: 'Solitaire', unit: 'pts', direction: 'desc',
    modes: [{ id: 'draw-1', label: 'Draw 1' }, { id: 'draw-3', label: 'Draw 3' }],
    currentMode: solitaireMode,
    read: () => {
      const score = intFrom('#solitaire-score')
      return score !== null && score > 0 ? { score, mode: solitaireMode() } : null
    },
  },
  spider: {
    slug: 'spider', label: 'Spider', unit: 'pts', direction: 'desc',
    modes: [
      { id: '1-suit', label: '1 Suit' },
      { id: '2-suit', label: '2 Suits' },
      { id: '4-suit', label: '4 Suits' },
    ],
    currentMode: spiderMode,
    read: () => {
      const score = intFrom('#spider-score')
      return score !== null && score > 0 ? { score, mode: spiderMode() } : null
    },
  },
  minesweeper: {
    slug: 'minesweeper', label: 'Minesweeper', unit: 's', direction: 'asc',
    modes: [
      { id: 'beginner', label: 'Beginner' },
      { id: 'intermediate', label: 'Intermediate' },
      { id: 'expert', label: 'Expert' },
    ],
    currentMode: minesweeperMode,
    read: () => {
      const score = intFrom('#mine-status', /Cleared in (\d+) seconds/)
      return score !== null && score > 0 ? { score, mode: minesweeperMode() } : null
    },
  },
  'dreamcast-rpg': {
    slug: 'dreamcast-rpg', label: 'DreamCast RPG', unit: 'ko', direction: 'desc',
    read: () => { const score = intFrom('#dc-ko'); return score !== null && score > 0 ? { score } : null },
  },
  'web10-paintball': {
    slug: 'web10-paintball', label: 'web10 paintball', unit: 'pts', direction: 'desc',
    read: () => { const score = intFrom('#rank', /·\s*(\d+)/); return score !== null && score > 0 ? { score } : null },
  },
  'web10-worlds': {
    slug: 'web10-worlds', label: 'Web10 Worlds', unit: 'blocks', direction: 'desc',
    read: () => {
      const counts = [...document.querySelectorAll('#worlds a span')]
        .map((el) => Number((el.textContent ?? '').replaceAll(',', '').match(/\d+/)?.[0] ?? 0))
        .filter((n) => Number.isFinite(n) && n > 0)
      return counts.length ? { score: Math.max(...counts) } : null
    },
  },
}

export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const parsed = new URL(value)
    return ['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href : null
  } catch {
    return null
  }
}

export function parseFollowedUsers(groups: ReadonlyArray<{ group_id?: unknown }>): string[] {
  const users = new Set<string>()
  for (const group of groups) {
    if (typeof group.group_id !== 'string' || !group.group_id.endsWith('/followers')) continue
    const match = group.group_id.match(/\/groups\/users\/([^/]+)\/followers$/)
    const username = match?.[1]
    if (username && SAFE_USER.test(username)) users.add(username)
  }
  return [...users]
}

export function modeLabel(game: GameScoreConfig, modeId: string | undefined): string | null {
  if (!modeId || !game.modes) return null
  return game.modes.find((m) => m.id === modeId)?.label ?? null
}

export function resolveScoreMode(game: GameScoreConfig, requested?: string | null): string | undefined {
  if (!game.modes?.length) return undefined
  if (requested && game.modes.some((m) => m.id === requested)) return requested
  const live = game.currentMode?.()
  if (live && game.modes.some((m) => m.id === live)) return live
  return game.modes[0]!.id
}

export function buildScoreQuery(
  game: string,
  direction: 'asc' | 'desc',
  authors?: readonly string[],
  mode?: string,
): string {
  if (!SAFE_GAME.test(game)) throw new Error(`Invalid game slug: ${game}`)
  let modeClause = ''
  if (mode !== undefined) {
    if (!SAFE_MODE.test(mode)) throw new Error(`Invalid score mode: ${mode}`)
    modeClause = ` AND JSONExtractString(body, 'mode') = '${mode}'`
  }
  const order = direction === 'asc' ? 'ASC' : 'DESC'
  let authorClause = ''
  if (authors) {
    const valid = authors.filter((u) => SAFE_USER.test(u))
    if (!valid.length) throw new Error('No valid authors')
    const list = valid.map((u) => `'${u.replaceAll("'", "''")}'`).join(', ')
    authorClause = ` AND author_key IN (${list})`
  }
  // Scores only — identities are a separate face read (see buildFaceQuery):
  // the query engine scopes every service in one query to the same candidate
  // groups, and `profile` docs are not on the discover board.
  return `WITH best_scores AS (
  SELECT doc_id, author_key, body, created_at FROM ${SCORE_SERVICE}
  WHERE JSONExtractString(body, 'game') = '${game}'${modeClause}${authorClause}
  QUALIFY row_number() OVER (PARTITION BY author_key, JSONExtractString(body, 'mode') ORDER BY JSONExtractInt(body, 'score') ${order}, created_at DESC, doc_id DESC) = 1
)
SELECT doc_id AS doc_id, author_key AS author_key, body AS body,
  JSONExtractInt(body, 'score') AS score,
  JSONExtractString(body, 'mode') AS mode
FROM best_scores
ORDER BY score ${order}, author_key ASC, doc_id ASC
LIMIT 50`
}

/** The profile face query — latest `profile` doc per author (the same shape
 * as `peopleFaceSql` in `marketing/shared/discover/src/face.ts`). Run with
 * `groups` = each author's followers group (see `followersGroupFor`) and
 * `prepare` = FACE_PREPARE so the node mints author-scoped avatar URLs.
 * Public profiles resolve for any reader, including anon (D41). */
export function buildFaceQuery(authors: readonly string[]): string {
  const valid = authors.filter((a) => SAFE_AUTHOR_KEY.test(a))
  if (!valid.length) throw new Error('No valid authors')
  const list = valid.map((a) => `'${a.replaceAll("'", "''")}'`).join(', ')
  return `SELECT author_key AS author_key, body AS body FROM profile
WHERE author_key IN (${list})
QUALIFY row_number() OVER (PARTITION BY author_key ORDER BY created_at DESC) = 1`
}

/** The followers group ID for a score-row author (group-as-profile:
 * `{provider}/groups/users/{username}/followers` — the group that holds the
 * user's `profile` doc + the `anyone` readAll profile grant). A qualified
 * cross-node author key carries its home provider; a bare username takes the
 * node's provider. Returns null for anything that isn't a sane author key. */
export function followersGroupFor(authorKey: unknown, provider: string): string | null {
  if (typeof authorKey !== 'string') return null
  const qualified = authorKey.match(/^([a-zA-Z0-9.-]{1,253})\/users\/([^/]+)$/)
  const host = qualified ? qualified[1] : provider
  const username = qualified ? qualified[2] : authorKey
  if (!SAFE_USER.test(username) || !/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/.test(host)) return null
  return `${host}/groups/users/${username}/followers`
}

export function formatScore(value: number, unit: string): string {
  const num = Number(value) || 0
  return `${num.toLocaleString()} ${unit}`
}

interface LeaderboardRow {
  author_key?: unknown
  score?: unknown
  mode?: unknown
}

/** What the face read contributes for one author (absent → initial fallback). */
interface Face {
  display_name?: string
  avatar_url?: string | null
}

interface FaceRow {
  author_key?: unknown
  body?: unknown
  avatar_url?: unknown
}

interface SdkClient {
  state: { token: string | null }
  readToken(): { provider: string; username: string } | null
  contractRequest(contracts: unknown[], origin: string, done: (answer: { status: string }) => void): unknown
  verifyAccess(want: { services: string[]; operations: string[] }): Promise<{ status: string }>
  getMyGroups(): Promise<Array<{ group_id: string }>>
  create(service: string, body: object, options: { groups: string[] }): Promise<{ doc_id: string }>
  signOut(): void
}
interface SdkGlobal {
  createV3Client(options: { apiOrigin: string }): SdkClient
  openAuthPortal(origin: string): Window | null
  authListen(done: (signedIn: boolean) => void): () => void
  readTokenCookie?: () => string | null
}

function origins() {
  const host = location.hostname
  const local = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')
  const dev = host === 'dev.web10.app' || host.endsWith('.dev.web10.app')
  const at = (sub: string) => local ? `http://${sub}.localhost` : dev ? `https://${sub}.dev.web10.app` : `https://${sub}.web10.app`
  const api = at('api')
  return { api, auth: at('auth'), social: at('social'), node: new URL(api).hostname }
}

function detectGame(): GameScoreConfig | null {
  const match = location.pathname.match(/\/games\/([^/]+)\//)
  const slug = match?.[1]
  return slug ? GAMES[slug] ?? null : null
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

type Tab = 'following' | 'everyone'

let initialized = false
export function initLeaderboard(): void {
  if (initialized || typeof document === 'undefined') return
  const game = detectGame()
  const actions = document.querySelector('.bar .actions')
  const helpButton = document.querySelector('#help-open')
  if (!game || !actions) return
  initialized = true

  const trophy = document.createElement('button')
  trophy.className = 'icon'
  trophy.id = 'scores-open'
  trophy.type = 'button'
  trophy.setAttribute('aria-label', 'Leaderboard')
  trophy.title = 'Leaderboard'
  trophy.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg>'
  if (helpButton?.parentElement === actions) actions.insertBefore(trophy, helpButton)
  else actions.append(trophy)

  const modes = game.modes ?? []
  const modePickerHtml = modes.length === 0
    ? ''
    : modes.length <= 4
      ? `<div class="lb-modes" id="lb-modes" role="group" aria-label="Game mode">${modes.map((m) => `<button type="button" data-score-mode="${m.id}" aria-pressed="false">${m.label}</button>`).join('')}</div>`
      : `<label class="lb-mode-row" for="lb-mode-select"><span>Mode</span><select id="lb-mode-select" aria-label="Game mode">${modes.map((m) => `<option value="${m.id}">${m.label}</option>`).join('')}</select></label>`

  const dialog = document.createElement('dialog')
  dialog.id = 'scores-dialog'
  dialog.setAttribute('aria-labelledby', 'scores-dialog-title')
  dialog.innerHTML = `
    <div class="lb-head">
      <h2 id="scores-dialog-title">${game.label} scores</h2>
      <button class="lb-close" id="lb-close" type="button" aria-label="Close">×</button>
    </div>
    <div class="lb-tabs" role="tablist" aria-label="Leaderboard scope">
      <button type="button" id="lb-tab-following" role="tab" aria-pressed="true">Following</button>
      <button type="button" id="lb-tab-everyone" role="tab" aria-pressed="false">Everyone</button>
    </div>
    ${modePickerHtml}
    <div class="lb-save">
      <div class="lb-save-info"><strong id="lb-current">—</strong><span id="lb-account">Not signed in</span></div>
      <button class="btn" id="lb-action" type="button">Sign in</button>
    </div>
    <p class="lb-status" id="lb-status" role="status"></p>
    <ol class="lb-list" id="lb-list"></ol>
    <p class="lb-foot">Scores are public on your node's Discover board. Client-side games aren't cheat-resistant.</p>
  `
  document.body.append(dialog)

  const closeBtn = dialog.querySelector<HTMLButtonElement>('#lb-close')!
  const tabFollowing = dialog.querySelector<HTMLButtonElement>('#lb-tab-following')!
  const tabEveryone = dialog.querySelector<HTMLButtonElement>('#lb-tab-everyone')!
  const modeButtons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-score-mode]')]
  const modeSelect = dialog.querySelector<HTMLSelectElement>('#lb-mode-select')
  const currentEl = dialog.querySelector<HTMLElement>('#lb-current')!
  const accountEl = dialog.querySelector<HTMLElement>('#lb-account')!
  const actionBtn = dialog.querySelector<HTMLButtonElement>('#lb-action')!
  const statusEl = dialog.querySelector<HTMLElement>('#lb-status')!
  const listEl = dialog.querySelector<HTMLOListElement>('#lb-list')!

  const { api, auth, social, node } = origins()
  let sdkPromise: Promise<{ web10: SdkGlobal; client: SdkClient }> | null = null
  let loadedSdk: { web10: SdkGlobal; client: SdkClient } | null = null
  let approved = false
  let saving = false
  let reqId = 0

  function loadSdk(): Promise<{ web10: SdkGlobal; client: SdkClient }> {
    sdkPromise ??= import('../../sdk/dist/wapi.js').then(() => {
      const { web10 } = window as unknown as { web10: SdkGlobal }
      const client = web10.createV3Client({ apiOrigin: api })
      // Keep listening for popup sign-in messages so the SDK stores the token cookie.
      web10.authListen(() => {
        if (dialog.open) void refresh()
      })
      loadedSdk = { web10, client }
      return loadedSdk
    })
    return sdkPromise
  }

  function currentTab(): Tab {
    const param = new URLSearchParams(location.search).get('scores')
    return param === 'everyone' ? 'everyone' : 'following'
  }

  function selectedMode(): string | undefined {
    return resolveScoreMode(game!, new URLSearchParams(location.search).get('score_mode'))
  }

  function setScoresParams(tab: Tab | null, mode: string | undefined, push: boolean): void {
    const url = new URL(location.href)
    if (tab) {
      url.searchParams.set('scores', tab)
      if (mode) url.searchParams.set('score_mode', mode)
      else url.searchParams.delete('score_mode')
    } else {
      url.searchParams.delete('scores')
      url.searchParams.delete('score_mode')
    }
    if (push) history.pushState(null, '', url)
    else history.replaceState(null, '', url)
  }

  function syncModeControls(mode: string | undefined): void {
    modeButtons.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.scoreMode === mode)))
    if (modeSelect && mode) modeSelect.value = mode
  }

  function updateSaveBar(client: SdkClient | null): void {
    const reading = game!.read()
    const readingLabel = reading ? modeLabel(game!, reading.mode) : null
    currentEl.textContent = reading
      ? `Your score${readingLabel ? ` (${readingLabel})` : ''}: ${formatScore(reading.score, game!.unit)}`
      : 'Play a round to post a score'
    const token = client?.readToken()
    if (!token) {
      accountEl.textContent = 'Sign in to save & see who you follow'
      actionBtn.textContent = 'Sign in'
      actionBtn.disabled = false
    } else if (!approved) {
      accountEl.textContent = `@${token.username} · approval needed`
      actionBtn.textContent = 'Authorize'
      actionBtn.disabled = false
    } else {
      accountEl.textContent = `Signed in as @${token.username}`
      actionBtn.textContent = saving ? 'Saving…' : 'Save score'
      actionBtn.disabled = saving || !reading
    }
  }

  function renderRows(rows: LeaderboardRow[], faces: Map<string, Face>, filteredMode: string | undefined): void {
    listEl.replaceChildren()
    rows.forEach((row, index) => {
      const author = typeof row.author_key === 'string' ? row.author_key : 'player'
      const face = faces.get(author)
      const displayName = face?.display_name ?? author
      const li = document.createElement('li')
      li.className = 'lb-row'

      const rank = document.createElement('span')
      rank.className = 'lb-rank'
      rank.textContent = String(index + 1)

      const fallback = document.createElement('span')
      fallback.className = 'lb-avatar'
      fallback.setAttribute('aria-hidden', 'true')
      fallback.textContent = displayName.slice(0, 1).toUpperCase()
      const avatarUrl = safeHttpUrl(face?.avatar_url)
      if (avatarUrl) {
        const img = document.createElement('img')
        img.className = 'lb-avatar'
        img.alt = ''
        img.referrerPolicy = 'no-referrer'
        img.onload = () => fallback.replaceWith(img)
        img.src = avatarUrl
      }

      const who = document.createElement('div')
      who.className = 'lb-who'
      const strong = document.createElement('strong')
      strong.textContent = displayName
      const link = document.createElement('a')
      const rowMode = typeof row.mode === 'string' && row.mode ? row.mode : ''
      const rowModeText = !filteredMode && rowMode ? (modeLabel(game!, rowMode) ?? rowMode) : ''
      link.textContent = rowModeText ? `@${author} · ${rowModeText}` : `@${author}`
      const wall = safeHttpUrl(`${social}/u/${encodeURIComponent(author)}`)
      if (wall) {
        link.href = wall
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
      }
      who.append(strong, link)

      const score = document.createElement('span')
      score.className = 'lb-score'
      score.textContent = formatScore(Number(row.score) || 0, game!.unit)

      li.append(rank, fallback, who, score)
      listEl.append(li)
    })
  }

  /** The second, identity read: latest `profile` doc per score-row author,
   * scoped to their followers groups, with `prepare.face` minting the avatar.
   * Degrades to nothing (initial fallbacks) — it never fails the board. */
  async function loadFaces(rows: LeaderboardRow[], opts: { provider: string; rawToken: string | null }): Promise<Map<string, Face>> {
    const out = new Map<string, Face>()
    const authors = [...new Set(rows
      .map((r) => (typeof r.author_key === 'string' ? r.author_key : null))
      .filter((a): a is string => !!a && SAFE_AUTHOR_KEY.test(a)))]
    const groups = [...new Set(authors
      .map((a) => followersGroupFor(a, opts.provider))
      .filter((g): g is string => !!g))]
    if (!authors.length || !groups.length) return out
    const payload: Record<string, unknown> = { sql: buildFaceQuery(authors), groups, prepare: FACE_PREPARE }
    if (opts.rawToken) payload.token = opts.rawToken
    const resp = await fetch(`${api}/v3/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(9000),
    })
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const data = await resp.json() as { rows?: FaceRow[] }
    for (const row of Array.isArray(data.rows) ? data.rows : []) {
      if (!row || typeof row.author_key !== 'string') continue
      const body = parseJson(row.body)
      const face: Face = {}
      if (typeof body.display_name === 'string' && body.display_name.trim()) face.display_name = body.display_name.trim()
      const url = safeHttpUrl(row.avatar_url)
      if (url) face.avatar_url = url
      out.set(row.author_key, face)
    }
    return out
  }

  async function refresh(): Promise<void> {
    const id = ++reqId
    const tab = currentTab()
    const mode = selectedMode()
    const activeLabel = modeLabel(game!, mode)
    tabFollowing.setAttribute('aria-pressed', String(tab === 'following'))
    tabEveryone.setAttribute('aria-pressed', String(tab === 'everyone'))
    syncModeControls(mode)
    listEl.replaceChildren()
    statusEl.textContent = 'Loading scores…'

    let web10: SdkGlobal | null = null
    let client: SdkClient | null = null
    try {
      const loaded = await loadSdk()
      web10 = loaded.web10
      client = loaded.client
      const token = client.readToken()
      if (token) {
        approved = await client.verifyAccess({ services: [SCORE_SERVICE], operations: ['create', 'readAll'] })
          .then(({ status }) => status === 'ok', () => approved)
      } else {
        approved = false
      }
    } catch (error) {
      console.warn('[leaderboard] SDK unavailable', error)
    }
    if (id !== reqId) return
    updateSaveBar(client)

    const token = client?.readToken()
    const rawToken = web10?.readTokenCookie?.() ?? client?.state.token ?? null
    const provider = token?.provider || node
    const discover = `${provider}/groups/web10/discover`

    try {
      let authors: string[] | undefined
      if (tab === 'following') {
        if (!client || !token) {
          statusEl.textContent = 'Sign in to see high scores from people you follow, or switch to Everyone.'
          return
        }
        const groups = await client.getMyGroups()
        if (id !== reqId) return
        authors = [...new Set([token.username, ...parseFollowedUsers(groups)])]
      }
      const sql = buildScoreQuery(game!.slug, game!.direction, authors, mode)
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
      const data = await resp.json() as { rows?: LeaderboardRow[] }
      const rows = Array.isArray(data.rows) ? data.rows.filter((r): r is LeaderboardRow => !!r && typeof r === 'object') : []
      let faces = new Map<string, Face>()
      try {
        faces = await loadFaces(rows, { provider, rawToken })
      } catch (error) {
        // A face failure degrades (scores stay, initial fallbacks), it never
        // blanks the board — the same rule web10-social's feed applies.
        console.warn('[leaderboard] face read failed', error)
      }
      if (id !== reqId) return
      renderRows(rows, faces, mode)
      const scope = activeLabel ? `${activeLabel} scores` : 'scores'
      statusEl.textContent = rows.length
        ? ''
        : tab === 'following'
          ? `No ${scope} yet from you or people you follow. Play a round and save the first one.`
          : `No public ${scope} yet. Be the first on the board.`
    } catch (error) {
      if (id !== reqId) return
      console.warn('[leaderboard] fetch failed', error)
      statusEl.textContent = 'Could not load scores from your web10 node right now.'
    }
  }

  let authCleanup: (() => void) | null = null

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
          if (ok) {
            approved = true
            void refresh()
          } else if (message) {
            statusEl.textContent = message
          }
        }
        const check = (): void => {
          if (gotApproval && client.readToken()) finish(true)
          else if (client.readToken()) updateSaveBar(client)
        }
        const stop = web10.authListen(() => check())
        const watch = window.setInterval(() => {
          check()
          if (popup.closed && (closedTicks += 1) > 6) {
            if (client.readToken()) {
              finish(false, 'Signed in — click Authorize to finish.')
              void refresh()
            } else {
              finish(false, 'Sign-in window closed before finishing.')
            }
          }
        }, 400)
        authCleanup = () => finish(false)
        client.contractRequest([{
          kind: 'app',
          app_origin: location.origin,
          permissions: { [SCORE_SERVICE]: ['create', 'readAll'], profile: ['readAll'] },
        }], auth, (answer) => {
          if (answer.status === 'approved') {
            gotApproval = true
            check()
          } else {
            finish(false, 'Approval was cancelled or denied.')
          }
        })
      } catch (error) {
        console.warn('[leaderboard] auth failed', error)
        statusEl.textContent = 'Could not open sign-in window. Allow popups and try again.'
      }
      return
    }
    const reading = game!.read()
    if (!reading || saving) return
    saving = true
    updateSaveBar(client)
    statusEl.textContent = 'Saving your score…'
    try {
      await client.create(SCORE_SERVICE, {
        game: game!.slug,
        score: reading.score,
        ...(reading.mode ? { mode: reading.mode } : {}),
        ts: new Date().toISOString(),
      }, { groups: [`${token.provider}/groups/web10/discover`] })
      console.info('[leaderboard] score saved', { game: game!.slug, score: reading.score, mode: reading.mode ?? null })
      const savedLabel = modeLabel(game!, reading.mode)
      if (reading.mode && reading.mode !== selectedMode()) {
        setScoresParams(currentTab(), reading.mode, false)
      }
      statusEl.textContent = savedLabel ? `Score saved to ${savedLabel}!` : 'Score saved to web10!'
      await refresh()
    } catch (error) {
      console.warn('[leaderboard] save failed', error)
      const code = Number((error as { status?: unknown })?.status)
      if (code === 401 || code === 403) approved = false
      statusEl.textContent = code === 401 || code === 403
        ? 'Approval was revoked. Click Authorize to try again.'
        : 'Could not save score. Check your sign-in and try again.'
    } finally {
      saving = false
      updateSaveBar(client)
    }
  }

  function syncFromUrl(): void {
    const wanted = new URLSearchParams(location.search).get('scores')
    if (wanted === 'following' || wanted === 'everyone') {
      if (!dialog.open) dialog.showModal()
      void refresh()
    } else if (dialog.open) {
      dialog.close()
    }
  }

  trophy.addEventListener('click', () => {
    setScoresParams(currentTab(), selectedMode(), true)
    syncFromUrl()
  })
  closeBtn.addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => {
    const params = new URLSearchParams(location.search)
    if (params.has('scores') || params.has('score_mode')) setScoresParams(null, undefined, false)
  })
  tabFollowing.addEventListener('click', () => { setScoresParams('following', selectedMode(), true); void refresh() })
  tabEveryone.addEventListener('click', () => { setScoresParams('everyone', selectedMode(), true); void refresh() })
  modeButtons.forEach((btn) => btn.addEventListener('click', () => {
    const next = btn.dataset.scoreMode
    if (!next) return
    setScoresParams(currentTab(), next, true)
    void refresh()
  }))
  modeSelect?.addEventListener('change', () => {
    setScoresParams(currentTab(), modeSelect.value, true)
    void refresh()
  })
  actionBtn.addEventListener('click', () => { void onAction() })
  window.addEventListener('popstate', syncFromUrl)
  syncFromUrl()
}
