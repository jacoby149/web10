import { expect, test, type Browser, type Page } from '@playwright/test'

// Runs against a real local web10 node through the real sign-in window.
const API = `http://127.0.0.1:${process.env.WEB10_PORT ?? '80'}`
const password = 'TestPass123!'

async function account(prefix: string): Promise<{ username: string; token: string }> {
  const username = `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const send = async (path: string, data: object): Promise<any> => {
    const { request } = await import('node:http')
    return new Promise((resolve, reject) => {
      const body = JSON.stringify(data)
      const req = request(`${API}/v3/${path}`, { method: 'POST', headers: { Host: 'api.localhost', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
        let text = ''
        res.on('data', (part) => { text += part })
        res.on('end', () => res.statusCode === 200 ? resolve(JSON.parse(text)) : reject(new Error(`${path} ${res.statusCode} ${text}`)))
      })
      req.on('error', reject)
      req.end(body)
    })
  }
  await send('signup', { username, password, phone: `+1555${Math.floor(1e6 + Math.random() * 9e6)}` })
  const { token } = await send('login', { username, password })
  return { username, token }
}

/** A browser already signed in at the authenticator, never at the game. */
async function device(browser: Browser, user?: { token: string }): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  if (user) await context.addCookies([{ name: 'token', value: user.token, domain: 'auth.localhost', path: '/' }])
  const page = await context.newPage()
  page.on('pageerror', (error) => console.log('pageerror', error.message))
  return page
}

async function approve(page: Page, tap: () => Promise<void>): Promise<void> {
  const popup = page.context().waitForEvent('page')
  await tap()
  const auth = await popup
  // The first visit asks for approval; later ones only ask who you are.
  const yes = auth.getByTestId('consent-approve-0').or(auth.getByRole('button', { name: /^Continue as/ }))
  await yes.first().click()
}

test('DreamCast RPG: real sign-in, sync, second device, share and visit', async ({ browser }) => {
  const [ada, bob] = [await account('ada'), await account('bob')]
  const a = await device(browser, ada)
  await a.goto('/games/dreamcast-rpg/')
  await a.keyboard.press('ArrowRight')
  await a.keyboard.press('ArrowRight')
  await a.locator('#dc-save-chip').click()
  await approve(a, () => a.getByRole('button', { name: 'Sign in & sync' }).click())
  await expect(a.locator('#dc-save-chip')).toContainText('Synced')

  await a.getByRole('button', { name: 'Share world' }).click()
  await a.locator('#dc-share-input').fill(bob.username)
  await a.locator('#dc-share-add').click()
  await expect(a.locator('#dc-share-people')).toContainText(bob.username)

  const second = await device(browser, ada)
  await second.goto('/games/dreamcast-rpg/')
  await second.locator('#dc-save-chip').click()
  await approve(second, () => second.getByRole('button', { name: 'Sign in & sync' }).click())
  await expect(second.locator('#dc-pos')).toHaveText('10,9')

  const b = await device(browser, bob)
  await b.goto('/games/dreamcast-rpg/')
  await b.locator('#dc-save-chip').click()
  await approve(b, () => b.getByRole('button', { name: 'Sign in & sync' }).click())
  await expect(b.locator('#dc-save-chip')).toContainText('Synced')
  await b.getByRole('button', { name: 'Close', exact: true }).click()
  await b.locator('#dc-save-chip').click()
  await b.locator('#dc-shared-list').getByRole('button', { name: 'Visit' }).click()
  await expect(b.locator('#dc-visit-chip')).toContainText(ada.username)
  const link = b.url()

  const stranger = await device(browser)
  await stranger.goto(link)
  await expect(stranger.locator('#dc-visit-dialog')).toContainText('Sign in to visit')
  await a.locator('#dc-share-link').click()
  await expect(a.locator('#dc-share-link-note')).toContainText('No account needed')
  await stranger.reload()
  await expect(stranger.locator('#dc-visit-chip')).toContainText(ada.username)
  await a.locator('#dc-share-link').click()
  await expect(a.locator('#dc-share-link-note')).toContainText('Only the people above')
  await stranger.reload()
  await expect(stranger.locator('#dc-visit-dialog')).toContainText('Sign in to visit')
})
