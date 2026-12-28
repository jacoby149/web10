import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  actingStorageKey,
  buildGroupFaceQuery,
  buildProfileFaceQuery,
  extractDisplayProfile,
  getActingIdentity,
  isGroupEligible,
  profileSocialUrl,
  refreshProfile,
  setActingIdentity,
  userFollowersGroup,
} from './account'
import { readTokenFromCookie, suiteLinks } from './web10-sdk'

function fakeJwt(payload: Record<string, unknown>): string {
  const enc = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url')
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc(payload)}.sig`
}

function memoryStore(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    map,
  }
}

describe('readTokenFromCookie', () => {
  const now = Date.parse('2026-12-27T12:00:00Z')

  it('returns null when missing, malformed, or expired', () => {
    expect(readTokenFromCookie('', now)).toBeNull()
    expect(readTokenFromCookie('other=abc', now)).toBeNull()
    expect(readTokenFromCookie('token=not-a-jwt', now)).toBeNull()
    expect(readTokenFromCookie(`token=${fakeJwt({ username: 'alice', provider: 'api.web10.app', expires: '2026-12-27T11:59:59Z' })}`, now)).toBeNull()
    expect(readTokenFromCookie(`token=${fakeJwt({ username: 'alice', provider: 'api.web10.app', expires: '2026-12-27T11:59:59' })}`, now)).toBeNull()
    expect(readTokenFromCookie(`token=${fakeJwt({ username: '', provider: 'api.web10.app' })}`, now)).toBeNull()
  })

  it('decodes a valid token (including URL-encoded cookie values)', () => {
    const token = fakeJwt({ username: 'alice', provider: 'api.web10.app', expires: '2099-01-01T00:00:00Z' })
    expect(readTokenFromCookie(`theme=dark; token=${encodeURIComponent(token)}; foo=bar`, now)).toEqual({
      username: 'alice',
      provider: 'api.web10.app',
      token,
    })
  })
})

describe('suiteLinks', () => {
  it('keeps games/art/hubs on the same origin for bare localhost and 127.0.0.1', () => {
    expect(suiteLinks('127.0.0.1', 'http://127.0.0.1:4173')).toEqual({
      social: 'http://social.localhost/',
      games: 'http://127.0.0.1:4173/games/',
      art: 'http://127.0.0.1:4173/art/',
      hubs: 'http://127.0.0.1:4173/hubs/',
      drive: 'http://drive.localhost/',
    })
  })

  it('routes to dev and prod subdomains on *.web10.app', () => {
    expect(suiteLinks('games.dev.web10.app', 'https://games.dev.web10.app')).toEqual({
      social: 'https://social.dev.web10.app/',
      games: 'https://games.dev.web10.app/games/',
      art: 'https://games.dev.web10.app/art/',
      hubs: 'https://games.dev.web10.app/hubs/',
      drive: 'https://drive.dev.web10.app/',
    })
    expect(suiteLinks('drive.web10.app', 'https://drive.web10.app')).toEqual({
      social: 'https://social.web10.app/',
      games: 'https://games.web10.app/games/',
      art: 'https://games.web10.app/art/',
      hubs: 'https://games.web10.app/hubs/',
      drive: 'https://drive.web10.app/',
    })
  })
})

describe('acting identity storage', () => {
  const alice = { provider: 'api.web10.app', username: 'alice' }

  it('uses the exact web10-social storage key', () => {
    expect(actingStorageKey(alice)).toBe('social:acting:api.web10.app:alice')
  })

  it('snapshots remembered preference per tab so another tab cannot silently switch it', () => {
    const key = actingStorageKey(alice)
    const tab1 = memoryStore()
    const tab2 = memoryStore()
    const shared = memoryStore({ [key]: 'api.web10.app/groups/users/alice/club' })

    expect(getActingIdentity(alice, tab1, shared)).toBe('api.web10.app/groups/users/alice/club')
    // Another tab switches the remembered preference to personal.
    setActingIdentity(alice, null, tab2, shared)
    expect(getActingIdentity(alice, tab2, shared)).toBeNull()
    // Tab 1 keeps its own snapshotted choice.
    expect(getActingIdentity(alice, tab1, shared)).toBe('api.web10.app/groups/users/alice/club')
  })

  it('snapshots personal identity too when empty', () => {
    const key = actingStorageKey(alice)
    const tab1 = memoryStore()
    const shared = memoryStore()
    expect(getActingIdentity(alice, tab1, shared)).toBeNull()
    expect(tab1.map.get(key)).toBe('')
    shared.setItem(key, 'api.web10.app/groups/users/alice/club')
    expect(getActingIdentity(alice, tab1, shared)).toBeNull()
  })
})

describe('group identity helpers', () => {
  it('checks create grants on social, wildcard, or appathon services only', () => {
    expect(isGroupEligible({ posts: ['readAll', 'create'] })).toBe(true)
    expect(isGroupEligible({ comments: ['create'] })).toBe(true)
    expect(isGroupEligible({ reactions: ['create'] })).toBe(true)
    expect(isGroupEligible({ web10_game_scores: ['create'] })).toBe(true)
    expect(isGroupEligible({ web10_artworks: ['create'] })).toBe(true)
    expect(isGroupEligible({ '*': ['create'] })).toBe(true)
    expect(isGroupEligible({ posts: ['readAll'] })).toBe(false)
    expect(isGroupEligible({ drive_files: ['create'] })).toBe(false)
    expect(isGroupEligible(undefined)).toBe(false)
  })

  it('builds safe D73 face queries matching the node contract', () => {
    expect(userFollowersGroup('alice', 'api.web10.app')).toBe('api.web10.app/groups/users/alice/followers')
    expect(userFollowersGroup('alice/bad', 'api.web10.app')).toBeNull()
    expect(buildProfileFaceQuery('alice')).toContain('FROM profile')
    expect(() => buildProfileFaceQuery("alice' OR 1=1")).toThrow()
    const groupSql = buildGroupFaceQuery()
    expect(groupSql).toContain('`web10-social-group-identity`')
    expect(groupSql).toContain('author_key AS author_key')
    expect(groupSql).toContain('group_id AS group_id')
    expect(() => buildGroupFaceQuery(["bad'id"])).toThrow()
  })

  it('extracts display names and safe avatar URLs', () => {
    expect(extractDisplayProfile({
      body: JSON.stringify({ display_name: '  Alice  ' }),
      avatar_url: 'https://media.web10.app/alice.jpg',
    })).toEqual({
      displayName: 'Alice',
      avatarUrl: 'https://media.web10.app/alice.jpg',
    })
    expect(extractDisplayProfile({
      body: { name: 'Century Club' },
      avatar_url: 'javascript:alert(1)',
    })).toEqual({ displayName: 'Century Club' })
    expect(extractDisplayProfile({
      body: { display_name: 'Bob' },
      avatar_url: 'https://user:pass@media.web10.app/bob.jpg',
    })).toEqual({ displayName: 'Bob' })
  })

  it('links to personal profiles and group pages on Social', () => {
    expect(profileSocialUrl('https://social.web10.app', { username: 'alice' }, null))
      .toBe('https://social.web10.app/u/alice')
    expect(profileSocialUrl('https://social.web10.app/', { username: 'alice' }, 'api.web10.app/groups/users/alice/club'))
      .toBe('https://social.web10.app/groups/api.web10.app%2Fgroups%2Fusers%2Falice%2Fclub')
  })
})

describe('public profile face queries', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('omits the app token when reading a public /followers profile face', async () => {
    const token = fakeJwt({ username: 'alice', provider: 'api.web10.app', expires: '2099-01-01T00:00:00Z' })
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      rows: [{
        author_key: 'alice',
        body: { display_name: 'Alice Vance' },
        avatar_url: 'https://media.web10.app/alice.jpg',
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('location', { hostname: 'games.web10.app' })
    vi.stubGlobal('document', { cookie: `token=${encodeURIComponent(token)}` })
    vi.stubGlobal('fetch', fetcher)

    const profile = await refreshProfile({ username: 'alice', provider: 'api.web10.app', token })
    expect(profile).toEqual({ displayName: 'Alice Vance', avatarUrl: 'https://media.web10.app/alice.jpg' })
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.web10.app/v3/query')
    const payload = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(payload.token).toBeUndefined()
    expect(payload.groups).toEqual(['api.web10.app/groups/users/alice/followers'])
  })
})
