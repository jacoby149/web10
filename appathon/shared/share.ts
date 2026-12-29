/** Shared theme-native Share button and dialog for every Appathon game and art tool.
 *
 * - Zero network calls until the player taps an explicit share action.
 * - Derives styling from each game's existing :root variables.
 * - Supports live canvas/world PNG snapshots copied to clipboard or shared via Web Share API.
 * - Opens web10 Social composer pre-filled with the link + optional message.
 */

import './share.css'
import { web10Origins } from './web10-sdk'

export interface SharePayload {
  title: string
  description?: string
  url: string
  text: string
  imageUrl?: string
  /** Optional live snapshot generator (e.g. Web10 Worlds 3D canvas PNG). */
  captureImage?: () => Promise<Blob | null>
  /** Filename when saving the snapshot image. */
  fileName?: string
  /** Optional badge shown on the preview image when using a live capture. */
  liveLabel?: string
}

let customProvider: (() => SharePayload) | null = null
let dialogEl: HTMLDialogElement | null = null
let currentBlob: Blob | null = null
let currentObjectUrl: string | null = null

export function registerShareProvider(provider: () => SharePayload): void {
  customProvider = provider
}

/** Pure URL builder for opening web10 Social's pre-filled post composer. */
export function socialComposeUrl(socialOrigin: string, url: string, text?: string): string {
  const base = socialOrigin.replace(/\/$/, '')
  const params = new URLSearchParams({ compose: '1', url })
  if (text && text.trim()) params.set('text', text.trim().slice(0, 280))
  return `${base}/feed?${params.toString()}`
}

/** Builds a clean shareable URL stripping ephemeral UI flags like embed=1 or view=how-to-play. */
export function cleanShareUrl(href: string = location.href): string {
  try {
    const u = new URL(href)
    u.searchParams.delete('embed')
    if (u.searchParams.get('view') === 'how-to-play' || u.searchParams.get('view') === 'play') {
      u.searchParams.delete('view')
    }
    u.hash = ''
    return u.href
  } catch {
    return href
  }
}

function defaultCaptureCanvas(): Promise<Blob | null> {
  const canvas = document.querySelector<HTMLCanvasElement>('canvas')
  if (!canvas || canvas.width === 0 || canvas.height === 0) return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    } catch {
      resolve(null)
    }
  })
}

function defaultPayload(): SharePayload {
  const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content?.trim()
  const title = ogTitle || document.title || 'web10 games'
  const description =
    document.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content?.trim()
    || document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content?.trim()
    || ''
  const url = cleanShareUrl(location.href)
  const shortTitle = title.replace(/\s*·\s*web10 (?:games|art|hubs)$/i, '').trim()
  return {
    title: shortTitle || title,
    description,
    url,
    text: `Check out ${shortTitle || title} on web10!`,
    imageUrl: './og-image.png',
    captureImage: defaultCaptureCanvas,
    fileName: `${(shortTitle || 'web10').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`,
  }
}

function resolvePayload(): SharePayload {
  const base = defaultPayload()
  if (!customProvider) return base
  const custom = customProvider()
  return {
    ...base,
    ...custom,
    url: cleanShareUrl(custom.url || base.url),
  }
}

function revokeSnapshot(): void {
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl)
    currentObjectUrl = null
  }
  currentBlob = null
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function copyImageToClipboard(blob: Blob): Promise<boolean> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch {
    return false
  }
}

function ensureDialog(): HTMLDialogElement {
  if (dialogEl) return dialogEl
  const d = document.createElement('dialog')
  d.id = 'w10-share-dialog'
  d.className = 'w10-share-dialog'
  d.setAttribute('aria-labelledby', 'w10-share-title')
  d.innerHTML = `
    <div class="w10-share-head">
      <h2 id="w10-share-title">Share</h2>
      <button type="button" class="w10-share-close" id="w10-share-close" aria-label="Close">&times;</button>
    </div>
    <div class="w10-share-preview">
      <div class="w10-share-img-wrap">
        <img class="w10-share-img" id="w10-share-img" alt="" />
        <span class="w10-share-img-tag" id="w10-share-img-tag" hidden></span>
      </div>
      <div class="w10-share-meta">
        <strong id="w10-share-card-title"></strong>
        <span id="w10-share-card-desc"></span>
      </div>
    </div>
    <div class="w10-share-actions">
      <button type="button" class="w10-share-primary" id="w10-share-social">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7Z"/></svg>
        <span>Post to web10 Social</span>
      </button>
      <div class="w10-share-row">
        <button type="button" class="w10-share-secondary" id="w10-share-copy">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          <span>Copy link</span>
        </button>
        <button type="button" class="w10-share-secondary" id="w10-share-save" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>
          <span>Save photo</span>
        </button>
        <button type="button" class="w10-share-secondary" id="w10-share-native" hidden>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>
          <span>More…</span>
        </button>
      </div>
    </div>
    <p class="w10-share-note" id="w10-share-note" role="status"></p>
  `
  document.body.append(d)

  d.querySelector('#w10-share-close')!.addEventListener('click', () => d.close())
  d.addEventListener('close', revokeSnapshot)
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close()
  })

  dialogEl = d
  return d
}

