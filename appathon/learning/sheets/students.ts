/** Who is learning on this device. A student is a first name, not an account. */

export interface Student { id: string; name: string }

const LIST = 'web10-learning:students'
const CURRENT = 'web10-learning:student'
const WORK = /^web10-(math|reading):v2:/

export function students(): Student[] {
  try {
    const list = JSON.parse(localStorage.getItem(LIST) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter((s): s is Student => typeof s?.id === 'string' && typeof s?.name === 'string') : []
  } catch (error) {
    console.error('[sheets] could not read students', error)
    return []
  }
}

export function currentStudent(): Student | null {
  const list = students()
  return list.find((s) => s.id === localStorage.getItem(CURRENT)) ?? list[0] ?? null
}

/** Where a student's saved sheets live. Before anyone is added there is no owner. */
export const ownerPrefix = (student: Student | null) => (student ? `${student.id}:` : '')

export const chooseStudent = (id: string) => localStorage.setItem(CURRENT, id)

const workKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((key) => WORK.test(key))

export function addStudent(name: string): Student {
  const list = students()
  const student = { id: `s${Date.now().toString(36)}`, name: name.trim().slice(0, 30) }
  // Sheets done before anyone was added belong to the first student.
  if (!list.length) {
    for (const key of workKeys()) {
      const start = WORK.exec(key)![0]
      localStorage.setItem(`${start}${student.id}:${key.slice(start.length)}`, localStorage.getItem(key)!)
      localStorage.removeItem(key)
    }
  }
  localStorage.setItem(LIST, JSON.stringify([...list, student]))
  chooseStudent(student.id)
  return student
}

export function removeStudent(id: string): void {
  for (const key of workKeys()) if (key.replace(WORK, '').startsWith(`${id}:`)) localStorage.removeItem(key)
  localStorage.setItem(LIST, JSON.stringify(students().filter((s) => s.id !== id)))
}

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
