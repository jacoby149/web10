import type { Payload } from '../types.ts'

export interface ExportedFile {
  name: string
  bytes: Uint8Array
  mime: string
  message?: string
}

export interface EditorHandle {
  /** The current contents, ready to save. */
  read(): Promise<Payload>
  /** Exports a PDF copy without overwriting the open document. Returns null if handled via print sheet. */
  exportPdf?(): Promise<ExportedFile | null>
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
  /** An export or Save As copy came back from inside the editor (downloaded, never saved). */
  onExported?(file: ExportedFile): void
}
