import { describe, expect, it } from 'vitest'
import { knobsKey, powerMeanRanking } from './ranking'

const mix = { likes: { total: 'reactions.by_target', where: 'like' }, comments: { total: 'comments.by_post' } }

describe('powerMeanRanking', () => {
  it('keeps one list for settings that rank the same', () => {
    const { spec, key } = powerMeanRanking({ groups: ['board'], mix })
    expect(spec.settings).toHaveLength(127) // of 216
    expect(key({ likes: 1, comments: 1, freshness: 2 })).toBe(key({ likes: 4, comments: 4, freshness: 2 }))
    expect(key({ likes: 1, comments: 1, freshness: 2 })).not.toBe(key({ likes: 1, comments: 1, freshness: 4 }))
    // With nothing to mix, every speed is newest first.
    expect(key({ likes: 0, comments: 0, freshness: 0 })).toBe(key({ likes: 0, comments: 0, freshness: 8 }))
  })

  it('has a list for every position it offers', () => {
    const { spec, key } = powerMeanRanking({ groups: ['board'], mix, steps: 4, freshness: [0, 1], character: [-1, 0, 1] })
    const kept = new Set(spec.settings.map(knobsKey))
    for (let likes = 0; likes < 4; likes++) for (let comments = 0; comments < 4; comments++)
      for (const freshness of [0, 1]) for (const character of [-1, 0, 1])
        expect(kept).toContain(key({ likes, comments, freshness, character }))
  })

  it('refuses more than 1,024 positions', () => {
    expect(() => powerMeanRanking({ groups: ['board'], mix, steps: 16, freshness: [0, 1, 2, 4, 8] })).toThrow('1280 knob settings')
  })

  it('writes the same text for the same setting', () => {
    expect(knobsKey({ b: 0.5, a: -0 })).toBe('{"a":0,"b":0.5}')
  })
})
