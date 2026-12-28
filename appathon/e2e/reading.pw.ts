import { expect, test, type Page } from '@playwright/test'
import { layout } from '../learning/reading/src/page.ts'
import { sample } from '../learning/reading/src/letters.ts'
import type { Side } from '../learning/sheets/course.ts'

const FIRST = { level: 3, sheet: 1 }

/** Follows the gray letters of one question with the mouse. */
async function trace(page: Page, side: Side, index: number, ref = FIRST) {
  const cell = layout(ref, side)[index]!
  const strokes = cell.writing.flatMap(({ letters, traced }) => letters.flatMap((l, i) => (traced[i] ? l.strokes : [])))
  for (const stroke of strokes) {
    const points = await page.getByTestId('page').evaluate((el, list) => {
      const matrix = (el as unknown as SVGSVGElement).getScreenCTM()!
      return list.map(([x, y]) => { const p = new DOMPoint(x, y).matrixTransform(matrix); return [p.x, p.y] as [number, number] })
    }, sample(stroke, 3).concat([stroke.at(-1)!]))
    await page.mouse.move(...points[0]!)
    await page.mouse.down()
    for (const point of points.slice(1)) await page.mouse.move(...point)
    await page.mouse.up()
  }
}

const ink = (page: Page) => page.locator('#ink-layer path')

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const said: string[] = []
    Object.assign(window, { said })
    speechSynthesis.speak = (u) => { said.push(u.text) }
  })
})
const said = (page: Page) => page.evaluate(() => (window as unknown as { said: string[] }).said)

test('web10 Reading: trace, listen, try again and finish a sheet', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1') && !r.url().startsWith('data:')) outside.push(r.url()) })
  await page.goto('/learning/reading/')
  await page.getByRole('link', { name: 'Sheet 1, not started' }).click()

  await page.locator('.speaker').first().click()
  expect(await said(page)).toEqual(['leg'])
  await expect(ink(page)).toHaveCount(0)

  await trace(page, 'a', 0)
  await trace(page, 'a', 1)
  await page.getByTestId('next').click()
  for (let i = 0; i < 3; i++) await trace(page, 'b', i)
  await page.getByTestId('next').click()
  await expect(page.getByRole('heading', { name: 'One is not traced yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Go back' }).click()
  await trace(page, 'b', 3)
  await page.getByTestId('next').click()

  await expect(page.getByText('Grown-ups: listen')).toBeVisible()
  await expect(page.locator('.wrong-ring')).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Question 2 is right' }).click()
  await page.getByTestId('next').click()
  await page.getByTestId('next').click()
  await expect(page.getByText('One to try again.')).toBeVisible()
  await page.getByTestId('next').click()
  // Tried again, so it comes back unmarked for the grown-up to judge.
  await expect(page.getByRole('checkbox', { name: 'Question 2 is right' })).toBeChecked()
  await page.getByTestId('next').click()
  await page.getByTestId('next').click()
  await expect(page.locator('#result')).toContainText('5 of 6 right first time')
  await expect(page.locator('#result')).not.toContainText('goal')
  expect(outside).toEqual([])
})

test('web10 Reading: a phone shows the sentence above a full-width writing box', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  const ref = { level: 3, sheet: 171 }
  await page.goto('/learning/reading/?sheet=3-171')
  await expect(page.locator('#aside')).toBeVisible()
  await page.getByRole('button', { name: 'Hear it' }).click()
  expect(await said(page)).toEqual(['The cat is sad.'])
  await trace(page, 'a', 0, ref)
  await expect(ink(page)).not.toHaveCount(0)
  await page.getByTestId('next').click()
  await expect(page).toHaveURL(/q=2/)
  for (const path of ['?sheet=3-171&q=1', '?level=3', '?print=3-001&n=1']) {
    await page.goto(`/learning/reading/${path}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
})

test('web10 Reading: prints one page per side with no answer pages or speakers', async ({ page }) => {
  await page.goto('/learning/reading/?print=3-001&n=5')
  await expect(page.locator('.pages > .page')).toHaveCount(10)
  await expect(page.locator('.key-page, .speaker')).toHaveCount(0)
  await expect(page.getByTestId('toggle-key')).toHaveCount(0)
  for (const format of ['Letter', 'A4']) {
    const pdf = (await page.pdf({ format })).toString('latin1')
    expect(pdf.match(/\/Type \/Page\b/g), format).toHaveLength(10)
  }
})
