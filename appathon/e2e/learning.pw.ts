import { expect, test } from '@playwright/test'

test('web10 Learning shows the whole curriculum and opens units and tests', async ({ page }) => {
  await page.goto('/learning/')
  await expect(page.locator('[data-subject="math"] .path li')).toHaveCount(22)
  await expect(page.locator('[data-subject="reading"] .path li')).toHaveCount(18)
  await expect(page.locator('.path li.planned a')).toHaveCount(0)

  await page.getByRole('link', { name: 'First Steps in Adding' }).click()
  await expect(page).toHaveURL(/\/math\/\?unit=M2/)
  await page.getByRole('link', { name: 'web10 Math' }).click()
  await expect(page.getByRole('heading', { name: 'The whole curriculum' })).toBeVisible()
  await page.getByRole('link', { name: 'web10 Learning' }).click()

  await page.locator('[data-subject="reading"] .aptitude a').first().click()
  await expect(page.getByText('Leave out anything')).toBeVisible()

  await page.setViewportSize({ width: 375, height: 667 })
  for (const path of ['', 'math/', 'reading/', 'math/?unit=M2', 'reading/?sheet=R3.T']) {
    await page.goto(`/learning/${path}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(375)
  }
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
