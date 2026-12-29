import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight, Clock, Copy, Download, ExternalLink, FileDown, FolderInput, FolderPlus, HardDrive, LayoutGrid, List,
  MoreVertical, Pencil, Plus, RotateCcw, Search, Share2, Sparkles, Star, Trash2, Upload, UserMinus, Users, X, type LucideIcon,
} from 'lucide-react'
import { appInfo, apps, canExportPdf, craftApps, studio } from './apps.ts'
import { currentUser, getClient, listenForSignIn, signIn, signOut } from './auth.ts'
import { CRAFT_ORIGIN, SHARING } from './config.ts'
import { ago, bytesText, download, downloadAsPdf, inTrash, insideOf, pathTo, readUpload, visible } from './files.ts'
import { go, useRoute, type Sort, type View } from './route.ts'
import { DriveStore, errorText, needsApproval } from './store.ts'
import type { DriveFile, Payload } from './types.ts'
import { AccountMenu } from './ui/AccountMenu.tsx'
import { AboutArtCraftDialog, ARTCRAFT_URL, ArtCraftCredit } from './ui/ArtCraftCredit.tsx'
import { AppIcon, Dialog, Menu, NameDialog, type MenuItem } from './ui/bits.tsx'
import { FileScreen } from './ui/FileScreen.tsx'
import { ShareDialog } from './ui/ShareDialog.tsx'

const VIEWS: [View, string, LucideIcon][] = [
  ['mine', 'My Drive', HardDrive], ['shared', 'Shared with me', Users], ['recent', 'Recent', Clock],
  ['starred', 'Starred', Star], ['trash', 'Trash', Trash2], ['studio', 'More tools', Sparkles],
]

type Modal =
  | { kind: 'folder' }
  | { kind: 'rename' | 'move' | 'share' | 'delete'; file: DriveFile }
  | null

/** Blank Notes and Boards are saved right away; other editors make their own first file. */
const blank = (app: string): Payload | null =>
  app === 'note' ? { content: { markdown: '' }, mime: 'application/json', preview: null }
    : app === 'board' ? { content: { elements: [], files: {} }, mime: 'application/json', preview: null } : null

