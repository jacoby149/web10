export type FileKind = 'file' | 'folder'
export type Preview = { kind: 'text' | 'image'; value: string }

/** The readable part of a `drive_files` record. */
export interface FileBody {
  format: 'web10-drive-file'
  v: 1
  kind: FileKind
  app: string
  title: string
  ext: string
  folder: string | null
  starred: boolean
  trashed: boolean
  latest: string | null
  size: number
  saved_at: string
  /** The group that shares this file, once it has ever been shared. */
  share: string | null
  /** Social groups this file is shared with (view-only). */
  shared_groups?: string[]
  link: boolean
  copied_from: { title: string; owner: string } | null
  preview: Preview | null
}

export interface DriveFile extends FileBody {
  id: string
  owner: string
  mine: boolean
  createdAt: string
  updatedAt: string
}

export interface StoredBlob { type: 'minio'; value: string; url?: string | null }

/** A `drive_versions` record. Never edited after it is written. */
export interface VersionBody {
  format: 'web10-drive-version'
  v: 1
  content: unknown
  blob: StoredBlob | null
  mime: string
  size: number
  note: string
}

export interface DriveVersion extends VersionBody {
  id: string
  fileId: string
  savedAt: string
}

/** What an editor opens and hands back. Exactly one of content or bytes is set. */
export interface Payload {
  content?: unknown
  bytes?: Uint8Array
  mime: string
  preview?: Preview | null
}

export interface Person { key: string; role: string }
export interface SearchPerson { username: string; displayName: string; avatarUrl?: string | null }
export interface SearchGroup { groupId: string; name: string; owner: string; memberCount: number }
