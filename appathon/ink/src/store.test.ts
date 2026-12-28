import { describe, expect, it, vi } from 'vitest'
import { InkStore, type InkClient } from './store.ts'
import { ARTICLES_SERVICE } from './model.ts'

function fakeClient(): InkClient {
  return {
    read: vi.fn(async () => []),
    readById: vi.fn(async () => { throw Object.assign(new Error('not found'), { status: 404 }) }),
    create: vi.fn(async () => ({ doc_id: 'new-doc-1' })),
    update: vi.fn(async () => ({})),
    delete: vi.fn(async () => ({})),
    documentAttachment: vi.fn(async () => ({})),
    createGroup: vi.fn(async () => ({})),
    getMyGroups: vi.fn(async () => [{ group_id: 'api.web10.app/groups/users/bob/followers' }]),
  }
}

describe('InkStore', () => {
  it('fetches Discover and public faces without any Authorization header', async () => {
    const http = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body))
      expect((init?.headers as Record<string, string>)?.Authorization).toBeUndefined()
      if (payload.prepare?.face) {
        return new Response(JSON.stringify({
          rows: [{ author_key: 'alice', body: { display_name: 'Alice' }, avatar_url: 'https://cdn.example/a.png' }],
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        rows: [{
          doc_id: 'story-1',
          author_key: 'alice',
          created_at: '2026-12-27T10:00:00Z',
          updated_at: '2026-12-27T10:00:00Z',
          body: { format: 'web10-ink-article', v: 1, title: 'Hello Ink', subtitle: 'Sub', markdown: 'Body text', tags: ['intro'], status: 'published' },
        }],
      }), { status: 200 })
    })

    const store = new InkStore(null, null, 'https://api.web10.app', http as typeof fetch)
    const list = await store.fetchDiscover()
    expect(list).toHaveLength(1)
    expect(list[0]?.title).toBe('Hello Ink')
    expect(list[0]?.mine).toBe(false)

    const faces = await store.fetchFaces(['alice'])
    expect(faces.get('alice')?.displayName).toBe('Alice')
    expect(faces.get('alice')?.avatarUrl).toBe('https://cdn.example/a.png')

    const story = await store.fetchStory('story-1')
    expect(story.id).toBe('story-1')
  })

  it('creates private drafts in home group and attaches Discover only when published', async () => {
    const client = fakeClient()
    const store = new InkStore(client, { username: 'alice', provider: 'api.web10.app' }, 'https://api.web10.app')

    const draft = await store.saveDraft(null, {
      title: 'My Draft',
      subtitle: 'Notes',
      markdown: 'Still writing',
      tags: ['drafts'],
      coverUrl: null,
    })
    expect(client.createGroup).toHaveBeenCalledWith(
      'web10-ink',
      'invite_only',
      expect.any(Array),
      [{ member_key: 'alice', role: 'owner' }],
    )
    expect(client.create).toHaveBeenCalledWith(
      ARTICLES_SERVICE,
      expect.objectContaining({ status: 'draft', title: 'My Draft' }),
      { groups: ['api.web10.app/groups/users/alice/web10-ink'] },
    )
    expect(draft.status).toBe('draft')

    const published = await store.publish(draft, {
      title: 'My Story',
      subtitle: 'Ready',
      markdown: 'Published body',
      tags: ['essays'],
      coverUrl: null,
    })
    expect(client.update).toHaveBeenCalledWith(
      'new-doc-1',
      expect.objectContaining({ status: 'published', title: 'My Story' }),
    )
    expect(client.documentAttachment).toHaveBeenCalledWith(
      'new-doc-1',
      'api.web10.app/groups/web10/discover',
      { attached: true },
    )
    expect(published.status).toBe('published')

    const unpublished = await store.unpublish(published)
    expect(client.documentAttachment).toHaveBeenCalledWith(
      'new-doc-1',
      'api.web10.app/groups/web10/discover',
      { attached: false },
    )
    expect(unpublished.status).toBe('draft')

    await store.remove(unpublished)
    expect(client.delete).toHaveBeenCalledWith('new-doc-1')
  })

  it('fetches Following feed filtered to followed authors', async () => {
    const client = fakeClient()
    const http = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body))
      expect(payload.sql).toContain(`author_key IN ('bob')`)
      return new Response(JSON.stringify({ rows: [] }), { status: 200 })
    })
    const store = new InkStore(client, { username: 'alice', provider: 'api.web10.app' }, 'https://api.web10.app', http as typeof fetch)
    const res = await store.fetchFollowing()
    expect(res).toEqual({ articles: [], followedCount: 1 })
  })
})
