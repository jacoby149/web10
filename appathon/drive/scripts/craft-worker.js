// Joins ArtCraft files that are too large for Cloudflare Pages. build-sites.mjs
// fills in both values; _routes.json sends only these paths here.
const LARGE = /* LARGE */ {}
const CSP = /* CSP */ ''

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const file = Object.hasOwn(LARGE, url.pathname) ? LARGE[url.pathname] : null
    if (!file) return env.ASSETS.fetch(request)
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })

    const headers = {
      'Content-Type': file.type,
      'Content-Encoding': 'br',
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': file.fixed ? 'public, max-age=31536000, immutable, no-transform' : 'no-cache, no-transform',
      ETag: file.etag,
      Vary: 'Accept-Encoding',
    }
    const known = (request.headers.get('If-None-Match') ?? '').split(',').map((tag) => tag.trim().replace(/^W\//, ''))
    if (known.includes(file.etag)) {
      delete headers['Content-Encoding']
      return new Response(null, { status: 304, headers })
    }
    if (request.method === 'HEAD') return new Response(null, { headers, encodeBody: 'manual' })

    const part = async (path) => {
      const res = await env.ASSETS.fetch(new URL(path, url))
      if (!res.ok || !res.body) throw new Error(`${path} answered ${res.status}`)
      return res
    }
    // The first part is checked before answering, so a broken upload is a 502.
    let first
    try { first = await part(file.parts[0]) } catch (error) {
      console.error('[craft]', error)
      return new Response('This editor file is unavailable.', { status: 502 })
    }
    const { readable, writable } = new TransformStream()
    ctx.waitUntil((async () => {
      try {
        await first.body.pipeTo(writable, { preventClose: true })
        for (const path of file.parts.slice(1)) await (await part(path)).body.pipeTo(writable, { preventClose: true })
        await writable.close()
      } catch (error) {
        console.error('[craft]', error)
        await writable.abort(error).catch(() => undefined)
      }
    })())
    return new Response(readable, { headers, encodeBody: 'manual' })
  },
}
