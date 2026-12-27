/** Shared web10 social leaderboard (D60-generic).
 *
 * Uses existing universal web10 primitives only:
 * - Scores live in `web10_game_scores` documents attached to `{provider}/groups/web10/discover`.
 * - Multi-mode games keep separate high-score boards per mode/difficulty (e.g. Beginner/Intermediate/Expert).
 * - "Following" filters by the usernames whose `/followers` group the signed-in reader belongs to.
 * - Display names & avatars join latest `profile` documents via `prepare.face`.
 * - Zero network calls until the player opens the Scores dialog (or loads `?scores=...`).
 */

import './leaderboard.css'

export const SCORE_SERVICE = 'web10_game_scores'
const SAFE_GAME = /^[a-z0-9-]{1,32}$/
const SAFE_MODE = /^[a-z0-9-]{1,32}$/
const SAFE_USER = /^[a-zA-Z0-9._@+-]{1,64}$/
const PREPARE_FACE = {
  face: { bodyField: 'profile_body', mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' },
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
  return `WITH latest_profiles AS (
  SELECT author_key, body FROM profile
  QUALIFY row_number() OVER (PARTITION BY author_key ORDER BY updated_at DESC, created_at DESC, doc_id DESC) = 1
),
best_scores AS (
  SELECT doc_id, author_key, body, created_at FROM ${SCORE_SERVICE}
  WHERE JSONExtractString(body, 'game') = '${game}'${modeClause}${authorClause}
  QUALIFY row_number() OVER (PARTITION BY author_key, JSONExtractString(body, 'mode') ORDER BY JSONExtractInt(body, 'score') ${order}, created_at DESC, doc_id DESC) = 1
)
SELECT s.doc_id AS doc_id, s.author_key AS author_key, s.body AS body,
  JSONExtractInt(s.body, 'score') AS score,
  JSONExtractString(s.body, 'mode') AS mode,
  p.body AS profile_body
FROM best_scores s
LEFT JOIN latest_profiles p ON s.author_key = p.author_key
ORDER BY score ${order}, s.author_key ASC, s.doc_id ASC
LIMIT 50`
}

export function formatScore(value: number, unit: string): string {
  const num = Number(value) || 0
  return `${num.toLocaleString()} ${unit}`
}

interface LeaderboardRow {
  author_key?: unknown
  score?: unknown
  mode?: unknown
  profile_body?: unknown
  avatar_url?: unknown
}

interface SdkClient {
  state: { token: string | null }
  readToken(): { provider: string; username: string } | null
  contractRequest(contracts: unknown[], origin: string, done: (answer: { status: string }) => void): unknown
  verifyAccess(want: { services: string[]; operations: string[] }): Promise<{ status: string }>
  listMyGroups(): Promise<Array<{ group_id: string }>>
  create(service: string, body: object, options: { groups: string[] }): Promise<{ doc_id: string }>
  signOut(): void
}
interface SdkGlobal {
  createV3Client(options: { apiOrigin: string }): SdkClient
  openAuthPortal(origin: string): Window | null
  authListen(done: () => void): () => void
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
  let approved = false
  let saving = false
  let reqId = 0

  function loadSdk(): Promise<{ web10: SdkGlobal; client: SdkClient }> {
    sdkPromise ??= import('../../sdk/dist/wapi.js').then(() => {
      const { web10 } = window as unknown as { web10: SdkGlobal }
      return { web10, client: web10.createV3Client({ apiOrigin: api }) }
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

  function renderRows(rows: LeaderboardRow[], filteredMode: string | undefined): void {
    listEl.replaceChildren()
    rows.forEach((row, index) => {
      const author = typeof row.author_key === 'string' ? row.author_key : 'player'
      const profile = parseJson(row.profile_body)
      const displayName = typeof profile.display_name === 'string' && profile.display_name.trim() ? profile.display_name.trim() : author
      const li = document.createElement('li')
      li.className = 'lb-row'

      const rank = document.createElement('span')
      rank.className = 'lb-rank'
      rank.textContent = String(index + 1)

      const fallback = document.createElement('span')
      fallback.className = 'lb-avatar'
      fallback.setAttribute('aria-hidden', 'true')
      fallback.textContent = displayName.slice(0, 1).toUpperCase()
      const avatarUrl = safeHttpUrl(row.avatar_url)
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

    let client: SdkClient | null = null
    try {
      client = (await loadSdk()).client
      const token = client.readToken()
      if (token) {
        approved = await client.verifyAccess({ services: [SCORE_SERVICE], operations: ['create', 'readAll'] })
          .then(({ status }) => status === 'ok', () => false)
      } else {
        approved = false
      }
    } catch (error) {
      console.warn('[leaderboard] SDK unavailable', error)
    }
    if (id !== reqId) return
    updateSaveBar(client)

    const token = client?.readToken()
    const discover = `${(token?.provider || node)}/groups/web10/discover`

    try {
      let authors: string[] | undefined
      if (tab === 'following') {
        if (!client || !token) {
          statusEl.textContent = 'Sign in to see high scores from people you follow, or switch to Everyone.'
          return
        }
        const groups = await client.listMyGroups()
        if (id !== reqId) return
        authors = [...new Set([token.username, ...parseFollowedUsers(groups)])]
      }
      const sql = buildScoreQuery(game!.slug, game!.direction, authors, mode)
      const payload: Record<string, unknown> = { sql, groups: [discover], prepare: PREPARE_FACE }
      if (client?.state.token) payload.token = client.state.token
      const resp = await fetch(`${api}/v3/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(9000),
      })
      if (id !== reqId) return
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const data = await resp.json() as { rows?: LeaderboardRow[] }
      const rows = Array.isArray(data.rows) ? data.rows : []
      renderRows(rows, mode)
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

  async function onAction(): Promise<void> {
    const { web10, client } = await loadSdk()
    const token = client.readToken()
    if (!token || !approved) {
      statusEl.textContent = 'Waiting for web10 sign-in and approval…'
      try {
        web10.openAuthPortal(auth)
        client.contractRequest([{
          kind: 'app',
          app_origin: location.origin,
          permissions: { [SCORE_SERVICE]: ['create', 'readAll'], profile: ['readAll'] },
        }], auth, (answer) => {
          if (answer.status === 'approved') {
            approved = true
            void refresh()
          } else {
            statusEl.textContent = 'Approval was cancelled or denied.'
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
      statusEl.textContent = 'Could not save score. Check your sign-in and try again.'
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
