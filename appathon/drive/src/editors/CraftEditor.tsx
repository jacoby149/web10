import { useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { craftApps } from '../apps.ts'
import { fromHolder, type ToHolder } from '../bridge.ts'
import { CRAFT_ORIGIN } from '../config.ts'
import { classifyCraftSave, extOf } from '../format.ts'
import type { Payload } from '../types.ts'
import { ARTCRAFT_URL, craftDisplayName } from '../ui/ArtCraftCredit.tsx'
import type { EditorProps, ExportedFile } from './types.ts'

// Always address holder.html at its fixed path on the isolated editor origin,
// even when Drive is opened on a nested category route like /docs/<id>.
const source = `${CRAFT_ORIGIN}/drive/holder.html`

export default function CraftEditor(props: EditorProps) {
  const { app, name, author, initial } = props
  const info = craftApps[app]!
  const frame = useRef<HTMLIFrameElement>(null)
  const live = useRef(props)
  live.current = props
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [problem, setProblem] = useState('')
  const sameOrigin = CRAFT_ORIGIN === location.origin

  useEffect(() => {
    if (sameOrigin) return
    const waiting = new Map<number, { resolve(p: Payload): void; reject(e: Error): void }>()
    const waitingExports = new Map<number, { resolve(f: ExportedFile): void; reject(e: Error): void }>()
    let next = 1
    const post = (message: ToHolder, transfer: Transferable[] = []) =>
      frame.current?.contentWindow?.postMessage(message, CRAFT_ORIGIN, transfer)
    const slow = window.setTimeout(() => {
      setProblem(`${info.name} is taking a long time to start. Its files may not be installed on this server.`)
    }, 60_000)

    const listen = (event: MessageEvent) => {
      const message = fromHolder(event, frame.current?.contentWindow, CRAFT_ORIGIN)
      if (!message) return
      switch (message.type) {
        case 'holder:hello': {
          const bytes = initial?.bytes?.slice().buffer as ArrayBuffer | undefined
          post({ type: 'drive:open', app, name, author, bytes: bytes ?? null }, bytes ? [bytes] : [])
          break
        }
        case 'holder:ready':
          clearTimeout(slow)
          setProblem('')
          setState('ready')
          live.current.onHandle({
            read: () => new Promise((resolve, reject) => {
              const id = next++
              waiting.set(id, { resolve, reject })
              if (info.save.key) frame.current?.focus()
              post({ type: 'drive:save', id })
            }),
            ...(info.exportPdf ? {
              exportPdf: () => new Promise<ExportedFile>((resolve, reject) => {
                const id = next++
                waitingExports.set(id, { resolve, reject })
                post({ type: 'drive:export-pdf', id })
              }),
            } : {}),
          })
          break
        case 'holder:dirty':
          live.current.onDirty(message.dirty)
          break
        case 'holder:exported': {
          const exported: ExportedFile = {
            name: message.name,
            bytes: new Uint8Array(message.bytes),
            mime: message.mime,
            message: message.message,
          }
          const asked = message.id === null ? undefined : waitingExports.get(message.id)
          if (asked) { waitingExports.delete(message.id!); asked.resolve(exported) }
          else live.current.onExported?.(exported)
          break
        }
        case 'holder:saved': {
          const rawBytes = new Uint8Array(message.bytes)
          const expected = extOf(name) || info.ext
          const verdict = classifyCraftSave(expected, message.name || name, rawBytes, false, message.id !== null)
          if (!verdict.ok) {
            console.warn('[drive] blocked non-matching save from editor:', verdict)
            const asked = message.id === null ? undefined : waiting.get(message.id)
            if (verdict.reason === 'mismatch') {
              if (asked) { waiting.delete(message.id!); asked.reject(new Error(verdict.message)) }
              else setProblem(verdict.message)
              break
            }
            if (asked) { waiting.delete(message.id!); asked.reject(new Error(verdict.message)) }
            live.current.onExported?.({ name: verdict.name, bytes: rawBytes, mime: verdict.mime, message: verdict.message })
            break
          }
          const image = message.preview && message.preview.length < 60_000 ? message.preview : null
          const payload: Payload = {
            bytes: rawBytes, mime: info.mime,
            preview: image ? { kind: 'image', value: image } : undefined,
          }
          const asked = message.id === null ? undefined : waiting.get(message.id)
          if (asked) { waiting.delete(message.id!); asked.resolve(payload) } else live.current.onSave(payload)
          break
        }
        case 'holder:failed': {
          const askedSave = message.id === null ? undefined : waiting.get(message.id)
          const askedExport = message.id === null ? undefined : waitingExports.get(message.id)
          if (askedSave) { waiting.delete(message.id!); askedSave.reject(new Error(message.message)) }
          else if (askedExport) { waitingExports.delete(message.id!); askedExport.reject(new Error(message.message)) }
          else {
            clearTimeout(slow)
            setProblem(message.message)
            setState((s) => (s === 'ready' ? s : 'failed'))
          }
        }
      }
    }
    window.addEventListener('message', listen)
    return () => {
      clearTimeout(slow)
      window.removeEventListener('message', listen)
      live.current.onHandle(null)
      waiting.forEach((w) => w.reject(new Error('The editor was closed.')))
      waitingExports.forEach((w) => w.reject(new Error('The editor was closed.')))
    }
    // An editor instance is keyed to one opened version, so this runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (sameOrigin) return <p className="editor-note" role="alert">Editors must run on their own address. Set VITE_CRAFT_ORIGIN.</p>
  const craftLabel = craftDisplayName(info.craft)
  return (
    <div className="craft">
      <iframe ref={frame} src={source} title={`${info.name}: ${name}`} allow="clipboard-read; clipboard-write; fullscreen" />
      {state !== 'ready' && (
        <div className="craft-cover" role="status">
          {state === 'loading' && <span className="spinner" />}
          <span className="wasm-pill">Powered by ArtCraft · WebAssembly port</span>
          <strong>{state === 'loading' ? `Opening ${craftLabel} (${info.name})` : `${craftLabel} couldn’t open this`}</strong>
          <p>{problem || `The first time downloads about ${info.mb} MB of WebAssembly. After that it runs locally from your browser.`}</p>
          <a className="craft-cover-link" href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">
            Open-source pure Rust apps by ArtCraft <ExternalLink size={13} aria-hidden />
          </a>
        </div>
      )}
      {state === 'ready' && problem && <p className="craft-problem" role="alert">{problem} <button onClick={() => setProblem('')}>Dismiss</button></p>}
    </div>
  )
}
