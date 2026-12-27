/** Messages between Drive and the editor holder, which live on different origins. */
export type ToHolder =
  | { type: 'drive:open'; app: string; name: string; author: string; bytes: ArrayBuffer | null }
  | { type: 'drive:save'; id: number }

export type FromHolder =
  | { type: 'holder:hello' }
  | { type: 'holder:ready' }
  | { type: 'holder:dirty'; dirty: boolean }
  /** `id` is null when the person saved from inside the editor. */
  | { type: 'holder:saved'; id: number | null; name: string; bytes: ArrayBuffer; preview: string | null }
  | { type: 'holder:failed'; id: number | null; message: string }

const kinds = new Set(['holder:hello', 'holder:ready', 'holder:dirty', 'holder:saved', 'holder:failed'])

export function fromHolder(event: MessageEvent, source: Window | null | undefined, origin: string): FromHolder | null {
  if (!source || event.source !== source || event.origin !== origin) return null
  const data = event.data as FromHolder
  if (!data || !kinds.has(data.type)) return null
  if (data.type === 'holder:saved' && !(data.bytes instanceof ArrayBuffer)) return null
  return data
}