export function App() {
  const route = useRoute()
  const [me, setMe] = useState(currentUser)
  const store = useMemo(() => new DriveStore(getClient(), me), [me])
  const [mine, setMine] = useState<DriveFile[] | null>(null)
  const [shared, setShared] = useState<DriveFile[] | null>(null)
  const [problem, setProblem] = useState<unknown>(null)
  const [signing, setSigning] = useState(false)
  const [signProblem, setSignProblem] = useState('')
  const [modal, setModal] = useState<Modal>(null)
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const [uploads, setUploads] = useState(0)
  const [dropping, setDropping] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const toastTimer = useRef(0)

  const say = useCallback((text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current)
    setToast({ text, undo })
    toastTimer.current = window.setTimeout(() => setToast(null), 6000)
  }, [])

  const refresh = useCallback(async () => {
    if (!store.me) return
    setProblem(null)
    const [a, b] = await Promise.allSettled([store.list(), store.listShared()])
    if (a.status === 'fulfilled') setMine(a.value)
    else { console.error('[drive] list failed:', a.reason); setProblem(a.reason) }
    if (b.status === 'fulfilled') setShared(b.value)
    else { console.error('[drive] shared list failed:', b.reason); setProblem((p: unknown) => p ?? b.reason) }
  }, [store])

  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [refresh])
  useEffect(() => listenForSignIn(() => console.log('[drive] token received')), [])

  const login = useCallback(() => {
    setSigning(true)
    setSignProblem('')
    signIn().then(() => { setMine(null); setShared(null); setMe(currentUser()) }, (error) => {
      setSignProblem(errorText(error))
      say(errorText(error))
    }).finally(() => setSigning(false))
  }, [say])

  const put = useCallback((file: DriveFile) => {
    setMine((all) => (all ? [file, ...all.filter((f) => f.id !== file.id)] : all))
  }, [])

  const act = useCallback(async (work: () => Promise<unknown>) => {
    try { await work() } catch (error) {
      console.error('[drive]', error)
      if (needsApproval(error)) setProblem(error)
      say(errorText(error))
    }
  }, [say])

  const create = (app: string) => void act(async () => {
    const info = appInfo(app)
    const init = { app, title: `Untitled ${info.noun}`, ext: info.ext, folder: route.view === 'mine' ? route.folder : null }
    const first = blank(app)
    const file = first ? await store.createFile(init, first) : await store.createEmpty(init)
    put(file)
    go({ file: file.id, category: file.app, version: null, panel: null })
  })

  const upload = (list: Iterable<File>) => void act(async () => {
    const files = [...list]
    setUploads((n) => n + files.length)
    let done = 0
    for (const item of files) {
      try {
        const { payload, ...init } = await readUpload(item)
        put(await store.createFile({ ...init, folder: route.view === 'mine' ? route.folder : null }, payload))
        done++
      } catch (error) {
        console.error('[drive] upload failed:', error)
        say(`${item.name}: ${errorText(error)}`)
      }
      setUploads((n) => n - 1)
    }
    if (done === files.length) say(done === 1 ? 'Uploaded' : `${done} files uploaded`)
  })

  const patch = (file: DriveFile, change: Parameters<DriveStore['patch']>[1]) => store.patch(file, change).then((next) => { put(next); return next })

  const trash = (file: DriveFile) => void act(async () => {
    const next = await patch(file, { trashed: true })
    say('Moved to trash', () => void act(() => patch(next, { trashed: false })))
  })

  const menuFor = (file: DriveFile): (MenuItem | null)[] => {
    const isFile = file.kind === 'file'
    const save: MenuItem = { label: 'Download', icon: Download, run: () => void act(async () => {
      const loaded = await store.load(file)
      if (!loaded) throw new Error('This file has nothing saved in it yet.')
      download(file, loaded.payload)
    }) }
    const pdf: MenuItem | null = file.app !== 'pdf' && canExportPdf(file.app) ? {
      label: 'Download as PDF',
      icon: FileDown,
      run: () => void act(async () => {
        if (craftApps[file.app]?.exportPdf) {
          go({ file: file.id, category: file.app, version: null, panel: null, download: 'pdf' })
          return
        }
        const loaded = await store.load(file)
        if (!loaded) throw new Error('This file has nothing saved in it yet.')
        await downloadAsPdf(file, loaded.payload)
      }),
    } : null
    const copy: MenuItem = { label: 'Make a copy', icon: Copy, run: () => void act(async () => { put(await store.duplicate(file, null, file.mine ? file.folder : null)); say(file.mine ? 'Copy made' : 'Copied to My Drive') }) }
    if (file.trashed) return [
      { label: 'Restore', icon: RotateCcw, run: () => void act(() => patch(file, { trashed: false })) },
      { label: 'Delete forever', icon: Trash2, danger: true, run: () => setModal({ kind: 'delete', file }) },
    ]
    if (!file.mine) return [copy, save, ...(pdf ? [pdf] : []), ...(file.share && !file.shared_groups?.length ? [null, { label: 'Remove from my Drive', icon: UserMinus, danger: true, run: () => void act(async () => { await store.leave(file); setShared((s) => s?.filter((f) => f.id !== file.id) ?? s) }) }] : [])]
    return [
      ...(isFile ? [...(SHARING ? [{ label: 'Share', icon: Share2, run: () => setModal({ kind: 'share', file }) }] : []), copy, save, ...(pdf ? [pdf] : []), null] : []),
      { label: 'Rename', icon: Pencil, run: () => setModal({ kind: 'rename', file }) },
      { label: 'Move', icon: FolderInput, run: () => setModal({ kind: 'move', file }) },
      { label: file.starred ? 'Remove star' : 'Add star', icon: Star, run: () => void act(() => patch(file, { starred: !file.starred })) },
      null,
      { label: 'Move to trash', icon: Trash2, danger: true, run: () => trash(file) },
    ]
  }

  const newItems: (MenuItem | null)[] = [
    ...apps.filter((a) => a.create).map((a) => ({ label: a.name, run: () => create(a.id) })),
    null,
    { label: 'Folder', icon: FolderPlus, run: () => { if (route.view !== 'mine') go({ view: 'mine', folder: null, q: '' }); setModal({ kind: 'folder' }) } },
    { label: 'Upload files', icon: Upload, run: () => picker.current?.click() },
  ]

  const toastView = toast && <div className="toast" role="status"><span>{toast.text}</span>{toast.undo && <button onClick={() => { toast.undo!(); setToast(null) }}>Undo</button>}<button aria-label="Dismiss" onClick={() => setToast(null)}><X size={16} /></button></div>

  const toggleTheme = useCallback(() => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
    document.documentElement.dataset.theme = next
    localStorage.setItem('drive-theme', next)
  }, [])

  const handleSignOut = useCallback(() => {
    signOut()
    setMine(null)
    setShared(null)
    setMe(null)
  }, [])

  const openArtCraftInfo = useCallback(() => go({ panel: 'artcraft' }, true), [])
  const closePanel = useCallback(() => go({ panel: null }, true), [])
  const artCraftDialog = route.panel === 'artcraft' && <AboutArtCraftDialog onClose={closePanel} />

  if (route.file) return <><FileScreen key={`${route.file}|${me?.username ?? ''}`} store={store} route={route} onChange={put} say={say} onSignIn={login} onToggleTheme={toggleTheme} onSignOut={handleSignOut} />{toastView}</>
  if (!me) return <><Welcome busy={signing} problem={signProblem} onSignIn={login} onArtCraftInfo={openArtCraftInfo} />{artCraftDialog}</>

  const files = mine ?? []
  const open = (file: DriveFile) => file.kind === 'folder' ? go({ view: 'mine', folder: file.id, q: '' }) : go({ file: file.id, category: file.app, version: null, panel: null })
  const list = visible(files, shared ?? [], route)
  const crumbs = pathTo(files, route.folder)
  const title = VIEWS.find(([v]) => v === route.view)![1]
  const loading = route.view === 'shared' ? shared === null : mine === null
  const types = apps.filter((a) => [...files, ...(shared ?? [])].some((f) => f.app === a.id))

  return (
    <div className="drive" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false) }}
      onDrop={(e) => { setDropping(false); if (e.dataTransfer.files.length) { e.preventDefault(); upload(e.dataTransfer.files) } }}>
      <header className="top">
        <a className="brand" href="/drive/" onClick={(e) => { e.preventDefault(); go({ view: 'mine', folder: null, q: '', app: '' }) }}><HardDrive size={22} aria-hidden /><span>web10 <b>Drive</b></span></a>
        <label className="search"><Search size={18} aria-hidden /><input type="search" aria-label="Search Drive" placeholder="Search Drive" value={route.q}
          onChange={(e) => go({ q: e.target.value, ...(route.view === 'studio' ? { view: 'mine' as const } : {}) }, true)} /></label>
        <AccountMenu
          onToggleTheme={toggleTheme}
          onSignOut={handleSignOut}
          onSignIn={() => { setMine(null); setShared(null); setMe(currentUser()) }}
        />
      </header>

      <nav className="side" aria-label="Drive">
        <Menu label="New" className="btn primary new" align="start" trigger={<><Plus size={20} /><span>New</span></>} items={newItems} />
        {VIEWS.map(([view, label, Icon]) => (
          <button key={view} aria-label={label} aria-current={route.view === view ? 'page' : undefined} onClick={() => go({ view, folder: null, q: '', app: '' })}><Icon size={19} aria-hidden /><span>{label}</span></button>
        ))}
        <ArtCraftCredit variant="sidebar" onInfo={openArtCraftInfo} />
      </nav>
      <input ref={picker} type="file" multiple hidden onChange={(e) => { upload(e.target.files ?? []); e.target.value = '' }} />

      <main className="shelf">
        <div className="shelf-head">
          {route.view === 'mine' && !route.q ? (
            <h1 className="crumbs"><button onClick={() => go({ folder: null })} disabled={!crumbs.length}>My Drive</button>
              {crumbs.map((f, i) => <span key={f.id}><ChevronRight size={18} aria-hidden /><button disabled={i === crumbs.length - 1} onClick={() => go({ folder: f.id })}>{f.title}</button></span>)}</h1>
          ) : <h1>{route.q ? `Results for “${route.q}”` : title}</h1>}
          {route.view !== 'studio' && <div className="shelf-tools">
            <select aria-label="File type" value={route.app} onChange={(e) => go({ app: e.target.value }, true)}><option value="">All types</option>{types.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <select aria-label="Sort" value={route.sort} onChange={(e) => go({ sort: e.target.value as Sort }, true)}><option value="recent">Newest</option><option value="name">Name</option><option value="size">Size</option></select>
            <button className="icon" aria-label={route.layout === 'grid' ? 'Show as list' : 'Show as grid'} onClick={() => go({ layout: route.layout === 'grid' ? 'list' : 'grid' }, true)}>{route.layout === 'grid' ? <List size={19} /> : <LayoutGrid size={19} />}</button>
          </div>}
        </div>

        {uploads > 0 && <p className="strip" role="status"><span className="spinner small" />Uploading {uploads} {uploads === 1 ? 'file' : 'files'}…</p>}
        {problem !== null && (
          <div className="strip bad" role="alert">{needsApproval(problem) ? 'Drive needs your permission to read your files.' : `Couldn’t reach your web10. ${errorText(problem)}`}
            {needsApproval(problem) ? <button className="btn small primary" disabled={signing} onClick={login}>Give access</button> : <button className="btn small" onClick={() => void refresh()}>Try again</button>}</div>
        )}

        {route.view === 'studio' ? <Studio /> : loading ? (problem === null && <div className="grid" aria-label="Loading files" role="status">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="card ghost" />)}</div>)
          : !list.length ? <Empty view={route.view} searching={!!route.q || !!route.app} inFolder={!!route.folder} onNew={create} onUpload={() => picker.current?.click()} />
            : <ul className={route.layout}>{list.map((file) => (
              <li key={file.id} className={`card ${file.kind}`} draggable={file.mine && !file.trashed}
                onDragStart={(e) => e.dataTransfer.setData('application/x-drive', file.id)}
                onDragOver={(e) => { if (file.kind === 'folder' && file.mine && e.dataTransfer.types.includes('application/x-drive')) { e.preventDefault(); e.currentTarget.dataset.over = '1' } }}
                onDragLeave={(e) => { delete e.currentTarget.dataset.over }}
                onDrop={(e) => {
                  delete e.currentTarget.dataset.over
                  const moved = files.find((f) => f.id === e.dataTransfer.getData('application/x-drive'))
                  if (!moved || file.kind !== 'folder' || moved.id === file.id || insideOf(files, moved).some((f) => f.id === file.id)) return
                  e.preventDefault()
                  void act(async () => { await patch(moved, { folder: file.id }); say(`Moved to ${file.title}`) })
                }}>
                <button className="card-open" aria-label={`Open ${file.title}`} onClick={() => file.trashed && file.kind === 'folder' ? say('Restore this folder to open it.') : open(file)}>
                  {file.kind === 'file' && <span className="cover" data-app={file.app}>
                    {file.preview?.kind === 'image' ? <img src={file.preview.value} alt="" loading="lazy" /> : file.preview?.kind === 'text' && file.preview.value ? <span className="cover-text">{file.preview.value}</span> : <AppIcon app={file.app} size={34} />}
                  </span>}
                  <span className="card-text"><AppIcon app={file.kind === 'folder' ? 'folder' : file.app} size={18} /><span className="card-name"><b>{file.title}</b>
                    <small>{file.kind === 'folder' ? `${files.filter((f) => f.folder === file.id && !inTrash(files, f)).length} items` : [file.mine ? '' : file.owner, ago(file.saved_at), route.layout === 'list' ? bytesText(file.size) : ''].filter(Boolean).join(' · ')}</small></span>
                    {file.starred && <Star className="starred" size={14} aria-label="Starred" />}{file.link ? <Share2 size={14} aria-label="Anyone with the link" /> : (file.share || file.shared_groups?.length) && file.mine ? <Users size={14} aria-label="Shared" /> : null}</span>
                </button>
                <Menu label={`Options for ${file.title}`} trigger={<MoreVertical size={18} />} items={menuFor(file)} />
              </li>
            ))}</ul>}
        <ArtCraftCredit variant="shelf" onInfo={openArtCraftInfo} />
      </main>

      {dropping && <div className="drop"><Upload size={36} /><strong>Drop to upload</strong></div>}
      {modal?.kind === 'folder' && <NameDialog title="New folder" action="Create" value="Untitled folder" onClose={() => setModal(null)} onDone={(name) => void act(async () => put(await store.createFolder(name, route.folder)))} />}
      {modal?.kind === 'rename' && <NameDialog title="Rename" action="Rename" value={modal.file.title} onClose={() => setModal(null)} onDone={(name) => void act(() => patch(modal.file, { title: name }))} />}
      {modal?.kind === 'share' && <ShareDialog store={store} file={files.find((f) => f.id === modal.file.id) ?? modal.file} onChange={put} onClose={() => setModal(null)} />}
      {modal?.kind === 'move' && <MoveDialog files={files} file={modal.file} onClose={() => setModal(null)} onMove={(folder) => { setModal(null); void act(() => patch(modal.file, { folder })) }} />}
      {modal?.kind === 'delete' && (
        <Dialog title={`Delete “${modal.file.title}” forever?`} onClose={() => setModal(null)}>
          <p>{modal.file.kind === 'folder' ? 'Everything inside it goes too. ' : 'All its versions go too, and anyone you shared it with loses it. '}You can’t undo this. Your node may keep stored copies until its operator clears them.</p>
          <footer><button className="btn" onClick={() => setModal(null)}>Cancel</button><button className="btn danger" onClick={() => {
            const target = modal.file
            setModal(null)
            void act(async () => {
              // Children first, so an interruption never leaves files with no way to reach them.
              for (const f of [...insideOf(files, target).reverse(), target]) {
                await store.deleteForever(f)
                setMine((all) => all?.filter((x) => x.id !== f.id) ?? all)
              }
              say('Deleted')
            })
          }}>Delete forever</button></footer>
        </Dialog>
      )}
      {artCraftDialog}
      {toastView}
    </div>
  )
}

