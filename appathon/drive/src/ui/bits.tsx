import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Clapperboard, File, FileText, Folder, Image, NotebookPen, PenTool, Presentation, Shapes, Table2, X, type LucideIcon } from 'lucide-react'

const icons: Record<string, LucideIcon> = {
  folder: Folder, note: NotebookPen, board: Shapes, sheets: Table2, slides: Presentation, docs: FileText,
  pdf: FileText, vector: PenTool, cad: Box, film: Clapperboard, image: Image,
}

export function AppIcon({ app, size = 20 }: { app: string; size?: number }) {
  const Icon = icons[app] ?? File
  return <span className="app-icon" data-app={app}><Icon size={size} aria-hidden /></span>
}

export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className="dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="dialog-in">
        <header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export interface MenuItem { label: string; icon?: LucideIcon; danger?: boolean; run(): void }

export function Menu({ label, items, trigger, className = '', align = 'end' }: {
  label: string; items: (MenuItem | null)[]; trigger: ReactNode; className?: string; align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const move = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus() }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const all = [...box.current!.querySelectorAll<HTMLElement>('[role=menuitem]')]
    const at = all.indexOf(document.activeElement as HTMLElement)
    all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
  }
  return (
    <div className="menu" ref={box} onKeyDown={move}>
      <button type="button" className={className || 'icon'} aria-label={label} aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>{trigger}</button>
      {open && (
        <div className="menu-list" role="menu" data-align={align}>
          {items.map((item, i) => item ? (
            <button key={item.label} type="button" role="menuitem" className={item.danger ? 'danger' : ''}
              onClick={(e) => { e.stopPropagation(); setOpen(false); item.run() }}>
              {item.icon && <item.icon size={16} aria-hidden />}{item.label}
            </button>
          ) : <hr key={i} />)}
        </div>
      )}
    </div>
  )
}

/** A one-field form used for naming and renaming. */
export function NameDialog({ title, action, value = '', onDone, onClose }: {
  title: string; action: string; value?: string; onDone(name: string): void; onClose(): void
}) {
  const [name, setName] = useState(value)
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onClose(); onDone(name.trim()) } }}>
        <input className="field" aria-label="Name" autoFocus maxLength={120} value={name}
          onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
        <footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()}>{action}</button></footer>
      </form>
    </Dialog>
  )
}
