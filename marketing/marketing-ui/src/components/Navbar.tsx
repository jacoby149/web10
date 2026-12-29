import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { List, Menu, X } from 'lucide-react'
import { Button } from './ui/button'
import GitHubStarButton from './GitHubStarButton'
import { trackFunnel } from '../lib/analytics'
import { SOCIAL_ORIGIN } from '../lib/origins'
import BrandLogo from './BrandLogo'
import NavbarGlass from './NavbarGlass'

const navItems = [
  { path: '/', label: 'Apps' },
  { path: '/revolution', label: 'The Revolution' },
  { path: '/freedom', label: 'Freedom' },
  { path: '/docs', label: 'Docs' },
  { path: '/appearance', label: 'Appearance' },
]

function Navbar() {
  const location = useLocation()
  const classic = location.pathname === '/revolution'
  const store = location.pathname === '/' || location.pathname.startsWith('/app-store')
  const [mobileOpen, setMobileOpen] = useState(false)
  const isActive = (path: string) => path === '/' ? store :
    location.pathname === path || location.pathname.startsWith(`${path}/`)
  const sharedBar = navItems.some(item => isActive(item.path)) || ['/freedom', '/appearance'].includes(location.pathname)

  return (
    <nav
      className={`marketing-navbar classic-surface sticky top-0 z-40 bg-classic-ink${sharedBar ? ' marketing-navbar--shared' : ''}`}
      role="navigation"
      aria-label="main navigation"
      data-menu-open={mobileOpen}
      data-home={classic || store || undefined}
    >
      <NavbarGlass enabled={sharedBar} />
      <div className="marketing-nav-controls mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center" onClick={() => setMobileOpen(false)}>
          <BrandLogo className="h-8" />
        </Link>

        <div className="hidden items-center gap-1 lg:flex">
          {navItems.map(item => (
            <Link
              key={item.path}
              to={item.path}
              aria-current={isActive(item.path) ? 'page' : undefined}
              className={`rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150 ease-out ${
                isActive(item.path)
                  ? 'bg-brand-muted text-brand-300'
                  : 'text-muted-foreground hover:bg-elevated hover:text-foreground'
              }`}
            >
              {item.label}
            </Link>
          ))}

        </div>

        <div className="hidden items-center gap-2 lg:flex">
          <Button variant="outline" size="sm" onClick={() => { trackFunnel('sign_in_click'); window.location.href = SOCIAL_ORIGIN }}>
            Open web10 social
          </Button>
          <Button asChild variant="ghost" size="sm" className="min-h-11 px-2 text-muted-foreground hover:text-foreground">
            <Link to="/links" target="_blank" rel="noopener noreferrer">
              <List aria-hidden="true" className="size-4" strokeWidth={1.75} />
              Quick links
              <span className="sr-only"> (opens in a new tab)</span>
            </Link>
          </Button>
          <GitHubStarButton />
        </div>

        <button
          className="flex h-11 w-11 items-center justify-center rounded-md text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen(v => !v)}
        >
          {mobileOpen ? <X className="h-5 w-5" strokeWidth={1.75} /> : <Menu className="h-5 w-5" strokeWidth={1.75} />}
        </button>
      </div>

      {mobileOpen && (
        <div className="marketing-nav-controls marketing-nav-menu flex flex-col gap-1 px-4 pb-4 pt-2 lg:hidden">
          {navItems.map(item => (
            <Link
              key={item.path}
              to={item.path}
              onClick={() => setMobileOpen(false)}
              aria-current={isActive(item.path) ? 'page' : undefined}
              className={`rounded-md px-3 py-3 text-sm font-medium ${
                isActive(item.path)
                  ? 'bg-brand-muted text-brand-300'
                  : 'text-muted-foreground hover:bg-elevated hover:text-foreground'
              }`}
            >
              {item.label}
            </Link>
          ))}
          <div className="mt-2 flex flex-col gap-2">
            <Button variant="outline" size="sm" className="w-full justify-center" onClick={() => { setMobileOpen(false); trackFunnel('sign_in_click'); window.location.href = SOCIAL_ORIGIN }}>
              Open web10 social
            </Button>
            <Button asChild variant="ghost" size="sm" className="w-full justify-center">
              <Link to="/links" target="_blank" rel="noopener noreferrer" onClick={() => setMobileOpen(false)}>
                <List aria-hidden="true" className="size-4" strokeWidth={1.75} />
                Quick links
                <span className="sr-only"> (opens in a new tab)</span>
              </Link>
            </Button>
            <GitHubStarButton className="w-full justify-center" onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      )}
    </nav>
  )
}

export default Navbar
