import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Copy, Download, FileDown, History, RotateCcw, Save, Share2, X } from 'lucide-react'
import { appInfo, canExportPdf, craftApps } from '../apps.ts'
import { dropDraft, readDraft, writeDraft, type Draft } from '../drafts.ts'
import { ago, bytesText, download, downloadAsPdf, downloadBytes, parseTime } from '../files.ts'
import { SHARING } from '../config.ts'
import type { EditorHandle, ExportedFile } from '../editors/types.ts'
import { go, parseRoute, setLeaveGuard, type Route } from '../route.ts'
import { errorText, StaleError, type DriveStore } from '../store.ts'
import type { DriveFile, DriveVersion, Payload } from '../types.ts'
import { AccountMenu } from './AccountMenu.tsx'
import { AboutArtCraftDialog, ARTCRAFT_URL, ArtCraftCredit, craftDisplayName } from './ArtCraftCredit.tsx'
import { AppIcon, Dialog, Menu } from './bits.tsx'
import { ShareDialog } from './ShareDialog.tsx'

const NoteEditor = lazy(() => import('../editors/NoteEditor.tsx'))
const BoardEditor = lazy(() => import('../editors/BoardEditor.tsx'))
const CraftEditor = lazy(() => import('../editors/CraftEditor.tsx'))

interface Props {
  store: DriveStore
  route: Route
  onChange(file: DriveFile): void
  say(text: string): void
  onSignIn(): void
  onToggleTheme(): void
  onSignOut(): void
}

interface Opened { file: DriveFile; version: DriveVersion | null; payload: Payload | null; key: number }

let opens = 0

