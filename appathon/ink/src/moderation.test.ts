import { describe, expect, it, vi } from 'vitest'
import {
  InkModeration,
  formatFlagReason,
  hiddenStoryMarkdown,
  hiddenStoryTitle,
} from './moderation.ts'
import { ARTICLES_SERVICE } from './model.ts'

describe('InkModeration', () => {
  it('returns false from checkAdmin when signed out or non-admin', async () => {
    const http = vi.fn(async () => new Response(JSON.stringify({ admin: false }), { status: 200 }))
    const signedOut = new InkModeration({
      apiOrigin: 'https://api.web10.app',
      provider: 'api.web10.app',
      http: http as typeof fetch,
      getToken: () => null,
    })
    expect(await signedOut.checkAdmin()).toBe(false)
    expect(http).not.toHaveBeenCalled()

    const nonAdmin = new InkModeration({
      apiOrigin: 'https://api.web10.app',
      provider: 'api.web10.app',
      http: http as typeof fetch,
      getToken: () => 'tok-user',
    })
    expect(await nonAdmin.checkAdmin()).toBe(false)
    expect(http).toHaveBeenCalledWith(
      'https://api.web10.app/am_admin',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ token: 'tok-user' }),
      }),
    )
  })

  it('calls moderation endpoints filtered to web10_ink_articles and never calls ban', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const http = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      calls.push({ url: u, body })

      if (u.endsWith('/am_admin')) {
        return new Response(JSON.stringify({ admin: true }), { status: 200 })
      }
      if (u.endsWith('/config')) {
        return new Response(JSON.stringify({
          moderation_enabled: true,
          auto_moderate: true,
          sensitive_words: ['zorbax'],
          auto_hide_users: ['coolguydavid'],
        }), { status: 200 })
      }
      if (u.endsWith('/config/update')) {
        return new Response(JSON.stringify({ status: 'updated' }), { status: 200 })
      }
      if (u.endsWith('/v3/moderation/flags')) {
        return new Response(JSON.stringify({
          flags: [{
            username: 'coolguydavid',
            flag_count: 1,
            last_flagged: '2026-12-28T10:00:00Z',
            matched_words: ['zorbax'],
            doc_ids: ['kerrigan-1'],
          }],
        }), { status: 200 })
      }
      if (u.endsWith('/v3/groups/hidden')) {
        return new Response(JSON.stringify({
          hidden: [
            {
              doc_id: 'kerrigan-1',
              author_key: 'coolguydavid',
              hidden_at: '2026-12-28T11:00:00Z',
              moderator_key: 'admin',
              service: ARTICLES_SERVICE,
              body: { title: 'Flagged story', markdown: 'body text' },
            },
            {
              doc_id: 'social-post-1',
              author_key: 'bob',
              hidden_at: '2026-12-28T11:00:00Z',
              moderator_key: 'admin',
              service: 'posts',
              body: { text: 'not an ink story' },
            },
          ],
        }), { status: 200 })
      }
      if (u.endsWith('/v3/groups/hide')) {
        return new Response(JSON.stringify({ status: 'hidden' }), { status: 200 })
      }
      if (u.endsWith('/v3/groups/unhide')) {
        return new Response(JSON.stringify({ status: 'restored' }), { status: 200 })
      }
      if (u.endsWith('/v3/moderation/auto-hide')) {
        return new Response(JSON.stringify({
          auto_hide_users: body.hide ? ['coolguydavid'] : [],
        }), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    const mod = new InkModeration({
      apiOrigin: 'https://api.web10.app',
      provider: 'api.web10.app',
      http: http as typeof fetch,
      getToken: () => 'tok-admin',
    })

    expect(await mod.checkAdmin()).toBe(true)

    const cfg = await mod.getSettings()
    expect(cfg).toEqual({
      moderation_enabled: true,
      auto_moderate: true,
      sensitive_words: ['zorbax'],
      auto_hide_users: ['coolguydavid'],
    })

    await mod.saveSettings({ auto_moderate: false })
    expect(calls.at(-1)?.url).toBe('https://api.web10.app/config/update')
    expect(calls.at(-1)?.body).toEqual({ token: { token: 'tok-admin' }, update: { auto_moderate: false } })

    const flags = await mod.readFlags()
    expect(flags).toHaveLength(1)
    expect(flags[0]?.doc_ids).toEqual(['kerrigan-1'])
    expect(calls.at(-1)?.body).toEqual({ service: ARTICLES_SERVICE, token: 'tok-admin' })

    const hidden = await mod.readHiddenStories()
    // Filters out non-Ink docs defensively even if a node ignores service.
    expect(hidden.map((h) => h.doc_id)).toEqual(['kerrigan-1'])
    expect(calls.at(-1)?.body).toEqual({
      group_id: 'api.web10.app/groups/web10/discover',
      service: ARTICLES_SERVICE,
      token: 'tok-admin',
    })

    await mod.hideStory('kerrigan-1')
    expect(calls.at(-1)?.url).toBe('https://api.web10.app/v3/groups/hide')
    expect(calls.at(-1)?.body).toEqual({
      group_id: 'api.web10.app/groups/web10/discover',
      doc_id: 'kerrigan-1',
      token: 'tok-admin',
    })

    await mod.unhideStory('kerrigan-1')
    expect(calls.at(-1)?.url).toBe('https://api.web10.app/v3/groups/unhide')

    expect(await mod.setUserAutoHidden('coolguydavid', true)).toEqual(['coolguydavid'])
    expect(await mod.setUserAutoHidden('coolguydavid', false)).toEqual([])

    // Node-level bans stay out of Ink.
    expect(calls.some((c) => c.url.includes('/ban'))).toBe(false)
  })

  it('formats titles, markdown, and flag reasons cleanly', () => {
    expect(hiddenStoryTitle({
      doc_id: 'd1',
      author_key: 'a',
      hidden_at: '',
      moderator_key: 'node',
      service: ARTICLES_SERVICE,
      body: { title: 'My Story', markdown: 'Hello' },
    })).toBe('My Story')
    expect(hiddenStoryTitle({
      doc_id: 'd2',
      author_key: 'a',
      hidden_at: '',
      moderator_key: 'node',
      service: ARTICLES_SERVICE,
      body: {},
    })).toBe('Untitled story')
    expect(hiddenStoryMarkdown({
      doc_id: 'd1',
      author_key: 'a',
      hidden_at: '',
      moderator_key: 'node',
      service: ARTICLES_SERVICE,
      body: { markdown: 'Hello world' },
    })).toBe('Hello world')
    expect(formatFlagReason(['auto_hide_users', 'zorbax'])).toBe('Hidden author list, zorbax')
    expect(formatFlagReason([])).toBe('Flagged')
  })
})

