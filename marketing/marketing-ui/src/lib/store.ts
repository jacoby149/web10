import { catalogIconFor } from './catalogBrand'
import { AUTH_ORIGIN, SOCIAL_ORIGIN } from './origins'

export const TOPICS = [
  { slug: 'social', name: 'Social', tile: 'bg-store-social text-store-light' },
  { slug: 'work', name: 'Work', tile: 'bg-store-work text-store-dark' },
  { slug: 'writing', name: 'Writing', tile: 'bg-store-writing text-store-dark' },
  { slug: 'learning', name: 'Learning', tile: 'bg-store-learning text-store-light' },
  { slug: 'art', name: 'Art', tile: 'bg-store-art text-store-light' },
  { slug: 'games', name: 'Games', tile: 'bg-store-games text-store-light' },
] as const

export type TopicSlug = (typeof TOPICS)[number]['slug']
export const topicFor = (slug?: string) => TOPICS.find((topic) => topic.slug === slug)

// An app's tags come from `categories` in its own manifest. These map onto
// shelves; any other tag still works as a filter.
const TAG_TOPICS: Record<string, TopicSlug> = {
  social: 'social', chat: 'social', communication: 'social',
  work: 'work', office: 'work', productivity: 'work', business: 'work', finance: 'work', files: 'work', utilities: 'work',
  writing: 'writing', blog: 'writing', news: 'writing', magazines: 'writing',
  learning: 'learning', education: 'learning', kids: 'learning',
  art: 'art', drawing: 'art', photo: 'art', design: 'art',
  game: 'games', games: 'games',
}

const MAX_TAGS = 5

export function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const tags = value
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-'))
    .filter((tag) => /^[a-z0-9][a-z0-9-]{0,29}$/.test(tag))
  return [...new Set(tags)].slice(0, MAX_TAGS)
}

export function topicOf(tags: string[]): TopicSlug | undefined {
  for (const tag of tags) if (Object.hasOwn(TAG_TOPICS, tag)) return TAG_TOPICS[tag]
}

interface FirstParty {
  blurb: string
  /** Used until the deployed app's manifest carries `categories`. */
  tags: string[]
  name?: string
  art?: string
}

const game = (blurb: string, tag: string, art?: string): FirstParty => ({ blurb, tags: ['games', tag], art })

const FIRST_PARTY: Record<string, FirstParty> = {
  'drive/drive/': { name: 'web10 Drive', blurb: 'Docs, sheets and files in one place', tags: ['productivity', 'office', 'files'], art: '/store/drive.webp' },
  'ink/ink/': { name: 'web10 Ink', blurb: 'Write a blog people want to read', tags: ['writing', 'blog'], art: '/store/ink.webp' },
  'learning/': { name: 'web10 Learning', blurb: 'Math and reading, one small step at a time', tags: ['education', 'math', 'reading'] },
  'games/games/web10-worlds/': game('Build an endless world with friends', 'building', '/store/worlds.webp'),
  'games/games/web10-paintball/': game('Splat your friends across eight maps', 'action', '/store/paintball.webp'),
  'games/games/web10-quest/': game('Eight dungeons, one very small hero', 'adventure', '/store/quest.webp'),
  'games/games/diggity-run/': game('Run through a real audiobook', 'books'),
  'games/games/stack/': game('One tap. How high?', 'arcade'),
  'games/games/tetris/': game('On a pocket-sized green screen', 'puzzle'),
  'games/games/bubble-shooter/': game('Aim, pop, drop the lot', 'arcade'),
  'games/games/2048/': game('Slide, merge, repeat', 'puzzle'),
  'games/games/sky-flap/': game('Flap through painted skies', 'arcade'),
  'games/games/snake/': game('Classic pixel snake', 'arcade'),
  'games/games/minesweeper/': game('The way you remember it', 'puzzle'),
  'games/games/web10-blocks/': game('Jewel blocks on an 8×8 board', 'puzzle'),
  'games/games/brick-breaker/': game('Three walls of metal. One ball.', 'arcade'),
  'games/games/spider/': game('Eight runs to clear', 'cards'),
  'games/games/solitaire/': game('The classic, dealt fresh', 'cards'),
  'games/games/logic-grid/': game('Clues in, answer out', 'puzzle'),
  'games/games/math-run/': game('Run across the times tables', 'math'),
  'games/art/fractal-maker/': { blurb: 'Zoom in forever', tags: ['art', 'math'], art: '/store/fractal.webp' },
  'games/art/painter-studio/': { blurb: 'A sheet of paper and a tray of paint', tags: ['art', 'drawing'] },
  'games/art/voxel-painter/': { blurb: 'Paint in little cubes', tags: ['art', 'drawing', '3d'] },
  'games/art/art-toys/': { blurb: 'Draw once, mirrored twelve ways', tags: ['art', 'drawing'] },
  'games/': { name: 'web10 Games', blurb: 'Every web10 game and art tool', tags: ['games', 'art'] },
}

