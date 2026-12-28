import registry from './registry.json'
import studioApps from './studio.json'

export interface CraftApp {
  craft: string
  name: string
  noun: string
  version: string
  sha256: string
  mb: number
  ext: string
  opens: string[]
  mime: string
  create: boolean
  /** Command that starts a blank file, for apps that open on a home screen. */
  start?: string
  save: { command?: string; path?: boolean; key?: string }
  /** Optional command that produces a PDF export without modifying the open file. */
  exportPdf?: { command: string; params?: Record<string, unknown>; result?: 'base64' }
}

export const craftApps = registry as Record<string, CraftApp>
export const studio = studioApps as Record<string, { name: string; about: string; version: string; sha256: string; mb: number }>

export interface AppInfo { id: string; name: string; noun: string; ext: string; mime: string; mb: number; create: boolean }

const native: AppInfo[] = [
  { id: 'note', name: 'Notes', noun: 'note', ext: 'md', mime: 'application/json', mb: 0, create: true },
  { id: 'board', name: 'Board', noun: 'board', ext: 'excalidraw', mime: 'application/json', mb: 0, create: true },
]

export const apps: AppInfo[] = [
  ...native,
  ...Object.entries(craftApps).map(([id, a]) => ({ id, name: a.name, noun: a.noun, ext: a.ext, mime: a.mime, mb: a.mb, create: a.create })),
]

const other: AppInfo = { id: 'file', name: 'File', noun: 'file', ext: '', mime: 'application/octet-stream', mb: 0, create: false }

export const appInfo = (id: string): AppInfo => apps.find((a) => a.id === id) ?? other

export function splitName(name: string): { title: string; ext: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return { title: name || 'Untitled', ext: '' }
  return { title: name.slice(0, dot), ext: name.slice(dot + 1).toLowerCase() }
}

export function appForExt(ext: string): string {
  if (ext === 'md' || ext === 'txt' || ext === 'markdown') return 'note'
  if (ext === 'excalidraw') return 'board'
  return Object.entries(craftApps).find(([, a]) => a.opens.includes(ext))?.[0] ?? 'file'
}

export function canExportPdf(app: string): boolean {
  if (app === 'note' || app === 'board') return true
  return !!craftApps[app]?.exportPdf
}
