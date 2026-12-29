import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import '@testing-library/jest-dom'
import App from '../App'
import { firstPartyKey, normalizeTags, toStoreApp } from '../lib/store'

vi.mock('../lib/analytics', () => ({ trackFunnel: vi.fn() }))

const GAMES = 'https://games.web10.app/games'
const registered = (url: string, extra = {}) => ({ url, name: '', description: '', icon_url: '', users_30d: 0, ...extra })
const LIVE = [
  registered('https://auth.web10.app/', { users_30d: 10 }),
  registered('https://social.web10.app/', { users_30d: 2 }),
  registered('https://drive.web10.app/drive/', { users_30d: 4 }),
  registered('https://ink.web10.app/ink/'),
  registered(`${GAMES}/web10-worlds/`, { name: 'Web10 Worlds' }),
  registered(`${GAMES}/tetris/`, { name: 'Tetris' }),
  registered(`${GAMES}/dreamcast-rpg/`, { name: 'DreamCast RPG' }),
  registered('https://recipes.example/', { name: 'Recipe Box', description: 'Save what you cook' }),
  registered('http://dev-only.localhost/', { name: 'Local' }),
]

function node(apps: unknown[], manifests: Record<string, unknown> = {}) {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname === '/v3/apps/list') {
      const { limit, offset } = JSON.parse(String(init?.body))
      return { ok: true, json: async () => ({ apps: apps.slice(offset, offset + limit), total: apps.length }) }
    }
    if (url.pathname === '/pwa_listing') {
      const manifest = manifests[url.searchParams.get('url')!]
      return { ok: Boolean(manifest), json: async () => manifest }
    }
    return { ok: true, json: async () => ({}) }
  })
  vi.stubGlobal('fetch', mock)
  return mock
}

const open = (route = '/') => render(<MemoryRouter initialEntries={[route]}><App /></MemoryRouter>)
const names = (region: HTMLElement) => within(region).queryAllByTestId('store-app').map((link) => link.textContent)

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('store home page', () => {
  it('leads with Social, then Ink, Drive and Worlds', async () => {
    node(LIVE)
    open()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('web10 social')
    const picks = await screen.findByRole('group', { name: 'Choose a featured app' })
    expect(within(picks).getAllByRole('button').map((button) => button.textContent)).toEqual(
      ['web10 social', 'web10 Ink', 'web10 Drive', 'Web10 Worlds'])
    fireEvent.click(within(picks).getByRole('button', { name: /Worlds/ }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Web10 Worlds')
    expect(screen.getByTestId('featured-open')).toHaveAttribute('href', `${GAMES}/web10-worlds/`)
    expect(screen.getByTestId('featured-open')).toHaveTextContent('Play now')
  })

  it('opens Social in the same tab', () => {
    node([])
    open()
    expect(screen.getByTestId('featured-open')).not.toHaveAttribute('target')
  })

  it('restores the featured app from the URL', async () => {
    node(LIVE)
    open('/?featured=drive%2Fdrive%2F')
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('web10 Drive'))
  })

  it('shows only apps this node approved', async () => {
    node([registered('https://ink.web10.app/ink/')])
    open()
    const shelf = await screen.findByRole('region', { name: 'Get something done' })
    expect(names(shelf)).toHaveLength(1)
    expect(screen.queryByText('Web10 Worlds')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Play and make' })).not.toBeInTheDocument()
  })

  it('lists other approved apps, without local hosts or renamed copies', async () => {
    node(LIVE)
    open()
    const more = await screen.findByRole('region', { name: 'More apps' })
    expect(within(more).getByText('Recipe Box')).toBeInTheDocument()
    expect(names(more)).toHaveLength(1)
    expect(screen.queryByText('DreamCast RPG')).not.toBeInTheDocument()
  })

  it('searches every app, past the first page of results', async () => {
    const many = Array.from({ length: 120 }, (_, index) => registered(`https://app${index}.example/`, { name: `Sample ${index}` }))
    const fetchMock = node([...many, registered('https://games.web10.app/art/painter-studio/', { name: 'Painter' })])
    open('/?q=painter')
    const results = await screen.findByRole('region', { name: 'Search results' })
    await waitFor(() => expect(names(results)).toHaveLength(1))
    expect(within(results).getByRole('link')).toHaveTextContent('A sheet of paper and a tray of paint')
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/v3/apps/list'))).toHaveLength(2)
  })

  it('finds apps by tag and says when nothing matches', async () => {
    node(LIVE)
    open()
    const box = screen.getByRole('searchbox', { name: 'Search apps' })
    fireEvent.change(box, { target: { value: '#puzzle' } })
    const results = await screen.findByRole('region', { name: 'Search results' })
    await waitFor(() => expect(within(results).getByRole('link')).toHaveTextContent('Tetris'))
    fireEvent.change(box, { target: { value: 'zzz' } })
    expect(within(results).getByText('No apps match “zzz”.')).toBeInTheDocument()
  })

  it('offers a retry when the list fails, and still shows Social', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    open()
    const alert = await screen.findByRole('alert')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('web10 social')
    node(LIVE)
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('region', { name: 'Play and make' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the live network statistics band above the Revolution callout', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname === '/v3/stats') {
        return { ok: true, json: async () => ({ users: 602, app_count: 25, app_visits: 1621, storage: 35611040679 }) }
      }
      if (url.pathname === '/v3/apps/list') {
        return { ok: true, json: async () => ({ apps: [], total: 0 }) }
      }
      return { ok: false, json: async () => ({}) }
    }))
    open()
    const stats = await screen.findByRole('region', { name: 'Network statistics' })
    await waitFor(() => {
      expect(stats).toHaveAttribute('aria-busy', 'false')
      expect(within(stats).getByText('602')).toBeInTheDocument()
      expect(within(stats).getByText('25')).toBeInTheDocument()
      expect(within(stats).getByText('1.6K')).toBeInTheDocument()
      expect(within(stats).getByText('33')).toBeInTheDocument()
    })
  })

  it('labels the Revolution link Read Why and scrolls to the top on route change', async () => {
    const scrollTo = vi.fn()
    vi.stubGlobal('scrollTo', scrollTo)
    node(LIVE)
    open()
    scrollTo.mockClear()
    const link = screen.getByRole('link', { name: 'Read Why', exact: true })
    expect(link).toHaveAttribute('href', '/revolution')
    fireEvent.click(link)
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('The web10 Revolution')
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
  })

  it('sends the old store address home and keeps its query', async () => {
    node(LIVE)
    open('/app-store?q=tetris')
    expect(await screen.findByRole('searchbox', { name: 'Search apps' })).toHaveValue('tetris')
  })
})

