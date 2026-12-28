/** Durable IndexedDB cache for silently fetched chapter texts and Whisper-aligned cues.
 * Gracefully degrades to a no-op if IndexedDB is blocked or unavailable.
 */

import type { AlignmentSource, TimedToken } from './align'
import type { PhraseCue } from './sync'

const DB_NAME = 'web10-diggity-run-cache-v1'
/** v2 drops alignments made before unread commentary was skipped. */
const DB_VERSION = 2
const TEXT_STORE = 'texts'
const CUE_STORE = 'cues'
const MAX_ENTRIES = 60

export interface CachedText {
  key: string
  text: string
  title: string
  source: string
  updatedAt: number
}

export interface CachedAlignment {
  key: string
  tokens: TimedToken[]
  cues: PhraseCue[]
  source: AlignmentSource
  matchRatio: number
  completed: boolean
  /** Indexes of the audio windows already transcribed. */
  doneWindows: number[]
  durationSec: number
  updatedAt: number
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (db.objectStoreNames.contains(CUE_STORE)) db.deleteObjectStore(CUE_STORE)
        if (!db.objectStoreNames.contains(TEXT_STORE)) {
          db.createObjectStore(TEXT_STORE, { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains(CUE_STORE)) {
          db.createObjectStore(CUE_STORE, { keyPath: 'key' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      // An older tab still holds v1 open: run uncached rather than stall.
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

export function chapterCacheKey(bookId: string, chapterKey: string): string {
  return `${bookId}::${chapterKey}`
}

function pruneStore(store: IDBObjectStore): void {
  const req = store.getAll()
  req.onsuccess = () => {
    const rows = (req.result ?? []) as Array<{ key: string; updatedAt?: number }>
    if (rows.length <= MAX_ENTRIES) return
    rows.sort((a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0))
    for (const old of rows.slice(0, rows.length - MAX_ENTRIES)) {
      store.delete(old.key)
    }
  }
}

export async function getCachedText(bookId: string, chapterKey: string): Promise<CachedText | null> {
  const db = await openCacheDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TEXT_STORE, 'readonly')
      const req = tx.objectStore(TEXT_STORE).get(chapterCacheKey(bookId, chapterKey))
      req.onsuccess = () => resolve((req.result as CachedText | undefined) ?? null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function putCachedText(entry: Omit<CachedText, 'key' | 'updatedAt'>, bookId: string, chapterKey: string): Promise<void> {
  const db = await openCacheDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(TEXT_STORE, 'readwrite')
      const store = tx.objectStore(TEXT_STORE)
      store.put({ ...entry, key: chapterCacheKey(bookId, chapterKey), updatedAt: Date.now() } satisfies CachedText)
      pruneStore(store)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function getCachedAlignment(bookId: string, chapterKey: string): Promise<CachedAlignment | null> {
  const db = await openCacheDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CUE_STORE, 'readonly')
      const req = tx.objectStore(CUE_STORE).get(chapterCacheKey(bookId, chapterKey))
      req.onsuccess = () => resolve((req.result as CachedAlignment | undefined) ?? null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function putCachedAlignment(
  entry: Omit<CachedAlignment, 'key' | 'updatedAt'>,
  bookId: string,
  chapterKey: string,
): Promise<void> {
  const db = await openCacheDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(CUE_STORE, 'readwrite')
      const store = tx.objectStore(CUE_STORE)
      store.put({ ...entry, key: chapterCacheKey(bookId, chapterKey), updatedAt: Date.now() } satisfies CachedAlignment)
      pruneStore(store)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}
