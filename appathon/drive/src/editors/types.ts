import type { Payload } from '../types.ts'

export interface EditorHandle {
  /** The current contents, ready to save. */
  read(): Promise<Payload>
}

export interface EditorProps {
  app: string
  name: string
  author: string
  initial: Payload | null
  readOnly: boolean
  onDirty(dirty: boolean): void
  onHandle(handle: EditorHandle | null): void
  /** The person saved from inside the editor. */
  onSave(payload: Payload): void
}
