import { Moon, PenLine, Sun } from 'lucide-react'
import type { InkRoute, Me } from '../types.ts'
import { AccountMenu } from './AccountMenu.tsx'

interface Props {
  me: Me | null
  theme: 'dark' | 'light'
  route: InkRoute
  onNavigate(route: InkRoute): void
  onWrite(): void
  onToggleTheme(): void
  onSignIn(): void
  onSignOut(): void
}

export function Header({
  me,
  theme,
  route,
  onNavigate,
  onWrite,
  onToggleTheme,
  onSignIn,
  onSignOut,
}: Props) {
  const isWriting = route.view === 'write'
  return (
    <header className="ink-header">
      <div className="ink-header-inner">
        <a
          className="ink-brand"
          href="./"
          onClick={(e) => {
            e.preventDefault()
            onNavigate({ view: 'feed', tab: 'discover', tag: null, q: '', status: 'all' })
          }}
        >
          <img className="ink-brand-mark" src="./icon.svg" alt="" width="30" height="30" />
          <span className="ink-wordmark">
            web<span className="ten">10</span>
            <span className="ink-sub">ink</span>
          </span>
        </a>

        <div className="ink-header-actions">
          {!isWriting && (
            <button
              type="button"
              className="ink-btn ink-btn-primary ink-write-btn"
              onClick={onWrite}
              data-testid="ink-write-btn"
            >
              <PenLine size={16} aria-hidden="true" />
              <span>Write</span>
            </button>
          )}
          <button
            type="button"
            className="ink-icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
          </button>
          {me ? (
            <AccountMenu onToggleTheme={onToggleTheme} onSignOut={onSignOut} onSignIn={onSignIn} />
          ) : (
            <button
              type="button"
              className="ink-btn ink-btn-secondary"
              onClick={onSignIn}
              data-testid="ink-signin-btn"
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
