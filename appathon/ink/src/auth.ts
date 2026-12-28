import type { TokenPayload, V3Client } from 'web10-npm'
import { API_ORIGIN, AUTH_ORIGIN } from './config.ts'
import { PERMISSIONS } from './store.ts'
import type { Me } from './types.ts'

interface BrowserSdk {
  createV3Client(options: { apiOrigin: string }): V3Client
  openAuthPortal(origin: string): Window | null
  authListen(callback: () => void): () => void
  readTokenCookie(): string | null
  decodeJwt(token: string): TokenPayload | null
  isTokenExpired(token: string): boolean
}

declare global {
  interface Window { web10?: BrowserSdk }
}

const sdk = () => {
  if (!window.web10) throw new Error('The web10 SDK did not load. Refresh the page.')
  return window.web10
}

let client: V3Client | null = null
export const getClient = () => (client ??= sdk().createV3Client({ apiOrigin: API_ORIGIN }))

export function currentUser(): Me | null {
  if (typeof window === 'undefined' || !window.web10) return null
  const token = sdk().readTokenCookie()
  if (!token || sdk().isTokenExpired(token)) return null
  const decoded = sdk().decodeJwt(token)
  if (!decoded?.username || !decoded.provider) return null
  if (getClient().state.token !== token) getClient().setToken(token)
  return { username: decoded.username, provider: decoded.provider }
}

/** Opens the web10 sign-in window and requests access to `web10_ink_articles`. */
export function signIn(): Promise<Me> {
  const popup = sdk().openAuthPortal(AUTH_ORIGIN)
  if (!popup) return Promise.reject(new Error('Your browser blocked the sign-in window. Allow pop-ups and try again.'))
  console.log('[ink] auth popup opened', { authOrigin: AUTH_ORIGIN })
  const landed = new Promise<void>((resolve, reject) => {
    let closedTicks = 0
    const timer = window.setInterval(() => {
      if (currentUser()) {
        clearInterval(timer)
        resolve()
        return
      }
      if (popup.closed && (closedTicks += 1) > 10) {
        clearInterval(timer)
        reject(new Error('Sign-in window closed before finishing.'))
      }
    }, 200)
    window.setTimeout(() => {
      clearInterval(timer)
      reject(new Error('Sign-in timed out.'))
    }, 180_000)
  })
  const approved = new Promise<void>((resolve, reject) => {
    getClient().contractRequest(
      [{ kind: 'app', app_origin: location.origin, permissions: PERMISSIONS }],
      AUTH_ORIGIN,
      (reply) => {
        console.log('[ink] contractRequest reply', reply)
        if (reply.status === 'approved') resolve()
        else reject(new Error(reply.status === 'denied'
          ? 'web10 Ink needs permission to save and publish your stories.'
          : reply.errors?.[0] ?? 'Sign-in did not finish.'))
      },
    )
  })
  return Promise.all([approved, landed]).then(() => {
    const user = currentUser()
    if (!user) throw new Error('Sign-in finished without a session.')
    return user
  })
}

export function listenForSignIn(callback: () => void): () => void {
  if (typeof window === 'undefined' || !window.web10) return () => undefined
  return sdk().authListen(callback)
}

export function signOut(): void {
  console.log('[ink] signing out')
  getClient().signOut()
}
