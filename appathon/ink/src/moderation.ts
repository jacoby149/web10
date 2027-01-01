// Admin-only content moderation data layer for web10 Ink (D59 / D60).
// Reuses the existing node-level moderation endpoints and node_config fields
// that web10 Social uses — filtered to `web10_ink_articles` where applicable.
// Note: node-level bans (`banned_users`) stay in Social/node administration
// and are intentionally not exposed here.

import { API_ORIGIN } from './config.ts'
import { ARTICLES_SERVICE, discoverGroupFor } from './model.ts'

export interface ModerationFlag {
  username: string
  flag_count: number
  last_flagged: string
  matched_words: string[]
  doc_ids: string[]
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'revoked'
export type ReviewDecision = 'approve' | 'reject' | 'revoke'

export interface InkReviewItem {
  group_id: string
  doc_id: string
  status: ReviewStatus
  submitted_at: string
  reviewed_at: string | null
  submitted_by: string
  reasons: string[]
  note: string
  node: boolean
  can_decide?: boolean
  author_key: string
  service: string
  body: Record<string, unknown>
  version: string
}

export interface HiddenStory {
  doc_id: string
  author_key: string
  hidden_at: string
  moderator_key: string
  service: string
  body: Record<string, unknown>
}

export interface ModerationSettings {
  moderation_enabled: boolean
  auto_moderate: boolean
  sensitive_words: string[]
  auto_hide_users: string[]
}

const log = (...args: unknown[]) => console.log('[ink-mod]', ...args)

function readRawToken(): string | null {
  try {
    const sdk = (window as { web10?: { readTokenCookie?: () => string | null } }).web10
    if (sdk?.readTokenCookie) {
      const token = sdk.readTokenCookie()
      if (token) return token
    }
    const match = document.cookie.match(/(?:^|;\s*)token=([^;]+)/)
    return match ? decodeURIComponent(match[1]!) : null
  } catch {
    return null
  }
}

export interface ModerationClientOptions {
  apiOrigin?: string
  provider: string
  http?: typeof fetch
  getToken?: () => string | null
}

export class InkModeration {
  readonly apiOrigin: string
  readonly discoverGroup: string
  private readonly http: typeof fetch
  private readonly getToken: () => string | null

  constructor(options: ModerationClientOptions) {
    this.apiOrigin = (options.apiOrigin ?? API_ORIGIN).replace(/\/$/, '')
    this.discoverGroup = discoverGroupFor(options.provider)
    this.http = options.http ?? ((...args) => fetch(...args))
    this.getToken = options.getToken ?? readRawToken
  }

