import { expect, test, type Page } from '@playwright/test'

const GAMES = ['snake', 'tetris', 'minesweeper', 'solitaire', 'spider', 'brick-breaker', 'bubble-shooter', 'diggity-run', 'dreamcast-rpg', 'math-run', 'web10-worlds', 'web10-paintball']
const ART = ['voxel-painter', 'painter-studio', 'art-toys', 'fractal-maker']
const PAGES = [...GAMES.map((name) => `/games/${name}/`), ...ART.map((name) => `/art/${name}/`)]
const SURFACE: Record<string, string> = {
  snake: '#snake-canvas', tetris: '#tetris-canvas', minesweeper: '#mine-grid', solitaire: '#solitaire-board', spider: '#spider-board', 'brick-breaker': '#breaker-canvas',
  'bubble-shooter': '#bubble-canvas', 'diggity-run': '#diggity-canvas', 'dreamcast-rpg': '#dc-canvas', 'math-run': '#math-canvas',
  'web10-worlds': '#world-canvas', 'web10-paintball': '#stage',
  'voxel-painter': '#voxel-canvas', 'painter-studio': '#paint-canvas', 'art-toys': '#toy-canvas', 'fractal-maker': '#fractal-canvas',
}

for (const viewport of [{ width: 375, height: 667 }, { width: 375, height: 812 }, { width: 1280, height: 720 }]) {
  test(`everything is playable without scrolling at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    test.setTimeout(60_000)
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
  await expect(page.locator('.tile')).toHaveCount(12)
  await page.getByRole('link', { name: 'Minesweeper' }).click()
  await expect(page).toHaveURL(/games\/minesweeper/)
  await page.getByRole('link', { name: 'web10 games' }).click()
  await page.getByRole('link', { name: 'Art', exact: true }).click()
  await expect(page.locator('.tile')).toHaveCount(4)
})

test('contracts stay available to assistants', async ({ page }) => {
  for (const path of PAGES) {
    const response = await page.request.get(`${path}assistant-contract.json`)
    const contract = await response.json()
    if (path === '/games/web10-paintball/') {
      expect(contract, path).toMatchObject({ network_access: 'only-when-playing-online', persistence: 'avatar-in-this-browser-only' })
    } else if (path === '/games/web10-worlds/') {
      expect(contract, path).toMatchObject({ network_access: false, persistence: 'this-browser-only' })
    } else if (path === '/games/snake/') {
      expect(contract, path).toMatchObject({ network_access: false, persistence: 'best-score-in-this-browser-only' })
    } else {
      expect(contract.persistence, path).toBe(false)
      if (path === '/games/diggity-run/') expect(contract.network_access, path).toBe('user-initiated')
      else expect(contract.network_access, path).toBe(false)
    }
  }
})

test('every game exposes a URL-backed web10 social leaderboard', async ({ page }) => {
  // Two real reads: the score query (discover) and the face query (each
  // author's followers group, `FROM profile`). The mock splits on the SQL.
  await page.route('**/v3/query', async (route) => {
    const body = (await route.request().postDataJSON()) as { sql?: string }
    const isFaceQuery = !!body.sql?.includes('FROM profile')
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        rows: isFaceQuery
          ? [
              { author_key: 'alice', body: JSON.stringify({ display_name: 'Alice' }), avatar_url: 'https://media.web10.app/alice.jpg' },
              { author_key: 'bob', body: JSON.stringify({ display_name: 'Bob' }) },
            ]
          : [
              { author_key: 'alice', score: 1240, mode: 'wrap' },
              { author_key: 'bob', score: 880, mode: 'wrap' },
            ],
      }),
    })
  })
  await page.route('**/v3/groups/list**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }))
  // The avatar img is only inserted on load — serve a 1×1 pixel so it lands.
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  await page.route('https://media.web10.app/alice.jpg', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(pixel.split(',')[1]!, 'base64') }))
  await page.goto('/games/snake/')
  await page.getByRole('button', { name: 'Leaderboard' }).click()
  await expect(page).toHaveURL(/scores=following/)
  await expect(page).toHaveURL(/score_mode=walls/)
  await expect(page.locator('#scores-dialog')).toBeVisible()
  await page.getByRole('tab', { name: 'Everyone' }).click()
  await expect(page).toHaveURL(/scores=everyone/)
  await expect(page.locator('.lb-row')).toHaveCount(2)
  await expect(page.locator('.lb-row').first()).toContainText('Alice')
  await expect(page.locator('.lb-row').first()).toContainText('1,240 pts')
  await expect(page.locator('.lb-row').first().locator('img.lb-avatar')).toHaveAttribute('src', 'https://media.web10.app/alice.jpg')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#scores-dialog')).toBeHidden()
  await expect(page).not.toHaveURL(/scores=/)
  await expect(page).not.toHaveURL(/score_mode=/)

  for (const name of GAMES) {
    await page.goto(`/games/${name}/`)
    await expect(page.locator('#scores-open'), name).toBeVisible()
  }
})

test('multi-mode games separate leaderboard scores per mode', async ({ page }) => {
  const seenSql: string[] = []
  await page.route('**/v3/query', async (route) => {
    const body = route.request().postDataJSON() as { sql?: string }
    const sql = body.sql ?? ''
    seenSql.push(sql)
    const isFace = sql.includes('FROM profile')
    const rows = isFace
      ? [
          { author_key: 'alice', body: JSON.stringify({ display_name: 'Alice' }) },
          { author_key: 'bob', body: JSON.stringify({ display_name: 'Bob' }) },
        ]
      : sql.includes("'expert'")
        ? [{ author_key: 'alice', score: 95, mode: 'expert' }]
        : [{ author_key: 'bob', score: 12, mode: 'beginner' }]
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows }) })
  })
  await page.goto('/games/minesweeper/?difficulty=expert&scores=everyone')
  await expect(page.locator('#scores-dialog')).toBeVisible()
  await expect(page.locator('[data-score-mode="expert"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.lb-row')).toHaveCount(1)
  await expect(page.locator('.lb-row').first()).toContainText('95 s')

  await page.locator('[data-score-mode="beginner"]').click()
  await expect(page).toHaveURL(/score_mode=beginner/)
  await expect(page.locator('.lb-row').first()).toContainText('12 s')
  expect(seenSql.some((s) => s.includes("JSONExtractString(body, 'mode') = 'expert'"))).toBe(true)
  expect(seenSql.some((s) => s.includes("JSONExtractString(body, 'mode') = 'beginner'"))).toBe(true)
})

test('every art app exposes a URL-backed web10 social gallery', async ({ page }) => {
  const thumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=='
  await page.route('**/v3/query', (r) => {
    const body = r.request().postDataJSON() as { sql?: string }
    const isFace = !!body.sql?.includes('FROM profile')
    return r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        rows: isFace
          ? [{ author_key: 'alice', body: JSON.stringify({ display_name: 'Alice' }) }]
          : [{ author_key: 'alice', body: JSON.stringify({ tool: 'art-toys', title: 'SpiralBloom', thumb }) }],
      }),
    })
  })
  for (const name of ART) {
    await page.goto(`/art/${name}/`)
    await expect(page.locator('#gallery-open'), name).toBeVisible()
  }
  await page.goto('/art/art-toys/')
  await page.getByRole('button', { name: 'Gallery' }).click()
  await expect(page).toHaveURL(/gallery=following/)
  await expect(page.locator('#gallery-dialog')).toBeVisible()
  await page.getByRole('tab', { name: 'Everyone' }).click()
  await expect(page).toHaveURL(/gallery=everyone/)
  await expect(page.locator('.gl-card')).toHaveCount(1)
  await expect(page.locator('.gl-card').first()).toContainText('SpiralBloom')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#gallery-dialog')).toBeHidden()
})

test('leaderboard Sign in stores the popup token and updates the account UI', async ({ page }) => {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  await page.addInitScript(() => {
    const fakePopup = { closed: false, postMessage() {}, close() { this.closed = true }, focus() {} }
    ;(window as unknown as { __fakePopup: typeof fakePopup }).__fakePopup = fakePopup
    window.open = () => fakePopup as unknown as Window
  })
  await page.route('**/v3/query', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [] }) }))
  await page.route('**/v3/groups/list**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }))
  await page.route('**/v3/access/verify', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }))
  await page.route('**/v3/read', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ allowed_origin: location.origin }]) }))
  await page.goto('/games/minesweeper/?scores=following')
  await expect(page.locator('#lb-action')).toHaveText('Sign in')
  await page.locator('#lb-action').click()
  await page.waitForTimeout(100)
  await page.evaluate((token) => {
    const src = (window as unknown as { __fakePopup: Window }).__fakePopup
    const emit = (data: object) => {
      const event = new MessageEvent('message', { origin: 'http://auth.localhost', data })
      Object.defineProperty(event, 'source', { value: src })
      window.dispatchEvent(event)
    }
    emit({ type: 'auth_ready' })
    emit({ type: 'auth', token })
    emit({ type: 'contract_response', status: 'approved' })
  }, jwt)
  await expect(page.locator('#lb-account')).toContainText('@alice')
  await expect(page.locator('#lb-action')).toHaveText('Save score')
})

test('every game and art tool exposes an App Store manifest and icons', async ({ page }) => {
  for (const path of PAGES) {
    const manifestResp = await page.request.get(`${path}manifest.json`)
    expect(manifestResp.status(), `${path}manifest.json`).toBe(200)
    const manifest = await manifestResp.json()
    expect(manifest.short_name, path).toBeTruthy()
    expect(manifest.icons.length, path).toBeGreaterThanOrEqual(3)
    for (const icon of ['icon.svg', 'icon-192.png', 'icon-512.png']) {
      const iconResp = await page.request.get(`${path}${icon}`)
      expect(iconResp.status(), `${path}${icon}`).toBe(200)
    }
  }
})

test('Snake: eat, pause, crash, keep the best score', async ({ page }) => {
  // Later food goes to the far corner, off the snake's path.
  await page.addInitScript(() => { Math.random = () => 0 })
  await page.goto('/games/snake/')
  await expect(page.locator('#snake-hint')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect(page.locator('#snake-overlay')).toContainText('Paused')
  await page.getByRole('button', { name: 'Resume' }).first().click()
  await expect(page.locator('#snake-score')).toHaveText('10')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('#snake-overlay')).toContainText('new best')
  await page.getByRole('button', { name: 'Play again' }).click()
  await expect(page.locator('#snake-score')).toHaveText('0')
  await expect(page.locator('#snake-best')).not.toHaveText('0')
})

test('Snake: wrapping edges lives in the address and asks before ending a round', async ({ page }) => {
  await page.goto('/games/snake/')
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Wrap edges' }).click()
  await page.getByRole('button', { name: 'Keep playing' }).click()
  await expect(page).not.toHaveURL(/edges=wrap/)
  await page.getByRole('button', { name: 'Wrap edges' }).click()
  await page.getByRole('button', { name: 'Start over' }).click()
  await expect(page).toHaveURL(/edges=wrap/)
  await page.reload()
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(2500)
  await expect(page.locator('#snake-overlay')).toBeHidden()
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Wrap edges' })).toHaveAttribute('aria-pressed', 'false')
})

test('Snake: steers from the pad and by swiping on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/games/snake/')
  await page.getByRole('button', { name: 'Up', exact: true }).click()
  await expect(page.locator('#snake-hint')).toBeHidden()
  await expect(page.locator('#snake-overlay')).toContainText('Ouch!')
  await page.getByRole('button', { name: 'Play again' }).click()
  const box = (await page.locator('#snake-canvas').boundingBox())!
  await page.mouse.move(box.x + 100, box.y + 150)
  await page.mouse.down()
  await page.mouse.move(box.x + 100, box.y + 90, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('#snake-hint')).toBeHidden()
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

const WORLD = '/games/web10-worlds/?world=meadow&seed=7&time=noon'
const built = (page: Page): Promise<number> => page.locator('#world-changed').textContent().then(Number)

/** Lowers the gaze until the ground is in reach, then digs one hole. */
async function enterAndDig(page: Page): Promise<void> {
  await page.goto(WORLD)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(async () => {
    await page.keyboard.press('ArrowDown', { delay: 80 })
    await page.keyboard.press('Backspace')
    expect(await built(page)).toBeGreaterThan(0)
  }).toPass()
}

test('Web10 Worlds: dig, undo, build with a wand, and find it again after a reload', async ({ page }) => {
  await enterAndDig(page)
  await page.keyboard.press('z')
  await expect.poll(() => built(page)).toBe(0)
  await page.keyboard.press('e')
  await page.locator('#kit').getByRole('button', { name: 'Ball' }).click()
  await page.keyboard.press('Enter')
  await expect(page.locator('#toast')).toHaveText('Now the other corner')
  await page.keyboard.down('ArrowRight')
  await page.waitForTimeout(500)
  await page.keyboard.up('ArrowRight')
  await page.keyboard.press('Enter')
  await expect.poll(() => built(page)).toBeGreaterThan(4)
  const count = await built(page)
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.reload()
  await expect(page.locator('#world-changed')).toHaveText(String(count))
  await expect(page.getByRole('button', { name: 'Keep building' })).toBeVisible()
})

test('Web10 Worlds: walking moves you, and flying lifts you', async ({ page }) => {
  await page.goto(WORLD)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  const place = async (): Promise<number[]> => (await page.locator('#world-place').textContent())!.split(' ').map(Number)
  await expect.poll(async () => (await place()).length).toBe(3)
  const [x, y, z] = await place()
  await page.keyboard.down('w')
  await expect.poll(async () => { const now = await place(); return Math.hypot(now[0]! - x!, now[2]! - z!) }).toBeGreaterThan(1.5)
  await page.keyboard.up('w')
  await page.keyboard.press('f')
  await page.keyboard.down('Space')
  await expect.poll(async () => (await place())[1]!).toBeGreaterThan(y! + 4)
  await page.keyboard.up('Space')
})

test('Web10 Worlds: a saved file opens again, and asks before replacing a build', async ({ page }) => {
  await enterAndDig(page)
  const count = await built(page)
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('button', { name: 'Save and open' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save world' }).click()])
  const path = await file.path()
  await page.locator('#open-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nope') })
  await expect(page.locator('#file-status')).toHaveText('That file is not a world.')
  await page.locator('#open-file').setInputFiles(path)
  await page.locator('#replace-dialog').getByRole('button', { name: 'Keep mine' }).click()
  await page.getByRole('button', { name: 'Clear my building' }).click()
  await page.locator('#clear-dialog').getByRole('button', { name: 'Clear' }).click()
  await expect(page.locator('#world-changed')).toHaveText('0')
  await page.getByRole('button', { name: 'Save and open' }).click()
  await page.locator('#open-file').setInputFiles(path)
  await expect(page.locator('#world-changed')).toHaveText(String(count))
})

test('Web10 Worlds: the address holds the world, and back returns to the last one', async ({ page }) => {
  await page.goto(WORLD)
  await page.getByRole('button', { name: 'Island' }).click()
  await expect(page).toHaveURL(/world=island&seed=7/)
  await page.getByLabel('World number').fill('99')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/seed=99/)
  await page.goBack()
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Meadow' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('World number')).toHaveValue('7')
})

test('Web10 Worlds: says so when the browser has no 3D', async ({ page }) => {
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null })
  await page.goto(WORLD)
  await expect(page.getByRole('alert')).toContainText('cannot draw 3D worlds')
})

const PAINTBALL = '/games/web10-paintball/?map=rooftops'

test('web10 paintball: map, locker and online screens live in the URL', async ({ page }) => {
  await page.goto(PAINTBALL)
  await page.getByRole('button', { name: 'Next map' }).click()
  await expect(page).toHaveURL(/map=treehouse/)
  await page.getByRole('button', { name: 'Your avatar' }).click()
  await expect(page).toHaveURL(/screen=locker/)
  await page.getByRole('button', { name: 'Hat' }).click()
  await page.getByRole('button', { name: 'crown' }).click()
  await page.reload()
  await expect(page.locator('#locker')).toBeVisible()
  await page.getByRole('button', { name: 'Hat' }).click()
  await expect(page.getByRole('button', { name: 'crown' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Play online' }).click()
  await expect(page).toHaveURL(/screen=online/)
  await expect(page.locator('#online-note')).toContainText(/cannot be reached|No|Nobody|Looking/)
})

test('web10 paintball: move, throw, pause and leave', async ({ page }) => {
  await page.goto(PAINTBALL)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'play')
  const before = await page.locator('#debug').textContent()
  await page.keyboard.down('w')
  await expect.poll(() => page.locator('#debug').textContent()).not.toBe(before)
  await page.keyboard.up('w')
  await page.keyboard.down('Enter')
  await page.waitForTimeout(250)
  await page.keyboard.up('Enter')
  await expect(page.locator('#debug')).toContainText(/balls [1-9]/)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.locator('#paused')).toBeVisible()
  await page.getByRole('button', { name: 'Leave game' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'home')
})

test('web10 paintball: two tabs share a lobby and see each other', async ({ context }) => {
  const host = await context.newPage()
  const guest = await context.newPage()
  await host.goto('/games/web10-paintball/?map=rooftops&screen=online&tab=alice')
  await host.getByRole('button', { name: 'Start a lobby' }).click()
  await expect(host.locator('body')).toHaveAttribute('data-screen', 'play')
  await guest.goto('/games/web10-paintball/?map=rooftops&screen=online&tab=bob&join=alice')
  await guest.getByRole('button', { name: 'Join game' }).click()
  await expect(guest.locator('body')).toHaveAttribute('data-screen', 'play')
  await expect(host.locator('#table')).toContainText('bob')
  await expect(guest.locator('#table')).toContainText('alice')
  await host.close()
  await guest.close()
})

test('web10 paintball: says so when the browser has no 3D', async ({ page }) => {
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null })
  await page.goto(PAINTBALL)
  await expect(page.getByRole('alert')).toContainText('cannot draw 3D games')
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

test('Fractal Maker: presets, design mode, freeze, and palette live in the URL', async ({ page }) => {
  await page.goto('/art/fractal-maker/')
  await page.locator('#fm-preset').selectOption('snowflake')
  await expect(page.locator('#fm-sides')).toHaveValue('3')
  await page.locator('#fm-palette').selectOption('ocean')
  await expect(page).toHaveURL(/palette=ocean/)
  await page.getByRole('button', { name: 'Freeze' }).click()
  await expect(page.locator('#fm-level-badge')).toContainText('Frozen')
  await page.getByRole('button', { name: 'Design' }).click()
  await expect(page).toHaveURL(/mode=design/)
  await page.getByRole('button', { name: 'Build fractal' }).click()
  await expect(page).toHaveURL(/mode=build/)
})

test.describe('touch', () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true })

  test('tap aims and fires a bubble', async ({ page }) => {
    await page.goto('/games/bubble-shooter/')
    const box = (await page.locator('#bubble-canvas').boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect(page.locator('#shots-value')).toHaveText('1')
  })

  test('Web10 Worlds: tap builds, two taps and Build make a box, the stick walks', async ({ page }) => {
    await page.goto('/games/web10-worlds/?world=meadow&seed=7&time=noon')
    await page.getByRole('button', { name: 'Play', exact: true }).tap()
    await page.touchscreen.tap(187, 520)
    await expect.poll(async () => Number(await page.locator('#world-changed').textContent())).toBeGreaterThan(0)
    await page.getByRole('button', { name: 'Undo' }).tap()
    await expect(page.locator('#world-changed')).toHaveText('0')
    await page.getByRole('button', { name: /^Wand/ }).tap()
    await page.locator('#kit').getByRole('button', { name: 'Box' }).tap()
    await page.touchscreen.tap(187, 440)
    await page.touchscreen.tap(260, 330)
    await expect(page.locator('#world-changed')).toHaveText('0')
    await page.locator('#place-yes').tap()
    await expect.poll(async () => Number(await page.locator('#world-changed').textContent())).toBeGreaterThan(1)
    const before = await page.locator('#world-place').textContent()
    const pad = (await page.locator('#stick').boundingBox())!
    await page.mouse.move(pad.x + pad.width / 2, pad.y + pad.height - 8)
    await page.mouse.down()
    await expect(page.locator('#world-place')).not.toHaveText(before!)
    await page.mouse.up()
  })

  test('web10 paintball: touch controls fit and open scores', async ({ page }) => {
    await page.goto('/games/web10-paintball/?map=snowfort')
    await page.getByRole('button', { name: 'Play', exact: true }).tap()
    await expect(page.locator('#stick')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Throw' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Jump' })).toBeVisible()
    await page.getByRole('button', { name: 'Scores' }).tap()
    await expect(page.locator('#scores')).toBeVisible()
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

test('Math Run: play flow mode and focus a times table', async ({ page }) => {
  await page.goto('/games/math-run/?mode=sprint')
  await expect(page).not.toHaveURL(/mode=/)
  await expect(page.locator('#mode-sprint')).toHaveCount(0)
  await expect(page.locator('#mode-flow')).toHaveCount(0)
  await expect(page.locator('#math-lane-bar')).toHaveCount(0)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('#math-overlay')).toBeHidden()
  await page.keyboard.press('Space')
  await page.locator('#table-focus').selectOption('7')
  await expect(page).toHaveURL(/table=7/)
  await expect(page).not.toHaveURL(/mode=/)
})
