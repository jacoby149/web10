import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Web10Client } from '../../shared/web10-sdk.ts'
import { course } from '../math/src/program.ts'
import { reconcile, RESULTS } from './cloud.ts'
import { sheetId, type SheetRef } from './course.ts'
import { indexOn, pathOf, planFor, upcoming } from './plan.ts'
import { addToLog, readEntry, readLog, type Entry } from './record.ts'
import { plannedPace, project, skills, streak } from './stats.ts'
import { addStudent, everyone, removeStudent, setAccount, students } from './students.ts'

let n = 0
const START = Date.parse('2026-12-01T10:00:00Z')
const at = (day = 0) => new Date(START + day * 86_400_000 + n++ * 1000).toISOString()
const did = (sheet: string, right = 1, minutes = 0.5, more: object = {}): Entry =>
  readEntry({ id: `e${n}`, kind: 'result', subject: 'math', sheet, at: at(), right: right * 20, total: 20, ms: minutes * 60_000, ...more })!
const put = (sheet: string): Entry => ({ id: `p${n}`, kind: 'place', subject: 'math', sheet, at: at() })
const plan = (...log: Entry[]) => { const p = planFor(course, 'math', log); return [p.now && sheetId(p.now), p.why] }
const easy = did('M2.1-01'), slow = (sheet: string) => did(sheet, 1, 60)

describe('what comes next', () => {
  it('starts by finding a level', () => expect(plan()).toEqual([null, 'new']))
  it('moves on when a sheet was easy', () => expect(plan(put('M2.1-01'), did('M2.1-01'))).toEqual(['M2.1-02', 'next']))
  it('repeats a shaky or slow sheet', () => {
    expect(plan(put('M2.1-01'), did('M2.1-01', 0.5))).toEqual(['M2.1-01', 'again'])
    expect(plan(put('M2.1-01'), slow('M2.1-01'))).toEqual(['M2.1-01', 'again'])
  })
  it('steps back to easier work after three hard tries', () => {
    expect(plan(put('M2.3-02'), did('M2.3-02', 0.5), did('M2.3-02', 0.5), did('M2.3-02', 0.5))).toEqual(['M2.2-01', 'easier'])
  })
  it('does a middling sheet once more, then leaves it', () => {
    const middling = () => did('M2.1-01', 0.85)
    expect(plan(put('M2.1-01'), middling())).toEqual(['M2.1-01', 'again'])
    expect(plan(put('M2.1-01'), middling(), middling())).toEqual(['M2.1-02', 'next'])
  })
  it('trusts accuracy on paper when no time was given', () => expect(plan(put('M2.1-01'), did('M2.1-01', 0.95, 0))[0]).toBe('M2.1-02'))
  it('ignores extra practice somewhere else', () => expect(plan(put('M2.1-01'), did('M4.1-01'))).toEqual(['M2.1-01', 'chosen']))
  it('follows someone who carries on to the next sheet anyway', () => expect(plan(put('M2.1-01'), did('M2.1-01', 0.5), did('M2.1-02'))).toEqual(['M2.1-03', 'next']))
  it('keeps subjects apart', () => expect(plan(put('M2.1-01'), { ...easy, subject: 'reading' })[0]).toBe('M2.1-01'))

  it('reviews weak sets after a failed unit test, then offers it again', () => {
    const failed = [put('M4.T'), did('M4.T', 0.6, 1, { missed: ['M4.3'] })]
    const review = upcoming(course, 'math', failed, 6).map(sheetId)
    expect(review).toHaveLength(2)
    expect(review.every((s) => s.startsWith('M4.3-'))).toBe(true)
    expect(plan(...failed, ...review.map((s) => did(s)))).toEqual(['M4.T', 'retest'])
    expect(plan(...failed, ...review.map((s) => did(s)), did('M4.T'))[0]).toBe('M5.1-01')
  })

  it('offers a harder test after a perfect one, and an easier one when the first questions were missed', () => {
    expect(plan(did('M.A1', 1, 1, { missed: [] }))).toEqual(['M.A2', 'test'])
    const first = course.units.find((u) => u.id === 'M5')!.sets.slice(0, 2).map((s) => s.code)
    expect(plan(did('M.A4', 0.1, 1, { missed: first }))).toEqual(['M.A3', 'test'])
    // Never back and forth between the same two.
    expect(plan(did('M.A3', 1, 1, { missed: [] }), did('M.A4', 0.1, 1, { missed: first }))[1]).toBe('placed')
  })

  it('reaches the end from the first sheet without getting stuck', () => {
    const log = [put('M1.1-01')]
    const path = pathOf(course)
    let ref: SheetRef | null = path[0]!
    for (const expected of path) { expect(sheetId(ref!)).toBe(sheetId(expected)); ref = course.nextSheet(ref!) }
    log.push(did(sheetId(path.at(-1)!)))
    expect(planFor(course, 'math', [put(sheetId(path.at(-1)!)), log[1]!])).toMatchObject({ now: null, finished: true })
  })
})

