import { getAccountSnapshot, initAccountButton, onAccountChange } from './account'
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

// Compact signed-out callout on the shelf so mobile visitors immediately see
// why to sign in (leaderboard, saved bests, one player identity). Zero network calls.
if (shelf && (kind === 'games' || kind === 'art')) {
  const banner = document.createElement('section')
  banner.className = 'shelf-signin'
  banner.setAttribute('aria-label', kind === 'games' ? 'Save your game scores' : 'Save your art')
  const icon = kind === 'games'
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0 0 18h1a2.5 2.5 0 0 0 0-5h-1a2 2 0 0 1 0-4h4a5 5 0 0 0 5-5c0-2.2-4-4-9-4Z"/><circle cx="8" cy="10" r="1"/><circle cx="11" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/></svg>'
  const title = kind === 'games' ? 'Save your scores & join the leaderboard' : 'Save your art & publish to the Gallery'
  const sub = kind === 'games'
    ? 'Keep high scores on your own web10 across devices and compete with friends.'
    : 'Own everything you make and share it with everyone you follow.'
  banner.innerHTML = `
    <span class="shelf-signin-icon" aria-hidden="true">${icon}</span>
    <div class="shelf-signin-copy">
      <strong>${title}</strong>
      <span>${sub}</span>
    </div>
    <button type="button" class="shelf-signin-btn">Sign in</button>
  `
  banner.querySelector('button')!.addEventListener('click', () => {
    document.querySelector<HTMLButtonElement>('#web10-account-open')?.click()
  })
  const syncBanner = (signedIn: boolean): void => { banner.hidden = signedIn }
  syncBanner(getAccountSnapshot().user !== null)
  onAccountChange((snap) => syncBanner(snap.user !== null))
  shelf.before(banner)
}