function Welcome({ busy, problem, onSignIn, onArtCraftInfo }: { busy: boolean; problem: string; onSignIn(): void; onArtCraftInfo(): void }) {
  return (
    <main className="welcome">
      <div className="brand"><HardDrive size={26} aria-hidden /><span>web10 <b>Drive</b></span></div>
      <h1>Your files. Your web10.</h1>
      <p>Notes, boards, spreadsheets, slides, documents and more, saved to the web10 account you own.</p>
      <button className="btn primary large" disabled={busy} onClick={onSignIn}>{busy ? <><span className="spinner small" />Finish in the other window</> : 'Sign in with web10'}</button>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <ul aria-label="File types">{apps.map((a) => <li key={a.id}><AppIcon app={a.id} size={22} />{a.name}</li>)}</ul>
      <ArtCraftCredit variant="welcome" onInfo={onArtCraftInfo} />
      <p className="hint">{SHARING ? 'Files are private until you share them.' : 'Your files are private. Sharing is coming soon.'} Whoever runs your web10 node can technically read what is stored on it.</p>
    </main>
  )
}

function Empty({ view, searching, inFolder, onNew, onUpload }: { view: View; searching: boolean; inFolder: boolean; onNew(app: string): void; onUpload(): void }) {
  if (searching) return <div className="empty"><h2>Nothing matches</h2><p>Try another word or file type.</p></div>
  const text: Partial<Record<View, [string, string]>> = {
    shared: ['Nothing shared with you yet', 'Files people share with your username show up here.'],
    recent: ['No recent files', 'Files you save show up here.'],
    starred: ['No starred files', 'Star a file from its menu to keep it handy.'],
    trash: ['Trash is empty', 'Deleted files wait here until you delete them forever.'],
  }
  const [head, body] = text[view] ?? (inFolder ? ['This folder is empty', 'Make something, or drop files here.'] : ['Make your first file', 'Or drop files anywhere on this page.'])
  return (
    <div className="empty"><h2>{head}</h2><p>{body}</p>
      {view === 'mine' && <><div className="starters">{apps.filter((a) => a.create).map((a) => <button key={a.id} onClick={() => onNew(a.id)}><AppIcon app={a.id} size={26} />{a.name}</button>)}</div>
        <button className="btn" onClick={onUpload}><Upload size={16} />Upload files</button></>}
    </div>
  )
}

