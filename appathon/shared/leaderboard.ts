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
 * - There is no "Save score" button: once a player has signed in and approved
 *   this app, a new personal best is published automatically (see `auto-share.ts`).
 *   Before that — and for anyone who never signs in — nothing is sent.
 */

import './leaderboard.css'
import { onAccountChange, registerLeaderboardMenu, type LeaderboardMenuEntry } from './account'
import { createAutoShare, type GameReading, type ShareSession, type ShareState } from './auto-share'
import { readTokenFromCookie, web10Origins } from './web10-sdk'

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
  /** When provided, auto-share waits until the round ends (never pops/saves mid-game). */
  isOver?: () => boolean
  read: () => GameReading | null
}

const visible = (selector: string): boolean => {
  if (typeof document === 'undefined') return false
  const el = document.querySelector<HTMLElement>(selector)
  return Boolean(el && !el.hidden)
}

const overlayEnded = (overlaySel: string, titleSel: string, ignoreTitles: RegExp): boolean => {
  if (!visible(overlaySel)) return false
  const title = (document.querySelector(titleSel)?.textContent ?? '').trim()
  return Boolean(title) && !ignoreTitles.test(title)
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

const logicGridMode = (): string => {
  const pressed = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLElement>('[data-size][aria-pressed="true"]')?.dataset.size
  const raw = pressed ?? paramValue('size')
  return raw === 'medium' || raw === 'large' ? raw : 'small'
}

const solitaireMode = (): string => {
  const pressed = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLElement>('[data-draw-mode][aria-pressed="true"]')?.dataset.drawMode
  return (pressed ?? paramValue('draw')) === '3' ? 'draw-3' : 'draw-1'
}

const spiderMode = (): string => {
  const pressed = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLElement>('[data-suit-count][aria-pressed="true"]')?.dataset.suitCount
  const raw = pressed ?? paramValue('suits')
  return raw === '2' ? '2-suit' : raw === '4' ? '4-suit' : '1-suit'
}

const bubbleShooterMode = (): string => {
  const pressed = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLElement>('[data-mode][aria-pressed="true"]')?.dataset.mode
  const raw = pressed ?? paramValue('mode')
  return raw === 'waves' ? 'waves' : 'ceiling'
}

const snakeMode = (): string => {
  const pressed = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLElement>('[data-mode][aria-pressed="true"]')?.dataset.mode
  const raw = pressed ?? paramValue('mode')
  return raw === 'bonus' ? 'bonus' : 'classic'
}

const diggityMode = (): string => {
  const pressed = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLElement>('#mode-toggle')?.getAttribute('aria-pressed')
  if (pressed === 'true') return 'read'
  if (pressed === 'false') return 'run'
  return paramValue('mode') === 'read' ? 'read' : 'run'
}

const mathRunMode = (): string => {
  const selected = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLSelectElement>('#table-focus')?.value
  const raw = selected ?? paramValue('table')
  const num = Number(raw)
  return Number.isInteger(num) && num >= 2 && num <= 12 ? `${num}x` : 'mix'
}

const g2048Mode = (): string => {
  const pressed = typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLElement>('[data-size][aria-pressed="true"]')?.dataset.size
  return (pressed ?? paramValue('size')) === '5' ? '5x5' : '4x4'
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
    modes: [{ id: 'classic', label: 'Classic' }, { id: 'bonus', label: 'Bonus' }],
    currentMode: snakeMode,
    isOver: () => overlayEnded('#snake-overlay', '#snake-overlay-title', /^paused$/i),
    read: () => {
      const score = intFrom('#snake-score')
      return score !== null && score > 0 ? { score, mode: snakeMode() } : null
    },
  },
  tetris: {
    slug: 'tetris', label: 'Tetris', unit: 'pts', direction: 'desc',
    isOver: () => overlayEnded('#tetris-overlay', '#tetris-overlay-title', /^paused$/i),
    read: () => { const score = intFrom('#tetris-score'); return score !== null && score > 0 ? { score } : null },
  },
  'brick-breaker': {
    slug: 'brick-breaker', label: 'Brick Breaker', unit: 'pts', direction: 'desc',
    isOver: () => overlayEnded('#breaker-overlay', '#breaker-overlay-title', /^paused$/i),
    read: () => { const score = intFrom('#breaker-score'); return score !== null && score > 0 ? { score } : null },
  },
  'bubble-shooter': {
    slug: 'bubble-shooter', label: 'Bubble Shooter', unit: 'pts', direction: 'desc',
    modes: [{ id: 'ceiling', label: 'Ceiling' }, { id: 'waves', label: 'Waves' }],
    currentMode: bubbleShooterMode,
    isOver: () => visible('#result'),
    read: () => {
      const score = intFrom('#score-value')
      return score !== null && score > 0 ? { score, mode: bubbleShooterMode() } : null
    },
  },
  'diggity-run': {
    slug: 'diggity-run', label: 'Diggity Run', unit: 'pts', direction: 'desc',
    modes: [{ id: 'run', label: 'Run' }, { id: 'read', label: 'Read' }],
    currentMode: diggityMode,
    isOver: () => overlayEnded('#diggity-overlay', '#diggity-overlay-title', /^(diggity run|paused)$/i),
    read: () => {
      const score = intFrom('#diggity-score')
      return score !== null && score > 0 ? { score, mode: diggityMode() } : null
    },
  },
  'math-run': {
    slug: 'math-run', label: 'Math Run', unit: 'pts', direction: 'desc',
    modes: MATH_RUN_MODES,
    currentMode: mathRunMode,
    isOver: () => overlayEnded('#math-overlay', '#math-overlay-title', /^(math run|paused)$/i),
    read: () => {
      const score = intFrom('#math-score')
      return score !== null && score > 0 ? { score, mode: mathRunMode() } : null
    },
  },
  solitaire: {
    slug: 'solitaire', label: 'Solitaire', unit: 'pts', direction: 'desc',
    modes: [{ id: 'draw-1', label: 'Draw 1' }, { id: 'draw-3', label: 'Draw 3' }],
    currentMode: solitaireMode,
    isOver: () => visible('#solitaire-won'),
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
    isOver: () => visible('#spider-won'),
    read: () => {
      const moves = intFrom('#spider-moves')
      if (moves === null || moves <= 0) return null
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
  'logic-grid': {
    slug: 'logic-grid', label: 'Logic Grid', unit: 's', direction: 'asc',
    modes: [
      { id: 'small', label: 'Small' },
      { id: 'medium', label: 'Medium' },
      { id: 'large', label: 'Large' },
    ],
    currentMode: logicGridMode,
    read: () => {
      const score = intFrom('#logic-status', /Solved in (\d+) seconds\.$/)
      return score !== null && score > 0 ? { score, mode: logicGridMode() } : null
    },
  },
  'sky-flap': {
    slug: 'sky-flap', label: 'Sky Flap', unit: 'pts', direction: 'desc',
    isOver: () => visible('#sky-flap-result'),
    read: () => { const score = intFrom('#sky-flap-score'); return score !== null && score > 0 ? { score } : null },
  },
  '2048': {
    slug: '2048', label: '2048', unit: 'pts', direction: 'desc',
    modes: [{ id: '4x4', label: '4×4' }, { id: '5x5', label: '5×5' }],
    currentMode: g2048Mode,
    isOver: () => visible('#g2048-overlay'),
    read: () => {
      const el = document.querySelector<HTMLElement>('#g2048-score')
      if (el?.dataset.ranked === 'false') return null
      const score = intFrom('#g2048-score')
      return score !== null && score > 0 ? { score, mode: g2048Mode() } : null
    },
  },
  stack: {
    slug: 'stack', label: 'Stack', unit: 'pts', direction: 'desc',
    isOver: () => visible('#stack-result'),
    read: () => { const score = intFrom('#stack-score'); return score !== null && score > 0 ? { score } : null },
  },
  'web10-blocks': {
    // Existing scores are stored under this id, so it outlives the rename.
    slug: 'block-blast', label: 'Web10 Blocks', unit: 'pts', direction: 'desc',
    isOver: () => visible('#bb-overlay'),
    read: () => { const score = intFrom('#blocks-score'); return score !== null && score > 0 ? { score } : null },
  },
  'web10-paintball': {
    slug: 'web10-paintball', label: 'web10 paintball', unit: 'pts', direction: 'desc',
    isOver: () => !visible('#paused') && overlayEnded('#scores', '#scores-title', /^scores$/i),
    read: () => { const score = intFrom('#rank', /·\s*(\d+)/); return score !== null && score > 0 ? { score } : null },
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
  void helpButton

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
      <div class="lb-save-info"><strong id="lb-current">—</strong><span id="lb-account">Not signed in</span><span id="lb-share"></span></div>
      <button class="btn" id="lb-action" type="button">Sign in</button>
    </div>
    <p class="lb-status" id="lb-status" role="status"></p>
    <ol class="lb-list" id="lb-list"></ol>
    <p class="lb-foot">Scores are public on your node's Discover board. New personal bests are shared automatically once you sign in and authorize. Client-side games aren't cheat-resistant.</p>
  `
  document.body.append(dialog)

  const trophySvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg>'
  const checkSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>'

  const toast = document.createElement('div')
  toast.className = 'lb-toast'
  toast.id = 'lb-toast'
  toast.setAttribute('role', 'status')
  toast.setAttribute('aria-live', 'polite')
  toast.hidden = true
  toast.innerHTML = `
    <span class="lb-toast-badge" id="lb-toast-badge" aria-hidden="true">${trophySvg}</span>
    <span class="lb-toast-copy">
      <strong class="lb-toast-title" id="lb-toast-title"></strong>
      <span class="lb-toast-sub" id="lb-toast-sub"></span>
    </span>
  `
  document.body.append(toast)
  const toastBadge = toast.querySelector<HTMLElement>('#lb-toast-badge')!
  const toastTitle = toast.querySelector<HTMLElement>('#lb-toast-title')!
  const toastSub = toast.querySelector<HTMLElement>('#lb-toast-sub')!
  let toastHideTimer: number | null = null
  let toastFadeTimer: number | null = null
  let toastLive = false
  let suppressToast = false
  let checkedCookieToken: string | null = null

  function clearToastTimers(): void {
    if (toastHideTimer !== null) { window.clearTimeout(toastHideTimer); toastHideTimer = null }
    if (toastFadeTimer !== null) { window.clearTimeout(toastFadeTimer); toastFadeTimer = null }
  }

  function hideToast(): void {
    clearToastTimers()
    toastLive = false
    toast.classList.remove('is-open')
    toastFadeTimer = window.setTimeout(() => {
      toastFadeTimer = null
      if (!toast.classList.contains('is-open')) toast.hidden = true
    }, 200)
  }

  function showToast(title: string, sub: string, opts: { saved?: boolean; autoHideMs?: number; actionable?: boolean } = {}): void {
    clearToastTimers()
    toastBadge.innerHTML = opts.saved ? checkSvg : trophySvg
    toastTitle.textContent = title
    toastSub.textContent = sub
    toast.dataset.state = opts.saved ? 'saved' : 'active'
    toast.dataset.actionable = opts.actionable ? 'true' : 'false'
    if (toast.hidden) {
      toast.hidden = false
      void toast.offsetWidth
    }
    toast.classList.add('is-open')
    if (opts.autoHideMs) {
      toastHideTimer = window.setTimeout(() => { toastHideTimer = null; hideToast() }, opts.autoHideMs)
    }
  }

  toast.addEventListener('click', () => {
    if (toast.dataset.actionable !== 'true') return
    hideToast()
    setScoresParams(currentTab(), selectedMode(), true)
    syncFromUrl()
  })

  function updateToast(mode: string | undefined, state: ShareState): void {
    if (suppressToast) return
    if (state.kind === 'waiting') toastLive = true
    if (!toastLive) return
    if (state.kind === 'not-better') { hideToast(); return }
    if (state.kind === 'idle') return
    const label = modeLabel(game!, mode)
    const title = `New best · ${label ? `${label} · ` : ''}${formatScore(state.score, game!.unit)}`
    const signedIn = readTokenFromCookie() !== null
    switch (state.kind) {
      case 'waiting':
        showToast(title, isLinked() && signedIn ? 'Saving…' : 'Sign in to get on the leaderboard →', { actionable: !(isLinked() && signedIn) })
        break
      case 'publishing':
        showToast(title, 'Saving…')
        break
      case 'shared':
        showToast(title, 'Saved to leaderboard', { saved: true, autoHideMs: 3800 })
        toastLive = false
        break
      case 'signed-out':
        showToast(
          title,
          signedIn ? 'Authorize to post to the leaderboard →' : 'Sign in to get on the leaderboard →',
          { autoHideMs: 6500, actionable: true },
        )
        toastLive = false
        break
      case 'error':
        showToast(title, 'Saved locally · retrying…', { autoHideMs: 4200 })
        toastLive = false
        break
    }
  }

  const closeBtn = dialog.querySelector<HTMLButtonElement>('#lb-close')!
  const tabFollowing = dialog.querySelector<HTMLButtonElement>('#lb-tab-following')!
  const tabEveryone = dialog.querySelector<HTMLButtonElement>('#lb-tab-everyone')!
  const modeButtons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-score-mode]')]
  const modeSelect = dialog.querySelector<HTMLSelectElement>('#lb-mode-select')
  const currentEl = dialog.querySelector<HTMLElement>('#lb-current')!
  const accountEl = dialog.querySelector<HTMLElement>('#lb-account')!
  const shareEl = dialog.querySelector<HTMLElement>('#lb-share')!
  const actionBtn = dialog.querySelector<HTMLButtonElement>('#lb-action')!
  const statusEl = dialog.querySelector<HTMLElement>('#lb-status')!
  const listEl = dialog.querySelector<HTMLOListElement>('#lb-list')!

  const { api, auth, social, node } = web10Origins()
  let sdkPromise: Promise<{ web10: SdkGlobal; client: SdkClient }> | null = null
  let loadedSdk: { web10: SdkGlobal; client: SdkClient } | null = null
  let approved = false
  let reqId = 0
  const store = safeStore()
  const shareStates = new Map<string, ShareState>()
  const shares = new Map<string, ReturnType<typeof createAutoShare>>()

  const linkKey = 'web10-games:scores-linked'
  const isLinked = (): boolean => { try { return localStorage.getItem(linkKey) === '1' } catch { return false } }
  const setLinked = (): void => { try { localStorage.setItem(linkKey, '1') } catch { /* private mode: share this session only */ } }

  const hasModes = (game.modes?.length ?? 0) > 0
  const modeKey = (mode: string | undefined): string => (hasModes && mode ? mode : '')
  const storeKeyFor = (mode: string | undefined): string => {
    const key = modeKey(mode)
    return key ? `web10-games:best:${game.slug}:${key}` : `web10-games:best:${game.slug}`
  }

  function getShare(mode: string | undefined) {
    const key = modeKey(mode)
    let entry = shares.get(key)
    if (!entry) {
      const bucketMode = key || undefined
      entry = createAutoShare({
        direction: game!.direction,
        read: () => {
          const reading = game!.read()
          if (!reading) return null
          return modeKey(reading.mode) === key ? reading : null
        },
        store,
        storeKey: storeKeyFor(bucketMode),
        session: () => shareSession(bucketMode),
        onState: (state) => {
          shareStates.set(key, state)
          updateSaveBar(loadedSdk?.client ?? null)
          updateToast(bucketMode, state)
          if (state.kind === 'shared' && dialog.open) void refresh()
        },
      })
      shares.set(key, entry)
    }
    return entry
  }

  function pollAll(force = false): void {
    if (!force && game!.isOver && !game!.isOver()) return
    const reading = game!.read()
    if (!reading) return
    getShare(reading.mode).poll()
  }

  async function flushAll(force = false): Promise<void> {
    pollAll(force)
    await Promise.all([...shares.values()].map((s) => s.flush()))
  }

  function activeShareMode(): string | undefined {
    if (!hasModes) return undefined
    return selectedMode()
  }

  // Ensure the default/live bucket loads any previously stored best on startup.
  if (hasModes) {
    for (const m of game.modes!) getShare(m.id)
  } else {
    getShare(undefined)
  }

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

  function shareLine(state: ShareState): string {
    const unit = (n: number): string => formatScore(n, game!.unit)
    switch (state.kind) {
      case 'waiting': return 'New best — saving once your score settles…'
      case 'publishing': return `Saving ${unit(state.score)}…`
      case 'shared': return `Saved your best: ${unit(state.score)}`
      case 'error': return 'Could not save your best yet. Retrying.'
      default: return 'New personal bests share automatically.'
    }
  }

  function updateSaveBar(client: SdkClient | null): void {
    const mode = activeShareMode()
    const key = modeKey(mode)
    const best = getShare(mode).best()
    const state = shareStates.get(key) ?? { kind: 'idle' as const }
    const label = modeLabel(game!, mode)
    currentEl.textContent = best
      ? `Your best${label ? ` (${label})` : ''}: ${formatScore(best.score, game!.unit)}`
      : `Play a round${label ? ` (${label})` : ''} to set a score`
    shareEl.textContent = ''
    const token = client?.readToken()
    if (!token) {
      accountEl.textContent = best
        ? 'Get on the leaderboard — sign in to save this score & compete with friends'
        : 'Get on the leaderboard — sign in to save your bests & compete with friends'
      actionBtn.hidden = false
      actionBtn.textContent = 'Sign in'
      actionBtn.disabled = false
    } else if (!approved) {
      accountEl.textContent = `@${token.username} · approval needed`
      actionBtn.hidden = false
      actionBtn.textContent = 'Authorize'
      actionBtn.disabled = false
    } else {
      accountEl.textContent = `Signed in as @${token.username}`
      shareEl.textContent = shareLine(state)
      actionBtn.hidden = true
    }
    if (!token || !approved) {
      if (best && state.kind === 'signed-out') shareEl.textContent = `Your best of ${formatScore(state.score, game!.unit)} shares once you sign in.`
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
  async function loadFaces(rows: LeaderboardRow[], opts: { provider: string }): Promise<Map<string, Face>> {
    const out = new Map<string, Face>()
    const authors = [...new Set(rows
      .map((r) => (typeof r.author_key === 'string' ? r.author_key : null))
      .filter((a): a is string => !!a && SAFE_AUTHOR_KEY.test(a)))]
    const groups = [...new Set(authors
      .map((a) => followersGroupFor(a, opts.provider))
      .filter((g): g is string => !!g))]
    if (!authors.length || !groups.length) return out
    // Public /followers profile faces are anyone-readable (D58 point 7).
    // Omit the app token so /v3/query never rejects with 403 for apps without
    // an explicit `profile` grant.
    const payload: Record<string, unknown> = { sql: buildFaceQuery(authors), groups, prepare: FACE_PREPARE }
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
    if (approved) {
      // The player has seen this dialog signed in and approved: from here on a
      // new personal best is shared without asking again.
      setLinked()
      for (const s of shares.values()) void s.reconcile()
    }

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
        faces = await loadFaces(rows, { provider })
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
          ? `No ${scope} yet from you or people you follow. Play a round to claim the first spot.`
          : `No public ${scope} yet. Be the first on the board.`
    } catch (error) {
      if (id !== reqId) return
      console.warn('[leaderboard] fetch failed', error)
      statusEl.textContent = 'Could not load scores from your web10 node right now.'
    }
  }

  /** A write-capable session for the auto-share, or null (without touching the
   * network) when signed out. If a signed-in player already approved this app
   * on another browser or cleared localStorage, verifyAccess runs once per token
   * and links automatically. */
  async function shareSession(mode: string | undefined): Promise<ShareSession | null> {
    const hint = readTokenFromCookie()
    if (!hint) return null
    if (!isLinked() && checkedCookieToken === hint.token) return null
    const { web10, client } = loadedSdk ?? await loadSdk()
    const token = client.readToken()
    if (!token) return null
    if (!approved) {
      approved = await client.verifyAccess({ services: [SCORE_SERVICE], operations: ['create', 'readAll'] })
        .then(({ status }) => status === 'ok', () => false)
      checkedCookieToken = hint.token
    }
    if (!approved) return null
    setLinked()
    const discover = `${token.provider}/groups/web10/discover`
    return {
      user: `${token.provider}/${token.username}`,
      async fetchStoredBest() {
        const payload: Record<string, unknown> = {
          sql: buildScoreQuery(game!.slug, game!.direction, [token.username], mode),
          groups: [discover],
        }
        const raw = web10.readTokenCookie?.() ?? client.state.token
        if (raw) payload.token = raw
        const resp = await fetch(`${api}/v3/query`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(9000),
        })
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        const data = await resp.json() as { rows?: LeaderboardRow[] }
        const top = Array.isArray(data.rows) ? Number(data.rows[0]?.score) : NaN
        return Number.isFinite(top) ? top : null
      },
      async publish(reading) {
        try {
          await client.create(SCORE_SERVICE, {
            game: game!.slug,
            score: reading.score,
            ...(reading.mode ? { mode: reading.mode } : {}),
            ts: new Date().toISOString(),
          }, { groups: [discover] })
        } catch (error) {
          const code = Number((error as { status?: unknown })?.status)
          if (code === 401 || code === 403) approved = false
          throw error
        }
        console.info('[leaderboard] new personal best shared', { game: game!.slug, score: reading.score, mode: reading.mode ?? null })
      },
    }
  }

  let authCleanup: (() => void) | null = null

  async function onAction(): Promise<void> {
    const { web10, client } = loadedSdk ?? await loadSdk()
    const token = client.readToken()
    if (token && approved) return
    {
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
            setLinked()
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

  registerLeaderboardMenu({
    label: game.label,
    getLocalBest: () => {
      const mode = activeShareMode()
      const best = getShare(mode).best()
      if (!best) return null
      const label = modeLabel(game, mode)
      return `${label ? `${label} · ` : ''}${formatScore(best.score, game.unit)}`
    },
    openFull: (tab) => {
      setScoresParams(tab ?? currentTab(), selectedMode(), true)
      syncFromUrl()
    },
    loadTop: async (tab) => {
      const mode = selectedMode()
      const discover = `${node}/groups/web10/discover`
      let authors: string[] | undefined
      let rawToken: string | null = null
      if (tab === 'following') {
        const hint = readTokenFromCookie()
        if (!hint) return { rows: [], error: 'Sign in to see scores from people you follow.' }
        rawToken = hint.token
        try {
          const { client } = loadedSdk ?? await loadSdk()
          const groups = await client.getMyGroups()
          authors = [...new Set([hint.username, ...parseFollowedUsers(groups)])]
        } catch {
          return { rows: [], error: 'Could not load who you follow.' }
        }
        if (authors.length === 0) return { rows: [] }
      }
      const payload: Record<string, unknown> = {
        sql: buildScoreQuery(game.slug, game.direction, authors, mode),
        groups: [discover],
      }
      if (rawToken) payload.token = rawToken
      const resp = await fetch(`${api}/v3/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(9000),
      })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const data = await resp.json() as { rows?: LeaderboardRow[] }
      const rawRows = (Array.isArray(data.rows) ? data.rows : []).slice(0, 5)
      const faces = rawRows.length > 0 ? await loadFaces(rawRows, { provider: node }) : new Map<string, Face>()
      const rows: LeaderboardMenuEntry[] = rawRows.map((row, idx) => {
        const author = typeof row.author_key === 'string' ? row.author_key : 'player'
        const face = faces.get(author)
        return {
          rank: idx + 1,
          author,
          name: face?.display_name ?? author,
          avatarUrl: safeHttpUrl(face?.avatar_url),
          scoreText: formatScore(Number(row.score) || 0, game.unit),
        }
      })
      return { rows }
    },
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
  onAccountChange(() => {
    approved = false
    checkedCookieToken = null
    if (dialog.open) void refresh()
    else updateSaveBar(loadedSdk?.client ?? null)
  })

  // Watching the score is a DOM read, not a network call. For games with a
  // round-end screen (`isOver`), keep gameplay distraction-free and save/toast
  // only once the round finishes (or silently if the player leaves mid-run).
  let wasOver = false
  window.setInterval(() => {
    if (document.hidden) return
    const ended = game.isOver ? game.isOver() : true
    if (ended) {
      if (game.isOver && !wasOver) {
        wasOver = true
        void flushAll()
        return
      }
      pollAll()
    } else {
      wasOver = false
    }
  }, 600)
  const flushNow = (): void => {
    suppressToast = true
    void flushAll(true).finally(() => { suppressToast = false })
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushNow() })
  window.addEventListener('pagehide', flushNow)
  syncFromUrl()
}

function safeStore(): Pick<Storage, 'getItem' | 'setItem'> {
  try {
    void localStorage.length
    return localStorage
  } catch {
    const memory = new Map<string, string>()
    return { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => { memory.set(k, v) } }
  }
}
