import { useEffect, useState } from 'react'
import { Check, Copy, Link2, Send, UserPlus } from 'lucide-react'
import { SOCIAL_ORIGIN } from '../config.ts'
import { errorText, type DriveStore } from '../store.ts'
import type { DriveFile, Person } from '../types.ts'
import { Dialog } from './bits.tsx'

export function ShareDialog({ store, file, onChange, onClose }: {
  store: DriveStore; file: DriveFile; onChange(file: DriveFile): void; onClose(): void
}) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [copied, setCopied] = useState(false)
  const link = `${location.origin}${location.pathname}?file=${encodeURIComponent(file.id)}`

  useEffect(() => { store.people(file).then(setPeople, (e) => { setPeople([]); setProblem(errorText(e)) }) }, [store, file.share])

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setProblem('')
    try { await work() } catch (error) { console.error('[drive] share failed:', error); setProblem(errorText(error)) }
    setBusy(false)
  }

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
      <p className="muted">People can view, download and make their own copy. Only you can change this file.</p>
      <form className="row" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const next = await store.shareWith(file, name)
          onChange(next)
          setPeople(await store.people(next))
          setName('')
        })
      }}>
        <input className="field" autoFocus aria-label="web10 username" placeholder="web10 username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary" disabled={busy || !name.trim()}><UserPlus size={16} />Share</button>
      </form>
      <p className="hint">Check the spelling. web10 can’t confirm here that a username exists.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <ul className="people" aria-label="People with access">
        <li><span className="face">{file.owner[0]?.toUpperCase()}</span><b>{file.owner}</b><small>Owner</small></li>
        {people?.map((p) => (
          <li key={p.key}><span className="face">{p.key[0]?.toUpperCase()}</span><b>{p.key}</b>
            <button className="btn small" disabled={busy} aria-label={`Remove ${p.key}`} onClick={() => void run(async () => {
              await store.unshareWith(file, p.key)
              setPeople(people.filter((x) => x.key !== p.key))
            })}>Remove</button></li>
        ))}
        {people === null && <li className="muted">Loading people…</li>}
      </ul>
      <label className="switch">
        <Link2 size={18} aria-hidden />
        <span><b>Anyone with the link</b><small>{file.link ? 'No account needed to view, including old versions' : 'Off. Only the people above can open it'}</small></span>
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
