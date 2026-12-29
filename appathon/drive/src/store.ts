import type { V3Client, V3Document } from 'web10-npm'
import { API_ORIGIN, MAX_FILE_BYTES, SHARING } from './config.ts'
import { assertBytesMatchFile } from './format.ts'
import type { DriveFile, DriveVersion, FileBody, Payload, Person, Preview, SearchGroup, SearchPerson, VersionBody } from './types.ts'

// Underscores, not hyphens: the node's ref read fails to parse hyphenated names.
export const FILES = 'drive_files'
export const VERSIONS = 'drive_versions'
export const SHARE_TAG = 'web10-drive-share'
export const SOCIAL_GROUP_TAG = 'web10-social-group'
export const ANYONE = 'anyone'

const ALL = ['readAll', 'create', 'updateOwn', 'deleteOwn']
export const PERMISSIONS = { [FILES]: ALL, [VERSIONS]: ALL }

const OWNER_ROLE = {
  name: 'owner',
  permissions: { ...PERMISSIONS, group: ['manageRoles', 'assignRoles', 'revokeRoles', 'deleteGroup'] },
}
const VIEWER_ROLE = { name: 'viewer', permissions: { [FILES]: ['readAll'], [VERSIONS]: ['readAll'] } }

const PAGE = 200

export type Client = Pick<V3Client,
  'read' | 'readById' | 'create' | 'update' | 'delete' | 'documentAttachment' |
  'createGroup' | 'getMyGroups' | 'getGroupMembers' | 'addGroupMember' | 'removeGroupMember' | 'leaveGroup' |
  'listPeopleDirectory' | 'requestMediaUploadUrl'> & Partial<Pick<V3Client, 'query'>>

export interface Me { username: string; provider: string }

/** Someone (or another tab) saved after this copy was opened. */
export class StaleError extends Error {
  constructor(readonly file: DriveFile) {
    super('This file was saved somewhere else after you opened it.')
    this.name = 'StaleError'
  }
}

interface SaveOptions { opened?: string | null; force?: boolean; note?: string }

const log = (...args: unknown[]) => console.log('[drive]', ...args)

export const errorText = (error: unknown): string => {
  const e = error as { message?: string; details?: unknown }
  return `${e?.message ?? error} ${typeof e?.details === 'string' ? e.details : ''}`.trim()
}
const status = (error: unknown) => (error as { status?: number })?.status
const notMember = (error: unknown) => status(error) === 403 && /not a member/i.test(errorText(error))
export const needsApproval = (error: unknown) =>
  status(error) === 401 || (status(error) === 403 && /no app contract/i.test(errorText(error)))

/** Group ids look like `{provider}/groups/users/{creator}/{slug}`. */
export function groupCreator(groupId: string): string | null {
  return /\/groups\/users\/([^/]+)\/[^/]+$/.exec(groupId)?.[1] ?? null
}

const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)

/** Pretty fallback name from `{provider}/groups/users/{owner}/{slug}`. */
export function groupLabel(groupId: string): string {
  const slug = groupId.split('/').at(-1) ?? groupId
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

const cleanGroups = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((g): g is string => typeof g === 'string' && g.includes('/groups/')))] : []

function cleanPreview(value: unknown): Preview | null {
  const p = value as Preview | null
  if (!p || typeof p.value !== 'string') return null
  if (p.kind === 'text') return { kind: 'text', value: p.value.slice(0, 400) }
  if (p.kind === 'image' && /^data:image\/(png|jpeg|webp);base64,/.test(p.value)) return { kind: 'image', value: p.value }
  return null
}

