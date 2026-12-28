import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTLE_MS, createAutoShare, isNewBest, type Direction, type GameReading, type ShareSession, type ShareState } from './auto-share'

describe('isNewBest', () => {
  it('desc: only a strictly higher score is a new best', () => {
    expect(isNewBest(10, null, 'desc')).toBe(true)
    expect(isNewBest(11, 10, 'desc')).toBe(true)
    expect(isNewBest(10, 10, 'desc')).toBe(false)
    expect(isNewBest(9, 10, 'desc')).toBe(false)
  })
  it('asc: only a strictly lower score (a faster time) is a new best', () => {
    expect(isNewBest(90, null, 'asc')).toBe(true)
    expect(isNewBest(89, 90, 'asc')).toBe(true)
    expect(isNewBest(90, 90, 'asc')).toBe(false)
    expect(isNewBest(91, 90, 'asc')).toBe(false)
  })
  it('ignores non-finite scores', () => {
    expect(isNewBest(Number.NaN, 5, 'desc')).toBe(false)
    expect(isNewBest(Number.POSITIVE_INFINITY, null, 'desc')).toBe(false)
  })
})

function memoryStore() {
  const data = new Map<string, string>()
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
}

function harness(direction: Direction, opts: { stored?: number | null; signedIn?: boolean; storeData?: Record<string, string> } = {}) {
  const store = memoryStore()
  for (const [k, v] of Object.entries(opts.storeData ?? {})) store.data.set(k, v)
  let reading: GameReading | null = null
  let signedIn = opts.signedIn ?? true
  const published: GameReading[] = []
  const states: ShareState[] = []
  const session = vi.fn(async (): Promise<ShareSession | null> => signedIn
    ? {
        user: 'api/alice',
        fetchStoredBest: vi.fn(async () => (opts.stored === undefined ? null : opts.stored)),
        publish: async (r) => { published.push(r) },
      }
    : null)
  const share = createAutoShare({
    direction, read: () => reading, store, storeKey: 'best', session, onState: (s) => states.push(s),
  })
  return {
    share, store, published, states, session,
    show: (r: GameReading | null) => { reading = r },
    signIn: (on: boolean) => { signedIn = on },
    settle: async () => { await vi.advanceTimersByTimeAsync(DEFAULT_SETTLE_MS + 10) },
  }
}

