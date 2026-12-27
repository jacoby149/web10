// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { V3Document } from 'web10-npm'
import { appForExt, splitName } from './apps.ts'
import { fromHolder } from './bridge.ts'
import { inTrash, visible } from './files.ts'
import { DriveStore, groupCreator, parseFile, StaleError, type Client } from './store.ts'
import type { DriveFile } from './types.ts'

const me = { username: 'ada', provider: 'node' }
const now = '2026-12-25T12:00:00Z'

/** Just enough of a node: records, groups and who authored what. */
function node(author = 'ada') {
  const docs = new Map<string, V3Document & { groups: string[] }>()
  let next = 0
  const client = {
    createGroup: vi.fn(async (slug: string) => ({ group_id: `node/groups/users/${author}/${slug}` })),
    addGroupMember: vi.fn(async () => ({})), removeGroupMember: vi.fn(async () => ({})),
    documentAttachment: vi.fn(async (id: string, group: string, opts?: { attached?: boolean }) => {
      const doc = docs.get(id)!
      if (opts?.attached === false) doc.groups = doc.groups.filter((g) => g !== group)
      else if (!doc.groups.includes(group)) doc.groups.push(group)
    }),
    getMyGroups: vi.fn(async () => [] as Array<{ group_id: string; member_count?: number }>),
    listPeopleDirectory: vi.fn(async () => ({ users: [], limit: 50, offset: 0 })),
    create: async (service: string, body: object, o: { groups: string[]; ref_value?: string }) => {
      const doc = { doc_id: `d${++next}`, author_key: author, service, body, ref_value: o.ref_value ?? '', created_at: now, updated_at: now, groups: [...o.groups] } as never
      docs.set(`d${next}`, doc)
      return doc
    },
    update: async (id: string, change: object) => { const d = docs.get(id)!; d.body = { ...(d.body as object), ...change } },
    delete: async (id: string) => { docs.delete(id) },
    readById: async (id: string) => structuredClone(docs.get(id)!),
    read: async (service: string, o: { groups: string[]; ref?: string }) =>
      [...docs.values()].filter((d) => (d as never as { service: string }).service === service && (!o.ref || d.ref_value === o.ref) && d.groups.some((g) => o.groups.includes(g))).reverse(),
  }
  return { docs, client: client as never as Client & typeof client }
}
const note = (markdown: string) => ({ content: { markdown }, mime: 'application/json', preview: null })
const init = { app: 'note', title: 'Plan', ext: 'md', folder: null }

describe('store', () => {
  it('keeps every save and restores on top', async () => {
    const store = new DriveStore(node().client, me)
    const first = await store.createFile(init, note('one'))
    const second = await store.save(first, note('two'), { opened: first.latest })
    const restored = await store.restore(second, first.latest!)
    expect((await store.versions(restored)).map((v) => v.note)).toEqual(['Restored', '', 'Created'])
    expect((await store.load(restored))!.payload.content).toEqual({ markdown: 'one' })
  })

  it('refuses to save over a newer version unless told to', async () => {
    const store = new DriveStore(node().client, me)
    const file = await store.createFile(init, note('one'))
    await store.save(file, note('two'), { opened: file.latest })
    await expect(store.save(file, note('late'), { opened: file.latest })).rejects.toBeInstanceOf(StaleError)
    await expect(store.save(file, note('late'), { opened: file.latest, force: true })).resolves.toBeTruthy()
  })

  it('copies are separate files', async () => {
    const store = new DriveStore(node().client, me)
    const file = await store.createFile(init, note('one'))
    const copy = await store.duplicate(file)
    await store.save(copy, note('mine'))
    expect(copy.copied_from).toEqual({ title: 'Plan', owner: 'ada' })
    expect((await store.load(await store.get(file.id)))!.payload.content).toEqual({ markdown: 'one' })
  })

  it('link sharing adds and removes only the public viewer', async () => {
    const { client } = node()
    const store = new DriveStore(client, me)
    const on = await store.setLink(await store.createFile(init, note('one')), true)
    expect(client.addGroupMember).toHaveBeenCalledWith(on.share, 'anyone', 'viewer')
    expect((await store.setLink(on, false)).link).toBe(false)
    expect(client.removeGroupMember).toHaveBeenCalledWith(on.share, 'anyone')
  })

  it('will not change someone else’s file or trust a member’s forged version', async () => {
    const { client, docs } = node()
    const owner = new DriveStore(client, me)
    const file = await owner.setLink(await owner.createFile(init, note('real')), true)
    const viewer = new DriveStore(client, { username: 'bob', provider: 'node' })
    const seen = await viewer.get(file.id)
    await expect(viewer.save(seen, note('hacked'))).rejects.toThrow(/Only the owner/)
    const forged = await client.create('drive_versions', { format: 'web10-drive-version', v: 1, content: 'fake' }, { groups: [file.share!], ref_value: file.id }) as V3Document
    docs.get(forged.doc_id)!.author_key = 'bob'
    expect((await viewer.versions(seen)).map((v) => v.id)).not.toContain(forged.doc_id)
    await expect(viewer.version(seen, forged.doc_id)).rejects.toThrow(/does not belong/)
  })
})

