import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Web10Client } from '../../shared/web10-sdk.ts'
import { course } from '../math/src/program.ts'
import { reconcile, RESULTS } from './cloud.ts'
import { sheetId } from './course.ts'
import { CHECKS, examine, startDay, type Sheet } from './heuristics.ts'
import { EASIER, indexOn, NO_REPEATS, pathOf, planFor, upcoming } from './plan.ts'
import { addToLog, readEntry, readLog, type Entry } from './record.ts'
import { plannedPace, project, skills, streak } from './stats.ts'
import { addStudent, everyone, removeStudent, setAccount, students } from './students.ts'

let n = 0
const START = new Date(2026, 11, 1, 10).getTime()
const DAY = 86_400_000
const at = (day = 0) => new Date(START + day * DAY + n++ * 1000).toISOString()
const did = (sheet: string, right = 1, minutes = 0.5, more: object = {}, day = 0): Entry =>
  readEntry({ id: `e${n}`, kind: 'result', subject: 'math', sheet, at: at(day), right: right * 20, total: 20, ms: minutes * 60_000, ...more })!
const put = (sheet: string, day = 0): Entry => ({ id: `p${n}`, kind: 'place', subject: 'math', sheet, at: at(day) })
const pace = (daily: number, weeks: number, day = 0): Entry => ({ id: `w${n}`, kind: 'pace', subject: 'math', daily, weeks, at: at(day) })
const on = (day: number) => new Date(START + day * DAY + 3_600_000)
/** Small packets keep these readable. */
const TWO: Entry = { id: 'two', kind: 'pace', subject: 'math', daily: 2, weeks: 1, at: new Date(START - DAY).toISOString() }
const plan = (log: Entry[], day = 0) => planFor(course, 'math', [TWO, ...log], on(day))
const now = (log: Entry[], day = 0) => { const p = plan(log, day); return p.now && sheetId(p.now) }
const list = (log: Entry[], day = 0) => plan(log, day).items.map((i) => `${sheetId(i.ref)}${i.repeat ? '*' : ''}`)
const name = (i: number, set = 'M2.1') => `${set}-${String(i).padStart(2, '0')}`
/** M2.1 has eight sheets, so a ten-sheet week also reaches two of M2.2. */
const week = [...Array.from({ length: 8 }, (_, i) => name(i + 1)), name(1, 'M2.2'), name(2, 'M2.2')]
const slip = (sheet: string, day = 0) => did(sheet, 0.5, 0.5, {}, day)

