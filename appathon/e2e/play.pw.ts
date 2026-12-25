import { expect, test, type Page } from '@playwright/test'

const GAMES = ['tetris', 'minesweeper', 'solitaire', 'spider', 'brick-breaker', 'bubble-shooter', 'diggity-run', 'dreamcast-rpg', 'math-run']
const ART = ['voxel-painter', 'painter-studio', 'art-toys']
const PAGES = [...GAMES.map((name) => `/games/${name}/`), ...ART.map((name) => `/art/${name}/`)]
const SURFACE: Record<string, string> = {
  tetris: '#tetris-canvas', minesweeper: '#mine-grid', solitaire: '#solitaire-board', spider: '#spider-board', 'brick-breaker': '#breaker-canvas',
  'bubble-shooter': '#bubble-canvas', 'diggity-run': '#diggity-canvas', 'dreamcast-rpg': '#dc-canvas', 'math-run': '#math-canvas',
  'voxel-painter': '#voxel-canvas', 'painter-studio': '#paint-canvas', 'art-toys': '#toy-canvas',
}

for (const viewport of [{ width: 375, height: 667 }, { width: 375, height: 812 }, { width: 1280, height: 720 }]) {
  test(`everything is playable without scrolling at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    for (const path of PAGES) {
      await page.goto(path)
      const box = (await page.locator(SURFACE[path.split('/')[2]!]!).boundingBox())!
      expect(box.y, path).toBeLessThan(viewport.height / 2)
      expect(box.y + box.height, path).toBeLessThanOrEqual(viewport.height + 1)
      const clipped = await page.evaluate(() => [...document.querySelectorAll('button')].filter((button) => {
        const { left, right, bottom, width } = button.getBoundingClientRect()
        return width > 0 && (left < -1 || right > innerWidth + 1 || bottom > innerHeight + 1)
      }).map((button) => button.id || button.className || button.textContent))
      expect(clipped, path).toEqual([])
      await expect(page.locator('.brand')).toContainText('web10')
      expect(await page.locator('body').innerText()).not.toMatch(/appathon|fixture|assistant/i)
    }
    expect(errors).toEqual([])
  })
}

test('help lives in the URL and back closes it', async ({ page }) => {
  await page.goto('/games/tetris/')
  await page.getByRole('button', { name: 'How to play' }).click()
  await expect(page).toHaveURL(/view=how-to-play/)
  await page.reload()
  await expect(page.locator('#help')).toBeVisible()
  await page.locator('#help').getByRole('button', { name: 'Play' }).click()
  await expect(page.locator('#help')).toBeHidden()
  await expect(page).toHaveURL(/view=play/)
})

test('the shelf links to every game and tool', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.tile')).toHaveCount(10)
  await page.getByRole('link', { name: 'Minesweeper' }).click()
  await expect(page).toHaveURL(/games\/minesweeper/)
  await page.getByRole('link', { name: 'web10 games' }).click()
  await page.getByRole('link', { name: 'Art', exact: true }).click()
  await expect(page.locator('.tile')).toHaveCount(3)
})

test('contracts stay available to assistants', async ({ page }) => {
  for (const path of PAGES) {
    const response = await page.request.get(`${path}assistant-contract.json`)
    const contract = await response.json()
    expect(contract.persistence, path).toBe(false)
    if (path === '/games/diggity-run/') expect(contract.network_access, path).toBe('user-initiated')
    else expect(contract.network_access, path).toBe(false)
  }
})

test('Tetris: drop, pause, restart; an Escaped confirm keeps the game', async ({ page }) => {
  await page.goto('/games/tetris/')
  const score = page.locator('#tetris-score')
  await page.keyboard.press('Space')
  await expect(score).not.toHaveText('0')
  await page.getByRole('button', { name: 'Restart' }).click()
  await page.getByRole('button', { name: 'Start over' }).click()
  await expect(score).toHaveText('0')
  await page.getByRole('button', { name: 'B Drop' }).click()
  await expect(score).not.toHaveText('0')
  await page.getByRole('button', { name: 'Restart' }).click()
  await page.keyboard.press('Escape')
  await expect(score).not.toHaveText('0')
  await page.keyboard.press('p')
  await expect(page.locator('#tetris-overlay')).toBeVisible()
  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.locator('#tetris-overlay')).toBeHidden()
})

test('Tetris: holding a direction slides the piece', async ({ page }) => {
  await page.goto('/games/tetris/')
  const down = (await page.getByRole('button', { name: 'Soft drop' }).boundingBox())!
  await page.mouse.move(down.x + 20, down.y + 20)
  await page.mouse.down()
  await page.waitForTimeout(500)
  await page.mouse.up()
  expect(Number(await page.locator('#tetris-score').innerText())).toBeGreaterThan(3)
})

test('Minesweeper: safe dig, right-click flag, presets', async ({ page }) => {
  await page.goto('/games/minesweeper/')
  await page.locator('.cell').nth(40).click()
  await expect(page.locator('.cell.open').first()).toBeVisible()
  await page.locator('.cell:not(.open)').first().click({ button: 'right' })
  await expect(page.locator('.cell.flag')).toHaveCount(1)
  await expect(page.locator('#mine-remaining')).toHaveAttribute('aria-label', '9 mines left')
  await page.getByRole('button', { name: 'Expert' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'New game' }).click()
  await expect(page.locator('.cell')).toHaveCount(480)
  await expect(page).toHaveURL(/difficulty=expert/)
})

/** Plays whatever moves tapping offers, to prove cards really travel. */
async function tapUntilMoved(page: Page, moves: string): Promise<boolean> {
  const cards = page.locator('[data-card]')
  for (let i = 0; i < await cards.count(); i += 1) {
    await cards.nth(i).click({ position: { x: 8, y: 5 }, force: true })
    if (await page.locator(moves).textContent() !== '0') return true
  }
  return false
}

test('Solitaire: draw, undo, tap to move, draw three', async ({ page }) => {
  await page.goto('/games/solitaire/')
  const moves = page.locator('#solitaire-moves')
  await page.getByRole('button', { name: /Draw from stock/ }).click()
  await expect(moves).toHaveText('1')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(moves).toHaveText('0')
  let moved = false
  for (let deal = 0; deal < 8 && !moved; deal += 1) {
    moved = await tapUntilMoved(page, '#solitaire-moves')
    if (!moved) await page.getByRole('button', { name: 'New deal' }).click()
  }
  expect(moved).toBe(true)
  await page.getByRole('button', { name: 'Draw 3' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'New deal' }).click()
  await page.getByRole('button', { name: /Draw from stock/ }).click()
  await expect(page.locator('.waste .card')).toHaveCount(3)
})

test('Spider: a card can be dragged onto its hint', async ({ page }) => {
  await page.goto('/games/spider/')
  const hint = page.locator('#spider-status')
  for (let deal = 0; deal < 8; deal += 1) {
    await page.getByRole('button', { name: 'Hint' }).click()
    if (await hint.textContent() === 'Try this one') break
    await page.getByRole('button', { name: 'New deal' }).click()
  }
  const [a, b] = await Promise.all([page.locator('.card.hint').first().boundingBox(), page.locator('.card.hint').last().boundingBox()])
  // The hint lights both ends; only one direction is legal, so try each.
  for (const [from, to] of [[a!, b!], [b!, a!]]) {
    await page.mouse.move(from!.x + 20, from!.y + 20)
    await page.mouse.down()
    await page.mouse.move(to!.x + 30, to!.y + 40, { steps: 6 })
    await page.mouse.up()
    if (await page.locator('#spider-moves').textContent() === '1') break
  }
  await expect(page.locator('#spider-moves')).toHaveText('1')
  await expect(page.locator('.drag-ghost')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: /Deal a row, 5 left/ }).click()
  await expect(page.getByRole('button', { name: /Deal a row, 4 left/ })).toBeVisible()
})

test('Brick Breaker: launch, score, pause', async ({ page }) => {
  await page.goto('/games/brick-breaker/')
  await page.keyboard.press('Space')
  await expect(page.locator('#breaker-score')).not.toHaveText('0', { timeout: 6000 })
  await page.keyboard.press('p')
  await expect(page.locator('#breaker-overlay')).toBeVisible()
})

test('Bubble Shooter: the opening shot pops', async ({ page }) => {
  await page.goto('/games/bubble-shooter/')
  await page.keyboard.press('Space')
  await expect(page.locator('#shots-value')).toHaveText('1')
  await expect(page.locator('#score-value')).not.toHaveText('0')
})

test('Voxel Painter: build, undo, clear', async ({ page }) => {
  await page.goto('/art/voxel-painter/')
  const count = page.locator('#voxel-count')
  await expect(count).toHaveText('65')
  const box = (await page.locator('#voxel-canvas').boundingBox())!
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('button', { name: 'Clear' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Clear' }).click()
  await expect(count).toHaveText('0')
  await page.locator('#voxel-canvas').click({ position: { x: box.width / 2, y: box.height * 0.56 } })
  await expect(count).toHaveText('1')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(count).toHaveText('0')
})

test('Painter: a stroke marks the paper and undoes', async ({ page }) => {
  await page.goto('/art/painter-studio/')
  const box = (await page.locator('#paint-canvas').boundingBox())!
  const blank = await page.locator('#paint-canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await page.mouse.move(box.x + 60, box.y + 60)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 180, { steps: 5 })
  await page.mouse.up()
  const read = (): Promise<string> => page.locator('#paint-canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  expect(await read()).not.toBe(blank)
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await read()).toBe(blank)
})

test('Art Toys: modes live in the URL', async ({ page }) => {
  await page.goto('/art/art-toys/')
  await page.getByRole('button', { name: 'Ripple' }).click()
  await expect(page).toHaveURL(/mode=waves/)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
})

test.describe('touch', () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true })

  test('tap aims and fires a bubble', async ({ page }) => {
    await page.goto('/games/bubble-shooter/')
    const box = (await page.locator('#bubble-canvas').boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect(page.locator('#shots-value')).toHaveText('1')
  })

  test('flag mode plants a flag, and Expert turns to fit the phone', async ({ page }) => {
    await page.goto('/games/minesweeper/')
    await page.getByRole('button', { name: 'Flag', exact: true }).tap()
    await page.locator('.cell').first().tap()
    await expect(page.locator('.cell.flag')).toHaveCount(1)
    await page.getByRole('button', { name: 'Expert' }).tap()
    expect(await page.locator('#mine-grid').evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length)).toBe(16)
  })
})

test('Diggity Run: play, jump, toggle hero, and load story', async ({ page }) => {
  await page.goto('/games/diggity-run/')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('#diggity-overlay')).toBeHidden()
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Dog' }).click()
  await expect(page).toHaveURL(/hero=dog/)
  await page.getByRole('button', { name: 'Read Mode' }).click()
  await expect(page).toHaveURL(/mode=read/)
  await expect(page.locator('#diggity-lives')).toHaveText('∞')
})

test('DreamCast RPG: move, switch class, and inspect 10 gear slots', async ({ page }) => {
  await page.goto('/games/dreamcast-rpg/')
  await page.getByRole('button', { name: 'Alien' }).click()
  await expect(page).toHaveURL(/hero=alien/)
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Gear (10)' }).click()
  await expect(page.locator('.gear-slot')).toHaveCount(10)
  await page.keyboard.press('Escape')
})

test('Math Run: start sprint, switch to flow, and focus a times table', async ({ page }) => {
  await page.goto('/games/math-run/')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('#math-overlay')).toBeHidden()
  await page.getByRole('button', { name: 'Flow' }).click()
  await expect(page).toHaveURL(/mode=flow/)
  await page.locator('#table-focus').selectOption('7')
  await expect(page).toHaveURL(/table=7/)
})
