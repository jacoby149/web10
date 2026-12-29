/** Who is learning on this device. A student is a first name, not an account. */

import { addToLog, dropLog, readLog } from './record.ts'

export interface Student {
  id: string
  name: string
  /** Sheets a day in each subject. */
  daily: Record<string, number>
  /** When each subject's daily amount was last changed, so old speed is not used to look ahead. */
  since: Record<string, string>
  /** Last change to the details above, for picking the newest copy. */
  at: number
  /** The web10 account that keeps this student, such as `api.web10.app/ada`. */
  account?: string
  /** Already saved there at least once. */
  saved?: true
}

export const DAILY = [1, 2, 4, 6]
const DEFAULT_DAILY = 2

const LIST = 'web10-learning:students'
const CURRENT = 'web10-learning:student'
const ACCOUNT = 'web10-learning:account'
const WORK = /^web10-(math|reading):v2:/

export const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 30)

/** Null for anything that is not a student, wherever it came from. */
export function readStudent(value: unknown): Student | null {
  const s = value as Partial<Student> | null
  if (!s || typeof s.id !== 'string' || !/^s[a-z0-9]{4,40}$/.test(s.id) || typeof s.name !== 'string' || !cleanName(s.name)) return null
  const pick = <T>(from: unknown, ok: (v: unknown) => v is T): Record<string, T> =>
    Object.fromEntries(['math', 'reading'].flatMap((key) => {
      const v = (from as Record<string, unknown> | undefined)?.[key]
      return ok(v) ? [[key, v]] : []
    }))
  return {
    id: s.id,
    name: cleanName(s.name),
    daily: pick(s.daily, (v): v is number => DAILY.includes(v as number)),
    since: pick(s.since, (v): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))),
    at: Number(s.at) || 0,
    ...(typeof s.account === 'string' ? { account: s.account } : {}),
    ...(s.saved ? { saved: true as const } : {}),
  }
}

/** Everyone on this device, including those who belong to an account that is signed out. */
export function everyone(): Student[] {
  try {
    const list = JSON.parse(localStorage.getItem(LIST) ?? '[]') as unknown
    return Array.isArray(list) ? list.map(readStudent).filter((s): s is Student => s !== null) : []
  } catch (error) {
    console.error('[learning] could not read students', error)
    return []
  }
}
const keep = (list: Student[]) => localStorage.setItem(LIST, JSON.stringify(list))

/** The account this device saves to, until someone signs out here. */
export const activeAccount = () => localStorage.getItem(ACCOUNT)
export const setAccount = (account: string | null) => (account ? localStorage.setItem(ACCOUNT, account) : localStorage.removeItem(ACCOUNT))

/** Students to show: the signed-in account's, and any not saved to an account yet. */
export const students = (): Student[] => everyone().filter((s) => !s.account || s.account === activeAccount())

export function currentStudent(): Student | null {
  const list = students()
  return list.find((s) => s.id === localStorage.getItem(CURRENT)) ?? list[0] ?? null
}

export const dailyOf = (student: Student | null, subject: string) => student?.daily[subject] ?? DEFAULT_DAILY

/** Where a student's saved sheets live. Before anyone is added there is no owner. */
export const ownerPrefix = (student: Student | null) => (student ? `${student.id}:` : '')

export const chooseStudent = (id: string) => localStorage.setItem(CURRENT, id)

const workKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((key) => WORK.test(key))

export function addStudent(name: string): Student {
  const list = everyone()
  const student: Student = { id: `s${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`, name: cleanName(name), daily: {}, since: {}, at: Date.now() }
  // Sheets done before anyone was added belong to the first student.
  if (!list.length) {
    const earlier = readLog('')
    if (earlier.length) addToLog(student.id, earlier)
    dropLog('')
    for (const key of workKeys()) {
      const start = WORK.exec(key)![0]
      localStorage.setItem(`${start}${student.id}:${key.slice(start.length)}`, localStorage.getItem(key)!)
      localStorage.removeItem(key)
    }
  }
  keep([...list, student])
  chooseStudent(student.id)
  return student
}

/** Saves a changed or newly found student. */
export const putStudent = (student: Student) => {
  const list = everyone()
  keep(list.some((s) => s.id === student.id) ? list.map((s) => (s.id === student.id ? student : s)) : [...list, student])
}

export function setDaily(student: Student, subject: string, sheets: number): void {
  const now = new Date()
  putStudent({ ...student, daily: { ...student.daily, [subject]: sheets }, since: { ...student.since, [subject]: now.toISOString() }, at: now.getTime() })
}

/** Erases a student from this device. */
export function removeStudent(id: string): void {
  for (const key of workKeys()) if (key.replace(WORK, '').startsWith(`${id}:`)) localStorage.removeItem(key)
  dropLog(id)
  localStorage.removeItem(`web10-learning:pushed:${id}`)
  keep(everyone().filter((s) => s.id !== id))
}

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
