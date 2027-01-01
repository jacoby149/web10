import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createV3Client, pickThumbnail, diffGroupContract, mergeGroupRolesForReconcile, findDanglingGrants, type V3Client, type V3GroupRole } from './v3'
import * as http from './http'
import * as token from './token'
import { decodeJwt, isTokenExpired, readTokenCookie, setTokenCookie, scrubTokenCookie } from './token'
import { Web10Error } from './http'

// ── Helpers ────────────────────────────────────────────────────────────────

function makeJwt(payload: Record<string, unknown>): string {
  const h = btoa(JSON.stringify(payload))
  return `header.${h}.sig`
}

// ── Token utilities (no fetch needed) ──────────────────────────────────────

describe('token utilities', () => {
  describe('decodeJwt', () => {
    it('decodes a valid JWT payload', () => {
      const payload = { username: 'alice', provider: 'api.example.com' }
      expect(decodeJwt(makeJwt(payload))).toEqual(payload)
    })

    it('returns null for null token', () => {
      expect(decodeJwt(null)).toBeNull()
    })

    it('returns null for malformed token', () => {
      expect(decodeJwt('not-a-jwt')).toBeNull()
    })

    it('returns null for token with missing parts', () => {
      expect(decodeJwt('only-one-part')).toBeNull()
    })
  })

  describe('isTokenExpired', () => {
    it('is true for a token whose ISO expires is in the past', () => {
      const jwt = makeJwt({ username: 'alice', expires: '2000-01-01T00:00:00' })
      expect(isTokenExpired(jwt)).toBe(true)
    })

    it('is false for a token whose ISO expires is in the future', () => {
      const jwt = makeJwt({ username: 'alice', expires: '2999-01-01T00:00:00' })
      expect(isTokenExpired(jwt)).toBe(false)
    })

    it('is false when there is no expiry or no token', () => {
      expect(isTokenExpired(makeJwt({ username: 'alice' }))).toBe(false)
      expect(isTokenExpired(null)).toBe(false)
    })
  })

  describe('cookie helpers', () => {
    beforeEach(() => {
      vi.restoreAllMocks()
    })

    it('setTokenCookie writes to document.cookie', () => {
      vi.spyOn(document, 'cookie', 'set')
      setTokenCookie('test-token')
      expect(document.cookie).toContain('token=test-token')
    })

    it('scrubTokenCookie sets max-age=-1', () => {
      vi.spyOn(document, 'cookie', 'set')
      expect(() => scrubTokenCookie()).not.toThrow()
    })

    it('readTokenCookie returns null when no token cookie', () => {
      document.cookie = 'other=value;path=/'
      expect(readTokenCookie()).toBeNull()
    })
  })
})

// ── HTTP ───────────────────────────────────────────────────────────────────

describe('HTTP', () => {
  it('Web10Error has status and details', () => {
    const err = new Web10Error('bad', 500, 'internal')
    expect(err.name).toBe('Web10Error')
    expect(err.status).toBe(500)
    expect(err.details).toBe('internal')
    expect(err.message).toBe('bad')
  })
})

// ── v3 client ──────────────────────────────────────────────────────────────

