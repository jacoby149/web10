import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerStoreApp } from './register'

function mockPage({ href, hostname, title = 'Stack · web10 games', description = 'One-tap tower.', icon = 'icon.svg', apiMeta, manifestHref }: {
  href: string
  hostname: string
  title?: string
  description?: string
  icon?: string
  apiMeta?: string
  manifestHref?: string
}) {
  vi.stubGlobal('window', { location: { href, hostname } })
  vi.stubGlobal('document', {
    title,
    baseURI: href,
    querySelector(selector: string) {
      if (selector === 'meta[name="web10-api"]') return apiMeta ? { content: apiMeta } : null
      if (selector === 'meta[name="description"]') return { content: description }
      if (selector === 'link[rel="icon"]') return { getAttribute: () => icon }
      if (selector === 'link[rel="manifest"]') return manifestHref ? { getAttribute: () => manifestHref } : null
      return null
    },
  })
}

describe('App Store registration', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('skips localhost and non-web10 hosts', () => {
    const fetchSpy = vi.fn(() => Promise.resolve({ status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    for (const host of ['127.0.0.1', 'localhost', 'games.localhost', 'example.com']) {
      mockPage({ href: `http://${host}/games/stack/`, hostname: host })
      registerStoreApp()
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('registers canonical public metadata on games.web10.app', () => {
    const fetchSpy = vi.fn(() => Promise.resolve({ status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    mockPage({ href: 'https://games.web10.app/games/stack/index.html?view=how-to-play#top', hostname: 'games.web10.app' })
    registerStoreApp()
    expect(fetchSpy).toHaveBeenCalledOnce()
    const [endpoint, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(endpoint).toBe('https://api.web10.app/v3/apps/register')
    expect(JSON.parse(String(init.body))).toEqual({
      body: {
        url: 'https://games.web10.app/games/stack/',
        name: 'Stack',
        description: 'One-tap tower.',
        icon_url: 'https://games.web10.app/games/stack/icon.svg',
      },
    })
  })

  it('targets dev API on dev.web10.app subdomains', () => {
    const fetchSpy = vi.fn(() => Promise.resolve({ status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    mockPage({ href: 'https://games.dev.web10.app/games/snake/', hostname: 'games.dev.web10.app', title: 'Snake · web10 games' })
    registerStoreApp()
    expect(fetchSpy).toHaveBeenCalledWith('https://api.dev.web10.app/v3/apps/register', expect.anything())
  })

  it('honors an explicit web10-api meta override', () => {
    const fetchSpy = vi.fn(() => Promise.resolve({ status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    mockPage({ href: 'https://custom.example/games/snake/', hostname: 'custom.example', apiMeta: 'https://node.example/' })
    registerStoreApp()
    expect(fetchSpy).toHaveBeenCalledWith('https://node.example/v3/apps/register', expect.anything())
  })

  it('resolves the app root from a same-origin manifest link on nested routes', () => {
    const fetchSpy = vi.fn(() => Promise.resolve({ status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    mockPage({
      href: 'https://games.web10.app/games/stack/level/4?mode=marathon',
      hostname: 'games.web10.app',
      manifestHref: '/games/stack/manifest.json',
    })
    registerStoreApp()
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body)).body.url).toBe('https://games.web10.app/games/stack/')
    expect(JSON.parse(String(init.body)).body.icon_url).toBe('https://games.web10.app/games/stack/icon.svg')
  })

  it('ignores cross-origin manifest links', () => {
    const fetchSpy = vi.fn(() => Promise.resolve({ status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    mockPage({
      href: 'https://games.web10.app/games/snake/',
      hostname: 'games.web10.app',
      manifestHref: 'https://other.example/manifest.json',
    })
    registerStoreApp()
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body)).body.url).toBe('https://games.web10.app/games/snake/')
  })

  it('registers web10 Learning at its standalone root origin', () => {
    const fetchSpy = vi.fn(() => Promise.resolve({ status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)
    mockPage({
      href: 'https://learning.web10.app/',
      hostname: 'learning.web10.app',
      title: 'web10 Learning',
      description: 'Small-step math and reading sheets to print or write on by hand.',
      manifestHref: 'manifest.json',
    })
    registerStoreApp()
    expect(fetchSpy).toHaveBeenCalledOnce()
    const [endpoint, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(endpoint).toBe('https://api.web10.app/v3/apps/register')
    expect(JSON.parse(String(init.body))).toEqual({
      body: {
        url: 'https://learning.web10.app/',
        name: 'web10 Learning',
        description: 'Small-step math and reading sheets to print or write on by hand.',
        icon_url: 'https://learning.web10.app/icon.svg',
      },
    })
  })
})