  private async adminPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const raw = this.getToken()
    if (!raw) throw new Error('Not signed in.')
    log(`${path} ->`, { hasService: Boolean(body.service), group: body.group_id ?? undefined })
    const resp = await this.http(`${this.apiOrigin}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, token: raw }),
    })
    if (!resp.ok) {
      let detail = `${path} (${resp.status})`
      try {
        const d = (await resp.json()) as { detail?: string }
        if (d?.detail) detail = d.detail
      } catch {
        // Keep status message.
      }
      log(`${path} error`, resp.status)
      throw new Error(detail)
    }
    const data = (await resp.json()) as T
    log(`${path} <- ok`)
    return data
  }

  /** Same node-owner check used by Social's Node Settings (`POST /am_admin`). */
  async checkAdmin(): Promise<boolean> {
    const raw = this.getToken()
    if (!raw) return false
    try {
      const resp = await this.http(`${this.apiOrigin}/am_admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: raw }),
      })
      if (!resp.ok) {
        log('checkAdmin non-ok', resp.status)
        return false
      }
      const data = (await resp.json()) as { admin?: boolean }
      const isAdmin = Boolean(data?.admin)
      log('checkAdmin <-', { isAdmin })
      return isAdmin
    } catch (err) {
      log('checkAdmin failed', err)
      return false
    }
  }

  /** Reads the shared node-level moderation settings from `POST /config`. */
  async getSettings(): Promise<ModerationSettings> {
    const cfg = await this.adminPost<Record<string, unknown>>('/config', {})
    return {
      moderation_enabled: Boolean(cfg.moderation_enabled ?? true),
      auto_moderate: Boolean(cfg.auto_moderate ?? true),
      sensitive_words: Array.isArray(cfg.sensitive_words)
        ? cfg.sensitive_words.filter((w): w is string => typeof w === 'string')
        : [],
      auto_hide_users: Array.isArray(cfg.auto_hide_users)
        ? cfg.auto_hide_users.filter((u): u is string => typeof u === 'string')
        : [],
    }
  }

  /** Merges moderation settings into `node_config` (exact same seam as Social). */
  async saveSettings(
    update: Partial<Pick<ModerationSettings, 'moderation_enabled' | 'auto_moderate' | 'sensitive_words'>>,
  ): Promise<void> {
    const raw = this.getToken()
    if (!raw) throw new Error('Not signed in.')
    log('/config/update ->', { keys: Object.keys(update) })
    const resp = await this.http(`${this.apiOrigin}/config/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: { token: raw }, update }),
    })
    if (!resp.ok) {
      let detail = `config/update (${resp.status})`
      try {
        const d = (await resp.json()) as { detail?: string }
        if (d?.detail) detail = d.detail
      } catch {
        // Keep status message.
      }
      log('/config/update error', resp.status)
      throw new Error(detail)
    }
    log('/config/update <- ok')
  }

  /** Flagged Ink stories review queue (filtered to `web10_ink_articles`). */
  async readFlags(): Promise<ModerationFlag[]> {
    const data = await this.adminPost<{ flags?: ModerationFlag[] }>('/v3/moderation/flags', {
      service: ARTICLES_SERVICE,
    })
    return (data.flags ?? []).map((f) => ({
      username: f.username,
      flag_count: Number(f.flag_count) || 0,
      last_flagged: String(f.last_flagged ?? ''),
      matched_words: Array.isArray(f.matched_words) ? f.matched_words : [],
      doc_ids: Array.isArray(f.doc_ids) ? f.doc_ids : [],
    }))
  }

  /** Hidden Ink stories restore list (filtered to `web10_ink_articles`). */
  async readHiddenStories(): Promise<HiddenStory[]> {
    const data = await this.adminPost<{ hidden?: HiddenStory[] }>('/v3/groups/hidden', {
      group_id: this.discoverGroup,
      service: ARTICLES_SERVICE,
    })
    return (data.hidden ?? []).filter((h) => !h.service || h.service === ARTICLES_SERVICE)
  }

  /** Hide one story from Ink's Discover reads (author copy stays intact). */
  async hideStory(docId: string): Promise<void> {
    await this.adminPost('/v3/groups/hide', {
      group_id: this.discoverGroup,
      doc_id: docId,
    })
  }

  /** Restore one previously hidden story to Ink's Discover reads. */
  async unhideStory(docId: string): Promise<void> {
    await this.adminPost('/v3/groups/unhide', {
      group_id: this.discoverGroup,
      doc_id: docId,
    })
  }

  /** Approval-before-publishing queue for Ink stories on Discover (D133). */
  async readReviewQueue(status: ReviewStatus = 'pending'): Promise<InkReviewItem[]> {
    const data = await this.adminPost<{ items?: InkReviewItem[] }>('/v3/reviews/queue', {
      group_id: this.discoverGroup,
      service: ARTICLES_SERVICE,
      status,
      limit: 50,
    })
    return Array.isArray(data.items) ? data.items : []
  }

  /** Approve, reject, or revoke one Ink story on Discover (D133). */
  async decideReview(
    docId: string,
    decision: ReviewDecision,
    opts: { version?: string; note?: string } = {},
  ): Promise<void> {
    await this.adminPost('/v3/reviews/decide', {
      doc_id: docId,
      group_ids: [this.discoverGroup],
      decision,
      ...(opts.version ? { version: opts.version } : {}),
      ...(opts.note ? { note: opts.note } : {}),
    })
  }

  /** Caller's own Ink story review statuses (D133). */
  async readMyReviews(): Promise<InkReviewItem[]> {
    const data = await this.adminPost<{ items?: InkReviewItem[] }>('/v3/reviews/mine', {
      service: ARTICLES_SERVICE,
      limit: 100,
    })
    return Array.isArray(data.items) ? data.items : []
  }

  /**
   * Add/remove a username from `auto_hide_users` (same retroactive sweep as
   * Social: hiding sweeps existing Discover docs; unhiding restores them).
   */
  async setUserAutoHidden(username: string, hide: boolean): Promise<string[]> {
    const data = await this.adminPost<{ auto_hide_users?: string[] }>('/v3/moderation/auto-hide', {
      username,
      hide,
    })
    return Array.isArray(data.auto_hide_users) ? data.auto_hide_users : []
  }
}

export function hiddenStoryTitle(story: HiddenStory): string {
  const title = story.body?.title
  if (typeof title === 'string' && title.trim()) return title.trim()
  return 'Untitled story'
}

export function hiddenStoryMarkdown(story: HiddenStory): string {
  const md = story.body?.markdown
  return typeof md === 'string' ? md : ''
}

export function formatFlagReason(words: readonly string[]): string {
  if (!words.length) return 'Flagged'
  return words
    .map((w) => (w === 'auto_hide_users' ? 'Hidden author list' : w))
    .slice(0, 6)
    .join(', ')
}