describe('v3 client', () => {
  let client: V3Client
  const mockToken = 'eyJhbGciOiJIUzI1NiJ9.test'
  const mockDecoded = { username: 'alice', provider: 'test.local', site: 'web10' }

  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(token, 'readTokenCookie').mockReturnValue(null)
    vi.spyOn(token, 'decodeJwt').mockReturnValue(mockDecoded as any)
    vi.spyOn(token, 'setTokenCookie').mockImplementation(() => {})
    vi.spyOn(token, 'scrubTokenCookie').mockImplementation(() => {})
    vi.spyOn(http, 'authPost').mockResolvedValue({})
    // Keep the auto-register ping hermetic — no real network in tests.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }))

    client = createV3Client({ apiOrigin: 'http://api.localhost' })
  })

  // ── Client creation ────────────────────────────────────────────────────

  describe('client creation', () => {
    it('returns a client with expected methods', () => {
      expect(client).toHaveProperty('setToken')
      expect(client).toHaveProperty('scrubToken')
      expect(client).toHaveProperty('readToken')
      expect(client).toHaveProperty('isSignedIn')
      expect(client).toHaveProperty('signOut')
      expect(client).toHaveProperty('login')
      expect(client).toHaveProperty('signup')
      expect(client).toHaveProperty('getProfile')
      expect(client).toHaveProperty('changePassword')
      expect(client).toHaveProperty('changePhone')
      expect(client).toHaveProperty('setEmail')
      expect(client).toHaveProperty('verifyPhone')
      expect(client).toHaveProperty('verifyEmail')
      expect(client).toHaveProperty('sendCode')
      expect(client).toHaveProperty('setRecoveryPhone')
      expect(client).toHaveProperty('create')
      expect(client).toHaveProperty('read')
      expect(client).toHaveProperty('readById')
      expect(client).toHaveProperty('query')
      expect(client).toHaveProperty('listPeopleDirectory')
      expect(client).toHaveProperty('update')
      expect(client).toHaveProperty('delete')
      expect(client).toHaveProperty('addAppContract')
      expect(client).toHaveProperty('listAppContracts')
      expect(client).toHaveProperty('revokeAppContract')
      expect(client).toHaveProperty('createGroup')
      expect(client).toHaveProperty('getGroup')
      expect(client).toHaveProperty('getMyGroups')
      expect(client).toHaveProperty('getGroupsManages')
      expect(client).toHaveProperty('updateGroup')
      expect(client).toHaveProperty('deleteGroup')
      expect(client).toHaveProperty('healGroupOwner')
      expect(client).toHaveProperty('joinGroup')
      expect(client).toHaveProperty('requestJoin')
      expect(client).toHaveProperty('leaveGroup')
      expect(client).toHaveProperty('getGroupMembers')
      expect(client).toHaveProperty('addGroupMember')
      expect(client).toHaveProperty('removeGroupMember')
      expect(client).toHaveProperty('inviteMember')
      expect(client).toHaveProperty('acceptInvite')
      expect(client).toHaveProperty('declineInvite')
      expect(client).toHaveProperty('getJoinRequests')
      expect(client).toHaveProperty('approveJoinRequest')
      expect(client).toHaveProperty('denyJoinRequest')
      expect(client).toHaveProperty('blockUser')
      expect(client).toHaveProperty('unblockUser')
      expect(client).toHaveProperty('blockUserInGroup')
      expect(client).toHaveProperty('unblockUserInGroup')
      expect(client).toHaveProperty('setSharing')
      expect(client).toHaveProperty('requestMediaUploadUrl')
      expect(client).toHaveProperty('getMediaReadUrl')
      expect(client).toHaveProperty('confirmMediaUpload')
      expect(client).toHaveProperty('listMedia')
      expect(client).toHaveProperty('deleteMedia')
      expect(client).toHaveProperty('getNodeStats')
      expect(client).toHaveProperty('registerApp')
      expect(client).toHaveProperty('getApps')
      expect(client).toHaveProperty('rateApp')
      expect(client).toHaveProperty('getAppRatings')
    })

    it('sets apiOrigin from options', () => {
      expect(client.state.apiOrigin).toBe('http://api.localhost')
    })

    it('defaults apiOrigin to https://api.web10.app', () => {
      const w = createV3Client()
      expect(w.state.apiOrigin).toBe('https://api.web10.app')
    })

    it('sets rtcServer from options', () => {
      const w = createV3Client({ rtcServer: 'rtc.custom.com' })
      expect(w.state.rtcServer).toBe('rtc.custom.com')
    })

    it('defaults rtcServer to rtc.web10.app', () => {
      const w = createV3Client()
      expect(w.state.rtcServer).toBe('rtc.web10.app')
    })

    it('reads token from cookie on init', () => {
      vi.spyOn(token, 'readTokenCookie').mockReturnValue('cookie-jwt')
      const w = createV3Client()
      expect(w.state.token).toBe('cookie-jwt')
    })

    it('has null token when no cookie', () => {
      expect(client.state.token).toBeNull()
    })

    it('auto-registers the app with the node store on init (v2 parity)', () => {
      // The store only knows what runs on the node because every client init
      // pings the register endpoint — repeat inits count as visits.
      const registerCalls = vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => String(url).includes('/v3/apps/register'))
      expect(registerCalls.length).toBe(1)
      const [url, init] = registerCalls[0]
      expect(String(url)).toBe('http://api.localhost/v3/apps/register')
      expect(init?.method).toBe('POST')
      const body = JSON.parse(init?.body as string)
      expect(body.body.url).toBe(window.location.href.split(/[?#]/)[0])
    })

    it('auto-register identity is the full URL, path included — query and fragment stripped', () => {
      // A path is an app (D47): /docs/notes/ registers as its own app.
      // Query params and fragments are routing noise, not identity.
      window.history.replaceState(null, '', '/docs/notes/?from=store#top')
      try {
        createV3Client({ apiOrigin: 'http://api.localhost' })
        const registerCalls = vi
          .mocked(fetch)
          .mock.calls.filter(([url]) => String(url).includes('/v3/apps/register'))
        const last = registerCalls[registerCalls.length - 1]
        const body = JSON.parse(last[1].body as string)
        expect(body.body.url).toBe('http://localhost:3000/docs/notes/')
      } finally {
        window.history.replaceState(null, '', '/')
      }
    })

    it('auto-register failure never breaks client creation', () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))
      expect(() => createV3Client({ apiOrigin: 'http://api.localhost' })).not.toThrow()
    })

    it('auto-register identity collapses /index.html to the directory (D47 — the directory IS the app)', () => {
      // Loading a demo via its /index.html link must not fork the identity
      // into a second store entry — the manifest lookup for
      // .../index.html/manifest.json would 404, so the forked entry would
      // show up icon-less and name-less in the store.
      window.history.replaceState(null, '', '/docs/notes/index.html?from=store')
      try {
        createV3Client({ apiOrigin: 'http://api.localhost' })
        const registerCalls = vi
          .mocked(fetch)
          .mock.calls.filter(([url]) => String(url).includes('/v3/apps/register'))
        const last = registerCalls[registerCalls.length - 1]
        const body = JSON.parse(last[1].body as string)
        expect(body.body.url).toBe('http://localhost:3000/docs/notes/')
      } finally {
        window.history.replaceState(null, '', '/')
      }
    })

    it('auto-register identity resolves root-relative manifest link on SPA sub-routes', () => {
      // SPAs like web10-social declare `<link rel="manifest" href="/manifest.json">`.
      // Navigating to /u/alice/p/123 must register the app root (/), not each route.
      const link = document.createElement('link')
      link.rel = 'manifest'
      link.setAttribute('href', '/manifest.json?v=2')
      document.head.appendChild(link)
      window.history.replaceState(null, '', '/u/alice/p/123?tab=posts#top')
      try {
        createV3Client({ apiOrigin: 'http://api.localhost' })
        const registerCalls = vi
          .mocked(fetch)
          .mock.calls.filter(([url]) => String(url).includes('/v3/apps/register'))
        const last = registerCalls[registerCalls.length - 1]
        const body = JSON.parse(last[1].body as string)
        expect(body.body.url).toBe('http://localhost:3000/')
      } finally {
        link.remove()
        window.history.replaceState(null, '', '/')
      }
    })

    it('auto-register identity preserves subpath apps declared by manifest location (D47)', () => {
      // A subpath app declaring manifest.json inside /docs/notes/ stays at /docs/notes/,
      // even when loaded from /docs/notes/index.html or a nested /docs/notes/edit/1 route.
      const link = document.createElement('link')
      link.rel = 'manifest'
      link.setAttribute('href', '/docs/notes/manifest.json')
      document.head.appendChild(link)
      window.history.replaceState(null, '', '/docs/notes/edit/1?draft=yes')
      try {
        createV3Client({ apiOrigin: 'http://api.localhost' })
        const registerCalls = vi
          .mocked(fetch)
          .mock.calls.filter(([url]) => String(url).includes('/v3/apps/register'))
        const last = registerCalls[registerCalls.length - 1]
        const body = JSON.parse(last[1].body as string)
        expect(body.body.url).toBe('http://localhost:3000/docs/notes/')
      } finally {
        link.remove()
        window.history.replaceState(null, '', '/')
      }
    })

    it('auto-register ignores cross-origin manifest links', () => {
      const link = document.createElement('link')
      link.rel = 'manifest'
      link.setAttribute('href', 'https://evil.example/manifest.json')
      document.head.appendChild(link)
      window.history.replaceState(null, '', '/docs/notes/')
      try {
        createV3Client({ apiOrigin: 'http://api.localhost' })
        const registerCalls = vi
          .mocked(fetch)
          .mock.calls.filter(([url]) => String(url).includes('/v3/apps/register'))
        const last = registerCalls[registerCalls.length - 1]
        const body = JSON.parse(last[1].body as string)
        expect(body.body.url).toBe('http://localhost:3000/docs/notes/')
      } finally {
        link.remove()
        window.history.replaceState(null, '', '/')
      }
    })

    it('sign-in (setToken) re-fires the register ping with the token (D49)', () => {
      // The init ping may be anon (pre-sign-in) and dropped at ingest. On
      // sign-in the SDK re-pings with the token so the visit is attributed
      // to the real user.
      const before = vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => String(url).includes('/v3/apps/register')).length
      client.setToken('a.real.token')
      const registerCalls = vi
        .mocked(fetch)
        .mock.calls.filter(([url]) => String(url).includes('/v3/apps/register'))
      expect(registerCalls.length).toBe(before + 1)
      const body = JSON.parse(registerCalls[registerCalls.length - 1][1].body as string)
      expect(body.body.token).toBe('a.real.token')
    })
  })

  // ── Token management ──────────────────────────────────────────────────

  describe('token management', () => {
    it('starts signed out when no token', () => {
      expect(client.isSignedIn()).toBe(false)
    })

    it('setToken stores and persists token', () => {
      client.setToken(mockToken)
      expect(client.isSignedIn()).toBe(true)
      expect(token.setTokenCookie).toHaveBeenCalledWith(mockToken)
    })

    it('scrubToken clears token', () => {
      client.setToken(mockToken)
      client.scrubToken()
      expect(client.isSignedIn()).toBe(false)
      expect(token.scrubTokenCookie).toHaveBeenCalled()
    })

    it('signOut calls scrubToken', () => {
      client.setToken(mockToken)
      client.signOut()
      expect(client.isSignedIn()).toBe(false)
    })

    it('readToken decodes the current token', () => {
      client.setToken(mockToken)
      const result = client.readToken()
      expect(result).toEqual(mockDecoded)
    })

    it('state returns a copy', () => {
      client.setToken(mockToken)
      const s1 = client.state
      const s2 = client.state
      expect(s1).toEqual(s2)
      expect(s1).not.toBe(s2)
    })
  })

  // ── Auth ──────────────────────────────────────────────────────────────

  describe('auth', () => {
    it('login calls v3/login and sets token', async () => {
      const mockResponse = { token: 'new-token' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.login('alice', 'password')
      expect(result).toEqual(mockResponse)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/login',
        expect.objectContaining({ username: 'alice', password: 'password' }),
      )
      expect(token.setTokenCookie).toHaveBeenCalledWith('new-token')
    })

    it('signup calls v3/signup', async () => {
      const mockResponse = { username: 'bob', phone: '', email: '' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.signup('bob', 'secret', '1234567890')
      expect(result).toEqual(mockResponse)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/signup',
        expect.objectContaining({ username: 'bob', password: 'secret', phone: '1234567890' }),
      )
    })

    it('signup forwards optional acquisition metadata only to the node', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ username: 'bob' } as any)
      await client.signup('bob', 'secret', undefined, undefined, 'synthetic-signed-context')
      expect(http.authPost).toHaveBeenCalledWith('http://api.localhost/v3/signup', {
        username: 'bob', password: 'secret', phone: undefined, email: undefined,
        analytics_context: 'synthetic-signed-context',
      })
    })

    it('getProfile requires token', async () => {
      client.setToken(mockToken)
      const mockResponse = { username: 'alice', phone: '123' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.getProfile()
      expect(result).toEqual(mockResponse)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/profile',
        expect.objectContaining({ token: mockToken }),
      )
    })

    it('throws when making authenticated call without token', async () => {
      await expect(client.getProfile()).rejects.toThrow('No token available')
    })

    it('changePassword', async () => {
      client.setToken(mockToken)
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ status: 'ok' } as any)
      await client.changePassword('old', 'new')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.password).toBe('old')
      expect(call.new_pass).toBe('new')
    })

    it('changePhone', async () => {
      client.setToken(mockToken)
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ phone: '+1234' } as any)
      const result = await client.changePhone('+1234')
      expect(result.phone).toBe('+1234')
    })

    it('setEmail', async () => {
      client.setToken(mockToken)
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ email: 'a@b.com' } as any)
      const result = await client.setEmail('a@b.com')
      expect(result.email).toBe('a@b.com')
    })

    it('verifyPhone', async () => {
      client.setToken(mockToken)
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ phone_verified: true } as any)
      const result = await client.verifyPhone('123456')
      expect(result.phone_verified).toBe(true)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/verify-phone',
        expect.objectContaining({ code: '123456', token: mockToken }),
      )
    })

    it('verifyEmail', async () => {
      client.setToken(mockToken)
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ email_verified: true } as any)
      const result = await client.verifyEmail('654321')
      expect(result.email_verified).toBe(true)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/verify-email',
        expect.objectContaining({ code: '654321', token: mockToken }),
      )
    })

    it('sendCode', async () => {
      client.setToken(mockToken)
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ sent: true } as any)
      const result = await client.sendCode()
      expect(result.sent).toBe(true)
    })

    it('setRecoveryPhone', async () => {
      client.setToken(mockToken)
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ phone_number: '+999' } as any)
      const result = await client.setRecoveryPhone('+999')
      expect(result.phone_number).toBe('+999')
    })
  })

  // ── CRUD with groups ──────────────────────────────────────────────────

  describe('CRUD', () => {
    beforeEach(() => client.setToken(mockToken))

    it('attachment reads and sets only the named target, including false', async () => {
      http.authPost.mockResolvedValue({ doc_id: 'doc', group_id: 'target', attached: false })
      await client.documentAttachment('doc', 'target', { author_as: 'team' })
      await client.documentAttachment('doc', 'target', { author_as: 'team', attached: false })
      expect(http.authPost).toHaveBeenLastCalledWith('http://api.localhost/v3/attachment', expect.objectContaining({ doc_id: 'doc', group_id: 'target', author_as: 'team', attached: false }))
      expect(http.authPost.mock.calls[0][1]).not.toHaveProperty('attached')
      expect(http.authPost.mock.calls[1][1]).not.toHaveProperty('groups')
    })

    it('create sends service, body, and groups', async () => {
      const mockResponse = { doc_id: 'abc123', collection_name: 'notes', body: { text: 'hello' } }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.create('notes', { text: 'hello' }, { groups: ['g1', 'g2'] })
      expect(result).toEqual(mockResponse)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/create',
        expect.objectContaining({
          token: mockToken,
          service: 'notes',
          body: { text: 'hello' },
          groups: ['g1', 'g2'],
        }),
      )
    })

    it('create without groups', async () => {
      const mockResponse = { doc_id: 'abc123', collection_name: 'notes', body: { text: 'hello' } }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.create('notes', { text: 'hello' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.groups).toBeUndefined()
    })

    it('read with groups (required)', async () => {
      const mockResponse = [{ doc_id: 'abc', collection_name: 'notes', body: {} }]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.read('notes', { groups: ['me'], limit: 20 })
      expect(result).toEqual(mockResponse)
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.groups).toEqual(['me'])
      expect(call.limit).toBe(20)
    })

    it('read with tags sends the generic server-side tag filter (has(tags, …))', async () => {
      const mockResponse = [{ doc_id: 'abc', collection_name: 'posts', body: {} }]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.read('posts', { groups: ['g'], tags: ['short'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.tags).toEqual(['short'])
    })

    it('read with surface sends the D86 surface label (the delivery impression)', async () => {
      const mockResponse = [{ doc_id: 'abc', collection_name: 'posts', body: {} }]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.read('posts', { groups: ['g'], surface: 'feed' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.surface).toBe('feed')
    })

    it('read without surface omits the field (no delivery logged)', async () => {
      const mockResponse = [{ doc_id: 'abc', collection_name: 'posts', body: {} }]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.read('posts', { groups: ['g'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.surface).toBeUndefined()
    })

    it('trackContentEvent posts the D86 client signal (viewport/click)', async () => {
      const mockResponse = { doc_id: 'abc', recorded: true }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.trackContentEvent('abc', {
        service: 'posts',
        surface: 'feed',
        type: 'viewport',
        payload: '{"watched_ms":1000,"duration_ms":60000}',
      })
      expect(result).toEqual(mockResponse)
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.doc_id).toBe('abc')
      expect(call.service).toBe('posts')
      expect(call.surface).toBe('feed')
      expect(call.type).toBe('viewport')
      expect(call.payload).toBe('{"watched_ms":1000,"duration_ms":60000}')
    })

    it('trackContentEvent omits payload when absent (a click)', async () => {
      const mockResponse = { doc_id: 'abc', recorded: true }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.trackContentEvent('abc', { service: 'posts', surface: 'feed', type: 'click' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.type).toBe('click')
      expect(call.payload).toBeUndefined()
    })

    it('trackContentEvent posts to the /v3/trackContentEvent endpoint', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ doc_id: 'abc', recorded: true } as any)

      await client.trackContentEvent('abc', { service: 'posts', surface: 'feed', type: 'click' })
      const url = vi.mocked(http.authPost).mock.calls[0][0]
      expect(url).toContain('/v3/trackContentEvent')
    })

    it('contentAnalytics posts the D86 creator-metrics read (the dashboard source)', async () => {
      const mockResponse = {
        rows: [{ doc_id: 'p1', surface: 'feed', day: '2026-10-01', impressions: 100, reach: 40, clicks: 7, avg_watch_pct: 0.62 }],
        count: 1,
      }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.contentAnalytics({ service: 'posts', windowDays: 30 })
      expect(result.count).toBe(1)
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.service).toBe('posts')
      expect(call.window_days).toBe(30)
      const url = vi.mocked(http.authPost).mock.calls[0][0]
      expect(url).toContain('/v3/contentAnalytics')
    })

    it('contentAnalytics omits window_days when absent (the default window)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ rows: [], count: 0 } as any)

      await client.contentAnalytics({ service: 'posts' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.window_days).toBeUndefined()
    })

    it('contentViews returns the on-surface view metrics (impressions + reach)', async () => {
      const mockResponse = { p1: { impressions: 50, reach: 5 }, p2: { impressions: 120, reach: 12 } }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.contentViews({ service: 'posts', docIds: ['p1', 'p2'], groups: ['g1'] })
      expect(result).toEqual({ p1: { impressions: 50, reach: 5 }, p2: { impressions: 120, reach: 12 } })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.service).toBe('posts')
      expect(call.doc_ids).toEqual(['p1', 'p2'])
      expect(call.groups).toEqual(['g1'])
      const url = vi.mocked(http.authPost).mock.calls[0][0]
      expect(url).toContain('/v3/contentViews')
    })

    it('read without tags omits the field (the unfiltered board read)', async () => {
      const mockResponse = [{ doc_id: 'abc', collection_name: 'posts', body: {} }]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.read('posts', { groups: ['g'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.tags).toBeUndefined()
    })

    it('read with cursor + order sends the keyset paging (the comment thread, comments.md)', async () => {
      const mockResponse = [{ doc_id: 'cm-2', collection_name: 'comments', body: {} }]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.read('comments', {
        groups: ['g'],
        ref: 'post-1',
        limit: 20,
        cursor: '2026-01-01T00:00:00.000|cm-1',
        order: 'asc',
      })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.ref).toBe('post-1')
      expect(call.cursor).toBe('2026-01-01T00:00:00.000|cm-1')
      expect(call.order).toBe('asc')
    })

    it('read without cursor omits the paging fields (the first page)', async () => {
      const mockResponse = [{ doc_id: 'cm-1', collection_name: 'comments', body: {} }]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.read('comments', { groups: ['g'], ref: 'post-1', limit: 20 })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.cursor).toBeUndefined()
      expect(call.order).toBeUndefined()
    })

    it('readById posts to read with doc_id (the API merged read-by-id into read, #537)', async () => {
      const mockResponse = { doc_id: 'abc', collection_name: 'notes', body: {} }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.readById('abc', 'notes')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/read',
        expect.objectContaining({ doc_id: 'abc', service: 'notes', token: mockToken }),
      )
    })

    it('query posts the sql to /v3/query with the token', async () => {
      const mockResponse = { rows: [{ doc_id: 'abc', n: 3 }], count: 1 }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.query('SELECT doc_id, count() AS n FROM posts GROUP BY doc_id')
      expect(result).toEqual(mockResponse)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/query',
        expect.objectContaining({ sql: 'SELECT doc_id, count() AS n FROM posts GROUP BY doc_id', token: mockToken }),
      )
    })

    it('query passes groups when provided', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ rows: [], count: 0 } as any)

      await client.query('SELECT doc_id FROM posts', { groups: ['g1', 'g2'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.groups).toEqual(['g1', 'g2'])
    })

    it('query passes the prepare spec (D73: the engine mints the result rows)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ rows: [], count: 0 } as any)

      const prepare = { media: true, ads: true, face: { bodyField: 'profile_body', mediaField: 'avatar_ref' } }
      await client.query('SELECT p.doc_id, pr.body AS profile_body FROM posts p', { prepare })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.prepare).toEqual(prepare)
    })

    it('query omits prepare when not provided', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ rows: [], count: 0 } as any)

      await client.query('SELECT doc_id FROM posts')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.prepare).toBeUndefined()
    })

    it('query passes withGroupMeta when set (QE-A: opt-in to the group_meta CTE)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ rows: [], count: 0 } as any)

      await client.query('SELECT gm.group_id, gm.member_count FROM group_meta gm', { withGroupMeta: true })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.withGroupMeta).toBe(true)
    })

    it('query omits withGroupMeta when not provided', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ rows: [], count: 0 } as any)

      await client.query('SELECT doc_id FROM posts')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.withGroupMeta).toBeUndefined()
    })

    it('query works without a token (anon reads the public board)', async () => {
      client.scrubToken()
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ rows: [], count: 0 } as any)

      await expect(client.query('SELECT doc_id FROM posts')).resolves.toEqual({ rows: [], count: 0 })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.token).toBeUndefined()
    })

    it('listPeopleDirectory posts to /v3/users/directory with the token', async () => {
      const mockResponse = {
        users: [{ username: 'bob', follower_count: 10, profile: { display_name: 'Bob' } }],
        limit: 20,
        offset: 0,
      }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.listPeopleDirectory()
      expect(result).toEqual(mockResponse)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/users/directory',
        expect.objectContaining({ token: mockToken }),
      )
    })

    it('listPeopleDirectory passes limit and offset', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ users: [], limit: 5, offset: 10 } as any)

      await client.listPeopleDirectory({ limit: 5, offset: 10 })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.limit).toBe(5)
      expect(call.offset).toBe(10)
    })

    it('listPeopleDirectory omits limit/offset when not provided', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ users: [], limit: 20, offset: 0 } as any)

      await client.listPeopleDirectory()
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.limit).toBeUndefined()
      expect(call.offset).toBeUndefined()
    })

    it('listPeopleDirectory works without a token (anon reads the public subset)', async () => {
      client.scrubToken()
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ users: [], limit: 20, offset: 0 } as any)

      await expect(client.listPeopleDirectory()).resolves.toEqual({ users: [], limit: 20, offset: 0 })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.token).toBeUndefined()
    })

    it('update sends doc_id and body', async () => {
      const mockResponse = { doc_id: 'abc', collection_name: 'notes', body: { text: 'updated' } }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.update('abc', { text: 'updated' }, { groups: ['g1'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.doc_id).toBe('abc')
      expect(call.body).toEqual({ text: 'updated' })
      expect(call.groups).toEqual(['g1'])
    })

    it('delete sends doc_id', async () => {
      const mockResponse = { doc_id: 'abc', status: 'deleted' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.delete('abc')
      expect(result.status).toBe('deleted')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/delete',
        expect.objectContaining({ doc_id: 'abc', token: mockToken }),
      )
    })

    it('delegated mutations and membership reads retain the human token', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValue({} as any)
      await client.update('doc', { text: 'new' }, { author_as: 'team' })
      await client.delete('doc', { author_as: 'team' })
      await client.getMyGroups({ author_as: 'team', service: 'notes' })
      expect(http.authPost).toHaveBeenNthCalledWith(1, 'http://api.localhost/v3/update', expect.objectContaining({ token: mockToken, author_as: 'team', doc_id: 'doc' }))
      expect(http.authPost).toHaveBeenNthCalledWith(2, 'http://api.localhost/v3/delete', expect.objectContaining({ token: mockToken, author_as: 'team', doc_id: 'doc' }))
      expect(http.authPost).toHaveBeenNthCalledWith(3, 'http://api.localhost/v3/groups/list', expect.objectContaining({ token: mockToken, author_as: 'team', service: 'notes' }))
    })
  })

  // ── App contracts (per-app with per-service permissions) ──────────────

  describe('app contracts', () => {
    beforeEach(() => client.setToken(mockToken))

    it('addAppContract', async () => {
      const mockResponse = { allowed_origin: 'https://app.example.com', permissions: { posts: ['readAll', 'create'] } }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.addAppContract('https://app.example.com', { posts: ['readAll', 'create'] })
      expect(result.allowed_origin).toBe('https://app.example.com')
      expect(result.permissions.posts).toContain('readAll')
    })

    it('listAppContracts', async () => {
      const mockResponse = [
        { allowed_origin: 'https://app.example.com', permissions: { posts: ['readAll', 'create'] } },
        { allowed_origin: 'https://social.example.com', permissions: { posts: ['readAll'] } },
      ]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.listAppContracts()
      expect(result).toHaveLength(2)
      expect(result[0].allowed_origin).toBe('https://app.example.com')
    })

    it('revokeAppContract with origin', async () => {
      const mockResponse = { status: 'revoked' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.revokeAppContract('https://app.example.com')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.allowed_origin).toBe('https://app.example.com')
    })

    it('revokeAppContract without origin (all)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ status: 'revoked' } as any)

      await client.revokeAppContract()
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.allowed_origin).toBeUndefined()
    })
  })

  // ── Groups ────────────────────────────────────────────────────────────

  describe('groups', () => {
    beforeEach(() => client.setToken(mockToken))

    it('createGroup', async () => {
      const mockResponse = { group_id: 'test.local/groups/users/alice/my-group' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.createGroup(
        'my-group',
        'open',
        [{ name: 'owner', permissions: ['manageRoles'] }],
        [{ member_key: 'alice', role: 'owner' }],
      )
      expect(result.group_id).toContain('my-group')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.name).toBe('my-group')
      expect(call.join_policy).toBe('open')
    })

    it('getGroup', async () => {
      const mockResponse = { group_id: 'g1', join_policy: 'open', my_role: 'member', member_count: 5 }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.getGroup('g1')
      expect(result.group_id).toBe('g1')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/get',
        expect.objectContaining({ group_id: 'g1', token: mockToken }),
      )
    })

    it('getMyGroups', async () => {
      const mockResponse = [
        { group_id: 'g1', my_role: 'owner', member_count: 5 },
        { group_id: 'g2', my_role: 'member', member_count: 100 },
      ]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.getMyGroups()
      expect(result).toHaveLength(2)
      expect(result[0].my_role).toBe('owner')
    })

    it('getGroupsManages', async () => {
      const mockResponse = [
        { group_id: 'g1', my_role: 'owner', member_count: 5 },
      ]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.getGroupsManages()
      expect(result).toHaveLength(1)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/manages',
        expect.objectContaining({ token: mockToken }),
      )
    })

    it('updateGroup with join_policy and roles', async () => {
      const mockResponse = { group_id: 'g1', join_policy: 'request', my_role: 'owner', member_count: 5 }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      await client.updateGroup('g1', { join_policy: 'request', roles: [{ name: 'member', permissions: ['readAll'] }] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.group_id).toBe('g1')
      expect(call.join_policy).toBe('request')
      expect(call.roles).toEqual([{ name: 'member', permissions: ['readAll'] }])
    })

    it('updateGroup with only join_policy', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', join_policy: 'open', my_role: 'owner', member_count: 5 } as any)
      await client.updateGroup('g1', { join_policy: 'open' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.roles).toBeUndefined()
    })

    it('createGroup with discoverable passes the blasting flag', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1' } as any)
      await client.createGroup('my-group', 'open', [], [{ member_key: 'alice', role: 'owner' }], { discoverable: true })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.discoverable).toBe(true)
    })

    it('createGroup without opts omits discoverable (backward compat)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1' } as any)
      await client.createGroup('my-group', 'open', [], [{ member_key: 'alice', role: 'owner' }])
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.discoverable).toBeUndefined()
    })

    it('updateGroup with discoverable passes the blasting flag', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', join_policy: 'open', my_role: 'owner', member_count: 5, discoverable: true } as any)
      await client.updateGroup('g1', { discoverable: true })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.group_id).toBe('g1')
      expect(call.discoverable).toBe(true)
    })

    it('updateGroup with discoverable: false delists (not omitted)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', join_policy: 'open', my_role: 'owner', member_count: 5, discoverable: false } as any)
      await client.updateGroup('g1', { discoverable: false })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.discoverable).toBe(false)
    })

    it('createGroup with tags passes the label set (D78)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1' } as any)
      await client.createGroup('my-group', 'open', [], [{ member_key: 'alice', role: 'owner' }], { tags: ['web10-social-group'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.tags).toEqual(['web10-social-group'])
    })

    it('getMyGroups with tags sends the server-side filter (D78)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce([] as any)
      await client.getMyGroups({ tags: ['web10-social-group'] })
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/list',
        expect.objectContaining({ tags: ['web10-social-group'], token: mockToken }),
      )
    })

    it('getMyGroups without tags omits the filter (backward compat)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce([] as any)
      await client.getMyGroups()
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.tags).toBeUndefined()
    })

    it('updateGroup with tags passes the label set (D78)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', join_policy: 'open', my_role: 'owner', member_count: 5, tags: ['web10-social-chat'] } as any)
      await client.updateGroup('g1', { tags: ['web10-social-chat'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.tags).toEqual(['web10-social-chat'])
    })

    it('createGroup with membership_visibility passes the D80 flag', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1' } as any)
      await client.createGroup('my-group', 'open', [], [{ member_key: 'alice', role: 'owner' }], { membership_visibility: 'public' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.membership_visibility).toBe('public')
    })

    it('createGroup without membership_visibility omits it (backward compat)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1' } as any)
      await client.createGroup('my-group', 'open', [], [{ member_key: 'alice', role: 'owner' }])
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.membership_visibility).toBeUndefined()
    })

    it('updateGroup with membership_visibility passes the D80 flag', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', join_policy: 'open', my_role: 'owner', member_count: 5, membership_visibility: 'public' } as any)
      await client.updateGroup('g1', { membership_visibility: 'public' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.membership_visibility).toBe('public')
    })

    it('updateGroup with membership_visibility: hidden flips to hidden (not omitted)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', join_policy: 'open', my_role: 'owner', member_count: 5, membership_visibility: 'hidden' } as any)
      await client.updateGroup('g1', { membership_visibility: 'hidden' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.membership_visibility).toBe('hidden')
    })

    it('updateGroup without membership_visibility omits it (backward compat)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', join_policy: 'open', my_role: 'owner', member_count: 5 } as any)
      await client.updateGroup('g1', { join_policy: 'open' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.membership_visibility).toBeUndefined()
    })

    it('deleteGroup posts groups/delete', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', status: 'deleted' } as any)
      const result = await client.deleteGroup('g1')
      expect(result.status).toBe('deleted')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/delete',
        expect.objectContaining({ group_id: 'g1', token: mockToken }),
      )
    })

    it('healGroupOwner posts groups/heal-owner', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', status: 'healed' } as any)
      const result = await client.healGroupOwner('g1')
      expect(result.status).toBe('healed')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/heal-owner',
        expect.objectContaining({ group_id: 'g1', token: mockToken }),
      )
    })

    it('joinGroup', async () => {
      const mockResponse = { group_id: 'g1', member_key: 'alice', role: 'member' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      await client.joinGroup('g1')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/join',
        expect.objectContaining({ group_id: 'g1', token: mockToken }),
      )
    })

    it('follows as another local account only when asked to', async () => {
      const post = vi.spyOn(http, 'authPost').mockResolvedValue({} as any)
      await client.joinGroup('g1', { author_as: 'moshe-b' })
      await client.leaveGroup('g1', { author_as: 'moshe-b' })
      await client.leaveGroup('g1')
      expect(post.mock.calls.slice(-3).map(([, body]) => (body as any).author_as)).toEqual(['moshe-b', 'moshe-b', undefined])
    })

    it('lists and creates accounts under the node identity grant', async () => {
      const post = vi.spyOn(http, 'authPost').mockResolvedValue({ granted: false, accounts: [] } as any)
      await client.listIdentities()
      await client.createAccount({ username: 'new', password: 'pw' })
      expect(post.mock.calls.slice(-2).map(([url]) => url)).toEqual([
        'http://api.localhost/v3/identities/list', 'http://api.localhost/v3/identities/create',
      ])
      expect(post.mock.calls.at(-1)![1]).toMatchObject({ username: 'new', password: 'pw', token: mockToken })
    })

    it('requestJoin calls same endpoint as joinGroup', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', status: 'pending' } as any)
      await client.requestJoin('g1')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/join',
        expect.objectContaining({ group_id: 'g1', token: mockToken }),
      )
    })

    it('leaveGroup', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.leaveGroup('g1')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/leave',
        expect.objectContaining({ group_id: 'g1', token: mockToken }),
      )
    })

    it('getGroupMembers', async () => {
      const mockResponse = [
        { member_key: 'alice', role: 'owner' },
        { member_key: 'bob', role: 'member' },
      ]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.getGroupMembers('g1')
      expect(result).toHaveLength(2)
    })

    it('addGroupMember', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.addGroupMember('g1', 'bob', 'moderator')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.group_id).toBe('g1')
      expect(call.member_key).toBe('bob')
      expect(call.role).toBe('moderator')
    })

    it('removeGroupMember', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.removeGroupMember('g1', 'bob')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/members/remove',
        expect.objectContaining({ group_id: 'g1', member_key: 'bob', token: mockToken }),
      )
    })

    it('inviteMember returns invited_key (not member_key)', async () => {
      const mockResponse = { group_id: 'g1', invited_key: 'charlie', status: 'invited' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.inviteMember('g1', 'charlie', 'member')
      expect(result.invited_key).toBe('charlie')
      expect(result.status).toBe('invited')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/invite',
        expect.objectContaining({ group_id: 'g1', member_key: 'charlie', role: 'member', token: mockToken }),
      )
    })

    it('acceptInvite', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.acceptInvite('g1')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/accept-invite',
        expect.objectContaining({ group_id: 'g1', token: mockToken }),
      )
    })

    it('declineInvite', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', status: 'declined' } as any)
      const result = await client.declineInvite('g1')
      expect(result.status).toBe('declined')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/decline-invite',
        expect.objectContaining({ group_id: 'g1', token: mockToken }),
      )
    })
  })

  // ── Join request management ───────────────────────────────────────────

  describe('reconcileGroupContract (the app owns its own contracts)', () => {
    beforeEach(() => client.setToken(mockToken))

    const OWNER = { name: 'owner', permissions: { '*': ['readAll', 'deleteAll'] } }
    const MEMBER = { name: 'member', permissions: { posts: ['readAll'] } }
    const READER = { name: 'reader', permissions: { profile: ['readAll'] } }
    const FULL = [OWNER, MEMBER, READER]

    // Dispatch the sequential authPost calls reconcileGroupContract makes
    // (get → members/list → [update] → [members/add]) by URL.
    function mockGroup({ group, members }: { group: any; members: any[] }) {
      vi.spyOn(http, 'authPost').mockImplementation(async (url: string) => {
        if (url.endsWith('/groups/get')) return group
        if (url.endsWith('/groups/members/list')) return members
        if (url.endsWith('/groups/update')) return group
        if (url.endsWith('/groups/members/add')) return { member_key: 'anyone', role: 'reader' }
        throw new Error('unexpected call: ' + url)
      })
    }
    const calls = (action: string) =>
      (vi.mocked(http.authPost).mock.calls.filter(([u]) => u.endsWith(action)) as any[])

    it('is a no-op when the contract already matches the spec (idempotent)', async () => {
      mockGroup({
        group: { group_id: 'g', join_policy: 'open', roles: FULL, tags: ['web10-social-followers'] },
        members: [{ member_key: 'alice', role: 'owner' }, { member_key: 'anyone', role: 'reader' }],
      })
      const res = await client.reconcileGroupContract('g', {
        roles: FULL,
        members: [{ member_key: 'anyone', role: 'reader' }],
        join_policy: 'open',
        tags: ['web10-social-followers'],
      })
      expect(res.inSync).toBe(true)
      expect(res.healed).toBe(false)
      expect(calls('/groups/update')).toHaveLength(0)
      expect(calls('/groups/members/add')).toHaveLength(0)
    })

    it('heals a missing role by appending it (the followers `reader` bug)', async () => {
      // The contract is missing the `reader` role definition — the exact prod
      // drift: the `anyone → reader` row exists but the role it names is absent,
      // so the grant is inert and the owner is absent from the people directory.
      mockGroup({
        group: { group_id: 'g', join_policy: 'open', roles: [OWNER, MEMBER], tags: [] },
        members: [{ member_key: 'alice', role: 'owner' }, { member_key: 'anyone', role: 'reader' }],
      })
      const res = await client.reconcileGroupContract('g', { roles: FULL })
      expect(res.inSync).toBe(false)
      expect(res.healed).toBe(true)
      expect(res.diff.missingRoles.map((r) => r.name)).toEqual(['reader'])
      // The update sends the FULL merged role set (existing preserved + reader
      // appended) — never just the delta (updateGroup replaces the field).
      const update = calls('/groups/update')[0][1]
      expect(update.roles.map((r: any) => r.name)).toEqual(['owner', 'member', 'reader'])
      // The `anyone` row already exists → NOT re-added (no clobber).
      expect(calls('/groups/members/add')).toHaveLength(0)
    })

    it('unions a missing permission op into an existing role (additive, never removes)', async () => {
      // `reader` exists but lost its `profile: readAll` op (drift). The heal
      // adds the op back WITHOUT touching the owner's other roles/ops.
      const driftedReader = { name: 'reader', permissions: {} }
      mockGroup({
        group: { group_id: 'g', join_policy: 'open', roles: [OWNER, MEMBER, driftedReader], tags: [] },
        members: [{ member_key: 'alice', role: 'owner' }],
      })
      const res = await client.reconcileGroupContract('g', { roles: FULL })
      expect(res.diff.rolePermissionGaps).toEqual([{ role: 'reader', service: 'profile', op: 'readAll' }])
      const update = calls('/groups/update')[0][1]
      const reader = update.roles.find((r: any) => r.name === 'reader')
      expect(reader.permissions).toEqual({ profile: ['readAll'] })
      // The owner's role is preserved verbatim.
      const owner = update.roles.find((r: any) => r.name === 'owner')
      expect(owner.permissions).toEqual(OWNER.permissions)
    })

    it('adds a missing app-required member row', async () => {
      mockGroup({
        group: { group_id: 'g', join_policy: 'open', roles: FULL, tags: [] },
        members: [{ member_key: 'alice', role: 'owner' }], // no `anyone` row
      })
      const res = await client.reconcileGroupContract('g', {
        roles: FULL,
        members: [{ member_key: 'anyone', role: 'reader' }],
      })
      expect(res.diff.missingMembers).toEqual([{ member_key: 'anyone', role: 'reader' }])
      expect(calls('/groups/members/add')[0][1]).toMatchObject({ member_key: 'anyone', role: 'reader' })
      // No role change needed → no updateGroup.
      expect(calls('/groups/update')).toHaveLength(0)
    })

    it('appends missing tags (owner\'s other tags are never dropped)', async () => {
      mockGroup({
        group: { group_id: 'g', join_policy: 'open', roles: FULL, tags: ['owner-custom-tag'] },
        members: [{ member_key: 'alice', role: 'owner' }],
      })
      await client.reconcileGroupContract('g', {
        roles: FULL,
        tags: ['web10-social-followers'],
      })
      const update = calls('/groups/update')[0][1]
      expect(update.tags).toEqual(['owner-custom-tag', 'web10-social-followers'])
    })

    it('resets a drifted join policy to the spec\'s', async () => {
      mockGroup({
        group: { group_id: 'g', join_policy: 'request', roles: FULL, tags: [] },
        members: [{ member_key: 'alice', role: 'owner' }],
      })
      const res = await client.reconcileGroupContract('g', { roles: FULL, join_policy: 'open' })
      expect(res.diff.joinPolicyDrifted).toBe(true)
      const update = calls('/groups/update')[0][1]
      expect(update.join_policy).toBe('open')
    })

    it('never touches what the spec does not declare (consensual)', async () => {
      // The contract has an EXTRA role + an EXTRA member row + an EXTRA tag the
      // spec doesn't mention. The spec is satisfied, so nothing is written — the
      // owner's additions are left exactly as-is.
      mockGroup({
        group: {
          group_id: 'g',
          join_policy: 'open',
          roles: [...FULL, { name: 'owner-custom', permissions: { '*': ['readAll'] } }],
          tags: ['owner-custom-tag'],
        },
        members: [
          { member_key: 'alice', role: 'owner' },
          { member_key: 'anyone', role: 'reader' },
          { member_key: 'bob', role: 'member' },
        ],
      })
      const res = await client.reconcileGroupContract('g', { roles: FULL })
      expect(res.inSync).toBe(true)
      expect(res.healed).toBe(false)
      expect(calls('/groups/update')).toHaveLength(0)
      expect(calls('/groups/members/add')).toHaveLength(0)
    })
  })

  describe('join requests', () => {
    beforeEach(() => client.setToken(mockToken))

    it('getJoinRequests', async () => {
      const mockResponse = [
        { requester_key: 'bob', status: 'pending', requested_at: '2026-01-01' },
      ]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.getJoinRequests('g1')
      expect(result).toHaveLength(1)
      expect(result[0].requester_key).toBe('bob')
    })

    it('approveJoinRequest', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', requester_key: 'bob', status: 'approved' } as any)
      const result = await client.approveJoinRequest('g1', 'bob')
      expect(result.status).toBe('approved')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/requests/join/approve',
        expect.objectContaining({ group_id: 'g1', requester_key: 'bob', token: mockToken }),
      )
    })

    it('denyJoinRequest', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ group_id: 'g1', requester_key: 'bob', status: 'denied' } as any)
      const result = await client.denyJoinRequest('g1', 'bob')
      expect(result.status).toBe('denied')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/requests/join/deny',
        expect.objectContaining({ group_id: 'g1', requester_key: 'bob', token: mockToken }),
      )
    })
  })

  // ── Blocking ──────────────────────────────────────────────────────────

  describe('blocking', () => {
    beforeEach(() => client.setToken(mockToken))

    it('blockUser', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.blockUser('spammer')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/block',
        expect.objectContaining({ blocked_key: 'spammer', token: mockToken }),
      )
    })

    it('unblockUser', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.unblockUser('spammer')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/unblock',
        expect.objectContaining({ blocked_key: 'spammer', token: mockToken }),
      )
    })

    it('blockUserInGroup', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.blockUserInGroup('spammer', 'g1')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/block',
        expect.objectContaining({ blocked_key: 'spammer', group_id: 'g1', token: mockToken }),
      )
    })

    it('unblockUserInGroup', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.unblockUserInGroup('spammer', 'g1')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/groups/unblock',
        expect.objectContaining({ blocked_key: 'spammer', group_id: 'g1', token: mockToken }),
      )
    })
  })

  // ── Sharing toggle ────────────────────────────────────────────────────

  describe('sharing', () => {
    beforeEach(() => client.setToken(mockToken))

    it('setSharing enabled', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.setSharing('g1', true)
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.group_id).toBe('g1')
      expect(call.enabled).toBe(true)
    })

    it('setSharing disabled', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.setSharing('g1', false)
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.enabled).toBe(false)
    })
  })

  // ── Media ─────────────────────────────────────────────────────────────

  describe('media', () => {
    beforeEach(() => client.setToken(mockToken))

    it('requestMediaUploadUrl', async () => {
      const mockResponse = { upload_url: 'https://s3.example.com', fields: {}, object_key: 'k', content_type: 'image/png' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.requestMediaUploadUrl({ filename: 'photo.png', mimeType: 'image/png', sizeBytes: 123 })
      expect(result.upload_url).toBe('https://s3.example.com')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.body).toEqual({ filename: 'photo.png', mime_type: 'image/png', size_bytes: 123 })
    })

    it('requestMediaUploadUrl defaults mime_type', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ upload_url: 'u', fields: {}, object_key: 'k', content_type: 'application/octet-stream' } as any)
      await client.requestMediaUploadUrl({ filename: 'data.bin' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.body.mime_type).toBe('application/octet-stream')
      expect(call.body.size_bytes).toBeNull()
    })

    it('getMediaReadUrl', async () => {
      const mockResponse = { read_url: 'https://s3.example.com/signed', expires_in: 60 }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.getMediaReadUrl('alice/abc/x.png')
      expect(result.read_url).toBe('https://s3.example.com/signed')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.body).toEqual({ object_key: 'alice/abc/x.png' })
    })

    it('confirmMediaUpload', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({} as any)
      await client.confirmMediaUpload({ filename: 'photo.jpg', mime_type: 'image/jpeg' })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.body).toEqual({ filename: 'photo.jpg', mime_type: 'image/jpeg' })
    })

    it('listMedia with pagination', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce([] as any)
      await client.listMedia({ limit: 10, offset: 20 })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.limit).toBe(10)
      expect(call.offset).toBe(20)
    })

    it('listMedia without pagination', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce([] as any)
      await client.listMedia()
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.limit).toBeUndefined()
      expect(call.offset).toBeUndefined()
    })

    it('listMedia with doc_ids (exact-ref resolution)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce([] as any)
      await client.listMedia({ limit: 2, doc_ids: ['m1', 'm2'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.limit).toBe(2)
      expect(call.doc_ids).toEqual(['m1', 'm2'])
    })

    it('listMedia omits empty doc_ids', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce([] as any)
      await client.listMedia({ doc_ids: [] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.doc_ids).toBeUndefined()
    })

    it('deleteMedia', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ doc_id: 'abc', status: 'deleted' } as any)
      const result = await client.deleteMedia('abc')
      expect(result.status).toBe('deleted')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/media/delete',
        expect.objectContaining({ doc_id: 'abc', token: mockToken }),
      )
    })

    it('getThumbnail posts doc_id to /v3/media/thumbnail (generic, D60)', async () => {
      const mockResponse = { thumbnail: { url: 'https://s3.example.com/img.png', alt: null, is_video: false } }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.getThumbnail('abc')
      expect(result.thumbnail?.url).toBe('https://s3.example.com/img.png')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/media/thumbnail',
        expect.objectContaining({ doc_id: 'abc', token: mockToken }),
      )
    })

    it('getThumbnail surfaces a null thumbnail (no picture of its own)', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ thumbnail: null } as any)
      const result = await client.getThumbnail('abc')
      expect(result.thumbnail).toBeNull()
    })
  })

  // ── pickThumbnail — the pure selection (KB: media/thumbnailing.md) ──────

  describe('pickThumbnail (pure)', () => {
    it('uses audio cover artwork without returning the recording as an image', () => {
      expect(pickThumbnail([{ mime_type: 'audio/mpeg', read_url: 'https://s3/track.mp3', thumbnail_url: 'https://s3/album.webp' }]))
        .toMatchObject({ url: 'https://s3/album.webp', is_video: false })
    })
    it.each(['audio/mpeg', 'application/pdf'])('skips %s files instead of treating them as cover art', (mime) => {
      const file = { mime_type: mime, read_url: 'https://s3/file' }
      expect(pickThumbnail([file])).toBeNull()
      expect(pickThumbnail([file, { mime_type: 'image/webp', read_url: 'https://s3/cover.webp' }])?.url)
        .toBe('https://s3/cover.webp')
    })

    it('picks the first image read_url', () => {
      const result = pickThumbnail([{ mime_type: 'image/png', read_url: 'https://s3/img.png', width: 100, height: 80 }])
      expect(result).toEqual({ url: 'https://s3/img.png', alt: null, is_video: false, width: 100, height: 80, mime_type: 'image/png' })
    })

    it('picks a video poster (thumbnail_url) over the raw file', () => {
      const result = pickThumbnail([{ mime_type: 'video/mp4', read_url: 'https://s3/v.mp4', thumbnail_url: 'https://s3/v-poster.jpg' }])
      expect(result?.url).toBe('https://s3/v-poster.jpg')
      expect(result?.is_video).toBe(true)
    })

    it('falls through a poster-less video to the next item', () => {
      const result = pickThumbnail([
        { mime_type: 'video/mp4', read_url: 'https://s3/v.mp4', thumbnail_url: null },
        { mime_type: 'image/jpeg', read_url: 'https://s3/next.jpg' },
      ])
      expect(result?.url).toBe('https://s3/next.jpg')
      expect(result?.is_video).toBe(false)
    })

    it('returns null when there is no usable media', () => {
      expect(pickThumbnail([])).toBeNull()
      expect(pickThumbnail([{ mime_type: 'video/mp4', read_url: 'https://s3/v.mp4', thumbnail_url: null }])).toBeNull()
    })

    it('carries alt_text when present', () => {
      const result = pickThumbnail([{ mime_type: 'image/png', read_url: 'https://s3/img.png', alt_text: 'a cat' }])
      expect(result?.alt).toBe('a cat')
    })
  })

  // ── Node stats ────────────────────────────────────────────────────────

  describe('stats', () => {
    beforeEach(() => client.setToken(mockToken))

    it('getNodeStats', async () => {
      const mockResponse = { users: 42, documents: 1000, groups: 50 }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)

      const result = await client.getNodeStats()
      expect(result.users).toBe(42)
      expect(result.documents).toBe(1000)
      expect(result.groups).toBe(50)
    })
  })

  // ── Access health (verifyAccess) ──────────────────────────────────────

  describe('verifyAccess', () => {
    beforeEach(() => client.setToken(mockToken))

    it('posts to access/verify and returns the verdict', async () => {
      const verdict = {
        status: 'ok',
        token: 'valid',
        user: 'exists',
        contract: { state: 'granted', missing_services: [] },
        actions: [],
        username: 'alice',
        provider: 'api.localhost',
      }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(verdict as any)
      const result = await client.verifyAccess({ services: ['posts', 'profile'] })
      expect(result.status).toBe('ok')
      expect(result.actions).toEqual([])
      // no groups field — the oracle is generic (D60)
      expect((result as any).groups).toBeUndefined()
      const call = (vi.mocked(http.authPost).mock.calls[0] as any)
      expect(call[0]).toBe('http://api.localhost/v3/access/verify')
      // The API model takes top-level services/operations (not nested under body)
      expect(call[1].services).toEqual(['posts', 'profile'])
      expect(call[1].operations).toBeUndefined()
    })

    it('omits services/operations for a health probe', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ status: 'ok', actions: [] } as any)
      await client.verifyAccess()
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.services).toBeUndefined()
      expect(call.operations).toBeUndefined()
    })

    it('sends operations when provided', async () => {
      vi.spyOn(http, 'authPost').mockResolvedValueOnce({ status: 'ok', actions: [] } as any)
      await client.verifyAccess({ services: ['posts'], operations: ['readAll', 'create'] })
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.services).toEqual(['posts'])
      expect(call.operations).toEqual(['readAll', 'create'])
    })

    it('surfaces a degraded verdict with ordered actions', async () => {
      const verdict = {
        status: 'degraded',
        token: 'valid',
        user: 'exists',
        contract: { state: 'missing', missing_services: ['posts'] },
        actions: ['reauth'],
        username: 'alice',
        provider: 'api.localhost',
      }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(verdict as any)
      const result = await client.verifyAccess({ services: ['posts'] })
      expect(result.status).toBe('degraded')
      expect(result.actions).toEqual(['reauth'])
    })
  })

  // ── App Store ─────────────────────────────────────────────────────────

  describe('app store', () => {    beforeEach(() => client.setToken(mockToken))

    it('registerApp', async () => {
      const mockResponse = { url: 'https://myapp.com', review_state: 'pending' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.registerApp({ url: 'https://myapp.com', name: 'My App' })
      expect(result.url).toBe('https://myapp.com')
      expect(result.review_state).toBe('pending')
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.body).toEqual({ url: 'https://myapp.com', name: 'My App' })
    })

    it('registerApp works signed-out (anonymous — the API takes no token)', async () => {
      client.scrubToken()
      const mockResponse = { url: 'https://myapp.com', review_state: 'pending' }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.registerApp({ url: 'https://myapp.com' })
      expect(result.url).toBe('https://myapp.com')
      // no token rides in the body — registration is anonymous by design
      const [url, body] = vi.mocked(http.authPost).mock.calls[0] as any
      expect(url).toBe('http://api.localhost/v3/apps/register')
      expect(body).toEqual({ body: { url: 'https://myapp.com' } })
    })

    it('getApps', async () => {
      const mockResponse = [
        { url: 'https://myapp.com', name: 'My App', description: 'A web10 app', icon_url: '', screenshots: [], review_state: 'approved', metadata_version: 1 },
      ]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.getApps()
      expect(result).toHaveLength(1)
      expect(result[0].name).toBe('My App')
    })

    it('rateApp', async () => {
      const mockResponse = { author: 'alice', target_app_id: 'https://myapp.com', rating: 5 }
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.rateApp('https://myapp.com', 5)
      expect(result.rating).toBe(5)
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.body).toEqual({ target_app_id: 'https://myapp.com', rating: 5 })
    })

    it('rateApp rejects invalid rating', async () => {
      await expect(client.rateApp('https://myapp.com', 0)).rejects.toThrow('Rating must be between 1 and 5')
      await expect(client.rateApp('https://myapp.com', 6)).rejects.toThrow('Rating must be between 1 and 5')
    })

    it('getAppRatings', async () => {
      const mockResponse = [
        { author: 'alice', rating: 5, provider: 'test.local', created_at: '2026-01-01' },
      ]
      vi.spyOn(http, 'authPost').mockResolvedValueOnce(mockResponse as any)
      const result = await client.getAppRatings('https://myapp.com')
      expect(result).toHaveLength(1)
      expect(result[0].rating).toBe(5)
      const call = (vi.mocked(http.authPost).mock.calls[0][1] as any)
      expect(call.body).toEqual({ target_app_id: 'https://myapp.com' })
    })
  })
})