describe('looking ahead', () => {
  const now = new Date(START + 12 * 86_400_000)
  it('uses the daily plan until there is enough work to measure', () => {
    const p = project(course, 'math', [put('M2.1-01')], 2, now)!
    expect(p.measured).toBe(false)
    expect(p.pace).toBeCloseTo(plannedPace(2))
    expect(p.milestones[0]!.unit).toBe('M2')
  })
  it('then uses how far the student really moved, not how many sheets they did', () => {
    const path = pathOf(course)
    const from = indexOn(path, course.parseSheet('M2.1-01')!)
    const log: Entry[] = [put('M2.1-01')]
    for (let i = 0; i < 12; i++) {
      const sheet = sheetId(path[from + i]!)
      log.push({ ...did(sheet, 0.5), at: at(i) }, { ...did(sheet), at: at(i) })
    }
    const p = project(course, 'math', log, 6, now)!
    expect(p.measured).toBe(true)
    expect(p.at - from).toBe(12)
    expect(p.pace).toBeGreaterThan(0.85)
    expect(p.pace).toBeLessThan(1.1)
    expect(project(course, 'math', log, 6, now, now.toISOString())!.measured).toBe(false)
    expect(skills(course, 'math', log).sticky[0]!.tries).toBe(2)
  })
  it('counts days in a row, and today is not over yet', () => {
    const on = (day: number) => ({ ...did('M2.1-01'), at: new Date(now.getTime() - day * 86_400_000).toISOString() })
    expect(streak([on(1), on(2), on(4)], now)).toBe(2)
    expect(streak([on(0), on(1)], now)).toBe(2)
    expect(streak([on(2)], now)).toBe(0)
  })
})

/** Each device has its own storage; the node is shared. */
class Node {
  groups = new Map<string, string>()
  docs: Array<{ doc_id: string; author_key: string; service: string; gid: string; body: unknown }> = []
  creates = 0
  failAfter = Infinity
  client(user: string): Web10Client {
    const own = (gid: string) => { if (this.groups.get(gid) !== user) throw Object.assign(new Error('no'), { status: 403 }) }
    return {
      getMyGroups: async () => [...this.groups].filter(([, o]) => o === user).map(([group_id]) => ({ group_id })),
      createGroup: async (name: string) => { this.groups.set(`node/groups/users/${user}/${name}`, user) },
      deleteGroup: async (gid: string) => { own(gid); this.groups.delete(gid) },
      create: async (service: string, body: unknown, { groups: [gid] }: { groups: string[] }) => {
        own(gid!)
        if (this.creates++ >= this.failAfter) throw new Error('offline')
        const doc = { doc_id: `d${this.creates}`, author_key: user, service, gid: gid!, body: structuredClone(body) }
        this.docs.unshift(doc)
        return doc
      },
      read: async (service: string, { groups: [gid], limit = 50, offset = 0 }: { groups: string[]; limit?: number; offset?: number }) => { own(gid!); return this.docs.filter((d) => d.service === service && d.gid === gid).slice(offset, offset + limit) },
      update: async (id: string, body: unknown) => { this.docs.find((d) => d.doc_id === id)!.body = structuredClone(body) },
      delete: async (id: string) => { this.docs = this.docs.filter((d) => d.doc_id !== id) },
    } as unknown as Web10Client
  }
}
function device() {
  const kept = new Map<string, string>()
  return { get length() { return kept.size }, key: (i: number) => [...kept.keys()][i] ?? null, getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) }, removeItem: (k: string) => { kept.delete(k) } }
}
const ada = { username: 'ada', provider: 'node' }
const use = (storage: ReturnType<typeof device>, who = 'node/ada') => { vi.stubGlobal('localStorage', storage); setAccount(who) }