export function parseFile(doc: V3Document, me: string): DriveFile | null {
  const b = doc.body as Partial<FileBody>
  if (b?.format !== 'web10-drive-file' || (b.kind !== 'file' && b.kind !== 'folder')) return null
  const from = b.copied_from
  return {
    format: 'web10-drive-file', v: 1,
    id: doc.doc_id,
    owner: doc.author_key,
    mine: doc.author_key === me,
    kind: b.kind,
    app: str(b.app, 'file'),
    title: str(b.title, 'Untitled') || 'Untitled',
    ext: str(b.ext),
    folder: typeof b.folder === 'string' ? b.folder : null,
    starred: b.starred === true,
    trashed: b.trashed === true,
    latest: typeof b.latest === 'string' ? b.latest : null,
    size: typeof b.size === 'number' ? b.size : 0,
    saved_at: str(b.saved_at, doc.updated_at),
    share: typeof b.share === 'string' ? b.share : null,
    shared_groups: cleanGroups(b.shared_groups),
    link: b.link === true,
    copied_from: from && typeof from.title === 'string' ? { title: from.title, owner: str(from.owner) } : null,
    preview: cleanPreview(b.preview),
    createdAt: doc.created_at,
    updatedAt: doc.updated_at,
  }
}

function parseVersion(doc: V3Document): DriveVersion | null {
  const b = doc.body as Partial<VersionBody>
  if (b?.format !== 'web10-drive-version') return null
  return {
    format: 'web10-drive-version', v: 1,
    id: doc.doc_id,
    fileId: doc.ref_value ?? '',
    savedAt: doc.created_at,
    content: b.content ?? null,
    blob: b.blob?.type === 'minio' ? b.blob : null,
    mime: str(b.mime, 'application/octet-stream'),
    size: typeof b.size === 'number' ? b.size : 0,
    note: str(b.note),
  }
}

export class DriveStore {
  readonly home: string
  private homeReady: Promise<void> | null = null

  constructor(
    private readonly client: Client,
    readonly me: Me | null,
    private readonly http: typeof fetch = (...args) => fetch(...args),
  ) {
    this.home = me ? `${me.provider}/groups/users/${me.username}/web10-drive` : ''
  }

  // ── Listing ───────────────────────────────────────────────────────────

  private async readAll(service: string, groups: string[]): Promise<V3Document[]> {
    const found = new Map<string, V3Document>()
    for (let offset = 0; ; offset += PAGE) {
      const page = await this.client.read(service, { groups, limit: PAGE, offset })
      for (const doc of page) found.set(`${doc.author_key}|${doc.doc_id}`, doc)
      if (page.length < PAGE) return [...found.values()]
    }
  }

  async list(): Promise<DriveFile[]> {
    const me = this.need()
    try {
      const docs = await this.readAll(FILES, [this.home])
      return docs.map((d) => parseFile(d, me.username)).filter((f): f is DriveFile => !!f && f.mine)
    } catch (error) {
      if (!notMember(error)) throw error
      log('first visit: no Drive group yet')
      return []
    }
  }

  /** Files other people shared with me by username or through a Social group. */
  async listShared(): Promise<DriveFile[]> {
    const me = this.need()
    const [driveGroups, socialGroups] = await Promise.all([
      this.client.getMyGroups({ tags: [SHARE_TAG] }),
      this.client.getMyGroups({ tags: [SOCIAL_GROUP_TAG] }).catch((error) => {
        log('social groups skipped:', error)
        return []
      }),
    ])
    const directIds = new Set(driveGroups.map((g) => g.group_id).filter((id) => groupCreator(id) !== me.username))
    const socialIds = new Set(socialGroups.map((g) => g.group_id))
    const found = new Map<string, DriveFile>()
    if (directIds.size) {
      const docs = await this.readAll(FILES, [...directIds])
      for (const doc of docs) {
        const file = parseFile(doc, me.username)
        // Any member can attach a record to a group, so only trust direct-share
        // files written by the creator of the share group they claim.
        if (file && !file.mine && file.kind === 'file' && !file.trashed && file.share && directIds.has(file.share) && groupCreator(file.share) === file.owner) {
          found.set(file.id, file)
        }
      }
    }
    if (socialIds.size) {
      const docs = await this.readAll(FILES, [...socialIds])
      for (const doc of docs) {
        const file = parseFile(doc, me.username)
        if (file && !file.mine && file.kind === 'file' && !file.trashed) found.set(file.id, file)
      }
    }
    return [...found.values()]
  }

  async get(id: string): Promise<DriveFile> {
    const file = parseFile(await this.client.readById(id, FILES), this.me?.username ?? '')
    if (!file) throw new Error('This is not a Drive file.')
    return file
  }

