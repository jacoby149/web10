import { useState } from 'react'
import { ReliableImage } from '@web10/discover/image'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { appPath, storePath, TOPICS, topicFor, type StoreApp } from '@/lib/store'

export function AppArt({ app, wide = false, className }: { app: StoreApp; wide?: boolean; className?: string }) {
  const src = (wide && app.art) || app.icon
  const socialWide = wide && app.key === 'social/'
  const [failed, setFailed] = useState<string | null>(null)
  const showImage = Boolean(src && failed !== src)
  return (
    <span className={cn('relative block overflow-hidden', socialWide ? 'bg-store-social' : 'bg-elevated', className)}>
      {!showImage && (
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-4xl font-semibold text-muted-foreground">
          {app.name.charAt(0).toUpperCase()}
        </span>
      )}
      {showImage && src && <ReliableImage src={src} alt="" className={cn('absolute inset-0 size-full', socialWide ? 'object-contain object-bottom pt-1' : 'object-cover')} onError={() => setFailed(src)} />}
    </span>
  )
}

export function AppTile({ app, wide = false }: { app: StoreApp; wide?: boolean }) {
  const large = wide && Boolean(app.art)
  return (
    <Link to={appPath(app.id)} data-testid="store-app" className={cn('group flex flex-col rounded-lg', large && 'col-span-2')}>
      <AppArt app={app} wide={large} className={cn('w-full rounded-lg transition-transform duration-150 group-hover:scale-[1.02]', large ? 'min-h-40 flex-1' : 'aspect-square')} />
      <span className="mt-3 block text-lg font-semibold leading-tight">{app.name}</span>
      {app.description && <span className="mt-0.5 line-clamp-2 text-base leading-snug text-muted-foreground">{app.description}</span>}
    </Link>
  )
}

export function AppGrid({ apps, wide = false }: { apps: StoreApp[]; wide?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-4 sm:gap-x-4 lg:grid-cols-6">
      {apps.map((app) => <AppTile key={app.id} app={app} wide={wide} />)}
    </div>
  )
}

export function GridSkeleton() {
  return (
    <div role="status" aria-label="Loading apps" className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-4 sm:gap-x-4 lg:grid-cols-6">
      {Array.from({ length: 6 }, (_, index) => (
        <span key={index} className="block">
          <span className="block aspect-square animate-pulse rounded-lg bg-elevated" />
          <span className="mt-3 block h-5 w-2/3 animate-pulse rounded-sm bg-elevated" />
        </span>
      ))}
    </div>
  )
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-surface p-5">
      <p>The app list didn’t load.</p>
      <button type="button" onClick={onRetry} className="min-h-11 rounded-md bg-brand px-5 font-semibold text-brand-foreground hover:bg-brand-600">Try again</button>
    </div>
  )
}

export function ToolCard({ app }: { app: StoreApp }) {
  return (
    <Link
      to={appPath(app.id)}
      data-testid="store-app"
      className={cn('group relative block min-h-52 overflow-hidden rounded-lg p-6 sm:min-h-64', topicFor(app.topic)?.tile ?? 'bg-elevated')}
    >
      <span className="block text-3xl font-bold leading-tight tracking-tight">{app.name}</span>
      <span className="mt-1.5 block max-w-[24ch] text-lg leading-snug">{app.description}</span>
      <AppArt app={app} className="absolute -bottom-5 -right-3 size-28 -rotate-6 rounded-3xl transition-transform duration-150 group-hover:-translate-y-2 sm:size-36" />
    </Link>
  )
}

export function TopicTiles({ apps }: { apps: StoreApp[] }) {
  return (
    <nav aria-label="Topics" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5 lg:grid-cols-6">
      {TOPICS.map((topic) => {
        const covers = apps.filter((app) => app.topic === topic.slug && app.icon)
          .sort((a, b) => Number(Boolean(b.art)) - Number(Boolean(a.art))).slice(0, 2)
        return (
          <Link key={topic.slug} to={storePath(`/app-store/topic/${topic.slug}`)} className={cn('group relative h-28 overflow-hidden rounded-lg p-4 text-xl font-bold tracking-tight sm:h-36 sm:text-2xl', topic.tile)}>
            {topic.name}
            {covers.map((app, index) => (
              <AppArt key={app.id} app={app} wide={app.topic === 'social'} className={cn(
                'absolute size-16 rounded-xl shadow-lg transition-transform duration-150 group-hover:-translate-y-2 sm:size-20',
                index === 0 ? '-bottom-4 right-3 -rotate-6' : '-bottom-8 right-20 hidden rotate-6 sm:block',
              )} />
            ))}
          </Link>
        )
      })}
    </nav>
  )
}

export function Breadcrumbs({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="py-5">
      <ol className="flex flex-wrap items-center gap-x-1 text-base text-muted-foreground">
        {items.map(({ label, to }, index) => (
          <li key={label} className="flex min-h-11 items-center gap-1">
            {index > 0 && <ChevronRight aria-hidden="true" className="size-4" strokeWidth={2} />}
            {to
              ? <Link to={to} className="inline-flex min-h-11 items-center font-semibold text-brand-300 hover:text-brand-400">{label}</Link>
              : <span aria-current="page">{label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function TagLinks({ tags, topic, active }: { tags: string[]; topic?: string; active?: string }) {
  if (!tags.length) return null
  return (
    <ul aria-label="Tags" className="flex flex-wrap gap-2">
      {tags.map((tag) => (
        <li key={tag}>
          <Link
            to={storePath(`/app-store/topic/${topic ?? 'all'}`, { tag: tag === active ? undefined : tag })}
            aria-current={tag === active ? 'true' : undefined}
            className={cn('inline-flex min-h-11 items-center rounded-full border px-4 font-medium transition-colors duration-150',
              tag === active ? 'border-brand bg-brand text-brand-foreground' : 'border-border bg-surface hover:border-brand')}
          >
            #{tag}
          </Link>
        </li>
      ))}
    </ul>
  )
}

export function Shelf({ title, to, children }: { title: string; to: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-12 sm:mt-14">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="text-3xl font-bold tracking-tight">{title}</h2>
        <Link to={to} aria-label={`See all: ${title}`} className="inline-flex min-h-11 shrink-0 items-center font-semibold text-brand-300 hover:text-brand-400">See all</Link>
      </div>
      {children}
    </section>
  )
}

const footerLinks = [
  ['/revolution', 'The Revolution'], ['/freedom', 'Freedom'], ['/docs', 'Docs'], ['/docs/terms', 'Terms'],
  ['/docs/privacy', 'Privacy'], ['/appearance', 'Appearance'],
]

export function StoreFooter() {
  return (
    <footer className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 px-5 py-8 text-muted-foreground sm:px-8">
      <span>&copy; {new Date().getFullYear()} web10</span>
      {footerLinks.map(([to, label]) => <Link key={to} to={to} className="inline-flex min-h-11 items-center hover:text-foreground">{label}</Link>)}
      <a href="https://github.com/jacoby149/web10" className="inline-flex min-h-11 items-center hover:text-foreground">GitHub</a>
    </footer>
  )
}
