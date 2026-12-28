import { describe, expect, it } from 'vitest'
import { buildSocialShareUrl, cleanShareUrl } from './share'

describe('Appathon Social share links', () => {
  it('keeps meaningful deep-link state while stripping transient UI params and hashes', () => {
    expect(cleanShareUrl('https://games.web10.app/games/web10-worlds/?world=island&seed=42&save=abc&panel=create#top'))
      .toBe('https://games.web10.app/games/web10-worlds/?world=island&seed=42&save=abc')
    expect(cleanShareUrl('https://drive.web10.app/drive/?file=f1&view=mine')).toBe('https://drive.web10.app/drive/?file=f1')
    expect(cleanShareUrl('https://games.web10.app/games/snake/?edges=wrap&score_mode=wrap')).toBe('https://games.web10.app/games/snake/?edges=wrap')
  })

  it('rejects non-http(s) and credential-bearing URLs', () => {
    expect(cleanShareUrl('javascript:alert(1)')).toBeNull()
    expect(cleanShareUrl('https://user:pass@games.web10.app/games/snake/')).toBeNull()
    expect(buildSocialShareUrl('javascript:alert(1)', 'https://games.web10.app/games/snake/')).toBeNull()
    expect(buildSocialShareUrl('https://social.web10.app', 'data:text/html,hi')).toBeNull()
  })

  it('builds a web10 Social composer URL using the existing compose=1&url= seam', () => {
    const url = buildSocialShareUrl(
      'https://social.web10.app/',
      'https://games.web10.app/games/dreamcast-rpg/?visit=w-123&view=how-to-play',
    )
    expect(url).toBe('https://social.web10.app/feed?compose=1&url=https%3A%2F%2Fgames.web10.app%2Fgames%2Fdreamcast-rpg%2F%3Fvisit%3Dw-123')
  })
})