  // ── Versions ──────────────────────────────────────────────────────────

  private groupsFor(file: DriveFile): string[] {
    const shared = [...(file.share ? [file.share] : []), ...(file.shared_groups ?? [])]
    return [...new Set(file.mine ? [this.home, ...shared] : shared)]
  }

  /** Newest first. Only the owner's saves count; members can't add their own. */
  async versions(file: DriveFile): Promise<DriveVersion[]> {
    const groups = file.mine ? [this.home] : this.groupsFor(file)
    if (!groups.length) return []
    const found = new Map<string, DriveVersion>()
    let cursor: string | undefined
    for (;;) {
      const page = await this.client.read(VERSIONS, { groups, ref: file.id, order: 'desc', limit: PAGE, cursor })
      for (const doc of page) {
        const version = doc.author_key === file.owner ? parseVersion(doc) : null
        if (version) found.set(version.id, version)
      }
      const last = page.at(-1)
      const next = last && `${last.created_at}|${last.doc_id}`
      if (page.length < PAGE || next === cursor) return [...found.values()]
      cursor = next
    }
  }

  async version(file: DriveFile, id: string): Promise<DriveVersion> {
    const doc = await this.client.readById(id, VERSIONS)
    const version = doc.author_key === file.owner && doc.ref_value === file.id ? parseVersion(doc) : null
    if (!version) throw new Error('That version does not belong to this file.')
    return version
  }

  async load(file: DriveFile, versionId?: string | null): Promise<{ version: DriveVersion; payload: Payload } | null> {
    const id = versionId ?? file.latest
    const version = id ? await this.version(file, id) : (await this.versions(file))[0]
    if (!version) return null
    if (!version.blob) return { version, payload: { content: version.content, mime: version.mime } }
    if (!version.blob.url) throw new Error('Your node could not provide this file’s contents.')
    const res = await this.http(version.blob.url)
    if (!res.ok) throw new Error(`Couldn’t download the file (${res.status}).`)
    return { version, payload: { bytes: new Uint8Array(await res.arrayBuffer()), mime: version.mime } }
  }

  // ── Writing ───────────────────────────────────────────────────────────

  async createFolder(title: string, folder: string | null): Promise<DriveFile> {
    return this.createRecord({ kind: 'folder', app: 'folder', title, folder })
  }

  async createFile(
    init: { app: string; title: string; ext: string; folder: string | null; copied_from?: FileBody['copied_from'] },
    payload: Payload,
  ): Promise<DriveFile> {
    const blob = await this.upload(`${init.title}.${init.ext}`, payload)
    const file = await this.createRecord({ kind: 'file', ...init })
    return this.addVersion(file, payload, blob, init.copied_from ? 'Copied' : 'Created')
  }

  /** A file whose bytes were already sent to an upload address from this account. */
  async adoptUpload(
    init: { app: string; title: string; ext: string; folder: string | null }, objectKey: string, mime: string, size: number,
  ): Promise<DriveFile> {
    if (!objectKey.startsWith(`${this.need().username}/`)) throw new Error('That upload does not belong to this account.')
    if (size > MAX_FILE_BYTES) throw new Error('This file is over the 200 MB limit.')
    const file = await this.createRecord({ kind: 'file', ...init })
    return this.addVersion(file, { mime }, { type: 'minio', value: objectKey }, 'Created', size)
  }

  /** For editors that produce their own first file; nothing is stored until they save. */
  async createEmpty(init: { app: string; title: string; ext: string; folder: string | null }): Promise<DriveFile> {
    return this.createRecord({ kind: 'file', ...init })
  }

  async save(file: DriveFile, payload: Payload, options: SaveOptions = {}): Promise<DriveFile> {
    this.mustOwn(file)
    const fresh = await this.get(file.id)
    if (!options.force && options.opened !== undefined && fresh.latest !== options.opened) throw new StaleError(fresh)
    // Defense in depth: never let mismatched/export bytes (e.g. PDF) overwrite a stored file.
    assertBytesMatchFile(fresh.ext, payload.bytes)
    const blob = await this.upload(`${fresh.title}.${fresh.ext}`, payload)
    return this.addVersion(fresh, payload, blob, options.note ?? '')
  }