// ── Contract reconciliation (pure — no client / no I/O) ──────────────────────

describe('diffGroupContract (pure)', () => {
  const OWNER: V3GroupRole = { name: 'owner', permissions: { '*': ['readAll'] } }
  const READER: V3GroupRole = { name: 'reader', permissions: { profile: ['readAll'] } }

  it('reports inSync when the contract matches the spec', () => {
    const diff = diffGroupContract(
      { roles: [OWNER, READER], members: [{ member_key: 'anyone', role: 'reader' }], join_policy: 'open', tags: ['t'] },
      { roles: [OWNER, READER], members: [{ member_key: 'anyone', role: 'reader' }], join_policy: 'open', tags: ['t'] },
    )
    expect(diff.inSync).toBe(true)
    expect(diff.missingRoles).toHaveLength(0)
    expect(diff.rolePermissionGaps).toHaveLength(0)
    expect(diff.missingMembers).toHaveLength(0)
    expect(diff.joinPolicyDrifted).toBe(false)
    expect(diff.missingTags).toHaveLength(0)
  })

  it('reports a missing role', () => {
    const diff = diffGroupContract({ roles: [OWNER, READER] }, { roles: [OWNER] })
    expect(diff.missingRoles.map((r) => r.name)).toEqual(['reader'])
    expect(diff.inSync).toBe(false)
  })

  it('reports a permission gap on an existing role (not a missing role)', () => {
    const driftedReader: V3GroupRole = { name: 'reader', permissions: {} }
    const diff = diffGroupContract({ roles: [OWNER, READER] }, { roles: [OWNER, driftedReader] })
    expect(diff.missingRoles).toHaveLength(0)
    expect(diff.rolePermissionGaps).toEqual([{ role: 'reader', service: 'profile', op: 'readAll' }])
  })

  it('reports a missing member row', () => {
    // Spec requires the `anyone` row and the current contract carries it → present.
    const present = diffGroupContract(
      { roles: [OWNER], members: [{ member_key: 'anyone', role: 'reader' }] },
      { roles: [OWNER], members: [{ member_key: 'anyone', role: 'reader' }] },
    )
    expect(present.missingMembers).toEqual([])
    // Spec requires the `anyone` row but the current contract lacks it → missing.
    const missing = diffGroupContract(
      { roles: [OWNER], members: [{ member_key: 'anyone', role: 'reader' }] },
      { roles: [OWNER], members: [{ member_key: 'alice', role: 'owner' }] },
    )
    expect(missing.missingMembers).toEqual([{ member_key: 'anyone', role: 'reader' }])
  })

  it('reports a join policy drift', () => {
    const diff = diffGroupContract({ roles: [OWNER], join_policy: 'open' }, { roles: [OWNER], join_policy: 'request' })
    expect(diff.joinPolicyDrifted).toBe(true)
  })

  it('reports missing tags', () => {
    const diff = diffGroupContract({ roles: [OWNER], tags: ['a', 'b'] }, { roles: [OWNER], tags: ['a'] })
    expect(diff.missingTags).toEqual(['b'])
  })

  it('is inSync when the spec has no members/join_policy/tags and roles match', () => {
    const diff = diffGroupContract({ roles: [OWNER] }, { roles: [OWNER] })
    expect(diff.inSync).toBe(true)
  })
})

