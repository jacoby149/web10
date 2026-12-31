import type { Projection } from './stats.ts'
import { DAY } from './stats.ts'

const month = (d: Date, withYear: boolean) => d.toLocaleDateString(undefined, withYear ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' })

/** Where the student has been, and where this pace leads: a solid line, then a dashed one. */
export function drawProjection(p: Projection, width: number, name: string): string {
  const height = 240
  const pad = { left: 12, right: 20, top: 34, bottom: 28 }
  const ahead = p.milestones.slice(0, 3)
  const goal = ahead.at(-1)
  if (!goal) return ''
  const now = Date.now()
  const first = p.past[0]?.date.getTime() ?? now
  const span = goal.date.getTime() - now
  // History gets at most a third of the width, so the road ahead stays readable.
  const from = Math.max(first, now - span / 2)
  const to = goal.date.getTime()
  const top = p.at + p.pace * (span / DAY)
  const past = p.past.filter((q) => q.date.getTime() >= from)
  const low = Math.min(p.at, ...past.map((q) => q.at))
  const x = (t: number) => pad.left + ((t - from) / Math.max(1, to - from)) * (width - pad.left - pad.right)
  const y = (at: number) => height - pad.bottom - ((at - low) / Math.max(1, top - low)) * (height - pad.top - pad.bottom)
  const line = [...past.map((q) => [x(q.date.getTime()), y(q.at)] as const), [x(now), y(p.at)] as const]
  const path = line.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join('')
  const nx = x(now)
  const ny = y(p.at)
  const long = span > 300 * DAY
  let taken = -Infinity
  const dots = ahead.map((m, i) => {
    const mx = x(m.date.getTime())
    const my = y(p.at + p.pace * ((m.date.getTime() - now) / DAY))
    const anchor = mx > width - 60 ? 'end' : mx < 40 ? 'start' : 'middle'
    // The last date matters most, so a crowded one before it gives way.
    const roomy = mx - taken > 76 && (i === ahead.length - 1 || x(to) - mx > 110)
    if (roomy) taken = mx
    return `<circle cx="${mx}" cy="${my}" r="7" class="goal"/><text x="${mx}" y="${my - 14}" text-anchor="${anchor}" class="goal-name">${m.unit}</text>${roomy ? `<text x="${mx}" y="${height - 8}" text-anchor="${anchor}">${month(m.date, long)}</text>` : ''}`
  }).join('')
  return `<svg class="projection" viewBox="0 0 ${width} ${height}" role="img" aria-label="${name}: ${ahead.map((m) => `${m.name} finished around ${month(m.date, true)}`).join(', ')}">
    <path d="M${pad.left} ${height - pad.bottom}H${width - pad.right}" class="axis"/>
    <path d="${path}L${nx} ${height - pad.bottom}L${line[0]![0]} ${height - pad.bottom}Z" class="been-fill"/>
    <path d="M${nx} ${ny}L${x(to)} ${y(top)}" class="ahead"/>
    <path d="${path}" class="been"/>
    ${dots}<circle cx="${nx}" cy="${ny}" r="8" class="here"/>
  </svg>`
}
