import { expect, test, type Page } from '@playwright/test'
import { layout } from '../learning/reading/src/page.ts'
import { sample } from '../learning/reading/src/letters.ts'
import type { Side } from '../learning/sheets/course.ts'

const FIRST = { unit: 'R1', set: 'R1.1', sheet: 1 }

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

const grownUp = async (page: Page) => {
  await page.getByRole('button', { name: 'Grown-up check' }).click()
  await page.getByRole('button', { name: 'I’m the grown-up' }).click()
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
  await page.goto('/learning/reading/?unit=R1')
  await page.getByRole('link', { name: 'Sheet R1.1-01, not started' }).click()

  await page.locator('.speaker').first().click()
  expect(await said(page)).toEqual(['leg'])
  await expect(ink(page)).toHaveCount(0)

  await trace(page, 'p1', 0)
  await trace(page, 'p1', 1)
  await page.getByTestId('next').click()
  for (let i = 0; i < 3; i++) await trace(page, 'p2', i)
  await page.getByTestId('next').click()
  await expect(page.getByRole('heading', { name: 'One is not traced yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Go back' }).click()
  await trace(page, 'p2', 3)
  await page.getByTestId('next').click()

  await expect(page.getByText('read each one aloud to a grown-up')).toBeVisible()
  await grownUp(page)
  await expect(page.getByText('Grown-ups: listen')).toBeVisible()
  await expect(page.locator('.wrong-ring')).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Question 2 is right' }).click()
  await page.getByTestId('next').click()
  await page.getByTestId('next').click()
  await expect(page.getByText('One to try again.')).toBeVisible()
  await page.getByTestId('next').click()
  await grownUp(page)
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
  const ref = { unit: 'R3', set: 'R3.3', sheet: 1 }
  await page.goto('/learning/reading/?sheet=R3.3-01')
  await expect(page.locator('#aside')).toBeVisible()
  await page.getByRole('button', { name: 'Hear it' }).click()
  expect(await said(page)).toEqual(['The cat is sad.'])
  await trace(page, 'p1', 0, ref)
  await expect(ink(page)).not.toHaveCount(0)
  await page.getByTestId('next').click()
  await expect(page).toHaveURL(/q=2/)
  for (const path of ['?sheet=R3.3-01&q=1', '?unit=R3', '?print=R1.1-01&n=1']) {
    await page.goto(`/learning/reading/${path}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
})

test('web10 Reading: prints two sheets to a paper with an answer key and no speakers', async ({ page }) => {
  await page.goto('/learning/reading/?print=R1.1-01&n=4')
  await expect(page.locator('.paper-sheet .page')).toHaveCount(8)
  await expect(page.locator('.speaker')).toHaveCount(0)
  await expect(page.locator('.key-page .page')).toHaveCount(8)
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(6)
})
