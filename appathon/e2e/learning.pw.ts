import { expect, test, type Page } from '@playwright/test'

const narrow = async (page: Page, paths: string[]) => {
  await page.setViewportSize({ width: 375, height: 700 })
  for (const path of paths) {
    await page.goto(`/learning/${path}`)
    await page.waitForTimeout(100)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(375)
  }
}
const add = async (page: Page, name: string) => {
  await page.getByLabel('Student’s first name').fill(name)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}
/** Marks the paper sheet that is open. */
const markPaper = async (page: Page, minutes: string, wrong = 0) => {
  await page.getByLabel('Minutes it took').fill(minutes)
  await page.getByLabel('Minutes it took').press('Enter')
  for (let i = 0; i < wrong; i++) await page.getByRole('checkbox').nth(i).click()
  await page.getByTestId('next').click()
  await page.getByTestId('next').click()
}

test('web10 Learning guides a new student from level to done for today', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1') && !r.url().startsWith('data:')) outside.push(r.url()) })
  await page.goto('/learning/')
  await expect(page.getByRole('button', { name: 'Sign in to start' })).toBeVisible()
  await page.getByRole('link', { name: 'Try it first' }).click()
  await add(page, 'Sam')
  await expect(page.locator('.keep')).toContainText('Sam’s work is only on this device')
  await page.getByRole('link', { name: 'Start Math' }).click()
  await expect(page.locator('.levels li')).toHaveCount(7)
  await page.getByRole('button', { name: /Just learning to count/ }).click()
  await expect(page.locator('.today').first()).toContainText('M1.1-01')

  // A packet of five to begin with, made smaller for this student.
  await expect(page.locator('.plan-items li')).toHaveCount(5)
  await expect(page.locator('.plan-items li').first()).toContainText('M1.1-01to M1.1-05')
  await page.getByRole('link', { name: 'Plan settings' }).click()
  const picked = (group: string) => page.getByRole('group', { name: group }).locator('[aria-pressed="true"]')
  await expect(picked('Double-sided sheets a day')).toHaveText('5')
  await expect(page.locator('.panel-card')).toContainText('minutes a day')
  await expect(page.getByRole('group', { name: 'Double-sided sheets a day' }).getByRole('button')).toHaveCount(10)
  await expect(page.getByRole('group', { name: 'Standard' }).locator('[aria-pressed="true"]')).toHaveText('5')
  await page.getByRole('group', { name: 'Light' }).getByRole('button', { name: '2', exact: true }).click()
  await expect(picked('Double-sided sheets a day')).toHaveText('2')
  await page.getByRole('link', { name: 'Sam', exact: true }).click()

  await page.getByRole('link', { name: 'Print today’s packet' }).click()
  await expect(page.getByRole('heading', { name: 'Sheets for Sam' })).toBeVisible()
  // A cover and two sheets take two papers.
  await expect(page.locator('.paper-sheet')).toHaveCount(4)
  await expect(page.getByLabel('Cover, day 1')).toContainText('Sam')
  await expect(page.getByLabel('Cover, day 1')).toContainText('M1.1-02')
  await page.goBack()

  // Paper results flow from one sheet to the next without going back to a list.
  await page.getByRole('link', { name: 'Enter paper results' }).click()
  await markPaper(page, '0.5')
  await expect(page.locator('#result')).toContainText('1 of 2 done today')
  await page.getByRole('link', { name: 'Next sheet' }).click()
  await expect(page).toHaveURL(/M1\.1-02/)
  await markPaper(page, '60')
  await expect(page.locator('#result')).toContainText('We’ll look at it again when this plan ends')
  await page.getByRole('link', { name: 'See progress' }).click()

  await expect(page.getByRole('heading', { name: 'Done for today' })).toBeVisible()
  await expect(page.locator('.today').first()).toContainText('Up next')
  await expect(page.locator('.projection')).toHaveAttribute('aria-label', /finished around/)
  await expect(page.locator('.results tbody tr')).toHaveCount(2)
  await expect(page.locator('.results')).toContainText('Shaky')
  // The week's plan is fixed: the shaky sheet is done, and the next new one is up.
  await expect(page.locator('.plan-items [data-done]')).toHaveCount(1)
  await expect(page.locator('.plan-items [aria-current]')).toContainText('M1.1-03')

  // Plan size lives on its own page, and waits for the next plan.
  await page.getByRole('link', { name: 'Plan settings' }).click()
  await page.getByRole('button', { name: '3', exact: true }).click()
  await expect(page.getByRole('status').last()).toContainText('starts with the next plan')
  await page.reload()
  await expect(picked('Double-sided sheets a day')).toHaveText('3')
  await page.getByRole('link', { name: 'Sam', exact: true }).click()
  await expect(page.locator('.plan-items li').first()).toContainText('M1.1-01to M1.1-02')
  await expect(page.locator('.projection')).toBeVisible()

  // Paper with two low sheets, then the week runs out.
  for (const wrong of [3, 3]) {
    await page.getByRole('link', { name: 'Enter paper results' }).click()
    await markPaper(page, '0.5', wrong)
    await page.getByRole('link', { name: 'See progress' }).click()
  }
  await page.clock.install({ time: Date.now() + 8 * 86_400_000 })
  await page.reload()
  await expect(page.locator('.look-back')).toContainText('starts again from day 2')
  await expect(page.locator('.tags')).toContainText('A hard day')
  await expect(page.locator('.plan-items li')).toHaveCount(5)
  await expect(page.locator('.plan-items li').first()).toContainText('Again, then new')
  await page.getByRole('link', { name: 'Print the week' }).click()
  await expect(page.getByRole('heading', { name: 'The week for Sam' })).toBeVisible()
  // Five packets, each a cover and three sheets on two papers with two sides each.
  await expect(page.getByLabel(/^Cover, day/)).toHaveCount(5)
  await expect(page.locator('.paper-sheet')).toHaveCount(20)
  const labels = (i: number) => page.locator('.paper-sheet').nth(i).locator('.page').evaluateAll((pages) => pages.map((p) => p.getAttribute('aria-label')))
  // Cut, with the left pile on top: cover, first, second, third.
  expect(await labels(0)).toEqual(['Cover, day 1', expect.stringMatching(/-04, front$/)])
  expect(await labels(1)).toEqual([expect.stringMatching(/-04, back$/)])
  expect(await labels(2)).toEqual([expect.stringMatching(/-03, front$/), expect.stringMatching(/-05, front$/)])
  // Fifteen sheets have thirty sides, eight to a page, after the answer book's own cover.
  await expect(page.locator('.key-cover')).toContainText('Answer book')
  await expect(page.locator('.key-cover')).toContainText('Day 5')
  await expect(page.locator('.key-page')).toHaveCount(4)
  await expect(page.locator('.key-page').first()).toBeHidden()
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(25)
  await page.setViewportSize({ width: 375, height: 700 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goBack()

  // Why, and a grown-up's own choice.
  await page.getByRole('link', { name: 'See why' }).click()
  await expect(page.locator('[data-start-here]')).toContainText('Day 2')
  await expect(page.locator('.checks [data-hit]').first()).toContainText('Day 2 was 63%')
  await expect(page.locator('.checks > li')).toHaveCount(4)

  // How much comes back is set for each student.
  await page.getByRole('link', { name: 'Change it for Sam' }).click()
  await page.getByRole('button', { name: 'Less', exact: true }).click()
  await expect(picked('How much repeating')).toHaveText('Less')
  await expect(page.locator('.panel-card')).toContainText('a day under 70%')
  await page.setViewportSize({ width: 375, height: 700 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('link', { name: 'Sam', exact: true }).click()
  await page.getByRole('link', { name: 'See why' }).click()
  await page.getByText('Choose something else').click()
  await page.getByRole('button', { name: /^No repeats/ }).click()
  await expect(page.locator('.lead').first()).toContainText('You chose this. No repeats')
  await page.setViewportSize({ width: 375, height: 700 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('link', { name: 'Sam', exact: true }).click()
  await expect(page.locator('.plan-items [data-repeat]')).toHaveCount(0)

  // A grown-up can move a student, and everyone keeps their own place.
  await page.goto('/learning/math/?unit=M5')
  await page.getByRole('button', { name: 'Move Sam to M5.2' }).click()
  await page.goto('/learning/')
  await expect(page.locator('.today').first()).toContainText('M5.2-01')
  await page.getByRole('link', { name: 'Add or manage students' }).click()
  await add(page, 'Mia')
  await expect(page.locator('.results')).toHaveCount(0)
  await page.goto('/learning/')
  await expect(page.locator('.student-row')).toHaveCount(2)

  await narrow(page, ['', '?view=students', '?view=curriculum'])
  await page.goto('/learning/')
  await page.locator('.student-row').first().getByRole('link', { name: 'See progress' }).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.goto('/learning/?view=students')
  await page.getByRole('button', { name: 'Remove Mia' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.locator('.students li')).toHaveCount(1)
  // Nothing leaves the device until a grown-up asks to save on web10.
  expect(outside).toEqual([])
})

test('web10 Learning keeps sheets finished before students and plans existed', async ({ page }) => {
  await page.goto('/learning/')
  await page.evaluate(() => {
    localStorage.setItem('web10-learning:students', JSON.stringify([{ id: 'sabc12345', name: 'Ana' }]))
    const work = { v: 2, generator: 1, phase: 'done', ms: 30000, ink: { p1: [], p2: [] }, wrong: [], first: null, history: [{ at: '2026-12-28T10:00:00Z', right: 12, total: 12, ms: 30000 }] }
    localStorage.setItem('web10-math:v2:sabc12345:M2.1-01', JSON.stringify(work))
  })
  await page.reload()
  await expect(page.locator('.today').first()).toContainText('M2.1-02')
})

test('web10 Learning shows the whole curriculum and opens units', async ({ page }) => {
  await page.goto('/learning/')
  await page.getByRole('link', { name: 'See everything we teach' }).click()
  await expect(page.locator('[data-subject="math"] .path li')).toHaveCount(22)
  await expect(page.locator('[data-subject="reading"] .path li')).toHaveCount(18)
  await expect(page.locator('.path li.planned a')).toHaveCount(0)
  await page.getByRole('link', { name: 'First Steps in Adding' }).click()
  await expect(page).toHaveURL(/\/math\/\?unit=M2/)
  await narrow(page, ['', 'math/', 'reading/', 'math/?unit=M2', 'reading/?sheet=R3.T'])
})

test('web10 Learning ships App Store manifest and icon assets', async ({ request }) => {
  const manifestRes = await request.get('/learning/manifest.json')
  expect(manifestRes.status()).toBe(200)
  const manifest = await manifestRes.json()
  expect(manifest.name).toBe('web10 Learning')
  expect(manifest.icons.map((icon: { src: string }) => icon.src)).toEqual([
    'icon.svg',
    'icon-192.png',
    'icon-512.png',
  ])
  for (const asset of ['icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
    const res = await request.get(`/learning/${asset}`)
    expect(res.status(), asset).toBe(200)
  }
})

test('web10 Learning uses the shared account card, without scores or group identities', async ({ page }) => {
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = `${b64({ alg: 'HS256' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  await page.route('**/v3/query', (r) => r.fulfill({ json: { rows: [] } }))
  await page.goto('/learning/')
  const panel = page.locator('#web10-account-panel')
  await page.locator('#web10-account-open').click()
  await expect(panel).toContainText('Private to you')
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.reload()
    await page.locator('#web10-account-open').click()
    const [ink, paper] = await panel.evaluate((el) => { const s = getComputedStyle(el); return [s.color, s.backgroundColor].map((c) => Number(c.match(/\d+/)![0])) })
    expect(Math.abs(ink! - paper!), colorScheme).toBeGreaterThan(150)
  }
  await expect(panel.getByRole('button', { name: 'Sign in with web10' })).toBeVisible()
  await page.keyboard.press('Escape')

  // Signed in to web10, but Learning has not been allowed to save yet.
  await page.context().addCookies([{ name: 'token', value: token, url: page.url() }])
  await page.goto('/learning/?view=try')
  await add(page, 'Sam')
  await expect(page.locator('.keep').getByRole('button', { name: 'Turn on saving' })).toBeVisible()
  await page.locator('#web10-account-open').click()
  await expect(panel).toContainText('@alice')
  await expect(panel).toContainText('Learning is not saving yet')
  await expect(panel).not.toContainText(/leaderboard|Switch identity/i)
  await panel.getByRole('button', { name: 'Students' }).click()
  await expect(page.getByRole('heading', { name: 'Students' })).toBeVisible()
  await expect(page.locator('#web10-account-open')).toBeVisible()
})