describe('saving on web10', () => {
  let node: Node
  beforeEach(() => { node = new Node() })

  it('carries students and results to another device and back', async () => {
    const [a, b] = [device(), device()]
    use(a)
    const ana = addStudent('Ana')
    addToLog(ana.id, [put('M2.1-01'), ...Array.from({ length: 230 }, () => did('M2.1-01'))])
    await reconcile(node.client('ada'), ada)
    use(b)
    await reconcile(node.client('ada'), ada)
    expect(students().map((s) => s.name)).toEqual(['Ana'])
    expect(readLog(ana.id)).toHaveLength(231)
    addToLog(ana.id, [did('M2.1-02')])
    await reconcile(node.client('ada'), ada)
    use(a)
    await reconcile(node.client('ada'), ada)
    expect(readLog(ana.id)).toHaveLength(232)
    const before = node.creates
    await reconcile(node.client('ada'), ada)
    expect(node.creates).toBe(before)
  })

  it('picks up where it stopped when the connection drops', async () => {
    use(device())
    const ana = addStudent('Ana')
    addToLog(ana.id, [did('M2.1-01'), did('M2.1-02'), did('M2.1-03')])
    node.failAfter = 2
    await expect(reconcile(node.client('ada'), ada)).rejects.toThrow('offline')
    node.failAfter = Infinity
    await reconcile(node.client('ada'), ada)
    expect(node.docs.filter((d) => d.service === RESULTS)).toHaveLength(3)
  })

  it('never shows or sends one account’s students to another', async () => {
    const shared = device()
    use(shared)
    addStudent('Ana')
    await reconcile(node.client('ada'), ada)
    use(shared, 'node/bob')
    await reconcile(node.client('bob'), { username: 'bob', provider: 'node' })
    expect(students()).toEqual([])
    expect([...node.groups.values()]).toEqual(['ada'])
  })

  it('ignores records written by anyone else, and records that make no sense', async () => {
    const a = device()
    use(a)
    const ana = addStudent('Ana')
    await reconcile(node.client('ada'), ada)
    const gid = [...node.groups.keys()][0]!
    node.docs.unshift({ doc_id: 'x', author_key: 'mallory', service: RESULTS, gid, body: did('M2.1-01') }, { doc_id: 'y', author_key: 'ada', service: RESULTS, gid, body: { kind: 'result', right: 90, total: 3 } })
    await reconcile(node.client('ada'), ada)
    expect(readLog(ana.id)).toEqual([])
  })

  it('does not bring back a student another device is erasing', async () => {
    use(device())
    addStudent('Ana')
    await reconcile(node.client('ada'), ada)
    node.docs = []
    await reconcile(node.client('ada'), ada)
    expect(node.docs).toEqual([])
  })

  it('erases a student everywhere, even when another device still has them', async () => {
    const [a, b] = [device(), device()]
    use(a)
    const ana = addStudent('Ana')
    addToLog(ana.id, [did('M2.1-01')])
    await reconcile(node.client('ada'), ada)
    use(b)
    await reconcile(node.client('ada'), ada)
    localStorage.setItem('web10-learning:deleting', JSON.stringify([`node/ada|${ana.id}`]))
    removeStudent(ana.id)
    await reconcile(node.client('ada'), ada)
    expect(node.docs).toEqual([])
    use(a)
    await reconcile(node.client('ada'), ada)
    expect(everyone()).toEqual([])
    expect(node.groups.size).toBe(0)
  })
})
