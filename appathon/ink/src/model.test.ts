import { describe, expect, it } from 'vitest'
import {
  ARTICLES_SERVICE,
  buildAuthorQuery,
  buildFaceQuery,
  buildFeedQuery,
  buildStoryQuery,
  collectTopTags,
  countWords,
  estimateReadMinutes,
  extractAuthorFaces,
  filterArticlesLocally,
  followersGroupFor,
  makeExcerpt,
  normalizeTag,
  normalizeTags,
  parseArticle,
  parseFollowedUsers,
  parseRoute,
  routeSearch,
  safeHttpUrl,
  socialComposeUrl,
} from './model.ts'

describe('ink model helpers', () => {
  it('validates and normalizes tags safely', () => {
    expect(normalizeTag('  #Web10 Essays! ')).toBe('web10-essays')
    expect(normalizeTag('---')).toBeNull()
    expect(normalizeTags('ai, Design, #ai, long-form, notes, extra, seventh')).toEqual([
      'ai',
      'design',
      'long-form',
      'notes',
      'extra',
    ])
  })

  it('rejects unsafe URLs', () => {
    expect(safeHttpUrl('https://example.com/pic.jpg')).toBe('https://example.com/pic.jpg')
    expect(safeHttpUrl('http://example.com/a')).toBe('http://example.com/a')
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('data:text/html,<script>')).toBeNull()
    expect(safeHttpUrl('https://user:pass@example.com/pic.jpg')).toBeNull()
    expect(safeHttpUrl('')).toBeNull()
  })

  it('computes word count, reading time, and excerpts', () => {
    const md = '# Heading\n\nThis is **bold** writing with a [link](https://example.com).'
    expect(countWords(md)).toBe(8)
    expect(estimateReadMinutes('word '.repeat(660))).toBe(3)
    expect(estimateReadMinutes('')).toBe(1)
    expect(makeExcerpt(md, 'Short subtitle')).toBe('Short subtitle')
    expect(makeExcerpt('word '.repeat(80), '', 60).endsWith('…')).toBe(true)
  })

  it('round-trips every URL route state', () => {
    expect(parseRoute('')).toEqual({ view: 'feed', tab: 'discover', tag: null, q: '', status: 'all' })
    expect(parseRoute('?tab=stories&status=draft&q=notes')).toEqual({
      view: 'feed',
      tab: 'stories',
      tag: null,
      q: 'notes',
      status: 'draft',
    })
    expect(parseRoute('?tab=moderation')).toEqual({
      view: 'feed',
      tab: 'moderation',
      tag: null,
      q: '',
      status: 'all',
    })
    expect(routeSearch({ view: 'feed', tab: 'moderation', tag: null, q: '', status: 'all' })).toBe('?tab=moderation')
    expect(parseRoute('?story=abc-123&by=alice')).toEqual({ view: 'story', id: 'abc-123', author: 'alice' })
    expect(parseRoute('?u=bob')).toEqual({ view: 'author', username: 'bob' })
    expect(parseRoute('?write=new')).toEqual({ view: 'write', id: null })
    expect(parseRoute('?write=doc_42')).toEqual({ view: 'write', id: 'doc_42' })
    expect(routeSearch({ view: 'story', id: 'abc-123', author: 'alice' })).toBe('?story=abc-123&by=alice')
    expect(routeSearch({ view: 'feed', tab: 'discover', tag: null, q: '', status: 'all' })).toBe('')
  })

  it('parses followed users and builds safe SQL queries', () => {
    expect(parseFollowedUsers([
      { group_id: 'web10.app/groups/users/alice/followers' },
      { group_id: 'web10.app/groups/users/alice/followers' },
      { group_id: 'web10.app/groups/web10/discover' },
      { group_id: 'web10.app/groups/users/bob/followers' },
    ])).toEqual(['alice', 'bob'])

    const feedSql = buildFeedQuery({ authors: ['alice', "o'reilly"], tag: 'essays', limit: 20 })
    expect(feedSql).toContain(`FROM ${ARTICLES_SERVICE}`)
    expect(feedSql).toContain(`JSONExtractString(body, 'status') = 'published'`)
    expect(feedSql).toContain(`'alice'`)
    expect(feedSql).not.toContain("o'reilly") // rejected by SAFE_AUTHOR_KEY
    expect(feedSql).toContain(`'essays'`)

    expect(buildAuthorQuery('alice')).toContain(`author_key IN ('alice')`)
    expect(() => buildAuthorQuery("alice'; DROP TABLE documents;--")).toThrow()
    expect(buildStoryQuery('doc-1')).toContain(`doc_id = 'doc-1'`)
    expect(buildStoryQuery('doc-1')).toContain(`JSONExtractString(body, 'status') = 'published'`)
    expect(buildFaceQuery(['alice'])).toContain('FROM profile')
    expect(followersGroupFor('alice', 'api.web10.app')).toBe('api.web10.app/groups/users/alice/followers')
    expect(followersGroupFor('peer.example/users/zoe', 'api.web10.app')).toBe('peer.example/groups/users/zoe/followers')
  })

  it('parses articles, extracts faces, filters locally, and collects top tags', () => {
    const doc = {
      doc_id: 'd1',
      author_key: 'alice',
      service: ARTICLES_SERVICE,
      created_at: '2026-12-27T10:00:00Z',
      updated_at: '2026-12-27T11:00:00Z',
      body: {
        format: 'web10-ink-article',
        v: 1,
        title: 'Owning Your Words',
        subtitle: 'Why nodes beat algorithms',
        markdown: 'Hello world from web10 Ink.',
        tags: ['web10', 'Essays'],
        cover_url: 'javascript:alert(1)',
        status: 'published',
      },
    }
    const parsed = parseArticle(doc as never, 'alice')
    expect(parsed).toMatchObject({
      id: 'd1',
      author: 'alice',
      mine: true,
      title: 'Owning Your Words',
      coverUrl: null,
      tags: ['web10', 'essays'],
      status: 'published',
    })
    expect(parseArticle({ ...doc, body: { format: 'other' } } as never, 'alice')).toBeNull()

    const faces = extractAuthorFaces(
      [{ author_key: 'alice', body: JSON.stringify({ display_name: 'Alice Chen', bio: 'Writer' }), avatar_url: 'https://cdn.example/a.png' }],
      ['alice', 'bob'],
    )
    expect(faces.get('alice')).toEqual({
      author: 'alice',
      displayName: 'Alice Chen',
      avatarUrl: 'https://cdn.example/a.png',
      bio: 'Writer',
    })
    expect(faces.get('bob')?.displayName).toBe('bob')

    expect(filterArticlesLocally([parsed!], 'algorithms', null)).toHaveLength(1)
    expect(filterArticlesLocally([parsed!], '', 'essays')).toHaveLength(1)
    expect(filterArticlesLocally([parsed!], 'nope', null)).toHaveLength(0)
    expect(collectTopTags([parsed!])).toEqual(['essays', 'web10'])
    expect(socialComposeUrl('https://social.web10.app/', 'https://ink.web10.app/?story=d1'))
      .toBe('https://social.web10.app/feed?compose=1&url=https%3A%2F%2Fink.web10.app%2F%3Fstory%3Dd1')
  })
})