describe('a plan for the week', () => {
  it('starts by finding a level', () => expect(plan([])).toMatchObject({ now: null, finished: false, items: [] }))
  it('is five double-sided sheets a day, five days a week, until someone changes it', () => {
    expect(planFor(course, 'math', [put('M2.1-01')], on(0)).items).toHaveLength(25)
    expect(list([put('M2.1-01')])).toEqual(week)
  })

  it('does not change while it runs, however a sheet goes', () => {
    const log = [put('M2.1-01'), slip(name(1)), slip(name(2)), slip(name(3))]
    expect(list(log)).toEqual(week)
    expect(now(log)).toBe('M2.1-04')
    expect(plan(log).review).toBeNull()
  })

  it('goes back to the day it got shaky and repeats everything after it, perfect days too', () => {
    // Day three is sheets five and six.
    const log = [put('M2.1-01'), ...week.map((s, i) => (i === 4 || i === 5 ? slip(s) : did(s)))]
    expect(plan(log).review).toMatchObject({ done: 10, of: 10, suggested: 3, chosen: null })
    expect(list(log)).toEqual([...week.slice(4).map((s) => `${s}*`), ...[3, 4, 5, 6].map((i) => name(i, 'M2.2'))])
  })

  it('has only new work after a good week', () => {
    const log = [put('M2.1-01'), ...week.map((s) => did(s))]
    expect(plan(log).review).toMatchObject({ findings: [], suggested: NO_REPEATS })
    expect(list(log)).toEqual([3, 4, 5, 6, 7, 8, 9, 10].map((i) => name(i, 'M2.2')).concat(name(1, 'M2.3'), name(2, 'M2.3')))
  })

  it('lets a grown-up choose another day, no repeats or easier work, and change their mind', () => {
    const choose = (start: number): Entry => ({ id: `c${n}`, kind: 'choose', subject: 'math', start, at: at() })
    const log = [put('M2.1-01'), ...week.map((s, i) => (i === 4 ? slip(s) : did(s)))]
    expect(plan(log).review!.suggested).toBe(3)
    expect(list([...log, choose(5)]).slice(0, 3)).toEqual(['M2.2-01*', 'M2.2-02*', 'M2.2-03'])
    expect(list([...log, choose(NO_REPEATS)])[0]).toBe('M2.2-03')
    expect(list([...log, choose(EASIER)])[0]).toBe('M2.1-01')
    expect(plan([...log, choose(5)]).review).toMatchObject({ suggested: 3, chosen: 5 })
    expect(list([...log, choose(NO_REPEATS), choose(3)])).toEqual(list(log))
    // Moving the student is a fresh start, with nothing left to disagree with.
    expect(now([...log, put('M3.1-01'), choose(3)])).toBe('M3.1-01')
    expect(readEntry({ ...choose(3), start: 1.5 })).toBeNull()
  })

  it('ends after a week even if sheets are left, and carries them over', () => {
    const log = [put('M2.1-01'), did(name(1)), slip(name(2)), did(name(3)), did(name(4))]
    expect(list(log, 6)).toEqual(week)
    expect(plan(log, 7).review).toMatchObject({ done: 4, of: 10 })
    // Day one was very hard, so its sheets and day two's come back before the ones not reached.
    expect(list(log, 7).slice(0, 5)).toEqual(['M2.1-01*', 'M2.1-02*', 'M2.1-03*', 'M2.1-04*', 'M2.1-05'])
    // The next week waits for the student, so a holiday does not use it up.
    expect(plan(log, 40)).toMatchObject({ began: null, ends: null })
    expect(list(log, 40)).toEqual(list(log, 7))
  })

  it('can run for two weeks', () => {
    const log = [pace(2, 2), put('M2.1-01'), did(name(1))]
    expect(plan(log).items).toHaveLength(20)
    expect(now(log, 13)).toBe('M2.1-02')
    expect(plan(log, 13).review).toBeNull()
    expect(plan(log, 14).review).not.toBeNull()
  })

  it('keeps a running plan when the amount changes, and uses it next time', () => {
    const log = [put('M2.1-01'), did(name(1)), pace(4, 1)]
    expect(list(log)).toEqual(week)
    expect(plan(log).nextPace).toEqual({ daily: 4, weeks: 1 })
    expect(plan(log, 7).items).toHaveLength(20)
    // Nobody has started this one, so it can still change.
    expect(plan([put('M2.1-01'), pace(1, 1)]).items).toHaveLength(5)
  })

  it('steps back to easier work when a repeat is still hard', () => {
    const first = [put('M2.2-01'), ...Array.from({ length: 10 }, (_, i) => slip(name(i + 1, 'M2.2')))]
    expect(list(first).every((s) => s.endsWith('*'))).toBe(true)
    const second = [...first, ...Array.from({ length: 10 }, (_, i) => slip(name(i + 1, 'M2.2'), 1))]
    expect(plan(second, 1).review!.suggested).toBe(EASIER)
    expect(list(second, 1)[0]).toBe('M2.1-01')
  })

  it('records extra practice without changing the plan', () => {
    const log = [put('M2.1-01'), did('M4.1-01'), { ...did(name(1)), subject: 'reading' }]
    expect(plan(log)).toMatchObject({ began: null })
    expect(now(log)).toBe('M2.1-01')
  })

  it('closes on a unit test, then reviews the weak sets before trying it again', () => {
    const failed = [put('M4.T'), did('M4.T', 0.6, 1, { missed: ['M4.3'] })]
    const p = plan(failed)
    expect(p.review).toMatchObject({ failed: 'M4', missed: ['M4.3'], suggested: null })
    expect(p.items.map((i) => i.ref.set)).toEqual(['M4.3', 'M4.3', 'M4.T'])
    const again = p.items.slice(0, 2).map((i) => did(sheetId(i.ref)))
    expect(now([...failed, ...again])).toBe('M4.T')
    expect(now([...failed, ...again, did('M4.T')])).toBe('M5.1-01')
  })

  it('prints the whole plan, or just today without a test in the stack', () => {
    const p = plan([put('M2.1-01'), did(name(1))])
    expect(upcoming(p, 2, course).map(sheetId)).toEqual(['M2.1-02', 'M2.1-03'])
    expect(upcoming(p, 9, course)).toHaveLength(9)
  })

  it('offers a harder test after a perfect one, and an easier one when the first questions were missed', () => {
    expect(now([did('M.A1', 1, 1, { missed: [] })])).toBe('M.A2')
    const first = course.units.find((u) => u.id === 'M5')!.sets.slice(0, 2).map((s) => s.code)
    expect(now([did('M.A4', 0.1, 1, { missed: first })])).toBe('M.A3')
    // Never back and forth between the same two.
    expect(plan([did('M.A3', 1, 1, { missed: [] }), did('M.A4', 0.1, 1, { missed: first })]).testing).toBe(false)
  })

  it('reaches the end of everything built without getting stuck', () => {
    const log: Entry[] = [pace(6, 2), put('M1.1-01')]
    let sheets = 0
    for (let next = now(log); next; next = now(log)) { log.push(did(next)); if (++sheets > 1400) throw new Error('stuck') }
    expect(sheets).toBe(pathOf(course).length)
    expect(plan(log).finished).toBe(true)
  }, 60_000)
})

