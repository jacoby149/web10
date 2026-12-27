import type { TokenPayload, V3Client } from 'web10-npm'
import { API_ORIGIN, AUTH_ORIGIN } from './config.ts'
import { PERMISSIONS, type Me } from './store.ts'

interface BrowserSdk {
  createV3Client(options: { apiOrigin: string }): V3Client
  openAuthPortal(origin: string): Window | null
  authListen(callback: () => void): () => void
  readTokenCookie(): string | null
  decodeJwt(token: string): TokenPayload | null
  isTokenExpired(token: string): boolean
}

declare global { interface Window { web10?: BrowserSdk } }

const sdk = () => {
  if (!window.web10) throw new Error('The web10 SDK did not load. Refresh the page.')
  return window.web10
}

let client: V3Client | null = null
export const getClient = () => (client ??= sdk().createV3Client({ apiOrigin: API_ORIGIN }))

export function currentUser(): Me | null {
  const token = sdk().readTokenCookie()
  if (!token || sdk().isTokenExpired(token)) return null
  const decoded = sdk().decodeJwt(token)
  return decoded?.username && decoded.provider ? { username: decoded.username, provider: decoded.provider } : null
}

/** Opens the web10 sign-in and asks for access to Drive's two services. */
export function signIn(): Promise<void> {
  const popup = sdk().openAuthPortal(AUTH_ORIGIN)
  if (!popup) return Promise.reject(new Error('Your browser blocked the sign-in window. Allow pop-ups and try again.'))
  const landed = new Promise<void>((resolve) => {
    const timer = window.setInterval(() => {
      if (!currentUser()) return
      clearInterval(timer)
      resolve()
    }, 200)
    window.setTimeout(() => clearInterval(timer), 180_000)
  })
  const approved = new Promise<void>((resolve, reject) => {
    getClient().contractRequest(
      [{ kind: 'app', app_origin: location.origin, permissions: PERMISSIONS }],
      AUTH_ORIGIN,
      (reply) => reply.status === 'approved'
        ? resolve()
        : reject(new Error(reply.status === 'denied'
          ? 'Drive needs that permission to keep your files.'
          : reply.errors?.[0] ?? 'Sign-in did not finish.')),
    )
  })
  return Promise.all([approved, landed]).then(() => {
    const token = sdk().readTokenCookie()
    if (token) getClient().setToken(token)
  })
}

export function listenForSignIn(callback: () => void) { return sdk().authListen(callback) }

export function signOut() {
  getClient().signOut()
}
