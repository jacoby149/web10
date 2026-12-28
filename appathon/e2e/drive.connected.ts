import { readFileSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'

// Runs against a real local web10 stack. See drive/README.md.
const API = process.env.DRIVE_API ?? 'http://api.localhost'
const DRIVE = process.env.DRIVE_URL ?? 'http://drive.localhost:4174/drive/'
const password = 'TestPass123!'

async function account(request: APIRequestContext, prefix: string) {
  const username = `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const send = (path: string, data: object) => request.post(`${API}/v3/${path}`, { data: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } })
  expect((await send('signup', { username, password, phone: `+1555${Math.floor(1e6 + Math.random() * 9e6)}` })).ok()).toBeTruthy()
  const { token } = await (await send('login', { username, password })).json()
  return { username, token: token as string }
}

async function approve(page: Page, tap: () => Promise<void>) {
  const popup = page.context().waitForEvent('page')
  await tap()
  const auth = await popup
  await auth.getByTestId('consent-approve-0').click()
}

/** Signs in through the real consent window. */
async function visit(browser: Browser, user: { token: string }, url = DRIVE) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })
  await context.addCookies([{ name: 'token', value: user.token, domain: 'auth.localhost', path: '/' }])
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.goto(url)
  await approve(page, () => page.getByRole('button', { name: /^Sign in/ }).first().click())
  return page
}

const drive = async (page: Page) => { await page.getByRole('button', { name: 'Back to Drive' }).click() }
const make = async (page: Page, app: string) => {
  await page.getByRole('navigation').getByRole('button', { name: 'New' }).click()
  await page.getByRole('menuitem', { name: app, exact: true }).click()
}
/** Clicks Save and waits for the node to accept the new version. */
const save = async (page: Page) => {
  const stored = page.waitForResponse((r) => r.url().endsWith('/v3/update') && r.ok(), { timeout: 40_000 })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await stored
  await expect(page.locator('.file-name small')).toContainText('Saved')
}
/** Runs a command inside the ArtCraft editor, as its own scripting page API allows. */
const inside = (page: Page, craft: string, command: string, params: object) =>
  page.frames().find((f) => f.url().includes(`/craft/${craft}/`))!.evaluate(
    ([k, c, p]) => (window as any)[k as string].execute(c, p), [craft, command, params] as const)
/** The cover shows first, then goes once the editor can take commands. */
const ready = async (page: Page) => {
  await expect(page.locator('.craft iframe')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.craft-cover')).toHaveCount(0, { timeout: 90_000 })
  await page.waitForTimeout(1500)
}
const rename = async (page: Page, name: string) => {
  await page.getByLabel('File name').fill(name)
  await page.getByLabel('File name').press('Enter')
  await expect(page).toHaveTitle(new RegExp(name)).catch(() => undefined)
}

test('note: save, history, restore, share, copy, link, revoke', async ({ browser, request }) => {
  test.setTimeout(150_000)
  const ada = await account(request, 'ada')
  const bob = await account(request, 'bob')
  const a = await visit(browser, ada)
  await expect(a.getByText('Make your first file')).toBeVisible()

  await make(a, 'Notes')
  const body = a.getByLabel('Note', { exact: true })
  await body.click()
  await a.keyboard.type('# Launch plan')
  await a.keyboard.press('Enter')
  await a.keyboard.type('First version')
  await save(a)
  await a.keyboard.press('End')
  await body.click()
  await a.keyboard.press('ControlOrMeta+End')
  await a.keyboard.type(' and more')
  await save(a)
  await rename(a, 'Launch')
  await a.reload()
  await expect(body).toContainText('First version and more')
  await expect(body.locator('h1')).toHaveText('Launch plan')

  // Old versions can be read, and restoring keeps everything.
  await a.getByRole('button', { name: 'History', exact: true }).click()
  const versions = a.getByRole('complementary').getByRole('listitem')
  await expect(versions).toHaveCount(3)
  await versions.nth(1).getByRole('button').click()
  await expect(body).not.toContainText('and more')
  await a.getByRole('button', { name: 'Restore' }).click()
  await expect(versions).toHaveCount(4)
  await expect(body).toContainText('First version')
  await expect(body).not.toContainText('and more')

  // Share by name.
  await a.getByRole('button', { name: 'Share' }).click()
  await a.getByLabel('web10 username').fill(bob.username)
  await a.getByRole('dialog').getByRole('button', { name: 'Share', exact: true }).click()
  await expect(a.getByRole('button', { name: `Remove ${bob.username}` })).toBeVisible()
  const url = a.url().replace(/&panel=.*/, '')

  const b = await visit(browser, bob, `${DRIVE}?view=shared`)
  await b.getByRole('button', { name: 'Open Launch' }).click()
  const seen = b.getByLabel('Note', { exact: true })
  await expect(seen).toContainText('First version')
  await expect(seen).toHaveAttribute('contenteditable', 'false')

  // The node itself refuses a viewer's edit.
  const id = new URL(url).searchParams.get('file') ?? new URL(url).pathname.split('/').filter(Boolean).at(-1)!
  const bobToken = await b.evaluate(() => document.cookie.match(/token=([^;]+)/)![1])
  const call = (path: string, data: object) => request.post(`${API}/v3/${path}`, { data: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } })
  expect((await call('update', { token: bobToken, doc_id: id, body: { title: 'Hacked' } })).ok()).toBeFalsy()

  // A forged version added by a member is ignored.
  const file = await (await call('read', { token: bobToken, service: 'drive_files', doc_id: id })).json()
  await call('create', { token: bobToken, service: 'drive_versions', groups: [file.body.share], ref_value: id, body: { format: 'web10-drive-version', v: 1, content: { markdown: 'FORGED' }, blob: null, mime: 'application/json', size: 1, note: 'Forged' } })
  await b.getByRole('button', { name: 'History', exact: true }).click()
  await expect(b.getByRole('complementary').getByRole('listitem')).toHaveCount(4)
  await expect(b.getByText('Forged')).toHaveCount(0)

  // A copy is independent.
  await b.getByRole('button', { name: 'Make a copy to edit' }).click()
  await expect(b.locator('.file-name small')).toContainText('Copied from')
  await seen.click()
  await b.keyboard.press('ControlOrMeta+End')
  await b.keyboard.type(' by Bob')
  await save(b)
  await a.reload()
  await expect(body).not.toContainText('by Bob')

  // New saves reach people it is already shared with; strangers get nothing.
  await a.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  await body.click()
  await a.keyboard.press('ControlOrMeta+End')
  await a.keyboard.type(' fresh')
  await save(a)
  await b.goto(url)
  await expect(seen).toContainText('fresh')
  const guest = await (await browser.newContext()).newPage()
  await guest.goto(url)
  await expect(guest.getByText('Can’t open this file')).toBeVisible()

  // Link sharing opens it without an account, then closes again.
  await a.getByRole('button', { name: 'Share' }).click()
  const link = a.getByRole('switch')
  await link.click()
  await expect(link).toBeChecked()
  await guest.reload()
  await expect(guest.getByLabel('Note', { exact: true })).toContainText('fresh')
  await link.click()
  await expect(link).not.toBeChecked()
  await guest.reload()
  await expect(guest.getByText('Can’t open this file')).toBeVisible()

  // Removing Bob removes his access.
  await a.getByRole('button', { name: `Remove ${bob.username}` }).click()
  await expect(a.getByRole('button', { name: `Remove ${bob.username}` })).toHaveCount(0)
  await b.reload()
  await expect(b.getByText('Can’t open this file')).toBeVisible()
})

test('two tabs never overwrite each other', async ({ browser, request }) => {
  test.setTimeout(90_000)
  const page = await visit(browser, await account(request, 'tab'))
  await make(page, 'Notes')
  await expect(page.getByLabel('Note', { exact: true })).toBeVisible()
  const other = await page.context().newPage()
  await other.goto(page.url())
  for (const [p, text] of [[page, 'from one'], [other, 'from two']] as const) {
    await p.bringToFront()
    await p.getByLabel('Note', { exact: true }).click()
    await p.keyboard.type(text)
  }
  await page.bringToFront()
  await save(page)
  await other.bringToFront()
  await other.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(other.getByRole('dialog')).toContainText('Saved somewhere else')
  await other.getByRole('button', { name: 'Save as a copy' }).click()
  await expect(other.getByLabel('Note', { exact: true })).toContainText('from two')
  await expect(other.locator('.file-name small')).toContainText('Copied from')
  await page.reload()
  await expect(page.getByLabel('Note', { exact: true })).toContainText('from one')
})

test('folders, search, stars, trash, upload and download', async ({ browser, request }) => {
  test.setTimeout(120_000)
  const page = await visit(browser, await account(request, 'fol'))
  await make(page, 'Folder')
  await page.getByLabel('Name').fill('Work')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('button', { name: 'Open Work' }).click()
  await expect(page).toHaveURL(/folder=/)
  await page.locator('input[type=file]').setInputFiles([
    { name: 'hello.md', mimeType: 'text/markdown', buffer: Buffer.from('# Hi\n\nzebra text') },
    { name: 'data.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([1, 2, 3, 4]) },
    { name: 'red.png', mimeType: 'image/png', buffer: readFileSync('../e2e/fixtures/test-image-red.png') },
  ])
  await expect(page.locator('.card')).toHaveCount(3)
  await page.reload()
  await expect(page.locator('.card')).toHaveCount(3)

  const options = (name: string) => page.getByRole('button', { name: `Options for ${name}` })
  await options('data').click()
  const wait = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Download' }).click()
  const got = await wait
  expect(got.suggestedFilename()).toBe('data.bin')
  const chunks: Buffer[] = []
  for await (const c of await got.createReadStream()) chunks.push(c as Buffer)
  expect([...Buffer.concat(chunks)]).toEqual([1, 2, 3, 4])

  await options('hello').click()
  await page.getByRole('menuitem', { name: 'Add star' }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Starred' }).click()
  await expect(page.locator('.card')).toHaveCount(1)
  await page.getByRole('navigation').getByRole('button', { name: 'My Drive' }).click()
  await page.getByLabel('Search Drive').fill('zebra')
  await expect(page.locator('.card')).toHaveCount(1)
  await page.getByLabel('Search Drive').fill('')

  await options('Work').click()
  await page.getByRole('menuitem', { name: 'Move to trash' }).click()
  await expect(page.locator('.card')).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'Trash' }).click()
  await options('Work').click()
  await page.getByRole('menuitem', { name: 'Restore' }).click()
  await expect(page.locator('.card')).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'My Drive' }).click()
  await options('Work').click()
  await page.getByRole('menuitem', { name: 'Move to trash' }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Trash' }).click()
  await options('Work').click()
  await page.getByRole('menuitem', { name: 'Delete forever' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete forever' }).click()
  await expect(page.getByText('Trash is empty')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('navigation').getByRole('button', { name: 'Recent' }).click()
  await page.reload()
  await expect(page.getByText('No recent files')).toBeVisible()
})

test('board draws, saves and reopens', async ({ browser, request }) => {
  test.setTimeout(90_000)
  const page = await visit(browser, await account(request, 'brd'))
  const outside: string[] = []
  page.on('request', (r) => { if (/^https?:/.test(r.url()) && !new URL(r.url()).hostname.endsWith('localhost')) outside.push(r.url()) })
  await make(page, 'Board')
  await expect(page.locator('canvas.interactive')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('toolbar-rectangle').locator('..').click()
  await page.mouse.move(500, 350)
  await page.mouse.down()
  await page.mouse.move(700, 480, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('.file-name small')).toContainText('Unsaved')
  await save(page)
  await drive(page)
  await expect(page.locator('.cover img')).toBeVisible()
  await page.reload()
  await page.locator('.card-open').click()
  await expect(page.locator('canvas.interactive')).toBeVisible()
  await expect(page.locator('.file-name small')).toContainText('Saved')
  expect(outside).toEqual([])
})

for (const [app, noun] of [['Sheets', 'spreadsheet'], ['Slides', 'presentation'], ['Docs', 'document'], ['Vector', 'illustration'], ['CAD', 'drawing'], ['Video', 'video project']]) {
  test(`${app} saves to web10 and reopens`, async ({ browser, request }) => {
    test.setTimeout(180_000)
    const page = await visit(browser, await account(request, 'crf'))
    page.on('console', (m) => { if (/drive|holder/.test(m.text()) || m.type() === 'error') console.log(app, m.text().slice(0, 200)) })
    await make(page, app!)
    await ready(page)
    await save(page)
    await page.reload()
    await ready(page)
    await save(page)
    await page.getByRole('button', { name: 'History', exact: true }).click()
    await expect(page.getByRole('complementary').getByRole('listitem')).toHaveCount(2)
    await page.screenshot({ path: `../.context/drive/${app}.png` })
    await drive(page)
    await expect(page.getByRole('button', { name: `Open Untitled ${noun}` })).toBeVisible()
    // The editor address must never hold the web10 login.
    const cookies = await page.context().cookies('http://craft.localhost')
    expect(cookies.filter((c) => c.name === 'token')).toEqual([])
  })
}

test('a cell and a sentence survive web10 and reopening', async ({ browser, request }) => {
  test.setTimeout(240_000)
  const page = await visit(browser, await account(request, 'dat'))
  await make(page, 'Sheets')
  await ready(page)
  await inside(page, 'gridcraft', 'cell.set', { cell: 'A1', value: '1200' })
  await inside(page, 'gridcraft', 'cell.set', { cell: 'A2', value: '=A1*2' })
  await expect(page.locator('.file-name small')).toContainText('Unsaved')
  await save(page)
  await page.reload()
  await ready(page)
  expect(JSON.stringify(await inside(page, 'gridcraft', 'cell.get', { cell: 'A2' }))).toContain('2400')
  await page.screenshot({ path: '../.context/drive/Sheets-data.png' })
  await drive(page)
  await make(page, 'Docs')
  await ready(page)
  await inside(page, 'wordcraft', 'text.insert', { text: 'Owned by me' })
  await save(page)
  await page.reload()
  await ready(page)
  const text = await page.frames().find((f) => f.url().includes('/craft/wordcraft/'))!.evaluate(async () => JSON.stringify(await (window as any).wordcraft.docInspect({ text: true })))
  expect(text).toContain('Owned by me')
})

test('PDF uploads, opens and saves', async ({ browser, request }) => {
  test.setTimeout(180_000)
  const page = await visit(browser, await account(request, 'pdf'))
  const maker = await browser.newPage()
  await maker.setContent('<h1>Hello from web10 Drive</h1>')
  const buffer = await maker.pdf()
  await page.locator('input[type=file]').setInputFiles({ name: 'hello.pdf', mimeType: 'application/pdf', buffer })
  await page.getByRole('button', { name: 'Open hello' }).click()
  await ready(page)
  await save(page)
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByRole('complementary').getByRole('listitem')).toHaveCount(2)
  await page.screenshot({ path: '../.context/drive/PDF.png' })
})

test('a file posted to Social opens inside the post', async ({ browser, request }) => {
  test.setTimeout(240_000)
  const social = process.env.DRIVE_SOCIAL
  test.skip(!social, 'Set DRIVE_SOCIAL to a running web10 Social')
  const ada = await account(request, 'soc')
  const page = await visit(browser, ada)
  await make(page, 'Notes')
  const body = page.getByLabel('Note', { exact: true })
  await body.click()
  await page.keyboard.type('# Picnic plan')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Bring lemonade and a blanket.')
  await save(page)
  await rename(page, 'Picnic plan')
  await page.getByRole('button', { name: 'Share' }).click()
  await expect(page.getByText('Posting to Social turns the link on')).toBeVisible()
  const opened = page.context().waitForEvent('page')
  await page.getByRole('button', { name: 'Post to Social' }).click()
  const post = await opened
  await post.waitForURL(/compose=1/)
  await expect(page.getByRole('switch')).toBeChecked()
  // Sign in to Social the way a person does; the draft waits.
  const popup = page.context().waitForEvent('page')
  await post.getByRole('button', { name: /^(Log|Sign) in/ }).first().click()
  const auth = await popup
  for (let i = 0; !auth.isClosed() && i < 8; i++) {
    await auth.locator('[data-testid^=consent-approve]').first().click({ timeout: 8000 }).catch(() => undefined)
  }
  const sheet = post.getByTestId('new-post-sheet')
  await expect(sheet.getByTestId('composer-textarea')).toContainText(/\/notes\/|\/drive\/\?file=/, { timeout: 30_000 })
  await post.screenshot({ path: '../.context/drive/social-compose.png' })
  await sheet.getByRole('button', { name: 'Post', exact: true }).click()
  await expect(sheet).toHaveCount(0, { timeout: 30_000 })

  const link = page.url().replace(/&panel=.*/, '')
  const guest = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  await guest.goto(`${social}/u/${ada.username}`)
  await guest.getByRole('button', { name: 'Feed', exact: true }).or(guest.getByRole('tab', { name: 'Feed', exact: true })).first().click({ timeout: 30_000 })
  const embed = guest.getByTestId('drive-embed').first()
  await embed.scrollIntoViewIfNeeded({ timeout: 30_000 })
  const inner = guest.frameLocator('iframe[title="web10 Drive file"]').first()
  await expect(inner.getByText('Bring lemonade')).toBeVisible({ timeout: 30_000 })
  await expect(inner.getByRole('button')).toHaveCount(0)
  await guest.screenshot({ path: '../.context/drive/social-embed.png' })
  await guest.setViewportSize({ width: 375, height: 760 })
  await embed.scrollIntoViewIfNeeded()
  await guest.screenshot({ path: '../.context/drive/social-embed-mobile.png' })

  // Turning the link off closes the file in every post at once.
  await page.getByRole('switch').click()
  await expect(page.getByRole('switch')).not.toBeChecked()
  await guest.goto(`${link}${link.includes('?') ? '&' : '?'}embed=1`)
  await expect(guest.getByText('This file isn’t available')).toBeVisible()
})
