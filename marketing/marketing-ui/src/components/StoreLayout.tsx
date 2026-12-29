import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { HUB, loadStore, SOCIAL, type StoreApp } from '@/lib/store'
import { StoreFooter } from './StoreParts'

interface StoreState {
  apps: StoreApp[]
  status: 'loading' | 'ready' | 'error'
  retry: () => void
}

const StoreContext = createContext<StoreState>({ apps: [SOCIAL, HUB], status: 'loading', retry: () => {} })
export const useStore = () => useContext(StoreContext)

/** Holds the app list, so moving between store pages doesn't reload it. */
export default function StoreLayout() {
  const [apps, setApps] = useState<StoreApp[]>([SOCIAL, HUB])
  const [status, setStatus] = useState<StoreState['status']>('loading')
  const generation = useRef(0)

  const load = useCallback(() => {
    const current = ++generation.current
    const isLive = () => generation.current === current
    setStatus('loading')
    loadStore((next) => { setApps(next); setStatus('ready') }, isLive).catch((error) => {
      if (!isLive()) return
      console.error('[store] app list unavailable', error)
      setStatus('error')
    })
  }, [])

  useEffect(() => {
    load()
    return () => { generation.current++ }
  }, [load])

  const value = useMemo(() => ({ apps, status, retry: load }), [apps, status, load])
  return (
    <StoreContext.Provider value={value}>
      <div className="classic-surface store-surface min-h-screen bg-background text-foreground">
        <Outlet />
        <StoreFooter />
      </div>
    </StoreContext.Provider>
  )
}
