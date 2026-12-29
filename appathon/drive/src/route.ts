import { useSyncExternalStore } from 'react'

export type View = 'mine' | 'shared' | 'recent' | 'starred' | 'trash' | 'studio'
export type Sort = 'recent' | 'name' | 'size'

const APP_TO_SLUG: Record<string, string> = {
  docs: 'docs',
  sheets: 'sheets',
  slides: 'slides',
  note: 'notes',
  board: 'boards',
  pdf: 'pdf',
  vector: 'vector',
  cad: 'cad',
  film: 'video',
  file: 'files',
}

const SLUG_TO_APP: Record<string, string> = {
  docs: 'docs', doc: 'docs',
  sheets: 'sheets', sheet: 'sheets',
  slides: 'slides', slide: 'slides',
  notes: 'note', note: 'note',
  boards: 'board', board: 'board',
  pdf: 'pdf', pdfs: 'pdf',
  vector: 'vector', vectors: 'vector',
  cad: 'cad',
  video: 'film', film: 'film',
  files: 'file', file: 'file',
}

export const appSlug = (app: string): string => APP_TO_SLUG[app] ?? 'files'
export const appFromSlug = (slug: string): string | null => SLUG_TO_APP[slug.toLowerCase()] ?? null
export const filePath = (app: string, id: string): string => `/${appSlug(app)}/${encodeURIComponent(id)}`
export const fileUrl = (app: string, id: string): string => `${location.origin}${filePath(app, id)}`

/** Everything the address bar holds, so refresh, Back and links all work. */
export interface Route {
  view: View
  folder: string | null
  q: string
  app: string
  sort: Sort
  layout: 'grid' | 'list'
  file: string | null
  /** App category decoded from a path like `/docs/<id>` (null for legacy `/?file=<id>`). */
  category: string | null
  version: string | null
  panel: 'history' | 'share' | 'artcraft' | null
  download: 'pdf' | null
}

const views: View[] = ['mine', 'shared', 'recent', 'starred', 'trash', 'studio']
const pick = <T extends string>(value: string | null, from: readonly T[], fallback: T): T =>
  from.includes(value as T) ? (value as T) : fallback

const safeDecode = (segment: string): string => {
  try { return decodeURIComponent(segment) } catch { return segment }
}

export function parseRoute(search: string, pathname = ''): Route {
  const p = new URLSearchParams(search)
  const panel = p.get('panel')
  const cleanPath = pathname.replace(/^\/drive(?=\/|$)/, '')
  const parts = cleanPath.split('/').filter(Boolean)

  let pathFile: string | null = null
  let category: string | null = null
  let pathApp = ''
  if (parts.length === 2) {
    const matched = appFromSlug(parts[0]!)
    if (matched) {
      category = matched
      pathFile = safeDecode(parts[1]!)
    }
  } else if (parts.length === 1) {
    const matched = appFromSlug(parts[0]!)
    if (matched) pathApp = matched
  }

  const file = pathFile ?? p.get('file')
  return {
    view: pick(p.get('view'), views, 'mine'),
    folder: p.get('folder'),
    q: p.get('q') ?? '',
    app: p.get('type') ?? pathApp,
    sort: pick(p.get('sort'), ['recent', 'name', 'size'] as const, 'recent'),
    layout: pick(p.get('layout'), ['grid', 'list'] as const, 'grid'),
    file,
    category: pathFile ? category : null,
    version: p.get('version'),
    panel: panel === 'history' || panel === 'share' || panel === 'artcraft' ? panel : null,
    download: p.get('download') === 'pdf' ? 'pdf' : null,
  }
}

export function routeUrl(route: Route): string {
  const p = new URLSearchParams()
  const usePath = !!(route.file && route.category)
  if (!usePath) {
    if (route.view !== 'mine') p.set('view', route.view)
    if (route.folder) p.set('folder', route.folder)
    if (route.q) p.set('q', route.q)
    if (route.app) p.set('type', route.app)
    if (route.sort !== 'recent') p.set('sort', route.sort)
    if (route.layout !== 'grid') p.set('layout', route.layout)
    if (route.file) p.set('file', route.file)
  }
  if (route.version) p.set('version', route.version)
  if (route.panel) p.set('panel', route.panel)
  if (route.download) p.set('download', route.download)
  const text = p.toString()
  if (usePath) {
    const path = filePath(route.category!, route.file!)
    return text ? `${path}?${text}` : path
  }
  const base = location.pathname.startsWith('/drive') ? location.pathname : '/drive/'
  return text ? (route.file ? `?${text}` : `${base}?${text}`) : base
}

const changed = new Set<() => void>()
/** Asked before leaving the open file; return false to stay. */
let guard: (() => boolean) | null = null
export const setLeaveGuard = (next: typeof guard) => { guard = next }

const leavesFile = (from: Route, to: Route) => !!from.file && (from.file !== to.file || from.version !== to.version)
let current = `${location.pathname}${location.search}`

export function go(change: Partial<Route>, replace = false) {
  const from = parseRoute(location.search, location.pathname)
  const nextFile = change.file !== undefined ? change.file : from.file
  const nextCategory = change.category !== undefined
    ? change.category
    : change.file === null ? null : from.category
  const to: Route = {
    ...from,
    ...change,
    file: nextFile,
    category: nextFile ? nextCategory : null,
    ...(change.file === null ? { download: null } : {}),
  }
  if (leavesFile(from, to) && guard && !guard()) return
  const nextUrl = routeUrl(to)
  history[replace ? 'replaceState' : 'pushState'](null, '', nextUrl)
  current = `${location.pathname}${location.search}`
  changed.forEach((f) => f())
}

window.addEventListener('popstate', () => {
  const from = parseRoute(current.slice(current.indexOf('?') === -1 ? current.length : current.indexOf('?')), current.split('?')[0]!)
  const to = parseRoute(location.search, location.pathname)
  if (leavesFile(from, to) && guard && !guard()) {
    history.pushState(null, '', routeUrl(from))
    return
  }
  current = `${location.pathname}${location.search}`
  changed.forEach((f) => f())
})

export function useRoute(): Route {
  const snap = useSyncExternalStore((f) => { changed.add(f); return () => changed.delete(f) }, () => current)
  const q = snap.indexOf('?')
  return parseRoute(q === -1 ? '' : snap.slice(q), q === -1 ? snap : snap.slice(0, q))
}
