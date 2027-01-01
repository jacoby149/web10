import type { V3Document } from 'web10-npm'
import type { Article, ArticleBody, AuthorFace, FeedTab, InkRoute, StoryFilter } from './types.ts'

// Underscores, not hyphens: the node's ref read fails to parse hyphenated names.
export const ARTICLES_SERVICE = 'web10_ink_articles'
export const INK_HOME_SLUG = 'web10-ink'
export const MAX_TAGS = 5
export const MAX_TAG_LEN = 24

export const SAFE_USER = /^[a-zA-Z0-9._@+-]{1,64}$/
export const SAFE_AUTHOR_KEY = /^[a-zA-Z0-9._@+-]+(?:\/users\/[a-zA-Z0-9._@+-]+)?$/
export const SAFE_TAG = /^[a-z0-9][a-z0-9-]{0,23}$/
export const SAFE_DOC_ID = /^[a-zA-Z0-9._-]{1,128}$/

export const FACE_PREPARE = {
  face: { bodyField: 'body', mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' },
}

export function discoverGroupFor(provider: string): string {
  return `${provider}/groups/web10/discover`
}

export function homeGroupFor(provider: string, username: string): string {
  return `${provider}/groups/users/${username}/${INK_HOME_SLUG}`
}

export function followersGroupFor(authorKey: unknown, provider: string): string | null {
  if (typeof authorKey !== 'string') return null
  const qualified = authorKey.match(/^([a-zA-Z0-9.-]{1,253})\/users\/([^/]+)$/)
  const host = qualified ? qualified[1]! : provider
  const username = qualified ? qualified[2]! : authorKey
  if (!SAFE_USER.test(username) || !/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/.test(host)) return null
  return `${host}/groups/users/${username}/followers`
}

export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password
      ? parsed.href
      : null
  } catch {
    return null
  }
}

export function normalizeTag(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^#/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_TAG_LEN)
  return cleaned && SAFE_TAG.test(cleaned) ? cleaned : null
}

export function normalizeTags(input: readonly string[] | string): string[] {
  const items = typeof input === 'string' ? input.split(/[,\s]+/) : input
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of items) {
    const tag = normalizeTag(raw)
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    out.push(tag)
    if (out.length >= MAX_TAGS) break
  }
  return out
}

export function countWords(markdown: string): number {
  const plain = stripMarkdown(markdown)
  if (!plain) return 0
  return plain.split(/\s+/).filter(Boolean).length
}

export function estimateReadMinutes(markdown: string): number {
  const words = countWords(markdown)
  if (words <= 0) return 1
  return Math.max(1, Math.round(words / 220))
}

export function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/[*_~>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function makeExcerpt(markdown: string, subtitle = '', maxLen = 220): string {
  const source = subtitle.trim() || stripMarkdown(markdown)
  if (source.length <= maxLen) return source
  const cut = source.slice(0, maxLen)
  const space = cut.lastIndexOf(' ')
  return `${(space > maxLen * 0.6 ? cut.slice(0, space) : cut).trim()}…`
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(ms))
}

