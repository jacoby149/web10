import { ReliableImage } from '@web10/discover/image'
import { Search } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useStore } from '@/components/StoreLayout'
import { StatsBand } from '@/components/StatsBand'
import { AppArt, AppGrid, GridSkeleton, LoadError, Shelf, ToolCard, TopicTiles } from '@/components/StoreParts'
import { trackFunnel } from '@/lib/analytics'
import { FEATURED, PLAY_LIMIT, PLAY_SHELF, searchApps, SOCIAL, storePath, type StoreApp } from '@/lib/store'
import { cn } from '@/lib/utils'

const TOOL_LIMIT = 3
const MORE_LIMIT = 12

function Featured({ apps }: { apps: StoreApp[] }) {
  const [params, setParams] = useSearchParams()
  const app = apps.find((item) => item.key === params.get('featured')) ?? apps[0]
  const isSocial = app.key === SOCIAL.key

  const select = (key?: string) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    if (key && key !== SOCIAL.key) next.set('featured', key)
    else next.delete('featured')
    return next
  }, { replace: true, preventScrollReset: true })

  return (
    <section aria-label="Featured apps" className="store-hero relative isolate flex min-h-[37.5rem] items-end overflow-hidden sm:h-[78svh] sm:max-h-[42.5rem] sm:min-h-[30rem]">
      {apps.map((item) => (
        <div key={item.id} aria-hidden="true" className={cn('absolute inset-0 -z-20 transition-opacity duration-300', item.key === SOCIAL.key && 'bg-store-social', item.id === app.id ? 'opacity-100' : 'opacity-0')}>
          <ReliableImage
            src={item.art}
            alt=""
            loading={item.id === app.id ? 'eager' : 'lazy'}
            className={cn('size-full object-cover', item.key === SOCIAL.key && 'h-[55%] object-[76%_50%] sm:h-[92%] sm:object-contain sm:object-right-top')}
          />
        </div>
      ))}
      <div className="mx-auto flex w-full max-w-7xl flex-col justify-between gap-6 px-5 pb-6 sm:px-8 sm:pb-9 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-balance text-5xl font-extrabold leading-none tracking-tighter sm:text-7xl lg:text-8xl">{app.name}</h1>
          <p className="mb-5 mt-3 max-w-[34ch] text-lg leading-snug sm:text-xl">{app.description}</p>
          <a
            href={app.id}
            target={isSocial ? undefined : '_blank'}
            rel={isSocial ? undefined : 'noopener noreferrer'}
            onClick={() => { if (isSocial) trackFunnel('enter_click') }}
            data-testid="featured-open"
            className="inline-flex min-h-12 items-center rounded-md bg-brand px-7 text-lg font-bold text-brand-foreground transition-colors duration-150 hover:bg-brand-600"
          >
            {app.topic === 'games' ? 'Play now' : 'Open'}
          </a>
        </div>
        {apps.length > 1 && (
          <div role="group" aria-label="Choose a featured app" className="flex items-start gap-2 sm:gap-3">
            {apps.map((item) => (
              <button key={item.id} type="button" aria-pressed={item.id === app.id} onClick={() => select(item.key)} className={cn('min-w-0 flex-1 text-left text-xs font-semibold sm:w-32 sm:flex-none sm:text-sm', item.id !== app.id && 'opacity-80 hover:opacity-100')}>
                <AppArt app={item} wide className={cn('mb-1.5 h-14 w-full rounded-md border-[3px] sm:h-20', item.id === app.id ? 'border-foreground' : 'border-transparent')} />
                {item.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

export default function AppStore() {
  const { apps, status, retry } = useStore()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''

  useEffect(() => {
    trackFunnel('landing')
    trackFunnel('app_store_view')
  }, [])

  const byKey = (key: string) => apps.find((app) => app.key === key)
  const present = (keys: readonly string[]) => keys.map(byKey).filter((app): app is StoreApp => Boolean(app))
  const byUsers = (a: StoreApp, b: StoreApp) => b.users - a.users

  const social = byKey('social/') ?? SOCIAL
  const tools = [...present(['drive/drive/', 'ink/ink/', 'learning/']), ...apps.filter((app) => !app.key && ['work', 'writing', 'learning'].includes(app.topic ?? '')).sort(byUsers)].slice(0, TOOL_LIMIT)
  const play = present(PLAY_SHELF).slice(0, PLAY_LIMIT)
  const shown = new Set([social, ...tools, ...play].map((app) => app.id))
  const more = apps.filter((app) => !app.key && !shown.has(app.id)).sort(byUsers).slice(0, MORE_LIMIT)
  const results = query.trim() ? searchApps(apps, query) : []

  const search = (value: string) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    if (value) next.set('q', value)
    else next.delete('q')
    return next
  }, { replace: true, preventScrollReset: true })

  return (
    <main>
      <Featured apps={[social, ...present(FEATURED)]} />
      <div className="mx-auto max-w-7xl px-5 pb-16 pt-7 sm:px-8">
        <TopicTiles apps={apps} />
        <div role="search" className="relative mt-5">
          <Search aria-hidden="true" className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" strokeWidth={2} />
          <input
            type="search"
            aria-label="Search apps"
            placeholder="Search apps or #tags"
            value={query}
            onChange={(event) => search(event.target.value)}
            data-testid="browse-search"
            className="min-h-12 w-full rounded-full border border-border bg-surface pl-12 pr-5 text-lg text-foreground placeholder:text-muted-foreground"
          />
        </div>

        {status === 'error' && <div className="mt-8"><LoadError onRetry={retry} /></div>}

        {query.trim() ? (
          <section aria-label="Search results" className="mt-8">
            {results.length > 0
              ? <AppGrid apps={results} />
              : status === 'loading' ? <GridSkeleton /> : <p className="py-10 text-lg text-muted-foreground">No apps match “{query.trim()}”.</p>}
          </section>
        ) : (
          <>
            {status === 'loading' && <div className="mt-12"><GridSkeleton /></div>}
            {tools.length > 0 && (
              <Shelf title="Get something done" to={storePath('/app-store/topic/work')}>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{tools.map((app) => <ToolCard key={app.id} app={app} />)}</div>
              </Shelf>
            )}
            {play.length > 0 && (
              <Shelf title="Play and make" to={storePath('/app-store/topic/games')}><AppGrid apps={play} wide /></Shelf>
            )}
            {more.length > 0 && (
              <Shelf title="More apps" to={storePath('/app-store/topic/all')}><AppGrid apps={more} /></Shelf>
            )}
          </>
        )}
      </div>

      <StatsBand variant="store" />

      <section aria-label="The web10 Revolution" className="store-band px-6 py-16 text-center sm:py-20">
        <h2 className="font-classic-display text-4xl uppercase leading-tight tracking-tight sm:text-6xl">
          The web10 <span className="text-brand-300">Revolution</span>
        </h2>
        <p className="mb-6 mt-4 text-xl">One account for every app here.</p>
        <Link to="/revolution" className="inline-flex min-h-12 items-center rounded-md bg-brand px-7 text-lg font-bold text-brand-foreground transition-colors duration-150 hover:bg-brand-600">Read Why</Link>
      </section>
    </main>
  )
}