describe('InkModeration reviews (D133)', () => {
  it('scopes review queue, decide, and mine calls to web10_ink_articles and discover', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const http = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) })
      return new Response(JSON.stringify({ items: [], groups: {} }), { status: 200 })
    })
    const mod = new InkModeration({
      apiOrigin: 'https://api.web10.app',
      provider: 'api.web10.app',
      http: http as typeof fetch,
      getToken: () => 'tok-admin',
    })
    await mod.readReviewQueue('pending')
    await mod.decideReview('doc-1', 'approve', { version: 'v1', note: 'ok' })
    await mod.readMyReviews()
    expect(calls[0]!.url).toBe('https://api.web10.app/v3/reviews/queue')
    expect(calls[0]!.body).toMatchObject({ group_id: 'api.web10.app/groups/web10/discover', service: ARTICLES_SERVICE, status: 'pending' })
    expect(calls[1]!.url).toBe('https://api.web10.app/v3/reviews/decide')
    expect(calls[1]!.body).toMatchObject({ doc_id: 'doc-1', group_ids: ['api.web10.app/groups/web10/discover'], decision: 'approve', version: 'v1', note: 'ok' })
    expect(calls[2]!.url).toBe('https://api.web10.app/v3/reviews/mine')
    expect(calls[2]!.body).toMatchObject({ service: ARTICLES_SERVICE })
  })
})
