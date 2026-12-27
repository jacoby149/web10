import type { Payload } from './types.ts'

// Unsaved work, kept in this browser only until it is saved to web10.
export interface Draft { payload: Payload; base: string | null; at: number }

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('web10-drive', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('drafts')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const request = work(db.transaction('drafts', mode).objectStore('drafts'))
      request.onsuccess = () => { resolve(request.result); db.close() }
      request.onerror = () => { reject(request.error); db.close() }
    }
  })
}

const key = (user: string, file: string) => `${user}/${file}`

export const readDraft = (user: string, file: string) =>
  run<Draft | undefined>('readonly', (s) => s.get(key(user, file))).catch(() => undefined)
export const writeDraft = (user: string, file: string, draft: Draft) =>
  run('readwrite', (s) => s.put(draft, key(user, file))).catch((e) => console.error('[drive] draft not kept:', e))
export const dropDraft = (user: string, file: string) =>
  run('readwrite', (s) => s.delete(key(user, file))).catch(() => undefined)
