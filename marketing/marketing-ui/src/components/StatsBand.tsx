import { useEffect, useState, useRef, useCallback } from 'react'
import { Users, Layers, HardDrive, Activity } from 'lucide-react'
import { nodeApi } from '../lib/store'

function formatBytes(bytes: number): { value: number; unit: string } {
  if (!bytes || bytes < 1) return { value: 0, unit: 'B' }
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return { value: Math.round(bytes / Math.pow(1024, i)), unit: units[i] }
}

const compactStat = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 2 })

/* --- Count-up numeral (respects prefers-reduced-motion) --- */
function CountUp({ value, duration = 1200 }: { value: number; duration?: number }) {
  const [display, setDisplay] = useState(0)
  const rafRef = useRef<number>(0)
  const startRef = useRef<number>(0)
  const reduced = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  ).current

  const animate = useCallback((ts: number) => {
    if (!startRef.current) startRef.current = ts
    const progress = Math.min((ts - startRef.current) / duration, 1)
    const eased = 1 - Math.pow(1 - progress, 3) // ease-out cubic
    setDisplay(Math.round(eased * value))
    if (progress < 1) rafRef.current = requestAnimationFrame(animate)
  }, [value, duration])

  useEffect(() => {
    if (reduced) {
      setDisplay(value)
      return
    }
    startRef.current = 0
    rafRef.current = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(rafRef.current)
  }, [value, animate, reduced])

  return <span title={value >= 1000 ? value.toLocaleString('en') : undefined}>{display < 1000 ? display : compactStat.format(display)}</span>
}

interface NodeStats {
  users: number
  app_count: number
  app_visits?: number
  storage: number
}

export function StatsBand({ variant = 'classic' }: { variant?: 'classic' | 'store' }) {
  const [stats, setStats] = useState<NodeStats | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    fetch(`${nodeApi()}/v3/stats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: any) => {
        if (!alive) return
        setStats({
          users: data.users ?? 0,
          app_count: data.app_count ?? 0,
          app_visits: Number.isSafeInteger(data.app_visits) && data.app_visits >= 0 ? data.app_visits : undefined,
          storage: data.storage ?? 0,
        })
      })
      .catch(() => {
        if (!alive) return
        setError(true)
      })

    return () => { alive = false }
  }, [])

  // The band is live evidence: it paints immediately with placeholder
  // numerals so the page holds its shape while the node answers, and drops
  // quietly only if the node is unreachable.
  if (error) return null

  const storage = stats ? formatBytes(stats.storage) : undefined
  const items: Array<{ value?: number; unit?: string; label: string; icon: typeof Users }> = [
    { value: stats?.users, label: 'users', icon: Users },
    { value: stats?.app_count, label: 'apps in the store', icon: Layers },
    // Older nodes never return app visits: their band ends at three
    // counters, but the tile keeps its placeholder until the answer says
    // so — the common node lands on four counters with no reflow.
    ...(stats === null || stats.app_visits !== undefined
      ? [{ value: stats?.app_visits, label: 'total app visits', icon: Activity }]
      : []),
    { value: storage?.value, unit: storage?.unit, label: 'data liberated', icon: HardDrive },
  ]

  const bandClass = variant === 'store'
    ? 'border-t border-border/60 bg-surface/60 px-6 py-10 sm:py-12'
    : 'classic-stats px-6 py-14 sm:py-20 lg:py-24'

  return (
    <section aria-label="Network statistics" aria-busy={stats === null} className={bandClass}>
      <div className={`mx-auto grid max-w-6xl gap-x-3 gap-y-6 md:gap-x-8 ${items.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        {items.map((item) => {
          const Icon = item.icon
          return (
            <div key={item.label} className="flex min-w-0 flex-col items-center gap-2 text-center">
              <div className="flex items-center justify-center gap-2 sm:gap-3">
                <Icon className={variant === 'store' ? 'size-5 shrink-0 text-brand-300' : 'size-5 shrink-0 text-brand-300 sm:size-6'} strokeWidth={1.5} aria-hidden="true" />
                <span className={variant === 'store' ? 'block font-sans text-2xl font-light leading-none text-foreground tabular-nums sm:text-3xl' : 'block font-sans text-2xl font-light leading-none text-foreground tabular-nums sm:text-4xl'}>
                  {item.value === undefined ? (
                    <span aria-hidden="true" className="animate-pulse text-muted-foreground motion-reduce:animate-none">
                      ···
                    </span>
                  ) : (
                    <>
                      <CountUp value={item.value} />
                      {item.unit && (
                        <span className="ml-1 text-[0.6em] font-medium text-muted-foreground">
                          {item.unit}
                        </span>
                      )}
                    </>
                  )}
                </span>
              </div>
              <span className="text-xs font-medium text-muted-foreground sm:text-sm">{item.label}</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
