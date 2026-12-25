import { useSyncExternalStore } from 'react'

export type View = 'mine' | 'shared' | 'recent' | 'starred' | 'trash' | 'studio'
export type Sort = 'recent' | 'name' | 'size'

/** Everything the address bar holds, so refresh, Back and links all work. */
export interface Route {
  view: View
  folder: string | null
  q: string
  app: string
  sort: Sort
  layout: 'grid' | 'list'
  file: string | null
  version: string | null
  panel: 'history' | 'share' | null
}

const views: View[] = ['mine', 'shared', 'recent', 'starred', 'trash', 'studio']
const pick = <T extends string>(value: string | null, from: readonly T[], fallback: T): T =>
  from.includes(value as T) ? (value as T) : fallback

export function parseRoute(search: string): Route {
  const p = new URLSearchParams(search)
  const panel = p.get('panel')
  return {
    view: pick(p.get('view'), views, 'mine'),
    folder: p.get('folder'),
    q: p.get('q') ?? '',
    app: p.get('type') ?? '',
    sort: pick(p.get('sort'), ['recent', 'name', 'size'] as const, 'recent'),
    layout: pick(p.get('layout'), ['grid', 'list'] as const, 'grid'),
    file: p.get('file'),
    version: p.get('version'),
    panel: panel === 'history' || panel === 'share' ? panel : null,
  }
}

export function routeUrl(route: Route): string {
  const p = new URLSearchParams()
  if (route.view !== 'mine') p.set('view', route.view)
  if (route.folder) p.set('folder', route.folder)
  if (route.q) p.set('q', route.q)
  if (route.app) p.set('type', route.app)
  if (route.sort !== 'recent') p.set('sort', route.sort)
  if (route.layout !== 'grid') p.set('layout', route.layout)
  if (route.file) p.set('file', route.file)
  if (route.version) p.set('version', route.version)
  if (route.panel) p.set('panel', route.panel)
  const text = p.toString()
  return text ? `?${text}` : location.pathname
}

const changed = new Set<() => void>()
/** Asked before leaving the open file; return false to stay. */
let guard: (() => boolean) | null = null
export const setLeaveGuard = (next: typeof guard) => { guard = next }

const leavesFile = (from: Route, to: Route) => !!from.file && (from.file !== to.file || from.version !== to.version)
let current = location.search

export function go(change: Partial<Route>, replace = false) {
  const from = parseRoute(current)
  const to = { ...from, ...change }
  if (leavesFile(from, to) && guard && !guard()) return
  history[replace ? 'replaceState' : 'pushState'](null, '', routeUrl(to))
  current = location.search
  changed.forEach((f) => f())
}

window.addEventListener('popstate', () => {
  const from = parseRoute(current)
  if (leavesFile(from, parseRoute(location.search)) && guard && !guard()) {
    history.pushState(null, '', routeUrl(from))
    return
  }
  current = location.search
  changed.forEach((f) => f())
})

export function useRoute(): Route {
  const search = useSyncExternalStore((f) => { changed.add(f); return () => changed.delete(f) }, () => current)
  return parseRoute(search)
}
