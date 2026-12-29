import { describe, expect, it } from 'vitest'
import { cleanShareUrl, socialComposeUrl } from './share'

describe('shared share helpers', () => {
  it('builds a safe pre-filled web10 Social compose URL', () => {
    const out = socialComposeUrl(
      'https://social.web10.app/',
      'https://games.web10.app/games/web10-worlds/?join=alice~abc12345',
      'Check out my world!',
    )
    expect(out).toBe(
      'https://social.web10.app/feed?compose=1&url=https%3A%2F%2Fgames.web10.app%2Fgames%2Fweb10-worlds%2F%3Fjoin%3Dalice%7Eabc12345&text=Check+out+my+world%21',
    )
  })

  it('omits empty text and clamps overly long share captions', () => {
    expect(socialComposeUrl('https://social.web10.app', 'https://games.web10.app/games/2048/', '   ')).toBe(
      'https://social.web10.app/feed?compose=1&url=https%3A%2F%2Fgames.web10.app%2Fgames%2F2048%2F',
    )
    const longUrl = new URL(socialComposeUrl('https://social.web10.app', 'https://games.web10.app/games/2048/', 'x'.repeat(400)))
    expect(longUrl.searchParams.get('text')?.length).toBe(280)
  })

  it('strips ephemeral embed/help/hash parameters while preserving game state params', () => {
    expect(cleanShareUrl('https://games.web10.app/games/web10-worlds/?join=alice~abc12345&embed=1&view=how-to-play#top')).toBe(
      'https://games.web10.app/games/web10-worlds/?join=alice%7Eabc12345',
    )
    expect(cleanShareUrl('https://games.web10.app/games/logic-grid/?size=large&seed=99&view=play')).toBe(
      'https://games.web10.app/games/logic-grid/?size=large&seed=99',
    )
  })
})