export const FEATURED = ['ink/ink/', 'drive/drive/', 'games/games/web10-worlds/'] as const
export const PLAY_SHELF = [
  'games/games/web10-worlds/', 'games/games/diggity-run/', 'games/games/stack/', 'games/art/painter-studio/', 'games/games/tetris/',
  'games/games/web10-quest/', 'games/art/fractal-maker/', 'games/art/voxel-painter/', 'games/games/bubble-shooter/',
  // Stands in when one of the above isn't approved on this node.
  'games/games/2048/',
]
export const PLAY_LIMIT = 9

/** `games/games/stack/` for `https://games.web10.app/games/stack/`; first-party hosts only. */
export function firstPartyKey(url: string): string | undefined {
  try {
    const { protocol, hostname, pathname } = new URL(url)
    const app = protocol === 'https:' && hostname.match(/^([a-z]+)\.(?:dev\.)?web10\.app$/)?.[1]
    return app ? `${app}${pathname.endsWith('/') ? pathname : `${pathname}/`}` : undefined
  } catch {
    return undefined
  }
}

export interface StoreApp {
  id: string
  key?: string
  name: string
  description: string
  icon?: string
  art?: string
  tags: string[]
  topic?: TopicSlug
  users: number
}

interface RegisteredApp {
  url: string
  name?: string
  description?: string
  icon_url?: string
  users_30d?: number
}

export function nodeApi(): string {
  if (typeof window !== 'undefined') {
    const override = new URLSearchParams(window.location.search).get('api')
    if (override) return override
    const host = window.location.hostname
    if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) return 'http://api.localhost'
  }
  return import.meta.env?.VITE_API_URL || 'https://api.web10.app'
}

/** Keep `?api=` (isolated test stacks) while moving between store pages. */
export function storePath(path: string, params: Record<string, string | undefined> = {}): string {
  const query = new URLSearchParams()
  const api = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('api')
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value)
  if (api) query.set('api', api)
  return query.size ? `${path}?${query}` : path
}

export const appPath = (id: string) => storePath(`/app-store/app/${encodeURIComponent(id)}`)

export function manifestIcon(appUrl: string, manifest: any): string | undefined {
  const icons: { src?: string; sizes?: string; type?: string }[] = Array.isArray(manifest?.icons) ? manifest.icons : []
  const icon = icons.find((item) => item.type === 'image/svg+xml')
    ?? icons.find((item) => item.sizes?.includes('512'))
    ?? icons.find((item) => item.sizes?.includes('192'))
    ?? icons[0]
  if (!icon?.src) return undefined
  try {
    const url = new URL(icon.src, appUrl.endsWith('/') ? appUrl : `${appUrl}/`)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
  } catch {
    return undefined
  }
}

