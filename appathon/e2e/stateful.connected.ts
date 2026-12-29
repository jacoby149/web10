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
  // The window reloads once as it receives the request, so an instant click can land on the first copy.
  await expect(async () => {
    if (!auth.isClosed()) await yes.first().click({ timeout: 1500 }).catch(() => undefined)
    expect(auth.isClosed()).toBe(true)
  }).toPass({ timeout: 30_000 })
}

test('Web10 Quest: real sign-in, sync, second device, share and visit', async ({ browser }) => {
  const [ada, bob] = [await account('ada'), await account('bob')]
  const a = await device(browser, ada)
  await a.goto('/games/web10-quest/')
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
  await second.goto('/games/web10-quest/')
  await second.locator('#dc-save-chip').click()
  await approve(second, () => second.getByRole('button', { name: 'Sign in & sync' }).click())
  await expect(second.locator('#dc-pos')).toHaveText('10,9')

  const b = await device(browser, bob)
  await b.goto('/games/web10-quest/')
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

const WORLD = '/games/web10-worlds/?world=Meadow&seed=7&time=noon'
const built = (page: Page): Promise<number> => page.locator('#world-changed').textContent().then(Number)
const worldSignIn = (page: Page): Promise<void> => approve(page, () => page.locator('#where-act').click())
const saved = (page: Page) => expect(page.locator('#where')).toContainText('Saved to web10', { timeout: 20_000 })

async function dig(page: Page, turn = 0): Promise<void> {
  await page.locator('#play').click()
  if (turn) { await page.keyboard.down('ArrowRight'); await page.waitForTimeout(turn); await page.keyboard.up('ArrowRight') }
  const before = await built(page)
  await expect(async () => {
    await page.keyboard.press('ArrowDown', { delay: 80 })
    await page.keyboard.press('Backspace')
    expect(await built(page)).toBeGreaterThan(before)
  }).toPass()
}
const pause = (page: Page) => page.getByRole('button', { name: 'Pause' }).click()
const invite = async (page: Page, name: string, role: 'builder' | 'viewer') => {
  await page.locator('#invite-name').fill(name)
  await page.locator('#invite-role').selectOption(role)
  await page.locator('#inviting').getByRole('button', { name: 'Add' }).click()
  await expect(page.locator('#people')).toContainText(name)
}

test('Web10 Worlds: several saves follow you to another device, renamed and deleted', async ({ browser }) => {
  const ada = await account('ada')
  const a = await device(browser, ada)
  await a.goto(WORLD)
  await dig(a)
  await pause(a)
  await worldSignIn(a)
  await saved(a)
  await a.getByRole('button', { name: 'My worlds' }).click()
  await a.getByLabel('This world').fill('Castle')
  await a.keyboard.press('Enter')
  await a.getByRole('button', { name: 'Save as a new world' }).click()
  await expect(a.locator('#worlds li')).toHaveCount(2)
  await a.locator('#menu').getByRole('button', { name: 'Close' }).click()
  await dig(a)
  const more = await built(a)
  await pause(a)
  await saved(a)

  const second = await device(browser, ada)
  await second.goto('/games/web10-worlds/')
  await worldSignIn(second)
  await second.getByRole('button', { name: 'My worlds' }).click()
  await expect(second.locator('#worlds li')).toHaveCount(2)
  await second.getByRole('link', { name: /Castle copy/ }).click()
  await expect.poll(() => built(second)).toBe(more)
  await expect(second).toHaveURL(/join=/)
  await second.reload()
  await expect.poll(() => built(second)).toBe(more)

  await second.getByRole('button', { name: 'My worlds' }).click()
  await second.getByRole('button', { name: 'Delete Castle copy' }).click()
  await second.locator('#delete-yes').click()
  await expect(second.locator('#worlds li')).toHaveCount(1)
  await expect(second.locator('#worlds')).toContainText('Castle')
})

test('Web10 Worlds: two people build in one world, live, and the group decides who can', async ({ browser }) => {
  test.setTimeout(300_000)
  const [ada, bob] = [await account('ada'), await account('bob')]
  const a = await device(browser, ada), b = await device(browser, bob), stranger = await device(browser)
  await a.goto(WORLD)
  await dig(a)
  await pause(a)
  await worldSignIn(a)
  await saved(a)
  await a.getByRole('button', { name: 'My worlds' }).click()
  await a.getByRole('button', { name: 'Edit rules & invite' }).click()
  await expect(a).toHaveURL(/panel=invite/)
  const link = a.url().replace(/&?panel=invite/, '')

  // Before the invitation, neither a stranger nor Bob gets in.
  await stranger.goto(link)
  await expect(stranger.locator('#gate')).toContainText('Sign in to come in')
  await b.goto(link)
  await expect(b.locator('#gate')).toContainText('Sign in to come in')
  await worldSignIn(b)
  await expect(b.locator('#gate')).toContainText('let you in yet')

  await invite(a, bob.username, 'builder')
  await a.locator('#invite-done').click()
  await b.reload()
  await expect.poll(() => built(b)).toBe(await built(a))

  // Both in at once: they see each other, and blocks cross both ways.
  await a.locator('#play').click()
  await dig(b, 700)
  await expect(a.locator('#here')).toContainText(bob.username, { timeout: 40_000 })
  await expect(b.locator('#here')).toContainText(ada.username)
  await expect.poll(() => built(a)).toBe(await built(b))
  const total = await built(a)
  await a.keyboard.press('Backspace')
  await expect.poll(() => built(a)).toBeGreaterThan(total)
  await expect.poll(() => built(b), { timeout: 2000 }).toBe(await built(a)) // sooner than any save could carry it
  // Step apart and face each other for the pictures.
  await b.keyboard.down('s'); await b.waitForTimeout(1500); await b.keyboard.up('s')
  await b.keyboard.press('ArrowUp', { delay: 350 })
  await a.keyboard.press('ArrowUp', { delay: 350 })
  await a.keyboard.press('ArrowLeft', { delay: 1950 })
  await a.waitForTimeout(1500)
  await a.screenshot({ path: '../.context/shots/worlds-live-a.png' })
  await b.screenshot({ path: '../.context/shots/worlds-live-b.png' })

  // Per-world chat travels live over WebRTC and persists in the world's group.
  await a.keyboard.press('m')
  await expect(a.locator('#chat-form')).toBeVisible()
  await expect(a.locator('#chat-players')).toContainText(bob.username)
  await a.locator('#chat-input').fill('hey from the castle')
  await a.locator('#chat-send').click()
  await expect(a.locator('#chat-input')).toHaveValue('')
  await expect(a.locator('#chat-list')).toContainText('hey from the castle')
  await expect(b.locator('#chat-feed')).toContainText('hey from the castle', { timeout: 10_000 })
  await b.screenshot({ path: '../.context/shots/worlds-chat-hud-closed.png' })
  await b.keyboard.press('m')
  await expect(b.locator('#chat-form')).toBeVisible()
  await b.locator('#chat-input').fill('on my way!')
  await b.locator('#chat-send').click()
  await expect(a.locator('#chat-list')).toContainText('on my way!', { timeout: 10_000 })
  await a.screenshot({ path: '../.context/shots/worlds-chat-desktop.png' })
  await a.setViewportSize({ width: 375, height: 812 })
  await a.waitForTimeout(150)
  await a.screenshot({ path: '../.context/shots/worlds-chat-mobile.png' })
  await a.setViewportSize({ width: 1280, height: 720 })
  await a.locator('#chat-players').getByRole('button', { name: `Go to ${bob.username}` }).click()
  await expect(a.locator('#chat-form')).toBeHidden()
  await expect(a.locator('#toast')).toContainText(`Jumped to ${bob.username}`)
  await b.locator('#chat-close').click()

  // It outlives both of them: the world is on web10, not on anyone's computer.
  await pause(a)
  await pause(b)
  await saved(a)
  await saved(b)
  const final = await built(a)
  await b.context().close() // each open world is drawn without a graphics card here
  const later = await device(browser, bob)
  await later.goto(link)
  await approve(later, () => later.locator('#where-act').click())
  await expect.poll(() => built(later)).toBe(final)

  // Down to looking: Bob's blocks stay, he adds no more, and as an invited viewer he can still chat.
  await a.getByRole('button', { name: 'My worlds' }).click()
  await a.getByRole('button', { name: 'Edit rules & invite' }).click()
  await a.getByLabel(`What ${bob.username} can do`).selectOption('viewer')
  await expect(a.locator('#people select')).toHaveValue('viewer')
  await later.reload()
  await expect(later.locator('#play')).toHaveText('Look around', { timeout: 20_000 })
  await expect.poll(() => built(later)).toBe(final)
  await later.locator('#play').click()
  await later.keyboard.press('Backspace')
  await expect(later.locator('#toast')).toContainText('Only looking')
  await later.keyboard.press('m')
  await expect(later.locator('#chat-list')).toContainText('hey from the castle')
  await later.locator('#chat-input').fill('viewer says hi')
  await later.locator('#chat-send').click()
  await expect(later.locator('#chat-list')).toContainText('viewer says hi')
  await later.locator('#chat-close').click()

  await later.context().close()

  // The link lets anyone look (and read chat, not send), until it is turned off.
  await a.locator('#link-open').click()
  await expect(a.locator('#link-note')).toContainText('No account needed')
  await stranger.reload()
  await expect.poll(() => built(stranger)).toBe(final)
  await expect(stranger.locator('#play')).toHaveText('Look around')
  await stranger.locator('#play').click()
  await stranger.keyboard.press('m')
  await expect(stranger.locator('#chat-list')).toContainText('viewer says hi')
  await expect(stranger.locator('#chat-send')).toBeDisabled()
  await stranger.locator('#chat-close').click()
  await a.getByRole('button', { name: `Remove ${bob.username}` }).click()
  await expect(a.locator('#people li')).toHaveCount(0)
  await a.locator('#link-open').click()
  await expect(a.locator('#link-note')).toContainText('Off.')
  await stranger.context().close()
  const outside = await device(browser)
  await outside.goto(link)
  await expect(outside.locator('#gate')).toContainText('Sign in to come in')
})

test('web10 Learning: students and progress follow a family, and stay in it', async ({ browser }) => {
  const [ada, bob] = [await account('ada'), await account('bob')]
  const signIn = (page: Page) => approve(page, () => page.getByRole('button', { name: /^Sign in( to start)?$/ }).click())
  const a = await device(browser, ada)
  await a.goto('/learning/')
  await a.getByRole('link', { name: 'Try it first' }).click()
  await a.getByLabel('Student’s first name').fill('Sam')
  await a.keyboard.press('Enter')
  await a.getByRole('link', { name: 'Start Math' }).click()
  await a.getByRole('button', { name: /Just learning to count/ }).click()
  await signIn(a)
  await expect(a.getByTestId('save')).toHaveText('Saved')
  await expect(a.locator('.keep')).toHaveCount(0)
  await a.getByRole('link', { name: 'Enter paper results' }).click()
  await a.getByLabel('Minutes it took').fill('0.5')
  await a.getByLabel('Minutes it took').press('Enter')
  await a.getByTestId('next').click()
  await a.getByTestId('next').click()
  await expect(a.locator('#result')).toContainText('right first time')
  await a.goto('/learning/')
  await expect(a.getByTestId('save')).toHaveText('Saved')

  const second = await device(browser, ada)
  await second.goto('/learning/')
  await signIn(second)
  await expect(second.locator('.today').first()).toContainText('M1.1-02')

  const b = await device(browser, bob)
  await b.goto('/learning/')
  await signIn(b)
  await expect(b.getByTestId('save')).toHaveText('Saved')
  await expect(b.getByRole('heading', { name: 'Who’s learning?' })).toBeVisible()
  await expect(b.locator('.student-row')).toHaveCount(0)

  await second.goto('/learning/?view=students')
  await second.getByRole('button', { name: 'Remove Sam' }).click()
  await second.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(second.locator('.students li')).toHaveCount(0)
  await expect(second.getByTestId('save')).toHaveText('Saved', { timeout: 20_000 })
  await a.reload()
  await expect(a.locator('.student-row')).toHaveCount(0)

  // Signing out ends saving too, and hides that family's students until they are back.
  await a.getByLabel('Student’s first name').fill('Mia')
  await a.keyboard.press('Enter')
  await expect(a.getByTestId('save')).toHaveText('Saved')
  await a.locator('#web10-account-open').click()
  await expect(a.locator('#web10-account-panel')).toContainText('All progress is saved')
  await a.getByRole('button', { name: `Sign out @${ada.username}` }).click()
  await expect(a.getByRole('button', { name: 'Sign in to start' })).toBeVisible()
  await a.reload()
  await expect(a.locator('.student-row')).toHaveCount(0)
  await a.locator('#web10-account-open').click()
  await approve(a, () => a.getByRole('button', { name: 'Sign in with web10' }).click())
  await expect(a.locator('.student-row')).toContainText('Mia')
})