describe('mergeGroupRolesForReconcile (pure)', () => {
  const OWNER: V3GroupRole = { name: 'owner', permissions: { '*': ['readAll'] } }
  const READER: V3GroupRole = { name: 'reader', permissions: { profile: ['readAll'] } }

  it('appends missing roles, preserving existing ones verbatim', () => {
    const diff = diffGroupContract({ roles: [OWNER, READER] }, { roles: [OWNER] })
    const merged = mergeGroupRolesForReconcile([OWNER], [OWNER, READER], diff)
    expect(merged.map((r) => r.name)).toEqual(['owner', 'reader'])
    expect(merged[0]).toEqual(OWNER)
  })

  it('unions a missing op into an existing role without dropping its other ops', () => {
    const driftedReader: V3GroupRole = { name: 'reader', permissions: { posts: ['readAll'] } }
    const specReader: V3GroupRole = { name: 'reader', permissions: { posts: ['readAll'], profile: ['readAll'] } }
    const diff = diffGroupContract({ roles: [specReader] }, { roles: [driftedReader] })
    expect(diff.rolePermissionGaps).toEqual([{ role: 'reader', service: 'profile', op: 'readAll' }])
    const merged = mergeGroupRolesForReconcile([driftedReader], [specReader], diff)
    expect(merged[0].permissions).toEqual({ posts: ['readAll'], profile: ['readAll'] })
  })

  it('does not mutate the input roles', () => {
    const driftedReader: V3GroupRole = { name: 'reader', permissions: {} }
    const specReader: V3GroupRole = { name: 'reader', permissions: { profile: ['readAll'] } }
    const diff = diffGroupContract({ roles: [specReader] }, { roles: [driftedReader] })
    mergeGroupRolesForReconcile([driftedReader], [specReader], diff)
    expect(driftedReader.permissions).toEqual({})
  })
})

