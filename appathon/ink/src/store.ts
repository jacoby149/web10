import type { V3Client, V3Document } from 'web10-npm'
import { API_ORIGIN, NODE_PROVIDER } from './config.ts'
import {
  ARTICLES_SERVICE,
  FACE_PREPARE,
  INK_HOME_SLUG,
  buildAuthorQuery,
  buildFaceQuery,
  buildFeedQuery,
  buildStoryQuery,
  discoverGroupFor,
  estimateReadMinutes,
  extractAuthorFaces,
  followersGroupFor,
  homeGroupFor,
  makeExcerpt,
  normalizeTags,
  parseArticle,
  parseFollowedUsers,
  safeHttpUrl,
} from './model.ts'
import type { Article, ArticleBody, ArticleDraftInput, AuthorFace, Me } from './types.ts'

const ALL = ['readAll', 'create', 'updateOwn', 'deleteOwn']
export const PERMISSIONS: Record<string, string[]> = { [ARTICLES_SERVICE]: ALL }

const OWNER_ROLE = {
  name: 'owner',
  permissions: { ...PERMISSIONS, group: ['manageRoles', 'assignRoles', 'revokeRoles', 'deleteGroup'] },
}

export type InkClient = Pick<
  V3Client,
  'read' | 'readById' | 'create' | 'update' | 'delete' | 'documentAttachment' | 'createGroup' | 'getMyGroups'
>

const log = (...args: unknown[]) => console.log('[ink]', ...args)

function errorStatus(error: unknown): number | undefined {
  return (error as { status?: number })?.status
}

export function errorText(error: unknown): string {
  const e = error as { message?: string; details?: unknown }
  return `${e?.message ?? error} ${typeof e?.details === 'string' ? e.details : ''}`.trim()
}

export function needsApproval(error: unknown): boolean {
  return errorStatus(error) === 401 || (errorStatus(error) === 403 && /no app contract/i.test(errorText(error)))
}

function notMember(error: unknown): boolean {
  return errorStatus(error) === 403 && /not a member/i.test(errorText(error))
}

function rowToDoc(row: Record<string, unknown>): V3Document | null {
  if (typeof row.doc_id !== 'string' || typeof row.author_key !== 'string') return null
  let body: unknown = row.body
  if (typeof body === 'string') {
    try { body = JSON.parse(body) } catch { return null }
  }
  const now = new Date().toISOString()
  return {
    doc_id: row.doc_id,
    author_key: row.author_key,
    service: ARTICLES_SERVICE,
    body,
    created_at: typeof row.created_at === 'string' ? row.created_at : now,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : (typeof row.created_at === 'string' ? row.created_at : now),
  } as unknown as V3Document
}

function buildBody(
  input: ArticleDraftInput,
  homeGroup: string,
  status: 'draft' | 'published',
  publishedAt: string | null,
): ArticleBody {
  const title = input.title.trim() || 'Untitled'
  const subtitle = input.subtitle.trim()
  const markdown = input.markdown
  const tags = normalizeTags(input.tags)
  return {
    format: 'web10-ink-article',
    v: 1,
    title,
    subtitle,
    markdown,
    excerpt: makeExcerpt(markdown, subtitle),
    tags,
    cover_url: safeHttpUrl(input.coverUrl),
    read_minutes: estimateReadMinutes(markdown),
    status,
    published_at: publishedAt,
    updated_at: new Date().toISOString(),
    home_group: homeGroup,
  }
}

export class InkStore {
  readonly provider: string
  readonly homeGroup: string
  readonly discoverGroup: string
  private homeReady: Promise<void> | null = null

  constructor(
    private readonly client: InkClient | null,
    readonly me: Me | null,
    private readonly apiOrigin: string = API_ORIGIN,
    private readonly http: typeof fetch = (...args) => fetch(...args),
  ) {
    this.provider = me?.provider || NODE_PROVIDER
    this.homeGroup = me ? homeGroupFor(this.provider, me.username) : ''
    this.discoverGroup = discoverGroupFor(this.provider)
  }

  // ── Public token-free reads (work signed out, never hit 403) ──────────

