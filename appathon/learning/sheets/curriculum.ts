import type { Course, SetInfo } from './course.ts'

export interface UnitProgress { done: number; passed: boolean }

const sheetCount = (sets: SetInfo[]) => sets.reduce((n, set) => n + (set.test ? 0 : set.sheets), 0)

/** Every stage and unit, built or planned. `base` is the subject's address, `progress` is optional. */
export function drawPath(course: Course, base = '', progress?: (unit: string) => UnitProgress, here?: string): string {
  return `<div class="path">${course.path.map((stage) => `
    <section class="stage">
      <h3>${stage.name}</h3>
      <ol>${stage.units.map(({ id, name, summary }) => {
        const built = course.units.find((u) => u.id === id)
        const body = (status: string) => `<b>${id}</b><span class="unit-text"><strong>${name}</strong><span>${summary}</span></span><small>${status}</small>`
        if (!built) return `<li class="planned">${body('Planned')}</li>`
        const total = sheetCount(built.sets)
        const now = progress?.(id)
        const status = id === here ? 'You are here' : now?.passed ? 'Passed' : now?.done ? `${now.done} of ${total}` : `${total} sheets`
        return `<li><a ${base ? '' : 'data-go'} href="${base}?unit=${id}" ${now?.passed ? 'data-passed' : ''} ${id === here ? 'aria-current="step"' : ''}>${body(status)}</a></li>`
      }).join('')}</ol>
    </section>`).join('')}</div>`
}

export function drawAptitude(course: Course, base = ''): string {
  return `<ul class="aptitude">${course.aptitude.map((test) => `
    <li><a ${base ? '' : 'data-go'} href="${base}?sheet=${test.code}"><strong>${test.name}</strong><span>${test.detail}</span><small>Units ${test.test!.covers.join(' to ')}</small></a></li>`).join('')}</ul>`
}
