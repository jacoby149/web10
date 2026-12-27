// Runs on the editor origin, which has no web10 login. It frames one ArtCraft
// build on its own origin and passes files between that build and Drive.
import { craftApps, type CraftApp } from './apps.ts'
import { DRIVE_ORIGINS } from './config.ts'
import type { FromHolder, ToHolder } from './bridge.ts'

interface CraftApi {
  execute(command: string, params?: unknown): Promise<unknown>
  screenshot(params?: unknown): Promise<{ data?: string }>
}

const log = (...args: unknown[]) => console.log('[drive-holder]', ...args)
const parentOrigin = DRIVE_ORIGINS.find((origin) => document.referrer.startsWith(`${origin}/`))
const send = (message: FromHolder, transfer: Transferable[] = []) => {
  if (parentOrigin) window.parent.postMessage(message, parentOrigin, transfer)
}

let app: CraftApp | null = null
let frame: HTMLIFrameElement | null = null
let fileName = ''
let opening: ArrayBuffer | null = null
let pending: { id: number; timer: number } | null = null
let saved: { name: string; bytes: ArrayBuffer } | null = null
let settle = 0

const api = () => (frame?.contentWindow as unknown as Record<string, CraftApi> | null)?.[app!.craft]

async function preview(): Promise<string | null> {
  try {
    const shot = await Promise.race([
      api()!.screenshot(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('slow')), 3000)),
    ])
    if (!shot?.data) return null
    const image = new Image()
    image.src = `data:image/png;base64,${shot.data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 360
    canvas.height = 240
    const scale = Math.max(canvas.width / image.width, canvas.height / image.height)
    canvas.getContext('2d')!.drawImage(image, 0, 0, image.width * scale, image.height * scale)
    return canvas.toDataURL('image/webp', 0.7)
  } catch (error) {
    log('no preview:', error)
    return null
  }
}

function fail(message: string) {
  const id = pending?.id ?? null
  if (pending) clearTimeout(pending.timer)
  pending = null
  send({ type: 'holder:failed', id, message })
}

async function save(id: number) {
  if (!app || !frame) return
  if (pending) clearTimeout(pending.timer)
  pending = { id, timer: window.setTimeout(() => fail('The editor did not answer. Try saving from its File menu.'), 20_000) }
  const { command, path, key } = app.save
  try {
    if (command) {
      const run = api()
      if (typeof run?.execute !== 'function') throw new Error('This editor is not ready yet.')
      await run.execute(command, path ? { path: fileName } : {})
    } else if (key) {
      const canvas = frame.contentDocument?.querySelector('canvas')
      const view = frame.contentWindow as (Window & typeof globalThis) | null
      if (!canvas || !view) throw new Error('This editor is not ready yet.')
      const mac = /Mac|iPhone|iPad/.test(navigator.platform)
      // A key press gives no answer, so one sent while the file is still opening
      // would be lost. Press again until this save finishes.
      // Editors also ignore keys while Drive's own Save button has the focus.
      while (pending?.id === id) {
        view.focus()
        canvas.focus()
        for (const type of ['keydown', 'keyup']) {
          canvas.dispatchEvent(new view.KeyboardEvent(type, {
            key, code: `Key${key.toUpperCase()}`, ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true,
          }))
        }
        await new Promise((resolve) => setTimeout(resolve, 5000))
      }
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
}

async function finishSave() {
  if (!saved) return
  const { name, bytes } = saved
  saved = null
  const id = pending?.id ?? null
  if (pending) clearTimeout(pending.timer)
  pending = null
  const image = await preview()
  send({ type: 'holder:saved', id, name, bytes, preview: image }, [bytes])
}

async function ready() {
  if (!app || !frame?.contentWindow) return
  try {
    if (opening) {
      const bytes = opening
      opening = null
      frame.contentWindow.postMessage({ type: `${app.craft}:open`, name: fileName, bytes }, location.origin, [bytes])
    } else if (app.start) {
      await api()?.execute(app.start, {})
    }
    send({ type: 'holder:ready' })
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
}

function fromEditor(data: { type?: string; name?: string; bytes?: unknown; dirty?: boolean; error?: string }) {
  switch (data.type?.slice(app!.craft.length + 1)) {
    case 'ready': void ready(); break
    case 'dirty': send({ type: 'holder:dirty', dirty: data.dirty === true }); break
    case 'failed': fail(data.error || 'The editor could not open this file.'); break
    case 'save': {
      const { bytes } = data
      const buffer = bytes instanceof ArrayBuffer ? bytes : ArrayBuffer.isView(bytes)
        ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength).slice().buffer
        : null
      if (!buffer) break
      // Some editors post the same save twice; keep the last one.
      saved = { name: data.name ?? fileName, bytes: buffer as ArrayBuffer }
      clearTimeout(settle)
      settle = window.setTimeout(() => void finishSave(), 250)
    }
  }
}

function open(message: Extract<ToHolder, { type: 'drive:open' }>) {
  const next = craftApps[message.app]
  if (frame || !next) return
  app = next
  fileName = message.name
  opening = message.bytes
  frame = document.createElement('iframe')
  frame.title = `${next.name} editor`
  frame.allow = 'clipboard-read; clipboard-write; fullscreen'
  const query = new URLSearchParams({ host: 'parent', author: message.author })
  frame.src = `/craft/${next.craft}/?${query}`
  document.body.append(frame)
}

window.addEventListener('message', (event) => {
  if (frame && event.source === frame.contentWindow && event.origin === location.origin) {
    if (typeof event.data?.type === 'string' && event.data.type.startsWith(`${app!.craft}:`)) fromEditor(event.data)
    return
  }
  if (event.source !== window.parent || event.origin !== parentOrigin) return
  const message = event.data as ToHolder
  if (message?.type === 'drive:open') open(message)
  if (message?.type === 'drive:save') void save(message.id)
})

if (parentOrigin && parentOrigin !== location.origin) send({ type: 'holder:hello' })
else document.body.textContent = 'This page only works inside web10 Drive.'