  private async publicQuery(sql: string, groups: string[], prepare?: Record<string, unknown>): Promise<Record<string, unknown>[]> {
    const payload: Record<string, unknown> = { sql, groups }
    if (prepare) payload.prepare = prepare
    log('publicQuery ->', { groups, hasPrepare: Boolean(prepare) })
    const resp = await this.http(`${this.apiOrigin}/v3/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!resp.ok) {
      const text = await resp.text().catch(() => '')
      log('publicQuery error', resp.status, text)
      throw new Error(`Could not load stories (${resp.status}).`)
    }
    const data = await resp.json() as { rows?: Record<string, unknown>[] }
    const rows = Array.isArray(data.rows) ? data.rows : []
    log('publicQuery <-', { count: rows.length })
    return rows
  }

  async fetchDiscover(options: { tag?: string | null; limit?: number } = {}): Promise<Article[]> {
    const sql = buildFeedQuery({ tag: options.tag, limit: options.limit ?? 50 })
    const rows = await this.publicQuery(sql, [this.discoverGroup])
    const me = this.me?.username ?? ''
    return rows
      .map(rowToDoc)
      .filter((d): d is V3Document => d !== null)
      .map((d) => parseArticle(d, me))
      .filter((a): a is Article => a !== null)
  }

  async fetchAuthorArticles(authorKey: string, limit = 50): Promise<Article[]> {
    const sql = buildAuthorQuery(authorKey, limit)
    const rows = await this.publicQuery(sql, [this.discoverGroup])
    const me = this.me?.username ?? ''
    return rows
      .map(rowToDoc)
      .filter((d): d is V3Document => d !== null)
      .map((d) => parseArticle(d, me))
      .filter((a): a is Article => a !== null)
  }

  async fetchFollowing(): Promise<{ articles: Article[]; followedCount: number }> {
    const client = this.needClient()
    const groups = await client.getMyGroups()
    const followed = parseFollowedUsers(groups)
    log('following authors', { count: followed.length })
    if (!followed.length) return { articles: [], followedCount: 0 }
    const sql = buildFeedQuery({ authors: followed, limit: 50 })
    const rows = await this.publicQuery(sql, [this.discoverGroup])
    const me = this.me?.username ?? ''
    const articles = rows
      .map(rowToDoc)
      .filter((d): d is V3Document => d !== null)
      .map((d) => parseArticle(d, me))
      .filter((a): a is Article => a !== null)
    return { articles, followedCount: followed.length }
  }

  async fetchFaces(authors: readonly string[]): Promise<Map<string, AuthorFace>> {
    const unique = [...new Set(authors.filter(Boolean))]
    if (!unique.length) return new Map()
    const groups = unique
      .map((a) => followersGroupFor(a, this.provider))
      .filter((g): g is string => g !== null)
    if (!groups.length) return extractAuthorFaces([], unique)
    try {
      const sql = buildFaceQuery(unique)
      const rows = await this.publicQuery(sql, groups, FACE_PREPARE)
      return extractAuthorFaces(rows, unique)
    } catch (error) {
      log('face read skipped', error)
      return extractAuthorFaces([], unique)
    }
  }

  async fetchStory(id: string): Promise<Article> {
    // Try authenticated read first when signed in so private drafts load cleanly.
    if (this.client && this.me) {
      try {
        const doc = await this.client.readById(id, ARTICLES_SERVICE)
        const article = parseArticle(doc, this.me.username)
        if (article) return article
      } catch (error) {
        log('auth readById fallback to public', errorStatus(error))
      }
    }
    const rows = await this.publicQuery(buildStoryQuery(id), [this.discoverGroup])
    const doc = rows[0] ? rowToDoc(rows[0]) : null
    if (!doc) throw new Error('Story not found.')
    const article = parseArticle(doc, this.me?.username ?? '')
    if (!article) throw new Error('This document is not a web10 Ink story.')
    return article
  }

  // ── Personal stories & drafts ─────────────────────────────────────────

  private needClient(): InkClient {
    if (!this.client || !this.me) throw new Error('Sign in with web10 to write or manage stories.')
    return this.client
  }

  async ensureHomeGroup(): Promise<void> {
    const client = this.needClient()
    this.homeReady ??= client
      .createGroup(INK_HOME_SLUG, 'invite_only', [OWNER_ROLE], [{ member_key: this.me!.username, role: 'owner' }])
      .then(() => { log('home group ready', this.homeGroup) })
      .catch((error) => {
        if (errorStatus(error) === 409) {
          log('home group already exists', this.homeGroup)
          return
        }
        this.homeReady = null
        throw error
      })
    return this.homeReady
  }

  async listMine(): Promise<Article[]> {
    const client = this.needClient()
    try {
      const docs = await client.read(ARTICLES_SERVICE, { groups: [this.homeGroup], limit: 200, order: 'desc' })
      return docs
        .map((d) => parseArticle(d, this.me!.username))
        .filter((a): a is Article => a !== null && a.mine)
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
    } catch (error) {
      if (notMember(error)) {
        log('first visit: no home group yet')
        return []
      }
      throw error
    }
  }

  async saveDraft(existing: Article | null, input: ArticleDraftInput): Promise<Article> {
    const client = this.needClient()
    await this.ensureHomeGroup()
    const status = existing?.status ?? 'draft'
    const publishedAt = existing?.publishedAt ?? null
    const body = buildBody(input, this.homeGroup, status, publishedAt)
    if (!existing) {
      const groups = [this.homeGroup]
      log('create draft ->', { title: body.title, groups })
      const created = await client.create(ARTICLES_SERVICE, body as unknown as Record<string, unknown>, { groups })
      log('create draft <-', { id: created.doc_id })
      return {
        id: created.doc_id,
        author: this.me!.username,
        mine: true,
        title: body.title,
        subtitle: body.subtitle,
        markdown: body.markdown,
        excerpt: body.excerpt,
        tags: body.tags,
        coverUrl: body.cover_url,
        readMinutes: body.read_minutes,
        status: body.status,
        publishedAt: body.published_at,
        createdAt: body.updated_at,
        updatedAt: body.updated_at,
        homeGroup: this.homeGroup,
      }
    }
    log('update story ->', { id: existing.id, title: body.title, status })
    await client.update(existing.id, body as unknown as Record<string, unknown>)
    log('update story <-', { id: existing.id })
    return {
      ...existing,
      title: body.title,
      subtitle: body.subtitle,
      markdown: body.markdown,
      excerpt: body.excerpt,
      tags: body.tags,
      coverUrl: body.cover_url,
      readMinutes: body.read_minutes,
      updatedAt: body.updated_at,
    }
  }

  async publish(existing: Article | null, input: ArticleDraftInput): Promise<Article> {
    const client = this.needClient()
    await this.ensureHomeGroup()
    const publishedAt = existing?.publishedAt ?? new Date().toISOString()
    const body = buildBody(input, this.homeGroup, 'published', publishedAt)
    if (!existing) {
      const groups = [this.homeGroup, this.discoverGroup]
      log('create & publish ->', { title: body.title, groups })
      const created = await client.create(ARTICLES_SERVICE, body as unknown as Record<string, unknown>, { groups })
      const waiting = Boolean(created.pending_groups?.includes(this.discoverGroup))
      log('create & publish <-', { id: created.doc_id, waiting })
      return {
        id: created.doc_id,
        author: this.me!.username,
        mine: true,
        title: body.title,
        subtitle: body.subtitle,
        markdown: body.markdown,
        excerpt: body.excerpt,
        tags: body.tags,
        coverUrl: body.cover_url,
        readMinutes: body.read_minutes,
        status: 'published',
        publishedAt,
        reviewStatus: waiting ? 'pending' : undefined,
        createdAt: body.updated_at,
        updatedAt: body.updated_at,
        homeGroup: this.homeGroup,
      }
    }
    log('publish existing ->', { id: existing.id, discoverGroup: this.discoverGroup })
    const updated = await client.update(existing.id, body as unknown as Record<string, unknown>)
    const attached = await client.documentAttachment(existing.id, this.discoverGroup, { attached: true })
    const waiting = Boolean(
      attached.pending_groups?.includes(this.discoverGroup) || updated.pending_groups?.includes(this.discoverGroup),
    )
    log('publish existing <-', { id: existing.id, waiting })
    return {
      ...existing,
      title: body.title,
      subtitle: body.subtitle,
      markdown: body.markdown,
      excerpt: body.excerpt,
      tags: body.tags,
      coverUrl: body.cover_url,
      readMinutes: body.read_minutes,
      status: 'published',
      publishedAt,
      reviewStatus: waiting ? 'pending' : undefined,
      updatedAt: body.updated_at,
    }
  }

  async unpublish(article: Article): Promise<Article> {
    const client = this.needClient()
    log('unpublish ->', { id: article.id, discoverGroup: this.discoverGroup })
    await client.documentAttachment(article.id, this.discoverGroup, { attached: false })
    const body: ArticleBody = {
      format: 'web10-ink-article',
      v: 1,
      title: article.title,
      subtitle: article.subtitle,
      markdown: article.markdown,
      excerpt: article.excerpt,
      tags: article.tags,
      cover_url: article.coverUrl,
      read_minutes: article.readMinutes,
      status: 'draft',
      published_at: article.publishedAt,
      updated_at: new Date().toISOString(),
      home_group: article.homeGroup || this.homeGroup,
    }
    await client.update(article.id, body as unknown as Record<string, unknown>)
    log('unpublish <-', { id: article.id })
    return { ...article, status: 'draft', updatedAt: body.updated_at }
  }

  async remove(article: Article): Promise<void> {
    const client = this.needClient()
    log('delete story ->', { id: article.id })
    await client.delete(article.id)
    log('delete story <-', { id: article.id })
  }
}
