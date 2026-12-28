// Pure format, extension, MIME, and magic-byte guards shared by the isolated
// editor holder, the Drive UI, and DriveStore.save().

export type FileKindHint = 'pdf' | 'zip' | 'ole' | 'png' | 'jpeg' | 'gif' | 'webp' | 'unknown'

const EXT_MIMES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  deckcraft: 'application/vnd.storyteller.deckcraft+zip',
  vectorcraft: 'application/x-vectorcraft',
  dxf: 'image/vnd.dxf',
  fcproj: 'application/x-filmcraft',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  html: 'text/html',
  htm: 'text/html',
  json: 'application/json',
  xml: 'application/xml',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  eps: 'application/postscript',
  outline: 'text/plain',
}

/** Formats that are always one-way exports when produced while editing another file type. */
const EXPORT_ONLY_EXTS = new Set([
  'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'eps', 'csv', 'html', 'htm', 'md', 'markdown', 'txt', 'outline',
])

const ZIP_EXTS = new Set(['docx', 'xlsx', 'pptx', 'deckcraft', 'odt', 'ods', 'odp', 'zip'])
const OFFICE_EXTS = new Set(['docx', 'xlsx', 'pptx', 'doc', 'xls', 'ppt'])
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

export function extOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return ''
  return base.slice(dot + 1).toLowerCase()
}

export function baseNameOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base || 'Untitled'
}

export function ensureExt(name: string, ext: string): string {
  const clean = ext.replace(/^\./, '').toLowerCase()
  if (!clean) return name || 'Untitled'
  return extOf(name) === clean ? name : `${baseNameOf(name)}.${clean}`
}

export function mimeForName(name: string, fallback = 'application/octet-stream'): string {
  return EXT_MIMES[extOf(name)] ?? fallback
}

export function sniffKind(bytes: Uint8Array): FileKindHint {
  if (bytes.byteLength >= 5
    && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return 'pdf'
  }
  if (bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b
    && ((bytes[2] === 0x03 && bytes[3] === 0x04)
      || (bytes[2] === 0x05 && bytes[3] === 0x06)
      || (bytes[2] === 0x07 && bytes[3] === 0x08))) {
    return 'zip'
  }
  if (bytes.byteLength >= 8
    && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0
    && bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1) {
    return 'ole'
  }
  if (bytes.byteLength >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'png'
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg'
  }
  if (bytes.byteLength >= 6
    && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38
    && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) {
    return 'gif'
  }
  if (bytes.byteLength >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'webp'
  }
  return 'unknown'
}

export function bytesMatchExt(expectedExt: string, bytes: Uint8Array): { ok: true } | { ok: false; message: string } {
  const ext = expectedExt.replace(/^\./, '').toLowerCase()
  if (!ext || bytes.byteLength === 0) return { ok: true }
  const kind = sniffKind(bytes)

  if (ext === 'pdf') {
    if (kind !== 'pdf') return { ok: false, message: 'Refused to save: the data is not a valid PDF.' }
    return { ok: true }
  }
  // Never let a PDF overwrite a non-PDF file (the exact bug that broke shared docs).
  if (kind === 'pdf') {
    return { ok: false, message: `Refused to overwrite a .${ext} file with PDF data. Use Download as PDF instead.` }
  }
  if (ZIP_EXTS.has(ext)) {
    const allowed = OFFICE_EXTS.has(ext) ? kind === 'zip' || kind === 'ole' : kind === 'zip'
    if (!allowed) {
      return { ok: false, message: `Refused to save: the data does not match the .${ext} format.` }
    }
    return { ok: true }
  }
  if (IMAGE_EXTS.has(ext)) {
    const want = ext === 'jpg' ? 'jpeg' : ext
    if (kind !== want) {
      return { ok: false, message: `Refused to save: the data does not match the .${ext} image format.` }
    }
  }
  return { ok: true }
}

export type SaveVerdict =
  | { ok: true }
  | { ok: false; reason: 'export' | 'save-as' | 'mismatch'; mime: string; name: string; message: string }

/**
 * Decides whether an incoming `<craft>:save` payload is a genuine save of the
 * open file or a one-way export / Save As copy that must download instead.
 */
export function classifyCraftSave(
  expectedExt: string,
  incomingName: string,
  bytes: Uint8Array,
  saveAs: boolean,
  requestedSave: boolean,
): SaveVerdict {
  const want = expectedExt.replace(/^\./, '').toLowerCase()
  const got = extOf(incomingName)
  const kind = sniffKind(bytes)

  // Magic-byte PDF check beats everything — even if an editor sends a wrong name.
  if (want && want !== 'pdf' && kind === 'pdf') {
    const pdfName = got === 'pdf' ? incomingName : ensureExt(incomingName || 'document', 'pdf')
    return {
      ok: false,
      reason: 'export',
      mime: 'application/pdf',
      name: pdfName,
      message: `Downloaded ${pdfName}. Your original file wasn’t changed.`,
    }
  }

  // Different extension than the open file.
  if (want && got && got !== want) {
    const mime = mimeForName(incomingName, 'application/octet-stream')
    if (EXPORT_ONLY_EXTS.has(got) || !requestedSave) {
      return {
        ok: false,
        reason: saveAs && !EXPORT_ONLY_EXTS.has(got) ? 'save-as' : 'export',
        mime,
        name: incomingName,
        message: `Downloaded ${incomingName}. Your original file wasn’t changed.`,
      }
    }
    return {
      ok: false,
      reason: 'mismatch',
      mime,
      name: incomingName,
      message: `Refused to overwrite a .${want} file with .${got} data.`,
    }
  }

  // Explicit Save As to a different filename/format when not triggered by Drive's own Save button.
  if (saveAs && !requestedSave && got && want && got !== want) {
    const mime = mimeForName(incomingName, 'application/octet-stream')
    return {
      ok: false,
      reason: 'save-as',
      mime,
      name: incomingName,
      message: `Downloaded ${incomingName}. Your original file wasn’t changed.`,
    }
  }

  // Validate bytes match the open file's format before allowing an overwrite.
  const check = bytesMatchExt(want, bytes)
  if (!check.ok) {
    return {
      ok: false,
      reason: 'mismatch',
      mime: mimeForName(incomingName, 'application/octet-stream'),
      name: incomingName,
      message: check.message,
    }
  }

  return { ok: true }
}

/** Strict error thrown by DriveStore.save() as a defense-in-depth guardrail. */
export function assertBytesMatchFile(ext: string, bytes: Uint8Array | undefined): void {
  if (!bytes) return
  const check = bytesMatchExt(ext, bytes)
  if (!check.ok) throw new Error(check.message)
}
