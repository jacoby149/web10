/** Shared web10 Social share-link builder for every Appathon app.
 *
 * Uses web10-social's existing `/feed?compose=1&url=...` handoff seam: the
 * person always reviews and posts the draft themselves, and Social generates
 * the link preview / embed card automatically.
 */

const TRANSIENT_PARAMS = new Set(['panel', 'view', 'score_mode', 'gallery'])

/** Returns a safe canonical http(s) URL for sharing, stripping transient UI params. */
export function cleanShareUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    if (parsed.username || parsed.password) return null
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRANSIENT_PARAMS.has(key)) parsed.searchParams.delete(key)
    }
    parsed.hash = ''
    return parsed.href
  } catch {
    return null
  }
}

/** Builds a web10 Social composer URL pre-filled with the safe page link. */
export function buildSocialShareUrl(socialOrigin: string, pageUrl: string): string | null {
  const safePage = cleanShareUrl(pageUrl)
  if (!safePage) return null
  try {
    const base = new URL(socialOrigin)
    if (base.protocol !== 'https:' && base.protocol !== 'http:') return null
    if (base.username || base.password) return null
    const compose = new URL('/feed', base.origin)
    compose.searchParams.set('compose', '1')
    compose.searchParams.set('url', safePage)
    return compose.href
  } catch {
    return null
  }
}
