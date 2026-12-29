import { ExternalLink, Info } from 'lucide-react'
import { craftApps, studio, type CraftApp } from '../apps.ts'
import { Dialog } from './bits.tsx'

export const ARTCRAFT_URL = 'https://getartcraft.com'
export const ARTCRAFT_GITHUB_URL = 'https://github.com/storytold'

const CRAFT_NAMES: Record<string, string> = {
  gridcraft: 'GridCraft',
  deckcraft: 'DeckCraft',
  wordcraft: 'WordCraft',
  pdfcraft: 'PdfCraft',
  vectorcraft: 'VectorCraft',
  cadcraft: 'CADCraft',
  filmcraft: 'FilmCraft',
}

export function craftDisplayName(craftId: string): string {
  return CRAFT_NAMES[craftId] ?? craftId
}

interface CreditProps {
  variant: 'welcome' | 'sidebar' | 'shelf' | 'file' | 'embed'
  craft?: CraftApp
  onInfo?(): void
}

export function ArtCraftCredit({ variant, craft, onInfo }: CreditProps) {
  const craftLabel = craft ? `${craftDisplayName(craft.craft)} v${craft.version}` : null

  if (variant === 'embed') {
    return (
      <footer className="craft-credit craft-credit-embed" data-testid="artcraft-credit-embed">
        <span>web10 Drive · Editors powered by </span>
        <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">ArtCraft</a>
        <span className="wasm-tag">WebAssembly</span>
      </footer>
    )
  }

  if (variant === 'file') {
    return (
      <footer className="craft-credit craft-credit-file" data-testid="artcraft-credit-file">
        <span className="craft-credit-line">
          {craftLabel ? (
            <>
              Powered by{' '}
              <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">ArtCraft</a>
              {' · '}
              <span className="craft-credit-app">{craftLabel}</span>
            </>
          ) : (
            <>
              Office &amp; creative editors powered by{' '}
              <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">ArtCraft</a>
            </>
          )}
        </span>
        <span className="wasm-pill">WebAssembly port</span>
        {onInfo && (
          <button type="button" className="craft-info-btn" data-testid="artcraft-info-open" aria-label="About ArtCraft and WebAssembly" onClick={onInfo}>
            <Info size={13} aria-hidden />
            <span>About</span>
          </button>
        )}
      </footer>
    )
  }

  if (variant === 'sidebar') {
    return (
      <aside className="craft-credit craft-credit-sidebar" aria-label="ArtCraft attribution" data-testid="artcraft-credit-sidebar">
        <div className="craft-credit-top">
          <span>
            Powered by{' '}
            <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">ArtCraft</a>
          </span>
          {onInfo && (
            <button type="button" className="craft-info-icon" data-testid="artcraft-info-open" aria-label="About ArtCraft and WebAssembly" title="About ArtCraft & WebAssembly" onClick={onInfo}>
              <Info size={15} aria-hidden />
            </button>
          )}
        </div>
        <p className="craft-credit-sub">
          <span className="wasm-pill">WebAssembly port</span>
          <span className="craft-credit-note">Pure Rust editors running in your browser.</span>
        </p>
      </aside>
    )
  }

  if (variant === 'shelf') {
    return (
      <footer className="craft-credit craft-credit-shelf" data-testid="artcraft-credit-shelf">
        <div className="craft-credit-top">
          <span className="craft-credit-line">
            Powered by{' '}
            <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">ArtCraft</a>
          </span>
          {onInfo && (
            <button type="button" className="craft-info-btn" data-testid="artcraft-info-open" aria-label="About ArtCraft and WebAssembly" onClick={onInfo}>
              <Info size={14} aria-hidden />
              <span>Credits</span>
            </button>
          )}
        </div>
        <span className="wasm-pill">WebAssembly port · Pure Rust</span>
      </footer>
    )
  }

  return (
    <aside className="craft-credit craft-credit-welcome" aria-label="Powered by ArtCraft" data-testid="artcraft-credit-welcome">
      <div className="craft-credit-welcome-head">
        <strong>
          Powered by{' '}
          <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">ArtCraft</a>
        </strong>
        <span className="wasm-pill">WebAssembly port</span>
      </div>
      <p>
        Huge kudos to the ArtCraft team. Spreadsheets, slides, documents, PDFs, vector art, CAD and video in web10 Drive run their open-source, pure-Rust apps compiled to WebAssembly — right inside your browser.
      </p>
      <div className="craft-credit-actions">
        <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">
          getartcraft.com <ExternalLink size={13} aria-hidden />
        </a>
        {onInfo && (
          <button type="button" className="craft-info-btn" data-testid="artcraft-info-open" onClick={onInfo}>
            <Info size={14} aria-hidden />
            <span>About the WebAssembly port</span>
          </button>
        )}
      </div>
    </aside>
  )
}

export function AboutArtCraftDialog({ onClose }: { onClose(): void }) {
  const integrated = Object.entries(craftApps)
  const studioCount = Object.keys(studio).length
  return (
    <Dialog title="Powered by ArtCraft" onClose={onClose}>
      <div className="artcraft-about" data-testid="artcraft-about-dialog">
        <div className="artcraft-about-badges">
          <span className="wasm-pill">WebAssembly port</span>
          <span className="wasm-pill quiet">Pure Rust · Open Source</span>
        </div>
        <p>
          Serious credit and gratitude to the{' '}
          <a href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">ArtCraft</a>{' '}
          team for building fast, capable office and creative tools in pure Rust and shipping them as open-source WebAssembly web builds.
        </p>
        <div className="artcraft-about-box">
          <strong>How it runs here</strong>
          <p>
            web10 Drive loads unmodified upstream ArtCraft WebAssembly builds inside an isolated editor origin with no web10 login and a strict Content-Security-Policy. Your browser caches each module locally after the first open.
          </p>
        </div>
        <div className="artcraft-list-wrap">
          <p className="artcraft-list-title">Integrated editors ({integrated.length})</p>
          <ul className="artcraft-list">
            {integrated.map(([id, app]) => (
              <li key={id}>
                <span>
                  <b>{app.name}</b> · {craftDisplayName(app.craft)}
                </span>
                <small>v{app.version} · ~{app.mb} MB WASM</small>
              </li>
            ))}
          </ul>
          <p className="hint">
            Plus {studioCount} more ArtCraft tools under <b>More tools</b> (WebAssembly builds in their own tab).
          </p>
        </div>
        <p className="hint">
          Notes uses Tiptap and Board uses Excalidraw. ArtCraft’s source code is licensed under MIT or Apache-2.0; the ArtCraft name and logo belong to ArtCraft.
        </p>
        <footer>
          <a className="btn" href={ARTCRAFT_GITHUB_URL} target="_blank" rel="noopener noreferrer">
            GitHub <ExternalLink size={14} aria-hidden />
          </a>
          <a className="btn" href={ARTCRAFT_URL} target="_blank" rel="noopener noreferrer">
            getartcraft.com <ExternalLink size={14} aria-hidden />
          </a>
          <button type="button" className="btn primary" onClick={onClose}>Done</button>
        </footer>
      </div>
    </Dialog>
  )
}