export function FileScreen({ store, route, onChange, say, onSignIn, onToggleTheme, onSignOut }: Props) {
  const id = route.file!
  const [opened, setOpened] = useState<Opened | null>(null)
  const [problem, setProblem] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [handle, setHandle] = useState<EditorHandle | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [stale, setStale] = useState<Payload | null>(null)
  const [versions, setVersions] = useState<DriveVersion[] | null>(null)
  const [small, setSmall] = useState(() => innerWidth < 760)
  const edits = useRef(0)
  const draftTimer = useRef(0)
  const autoPdfDone = useRef(false)
  const user = store.me?.username ?? ''

  const file = opened?.file
  const craft = file ? craftApps[file.app] : undefined
  const old = !!route.version
  const readOnly = !file?.mine || old || file.trashed
  const drafts = !!file && !readOnly && !craft

  const load = useCallback(async () => {
    setProblem('')
    setOpened(null)
    setHandle(null)
    setDirty(false)
    setDraft(null)
    autoPdfDone.current = false
    try {
      const file = await store.get(id)
      if (file.trashed && !file.mine) throw Object.assign(new Error('In the trash.'), { status: 404 })
      const loaded = await store.load(file, route.version)
      setOpened({ file, version: loaded?.version ?? null, payload: loaded?.payload ?? null, key: ++opens })
      document.title = `${file.title} · web10 Drive`
      // Canonicalize legacy /?file=<id> links (and wrong category prefixes) once we know the file's real app.
      if (parseRoute(location.search, location.pathname).category !== file.app) {
        go({ file: file.id, category: file.app }, true)
      }
      if (file.mine && !route.version) {
        const kept = await readDraft(user, id)
        if (kept) setDraft(kept)
      }
    } catch (error) {
      console.error('[drive] open failed:', error)
      const code = (error as { status?: number }).status
      setProblem(code === 404 || code === 403
        ? store.me ? 'This file doesn’t exist, or it isn’t shared with you.' : 'Sign in to see if this file is shared with you.'
        : errorText(error))
    }
  }, [store, id, route.version, user])

  useEffect(() => { void load(); return () => { document.title = 'web10 Drive' } }, [load])

  useEffect(() => {
    if (route.panel === 'history' && file) store.versions(file).then(setVersions, (e) => { setVersions([]); say(errorText(e)) })
  }, [route.panel, file?.latest, file?.id, store])

  const changed = useCallback((now: boolean) => {
    if (!now) { setDirty(false); return }
    edits.current++
    setDirty(true)
  }, [])

  // Notes and boards keep unsaved work in this browser.
  useEffect(() => {
    if (!dirty || !handle || !drafts || !file) return
    const keep = () => {
      void handle.read().then((payload) => writeDraft(user, file.id, { payload, base: file.latest, at: Date.now() }), () => undefined)
    }
    draftTimer.current = window.setInterval(keep, 2000)
    return () => clearInterval(draftTimer.current)
  }, [dirty, handle, drafts, file?.id, file?.latest, user])

  useEffect(() => {
    if (!dirty || readOnly) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    setLeaveGuard(() => confirm(drafts
      ? 'You have unsaved changes. Leave anyway? This browser will keep them as a draft.'
      : 'You have unsaved changes. Leave and lose them?'))
    return () => { window.removeEventListener('beforeunload', warn); setLeaveGuard(null) }
  }, [dirty, readOnly, drafts])

  const commit = useCallback(async (payload: Payload, force = false) => {
    if (!file) return
    const at = edits.current
    setSaving(true)
    try {
      if (!file.mine) {
        const copy = await store.createFile(
          { app: file.app, title: file.title, ext: file.ext, folder: null, copied_from: { title: file.title, owner: file.owner } }, payload)
        onChange(copy)
        setDirty(false)
        setLeaveGuard(null)
        say('Saved as your own copy')
        go({ file: copy.id, category: copy.app, version: null, panel: null })
        return
      }
      const next = await store.save(file, payload, { opened: file.latest, force })
      clearInterval(draftTimer.current)
      setOpened((o) => (o && o.file.id === next.id ? { ...o, file: next } : o))
      onChange(next)
      if (edits.current === at || craft) { setDirty(false); await dropDraft(user, file.id) }
    } catch (error) {
      if (error instanceof StaleError) setStale(payload)
      else { console.error('[drive] save failed:', error); say(`Not saved. ${errorText(error)}`) }
    } finally {
      setSaving(false)
    }
  }, [file, store, onChange, say, user, craft])

  const save = useCallback(async () => {
    if (!handle || saving) return
    setSaving(true)
    try { await commit(await handle.read()) } catch (error) { say(`Not saved. ${errorText(error)}`); setSaving(false) }
  }, [handle, saving, commit, say])

  const handleExported = useCallback((exported: ExportedFile) => {
    downloadBytes(exported.name, exported.bytes, exported.mime)
    say(exported.message || `Downloaded ${exported.name}. Your original file wasn’t changed.`)
  }, [say])

  const exportPdf = useCallback(async () => {
    if (!file || exportingPdf) return
    setExportingPdf(true)
    try {
      if (handle?.exportPdf) {
        const out = await handle.exportPdf()
        if (out) {
          downloadBytes(out.name, out.bytes, out.mime)
          say(`Downloaded ${out.name}`)
        }
        return
      }
      const loaded = opened?.payload ? { payload: opened.payload } : await store.load(file, route.version)
      if (!loaded) throw new Error('This file has nothing saved in it yet.')
      await downloadAsPdf(file, loaded.payload)
    } catch (error) {
      console.error('[drive] PDF export failed:', error)
      say(`Couldn’t export PDF. ${errorText(error)}`)
    } finally {
      setExportingPdf(false)
    }
  }, [file, exportingPdf, handle, opened?.payload, store, route.version, say])

  // Shelf card menu's "Download as PDF" for ArtCraft files opens with ?download=pdf.
  useEffect(() => {
    if (route.download !== 'pdf' || !file || autoPdfDone.current) return
    const ready = file.app === 'pdf' || file.app === 'note' || file.app === 'board' || !!handle?.exportPdf
    if (!ready) return
    autoPdfDone.current = true
    go({ download: null }, true)
    void exportPdf()
  }, [route.download, file, handle, exportPdf])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!readOnly) void save() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [save, readOnly])

  const close = () => go({ file: null, category: null, version: null, panel: null, download: null })

  async function act(work: () => Promise<void>) {
    try { await work() } catch (error) { console.error('[drive]', error); say(errorText(error)) }
  }
  const copy = () => void act(async () => {
    if (!store.me) { onSignIn(); return }
    const made = await store.duplicate(file!, route.version, file!.mine ? file!.folder : null)
    onChange(made)
    say('Copy made')
    go({ file: made.id, category: made.app, version: null, panel: null })
  })

  const openArtCraftInfo = useCallback(() => go({ panel: 'artcraft' }, true), [])
  const closePanel = useCallback(() => go({ panel: null }, true), [])
  const artCraftDialog = route.panel === 'artcraft' && <AboutArtCraftDialog onClose={closePanel} />

  if (problem) {
    return (
      <main className="open-file"><div className="empty">
        <h1>Can’t open this file</h1><p>{problem}</p>
        <div className="row center">{!store.me && <button className="btn primary" onClick={onSignIn}>Sign in</button>}
          <button className="btn" onClick={() => void load()}>Try again</button><button className="btn" onClick={close}>Go to Drive</button></div>
      </div><ArtCraftCredit variant="file" onInfo={openArtCraftInfo} />{artCraftDialog}</main>
    )
  }
  if (!opened || !file) return <main className="open-file"><div className="empty" role="status"><span className="spinner" /><p>Opening…</p></div><ArtCraftCredit variant="file" onInfo={openArtCraftInfo} />{artCraftDialog}</main>

  const info = appInfo(file.app)
  const status = exportingPdf ? 'Exporting PDF…' : saving ? 'Saving…' : dirty && !readOnly ? 'Unsaved changes' : file.mine ? `Saved ${ago(file.saved_at).toLowerCase()}` : `Owned by ${file.owner}`
  const Editor = file.app === 'note' ? NoteEditor : file.app === 'board' ? BoardEditor : craft ? CraftEditor : null
  const isImage = !!opened.payload?.mime.startsWith('image/')
  const pdfOption = file.app !== 'pdf' && (canExportPdf(file.app) || isImage)

  const downloadOriginal = () => void act(async () => {
    const loaded = await store.load(file, route.version)
    if (loaded) download(file, loaded.payload)
  })

  return (
    <main className="open-file">
      <header className="file-bar">
        <button className="icon" aria-label="Back to Drive" onClick={close}><ArrowLeft size={20} /></button>
        <AppIcon app={file.app} />
        <div className="file-name">
          {file.mine && !old ? (
            <input key={file.title} aria-label="File name" defaultValue={file.title} maxLength={120}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              onBlur={(e) => {
                const title = e.target.value.trim()
                if (!title) { e.target.value = file.title; return }
                if (title !== file.title) void act(async () => { const next = await store.patch(file, { title }); setOpened({ ...opened, file: next }); onChange(next) })
              }} />
          ) : <h1>{file.title}</h1>}
          <small role="status" data-dirty={dirty && !readOnly}>{status}{file.copied_from && ` · Copied from ${file.copied_from.owner === user ? '' : `${file.copied_from.owner}’s `}“${file.copied_from.title}”`}</small>
        </div>
        <div className="file-tools">
          {pdfOption ? (
            <Menu
              label="Download"
              trigger={exportingPdf ? <span className="spinner small" /> : <Download size={18} />}
              items={[
                { label: 'Download as PDF', icon: FileDown, run: () => void exportPdf() },
                { label: `Download original${file.ext ? ` (.${file.ext})` : ''}`, icon: Download, run: downloadOriginal },
              ]}
            />
          ) : (
            <button className="icon" aria-label="Download" title="Download" onClick={downloadOriginal}><Download size={18} /></button>
          )}
          <button className="icon" aria-label="Make a copy" title="Make a copy" onClick={copy}><Copy size={18} /></button>
          <button className="icon" aria-label="History" title="History" aria-pressed={route.panel === 'history'} onClick={() => go({ panel: route.panel === 'history' ? null : 'history' }, true)}><History size={18} /></button>
          {SHARING && file.mine && <button className="btn" onClick={() => go({ panel: 'share' }, true)}><Share2 size={16} /><span>Share</span></button>}
          {!readOnly && Editor && <button className="btn primary" disabled={!handle || saving} onClick={() => void save()}>{saving ? <span className="spinner small" /> : dirty || craft ? <Save size={16} /> : <Check size={16} />}<span>Save</span></button>}
          {!store.me && <button className="btn primary" onClick={onSignIn}>Sign in</button>}
          <AccountMenu onToggleTheme={onToggleTheme} onSignOut={() => { onSignOut(); close() }} onSignIn={onSignIn} />
        </div>
      </header>

      {draft && !old && (
        <p className="strip">You have unsaved changes from {ago(new Date(draft.at).toISOString()).toLowerCase()} in this browser.
          <button className="btn small primary" onClick={() => { setOpened({ ...opened, payload: draft.payload, key: ++opens }); setDraft(null); changed(true) }}>Use them</button>
          <button className="btn small" onClick={() => { void dropDraft(user, file.id); setDraft(null) }}>Discard</button></p>
      )}
      {old && (
        <p className="strip">Version from {opened.version ? new Date(parseTime(opened.version.savedAt)).toLocaleString() : 'earlier'}
          {file.mine && <button className="btn small primary" onClick={() => void act(async () => { const next = await store.restore(file, route.version!); onChange(next); say('Restored. The version you replaced is still in History.'); go({ version: null }) })}><RotateCcw size={14} />Restore</button>}
          <button className="btn small" onClick={copy}>Make a copy</button>
          <button className="btn small" onClick={() => go({ version: null })}>Back to latest</button></p>
      )}
      {!old && !file.mine && <p className="strip">You can view this file.{craft ? ' Saving makes your own copy.' : ''} <button className="btn small" onClick={copy}>Make a copy to edit</button></p>}
      {file.trashed && file.mine && <p className="strip">This file is in the trash. <button className="btn small" onClick={() => void act(async () => { const next = await store.patch(file, { trashed: false }); setOpened({ ...opened, file: next }); onChange(next) })}>Restore</button></p>}

      <div className="file-main">
        <div className="editor">
          {craft && small ? (
            <div className="empty">
              {file.preview?.kind === 'image' && <img className="cover-large" src={file.preview.value} alt="" />}
              <span className="wasm-pill">Powered by ArtCraft · WebAssembly port</span>
              <h2>{info.name} needs a bigger screen</h2>
              <p>You can still download this {info.noun} or copy it. {craftDisplayName(craft.craft)} v{craft.version} is a WebAssembly port and downloads about {info.mb} MB the first time.</p>
              <div className="row center">
                <button className="btn" onClick={() => setSmall(false)}>Open it anyway</button>
                <a className="btn" href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">About ArtCraft</a>
              </div>
            </div>
          ) : Editor ? (
            <Suspense fallback={<div className="empty" role="status"><span className="spinner" /></div>}>
              <Editor key={opened.key} app={file.app} name={file.ext ? `${file.title}.${file.ext}` : file.title} author={user || 'Guest'}
                initial={opened.payload} readOnly={readOnly} onDirty={changed} onHandle={setHandle}
                onExported={handleExported}
                onSave={(p) => { if (old) say('This is an old version. Restore it or make a copy first.'); else if (!store.me) onSignIn(); else void commit(p) }} />
            </Suspense>
          ) : <PlainFile file={file} payload={opened.payload} />}
        </div>
        {route.panel === 'history' && (
          <aside className="history" aria-label="History">
            <header><h2>History</h2><button className="icon" aria-label="Close history" onClick={() => go({ panel: null }, true)}><X size={18} /></button></header>
            {versions === null ? <p className="muted">Loading…</p> : (
              <ol>{versions.map((v) => {
                const latest = v.id === file.latest
                const here = route.version ? v.id === route.version : latest
                return <li key={v.id}><button aria-current={here} onClick={() => go({ version: latest ? null : v.id })}>
                  <b>{ago(v.savedAt)}</b><small>{[latest ? 'Latest' : '', v.note, bytesText(v.size)].filter(Boolean).join(' · ')}</small></button></li>
              })}</ol>
            )}
            <p className="hint">Every save is kept. Restoring adds a new version on top.</p>
          </aside>
        )}
      </div>

      <ArtCraftCredit variant="file" craft={craft} onInfo={openArtCraftInfo} />
      {artCraftDialog}
      {SHARING && route.panel === 'share' && file.mine && <ShareDialog store={store} file={file} onClose={() => go({ panel: null }, true)}
        onChange={(next) => { setOpened({ ...opened, file: next }); onChange(next) }} />}
      {stale && (
        <Dialog title="Saved somewhere else" onClose={() => setStale(null)}>
          <p>This file was saved in another tab or on another device after you opened it. Nothing has been lost.</p>
          <footer>
            <button className="btn" onClick={() => { const p = stale; setStale(null); void commit(p, true) }}>Make mine the latest</button>
            <button className="btn primary" onClick={() => void act(async () => {
              const made = await store.createFile({ app: file.app, title: `Copy of ${file.title}`, ext: file.ext, folder: file.folder, copied_from: { title: file.title, owner: file.owner } }, stale)
              await dropDraft(user, file.id)
              onChange(made); setStale(null); setDirty(false); setLeaveGuard(null)
              go({ file: made.id, category: made.app, version: null, panel: null })
            })}>Save as a copy</button>
          </footer>
        </Dialog>
      )}
    </main>
  )
}

function PlainFile({ file, payload }: { file: DriveFile; payload: Payload | null }) {
  const url = useMemo(() => payload?.bytes ? URL.createObjectURL(new Blob([payload.bytes as BlobPart], { type: payload.mime })) : null, [payload])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const type = payload?.mime.split('/')[0]
  return (
    <div className="empty plain">
      {url && type === 'image' ? <img src={url} alt={file.title} />
        : url && type === 'video' ? <video src={url} controls />
          : url && type === 'audio' ? <audio src={url} controls />
            : <><AppIcon app="file" size={40} /><h2>{file.title}{file.ext && `.${file.ext}`}</h2><p>{bytesText(file.size)}. Drive has no viewer for this type yet, but it’s stored safely.</p></>}
      {payload && (
        <div className="row center">
          <button className="btn" onClick={() => download(file, payload)}><Download size={16} />Download</button>
          {type === 'image' && <button className="btn" onClick={() => void downloadAsPdf(file, payload)}><FileDown size={16} />Download as PDF</button>}
        </div>
      )}
    </div>
  )
}
