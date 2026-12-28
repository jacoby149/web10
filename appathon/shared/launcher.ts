import { initAccountButton } from './account'
import { entries } from './entries'
import { registerStoreApp } from './register'

registerStoreApp()

const { kind, root } = document.body.dataset
const shelf = document.querySelector('#shelf')
for (const entry of entries.filter((item) => item.kind === kind)) {
  const link = document.createElement('a')
  link.className = 'tile'
  link.href = entry.path.startsWith('https:') ? entry.path : `${root}${entry.path}`
  link.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true">${entry.cover}</svg>`
  link.append(entry.name)
  shelf?.append(link)
}

initAccountButton({ mount: 'header' })