describe('the checks', () => {
  type Score = number | string
  /** One list of percentages for each day; `s` after a number means slow, `r` a repeat. */
  const sheets = (...days: Score[][]): Sheet[] => days.flatMap((list, d) => list.map((score, i) => ({
    id: `d${d + 1}-${i + 1}`, day: d + 1, right: parseInt(String(score)) / 5, total: 20, ms: 60_000, slow: String(score).includes('s'), repeat: String(score).includes('r'),
  })))
  const saw = (...days: Score[][]) => { const f = examine(sheets(...days)); return [startDay(f), ...f.map((x) => x.check)] }
  const fine: Score[] = [100, 95, 100, 90, 100]
  const eighties: Score[] = [85, 80, 85, 90, 85]

  it('is quiet for a good week', () => expect(saw(fine, fine, fine, fine, fine)).toEqual([null]))
  it('goes back for a rough packet, even with perfect days after', () => expect(saw(fine, fine, [80, 70, 75, 80, 70], fine, fine)).toEqual([3, 'rough']))
  it('sees a 70 and a 65 that a decent average would hide', () => expect(saw(fine, fine, [100, 70, 65, 95, 100], fine, fine)).toEqual([3, 'several']))
  it('forgives one hard sheet in a good packet', () => expect(saw(fine, [100, 65, 100, 100, 100], fine, fine, fine)).toEqual([null, 'one-sheet']))
  it('sees two days of 80s in a row', () => expect(saw(fine, eighties, eighties, fine, fine)).toEqual([2, 'so-so']))
  it('lets one day of 80s go when the next is fine', () => expect(saw(fine, eighties, fine, fine, fine)).toEqual([null, 'bounced']))
  it('sees two slow days, not one', () => {
    const slow: Score[] = ['100s', '95s', '100s', 100, 95]
    expect(saw(fine, slow, slow, fine)).toEqual([2, 'slow'])
    expect(saw(fine, slow, fine, slow)).toEqual([null])
  })
  it('sees it slipping day by day', () => expect(saw(fine, [100, 100, 100, 100, 100], [95, 90, 95, 90, 95], [90, 85, 85, 90, 90], fine)).toEqual([4, 'slide']))
  it('starts a slide at its first weak day', () => expect(saw(fine, [90, 85, 90, 85, 90], [70, 75, 70, 80, 70], fine)).toEqual([2, 'rough', 'slide']))
  it('does not send a good day back for being on the way down', () => expect(saw([100, 95, 100, 95, 100], [100, 95, 65, 100, 95], [100, 70, 65, 95, 90], fine, fine)).toEqual([3, 'several', 'one-sheet']))
  it('does not guess after a shaky last packet', () => expect(saw(fine, fine, fine, fine, [85, 80, 85, 80, 85])).toEqual([5, 'finish']))
  it('notices repeats that are still hard', () => expect(saw(['70r', '75r', '70r', 80, 75], fine)).toEqual([1, 'rough', 'still-hard']))
  it('takes the earliest day when checks disagree', () => expect(saw(fine, eighties, eighties, [60, 60, 70, 60, 70], fine)[0]).toBe(2))
  it('works for small packets, and never counts a single mistake', () => {
    expect(saw([100], [65], [100])).toEqual([2, 'rough'])
    expect(examine(Array.from({ length: 6 }, (_, i): Sheet => ({ id: `s${i}`, day: i + 1, right: 5, total: 6, ms: 0, slow: false, repeat: false })))).toEqual([])
  })
  it('explains every finding with a known check and its numbers', () => {
    const found = examine(sheets(['60r', '70r', '60r'], ['85s', '80s', '80s'], ['60s', '100s', '80s'], [100, 75, 100], [80, 80, 85]))
    expect(found.length).toBeGreaterThan(3)
    for (const f of found) { expect(CHECKS.some((c) => c.id === f.check)).toBe(true); expect(f.because).toMatch(/\d/); expect(f.days.length).toBeGreaterThan(0) }
    expect(CHECKS).toHaveLength(10)
  })
})

