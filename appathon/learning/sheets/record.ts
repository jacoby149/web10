/**
 * What has happened to a student, one entry at a time. Entries are only ever added, so two
 * devices can both write and nothing is lost. Everything else (where they are, what comes
 * next, every chart) is worked out from this list.
 */

import type { Repeating } from './heuristics.ts'
import type { Attempt, Work } from './progress.ts'

export interface ResultEntry extends Attempt {
  id: string
  kind: 'result'
  subject: string
  /** Such as `M2.1-03`, `M2.T` or `M.A1`. */
  sheet: string
}

/** A grown-up put the student at this sheet. */
export interface PlaceEntry { id: string; kind: 'place'; subject: string; sheet: string; at: string }

/** A grown-up chose how much to do, and how readily work comes back. It counts from the next plan. */
export interface PaceEntry { id: string; kind: 'pace'; subject: string; at: string; daily: number; weeks: number; repeating?: Repeating }

/** A grown-up chose where the plan starts: a day of the last one, 0 for no repeats, or -1 for easier work. */
export interface ChooseEntry { id: string; kind: 'choose'; subject: string; at: string; start: number }

export type Entry = ResultEntry | PlaceEntry | PaceEntry | ChooseEntry

const LOG = 'web10-learning:log:'
const WORK = /^web10-(math|reading):v2:(?:(s[\w-]+):)?(.+)$/

export const newId = () => crypto.randomUUID()

const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max
const count = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0

/** Null for anything that is not a well-formed entry, wherever it came from. */
export function readEntry(value: unknown): Entry | null {
  const e = value as (Partial<Omit<ResultEntry, 'kind'>> & { kind?: unknown; daily?: unknown; weeks?: unknown; repeating?: unknown; start?: unknown }) | null
  if (!e || !text(e.id, 80) || !text(e.subject, 20) || !text(e.at, 40) || Number.isNaN(Date.parse(e.at))) return null
  if (e.kind === 'pace') {
    const whole = (n: unknown, most: number): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= most
    return whole(e.daily, 10) && whole(e.weeks, 4) ? { id: e.id, subject: e.subject, at: e.at, kind: 'pace', daily: e.daily, weeks: e.weeks, ...(e.repeating === 'less' || e.repeating === 'usual' || e.repeating === 'more' ? { repeating: e.repeating } : {}) } : null
  }
  if (e.kind === 'choose') return Number.isInteger(e.start) && (e.start as number) >= -1 && (e.start as number) <= 60 ? { id: e.id, subject: e.subject, at: e.at, kind: 'choose', start: e.start as number } : null
  if (!text(e.sheet, 20)) return null
  const base = { id: e.id, subject: e.subject, sheet: e.sheet, at: e.at }
  if (e.kind === 'place') return { ...base, kind: 'place' }
  if (e.kind !== 'result' || !count(e.right) || !count(e.total) || !e.total || e.right > e.total || !count(e.ms)) return null
  const list = (codes: unknown) => (Array.isArray(codes) ? codes.filter((c): c is string => text(c, 20)).slice(0, 60) : undefined)
  const missed = list(e.missed)
  const tested = list(e.tested)
  return { ...base, kind: 'result', right: e.right, total: e.total, ms: e.ms, ...(missed ? { missed } : {}), ...(tested ? { tested } : {}), ...(e.paper ? { paper: true } : {}) }
}

/** Oldest first, each entry once. */
export const tidy = (entries: Entry[]): Entry[] =>
  [...new Map(entries.map((e) => [e.id, e])).values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))

/** Sheets finished before there was a record still count. */
function fromSavedSheets(owner: string): Entry[] {
  const found: Entry[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!
    const [, subject, who = '', sheet] = WORK.exec(key) ?? []
    if (!subject || who !== owner) continue
    try {
      const work = JSON.parse(localStorage.getItem(key)!) as Work
      for (const attempt of work.history ?? []) {
        const entry = readEntry({ ...attempt, id: `${subject}:${sheet}:${attempt.at}`, kind: 'result', subject, sheet })
        if (entry) found.push(entry)
      }
    } catch (error) {
      console.error('[learning] could not read an old sheet', key, error)
    }
  }
  return tidy(found)
}

/** Every entry for a student. `''` is whoever used the app before anyone was added. */
export function readLog(owner: string): Entry[] {
  try {
    const saved = localStorage.getItem(LOG + owner)
    if (saved === null) return fromSavedSheets(owner)
    const list = JSON.parse(saved) as unknown
    return Array.isArray(list) ? tidy(list.map(readEntry).filter((e): e is Entry => e !== null)) : []
  } catch (error) {
    console.error('[learning] could not read the record', error)
    return []
  }
}

/** Adds entries that are not there yet. False when the browser is out of space. */
export function addToLog(owner: string, entries: Entry[]): boolean {
  try {
    localStorage.setItem(LOG + owner, JSON.stringify(tidy([...readLog(owner), ...entries])))
    return true
  } catch (error) {
    console.error('[learning] could not save the record', error)
    return false
  }
}

export const dropLog = (owner: string) => localStorage.removeItem(LOG + owner)