describe('files', () => {
  const file = (id: string, over: Partial<DriveFile>): DriveFile => ({
    ...parseFile({ doc_id: id, author_key: 'ada', body: { format: 'web10-drive-file', kind: 'file', app: 'note', title: id }, created_at: now, updated_at: now } as never, 'ada')!, ...over })
  const all = [file('Work', { kind: 'folder' }), file('inside', { folder: 'Work' }), file('top', {}), file('lost', { folder: 'gone' })]
  const show = (over: object, mine = all) => visible(mine, [], { view: 'mine', folder: null, q: '', app: '', sort: 'name', ...over }).map((f) => f.id)

  it('shows folders first and never hides a file whose folder is missing', () => {
    expect(show({})).toEqual(['Work', 'lost', 'top'])
    expect(show({ folder: 'Work' })).toEqual(['inside'])
    expect(show({ q: 'insi' })).toEqual(['inside'])
  })
  it('trashing a folder hides what is inside', () => {
    const mine = [{ ...all[0]!, trashed: true }, ...all.slice(1)]
    expect(inTrash(mine, mine[1]!)).toBe(true)
    expect(show({ q: 'inside' }, mine)).toEqual([])
    expect(show({ view: 'trash' }, mine)).toEqual(['Work'])
  })
  it('drops previews that are not plain images', () => {
    const bad = { doc_id: 'x', author_key: 'ada', body: { format: 'web10-drive-file', kind: 'file', preview: { kind: 'image', value: 'https://tracker.example/x.png' } }, created_at: now, updated_at: now }
    expect(parseFile(bad as never, 'ada')!.preview).toBeNull()
  })
  it('reads names, extensions and group owners', () => {
    expect(splitName('a.b.XLSX')).toEqual({ title: 'a.b', ext: 'xlsx' })
    expect([appForExt('xlsx'), appForExt('md'), appForExt('zip')]).toEqual(['sheets', 'note', 'file'])
    expect(groupCreator('node/groups/users/ada/drive-1')).toBe('ada')
  })
})

describe('editor bridge', () => {
  it('only listens to the editor frame on the editor address', () => {
    const frame = {} as Window
    const event = (over: object) => ({ source: frame, origin: 'https://craft', data: { type: 'holder:ready' }, ...over }) as never as MessageEvent
    expect(fromHolder(event({}), frame, 'https://craft')).toBeTruthy()
    expect(fromHolder(event({ origin: 'https://evil' }), frame, 'https://craft')).toBeNull()
    expect(fromHolder(event({ source: {} }), frame, 'https://craft')).toBeNull()
    expect(fromHolder(event({ data: { type: 'holder:saved', bytes: 'nope' } }), frame, 'https://craft')).toBeNull()
  })
})

describe('address', () => {
  let route: typeof import('./route.ts')
  beforeAll(async () => {
    vi.stubGlobal('location', { search: '', pathname: '/drive/', hostname: 'drive.localhost', protocol: 'http:', port: '' })
    vi.stubGlobal('window', { addEventListener: () => undefined })
    route = await import('./route.ts')
  })
  it('round-trips and ignores nonsense', () => {
    const search = '?view=shared&q=a+b&layout=list&file=f1&panel=share'
    expect(route.routeUrl(route.parseRoute(search))).toBe(search)
    expect(route.parseRoute('?view=hack&panel=x')).toMatchObject({ view: 'mine', panel: null })
  })
})

