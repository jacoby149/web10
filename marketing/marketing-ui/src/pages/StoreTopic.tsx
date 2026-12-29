import { useParams, useSearchParams } from 'react-router-dom'
import { useStore } from '@/components/StoreLayout'
import { AppGrid, Breadcrumbs, GridSkeleton, LoadError, TagLinks } from '@/components/StoreParts'
import { storePath, topicFor } from '@/lib/store'
import { cn } from '@/lib/utils'

export default function StoreTopic() {
  const { topic: slug } = useParams()
  const [params] = useSearchParams()
  const { apps, status, retry } = useStore()
  const tag = params.get('tag') ?? undefined
  const topic = topicFor(slug)
  const title = topic?.name ?? (slug === 'all' ? 'All apps' : undefined)

  if (!title) {
    return (
      <main className="mx-auto min-h-[60vh] max-w-7xl px-5 sm:px-8">
        <Breadcrumbs items={[{ label: 'Apps', to: storePath('/') }, { label: 'Not found' }]} />
        <h1 className="text-4xl font-bold tracking-tight">There’s no topic here.</h1>
      </main>
    )
  }

  const inTopic = apps.filter((app) => !topic || app.topic === topic.slug).sort((a, b) => b.users - a.users)
  // Apps with large art lead, so the grid opens on complete rows.
  const shown = tag
    ? inTopic.filter((app) => app.tags.includes(tag))
    : [...inTopic.filter((app) => app.art), ...inTopic.filter((app) => !app.art)]
  const path = storePath(`/app-store/topic/${slug}`)

  return (
    <main className="mx-auto min-h-[60vh] max-w-7xl px-5 pb-16 sm:px-8">
      <Breadcrumbs items={[{ label: 'Apps', to: storePath('/') }, { label: title, to: tag ? path : undefined }, ...(tag ? [{ label: `#${tag}` }] : [])]} />
      <h1 className={cn('rounded-lg px-6 py-9 text-5xl font-extrabold leading-none tracking-tighter sm:px-9 sm:py-12 sm:text-8xl', topic?.tile ?? 'bg-elevated')}>{title}</h1>
      <div className="mb-8 mt-5"><TagLinks tags={[...new Set(inTopic.flatMap((app) => app.tags))]} topic={slug} active={tag} /></div>
      {status === 'error' && <div className="mb-8"><LoadError onRetry={retry} /></div>}
      {shown.length > 0
        ? <AppGrid apps={shown} wide={!tag} />
        : status === 'loading' ? <GridSkeleton /> : <p className="py-10 text-lg text-muted-foreground">No apps here yet.</p>}
    </main>
  )
}
