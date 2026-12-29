import { afterEach, beforeEach, expect, test } from 'bun:test'
import { SCOPES } from './config.ts'
import { handle } from './server.ts'
import { hashtags, rewriteS3Request } from './tools.ts'

// A stand-in node: records calls and answers just enough for each tool.
const realFetch = globalThis.fetch
let calls: { path: string; body: Record<string, any> }[]
let status: number
let docs: Record<string, any>

const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`
const ALICE = { username: 'alice', provider: 'api.localhost', client_id: 'app-1' }

beforeEach(() => {
  calls = []; status = 200; docs = {}
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/v3/', '')
    const body = JSON.parse(String(init?.body))
    calls.push({ path, body })
    if (path === 'groups/list') return Response.json([], { status })
    if (path === 'create') return Response.json({ doc_id: 'new', created_at: '2026-12-29T00:00:00Z', ...body })
    if (path === 'read') return body.doc_id ? Response.json(docs[body.doc_id] ?? {}) : Response.json(Object.values(docs))
    return Response.json({ group_id: 'g' })
  }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch })

const rpc = (method: string, params: object = {}, token: string | null = jwt(ALICE)) => handle(new Request('http://mcp.test/mcp', {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
}))
const use = async (name: string, args: object) => ((await (await rpc('tools/call', { name, arguments: args })).json()) as any).result
const stored = (id: string, author: string, body: object) => { docs[id] = { doc_id: id, author_key: author, body, created_at: '', updated_at: '' } }

test('no connection, a personal sign-in, or another node’s token is asked to connect', async () => {
  for (const token of [null, 'nonsense', jwt({ ...ALICE, client_id: undefined }), jwt({ ...ALICE, provider: 'other.example' })]) {
    const res = await rpc('tools/list', {}, token)
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('/.well-known/oauth-protected-resource')
  }
  expect(calls).toEqual([])
})

test('a disconnected app is asked to connect; a node outage is not mistaken for that', async () => {
  status = 401
  expect((await rpc('tools/list')).status).toBe(401)
  status = 500
  expect((await rpc('tools/list')).status).toBe(503)
})

test('every tool says whether it only reads, and none asks for admin or account powers', async () => {
  const { result } = (await (await rpc('tools/list')).json()) as any
  expect(result.tools.length).toBeGreaterThan(12)
  for (const tool of result.tools) expect(typeof tool.annotations.readOnlyHint).toBe('boolean')
  expect(SCOPES.join(' ')).not.toMatch(/\*|group:|updateAll|deleteAll/)
})

test('a post goes out as the person, publicly, with its hashtags', async () => {
  const out = await use('posts_publish', { text: 'Hello #Web10' })
  expect(out.isError).toBeUndefined()
  const { body } = calls.find((c) => c.path === 'create')!
  expect(body).toMatchObject({ service: 'posts', body: { text: 'Hello #Web10', hashtags: ['web10'], visibility: 'public' } })
  expect(body.groups).toEqual(['api.localhost/groups/web10/discover', 'api.localhost/groups/users/alice/followers'])
  expect(body.author_as).toBeUndefined()
  expect(body.body.created_at).toBeUndefined()
})

test('someone else’s file or story cannot be changed', async () => {
  stored('f', 'bob', { format: 'web10-drive-file', kind: 'file', app: 'note', latest: 'v' })
  stored('s', 'bob', { format: 'web10-ink-article', v: 1, title: 'T', markdown: 'm', status: 'published' })
  for (const [name, args] of [
    ['drive_update_note', { file_id: 'f', markdown: 'x', version_id: 'v' }],
    ['drive_organize', { file_id: 'f', in_trash: true }],
    ['ink_publish', { story_id: 's', title: 'x', markdown: 'x' }],
    ['drive_finish_upload', { object_key: 'bob/secret.pdf', filename: 'a.pdf', mime_type: 'application/pdf', size_bytes: 1 }],
  ] as const) expect((await use(name, args)).isError).toBe(true)
  expect(calls.some((c) => ['create', 'update', 'attachment'].includes(c.path))).toBe(false)
})

test('a folder cannot be moved inside itself', async () => {
  const folder = (parent: string | null) => ({ format: 'web10-drive-file', kind: 'folder', app: 'folder', title: 'F', folder: parent })
  stored('a', 'alice', folder(null)); stored('b', 'alice', folder('a')); stored('c', 'alice', folder('b'))
  expect((await use('drive_organize', { file_id: 'a', folder_id: 'c' })).isError).toBe(true)
  expect((await use('drive_organize', { file_id: 'c', folder_id: 'a' })).isError).toBeUndefined()
})

test('hashtags follow Social: no numbers alone, no links, no repeats', () => {
  expect(hashtags('#One #one #123 a#b https://x.y/#z #תורה')).toEqual(['one', 'תורה'])
})

test('in-network S3 rewriting only matches the same hostname and preserves Host for SigV4', () => {
  const mapped = rewriteS3Request('https://minio.torah.web10.app/web10-media/alice/a.docx?X-Amz-Signature=1', 'http://minio.torah.web10.app:9000')
  expect(mapped).toEqual({
    url: 'http://minio.torah.web10.app:9000/web10-media/alice/a.docx?X-Amz-Signature=1',
    host: 'minio.torah.web10.app',
  })
  expect(rewriteS3Request('https://evil.example/a.docx', 'http://minio.torah.web10.app:9000')).toBeNull()
  expect(rewriteS3Request('https://minio.torah.web10.app/a.docx', '')).toBeNull()
})
