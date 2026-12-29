import { beforeEach, describe, expect, it, vi } from 'vitest'
import { problemsFor } from '../math/src/generate.ts'
import { course } from '../math/src/program.ts'
import { advise, finishCheck, load, newWork, save } from './progress.ts'
import { addStudent, chooseStudent, currentStudent, escapeHtml, removeStudent, students } from './students.ts'
import type { Subject } from './subject.ts'

const subject = { key: 'math', generator: 1, course } as unknown as Subject
const ref = { unit: 'M5', set: 'M5.4', sheet: 1 }

beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    get length() { return kept.size },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { kept.set(k, v) },
    removeItem: (k: string) => { kept.delete(k) },
  })
  let now = 1000
  vi.spyOn(Date, 'now').mockImplementation(() => now++)
})

describe('students', () => {
  it('keeps every student apart', () => {
    const ana = addStudent('Ana')
    save(subject, ref, { ...newWork(1), ms: 5 })
    const ben = addStudent(' Ben ')
    expect(currentStudent()).toMatchObject({ id: ben.id, name: 'Ben' })
    expect(load(subject, ref)).toBeNull()
    chooseStudent(ana.id)
    expect(load(subject, ref)?.ms).toBe(5)
  })

  it('gives earlier work to the first student only', () => {
    save(subject, ref, { ...newWork(1), ms: 7 })
    addStudent('Ana')
    expect(load(subject, ref)?.ms).toBe(7)
    addStudent('Ben')
    expect(load(subject, ref)).toBeNull()
  })

  it('erases only the student who is removed', () => {
    const ana = addStudent('Ana')
    save(subject, ref, newWork(1))
    const ben = addStudent('Ben')
    save(subject, ref, newWork(1))
    removeStudent(ben.id)
    expect(students()).toEqual([ana])
    expect(load(subject, ref)).not.toBeNull()
    expect(localStorage.length).toBe(3)
  })

  it('shows names as text', () => {
    expect(escapeHtml('<b>"A&B\'')).toBe('&#60;b&#62;&#34;A&#38;B&#39;')
  })
})

describe('paper sheets', () => {
  it('finish at the first marking, because mistakes are fixed on the paper', () => {
    expect(problemsFor(ref, 'p2')).toHaveLength(12)
    const done = finishCheck({ ...newWork(1), phase: 'check', paper: true, wrong: ['p1-0'], ms: 60_000 }, 21, '2026-12-28T00:00:00Z')
    expect(done).toMatchObject({ phase: 'done', history: [{ right: 20, total: 21, paper: true }] })
  })

  it('leave the choice to the grown-up when no time was entered', () => {
    expect(advise({ right: 20, total: 20, ms: 0 }, [1, 2])).toBe('choose')
    expect(advise({ right: 10, total: 20, ms: 0 }, [1, 2])).toBe('again')
  })
})
