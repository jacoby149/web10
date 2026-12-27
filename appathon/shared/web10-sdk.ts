/** Where the web10 node, authenticator and Social live for the current host
 * (local `*.localhost`, `dev.web10.app`, or production). */
export function web10Origins(host: string = location.hostname) {
  const local = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')
  const dev = host === 'dev.web10.app' || host.endsWith('.dev.web10.app')
  const at = (sub: string) => local ? `http://${sub}.localhost` : dev ? `https://${sub}.dev.web10.app` : `https://${sub}.web10.app`
  const api = at('api')
  return { api, auth: at('auth'), social: at('social'), rtc: new URL(at('rtc')).host, node: new URL(api).hostname }
}

/** The slice of the browser SDK (`sdk/dist/wapi.js`) the static games use. */
export interface Web10Client {
  state: { token: string | null }
  setToken(token: string): void
  readToken(): { provider: string; username: string } | null
  signOut(): void
  contractRequest(contracts: unknown[], origin: string, done: (answer: { status: string; errors?: string[] }) => void): void
  verifyAccess(want: { services: string[]; operations: string[] }): Promise<{ status: string }>
  createGroup(name: string, joinPolicy: string, roles: Record<string, unknown>[], members: { member_key: string; role: string }[], options?: Record<string, unknown>): Promise<unknown>
  create(service: string, body: Record<string, unknown>, options: { groups: string[] }): Promise<{ doc_id: string }>
  read(service: string, options: { groups: string[]; limit?: number; order?: 'asc' | 'desc'; tags?: string[] }): Promise<Array<{ doc_id: string; author_key?: string; body: unknown }>>
  readById(docId: string, service: string): Promise<{ doc_id: string; author_key: string; body: unknown }>
  update(docId: string, body: Record<string, unknown>): Promise<unknown>
  delete(docId: string): Promise<unknown>
  query(sql: string, options: { groups: string[] }): Promise<{ rows: Record<string, unknown>[] }>
  getMyGroups(opts?: { tags?: string[] }): Promise<Array<{ group_id: string }>>
  getGroupMembers(groupId: string, opts?: { limit?: number; offset?: number }): Promise<Array<{ member_key: string; role?: string }>>
  addGroupMember(groupId: string, memberKey: string, role: string): Promise<unknown>
  removeGroupMember(groupId: string, memberKey: string): Promise<unknown>
  leaveGroup(groupId: string): Promise<unknown>
  deleteGroup(groupId: string): Promise<unknown>
  documentAttachment(docId: string, groupId: string, opts?: { attached?: boolean }): Promise<unknown>
}
export interface Web10Sdk {
  createV3Client(options: { apiOrigin: string; rtcServer?: string }): Web10Client
  openAuthPortal(origin: string): Window | null
  authListen(done: () => void): () => void
  readTokenCookie(): string | null
  decodeJwt(token: string): { username?: string; provider?: string } | null
  isTokenExpired(token: string): boolean
}

let sdkLoad: Promise<Web10Sdk> | null = null
/** Fetches the SDK on first call only — games that never sign in never load it. */
export function loadWeb10Sdk(): Promise<Web10Sdk> {
  sdkLoad ??= import('../../sdk/dist/wapi.js').then(() => (window as unknown as { web10: Web10Sdk }).web10)
  return sdkLoad
}

export interface Web10User { username: string; provider: string }

/** The signed-in person, or null when signed out or expired. Hands the client its token. */
export function readWeb10User(sdk: Web10Sdk, client: Web10Client): Web10User | null {
  const token = sdk.readTokenCookie()
  if (!token || sdk.isTokenExpired(token)) return null
  const who = sdk.decodeJwt(token)
  if (!who?.username || !who.provider) return null
  if (client.state.token !== token) client.setToken(token)
  return { username: who.username, provider: who.provider }
}

/**
 * Opens the web10 window to sign in and approve `permissions`. Call it from a
 * click. Resolves once signed in; callers still check access, because the SDK
 * stops waiting for the approval after 30 seconds while someone may be typing.
 */
export function requestWeb10Access(sdk: Web10Sdk, client: Web10Client, auth: string, permissions: Record<string, string[]>): Promise<void> {
  // Without this listener the token the window sends back is never stored.
  const stopListening = sdk.authListen(() => undefined)
  const popup = sdk.openAuthPortal(auth)
  if (!popup) {
    stopListening()
    return Promise.reject(new Error('Your browser blocked the sign-in window. Allow pop-ups and try again.'))
  }
  return new Promise((resolve, reject) => {
    let answered = false
    let closedFor = 0
    let ticks = 0
    const checks = Object.entries(permissions)
    const finish = (error?: Error): void => {
      clearInterval(watch)
      stopListening()
      if (error) reject(error)
      else resolve()
    }
    const watch = window.setInterval(() => {
      const user = readWeb10User(sdk, client)
      if (answered && user) { finish(); return }
      // Someone who approved this app before is let straight through, and the
      // window may not say so. Ask the node rather than wait on it.
      if (user && (ticks += 1) % 6 === 0) {
        void Promise.all(checks.map(([service, operations]) => client.verifyAccess({ services: [service], operations })))
          .then((results) => { if (results.every(({ status }) => status === 'ok')) answered = true }, () => undefined)
      }
      if (popup.closed && (closedFor += 1) > 8) finish(user ? undefined : new Error('The sign-in window closed before finishing.'))
    }, 250)
    client.contractRequest([{ kind: 'app', app_origin: location.origin, permissions }], auth, ({ status }) => {
      if (status === 'denied') finish(new Error('Nothing was saved to web10, because the request was declined.'))
      else answered = true
    })
  })
}
