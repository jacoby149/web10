import { describe, expect, it } from 'vitest'
import { ART_SERVICE, buildArtworkQuery, safeDataImage } from './gallery'

describe('web10 social art gallery helpers', () => {
  it('builds safe D73 artwork queries for Everyone and Following', () => {
    const everyone = buildArtworkQuery('voxel-painter')
    expect(everyone).toContain(`FROM ${ART_SERVICE}`)
    expect(everyone).toContain("JSONExtractString(body, 'tool') = 'voxel-painter'")
    expect(everyone).not.toContain('author_key IN')

    const following = buildArtworkQuery('art-toys', ['alice', 'bob'])
    expect(following).toContain("AND author_key IN ('alice', 'bob')")
  })

  it('rejects unsafe tool slugs and author keys', () => {
    expect(() => buildArtworkQuery("bad'; DROP")).toThrow()
    expect(() => buildArtworkQuery('art-toys', ["a'b"])).toThrow()
  })

  it('accepts only bounded base64 image data URLs', () => {
    expect(safeDataImage('data:image/jpeg;base64,/9j/4AAQ')).toBe('data:image/jpeg;base64,/9j/4AAQ')
    expect(safeDataImage('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
    expect(safeDataImage('https://evil.example/a.png')).toBeNull()
  })
})