function Studio() {
  return (
    <>
      <p className="lead">More open-source tools powered by <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">ArtCraft</a> (<span className="wasm-tag">WebAssembly</span> ports of their pure-Rust apps). These open in their own tab and <b>don’t save to Drive yet</b>. Save from the tool, then drop the file here to store it.</p>
      <ul className="tools">{Object.entries(studio).map(([id, tool]) => (
        <li key={id}><a href={`${CRAFT_ORIGIN}/craft/${id}/`} target="_blank" rel="noopener noreferrer"><b>{tool.name}<ExternalLink size={14} aria-hidden /></b><span>{tool.about}</span><small>v{tool.version} · About {tool.mb} MB WASM the first time</small></a></li>
      ))}</ul>
    </>
  )
}

function MoveDialog({ files, file, onMove, onClose }: { files: DriveFile[]; file: DriveFile; onMove(folder: string | null): void; onClose(): void }) {
  const blocked = new Set([file.id, ...insideOf(files, file).map((f) => f.id)])
  const folders = files.filter((f) => f.kind === 'folder' && !inTrash(files, f) && !blocked.has(f.id))
    .map((f) => ({ id: f.id, path: pathTo(files, f.id).map((p) => p.title).join(' / ') })).sort((a, b) => a.path.localeCompare(b.path))
  return (
    <Dialog title={`Move “${file.title}”`} onClose={onClose}>
      <ul className="move">{[{ id: null, path: 'My Drive' }, ...folders].map((f) => (
        <li key={f.id ?? ''}><button disabled={file.folder === f.id} onClick={() => onMove(f.id)}><AppIcon app="folder" size={18} />{f.path}{file.folder === f.id && <small>Here now</small>}</button></li>
      ))}</ul>
      {!folders.length && <p className="hint">Make a folder first with New.</p>}
    </Dialog>
  )
}