describe('findDanglingGrants (pure — the generic contract-health invariant)', () => {
  const OWNER: V3GroupRole = { name: 'owner', permissions: { '*': ['readAll'] } }
  const MEMBER: V3GroupRole = { name: 'member', permissions: { posts: ['readAll'] } }

  it('reports a member row that names an undefined role (the followers `reader` bug)', () => {
    // The contract defines owner + member, but a member row names `reader`
    // (undefined) — the grant is inert. The generic check catches it with no
    // app spec.
    const dangling = findDanglingGrants(
      [OWNER, MEMBER],
      [{ member_key: 'alice', role: 'owner' }, { member_key: 'anyone', role: 'reader' }],
    )
    expect(dangling).toEqual([{ member_key: 'anyone', role: 'reader' }])
  })

  it('reports nothing when every member row names a defined role', () => {
    const dangling = findDanglingGrants(
      [OWNER, MEMBER],
      [{ member_key: 'alice', role: 'owner' }, { member_key: 'bob', role: 'member' }],
    )
    expect(dangling).toEqual([])
  })

  it('ignores rows with an empty role', () => {
    const dangling = findDanglingGrants([OWNER], [{ member_key: 'alice', role: '' }])
    expect(dangling).toEqual([])
  })

  it('handles undefined roles/members', () => {
    expect(findDanglingGrants(undefined, [{ member_key: 'a', role: 'x' }])).toEqual([{ member_key: 'a', role: 'x' }])
    expect(findDanglingGrants([OWNER], undefined)).toEqual([])
  })
})