describe('looking ahead', () => {
  const today = new Date(START + 12 * DAY)
  it('uses the plan until there is enough work to measure', () => {
    const p = project(course, 'math', [put('M2.1-01')], today)!
    expect(p.measured).toBe(false)
    expect(p.pace).toBeCloseTo(plannedPace(5))
    expect(p.milestones[0]!.unit).toBe('M2')
  })
  it('then uses how far new work has come, so repeats slow it down', () => {
    const path = pathOf(course)
    const from = indexOn(path, course.parseSheet('M2.1-01')!)
    const go = (hard: boolean) => {
      const log: Entry[] = [TWO, put('M2.1-01')]
      for (let day = 0; day < 12; day++) {
        for (let k = 0; k < 2; k++) {
          const sheet = sheetId(planFor(course, 'math', log, new Date(at(day))).now!)
          log.push(did(sheet, hard && day < 5 ? 0.5 : 1, 0.5, {}, day))
        }
      }
      return log
    }
    const [smooth, bumpy] = [go(false), go(true)].map((log) => project(course, 'math', log, today)!)
    expect(smooth!.measured && bumpy!.measured).toBe(true)
    expect(smooth!.at - from).toBe(24)
    expect(bumpy!.pace).toBeLessThan(smooth!.pace)
    expect(project(course, 'math', [...go(false), pace(6, 1, 12)], today)!.measured).toBe(false)
    expect(skills(course, 'math', go(true)).sticky[0]!.tries).toBeGreaterThan(1.4)
  })
  it('counts days in a row, and today is not over yet', () => {
    const back = (day: number) => ({ ...did('M2.1-01'), at: new Date(today.getTime() - day * 86_400_000).toISOString() })
    expect(streak([back(1), back(2), back(4)], today)).toBe(2)
    expect(streak([back(0), back(1)], today)).toBe(2)
    expect(streak([back(2)], today)).toBe(0)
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