const sameApp = (a: string, b: string) => {
  try {
    return new URL(a).href === new URL(b).href
  } catch {
    return false
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export function toStoreApp(app: RegisteredApp, manifest?: any): StoreApp {
  const users = app.users_30d ?? 0
  if (sameApp(app.url, SOCIAL_ORIGIN)) return { ...SOCIAL, id: app.url, users }
  if (sameApp(app.url, AUTH_ORIGIN)) return { ...HUB, id: app.url, users }
  const key = firstPartyKey(app.url)
  const own = key && Object.hasOwn(FIRST_PARTY, key) ? FIRST_PARTY[key] : undefined
  const declared = normalizeTags(manifest?.categories)
  const tags = declared.length ? declared : own?.tags ?? []
  let host = app.url
  try { host = new URL(app.url).hostname } catch { /* keep the raw value */ }
  return {
    id: app.url,
    key: own && key,
    name: own?.name || text(manifest?.short_name) || text(manifest?.name) || app.name || host,
    description: own?.blurb || text(manifest?.description) || app.description || '',
    icon: catalogIconFor(app.url) || manifestIcon(app.url, manifest) || app.icon_url || undefined,
    art: own?.art,
    tags,
    topic: topicOf(tags),
    users,
  }
}

export const SOCIAL: StoreApp = {
  id: SOCIAL_ORIGIN,
  key: 'social/',
  name: 'web10 social',
  description: 'Posts, video, music and messages with your people',
  icon: catalogIconFor(SOCIAL_ORIGIN),
  art: '/brand/social-conversation-pair.png',
  tags: ['social', 'video', 'music'],
  topic: 'social',
  users: 0,
}

export const HUB: StoreApp = {
  id: AUTH_ORIGIN,
  key: 'auth/',
  name: 'web10 hub',
  description: 'Your account and what each app can do',
  icon: catalogIconFor(AUTH_ORIGIN),
  tags: ['productivity', 'account'],
  topic: 'work',
  users: 0,
}

// Not apps a visitor can use: the node's own pages, renamed apps whose old
// address redirects, and local development hosts.
function listed(url: string): boolean {
  try {
    const { hostname, pathname } = new URL(url)
    if (hostname.endsWith('.localhost') || hostname === 'localhost') return false
    if (/^(?:www\.|api\.)?(?:dev\.)?web10\.app$/.test(hostname) && pathname === '/') return false
    return firstPartyKey(url) !== 'games/games/dreamcast-rpg/'
  } catch {
    return false
  }
}

async function registeredApps(api: string): Promise<RegisteredApp[]> {
  const all: RegisteredApp[] = []
  for (;;) {
    const response = await fetch(`${api}/v3/apps/list`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 100, offset: all.length }),
    })
    if (!response.ok) throw new Error(`App list failed: ${response.status}`)
    const data = await response.json()
    const page: RegisteredApp[] = Array.isArray(data?.apps) ? data.apps : []
    all.push(...page)
    if (!page.length || all.length >= (Number(data.total) || 0)) return all
  }
}

const MANIFEST_WORKERS = 6

/** Every approved app. `onUpdate` runs with stored details first, then as each manifest arrives. */
export async function loadStore(onUpdate: (apps: StoreApp[]) => void, isLive: () => boolean): Promise<void> {
  const api = nodeApi()
  console.log('[store] loading apps', { api })
  const registered = (await registeredApps(api)).filter((app) => app?.url && listed(app.url))
  if (!isLive()) return
  const apps = registered.map((app) => toStoreApp(app))
  const publish = () => {
    const result = [...apps]
    for (const own of [HUB, SOCIAL]) if (!result.some((app) => app.name === own.name)) result.unshift(own)
    onUpdate(result)
  }
  publish()
  console.log('[store] apps loaded', { count: apps.length })

  let next = 0
  await Promise.all(Array.from({ length: Math.min(MANIFEST_WORKERS, apps.length) }, async () => {
    while (next < apps.length && isLive()) {
      const index = next++
      const app = registered[index]
      try {
        const response = await fetch(`${api}/pwa_listing?url=${encodeURIComponent(app.url)}`)
        if (!response.ok) continue
        apps[index] = toStoreApp(app, await response.json())
        if (isLive()) publish()
      } catch {
        console.log('[store] manifest unavailable', { url: app.url })
      }
    }
  }))
}

function matches(app: StoreApp, query: string): boolean {
  const words = query.toLowerCase().replaceAll('#', '').split(/\s+/).filter(Boolean)
  const haystack = [app.name, app.description, app.topic ?? '', ...app.tags].join(' ').toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/** Every match, with name matches ahead of description and tag matches. */
export function searchApps(apps: StoreApp[], query: string): StoreApp[] {
  const term = query.trim().toLowerCase().replace(/^#/, '')
  const named = (app: StoreApp) => Number(app.name.toLowerCase().includes(term))
  return apps.filter((app) => matches(app, query)).sort((a, b) => named(b) - named(a) || b.users - a.users)
}
