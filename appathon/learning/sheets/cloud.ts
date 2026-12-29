/**
 * Saves students on the grown-up's own web10. Each student has a private group holding one
 * card (name and daily amount) and one document per record entry. Entries are only added.
 *
 * Nothing is loaded or sent until a grown-up asks for it once on this device. The browser's
 * copy stays the one the app works from, so everything still works offline.
 */

import { loadWeb10Sdk, readWeb10User, requestWeb10Access, web10Origins, type Web10Client, type Web10Sdk, type Web10User } from '../../shared/web10-sdk.ts'
import { addToLog, readEntry, readLog, type Entry } from './record.ts'
import { activeAccount, everyone, putStudent, readStudent, removeStudent, setAccount, students, type Student } from './students.ts'

export const STUDENTS = 'web10_learning_students'
export const RESULTS = 'web10_learning_results'
const TAG = 'web10-learning'
const OPS = ['readAll', 'create', 'updateOwn', 'deleteOwn']
const PERMISSIONS = { [STUDENTS]: OPS, [RESULTS]: OPS }
const OWNER = { name: 'owner', permissions: { ...PERMISSIONS, group: ['manageRoles', 'assignRoles', 'revokeRoles', 'deleteGroup'] } }
const PAGE = 100
const GOING = 'web10-learning:deleting'
const PUSHED = 'web10-learning:pushed:'

export type CloudStatus =
  | { kind: 'off' }
  | { kind: 'saving' }
  | { kind: 'saved'; name: string }
  | { kind: 'signin' }
  | { kind: 'offline' }

const log = (...args: unknown[]) => console.log('[learning]', ...args)

const readList = (key: string): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []
  } catch { return [] }
}
const writeList = (key: string, list: string[]) => (list.length ? localStorage.setItem(key, JSON.stringify(list)) : localStorage.removeItem(key))

const accountOf = (me: Web10User) => `${me.provider}/${me.username}`
const nameOf = (account: string) => account.slice(account.lastIndexOf('/') + 1)
const groupOf = (me: Web10User, id: string) => `${me.provider}/groups/users/${me.username}/${TAG}-${id}`

type Doc = { doc_id: string; author_key?: string; body: unknown }

/** One full pass: fetch what other devices did, then send what this one did. */
export async function reconcile(client: Web10Client, me: Web10User): Promise<void> {
  const account = accountOf(me)
  const prefix = groupOf(me, '')
  const mine = (docs: Doc[]) => docs.filter((d) => d.author_key === undefined || d.author_key === me.username)
  const read = async (service: string, gid: string, offset = 0): Promise<Doc[]> =>
    client.read(service, { groups: [gid], limit: PAGE, order: 'desc', ...(offset ? { offset } : {}) } as Parameters<Web10Client['read']>[1])

  for (const s of everyone()) if (!s.account) putStudent({ ...s, account })
  const remote = new Set((await client.getMyGroups({ tags: [TAG] })).map((g) => g.group_id).filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length)))

  for (const entry of readList(GOING)) {
    const [owner, id] = entry.split('|') as [string, string]
    if (owner !== account) continue
    if (remote.has(id)) {
      const gid = groupOf(me, id)
      for (const service of [STUDENTS, RESULTS]) {
        for (let docs = mine(await read(service, gid)); docs.length; docs = mine(await read(service, gid))) for (const doc of docs) await client.delete(doc.doc_id)
      }
      await client.deleteGroup(gid)
      remote.delete(id)
      log('erased a student from web10')
    }
    writeList(GOING, readList(GOING).filter((e) => e !== entry))
  }

  // Saved before but gone now: removed on another device.
  for (const s of everyone()) if (s.account === account && s.saved && !remote.has(s.id)) removeStudent(s.id)

  const cards = new Map<string, { doc: string; at: number }>()
  for (const id of remote) {
    const gid = groupOf(me, id)
    const doc = mine(await read(STUDENTS, gid))[0]
    const theirs = readStudent(doc?.body)
    const ours = everyone().find((s) => s.id === id)
    if (doc && theirs?.id === id) {
      cards.set(id, { doc: doc.doc_id, at: theirs.at })
      if (!ours || theirs.at > ours.at) putStudent({ ...theirs, account, saved: true })
    } else if (!ours) continue

    const pushed = new Set(readList(PUSHED + id))
    const found: Entry[] = []
    for (let offset = 0; ; offset += PAGE) {
      const docs = await read(RESULTS, gid, offset)
      const entries = mine(docs).map((d) => readEntry(d.body)).filter((e): e is Entry => e !== null)
      found.push(...entries)
      // Newest first, so a page of nothing new means the rest is here already.
      if (docs.length < PAGE || entries.every((e) => pushed.has(e.id))) break
    }
    // Remembered only once every page is in, so a dropped connection cannot leave a gap.
    if (found.length && addToLog(id, found)) writeList(PUSHED + id, [...new Set([...pushed, ...found.map((e) => e.id)])])
  }

  for (const s of everyone().filter((s) => s.account === account)) {
    const gid = groupOf(me, s.id)
    // The card goes first when a student is erased, so another device is in the middle of that.
    if (s.saved && remote.has(s.id) && !cards.has(s.id)) continue
    if (!remote.has(s.id)) {
      await client.createGroup(`${TAG}-${s.id}`, 'invite', [OWNER], [{ member_key: me.username, role: 'owner' }],
        { discoverable: false, tags: [TAG], membership_visibility: 'hidden' })
    }
    const card = cards.get(s.id)
    const body = { v: 1, id: s.id, name: s.name, daily: s.daily, since: s.since, at: s.at }
    if (!card) await client.create(STUDENTS, body, { groups: [gid] })
    else if (s.at > card.at) await client.update(card.doc, body)
    if (!s.saved) putStudent({ ...s, saved: true })
    const pushed = readList(PUSHED + s.id)
    const known = new Set(pushed)
    for (const entry of readLog(s.id)) {
      if (known.has(entry.id)) continue
      await client.create(RESULTS, { v: 1, ...entry }, { groups: [gid] })
      pushed.push(entry.id)
      writeList(PUSHED + s.id, pushed)
    }
  }
}