describe('app store and Cloudflare Pages packaging', () => {
  it('ships manifest, icons, assistant contract, and matching /craft/* CSP header', async () => {
    const { existsSync, readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const { craftCsp } = await import('../vite-plugin.ts')
    const driveDir = resolve(import.meta.dirname, '..')
    const manifest = JSON.parse(readFileSync(resolve(driveDir, 'manifest.json'), 'utf8'))
    expect(manifest.short_name).toBe('Drive')
    expect(manifest.icons.map((i: { src: string }) => i.src)).toEqual(['icon.svg', 'icon-192.png', 'icon-512.png'])
    for (const file of ['icon.svg', 'icon-192.png', 'icon-512.png', 'assistant-contract.json']) {
      expect(existsSync(resolve(driveDir, file)), file).toBe(true)
    }
    const contract = JSON.parse(readFileSync(resolve(driveDir, 'assistant-contract.json'), 'utf8'))
    expect(contract.services).toEqual(['drive_files', 'drive_versions'])
    expect(contract.status).toBe('web10-connected-app')
    const headers = readFileSync(resolve(driveDir, '../_headers'), 'utf8')
    expect(headers).toContain('/*/icon.svg')
    expect(headers).toContain('/*/assistant-contract.json')
    expect(headers).toContain(`Content-Security-Policy: ${craftCsp('https://drive.web10.app https://drive.dev.web10.app')}`)
  })
})

describe('sharing switch', () => {
  it('shares and unshares with a Social group, keeping versions in sync', async () => {
    const { client, docs } = node()
    const team = 'node/groups/users/ada/study-group'
    const store = new DriveStore(client, me)
    const file = await store.createFile(init, note('v1'))
    const shared = await store.shareWithGroup(file, team)
    expect(shared.shared_groups).toEqual([team])
    expect(docs.get(file.id)!.groups).toContain(team)
    expect(docs.get(file.latest!)!.groups).toContain(team)

    const saved = await store.save(shared, note('v2'), { opened: shared.latest })
    expect(docs.get(saved.latest!)!.groups).toContain(team)

    const viewer = new DriveStore(client, { username: 'bob', provider: 'node' })
    client.getMyGroups.mockImplementation(async (opts?: { tags?: string[] }) =>
      opts?.tags?.includes('web10-social-group') ? [{ group_id: team, member_count: 2 }] : [])
    expect((await viewer.listShared()).map((f) => f.id)).toEqual([file.id])
    const seen = await viewer.get(saved.id)
    expect((await viewer.versions(seen)).length).toBe(2)

    const removed = await store.unshareGroup(saved, team)
    expect(removed.shared_groups).toEqual([])
    expect(docs.get(file.id)!.groups).not.toContain(team)
    expect(docs.get(saved.latest!)!.groups).not.toContain(team)
  })

  it('lists directory people and enriches Social group names', async () => {
    const { client } = node()
    const team = 'node/groups/users/ada/weekend-crew'
    client.listPeopleDirectory.mockResolvedValue({
      users: [{ username: 'bob', follower_count: 3, profile: { display_name: 'Bob Builder' } }],
      limit: 50, offset: 0,
    } as never)
    client.getMyGroups.mockResolvedValue([{ group_id: team, member_count: 4 }])
    const http = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v3/query')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        // Public /followers profile reads must omit Drive's app token so nodes
        // do not reject them with 403 for lacking profile in Drive's contract.
        expect(body.token).toBeUndefined()
        expect(body.groups).toEqual(['node/groups/users/bob/followers'])
        return new Response(JSON.stringify({ rows: [{ author_key: 'bob', avatar_url: 'https://cdn.example/bob.webp' }], count: 1 }))
      }
      return new Response(JSON.stringify({ groups: [{ group_id: team, name: 'Weekend Crew', owner: 'ada', member_count: 5 }] }))
    })
    client.query = vi.fn(async () => { throw new Error('must not send Drive token for public profile faces') })
    const store = new DriveStore(client, me, http as unknown as typeof fetch)
    expect(await store.listDirectoryPeople()).toEqual([{ username: 'bob', displayName: 'Bob Builder', avatarUrl: 'https://cdn.example/bob.webp' }])
    expect(client.query).not.toHaveBeenCalled()
    expect(await store.listMySocialGroups()).toEqual([{ groupId: team, name: 'Weekend Crew', owner: 'ada', memberCount: 5 }])
  })

  it('refuses to share or open a link when sharing is off', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_DRIVE_SHARING', '0')
    const { DriveStore: Store } = await import('./store.ts')
    const { client } = node()
    const store = new Store(client, me)
    const file = await store.createFile(init, note('one'))
    const groups = client.createGroup.mock.calls.length
    await expect(store.setLink(file, true)).rejects.toThrow(/Sharing/)
    await expect(store.shareWith(file, 'bob')).rejects.toThrow(/Sharing/)
    expect(client.createGroup).toHaveBeenCalledTimes(groups)
    expect(client.addGroupMember).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})

describe('joining large editor files', () => {
  it('streams the parts in order and answers cached and failed requests', async () => {
    const { readFileSync } = await import('node:fs')
    const large = { '/craft/a/x.wasm': { etag: '"abc"', type: 'application/wasm', fixed: true, parts: ['/parts/0', '/parts/1'] } }
    const source = readFileSync(new URL('../scripts/craft-worker.js', import.meta.url), 'utf8').replace('/* LARGE */ {}', JSON.stringify(large))
    const worker = (await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`)).default
    const ask = (assets: (path: string) => Response, headers = {}) => worker.fetch(
      new Request('https://craft/craft/a/x.wasm', { headers }), { ASSETS: { fetch: async (url: URL) => assets(url.pathname) } }, { waitUntil: () => undefined }) as Promise<Response>
    const ok = await ask((path) => new Response(path))
    expect(await ok.text()).toBe('/parts/0/parts/1')
    expect(ok.headers.get('content-type')).toBe('application/wasm')
    expect((await ask((path) => new Response(path), { 'If-None-Match': 'W/"abc"' })).status).toBe(304)
    expect((await ask(() => new Response('', { status: 404 }))).status).toBe(502)
  })
})
