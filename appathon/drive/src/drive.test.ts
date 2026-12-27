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
    documentAttachment: vi.fn(async (id: string, group: string) => { docs.get(id)!.groups.push(group) }),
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