let sdk: Web10Sdk | null = null
let client: Web10Client | null = null
let status: CloudStatus = { kind: 'off' }
let chain: Promise<void> = Promise.resolve()
const listeners = new Set<() => void>()

export const cloudStatus = () => status
export const onCloud = (listener: () => void) => { listeners.add(listener) }
function set(next: CloudStatus): void {
  status = next
  listeners.forEach((listener) => listener())
}

async function ready(): Promise<{ sdk: Web10Sdk; client: Web10Client }> {
  sdk ??= await loadWeb10Sdk()
  client ??= sdk.createV3Client({ apiOrigin: web10Origins().api })
  return { sdk, client }
}

async function pass(): Promise<void> {
  if (!activeAccount()) return
  set({ kind: 'saving' })
  try {
    const { sdk, client } = await ready()
    const me = readWeb10User(sdk, client)
    // Someone else signed in on this device is not this family.
    if (!me || accountOf(me) !== activeAccount()) return set({ kind: 'signin' })
    await reconcile(client, me).catch((error) => {
      // A student erased elsewhere partway through looks like a refusal; a second look settles it.
      if (![403, 404].includes(Number((error as { status?: unknown })?.status))) throw error
      return reconcile(client, me)
    })
    set({ kind: 'saved', name: me.username })
  } catch (error) {
    console.warn('[learning] could not save to web10', error)
    const code = Number((error as { status?: unknown })?.status)
    set({ kind: code === 401 || code === 403 ? 'signin' : 'offline' })
  }
}

/** Safe to call after anything changes. Does nothing until a grown-up has signed in here. */
export const sync = (): Promise<void> => (chain = chain.then(pass, pass))

/** Call from a click: it opens the web10 window. Returns what went wrong, if anything. */
export async function connect(): Promise<string | null> {
  try {
    const { sdk, client } = await ready()
    await requestWeb10Access(sdk, client, web10Origins().auth, PERMISSIONS)
    const me = readWeb10User(sdk, client)
    if (!me) return 'Sign-in did not finish. Try again.'
    const wanted = await Promise.all([STUDENTS, RESULTS].map((service) => client.verifyAccess({ services: [service], operations: ['create', 'readAll'] })))
    if (!wanted.every(({ status }) => status === 'ok')) return 'web10 needs your approval before it can save.'
    setAccount(accountOf(me))
    await sync()
    return status.kind === 'saved' ? null : 'Signed in, but saving did not work yet. It will try again.'
  } catch (error) {
    console.warn('[learning] could not connect', error)
    return error instanceof Error ? error.message : 'Could not reach web10.'
  }
}

/** Stops saving here and hides that account's students on this device. Their saved copies stay. */
export function disconnect(): void {
  setAccount(null)
  set({ kind: 'off' })
}

/** Erases a student here, and from web10 as soon as it can be reached. */
export function eraseStudent(student: Student): Promise<void> {
  if (student.account) writeList(GOING, [...readList(GOING), `${student.account}|${student.id}`])
  removeStudent(student.id)
  return sync()
}

/** Starts fetching the sign-in code so the window opens straight from the click. */
export const warmUp = () => { void ready().catch(() => undefined) }

export function startCloud(): void {
  if (!activeAccount()) return
  void sync()
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void sync() })
  window.addEventListener('online', () => void sync())
}

export const accountName = () => { const account = activeAccount(); return account ? nameOf(account) : null }
export const unsaved = () => students().some((s) => !s.saved)
