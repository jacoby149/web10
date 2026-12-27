/** Where the web10 node, authenticator and Social live for the current host
 * (local `*.localhost`, `dev.web10.app`, or production). */
export function web10Origins(host: string = location.hostname) {
  const local = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')
  const dev = host === 'dev.web10.app' || host.endsWith('.dev.web10.app')
  const at = (sub: string) => local ? `http://${sub}.localhost` : dev ? `https://${sub}.dev.web10.app` : `https://${sub}.web10.app`
  const api = at('api')
  return { api, auth: at('auth'), social: at('social'), node: new URL(api).hostname }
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
  read(service: string, options: { groups: string[]; limit?: number; order?: 'asc' | 'desc' }): Promise<Array<{ doc_id: string; author_key?: string; body: unknown }>>
  readById(docId: string, service: string): Promise<{ doc_id: string; author_key: string; body: unknown }>
  update(docId: string, body: Record<string, unknown>): Promise<unknown>
  getMyGroups(opts?: { tags?: string[] }): Promise<Array<{ group_id: string }>>
  getGroupMembers(groupId: string, opts?: { limit?: number; offset?: number }): Promise<Array<{ member_key: string; role?: string }>>
  addGroupMember(groupId: string, memberKey: string, role: string): Promise<unknown>
  removeGroupMember(groupId: string, memberKey: string): Promise<unknown>
  documentAttachment(docId: string, groupId: string, opts?: { attached?: boolean }): Promise<unknown>
}
export interface Web10Sdk {
  createV3Client(options: { apiOrigin: string }): Web10Client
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