// ── OAuth 2.0 delegated access (D92, O10) ───────────────────────────────────

describe('v3 client — oauth (D92 O10)', () => {
  let w: V3Client
  const tokenResponse = {
    access_token: 'delegated-jwt',
    token_type: 'Bearer',
    expires_in: 5184000,
    refresh_token: 'refresh-abc',
  }

  function makeDelegatedJwt(payload: Record<string, unknown>): string {
    return `h.${btoa(JSON.stringify(payload))}.s`
  }

  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(token, 'readTokenCookie').mockReturnValue(null)
    vi.spyOn(token, 'decodeJwt').mockReturnValue({ username: 'alice', provider: 'api.localhost', site: 'web10' } as any)
    vi.spyOn(token, 'setTokenCookie').mockImplementation(() => {})
    vi.spyOn(token, 'scrubTokenCookie').mockImplementation(() => {})
    vi.spyOn(http, 'authPost').mockResolvedValue(tokenResponse as any)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }))
    w = createV3Client({ apiOrigin: 'http://api.localhost' })
  })

  it('exposes the oauth surface', () => {
    expect(w.oauth).toBeDefined()
    expect(w.oauth.authorize).toBeTypeOf('function')
    expect(w.oauth.exchangeCode).toBeTypeOf('function')
    expect(w.oauth.refresh).toBeTypeOf('function')
    expect(w.oauth.getRefreshToken).toBeTypeOf('function')
    expect(w.oauth.setRefreshToken).toBeTypeOf('function')
  })

  describe('authorize', () => {
    it('builds the consent URL with the required params (openPopup=false)', async () => {
      const res = await w.oauth.authorize({
        clientId: 'muse-connector',
        redirectUri: 'https://muse.example.com/callback', scope: 'posts:create',
        state: 'xyz',
        openPopup: false,
      })
      expect(res).toHaveProperty('url')
      const url = new URL((res as { url: string }).url)
      // The consent screen lives on the authenticator host (api → auth swap).
      expect(url.host).toBe('auth.localhost')
      expect(url.searchParams.get('oauth')).toBe('1')
      expect(url.searchParams.get('client_id')).toBe('muse-connector')
      expect(url.searchParams.get('redirect_uri')).toBe('https://muse.example.com/callback')
      expect(url.searchParams.get('response_type')).toBe('code')
      expect(url.searchParams.get('state')).toBe('xyz')
    })

    it('omits state when not provided', async () => {
      const res = await w.oauth.authorize({
        clientId: 'muse-connector',
        redirectUri: 'https://muse.example.com/callback', scope: 'posts:create',
        openPopup: false,
      })
      const url = new URL((res as { url: string }).url)
      expect(url.searchParams.has('state')).toBe(false)
    })

    it('honors an explicit authOrigin override', async () => {
      const res = await w.oauth.authorize({
        clientId: 'muse-connector',
        redirectUri: 'https://muse.example.com/callback', scope: 'posts:create',
        authOrigin: 'https://auth.custom.app',
        openPopup: false,
      })
      expect((res as { url: string }).url).toContain('https://auth.custom.app/')
    })

    it('throws on a missing clientId / redirectUri', () => {
      expect(() =>
        w.oauth.authorize({ clientId: '', redirectUri: 'https://x.example.com/cb', openPopup: false }),
      ).toThrow(/clientId is required/)
      expect(() =>
        w.oauth.authorize({ clientId: 'muse', redirectUri: '', openPopup: false }),
      ).toThrow(/redirectUri is required/)
    })

    it('resolves { code, state } when the popup lands on the callback with ?code=', async () => {
      vi.useFakeTimers()
      const popup = { closed: false, location: { href: 'about:blank' } } as unknown as Window
      const openSpy = vi.spyOn(window, 'open').mockReturnValue(popup)
      const p = w.oauth.authorize({
        clientId: 'muse-connector',
        redirectUri: 'https://muse.example.com/callback', scope: 'posts:create',
        state: 'xyz',
      })
      p.catch(() => {}) // keep the promise handled across the fake-timer ticks
      // Let the first poll tick run against about:blank.
      await vi.advanceTimersByTimeAsync(600)
      // The user approves — the popup navigates to the callback with the code.
      popup.location.href = 'https://muse.example.com/callback?code=the-code&state=xyz'
      await vi.advanceTimersByTimeAsync(600)
      await expect(p).resolves.toEqual({ code: 'the-code', state: 'xyz' })
      expect(openSpy).toHaveBeenCalledWith(
        expect.stringContaining('auth.localhost/?'),
        'web10-oauth-consent',
        expect.any(String),
      )
      vi.useRealTimers()
    })

    it('rejects when the user denies (?error=access_denied)', async () => {
      vi.useFakeTimers()
      const popup = { closed: false, location: { href: 'about:blank' } } as unknown as Window
      vi.spyOn(window, 'open').mockReturnValue(popup)
      const p = w.oauth.authorize({
        clientId: 'muse-connector',
        redirectUri: 'https://muse.example.com/callback', scope: 'posts:create',
      })
      p.catch(() => {}) // keep the rejection handled even if the assertion below changes
      await vi.advanceTimersByTimeAsync(600)
      popup.location.href = 'https://muse.example.com/callback?error=access_denied&state=xyz'
      await vi.advanceTimersByTimeAsync(600)
      await expect(p).rejects.toThrow(/Consent denied by the user/)
      vi.useRealTimers()
    })

    it('rejects when the popup is blocked', async () => {
      vi.spyOn(window, 'open').mockReturnValue(null as unknown as Window)
      await expect(
        w.oauth.authorize({ clientId: 'muse-connector', redirectUri: 'https://muse.example.com/callback', scope: 'posts:create' }),
      ).rejects.toThrow(/Popup blocked/)
    })

    it('rejects on timeout when nothing happens', async () => {
      vi.useFakeTimers()
      const popup = { closed: false, location: { href: 'about:blank' } } as unknown as Window
      vi.spyOn(window, 'open').mockReturnValue(popup)
      const p = w.oauth.authorize({
        clientId: 'muse-connector',
        redirectUri: 'https://muse.example.com/callback', scope: 'posts:create',
        timeoutMs: 1000,
      })
      p.catch(() => {}) // keep the rejection handled even if the assertion below changes
      await vi.advanceTimersByTimeAsync(1100)
      await expect(p).rejects.toThrow(/Consent timed out/)
      vi.useRealTimers()
    })
  })

  describe('exchangeCode', () => {
    it('throws on a missing code or clientSecret', () => {
      expect(() => w.oauth.exchangeCode('', 'https://x.example.com/cb', { clientSecret: 's' })).toThrow(
        /code is required/,
      )
      expect(() => w.oauth.exchangeCode('c', 'https://x.example.com/cb', { clientSecret: '' })).toThrow(
        /clientSecret is required/,
      )
    })

    it('posts the authorization_code grant and stores the tokens', async () => {
      // A delegated token is already in use (its client_id claim names the client).
      const delegated = makeDelegatedJwt({
        username: 'alice',
        provider: 'api.localhost',
        site: 'web10',
        expires: '2999-01-01T00:00:00',
        client_id: 'muse-connector',
      })
      vi.spyOn(token, 'decodeJwt').mockReturnValue(JSON.parse(atob(delegated.split('.')[1])) as any)
      w.setToken(delegated)

      const res = await w.oauth.exchangeCode('the-code', 'https://muse.example.com/callback', { clientSecret: 'sec' })
      expect(res).toEqual(tokenResponse)
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/oauth/token',
        {
          grant_type: 'authorization_code',
          client_id: 'muse-connector',
          client_secret: 'sec',
          code: 'the-code',
          redirect_uri: 'https://muse.example.com/callback',
        },
      )
      // The access token is installed + the refresh token stored.
      expect(w.readToken()).not.toBeNull()
      expect(w.oauth.getRefreshToken()).toBe('refresh-abc')
    })

    it('throws without a delegated token in use', () => {
      vi.spyOn(token, 'decodeJwt').mockReturnValue({ username: 'alice', provider: 'api.localhost' } as any)
      expect(() =>
        w.oauth.exchangeCode('the-code', 'https://muse.example.com/callback', { clientSecret: 'sec' }),
      ).toThrow(/No delegated token in use/)
    })
  })

  describe('refresh', () => {
    it('throws when the clientSecret is missing', () => {
      expect(() => w.oauth.refresh({} as any)).toThrow(/clientSecret is required/)
    })

    it('throws without a stored refresh token', () => {
      vi.spyOn(token, 'cookieDict').mockReturnValue({}) // no refresh_token cookie
      const fresh = createV3Client({ apiOrigin: 'http://api.localhost' })
      const delegated = makeDelegatedJwt({
        username: 'alice',
        provider: 'api.localhost',
        site: 'web10',
        expires: '2999-01-01T00:00:00',
        client_id: 'muse-connector',
      })
      vi.spyOn(token, 'decodeJwt').mockReturnValue(JSON.parse(atob(delegated.split('.')[1])) as any)
      fresh.setToken(delegated)
      expect(() => fresh.oauth.refresh({ clientSecret: 'sec' })).toThrow(/No refresh token stored/)
    })

    it('posts the refresh_token grant and rotates the stored pair', async () => {
      const delegated = makeDelegatedJwt({
        username: 'alice',
        provider: 'api.localhost',
        site: 'web10',
        expires: '2999-01-01T00:00:00',
        client_id: 'muse-connector',
      })
      vi.spyOn(token, 'decodeJwt').mockReturnValue(JSON.parse(atob(delegated.split('.')[1])) as any)
      w.setToken(delegated)
      w.oauth.setRefreshToken('old-refresh')

      vi.spyOn(http, 'authPost').mockResolvedValueOnce({
        access_token: 'new-delegated-jwt',
        token_type: 'Bearer',
        expires_in: 5184000,
        refresh_token: 'new-refresh',
      } as any)

      const res = await w.oauth.refresh({ clientSecret: 'sec' })
      expect(res.refresh_token).toBe('new-refresh')
      expect(http.authPost).toHaveBeenCalledWith(
        'http://api.localhost/v3/oauth/token',
        {
          grant_type: 'refresh_token',
          client_id: 'muse-connector',
          client_secret: 'sec',
          refresh_token: 'old-refresh',
        },
      )
      // Rotation: the new refresh token replaces the old one.
      expect(w.oauth.getRefreshToken()).toBe('new-refresh')
    })

    it('surfaces the node invalid_grant error (replayed token → family killed)', async () => {
      const delegated = makeDelegatedJwt({
        username: 'alice',
        provider: 'api.localhost',
        site: 'web10',
        expires: '2999-01-01T00:00:00',
        client_id: 'muse-connector',
      })
      vi.spyOn(token, 'decodeJwt').mockReturnValue(JSON.parse(atob(delegated.split('.')[1])) as any)
      w.setToken(delegated)
      w.oauth.setRefreshToken('stolen-refresh')

      vi.spyOn(http, 'authPost').mockRejectedValueOnce(new (http.Web10Error as any)('invalid_grant', 400))
      await expect(w.oauth.refresh({ clientSecret: 'sec' })).rejects.toThrow(/invalid_grant/)
    })
  })

  describe('refresh-token storage', () => {
    it('setRefreshToken stores + getRefreshToken returns it', () => {
      w.oauth.setRefreshToken('rt-123')
      expect(w.oauth.getRefreshToken()).toBe('rt-123')
    })

    it('setRefreshToken(null) clears it', () => {
      w.oauth.setRefreshToken('rt-123')
      w.oauth.setRefreshToken(null)
      expect(w.oauth.getRefreshToken()).toBeNull()
    })
  })
})

