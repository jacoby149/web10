import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Link2, Search, Send, UserPlus, Users } from 'lucide-react'
import { getAccountSnapshot, onAccountChange, type AccountSnapshot } from '../../../shared/account.ts'
import { SOCIAL_ORIGIN } from '../config.ts'
import { errorText, groupCreator, groupLabel, type DriveStore } from '../store.ts'
import type { DriveFile, Person, SearchGroup, SearchPerson } from '../types.ts'
import { Dialog } from './bits.tsx'

function Face({ label, src, group = false }: { label: string; src?: string | null; group?: boolean }) {
  const [broken, setBroken] = useState(false)
  if (group) return <span className="face group-face" aria-hidden><Users size={15} /></span>
  if (src && !broken) {
    return <img className="face face-img" src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  }
  return <span className="face" aria-hidden>{(label[0] ?? '?').toUpperCase()}</span>
}

export function ShareDialog({ store, file, onChange, onClose }: {
  store: DriveStore; file: DriveFile; onChange(file: DriveFile): void; onClose(): void
}) {
  const [account, setAccount] = useState<AccountSnapshot>(() => getAccountSnapshot())
  const [people, setPeople] = useState<Person[] | null>(null)
  const [dirPeople, setDirPeople] = useState<SearchPerson[]>([])
  const [myGroups, setMyGroups] = useState<SearchGroup[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [copied, setCopied] = useState(false)
  const link = `${location.origin}${location.pathname}?file=${encodeURIComponent(file.id)}`

  useEffect(() => onAccountChange(setAccount), [])

  useEffect(() => {
    store.people(file).then(setPeople, (e) => { setPeople([]); setProblem(errorText(e)) })
  }, [store, file.share])

  useEffect(() => {
    let alive = true
    store.listDirectoryPeople().then((rows) => { if (alive) setDirPeople(rows) }, (e) => console.log('[drive] people search unavailable:', e))
    store.listMySocialGroups().then((rows) => { if (alive) setMyGroups(rows) }, (e) => console.log('[drive] group list unavailable:', e))
    return () => { alive = false }
  }, [store])

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setProblem('')
    try { await work() } catch (error) { console.error('[drive] share failed:', error); setProblem(errorText(error)) }
    setBusy(false)
  }

  const sharePerson = (username: string) => void run(async () => {
    const next = await store.shareWith(file, username)
    onChange(next)
    setPeople(await store.people(next))
    setQuery('')
  })

  const shareGroup = (groupId: string) => void run(async () => {
    onChange(await store.shareWithGroup(file, groupId))
    setQuery('')
  })

  const sharedGroupIds = file.shared_groups ?? []
  const groupMeta = useMemo(() => new Map(myGroups.map((g) => [g.groupId, g])), [myGroups])
  const peopleMeta = useMemo(() => new Map(dirPeople.map((p) => [p.username, p])), [dirPeople])
  const addedPeople = useMemo(() => new Set([file.owner, ...(people ?? []).map((p) => p.key)]), [file.owner, people])
  const addedGroups = useMemo(() => new Set(sharedGroupIds), [sharedGroupIds])

  const ownerIsMe = account.user?.username === file.owner
  const ownerProfile = ownerIsMe ? account.profile : undefined
  const ownerDir = peopleMeta.get(file.owner)
  const ownerName = ownerProfile?.displayName || ownerDir?.displayName || file.owner
  const ownerAvatar = ownerProfile?.avatarUrl ?? ownerDir?.avatarUrl ?? null

  const trimmed = query.trim().replace(/^@/, '').toLowerCase()
  const matchedPeople = useMemo(() => {
    if (!trimmed) return []
    return dirPeople
      .filter((p) => !addedPeople.has(p.username) && (p.username.toLowerCase().includes(trimmed) || p.displayName.toLowerCase().includes(trimmed)))
      .slice(0, 6)
  }, [dirPeople, addedPeople, trimmed])
  const matchedGroups = useMemo(() => {
    return myGroups
      .filter((g) => !addedGroups.has(g.groupId) && (!trimmed || g.name.toLowerCase().includes(trimmed) || g.owner.toLowerCase().includes(trimmed)))
      .slice(0, 6)
  }, [myGroups, addedGroups, trimmed])

  const exactUsername = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(trimmed)
    && !['anyone', 'anon', 'authenticated'].includes(trimmed)
    && !addedPeople.has(trimmed)
    && !matchedPeople.some((p) => p.username.toLowerCase() === trimmed)

  // The tab opens before any waiting, or the browser would block it.
  const post = () => {
    const tab = window.open('about:blank')
    void run(async () => {
      try {
        if (!tab) throw new Error('Your browser blocked the new tab. Allow pop-ups and try again.')
        tab.opener = null
        if (!file.link) onChange(await store.setLink(file, true))
        tab.location.replace(`${SOCIAL_ORIGIN}/feed?compose=1&url=${encodeURIComponent(link)}`)
      } catch (error) { tab?.close(); throw error }
    })
  }

  return (
    <Dialog title={`Share “${file.title}”`} onClose={onClose}>
      <p className="muted">People and groups can view, download and make their own copy. Only you can change this file.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (trimmed) sharePerson(trimmed) }}>
        <label className="share-search">
          <Search size={16} aria-hidden />
          <input autoFocus aria-label="Search people or groups" placeholder="Search people or groups…" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button className="btn primary" disabled={busy || !trimmed}><UserPlus size={16} />Share</button>
      </form>
      {(matchedPeople.length > 0 || matchedGroups.length > 0 || (trimmed && exactUsername)) && (
        <div className="share-results" role="region" aria-label="Search results">
          {matchedPeople.length > 0 && (
            <>
              <p className="share-heading">People</p>
              <ul>{matchedPeople.map((p) => (
                <li key={p.username}>
                  <button type="button" disabled={busy} onClick={() => sharePerson(p.username)}>
                    <Face label={p.displayName} src={p.avatarUrl} />
                    <span className="share-item-text"><b>{p.displayName}</b><small>@{p.username}</small></span>
                    <span className="share-add">Add</span>
                  </button>
                </li>
              ))}</ul>
            </>
          )}
          {matchedGroups.length > 0 && (
            <>
              <p className="share-heading">Your Social groups</p>
              <ul>{matchedGroups.map((g) => (
                <li key={g.groupId}>
                  <button type="button" disabled={busy} onClick={() => shareGroup(g.groupId)}>
                    <Face label={g.name} group />
                    <span className="share-item-text"><b>{g.name}</b><small>{[g.owner ? `by @${g.owner}` : '', g.memberCount ? `${g.memberCount} members` : ''].filter(Boolean).join(' · ') || 'Group'}</small></span>
                    <span className="share-add">Add</span>
                  </button>
                </li>
              ))}</ul>
            </>
          )}
          {trimmed && exactUsername && (
            <ul><li>
              <button type="button" disabled={busy} onClick={() => sharePerson(trimmed)}>
                <Face label={trimmed} />
                <span className="share-item-text"><b>Share with @{trimmed}</b><small>Direct web10 username</small></span>
                <span className="share-add">Add</span>
              </button>
            </li></ul>
          )}
        </div>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <ul className="people" aria-label="People and groups with access">
        <li>
          <Face label={ownerName} src={ownerAvatar} />
          <span className="share-item-text">
            <b>{ownerName}{ownerIsMe ? ' (you)' : ''}</b>
            <small>@{file.owner}</small>
          </span>
          <small>Owner</small>
        </li>
        {sharedGroupIds.map((groupId) => {
          const meta = groupMeta.get(groupId)
          const label = meta?.name || groupLabel(groupId)
          const owner = meta?.owner || groupCreator(groupId)
          return (
            <li key={groupId}>
              <Face label={label} group />
              <span className="share-item-text"><b>{label}</b><small>Group{owner ? ` · @${owner}` : ''} · View only</small></span>
              <button className="btn small" disabled={busy} aria-label={`Remove group ${label}`} onClick={() => void run(async () => {
                onChange(await store.unshareGroup(file, groupId))
              })}>Remove</button>
            </li>
          )
        })}
        {people?.map((p) => {
          const meta = peopleMeta.get(p.key)
          const name = meta?.displayName || p.key
          return (
            <li key={p.key}>
              <Face label={name} src={meta?.avatarUrl} />
              <span className="share-item-text"><b>{name}</b><small>@{p.key} · View only</small></span>
              <button className="btn small" disabled={busy} aria-label={`Remove ${p.key}`} onClick={() => void run(async () => {
                await store.unshareWith(file, p.key)
                setPeople(people.filter((x) => x.key !== p.key))
              })}>Remove</button>
            </li>
          )
        })}
        {people === null && <li className="muted">Loading people…</li>}
      </ul>
      <label className="switch">
        <Link2 size={18} aria-hidden />
        <span><b>Anyone with the link</b><small>{file.link ? 'No account needed to view, including old versions' : 'Off. Only the people and groups above can open it'}</small></span>
        <input type="checkbox" role="switch" checked={file.link} disabled={busy}
          onChange={(e) => { const on = e.target.checked; void run(async () => onChange(await store.setLink(file, on))) }} />
      </label>
      {!file.link && <p className="hint">Posting to Social turns the link on, so anyone who sees the post can view the file.</p>}
      <footer>
        <button className="btn" disabled={busy} onClick={post}><Send size={16} />Post to Social</button>
        <button className="btn" onClick={() => void navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }, () => setProblem(link))}>
          {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copied' : 'Copy link'}</button>
        <button className="btn primary" onClick={onClose}>Done</button>
      </footer>
    </Dialog>
  )
}
