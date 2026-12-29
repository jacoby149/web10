import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createV3Client } from '../../sdk/src/v3.ts'
import { API_ORIGIN, INTERNAL_API_ORIGIN, MCP_ORIGIN, RESOURCE, SCOPES } from './config.ts'
import { buildServer, type Person } from './tools.ts'

declare global { interface ImportMeta { env?: Record<string, string> } }
declare const Bun: { serve(options: { port: number; maxRequestBodySize: number; fetch: typeof handle }): { port: number } }

const METADATA = `${MCP_ORIGIN}/.well-known/oauth-protected-resource`
const MAX_BODY_BYTES = 8 * 1024 * 1024
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-expose-headers': 'www-authenticate',
}

const challenge = () => Response.json({ error: 'invalid_token' }, {
  status: 401,
  headers: { ...CORS, 'www-authenticate': `Bearer resource_metadata="${METADATA}", scope="${SCOPES.join(' ')}"` },
})

/** Whose connection this is, once the node confirms it is still approved. */
async function identify(token: string): Promise<Person | null | 'unavailable'> {
  let claims: { username?: unknown; provider?: unknown; client_id?: unknown }
  try {
    claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString())
  } catch {
    return null
  }
  // A person's own sign-in is refused: it can reach far more than these tools.
  if (typeof claims.username !== 'string' || typeof claims.provider !== 'string' || typeof claims.client_id !== 'string') return null
  if (claims.provider !== new URL(API_ORIGIN).host) return null
  try {
    // Checks the signature, expiry, app and approval, all live.
    const res = await fetch(`${INTERNAL_API_ORIGIN}/v3/groups/list`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }), signal: AbortSignal.timeout(10_000),
    })
    if (res.ok) return { username: claims.username, provider: claims.provider }
    return res.status === 401 || res.status === 403 ? null : 'unavailable'
  } catch {
    return 'unavailable'
  }
}

export async function handle(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (pathname === '/health') return Response.json({ ok: true })
  if (pathname === '/.well-known/oauth-protected-resource' || pathname === '/.well-known/oauth-protected-resource/mcp') {
    return Response.json({
      resource: RESOURCE, authorization_servers: [API_ORIGIN], scopes_supported: SCOPES,
      bearer_methods_supported: ['header'], resource_name: 'web10',
    }, { headers: CORS })
  }
  if (pathname !== '/mcp') return new Response('Not found', { status: 404 })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...CORS, allow: 'POST' } })

  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const person = token ? await identify(token) : null
  if (person === 'unavailable') return Response.json({ error: 'node_unavailable' }, { status: 503, headers: CORS })
  if (!token || !person) return challenge()

  // Stateless: nothing about a person is kept between requests.
  const server = buildServer(createV3Client({ apiOrigin: INTERNAL_API_ORIGIN, token }), person)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  const response = await transport.handleRequest(request)
  for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value)
  return response
}

if (import.meta.main) {
  // The shared Drive and Ink code logs titles for browser debugging. Here that
  // would put people's content in the server log, so only console.error is kept.
  console.log = () => {}
  const server = Bun.serve({ port: Number(process.env.PORT ?? 8090), maxRequestBodySize: MAX_BODY_BYTES, fetch: handle })
  console.error(`[mcp] listening on ${server.port} for ${API_ORIGIN}`)
}
