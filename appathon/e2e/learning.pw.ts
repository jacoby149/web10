import { expect, test } from '@playwright/test'

test('web10 Learning opens each subject and comes back', async ({ page }) => {
  await page.goto('/learning/')
  for (const subject of ['Math', 'Reading']) {
    await page.getByRole('link', { name: subject }).click()
    await expect(page.getByRole('heading', { name: `web10 ${subject}` })).toBeVisible()
    await page.getByRole('link', { name: 'web10 Learning' }).click()
    await expect(page.getByRole('heading', { name: 'web10 Learning' })).toBeVisible()
  }
  await page.setViewportSize({ width: 375, height: 667 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})