  async restore(file: DriveFile, versionId: string): Promise<DriveFile> {
    this.mustOwn(file)
    const old = await this.version(file, versionId)
    const fresh = await this.get(file.id)
    const blob = old.blob ? { type: 'minio' as const, value: old.blob.value } : null
    return this.addVersion(fresh, { content: old.content, mime: old.mime }, blob, 'Restored', old.size)
  }

  /** A separate file owned by me. Works on my files, shared files and old versions. */
  async duplicate(file: DriveFile, versionId?: string | null, folder: string | null = null): Promise<DriveFile> {
    const loaded = await this.load(file, versionId)
    if (!loaded) throw new Error('This file has nothing saved in it yet.')
    return this.createFile(
      {
        app: file.app, ext: file.ext, folder,
        title: file.mine ? `Copy of ${file.title}` : file.title,
        copied_from: { title: file.title, owner: file.owner },
      },
      { ...loaded.payload, preview: versionId ? null : file.preview },
    )
  }

  async patch(file: DriveFile, change: Partial<Pick<FileBody, 'title' | 'folder' | 'starred' | 'trashed'>>): Promise<DriveFile> {
    this.mustOwn(file)
    return this.write(file, change)
  }

  async deleteForever(file: DriveFile): Promise<void> {
    this.mustOwn(file)
    if (file.kind === 'file') {
      for (const version of await this.versions(file)) await this.client.delete(version.id)
    }
    await this.client.delete(file.id)
  }

  // ── Sharing ───────────────────────────────────────────────────────────

  /** Public web10 people directory with best-effort profile avatars. */
  async listDirectoryPeople(): Promise<SearchPerson[]> {
    const page = await this.client.listPeopleDirectory({ limit: 50, offset: 0 })
    const people: SearchPerson[] = page.users
      .filter((u) => typeof u.username === 'string' && u.username.length > 0)
      .map((u) => ({
        username: u.username,
        displayName: typeof u.profile?.display_name === 'string' && u.profile.display_name.trim() ? u.profile.display_name.trim() : u.username,
        avatarUrl: null,
      }))
    if (people.length && this.me?.provider && typeof this.client.query === 'function') {
      try {
        const provider = this.me.provider
        const safe = people.filter((p) => /^[a-zA-Z0-9._@+-]{1,64}$/.test(p.username))
        if (safe.length) {
          const inList = safe.map((p) => `'${p.username.replaceAll("'", "''")}'`).join(', ')
          const groups = safe.map((p) => `${provider}/groups/users/${p.username}/followers`)
          const res = await this.client.query(
            `SELECT author_key AS author_key, body AS body FROM profile WHERE author_key IN (${inList}) QUALIFY row_number() OVER (PARTITION BY author_key ORDER BY created_at DESC) = 1`,
            { groups, prepare: { face: { bodyField: 'body', mediaField: 'avatar_ref', authorColumn: 'author_key', urlField: 'avatar_url' } } },
          )
          const avatars = new Map<string, string>()
          for (const row of Array.isArray(res.rows) ? res.rows : []) {
            if (typeof row.author_key === 'string' && typeof row.avatar_url === 'string' && /^https?:\/\//.test(row.avatar_url)) {
              avatars.set(row.author_key, row.avatar_url)
            }
          }
          for (const p of people) {
            const url = avatars.get(p.username)
            if (url) p.avatarUrl = url
          }
        }
      } catch (error) {
        log('directory avatars skipped:', error)
      }
    }
    return people
  }

  /** Social groups the signed-in user belongs to, enriched with public names when listed. */
  async listMySocialGroups(): Promise<SearchGroup[]> {
    this.need()
    const [mine, dirRes] = await Promise.all([
      this.client.getMyGroups({ tags: [SOCIAL_GROUP_TAG] }),
      this.http(`${API_ORIGIN}/v3/groups/directory?limit=50&offset=0`).then(
        (r) => (r.ok ? (r.json() as Promise<{ groups?: Array<{ group_id: string; name?: string; owner?: string; member_count?: number }> }>) : { groups: [] }),
        () => ({ groups: [] }),
      ),
    ])
    const meta = new Map((dirRes.groups ?? []).map((g) => [g.group_id, g]))
    return mine.map((g) => {
      const m = meta.get(g.group_id)
      const owner = m?.owner || groupCreator(g.group_id) || ''
      return {
        groupId: g.group_id,
        name: m?.name?.trim() || groupLabel(g.group_id),
        owner,
        memberCount: typeof m?.member_count === 'number' ? m.member_count : (g.member_count ?? 0),
      }
    })
  }