describe('fast indexes', () => {
  const setup = () => createV3Client({ apiOrigin: 'http://api.localhost', token: makeJwt({ username: 'alice' }) })

  it('declares, lists and removes through the node', async () => {
    const send = vi.spyOn(http, 'authPost').mockResolvedValue({ service: 'reviews', indexes: [] })
    const w = setup()
    await w.declareIndexes('reviews', { by_product: { by: ['product_id'], sum: 'stars' } })
    await w.listIndexes('reviews')
    await w.removeIndex('reviews', 'by_product')
    expect(send.mock.calls.map(([url]) => url.split('/v3/')[1])).toEqual(['indexes/declare', 'indexes/list', 'indexes/remove'])
    expect(send.mock.calls[0][1]).toMatchObject({ service: 'reviews', indexes: { by_product: { by: ['product_id'], sum: 'stars' } } })
    expect(send.mock.calls[1][1]).not.toHaveProperty('token')
  })

  it('sends explain and prepare.documents', async () => {
    const send = vi.spyOn(http, 'authPost').mockResolvedValue({ rows: [], count: 0 })
    await setup().query('SELECT doc_id, author_key FROM reviews.newest', { explain: true, prepare: { documents: true } })
    expect(send.mock.calls.at(-1)![1]).toMatchObject({ explain: true, prepare: { documents: true } })
  })

  it('falls back when an index is missing and does not ask again right away', async () => {
    const w = setup()
    const fast = vi.fn().mockRejectedValue(new Web10Error('still building', 409))
    expect(await w.indexed('counts', fast, async () => 'plain')).toBe('plain')
    expect(await w.indexed('counts', fast, async () => 'plain')).toBe('plain')
    expect(fast).toHaveBeenCalledTimes(1)
    expect(await w.indexed('other', async () => 'fast', async () => 'plain')).toBe('fast')
  })

  it('does not hide a node or network failure behind the plain query', async () => {
    const plain = vi.fn()
    await expect(setup().indexed('counts', async () => { throw new Web10Error('down', 500) }, plain)).rejects.toThrow('down')
    await expect(setup().indexed('counts', async () => { throw new TypeError('Failed to fetch') }, plain)).rejects.toThrow('fetch')
    expect(plain).not.toHaveBeenCalled()
  })
})

