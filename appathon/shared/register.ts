/** Best-effort anonymous registration with the web10 App Store (D49).
 *
 * Fires only on public web10 hosts (or when `<meta name="web10-api">` is set)
 * so local play, unit tests, and Playwright runs never hit external APIs.
 * Sends public storefront metadata only — no tokens, cookies, or user data.
 */

function resolveApiOrigin(hostname: string): string | null {
  const explicit = document.querySelector<HTMLMetaElement>('meta[name="web10-api"]')?.content.trim()
  if (explicit) return explicit.replace(/\/$/, '')
  if (hostname === 'dev.web10.app' || hostname.endsWith('.dev.web10.app')) return 'https://api.dev.web10.app'
  if (hostname === 'web10.app' || hostname.endsWith('.web10.app')) return 'https://api.web10.app'
  return null
}

export function registerStoreApp(): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return
  const apiOrigin = resolveApiOrigin(window.location.hostname)
  if (!apiOrigin) return

  const url = window.location.href.split(/[?#]/)[0]!.replace(/\/index\.html$/, '/')
  const rawTitle = document.title.split('·')[0]?.trim() || ''
  const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content.trim() || ''
  const iconUrl = new URL('icon.svg', url).href

  const body: Record<string, string> = { url }
  if (rawTitle) body.name = rawTitle
  if (description) body.description = description
  if (iconUrl) body.icon_url = iconUrl

  console.info('[appathon-store] registering', { apiOrigin, url, name: rawTitle })
  fetch(`${apiOrigin}/v3/apps/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
    keepalive: true,
  })
    .then((resp) => console.info('[appathon-store] registered', { status: resp.status, url }))
    .catch((error) => console.warn('[appathon-store] registration skipped', error))
}