  async shareWithGroup(file: DriveFile, groupId: string): Promise<DriveFile> {
    this.mustOwn(file)
    if (!SHARING) throw new Error('Sharing isn’t available yet.')
    if (file.kind !== 'file') throw new Error('Folders can’t be shared yet. Share the files inside.')
    if (!groupId.includes('/groups/')) throw new Error('Pick a valid web10 group.')
    const allVersions = await this.versions(file)
    for (let i = 0; i < allVersions.length; i += 6) {
      await Promise.all(allVersions.slice(i, i + 6).map((v) => this.client.documentAttachment(v.id, groupId, { attached: true })))
    }
    await this.client.documentAttachment(file.id, groupId, { attached: true })
    const nextGroups = [...new Set([...(file.shared_groups ?? []), groupId])]
    return this.write(file, { shared_groups: nextGroups })
  }

  async unshareGroup(file: DriveFile, groupId: string): Promise<DriveFile> {
    this.mustOwn(file)
    const allVersions = await this.versions(file)
    for (let i = 0; i < allVersions.length; i += 6) {
      await Promise.all(allVersions.slice(i, i + 6).map((v) => this.client.documentAttachment(v.id, groupId, { attached: false })))
    }
    await this.client.documentAttachment(file.id, groupId, { attached: false })
    const nextGroups = (file.shared_groups ?? []).filter((g) => g !== groupId)
    return this.write(file, { shared_groups: nextGroups })
  }

  async people(file: DriveFile): Promise<Person[]> {
    if (!file.mine || !file.share) return []
    const members = await this.client.getGroupMembers(file.share, { limit: 500 })
    return members
      .map((m) => ({ key: m.member_key, role: m.role ?? 'viewer' }))
      .filter((m) => m.key !== file.owner && m.key !== ANYONE)
  }

  async shareWith(file: DriveFile, username: string): Promise<DriveFile> {
    const name = username.trim().replace(/^@/, '').toLowerCase()
    if (!/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(name)) throw new Error('Enter a web10 username, like ada.')
    if ([ANYONE, 'anon', 'authenticated'].includes(name)) throw new Error('That name is reserved. Use the link option instead.')
    if (name === file.owner) throw new Error('You already own this file.')
    const shared = await this.ensureShare(file)
    await this.client.addGroupMember(shared.share!, name, 'viewer')
    return shared
  }

  async unshareWith(file: DriveFile, username: string): Promise<void> {
    this.mustOwn(file)
    if (file.share) await this.client.removeGroupMember(file.share, username)
  }

  async setLink(file: DriveFile, on: boolean): Promise<DriveFile> {
    const shared = on ? await this.ensureShare(file) : file
    this.mustOwn(shared)
    if (!shared.share) return shared
    if (on) await this.client.addGroupMember(shared.share, ANYONE, 'viewer')
    else await this.client.removeGroupMember(shared.share, ANYONE)
    return this.write(shared, { link: on })
  }

  async leave(file: DriveFile): Promise<void> {
    if (!file.mine && file.share) await this.client.leaveGroup(file.share)
  }