export function authorInitials(name: string): string {
  const clean = name.trim()
  if (!clean) return '?'
  const parts = clean.split(/[\s._-]+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase()
  return clean.slice(0, 2).toUpperCase()
}

export function parseArticle(doc: V3Document, me: string): Article | null {
  const b = doc.body as Partial<ArticleBody> | null | undefined
  if (!b || b.format !== 'web10-ink-article') return null
  const title = typeof b.title === 'string' && b.title.trim() ? b.title.trim() : 'Untitled'
  const subtitle = typeof b.subtitle === 'string' ? b.subtitle.trim() : ''
  const markdown = typeof b.markdown === 'string' ? b.markdown : ''
  const tags = normalizeTags(Array.isArray(b.tags) ? b.tags.filter((t): t is string => typeof t === 'string') : [])
  const status = b.status === 'published' ? 'published' : 'draft'
  const readMinutes = typeof b.read_minutes === 'number' && Number.isFinite(b.read_minutes) && b.read_minutes >= 1
    ? Math.round(b.read_minutes)
    : estimateReadMinutes(markdown)
  const excerpt = typeof b.excerpt === 'string' && b.excerpt.trim()
    ? b.excerpt.trim()
    : makeExcerpt(markdown, subtitle)
  return {
    id: doc.doc_id,
    author: doc.author_key,
    mine: Boolean(me) && doc.author_key === me,
    title,
    subtitle,
    markdown,
    excerpt,
    tags,
    coverUrl: safeHttpUrl(b.cover_url),
    readMinutes,
    status,
    publishedAt: typeof b.published_at === 'string' ? b.published_at : null,
    createdAt: doc.created_at,
    updatedAt: typeof b.updated_at === 'string' ? b.updated_at : doc.updated_at,
    homeGroup: typeof b.home_group === 'string' ? b.home_group : '',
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

function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

export function buildFeedQuery(options: { authors?: readonly string[]; tag?: string | null; limit?: number } = {}): string {
  const clauses: string[] = [
    `JSONExtractString(body, 'format') = 'web10-ink-article'`,
    `JSONExtractString(body, 'status') = 'published'`,
  ]
  if (options.authors) {
    const valid = options.authors.filter((a) => SAFE_AUTHOR_KEY.test(a))
    if (!valid.length) throw new Error('No valid authors')
    clauses.push(`author_key IN (${valid.map(sqlLiteral).join(', ')})`)
  }
  if (options.tag) {
    const tag = normalizeTag(options.tag)
    if (tag) clauses.push(`has(JSONExtract(body, 'tags', 'Array(String)'), ${sqlLiteral(tag)})`)
  }
  const limit = Math.min(Math.max(Math.round(options.limit ?? 50), 1), 100)
  return `SELECT doc_id AS doc_id, author_key AS author_key, body AS body, created_at AS created_at, updated_at AS updated_at
FROM ${ARTICLES_SERVICE}
WHERE ${clauses.join(' AND ')}
ORDER BY updated_at DESC, created_at DESC, doc_id DESC
LIMIT ${limit}`
}

export function buildAuthorQuery(authorKey: string, limit = 50): string {
  if (!SAFE_AUTHOR_KEY.test(authorKey)) throw new Error(`Invalid author key: ${authorKey}`)
  return buildFeedQuery({ authors: [authorKey], limit })
}

export function buildStoryQuery(docId: string): string {
  if (!SAFE_DOC_ID.test(docId)) throw new Error(`Invalid story id: ${docId}`)
  return `SELECT doc_id AS doc_id, author_key AS author_key, body AS body, created_at AS created_at, updated_at AS updated_at
FROM ${ARTICLES_SERVICE}
WHERE doc_id = ${sqlLiteral(docId)} AND JSONExtractString(body, 'format') = 'web10-ink-article' AND JSONExtractString(body, 'status') = 'published'
LIMIT 1`
}

export function buildFaceQuery(authors: readonly string[]): string {
  const valid = authors.filter((a) => SAFE_AUTHOR_KEY.test(a))
  if (!valid.length) throw new Error('No valid authors')
  return `SELECT author_key AS author_key, body AS body FROM profile
WHERE author_key IN (${valid.map(sqlLiteral).join(', ')})
QUALIFY row_number() OVER (PARTITION BY author_key ORDER BY created_at DESC) = 1`
}

export function extractAuthorFaces(rows: ReadonlyArray<Record<string, unknown>>, requested: readonly string[]): Map<string, AuthorFace> {
  const faces = new Map<string, AuthorFace>()
  for (const author of requested) {
    faces.set(author, { author, displayName: author, avatarUrl: null, bio: null })
  }
  for (const row of rows) {
    const author = typeof row.author_key === 'string' ? row.author_key : ''
    if (!author) continue
    let body: Record<string, unknown> = {}
    if (row.body && typeof row.body === 'object' && !Array.isArray(row.body)) {
      body = row.body as Record<string, unknown>
    } else if (typeof row.body === 'string') {
      try {
        const parsed = JSON.parse(row.body)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>
      } catch {
        body = {}
      }
    }
    const displayName = typeof body.display_name === 'string' && body.display_name.trim()
      ? body.display_name.trim()
      : author
    const bio = typeof body.bio === 'string' && body.bio.trim() ? body.bio.trim() : null
    const avatarUrl = safeHttpUrl(row.avatar_url)
    faces.set(author, { author, displayName, avatarUrl, bio })
  }
  return faces
}

export function filterArticlesLocally(articles: readonly Article[], q: string, tag: string | null): Article[] {
  const needle = q.trim().toLowerCase()
  const normTag = tag ? normalizeTag(tag) : null
  return articles.filter((a) => {
    if (normTag && !a.tags.includes(normTag)) return false
    if (!needle) return true
    return (
      a.title.toLowerCase().includes(needle) ||
      a.subtitle.toLowerCase().includes(needle) ||
      a.excerpt.toLowerCase().includes(needle) ||
      a.author.toLowerCase().includes(needle) ||
      a.tags.some((t) => t.includes(needle))
    )
  })
}

export function collectTopTags(articles: readonly Article[], limit = 12): string[] {
  const counts = new Map<string, number>()
  for (const a of articles) {
    for (const tag of a.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag)
}

export function parseRoute(search: string): InkRoute {
  const params = new URLSearchParams(search)
  const write = params.get('write')
  if (write !== null) {
    const id = write && write !== 'new' && SAFE_DOC_ID.test(write) ? write : null
    return { view: 'write', id }
  }
  const story = params.get('story')
  if (story && SAFE_DOC_ID.test(story)) {
    const author = params.get('by')
    return { view: 'story', id: story, author: author && SAFE_AUTHOR_KEY.test(author) ? author : null }
  }
  const username = params.get('u')
  if (username && SAFE_AUTHOR_KEY.test(username)) {
    return { view: 'author', username }
  }
  const rawTab = params.get('tab')
  const tab: FeedTab = rawTab === 'following' || rawTab === 'stories' || rawTab === 'moderation' ? rawTab : 'discover'
  const rawStatus = params.get('status')
  const status: StoryFilter = rawStatus === 'draft' || rawStatus === 'published' ? rawStatus : 'all'
  const tag = params.get('tag') ? normalizeTag(params.get('tag')!) : null
  const q = (params.get('q') ?? '').trim().slice(0, 120)
  return { view: 'feed', tab, tag, q, status }
}

export function routeSearch(route: InkRoute): string {
  const params = new URLSearchParams()
  if (route.view === 'write') {
    params.set('write', route.id ?? 'new')
  } else if (route.view === 'story') {
    params.set('story', route.id)
    if (route.author) params.set('by', route.author)
  } else if (route.view === 'author') {
    params.set('u', route.username)
  } else {
    if (route.tab !== 'discover') params.set('tab', route.tab)
    if (route.tab === 'stories' && route.status !== 'all') params.set('status', route.status)
    if (route.tag) params.set('tag', route.tag)
    if (route.q) params.set('q', route.q)
  }
  const s = params.toString()
  return s ? `?${s}` : ''
}

export function socialComposeUrl(socialOrigin: string, storyUrl: string): string {
  const base = socialOrigin.replace(/\/$/, '')
  return `${base}/feed?compose=1&url=${encodeURIComponent(storyUrl)}`
}
