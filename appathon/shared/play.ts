/** Behaviour every full-screen game shares: URL-backed help, safe confirms, App Store registration, social leaderboard, art gallery, and account/identity picker. */

import { initAccountButton } from './account'
import { initGallery } from './gallery'
import { initLeaderboard } from './leaderboard'
import { registerStoreApp } from './register'

registerStoreApp()
initLeaderboard()
initGallery()
initAccountButton()

const help = document.querySelector<HTMLDialogElement>('#help')

function setView(view: 'play' | 'how-to-play', push: boolean): void {
  const url = new URL(location.href)
  url.searchParams.set('view', view)
  if (push) history.pushState(null, '', url)
  else history.replaceState(null, '', url)
}

function syncHelp(): void {
  const wanted = new URLSearchParams(location.search).get('view') === 'how-to-play'
  if (wanted && !help?.open) help?.showModal()
  if (!wanted && help?.open) help.close()
}

if (help) {
  document.querySelector('#help-open')?.addEventListener('click', () => {
    setView('how-to-play', true)
    syncHelp()
  })
  help.addEventListener('close', () => {
    if (new URLSearchParams(location.search).get('view') === 'how-to-play') setView('play', false)
  })
  window.addEventListener('popstate', syncHelp)
  syncHelp()
}

/** True while help or a confirm is up, so games can hold still behind it. */
export function dialogOpen(): boolean {
  return document.querySelector('dialog[open]') !== null
}

/** A dialog keeps its last returnValue when dismissed with Escape. Clearing it
 * first stops an old "restart" answer from discarding a later round. */
export function ask(dialog: HTMLDialogElement): void {
  if (dialog.open) return
  dialog.returnValue = ''
  dialog.showModal()
}
