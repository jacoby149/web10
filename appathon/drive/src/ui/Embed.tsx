import { lazy, Suspense, useEffect, useState } from 'react'
import { appInfo } from '../apps.ts'
import { currentUser, getClient } from '../auth.ts'
import { bytesText } from '../files.ts'
import { parseRoute } from '../route.ts'
import { DriveStore } from '../store.ts'
import type { DriveFile, DriveVersion } from '../types.ts'
import { ArtCraftCredit } from './ArtCraftCredit.tsx'
import { AppIcon } from './bits.tsx'

const NoteEditor = lazy(() => import('../editors/NoteEditor.tsx'))
const nothing = () => undefined

/** One file, read-only, for a post or any other page. Large editors never load here. */
export function Embed() {
  const id = parseRoute(location.search, location.pathname).file
  const [opened, setOpened] = useState<{ file: DriveFile; version: DriveVersion | null } | null>(null)
  const [closed, setClosed] = useState(!id)

  useEffect(() => {
    if (!id) return
    const store = new DriveStore(getClient(), currentUser())
    void (async () => {
      const file = await store.get(id)
      if (file.trashed || file.kind !== 'file') throw new Error('Not available.')
      setOpened({ file, version: file.latest ? await store.version(file, file.latest) : null })
    })().catch((error) => { console.error('[drive] embed failed:', error); setClosed(true) })
  }, [id])

  if (closed) return <main className="embed"><div className="empty"><AppIcon app="file" size={32} /><h1>This file isn’t available</h1><p>It may be private, or its owner stopped sharing it.</p></div><ArtCraftCredit variant="embed" /></main>
  if (!opened) return <main className="embed"><div className="empty" role="status" aria-label="Loading file"><span className="spinner" /></div><ArtCraftCredit variant="embed" /></main>

  const { file, version } = opened
  return (
    <main className="embed">
      <header><AppIcon app={file.app} /><h1>{file.title}</h1><small>{file.owner}</small></header>
      <div className="embed-body" tabIndex={0} aria-label={file.title}><Body file={file} version={version} /></div>
      <ArtCraftCredit variant="embed" />
    </main>
  )
}

function Body({ file, version }: { file: DriveFile; version: DriveVersion | null }) {
  const url = version?.blob?.url
  const type = version?.mime.split('/')[0]
  if (file.app === 'note' && version) {
    return <Suspense fallback={<div className="empty"><span className="spinner" /></div>}>
      <NoteEditor app="note" name={file.title} author="" readOnly initial={{ content: version.content, mime: version.mime }} onDirty={nothing} onHandle={nothing} onSave={nothing} />
    </Suspense>
  }
  if (file.app === 'board' && version) return <BoardPicture file={file} content={version.content} />
  if (url && type === 'image') return <img className="embed-picture" src={url} alt={file.title} />
  if (url && type === 'video') return <video className="embed-picture" src={url} controls preload="metadata" />
  if (url && type === 'audio') return <div className="empty"><audio src={url} controls preload="metadata" /></div>
  if (file.preview?.kind === 'image') return <img className="embed-picture" src={file.preview.value} alt={`Preview of ${file.title}`} />
  return <div className="empty"><AppIcon app={file.app} size={44} /><p>{appInfo(file.app).name} · {bytesText(file.size)}</p></div>
}

/** Boards show their saved thumbnail at once, then a sharp drawing. */
function BoardPicture({ file, content }: { file: DriveFile; content: unknown }) {
  const [sharp, setSharp] = useState<string | null>(null)
  useEffect(() => {
    let url = ''
    let gone = false
    void import('../editors/boardPicture.ts').then(({ boardPicture }) => boardPicture(content)).then((picture) => {
      if (!picture || gone) return
      url = URL.createObjectURL(picture)
      setSharp(url)
    }).catch((error) => console.error('[drive] board picture failed:', error))
    return () => { gone = true; if (url) URL.revokeObjectURL(url) }
  }, [content])
  const src = sharp ?? (file.preview?.kind === 'image' ? file.preview.value : null)
  return src ? <img className="embed-picture paper" src={src} alt={file.title} /> : <div className="empty"><AppIcon app="board" size={44} /><p>This board is empty.</p></div>
}
