// Zero-dependency PDF helpers for native Drive apps (Boards, Notes) and images.

const encoder = new TextEncoder()

/**
 * Wraps baseline JPEG bytes into a valid single-page PDF 1.4 document sized
 * to fit US Letter (612x792 pt) with clean margins in matching orientation.
 */
export function jpegToPdf(jpeg: Uint8Array, width: number, height: number): Uint8Array {
  const safeW = Math.max(1, Math.round(width))
  const safeH = Math.max(1, Math.round(height))
  const landscape = safeW > safeH
  const pageW = landscape ? 792 : 612
  const pageH = landscape ? 612 : 792
  const margin = 36
  const maxW = pageW - margin * 2
  const maxH = pageH - margin * 2
  const scale = Math.min(maxW / safeW, maxH / safeH)
  const drawW = Number((safeW * scale).toFixed(2))
  const drawH = Number((safeH * scale).toFixed(2))
  const drawX = Number(((pageW - drawW) / 2).toFixed(2))
  const drawY = Number(((pageH - drawH) / 2).toFixed(2))

  const content = `q\n${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm\n/Im0 Do\nQ\n`
  const contentBytes = encoder.encode(content)

  const parts: Uint8Array[] = []
  const offsets: number[] = [0]
  let pos = 0
  const push = (chunk: Uint8Array) => { parts.push(chunk); pos += chunk.byteLength }
  const text = (value: string) => push(encoder.encode(value))
  const obj = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = pos
    text(`${id} 0 obj\n${body}\n`)
    if (stream) {
      text('stream\n')
      push(stream)
      text('\nendstream\n')
    }
    text('endobj\n')
  }

  text('%PDF-1.4\n%\xff\xff\xff\xff\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)
  obj(
    4,
    `<< /Type /XObject /Subtype /Image /Width ${safeW} /Height ${safeH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.byteLength} >>`,
    jpeg,
  )
  obj(5, `<< /Length ${contentBytes.byteLength} >>`, contentBytes)

  const xrefAt = pos
  text(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
  for (let i = 1; i < offsets.length; i++) {
    text(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  }
  text(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`)

  const out = new Uint8Array(pos)
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.byteLength }
  return out
}

/** Converts an image/SVG Blob into a white-backed JPEG and wraps it in a PDF. */
export async function imageBlobToPdf(blob: Blob, maxEdge = 2400): Promise<Uint8Array> {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const natW = img.naturalWidth || 1200
    const natH = img.naturalHeight || 900
    const scale = Math.min(1, maxEdge / Math.max(natW, natH))
    const width = Math.max(1, Math.round(natW * scale))
    const height = Math.max(1, Math.round(natH * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)
    return await canvasToPdf(canvas)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function canvasToPdf(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render PDF image.'))), 'image/jpeg', 0.92)
  })
  return jpegToPdf(new Uint8Array(await blob.arrayBuffer()), canvas.width, canvas.height)
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function safeHref(raw: string): string | null {
  try {
    const u = new URL(raw.trim())
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : null
  } catch {
    return null
  }
}

function inlineMd(text: string): string {
  let out = escapeHtml(text)
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>')
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) => {
    const href = safeHref(url.replace(/&amp;/g, '&'))
    return href ? `<a href="${escapeHtml(href)}">${label}</a>` : label
  })
  return out
}

/** Escaped, self-contained Markdown → HTML converter for clean Note PDF printing. */
export function markdownToPrintHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let inCode = false
  let codeLines: string[] = []
  let listTag: 'ul' | 'ol' | null = null
  const closeList = () => { if (listTag) { out.push(`</${listTag}>`); listTag = null } }

  for (const raw of lines) {
    if (/^```/.test(raw)) {
      closeList()
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`)
        codeLines = []
        inCode = false
      } else {
        inCode = true
      }
      continue
    }
    if (inCode) { codeLines.push(raw); continue }
    const line = raw.trimEnd()
    if (!line.trim()) { closeList(); continue }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      closeList()
      const level = heading[1]!.length
      out.push(`<h${level}>${inlineMd(heading[2]!)}</h${level}>`)
      continue
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      closeList()
      out.push('<hr />')
      continue
    }
    const quote = /^>\s?(.*)$/.exec(line)
    if (quote) {
      closeList()
      out.push(`<blockquote>${inlineMd(quote[1]!)}</blockquote>`)
      continue
    }
    const task = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line)
    if (task) {
      if (listTag !== 'ul') { closeList(); listTag = 'ul'; out.push('<ul class="tasks">') }
      const checked = task[1]!.toLowerCase() === 'x' ? '&#9745;' : '&#9744;'
      out.push(`<li><span class="box">${checked}</span> ${inlineMd(task[2]!)}</li>`)
      continue
    }
    const ul = /^[-*]\s+(.*)$/.exec(line)
    if (ul) {
      if (listTag !== 'ul') { closeList(); listTag = 'ul'; out.push('<ul>') }
      out.push(`<li>${inlineMd(ul[1]!)}</li>`)
      continue
    }
    const ol = /^\d+\.\s+(.*)$/.exec(line)
    if (ol) {
      if (listTag !== 'ol') { closeList(); listTag = 'ol'; out.push('<ol>') }
      out.push(`<li>${inlineMd(ol[1]!)}</li>`)
      continue
    }
    closeList()
    out.push(`<p>${inlineMd(line)}</p>`)
  }
  if (inCode) out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`)
  closeList()
  return out.join('\n')
}

/**
 * Opens the browser's Print / Save as PDF dialog for a Note using a clean
 * hidden iframe so Drive chrome never appears in the exported PDF.
 */
export function printNoteAsPdf(title: string, markdown: string): void {
  const frame = document.createElement('iframe')
  frame.title = `${title} (PDF)`
  frame.setAttribute('aria-hidden', 'true')
  frame.style.position = 'fixed'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  frame.style.right = '0'
  frame.style.bottom = '0'
  document.body.append(frame)

  const doc = frame.contentDocument
  const win = frame.contentWindow
  if (!doc || !win) { frame.remove(); return }
  doc.open()
  doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title><style>
    @page { margin: 0.75in; }
    body { margin: 0; color: #111827; background: #ffffff; font: 15px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif; }
    h1 { font-size: 26px; line-height: 1.2; margin: 0 0 12px; }
    h2 { font-size: 20px; line-height: 1.3; margin: 20px 0 8px; }
    h3 { font-size: 16px; line-height: 1.35; margin: 16px 0 6px; }
    p, ul, ol, blockquote, pre { margin: 0 0 12px; }
    ul, ol { padding-left: 24px; }
    ul.tasks { list-style: none; padding-left: 4px; }
    .box { display: inline-block; width: 1.2em; }
    blockquote { padding-left: 14px; border-left: 3px solid #9ca3af; color: #4b5563; }
    code { padding: 1px 4px; border-radius: 3px; background: #f3f4f6; font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; }
    pre { padding: 12px; border-radius: 6px; background: #f3f4f6; overflow-wrap: anywhere; white-space: pre-wrap; }
    pre code { padding: 0; background: none; }
    hr { border: 0; border-top: 1px solid #d1d5db; margin: 18px 0; }
    a { color: #1d4ed8; text-decoration: underline; }
  </style></head><body>${markdownToPrintHtml(markdown)}</body></html>`)
  doc.close()

  const cleanup = () => setTimeout(() => frame.remove(), 1000)
  win.addEventListener('afterprint', cleanup, { once: true })
  win.focus()
  win.print()
  setTimeout(() => frame.remove(), 60_000)
}
