import { expect, test, type Page } from '@playwright/test'
import { layout } from '../learning/math/src/page.ts'
import { sourceOf } from '../learning/math/src/generate.ts'
import type { SheetRef, Side } from '../learning/sheets/course.ts'

const REF = { unit: 'M2', set: 'M2.1', sheet: 1 }

/** Draws a small "1" in the middle of an answer box, wherever it is on screen. */
async function writeIn(page: Page, side: Side, index: number, ref: SheetRef = REF, nth = 0) {
  const box = layout(ref, side)[index]!.boxes[nth]!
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

/** A device that cannot mark, so a person does. */
const noReader = (page: Page) => page.addInitScript(() => { delete (Navigator.prototype as unknown as { gpu?: unknown }).gpu })
const grownUp = async (page: Page) => {
  await page.getByRole('button', { name: /^(Grown-up check|Check the marks)$/ }).click()
  await page.getByRole('button', { name: 'I’m the grown-up' }).click()
}

test('web10 Math: write, check, correct and finish a sheet', async ({ page }) => {
  await noReader(page)
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1') && !r.url().startsWith('data:')) outside.push(r.url()) })
  await page.goto('/learning/math/?unit=M2')
  await page.getByRole('link', { name: 'Sheet M2.1-01, not started' }).click()
  await expect(page).toHaveURL(/sheet=M2\.1-01/)

  for (let i = 0; i < 6; i++) await writeIn(page, 'p1', i)
  await expect(ink(page)).toHaveCount(6)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(ink(page)).toHaveCount(5)
  await page.getByRole('button', { name: 'Redo' }).click()
  await page.getByRole('button', { name: 'Eraser' }).click()
  await writeIn(page, 'p1', 0)
  await expect(ink(page)).toHaveCount(5)
  await page.getByRole('button', { name: 'Pencil' }).click()
  await writeIn(page, 'p1', 0)

  await page.reload()
  await expect(ink(page)).toHaveCount(6)

  await page.getByTestId('next').click()
  await expect(page).toHaveURL(/side=p2/)
  for (let i = 0; i < 5; i++) await writeIn(page, 'p2', i)
  await page.getByTestId('next').click()
  await expect(page.getByRole('heading', { name: 'One question is empty' })).toBeVisible()
  await page.getByRole('button', { name: 'Check anyway' }).click()
  await grownUp(page)

  await page.getByRole('checkbox', { name: 'Question 2 is right' }).click()
  await expect(page.locator('.wrong-ring')).toHaveCount(1)
  await page.getByTestId('next').click()
  await expect(page.locator('.wrong-ring')).toHaveCount(1)
  await page.getByTestId('next').click()

  await expect(page.getByText('2 to fix.')).toBeVisible()
  await expect(page.locator('.answer')).toHaveCount(0)
  await page.getByTestId('next').click()
  await writeIn(page, 'p2', 5)
  await page.getByTestId('next').click()
  await grownUp(page)
  await page.getByRole('checkbox', { name: 'Question 2 is right' }).waitFor()
  await expect(page.locator('.wrong-ring')).toHaveCount(0)
  await page.getByTestId('next').click()
  await page.getByTestId('next').click()

  await expect(page.locator('#result')).toContainText('10 of 12 right first time')
  await page.getByRole('link', { name: 'Next sheet' }).click()
  await expect(page).toHaveURL(/sheet=M2\.1-02/)
  await expect(ink(page)).toHaveCount(0)
  await page.goBack()
  await expect(page.locator('#result')).toBeVisible()
  expect(outside).toEqual([])
})

test('web10 Math: a phone shows one question at a time', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/learning/math/?sheet=M2.1-01')
  await expect(page.getByText('Question 1 of 12')).toBeVisible()
  await writeIn(page, 'p1', 0)
  await page.getByTestId('next').click()
  await expect(page).toHaveURL(/q=2/)
  await writeIn(page, 'p1', 1)
  await expect(ink(page)).toHaveCount(2)
  await page.reload()
  await expect(page.getByText('Question 2 of 12')).toBeVisible()
  for (const path of ['?sheet=M2.1-01', '?unit=M4', '?print=M2.1-01&n=1']) {
    await page.goto(`/learning/math/${path}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
})

test('web10 Math: a resting palm does not write once a stylus is used', async ({ page }) => {
  await page.goto('/learning/math/?sheet=M2.1-01')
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

test('web10 Math: prints two sheets to a landscape Letter paper, then the answers', async ({ page }) => {
  await page.goto('/learning/math/?print=M3.2-01&n=4')
  const papers = page.locator('.paper-sheet')
  await expect(papers).toHaveCount(4)
  await expect(page.locator('.key-page')).toHaveCount(1)
  await expect(page.locator('.key-cover')).toHaveCount(1)
  const names = (i: number) => papers.nth(i).locator('.page').evaluateAll((pages) => pages.map((p) => p.getAttribute('aria-label')))
  expect(await names(0)).toEqual(['Sheet M3.2-01, front', 'Sheet M3.2-02, front'])
  // Turned on the short edge, each back lands behind its own front.
  expect(await names(1)).toEqual(['Sheet M3.2-02, back', 'Sheet M3.2-01, back'])
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(6)
  expect(new Set(pdf.match(/\/MediaBox \[[^\]]*\]/g))).toEqual(new Set(['/MediaBox [0 0 792 612]']))
  await page.getByRole('link', { name: 'Sheets', exact: true }).click()
  await expect(page.locator('.key-page')).toHaveCount(0)
  await page.getByRole('link', { name: 'Answer book' }).click()
  await expect(page.locator('.paper-sheet')).toHaveCount(0)
  await expect(page.locator('.key-page')).toHaveCount(1)
})

test('no answer shows on screen until a sheet is finished', async ({ page }) => {
  await noReader(page)
  for (const path of ['math/?sheet=M10.3-02', 'math/?sheet=M.A4', 'reading/?sheet=R1.T', 'reading/?sheet=R2.3-02&q=1']) {
    // Not from a button, and not from an old or guessed link.
    await page.goto(`/learning/${path}&answers=1&review=1`)
    await expect(page.getByTestId('page')).toBeVisible()
    await expect(page.locator('#print-layer :is(.key, .key-letters), .answer')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /answers/i })).toHaveCount(0)
    await expect(page.getByTestId('review')).toBeHidden()
  }
  await page.goto('/learning/math/?sheet=M2.1-01')
  await page.getByRole('link', { name: 'Print this sheet' }).click()
  await expect(page.locator('.paper-sheet')).toHaveCount(2)
  await expect(page.locator('.key-page')).toHaveCount(0)
  await page.getByRole('link', { name: 'Both' }).click()
  await expect(page.locator('.key-cover')).toBeVisible()
  await expect(page.locator('.key-page')).toBeHidden()

  // Finished, waiting for a person: still nothing until a grown-up says so.
  await fillSheet(page)
  await expect(page.getByText('Now ask a grown-up to check it.')).toBeVisible()
  await expect(page.locator('.answer, .right-mark')).toHaveCount(0)
  await page.getByTestId('next').click()
  await page.getByRole('button', { name: 'Not yet' }).click()
  await expect(page.locator('.answer')).toHaveCount(0)
  await grownUp(page)
  await expect(page.locator('.answer')).toHaveCount(6)
  await page.reload()
  await expect(page.locator('.answer')).toHaveCount(6)
  await page.getByTestId('review').click()
  await expect(page.locator('.answer')).toHaveCount(0)
  await grownUp(page)
  await page.getByTestId('next').click()
  await page.getByTestId('next').click()
  await page.getByRole('button', { name: 'Answers', exact: true }).click()
  await expect(page.locator('#print-layer .key')).not.toHaveCount(0)
  await page.getByRole('button', { name: 'Do it again' }).click()
  await expect(page.locator('#print-layer .key')).toHaveCount(0)
})

/** Answers every question, then marks the ones whose set is in `missed` as wrong. */
async function takeTest(page: Page, ref: SheetRef, missed: string[]) {
  await page.goto(`/learning/math/?sheet=${ref.set}`)
  for (const side of ['p1', 'p2'] as const) {
    const cells = layout(ref, side)
    for (let i = 0; i < cells.length; i++) for (let b = 0; b < cells[i]!.boxes.length; b++) await writeIn(page, side, i, ref, b)
    await page.getByTestId('next').click()
  }
  await grownUp(page)
  for (const side of ['p1', 'p2'] as const) {
    for (let i = 0; i < layout(ref, side).length; i++) {
      if (missed.includes(sourceOf(ref, side, i))) await page.getByRole('checkbox', { name: `Question ${i + 1} is right` }).click()
    }
    await page.getByTestId('next').click()
  }
}

test('web10 Math: an aptitude test suggests a comfortable first sheet', async ({ page }) => {
  await noReader(page)
  await page.goto('/learning/math/')
  await expect(page.locator('.aptitude a')).toHaveCount(6)
  await takeTest(page, { unit: 'M1', set: 'M.A1', sheet: 1 }, ['M2.6', 'M2.7', 'M2.9'])
  await expect(page.getByRole('heading', { name: 'Start at M2.5-01' })).toBeVisible()
  await expect(page.locator('.practice a')).toHaveCount(3)
  await page.goto('/learning/math/')
  await expect(page.getByTestId('continue')).toHaveText('Continue M2.5-01')
  await expect(page.locator('.path a[aria-current]')).toContainText('You are here')
})

test('web10 Math: a unit test passes, or names what to practice', async ({ page }) => {
  await noReader(page)
  const ref = { unit: 'M4', set: 'M4.T', sheet: 1 }
  await takeTest(page, ref, ['M4.3', 'M4.4'])
  await expect(page.getByRole('heading', { name: 'A little more practice first' })).toBeVisible()
  await expect(page.locator('.practice')).toContainText('M4.3 Minus 3')
  await page.getByRole('link', { name: 'Start practicing' }).click()
  await expect(page).toHaveURL(/sheet=M4\.3-/)
  await page.evaluate(() => localStorage.clear())
  await takeTest(page, { unit: 'M1', set: 'M1.T', sheet: 1 }, [])
  await expect(page.getByRole('heading', { name: 'Unit passed' })).toBeVisible()
  await page.getByRole('link', { name: 'Next unit' }).click()
  await expect(page).toHaveURL(/sheet=M2\.1-01/)
  await page.goto('/learning/math/')
  await expect(page.locator('.path a[data-passed]')).toHaveCount(1)
})

/** Stands in for the handwriting reader, which is a large download. It reads every answer as `reads[n]`. */
async function fakeReader(page: Page, reads: string[]) {
  await page.addInitScript((replies) => {
    Object.defineProperty(navigator, 'gpu', { value: {}, configurable: true })
    let n = 0
    Object.assign(window, { asked: 0, Worker: class {
      onmessage?: (event: { data: unknown }) => void
      postMessage({ id }: { id: number }) {
        const text = replies[n++] ?? ''
        Object.assign(window, { asked: n })
        setTimeout(() => this.onmessage?.({ data: text === 'fail' ? { type: 'failed', message: 'no' } : { type: 'read', id, text } }))
      }
      terminate() { this.onmessage = undefined }
    } })
  }, reads)
}

const answersOf = (ref: SheetRef) => (['p1', 'p2'] as const).flatMap((side) => layout(ref, side).flatMap((cell) => cell.boxes.map((box) => String(box.answer))))

async function fillSheet(page: Page) {
  await page.goto('/learning/math/?sheet=M2.1-01')
  for (let i = 0; i < 6; i++) await writeIn(page, 'p1', i)
  await page.getByTestId('next').click()
  for (let i = 0; i < 6; i++) await writeIn(page, 'p2', i)
  await page.getByTestId('next').click()
}

test('web10 Math: the device marks a finished sheet, and a person has the last word', async ({ page }) => {
  const reads = answersOf(REF)
  reads[1] = '97'
  reads[2] = 'unreadable'
  await fakeReader(page, [...reads, reads[2]!])
  await fillSheet(page)
  await expect(page.locator('.wrong-ring')).toHaveCount(0)
  // Offered as soon as the sheet is done.
  await expect(page.getByText('about 1.3 GB')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(0)
  await page.getByRole('button', { name: 'Download' }).click()

  await expect(page.getByText('2 to look at.')).toBeVisible()
  await expect(page.locator('.wrong-ring')).toHaveCount(2)
  await expect(page.locator('.read-as')).toHaveText(['read 97', 'can’t read'])
  // The student sees the marks, not the answers, and cannot change them.
  await expect(page.locator('.right-mark')).toHaveCount(4)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  expect(await page.locator('.answer').allTextContents()).toEqual(['read 97', 'can’t read'])
  await expect(page.getByTestId('mark')).toBeHidden()
  await grownUp(page)
  await expect(page.locator('.answer')).toHaveCount(6)
  await expect(page.locator('.read-as')).toHaveText([' · read 97', ' · can’t read'])
  // A misreading: the person says question 2 is right.
  await page.getByRole('checkbox', { name: 'Question 2 is right' }).click()
  await expect(page.locator('.read-as')).toHaveCount(1)
  await page.getByTestId('next').click()
  await page.getByTestId('next').click()

  // Only the corrected question is read again, without asking.
  await expect(page.getByText('One to fix.')).toBeVisible()
  await page.getByTestId('next').click()
  await expect(page.getByText('1 to look at.')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(13)
  await expect(page.locator('.wrong-ring')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Fix mistakes' })).toHaveCount(0)
  await page.getByTestId('next').click()
  await expect(page.getByTestId('next')).toHaveText('Fix mistakes')
  await page.getByRole('button', { name: 'Front' }).click()
  await grownUp(page)
  await expect(page.getByRole('checkbox', { name: 'Question 2 is right' })).toBeChecked()
})

test('web10 Math: marking falls back to a person when the device cannot read', async ({ page }) => {
  await fakeReader(page, ['fail'])
  await fillSheet(page)
  await page.getByRole('button', { name: 'Not now' }).click()
  await page.getByTestId('mark').click()
  await page.getByRole('button', { name: 'Download' }).click()
  await expect(page.getByText('This device could not mark it.')).toBeVisible()
  await grownUp(page)
  await page.getByRole('checkbox', { name: 'Question 1 is right' }).click()
  await expect(page.locator('.wrong-ring')).toHaveCount(1)
  await expect(page.getByTestId('next')).toBeEnabled()
})