describe('reviews (D133)', () => {
  const setup = () => createV3Client({ apiOrigin: 'https://api.test', token: 'tok' })

  it('sends review queue, decision, and my-reviews payloads', async () => {
    const send = vi.spyOn(http, 'authPost').mockReset().mockResolvedValue({ items: [], next_offset: null })
    const w = setup()
    await w.reviewQueue({ group_id: 'g1', service: 'shop_listings', status: 'pending', limit: 20, offset: 0 })
    await w.decideReview('doc-1', ['g1'], 'approve', { version: '2027-01-01T00:00:00+00:00', note: 'Looks good' })
    await w.myReviews({ service: 'shop_listings', status: 'rejected' })
    expect(send.mock.calls.map(([url]) => url.split('/v3/')[1])).toEqual([
      'reviews/queue',
      'reviews/decide',
      'reviews/mine',
    ])
    expect(send.mock.calls[0][1]).toMatchObject({ group_id: 'g1', service: 'shop_listings', status: 'pending', limit: 20, offset: 0 })
    expect(send.mock.calls[1][1]).toMatchObject({ doc_id: 'doc-1', group_ids: ['g1'], decision: 'approve', version: '2027-01-01T00:00:00+00:00', note: 'Looks good' })
    expect(send.mock.calls[2][1]).toMatchObject({ service: 'shop_listings', status: 'rejected' })
  })
})