export async function openShareDialog(): Promise<void> {
  const d = ensureDialog()
  const payload = resolvePayload()
  revokeSnapshot()

  const imgEl = d.querySelector<HTMLImageElement>('#w10-share-img')!
  const imgTag = d.querySelector<HTMLElement>('#w10-share-img-tag')!
  const titleEl = d.querySelector<HTMLElement>('#w10-share-card-title')!
  const descEl = d.querySelector<HTMLElement>('#w10-share-card-desc')!
  const noteEl = d.querySelector<HTMLElement>('#w10-share-note')!
  const socialBtn = d.querySelector<HTMLButtonElement>('#w10-share-social')!
  const copyBtn = d.querySelector<HTMLButtonElement>('#w10-share-copy')!
  const saveBtn = d.querySelector<HTMLButtonElement>('#w10-share-save')!
  const nativeBtn = d.querySelector<HTMLButtonElement>('#w10-share-native')!

  titleEl.textContent = payload.title
  descEl.textContent = payload.description || payload.url
  imgEl.src = payload.imageUrl || './og-image.png'
  imgEl.alt = `${payload.title} preview`
  imgTag.hidden = true
  noteEl.textContent = ''
  saveBtn.hidden = true
  nativeBtn.hidden = typeof navigator.share !== 'function'
  copyBtn.querySelector('span')!.textContent = 'Copy link'

  // Wire fresh action handlers for this snapshot
  socialBtn.onclick = async () => {
    let copiedPhoto = false
    if (currentBlob) {
      copiedPhoto = await copyImageToClipboard(currentBlob)
    }
    const { social } = web10Origins()
    const target = socialComposeUrl(social, payload.url, payload.text)
    noteEl.textContent = copiedPhoto
      ? 'Snapshot copied — paste (Ctrl/Cmd+V) in web10 Social to attach it!'
      : 'Opened web10 Social composer with your link.'
    window.open(target, '_blank', 'noopener,noreferrer')
    console.info('[w10-share] social compose', { url: payload.url, copiedPhoto })
  }

  copyBtn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(payload.url)
      copyBtn.querySelector('span')!.textContent = 'Copied!'
      noteEl.textContent = 'Link copied — ready to paste anywhere.'
      window.setTimeout(() => { copyBtn.querySelector('span')!.textContent = 'Copy link' }, 2000)
    } catch {
      noteEl.textContent = payload.url
    }
  }

  saveBtn.onclick = () => {
    if (!currentBlob) return
    downloadBlob(currentBlob, payload.fileName || 'web10-snapshot.png')
    noteEl.textContent = 'Snapshot saved.'
  }

  nativeBtn.onclick = async () => {
    const shareData: ShareData = { title: payload.title, text: payload.text, url: payload.url }
    if (currentBlob && typeof File !== 'undefined' && navigator.canShare) {
      const file = new File([currentBlob], payload.fileName || 'web10-snapshot.png', { type: 'image/png' })
      if (navigator.canShare({ files: [file] })) shareData.files = [file]
    }
    try {
      await navigator.share(shareData)
    } catch {
      // User dismissed native share sheet.
    }
  }

  if (!d.open) d.showModal()

  // Optionally upgrade the preview card to the live canvas/world snapshot asynchronously
  if (payload.captureImage) {
    try {
      const blob = await payload.captureImage()
      if (blob && blob.size > 0 && d.open) {
        currentBlob = blob
        currentObjectUrl = URL.createObjectURL(blob)
        imgEl.src = currentObjectUrl
        saveBtn.hidden = false
        if (payload.liveLabel) {
          imgTag.textContent = payload.liveLabel
          imgTag.hidden = false
        }
      }
    } catch {
      // Keep the static OG cover image fallback.
    }
  }
}

/** Mounts a compact Share icon button inside the game header bar. Skipped inside ?embed=1 iframes. */
export function initShare(): void {
  if (typeof document === 'undefined') return
  if (new URLSearchParams(location.search).get('embed') === '1') return
  const actions = document.querySelector('.bar .actions')
  if (!actions || document.querySelector('#w10-share-open')) return

  const btn = document.createElement('button')
  btn.id = 'w10-share-open'
  btn.type = 'button'
  btn.className = 'icon'
  btn.setAttribute('aria-label', 'Share')
  btn.title = 'Share'
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m16 6-4-4-4 4M12 2v13"/></svg>'
  btn.addEventListener('click', () => { void openShareDialog() })

  const helpBtn = actions.querySelector('#help-open')
  if (helpBtn) actions.insertBefore(btn, helpBtn)
  else actions.append(btn)
}