  private async ensureShare(file: DriveFile): Promise<DriveFile> {
    const me = this.need()
    this.mustOwn(file)
    if (!SHARING) throw new Error('Sharing isn’t available yet.')
    if (file.kind !== 'file') throw new Error('Folders can’t be shared yet. Share the files inside.')
    let share = file.share
    if (!share) {
      const { group_id } = await this.client.createGroup(
        `drive-${file.id}`, 'invite', [OWNER_ROLE, VIEWER_ROLE],
        [{ member_key: me.username, role: 'owner' }],
        { discoverable: false, tags: [SHARE_TAG], membership_visibility: 'hidden' },
      )
      share = group_id
      // Recorded before the attachments so an interrupted share can resume.
      file = await this.write(file, { share })
    }
    // Only link what the group can't already see, so later shares are quick.
    const linked = new Set((await this.client.read(VERSIONS, { groups: [share], ref: file.id, order: 'desc', limit: PAGE })).map((d) => d.doc_id))
    const missing = (await this.versions(file)).filter((v) => !linked.has(v.id))
    for (let i = 0; i < missing.length; i += 6) {
      await Promise.all(missing.slice(i, i + 6).map((v) => this.client.documentAttachment(v.id, share, { attached: true })))
    }
    await this.client.documentAttachment(file.id, share, { attached: true })
    return file
  }

  // ── Plumbing ──────────────────────────────────────────────────────────

  private need(): Me {
    if (!this.me) throw new Error('Sign in to do that.')
    return this.me
  }

  private mustOwn(file: DriveFile) {
    this.need()
    if (!file.mine) throw new Error('Only the owner can change this file. Make a copy to edit it.')
  }

  private ensureHome(): Promise<void> {
    const me = this.need()
    this.homeReady ??= this.client.createGroup(
      'web10-drive', 'invite', [OWNER_ROLE], [{ member_key: me.username, role: 'owner' }],
      { discoverable: false, membership_visibility: 'hidden' },
    ).then(() => undefined, (error) => { this.homeReady = null; throw error })
    return this.homeReady
  }

  private async createRecord(init: Pick<FileBody, 'kind' | 'app' | 'title' | 'folder'> & Partial<FileBody>): Promise<DriveFile> {
    const me = this.need()
    await this.ensureHome()
    const body: FileBody = {
      format: 'web10-drive-file', v: 1, ext: '', starred: false, trashed: false, latest: null, size: 0,
      saved_at: new Date().toISOString(), share: null, shared_groups: [], link: false, copied_from: null, preview: null, ...init,
    }
    const doc = await this.client.create(FILES, { ...body }, { groups: [this.home] })
    return parseFile({ ...doc, author_key: me.username, body: { ...body } }, me.username)!
  }

  private async write(file: DriveFile, change: Partial<FileBody>): Promise<DriveFile> {
    await this.client.update(file.id, { ...change })
    return { ...file, ...change }
  }

  private async addVersion(
    file: DriveFile, payload: Payload, blob: VersionBody['blob'], note: string, size?: number,
  ): Promise<DriveFile> {
    const bytes = size ?? payload.bytes?.byteLength ?? new TextEncoder().encode(JSON.stringify(payload.content ?? null)).byteLength
    const body: VersionBody = {
      format: 'web10-drive-version', v: 1,
      content: blob ? null : payload.content ?? null,
      blob, mime: payload.mime, size: bytes, note,
    }
    const doc = await this.client.create(VERSIONS, { ...body }, { groups: this.groupsFor(file), ref_value: file.id })
    log('saved version', doc.doc_id, 'of', file.id, bytes, 'bytes')
    return this.write(file, {
      latest: doc.doc_id, size: bytes, saved_at: new Date().toISOString(),
      ...(payload.preview !== undefined ? { preview: payload.preview } : {}),
    })
  }

  private async upload(filename: string, payload: Payload): Promise<VersionBody['blob']> {
    const { bytes, mime } = payload
    if (!bytes) return null
    if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('This file is over the 200 MB limit.')
    const safe = filename.replace(/[^\w.\- ]+/g, '_').slice(-120)
    const slot = await this.client.requestMediaUploadUrl({ filename: safe, mimeType: mime, sizeBytes: bytes.byteLength })
    const form = new FormData()
    for (const [key, value] of Object.entries(slot.fields)) form.append(key, value)
    form.append('file', new Blob([bytes as BlobPart], { type: mime }), safe)
    const res = await this.http(slot.upload_url, { method: 'POST', body: form })
    if (!res.ok) throw new Error(`Couldn’t upload the file (${res.status}).`)
    log('uploaded', bytes.byteLength, 'bytes')
    return { type: 'minio', value: slot.object_key }
  }
}
