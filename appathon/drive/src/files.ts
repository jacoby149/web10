import { appForExt, appInfo, splitName } from './apps.ts'
import { ensureExt } from './format.ts'
import { imageBlobToPdf, printNoteAsPdf } from './pdf.ts'
import type { Sort, View } from './route.ts'
import type { DriveFile, Payload } from './types.ts'

export function pathTo(files: DriveFile[], id: string | null): DriveFile[] {
  const byId = new Map(files.map((f) => [f.id, f]))
  const path: DriveFile[] = []
  for (let at = id ? byId.get(id) : undefined; at && !path.includes(at); at = at.folder ? byId.get(at.folder) : undefined) path.unshift(at)
  return path
}

/** True when the file, or any folder it sits in, is in the trash. */
export function inTrash(files: DriveFile[], file: DriveFile): boolean {
  return file.trashed || pathTo(files, file.folder).some((f) => f.trashed)
}

export function insideOf(files: DriveFile[], folder: DriveFile): DriveFile[] {
  return files.filter((f) => f.id !== folder.id && pathTo(files, f.id).some((p) => p.id === folder.id))
}

interface Filter { view: View; folder: string | null; q: string; app: string; sort: Sort }

export function visible(mine: DriveFile[], shared: DriveFile[], { view, folder, q, app, sort }: Filter): DriveFile[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const known = new Set(mine.map((f) => f.id))
  const pool = view === 'shared' ? shared : view === 'recent' ? [...mine, ...shared] : mine
  const list = pool.filter((f) => {
    if (view === 'trash') { if (!f.trashed) return false } else if (f.mine && inTrash(mine, f)) return false
    if (view === 'recent' && f.kind === 'folder') return false
    if (view === 'starred' && !f.starred) return false
    // Searching looks everywhere in My Drive, not only the open folder.
    if (view === 'mine' && !words.length) {
      const parent = f.folder && known.has(f.folder) ? f.folder : null
      if (parent !== folder) return false
    }
    if (app && f.app !== app) return false
    const text = `${f.title} ${f.preview?.kind === 'text' ? f.preview.value : ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  const time = (f: DriveFile) => Date.parse(f.saved_at) || 0
  return list.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
    if (sort === 'name') return a.title.localeCompare(b.title, undefined, { numeric: true })
    if (sort === 'size') return b.size - a.size
    return time(b) - time(a)
  }).slice(0, view === 'recent' ? 60 : undefined)
}

export function bytesText(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  return `${(n / 1024 ** 2).toFixed(1)} MB`
}

/** web10 timestamps are UTC, sometimes without saying so. */
export function parseTime(value: string): number {
  const iso = value.includes('T') ? value : value.replace(' ', 'T')
  return Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`)
}

export function ago(value: string, now = Date.now()): string {
  const at = parseTime(value)
  if (Number.isNaN(at)) return ''
  const s = Math.max(0, (now - at) / 1000)
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: s > 300 * 86400 ? 'numeric' : undefined })
}

export async function readUpload(file: File): Promise<{ app: string; title: string; ext: string; payload: Payload }> {
  const { title, ext } = splitName(file.name)
  const app = appForExt(ext)
  if (app === 'note') {
    const markdown = await file.text()
    return { app, title, ext: 'md', payload: { content: { markdown }, mime: 'application/json', preview: { kind: 'text', value: markdown.slice(0, 400) } } }
  }
  if (app === 'board') {
    const scene = JSON.parse(await file.text().catch(() => 'null'))
    if (!Array.isArray(scene?.elements)) throw new Error(`${file.name} is not a board file.`)
    return { app, title, ext, payload: { content: { elements: scene.elements, files: scene.files ?? {} }, mime: 'application/json', preview: null } }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  return { app, title, ext, payload: { bytes, mime: file.type || appInfo(app).mime, preview: await imagePreview(file) } }
}

async function imagePreview(file: File): Promise<Payload['preview']> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return null
  try {
    const image = await createImageBitmap(file)
    const scale = Math.min(1, 360 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { kind: 'image', value: canvas.toDataURL('image/webp', 0.75) }
  } catch {
    return null
  }
}

export function downloadBytes(filename: string, bytes: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function download(file: Pick<DriveFile, 'app' | 'title' | 'ext'>, payload: Payload) {
  const content = payload.content as { markdown?: string; elements?: unknown[]; files?: unknown } | undefined
  const data = payload.bytes
    ? new Blob([payload.bytes as BlobPart], { type: payload.mime })
    : file.app === 'note'
      ? new Blob([content?.markdown ?? ''], { type: 'text/markdown' })
      : new Blob([JSON.stringify({ type: 'excalidraw', version: 2, source: 'web10-drive', elements: content?.elements ?? [], appState: {}, files: content?.files ?? {} }, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = file.ext ? `${file.title}.${file.ext}` : file.title
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Downloads a stored file as a PDF without ever modifying the stored version. */
export async function downloadAsPdf(file: Pick<DriveFile, 'app' | 'title' | 'ext'>, payload: Payload): Promise<void> {
  const pdfName = ensureExt(file.title, 'pdf')
  if (file.app === 'pdf' && payload.bytes) {
    downloadBytes(pdfName, payload.bytes, 'application/pdf')
    return
  }
  if (file.app === 'note') {
    const markdown = (payload.content as { markdown?: string } | undefined)?.markdown ?? ''
    printNoteAsPdf(file.title, markdown)
    return
  }
  if (file.app === 'board') {
    const { boardPicture } = await import('./editors/boardPicture.ts')
    const svg = await boardPicture(payload.content)
    if (!svg) throw new Error('This board is empty.')
    downloadBytes(pdfName, await imageBlobToPdf(svg), 'application/pdf')
    return
  }
  if (payload.bytes && payload.mime.startsWith('image/')) {
    downloadBytes(pdfName, await imageBlobToPdf(new Blob([payload.bytes as BlobPart], { type: payload.mime })), 'application/pdf')
    return
  }
  throw new Error('Open this file to export it as a PDF.')
}