describe('auto-share new personal bests', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('desc: publishes one best after the score settles — not once per tick', async () => {
    const h = harness('desc')
    for (const score of [100, 200, 300, 400, 500]) { h.show({ score }); h.share.poll(); await vi.advanceTimersByTimeAsync(1500) }
    expect(h.published).toEqual([])
    await h.settle()
    expect(h.published).toEqual([{ score: 500 }])
    for (let i = 0; i < 50; i++) { h.share.poll(); await vi.advanceTimersByTimeAsync(1500) }
    expect(h.published).toHaveLength(1)
  })

  it('desc: the same or a lower score never publishes again', async () => {
    const h = harness('desc')
    h.show({ score: 500 }); h.share.poll(); await h.settle()
    h.show({ score: 500 }); h.share.poll(); await h.settle()
    h.show({ score: 320 }); h.share.poll(); await h.settle()
    expect(h.published).toEqual([{ score: 500 }])
    h.show({ score: 501 }); h.share.poll(); await h.settle()
    expect(h.published).toEqual([{ score: 500 }, { score: 501 }])
  })

  it('asc: a faster time is a new best, a slower or equal time is not', async () => {
    const h = harness('asc')
    h.show({ score: 90 }); h.share.poll(); await h.settle()
    h.show({ score: 120 }); h.share.poll(); await h.settle()
    h.show({ score: 90 }); h.share.poll(); await h.settle()
    expect(h.published).toEqual([{ score: 90 }])
    h.show({ score: 75, mode: 'expert' }); h.share.poll(); await h.settle()
    expect(h.published).toEqual([{ score: 90 }, { score: 75, mode: 'expert' }])
  })

  it('compares with the best already on the board, so a worse run never overwrites it (desc and asc)', async () => {
    const desc = harness('desc', { stored: 900 })
    desc.show({ score: 700 }); desc.share.poll(); await desc.settle()
    expect(desc.published).toEqual([])
    expect(desc.states.at(-1)).toEqual({ kind: 'not-better', score: 700 })
    expect(desc.share.best()).toEqual({ score: 900 })
    desc.show({ score: 950 }); desc.share.poll(); await desc.settle()
    expect(desc.published).toEqual([{ score: 950 }])

    const asc = harness('asc', { stored: 60 })
    asc.show({ score: 80 }); asc.share.poll(); await asc.settle()
    expect(asc.published).toEqual([])
    expect(asc.share.best()).toEqual({ score: 60 })
    asc.show({ score: 45 }); asc.share.poll(); await asc.settle()
    expect(asc.published).toEqual([{ score: 45 }])
  })

  it('reads the board once per session, not once per publish', async () => {
    const fetchStoredBest = vi.fn(async () => 10)
    const published: GameReading[] = []
    const share = createAutoShare({
      direction: 'desc', read: (() => { let n = 10; return () => ({ score: (n += 10) }) })(),
      store: memoryStore(), storeKey: 'k', settleMs: 100,
      session: async () => ({ user: 'u', fetchStoredBest, publish: async (r) => { published.push(r) } }),
    })
    for (let i = 0; i < 3; i++) { share.poll(); await vi.advanceTimersByTimeAsync(150) }
    expect(published.map((p) => p.score)).toEqual([20, 30, 40])
    expect(fetchStoredBest).toHaveBeenCalledTimes(1)
  })

  it('signed out: records the best on this device, sends nothing, and shares it after sign-in', async () => {
    const h = harness('desc', { signedIn: false })
    h.show({ score: 640 }); h.share.poll(); await h.settle()
    expect(h.published).toEqual([])
    expect(h.share.best()).toEqual({ score: 640 })
    expect(JSON.parse(h.store.data.get('best')!)).toEqual({ score: 640 })
    expect(h.states.at(-1)).toEqual({ kind: 'signed-out', score: 640 })

    h.signIn(true)
    await h.share.reconcile()
    expect(h.published).toEqual([{ score: 640 }])
    await h.share.reconcile() // already shared: no duplicate
    expect(h.published).toHaveLength(1)
  })

  it('remembers the best across reloads so an old score is not republished as new', async () => {
    const first = harness('desc', { stored: 640 })
    first.show({ score: 640 }); first.share.poll(); await first.settle()
    expect(first.published).toEqual([])

    const reloaded = harness('desc', { stored: 640, storeData: { best: first.store.data.get('best')! } })
    reloaded.show({ score: 640 }); reloaded.share.poll(); await reloaded.settle()
    reloaded.show({ score: 600 }); reloaded.share.poll(); await reloaded.settle()
    expect(reloaded.published).toEqual([])
    expect(reloaded.session).not.toHaveBeenCalled()
  })

  it('never contacts the session while there is no score or no new best', async () => {
    const h = harness('desc')
    h.share.poll(); await h.settle()
    h.show(null); h.share.poll(); await h.settle()
    expect(h.session).not.toHaveBeenCalled()
    await h.share.flush()
    expect(h.session).not.toHaveBeenCalled()
  })

  it('a failed publish keeps the best pending and retries without duplicating it', async () => {
    const store = memoryStore()
    let failures = 1
    const published: number[] = []
    const share = createAutoShare({
      direction: 'desc', read: () => ({ score: 77 }), store, storeKey: 'k',
      session: async () => ({
        user: 'u', fetchStoredBest: async () => null,
        publish: async (r) => { if (failures-- > 0) throw new Error('offline'); published.push(r.score) },
      }),
    })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    share.poll()
    await vi.advanceTimersByTimeAsync(DEFAULT_SETTLE_MS + 10)
    expect(published).toEqual([])
    await vi.advanceTimersByTimeAsync(30_100) // retry
    expect(published).toEqual([77])
    await vi.advanceTimersByTimeAsync(120_000)
    expect(published).toEqual([77])
  })

  it('flush publishes immediately (tab hidden) without waiting for the settle timer', async () => {
    const h = harness('desc')
    h.show({ score: 42 }); h.share.poll()
    await h.share.flush()
    expect(h.published).toEqual([{ score: 42 }])
    await h.settle()
    expect(h.published).toHaveLength(1)
  })

  it('emits waiting with the live score on poll, and never emits waiting on reconcile', async () => {
    const h = harness('desc', { signedIn: false })
    h.show({ score: 120 }); h.share.poll()
    expect(h.states.at(-1)).toEqual({ kind: 'waiting', score: 120 })
    await h.settle()
    expect(h.states.at(-1)).toEqual({ kind: 'signed-out', score: 120 })

    h.states.length = 0
    h.signIn(true)
    await h.share.reconcile()
    expect(h.states.some((s) => s.kind === 'waiting')).toBe(false)
    expect(h.states.at(-1)).toEqual({ kind: 'shared', score: 120 })
  })

  it('tolerates storage that throws', async () => {
    const share = createAutoShare({
      direction: 'desc', read: () => ({ score: 5 }),
      store: { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('quota') } },
      storeKey: 'k', session: async () => null,
    })
    expect(() => share.poll()).not.toThrow()
    expect(share.best()).toEqual({ score: 5 })
  })
})
