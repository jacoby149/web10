import { expect, test, type Page } from '@playwright/test'
import { layout } from '../learning/math/src/page.ts'
import type { Side } from '../learning/sheets/course.ts'

const REF = { level: 4, sheet: 71 }

/** Draws a small "1" in the middle of an answer box, wherever it is on screen. */
async function writeIn(page: Page, side: Side, index: number, ref = REF) {
  const box = layout(ref, side)[index]!.boxes[0]!
  const at = await page.getByTestId('page').evaluate((el, b) => {
    const matrix = (el as unknown as SVGSVGElement).getScreenCTM()!
    const top = new DOMPoint(b.x + b.w / 2, b.y + 4).matrixTransform(matrix)
    const bottom = new DOMPoint(b.x + b.w / 2, b.y + b.h - 4).matrixTransform(matrix)
    return { x: top.x, y: top.y, endX: bottom.x, endY: bottom.y }
  }, box)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.endX, at.endY, { steps: 6 })
  await page.mouse.up()
}

const ink = (page: Page) => page.locator('#ink-layer path')

test('web10 Math: write, check, correct and finish a sheet', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1') && !r.url().startsWith('data:')) outside.push(r.url()) })
  await page.goto('/learning/math/')
  await page.getByRole('link', { name: 'Sheet 71, not started' }).click()
  await expect(page).toHaveURL(/sheet=4-071/)

  for (let i = 0; i < 6; i++) await writeIn(page, 'a', i)
  await expect(ink(page)).toHaveCount(6)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(ink(page)).toHaveCount(5)
  await page.getByRole('button', { name: 'Redo' }).click()
  await page.getByRole('button', { name: 'Eraser' }).click()
  await writeIn(page, 'a', 0)
  await expect(ink(page)).toHaveCount(5)
  await page.getByRole('button', { name: 'Pencil' }).click()
  await writeIn(page, 'a', 0)

  await page.reload()
  await expect(ink(page)).toHaveCount(6)

  await page.getByTestId('next').click()
  await expect(page).toHaveURL(/side=b/)
  for (let i = 0; i < 5; i++) await writeIn(page, 'b', i)
  await page.getByTestId('next').click()
  await expect(page.getByRole('heading', { name: 'One question is empty' })).toBeVisible()
  await page.getByRole('button', { name: 'Check anyway' }).click()

  await page.getByRole('checkbox', { name: 'Question 2 is right' }).click()
  await expect(page.locator('.wrong-ring')).toHaveCount(1)
  await page.getByTestId('next').click()
  await expect(page.locator('.wrong-ring')).toHaveCount(1)
  await page.getByTestId('next').click()

  await expect(page.getByText('2 to fix.')).toBeVisible()
  await expect(page.locator('.answer')).toHaveCount(0)
  await page.getByTestId('next').click()
  await writeIn(page, 'b', 5)
  await page.getByTestId('next').click()
  await page.getByRole('checkbox', { name: 'Question 2 is right' }).waitFor()
  await expect(page.locator('.wrong-ring')).toHaveCount(0)
  await page.getByTestId('next').click()
  await page.getByTestId('next').click()

  await expect(page.locator('#result')).toContainText('10 of 12 right first time')
  await page.getByRole('link', { name: 'Next sheet' }).click()
  await expect(page).toHaveURL(/sheet=4-072/)
  await expect(ink(page)).toHaveCount(0)
  await page.goBack()
  await expect(page.locator('#result')).toBeVisible()
  expect(outside).toEqual([])
})

test('web10 Math: a phone shows one question at a time', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/learning/math/?sheet=4-071')
  await expect(page.getByText('Question 1 of 12')).toBeVisible()
  await writeIn(page, 'a', 0)
  await page.getByTestId('next').click()
  await expect(page).toHaveURL(/q=2/)
  await writeIn(page, 'a', 1)
  await expect(ink(page)).toHaveCount(2)
  await page.reload()
  await expect(page.getByText('Question 2 of 12')).toBeVisible()
  for (const path of ['?sheet=4-071', '?level=6', '?print=4-071&n=1']) {
    await page.goto(`/learning/math/${path}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
})

test('web10 Math: a resting palm does not write once a stylus is used', async ({ page }) => {
  await page.goto('/learning/math/?sheet=4-071')
  const draw = (pointerType: string, pointerId: number) => page.getByTestId('page').evaluate((el, init) => {
    el.setPointerCapture = () => undefined
    const r = el.getBoundingClientRect()
    const fire = (type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { ...init, bubbles: true, button: 0, clientX: r.x + x, clientY: r.y + 200 }))
    fire('pointerdown', 100); fire('pointermove', 140); fire('pointerup', 140)
  }, { pointerType, pointerId })
  await draw('touch', 1)
  await expect(ink(page)).toHaveCount(1)
  await draw('pen', 2)
  await draw('touch', 3)
  await expect(ink(page)).toHaveCount(2)
})

test('web10 Math: prints one page per side, then the answers', async ({ page }) => {
  await page.goto('/learning/math/?print=5-011&n=5')
  await expect(page.locator('.pages > .page')).toHaveCount(10)
  await expect(page.locator('.key-page')).toHaveCount(3)
  for (const format of ['Letter', 'A4']) {
    const pdf = (await page.pdf({ format, preferCSSPageSize: false })).toString('latin1')
    expect(pdf.match(/\/Type \/Page\b/g), format).toHaveLength(13)
  }
  await page.getByTestId('toggle-key').click()
  await expect(page.locator('.key-page')).toHaveCount(0)
})
