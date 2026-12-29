/** Connects like a real assistant and uses every kind of tool. Needs a running
 *  node and MCP server, and a throwaway account's own sign-in in WEB10_SESSION.
 *  It creates content and disconnects itself at the end. See README.md. */
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { API_ORIGIN, RESOURCE } from '../src/config.ts'

const session = process.env.WEB10_SESSION
if (!session) throw new Error('Set WEB10_SESSION to a test account’s token.')
const authenticator = process.env.AUTH_ORIGIN ?? 'http://auth.localhost'
const callback = 'http://127.0.0.1:9/callback'

const node = async (path: string, body: object) => {
  const res = await fetch(`${API_ORIGIN}/v3/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: authenticator }, body: JSON.stringify({ token: session, ...body }),
  })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return res.json() as Promise<any>
}
const check = (what: string, ok: unknown) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1 }

let info: any, tokens: any, verifier = '', code = ''
const provider: OAuthClientProvider = {
  redirectUrl: callback,
  clientMetadata: { client_name: 'Live check', redirect_uris: [callback], token_endpoint_auth_method: 'none' },
  clientInformation: () => info, saveClientInformation: (i) => { info = i },
  tokens: () => tokens, saveTokens: (t) => { tokens = t },
  saveCodeVerifier: (v) => { verifier = v }, codeVerifier: () => verifier,
  // The person's part: read the approval link and press Allow.
  redirectToAuthorization: async (url) => {
    const hop = await fetch(url, { redirect: 'manual' })
    const q = Object.fromEntries(new URL(hop.headers.get('location')!).searchParams)
    check('the approval screen is on the authenticator', hop.headers.get('location')!.startsWith(authenticator))
    code = new URL((await node('oauth/authorize', q)).redirect_to).searchParams.get('code')!
  },
}
const connect = async () => {
  const client = new Client({ name: 'live-check', version: '1' })
  const transport = new StreamableHTTPClientTransport(new URL(RESOURCE), { authProvider: provider })
  try { await client.connect(transport); return client } catch (error) {
    if (!code) throw error
    await transport.finishAuth(code)
    const again = new Client({ name: 'live-check', version: '1' })
    await again.connect(new StreamableHTTPClientTransport(new URL(RESOURCE), { authProvider: provider }))
    return again
  }
}

const client = await connect()
check('signed in and listed tools', (await client.listTools()).tools.length > 12)
const use = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await client.callTool({ name, arguments: args }) as any
  if (r.isError) throw new Error(`${name}: ${r.content[0].text}`)
  return JSON.parse(r.content[0].text)
}
const refused = (name: string, args: Record<string, unknown>) => use(name, args).then(() => false, () => true)

const me = await use('get_my_profile')
const folder = await use('drive_create_folder', { name: 'From my assistant' })
const made = await use('drive_create_note', { title: 'Plan', markdown: '# One', folder_id: folder.id })
const first = await use('drive_read', { file_id: made.id })
check('a note reads back', first.text === '# One')
await use('drive_update_note', { file_id: made.id, markdown: '# Two', version_id: first.version_id })
check('an edit reads back', (await use('drive_read', { file_id: made.id })).text === '# Two')
check('an edit over a newer version is refused', await refused('drive_update_note', { file_id: made.id, markdown: 'x', version_id: first.version_id }))

const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const bytes = Buffer.from('PK\u0003\u0004 live check')
const small = await use('drive_upload', { filename: 'a.docx', mime_type: docx, base64: bytes.toString('base64') })
const back = await fetch((await use('drive_read', { file_id: small.id })).download_url)
check('an uploaded .docx downloads unchanged', Buffer.from(await back.arrayBuffer()).equals(bytes) && small.app === 'docs')
const slot = await use('drive_start_upload', { filename: 'b.docx', mime_type: docx })
const form = new FormData()
for (const [k, v] of Object.entries(slot.fields)) form.append(k, String(v))
form.append('file', new Blob([bytes], { type: docx }), 'b.docx')
check('a direct upload is accepted', (await fetch(slot.upload_url, { method: 'POST', body: form })).ok)
await use('drive_finish_upload', { object_key: slot.object_key, filename: 'b.docx', mime_type: docx, size_bytes: bytes.length })
check('Drive lists all four', (await use('drive_list')).length >= 4)

const draft = await use('ink_save_draft', { title: 'Live check', markdown: 'Draft' })
check('a draft is private', draft.status === 'draft')
check('it publishes', (await use('ink_publish', { story_id: draft.id, title: 'Live check', markdown: 'Done' })).status === 'published')
const post = await use('posts_publish', { text: 'Hello from my #assistant' })
check('the post is mine and public', (await use('posts_discover')).some((p: any) => p.id === post.id && p.author === me.username))

const log = await node('app-contracts/activity', {})
check('the activity record names the app', log.some((a: any) => a.doc_id === post.id && a.client_name === 'Live check'))
const account = await fetch(`${API_ORIGIN}/v3/set-email`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: tokens.access_token, email: 'x@example.com' }),
})
check('it cannot change the account', account.status === 403)
await node('app-contracts/revoke', { client_id: info.client_id })
code = ''
const cut = await fetch(RESOURCE, { method: 'POST', headers: { authorization: `Bearer ${tokens.access_token}` } })
check('disconnecting cuts it off at once', cut.status === 401)
