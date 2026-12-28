/** Auto-share a new personal best to the web10 leaderboard (pure logic).
 *
 * The leaderboard dialog used to have a "Save score" button. Now every score
 * game calls `poll()` on a slow timer: it records a new personal best on this
 * device (works signed out), waits for the score to settle so a game still
 * climbing mid-run does not publish every line or brick, and only then asks
 * for a signed-in, approved web10 session. A score is written only when it
 * beats the player's best already on the board — never once per frame, and
 * never twice for the same number.
 *
 * Everything with side effects (storage, the web10 session, timers) is
 * injected so both directions (`desc` points, `asc` seconds) are unit-tested.
 */

export interface GameReading {
  score: number
  mode?: string
}

export type Direction = 'desc' | 'asc'

/** Strictly better than `best` for this game's direction. No best yet = better. */
export function isNewBest(score: number, best: number | null | undefined, direction: Direction): boolean {
  if (!Number.isFinite(score)) return false
  if (best === null || best === undefined || !Number.isFinite(best)) return true
  return direction === 'asc' ? score < best : score > best
}

export interface ShareSession {
  /** Identity of the signed-in player; a change invalidates the cached board best. */
  user: string
  /** The player's best already on the board (null = none yet). */
  fetchStoredBest(): Promise<number | null>
  publish(reading: GameReading): Promise<void>
}

export type ShareState =
  | { kind: 'idle' }
  | { kind: 'waiting'; score: number }
  | { kind: 'signed-out'; score: number }
  | { kind: 'publishing'; score: number }
  | { kind: 'shared'; score: number }
  | { kind: 'not-better'; score: number }
  | { kind: 'error'; score: number }

export interface AutoShareDeps {
  direction: Direction
  read: () => GameReading | null
  store: Pick<Storage, 'getItem' | 'setItem'>
  storeKey: string
  /** Resolves null when signed out or not approved. Must not touch the network when unlinked. */
  session: () => Promise<ShareSession | null>
  /** How long a new best must hold still before it is published. */
  settleMs?: number
  onState?: (state: ShareState) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export interface AutoShare {
  /** Look at the live score; cheap, safe to call every second or two. */
  poll(): void
  /** Publish the pending best now (tab hidden, dialog opened, sign-in finished). */
  flush(): Promise<void>
  /** Re-check the recorded best against the board — e.g. right after signing in. */
  reconcile(): Promise<void>
  best(): GameReading | null
}

export const DEFAULT_SETTLE_MS = 6000
const RETRY_MS = 30_000
const MAX_RETRIES = 3

function readBest(store: AutoShareDeps['store'], key: string): GameReading | null {
  try {
    const raw = store.getItem(key)
    const parsed = raw ? JSON.parse(raw) as { score?: unknown; mode?: unknown } : null
    if (!parsed || typeof parsed.score !== 'number' || !Number.isFinite(parsed.score)) return null
    return { score: parsed.score, ...(typeof parsed.mode === 'string' && parsed.mode ? { mode: parsed.mode } : {}) }
  } catch {
    return null
  }
}

export function createAutoShare(deps: AutoShareDeps): AutoShare {
  const settleMs = deps.settleMs ?? DEFAULT_SETTLE_MS
  const setTimer = deps.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>))
  const emit = (state: ShareState): void => deps.onState?.(state)

  let best = readBest(deps.store, deps.storeKey)
  /** Best that has not yet been compared with the board. */
  let pending: GameReading | null = null
  /** Best known to be on the board; avoids a read per publish. */
  let onBoard: number | null | undefined
  let boardUser: string | null = null
  let timer: unknown = null
  let inflight: Promise<void> | null = null
  let rerun = false
  let retries = 0

  function remember(reading: GameReading): void {
    best = reading
    try { deps.store.setItem(deps.storeKey, JSON.stringify(reading)) } catch { /* storage unavailable: still shares this session */ }
  }

  function arm(score: number): void {
    if (timer !== null) clearTimer(timer)
    timer = setTimer(() => { timer = null; void flush() }, settleMs)
    emit({ kind: 'waiting', score })
  }

  function poll(): void {
    const reading = deps.read()
    if (!reading || !isNewBest(reading.score, best?.score, deps.direction)) return
    remember(reading)
    pending = reading
    retries = 0
    arm(reading.score)
  }

  async function run(): Promise<void> {
    if (!pending) return
    const candidate = pending
    const session = await deps.session()
    if (!session) { emit({ kind: 'signed-out', score: candidate.score }); return } // stays pending
    try {
      if (boardUser !== session.user) { boardUser = session.user; onBoard = undefined }
      if (onBoard === undefined) onBoard = await session.fetchStoredBest()
      if (onBoard !== null && isNewBest(onBoard, best?.score, deps.direction)) {
        remember({ score: onBoard, ...(candidate.mode ? { mode: candidate.mode } : {}) })
      }
      if (!isNewBest(candidate.score, onBoard, deps.direction)) {
        if (pending === candidate) pending = null
        emit({ kind: 'not-better', score: candidate.score })
        return
      }
      emit({ kind: 'publishing', score: candidate.score })
      await session.publish(candidate)
      onBoard = candidate.score
      if (pending === candidate) pending = null
      emit({ kind: 'shared', score: candidate.score })
    } catch (error) {
      console.warn('[auto-share] publish failed', error)
      onBoard = undefined // re-read the board before the next attempt
      emit({ kind: 'error', score: candidate.score }) // stays pending
      if (retries++ < MAX_RETRIES && timer === null) timer = setTimer(() => { timer = null; void flush() }, RETRY_MS)
    }
  }

  function flush(): Promise<void> {
    if (timer !== null) { clearTimer(timer); timer = null }
    if (inflight) { rerun = true; return inflight }
    inflight = run().finally(() => {
      inflight = null
      if (rerun) { rerun = false; void flush() }
    })
    return inflight
  }

  return {
    poll,
    flush,
    async reconcile() {
      if (best) pending ??= best
      await flush()
    },
    best: () => best,
  }
}