describe('topic pages', () => {
  it('files an app by the categories in its own manifest', async () => {
    node(LIVE, { 'https://recipes.example/': { short_name: 'Recipes', categories: ['Productivity', 'food'], icons: [{ src: 'icon.svg', type: 'image/svg+xml' }] } })
    open('/app-store/topic/work')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Work')
    expect(await screen.findByText('Recipes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: '#food' }))
    expect(names(screen.getByRole('main'))).toHaveLength(1)
    const crumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
    expect(crumbs.getByRole('link', { name: 'Work' })).toHaveAttribute('href', '/app-store/topic/work')
    expect(crumbs.getByText('#food')).toHaveAttribute('aria-current', 'page')
  })

  it('handles an unknown topic', () => {
    node([])
    open('/app-store/topic/nope')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('There’s no topic here.')
  })
})

describe('listing data', () => {
  it('cleans tags and limits how many an app can claim', () => {
    expect(normalizeTags(['#Game', 'game', 'Board Games', '<b>', 7, 'a', 'b', 'c', 'd'])).toEqual(['game', 'board-games', 'a', 'b', 'c'])
    expect(normalizeTags('game')).toEqual([])
  })

  it('gives first-party art only to first-party hosts', () => {
    expect(firstPartyKey(`${GAMES}/stack/`)).toBe('games/games/stack/')
    expect(firstPartyKey('https://games.dev.web10.app/games/stack')).toBe('games/games/stack/')
    expect(firstPartyKey('https://games.web10.app.evil.example/games/stack/')).toBeUndefined()
    expect(firstPartyKey('http://games.web10.app/games/stack/')).toBeUndefined()
  })

  it('prefers a scalable manifest icon and ignores unsafe ones', () => {
    const icons = [{ src: 'icon-192.png', sizes: '192x192' }, { src: 'icon.svg', type: 'image/svg+xml' }]
    expect(toStoreApp(registered('https://a.example/x/'), { icons }).icon).toBe('https://a.example/x/icon.svg')
    expect(toStoreApp(registered('https://a.example/'), { icons: [{ src: 'javascript:alert(1)' }] }).icon).toBeUndefined()
  })
})
