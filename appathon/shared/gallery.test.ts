import { afterEach, describe, expect, it, vi } from 'vitest'
import { ART_SERVICE, buildArtworkQuery, extractGalleryFaces, fetchGalleryFaces, safeDataImage } from './gallery'

describe('web10 social gallery helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('builds safe D73 artwork queries and rejects unsafe inputs', () => {
    const everyone = buildArtworkQuery('fractal-maker')
    expect(everyone).toContain(`FROM ${ART_SERVICE}`)
    expect(everyone).toContain("WHERE JSONExtractString(body, 'tool') = 'fractal-maker'")
    expect(everyone).not.toContain('author_key IN')

    const following = buildArtworkQuery('voxel-painter', ['alice', 'bob'])
    expect(following).toContain("AND author_key IN ('alice', 'bob')")
    expect(() => buildArtworkQuery("bad'; DROP")).toThrow()
    expect(() => buildArtworkQuery('art-toys', ["bad'user"])).toThrow()
  })

  it('validates data image thumbnails strictly', () => {
    const ok = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
    expect(safeDataImage(ok)).toBe(ok)
    expect(safeDataImage('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
    expect(safeDataImage('https://example.com/pic.png')).toBeNull()
  })

  it('extracts display names and safe Social avatar URLs from face rows', () => {
    const faces = extractGalleryFaces([
      {
        author_key: 'alice',
        body: JSON.stringify({ display_name: '  Alice Vance  ' }),
        avatar_url: 'https://media.web10.app/alice.jpg',
      },
      {
        author_key: 'bob',
        body: { display_name: 'Bob' },
        avatar_url: 'javascript:alert(1)',
      },
      {
        author_key: 'carol',
        body: { display_name: 'Carol' },
        avatar_url: 'https://user:pass@media.web10.app/carol.jpg',
      },
    ])
    expect(faces.get('alice')).toEqual({ display_name: 'Alice Vance', avatar_url: 'https://media.web10.app/alice.jpg' })
    expect(faces.get('bob')).toEqual({ display_name: 'Bob' })
    expect(faces.get('carol')).toEqual({ display_name: 'Carol' })
  })

  it('omits app tokens when reading public /followers profile faces', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      rows: [{
        author_key: 'alice',
        body: JSON.stringify({ display_name: 'Alice Vance' }),
        avatar_url: 'https://media.web10.app/alice.jpg',
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetcher)

    const faces = await fetchGalleryFaces('https://api.web10.app', ['alice'], 'api.web10.app')
    expect(faces.get('alice')).toEqual({ display_name: 'Alice Vance', avatar_url: 'https://media.web10.app/alice.jpg' })
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.web10.app/v3/query')
    const payload = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(payload.token).toBeUndefined()
    expect(payload.groups).toEqual(['api.web10.app/groups/users/alice/followers'])
  })
})
