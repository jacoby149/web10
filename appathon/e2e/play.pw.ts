import { expect, test, type Page } from '@playwright/test'
import { createInitialState } from '../games/web10-quest/engine'
import { serializeWorld, type WorldSave } from '../games/web10-quest/save'

const GAMES = ['snake', 'sky-flap', '2048', 'stack', 'web10-blocks', 'tetris', 'minesweeper', 'logic-grid', 'solitaire', 'spider', 'brick-breaker', 'bubble-shooter', 'diggity-run', 'web10-quest', 'math-run', 'web10-worlds', 'web10-paintball']
const ART = ['voxel-painter', 'painter-studio', 'art-toys', 'fractal-maker']
const PAGES = [...GAMES.map((name) => `/games/${name}/`), ...ART.map((name) => `/art/${name}/`)]
const SURFACE: Record<string, string> = {
  snake: '#snake-canvas', 'sky-flap': '#sky-flap-canvas', '2048': '#g2048-board', stack: '#stack-canvas', 'web10-blocks': '#bb-canvas',
  tetris: '#tetris-canvas', minesweeper: '#mine-grid', 'logic-grid': '#logic-grid', solitaire: '#solitaire-board', spider: '#spider-board', 'brick-breaker': '#breaker-canvas',
  'bubble-shooter': '#bubble-canvas', 'diggity-run': '#diggity-canvas', 'web10-quest': '#dc-canvas', 'math-run': '#math-canvas',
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
  await page.goto('/games/stack/')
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
  await expect(page.locator('.tile')).toHaveCount(16)
  await expect(page.locator('.brand-icon')).toBeVisible()
  expect(await page.locator('.brand-icon').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await expect(page.getByRole('link', { name: 'web10 games' })).toBeVisible()
  await page.getByRole('link', { name: 'Minesweeper' }).click()
  await expect(page).toHaveURL(/games\/minesweeper/)
  await page.getByRole('link', { name: 'web10 games' }).click()
  await page.getByRole('link', { name: 'Art', exact: true }).click()
  await expect(page.locator('.tile')).toHaveCount(4)
  await expect(page.locator('.brand-icon')).toBeVisible()
  expect(await page.locator('.brand-icon').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await expect(page.getByRole('link', { name: 'web10 art' })).toBeVisible()
})

test('the root shelf exposes its manifest, icons, and Open Graph image', async ({ page }) => {
  const manifestResp = await page.request.get('/manifest.json')
  expect(manifestResp.status()).toBe(200)
  const manifest = await manifestResp.json()
  expect(manifest.name).toBe('web10 games')
  expect(manifest.icons.length).toBeGreaterThanOrEqual(3)
  for (const asset of ['/icon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/og-image.png', '/art/icon.svg', '/games/icon.svg', '/games/icon-192.png', '/games/icon-512.png', '/games/apple-touch-icon.png']) {
    const resp = await page.request.get(asset)
    expect(resp.status(), asset).toBe(200)
    expect(resp.headers()['content-type'] ?? '', asset).not.toContain('text/html')
  }
  const gamesManifestResp = await page.request.get('/games/manifest.json')
  expect(gamesManifestResp.status()).toBe(200)
  const gamesManifest = await gamesManifestResp.json()
  expect(gamesManifest.name).toBe('web10 games')
  expect(gamesManifest.icons.length).toBeGreaterThanOrEqual(3)
})

test('contracts stay available to assistants', async ({ page }) => {
  for (const path of PAGES) {
    const response = await page.request.get(`${path}assistant-contract.json`)
    const contract = await response.json()
    if (path === '/games/web10-paintball/') {
      expect(contract, path).toMatchObject({ network_access: 'only-when-playing-online', persistence: 'avatar-in-this-browser-only' })
    } else if (path === '/games/web10-worlds/') {
      expect(contract, path).toMatchObject({ network_access: 'user-initiated', persistence: 'save-in-this-browser-and-optional-web10-sync' })
    } else if (path === '/games/web10-quest/') {
      expect(contract, path).toMatchObject({ network_access: 'user-initiated', persistence: 'save-in-this-browser-and-optional-web10-sync' })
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
  test.setTimeout(60_000)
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
              { author_key: 'alice', score: 1240 },
              { author_key: 'bob', score: 880 },
            ],
      }),
    })
  })
  await page.route('**/v3/groups/list**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }))
  // The avatar img is only inserted on load — serve a 1×1 pixel so it lands.
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  await page.route('https://media.web10.app/alice.jpg', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(pixel.split(',')[1]!, 'base64') }))
  await page.goto('/games/snake/')
  await page.locator('#web10-account-open').click()
  await page.locator('#web10-account-panel').getByRole('button', { name: 'Leaderboard' }).click()
  await expect(page).toHaveURL(/scores=everyone/)
  await expect(page.locator('#scores-dialog')).toBeVisible()
  await page.getByRole('tab', { name: 'Following' }).click()
  await expect(page).toHaveURL(/scores=following/)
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
    // Standalone header Trophy icon is removed across all games; scores live in the Account menu.
    await expect(page.locator('#scores-open'), name).toHaveCount(0)
    // These two keep worlds, not scores, so they have no leaderboard dialog.
    await expect(page.locator('#scores-dialog'), name).toHaveCount(['web10-quest', 'web10-worlds'].includes(name) ? 0 : 1)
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

test('every art app exposes a URL-backed web10 social gallery with profile avatars', async ({ page }) => {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const thumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=='
  const faceTokens: Array<boolean> = []
  await page.context().addCookies([{ name: 'token', value: jwt, url: `http://127.0.0.1:${process.env.APPATHON_E2E_PORT ?? 4173}` }])
  await page.route('https://media.web10.app/alice.jpg', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(pixel.split(',')[1]!, 'base64') }))
  await page.route('**/v3/access/verify', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }))
  await page.route('**/v3/query', (r) => {
    const body = r.request().postDataJSON() as { sql?: string; token?: unknown }
    const isFace = !!body.sql?.includes('FROM profile')
    if (isFace) faceTokens.push('token' in body)
    return r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        rows: isFace
          ? [
              { author_key: 'alice', body: JSON.stringify({ display_name: 'Alice' }), avatar_url: 'https://media.web10.app/alice.jpg' },
              { author_key: 'bob', body: JSON.stringify({ display_name: 'Bob' }) },
            ]
          : [
              { author_key: 'alice', body: JSON.stringify({ tool: 'art-toys', title: 'SpiralBloom', thumb }) },
              { author_key: 'bob', body: JSON.stringify({ tool: 'art-toys', title: 'WaveGrid', thumb }) },
            ],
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
  await expect(page.locator('.gl-card')).toHaveCount(2)
  await expect(page.locator('.gl-card').first()).toContainText('SpiralBloom')
  await expect(page.locator('.gl-card').first().locator('img.gl-avatar')).toHaveAttribute('src', 'https://media.web10.app/alice.jpg')
  await expect(page.locator('.gl-card').nth(1).locator('span.gl-avatar')).toHaveText('B')
  expect(faceTokens.length).toBeGreaterThan(0)
  expect(faceTokens.every((hasToken) => !hasToken)).toBe(true)
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#gallery-dialog')).toBeHidden()
})

test('the leaderboard has no Save score button, only sign-in, and sends nothing when signed out', async ({ page }) => {
  const writes: string[] = []
  page.on('request', (request) => { if (request.method() === 'POST' && /\/v3\/(create|query)/.test(request.url())) writes.push(request.url()) })
  await page.route('**/v3/query', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [] }) }))
  await page.goto('/games/stack/')
  await page.waitForTimeout(2200) // longer than the 1.5s score watcher
  expect(writes).toEqual([])
  await page.locator('#web10-account-open').click()
  await page.locator('#web10-account-panel').getByRole('button', { name: 'Leaderboard' }).click()
  await expect(page.locator('#scores-dialog')).toBeVisible()
  await expect(page.getByRole('button', { name: /save score/i })).toHaveCount(0)
  await expect(page.locator('#lb-action')).toHaveText('Sign in')
  await expect(page.locator('#lb-account')).toContainText('Get on the leaderboard')
})

test('leaderboard Sign in stores the popup token, then new bests share on their own (no Save score button)', async ({ page }) => {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  await page.addInitScript(() => {
    const fakePopup = { closed: false, postMessage() {}, close() { this.closed = true }, focus() {} }
    ;(window as unknown as { __fakePopup: typeof fakePopup }).__fakePopup = fakePopup
    window.open = () => fakePopup as unknown as Window
  })
  const created: Array<Record<string, unknown>> = []
  await page.route('**/v3/query', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [] }) }))
  await page.route('**/v3/groups/list**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }))
  await page.route('**/v3/access/verify', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }))
  await page.route('**/v3/read', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ allowed_origin: 'http://127.0.0.1' }]) }))
  await page.route('**/v3/create', async (r) => {
    created.push(r.request().postDataJSON() as Record<string, unknown>)
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ doc_id: 'doc-1' }) })
  })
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
  await expect(page.locator('#lb-action')).toBeHidden() // approved: nothing left to click
  await expect(page.locator('#lb-share')).toContainText('share automatically')
  await expect(page.getByRole('button', { name: /save score/i })).toHaveCount(0)
  expect(created).toEqual([]) // signing in alone writes nothing
})

test('a signed-in player shares only new personal bests, automatically', async ({ page }) => {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  await page.context().addCookies([{ name: 'token', value: jwt, url: `http://127.0.0.1:${process.env.APPATHON_E2E_PORT ?? 4173}` }])
  await page.addInitScript(() => localStorage.setItem('web10-games:scores-linked', '1'))
  const created: Array<{ service: string; body: { game: string; score: number } }> = []
  await page.route('**/v3/access/verify', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }))
  await page.route('**/v3/query', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [{ author_key: 'alice', score: 1000 }] }) }))
  await page.route('**/v3/create', async (r) => {
    created.push(r.request().postDataJSON())
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ doc_id: `doc-${created.length}` }) })
  })
  await page.clock.install() // the 6s settle window and 1.5s score watcher run on a fake clock
  await page.goto('/games/stack/')
  // The game rewrites its score element every frame, so pin what the watcher reads.
  const show = (score: number) => page.evaluate((n) => {
    const el = document.querySelector('#stack-score') as HTMLElement & { __score?: number }
    if (el.__score === undefined) Object.defineProperty(el, 'textContent', { get: () => String(el.__score), set: () => undefined })
    el.__score = n
  }, score)
  const setOver = (over: boolean) => page.evaluate((isOver) => {
    const el = document.querySelector('#stack-result') as HTMLElement
    el.hidden = !isOver
  }, over)
  const wait = (ms: number) => page.clock.runFor(ms)

  // Mid-game climbing must never save or pop a toast, even after waiting past the old settle window.
  for (const live of [1100, 1300, 1500]) { await show(live); await wait(1600) }
  await wait(8000)
  expect(created).toEqual([])
  await expect(page.locator('#lb-toast')).toBeHidden()

  // Below the 1,000 already on the board when round ends: never written, toast stays hidden.
  await show(800)
  await setOver(true)
  await wait(1000)
  await page.waitForTimeout(200)
  expect(created).toEqual([])
  await expect(page.locator('#lb-toast')).toBeHidden()

  // New round beats the board best and saves immediately when the round ends.
  await setOver(false)
  await wait(700)
  await show(1500)
  await wait(8000)
  expect(created).toEqual([])
  await expect(page.locator('#lb-toast')).toBeHidden()
  await setOver(true)
  await wait(1000)
  await expect.poll(() => created.length).toBe(1)
  expect(created[0]).toMatchObject({ service: 'web10_game_scores', body: { game: 'stack', score: 1500 } })
  await expect(page.locator('#lb-toast')).toContainText('New best · 1,500 pts')
  await expect(page.locator('#lb-toast')).toContainText('Saved to leaderboard')

  // Worse round never overwrites.
  await setOver(false)
  await wait(700)
  await show(1400)
  await setOver(true)
  await wait(1000)
  await page.waitForTimeout(200)
  expect(created).toHaveLength(1)

  // Higher finished round updates the leaderboard.
  await setOver(false)
  await wait(700)
  await show(2000)
  await setOver(true)
  await wait(1000)
  await expect.poll(() => created.length).toBe(2)
  expect(created[1]!.body.score).toBe(2000)
})

test('an already-approved signed-in player auto-saves a new best even without opening Scores first', async ({ page }) => {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  await page.context().addCookies([{ name: 'token', value: jwt, url: `http://127.0.0.1:${process.env.APPATHON_E2E_PORT ?? 4173}` }])
  const created: Array<{ service: string; body: { game: string; score: number } }> = []
  await page.route('**/v3/access/verify', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }))
  await page.route('**/v3/query', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [] }) }))
  await page.route('**/v3/create', async (r) => {
    created.push(r.request().postDataJSON())
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ doc_id: 'doc-auto-1' }) })
  })
  await page.clock.install()
  await page.goto('/games/snake/')
  await page.evaluate(() => {
    const el = document.querySelector('#snake-score') as HTMLElement & { __score?: number }
    Object.defineProperty(el, 'textContent', { get: () => String(el.__score), set: () => undefined })
    el.__score = 40
  })
  // Still playing: never saves or shows a toast mid-game.
  await page.clock.runFor(8000)
  expect(created).toEqual([])
  await expect(page.locator('#lb-toast')).toBeHidden()
  // Paused overlay must not trigger saving either.
  await page.evaluate(() => {
    document.querySelector('#snake-overlay-title')!.textContent = 'Paused'
    ;(document.querySelector('#snake-overlay') as HTMLElement).hidden = false
  })
  await page.clock.runFor(2000)
  expect(created).toEqual([])
  // Game over saves immediately.
  await page.evaluate(() => {
    document.querySelector('#snake-overlay-title')!.textContent = 'Ouch!'
  })
  await page.clock.runFor(1000)
  await expect.poll(() => created.length).toBe(1)
  expect(created[0]).toMatchObject({ service: 'web10_game_scores', body: { game: 'snake', mode: 'classic', score: 40 } })
  await expect(page.locator('#lb-toast')).toContainText('New best · Classic · 40 pts')
  await expect(page.locator('#lb-toast')).toContainText('Saved to leaderboard')
  expect(await page.evaluate(() => localStorage.getItem('web10-games:scores-linked'))).toBe('1')
})

test('multi-mode games auto-share personal bests independently per mode', async ({ page }) => {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  await page.context().addCookies([{ name: 'token', value: jwt, url: `http://127.0.0.1:${process.env.APPATHON_E2E_PORT ?? 4173}` }])
  await page.addInitScript(() => localStorage.setItem('web10-games:scores-linked', '1'))
  const seenSql: string[] = []
  const created: Array<{ service: string; body: { game: string; score: number; mode?: string } }> = []
  await page.route('**/v3/access/verify', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }))
  await page.route('**/v3/query', async (r) => {
    const body = r.request().postDataJSON() as { sql?: string }
    const sql = body.sql ?? ''
    seenSql.push(sql)
    const rows = sql.includes("'read'") ? [{ author_key: 'alice', score: 100, mode: 'read' }] : []
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows }) })
  })
  await page.route('**/v3/create', async (r) => {
    created.push(r.request().postDataJSON())
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ doc_id: `doc-${created.length}` }) })
  })
  await page.clock.install()
  await page.goto('/games/diggity-run/?mode=read')
  const show = (score: number) => page.evaluate((n) => {
    const el = document.querySelector('#diggity-score') as HTMLElement & { __score?: number }
    if (el.__score === undefined) Object.defineProperty(el, 'textContent', { get: () => String(el.__score), set: () => undefined })
    el.__score = n
  }, score)
  const endRound = (title: string) => page.evaluate((t) => {
    document.querySelector('#diggity-overlay-title')!.textContent = t
    ;(document.querySelector('#diggity-overlay') as HTMLElement).hidden = false
  }, title)
  const wait = (ms: number) => page.clock.runFor(ms)

  await show(500)
  await wait(8000)
  expect(created).toEqual([])
  await endRound('Chapter Complete!')
  await wait(1000)
  await expect.poll(() => created.length).toBe(1)
  expect(created[0]).toMatchObject({ service: 'web10_game_scores', body: { game: 'diggity-run', score: 500, mode: 'read' } })
  expect(seenSql.some((s) => s.includes("JSONExtractString(body, 'mode') = 'read'"))).toBe(true)

  // Switch to run mode with a lower score than read (300 < 500): it must still share as run's best.
  await page.goto('/games/diggity-run/?mode=run')
  await show(300)
  await endRound('Chapter Complete!')
  await wait(1000)
  await expect.poll(() => created.length).toBe(2)
  expect(created[1]).toMatchObject({ service: 'web10_game_scores', body: { game: 'diggity-run', score: 300, mode: 'run' } })
  expect(seenSql.some((s) => s.includes("JSONExtractString(body, 'mode') = 'run'"))).toBe(true)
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

test('Snake: has Classic and Bonus modes in the URL and ends at the border', async ({ page }) => {
  await page.goto('/games/snake/')
  await expect(page.locator('#snake-edges')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Classic' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Bonus' }).click()
  await expect(page).toHaveURL(/\?mode=bonus$/)
  await expect(page.getByRole('button', { name: 'Bonus' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Classic' }).click()
  await expect(page).toHaveURL(/\/games\/snake\/$/)
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('#snake-hint')).toBeVisible()
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('#snake-overlay')).toContainText('Ouch!')
})

test('Snake: confirms switching modes mid-round and keeps the current round on cancel', async ({ page }) => {
  await page.goto('/games/snake/')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#snake-hint')).toBeHidden()
  await page.getByRole('button', { name: 'Bonus' }).click()
  await expect(page.locator('#snake-restart-dialog')).toContainText('Switch to Bonus mode?')
  await page.getByRole('button', { name: 'Keep playing' }).click()
  await expect(page).toHaveURL(/\/games\/snake\/$/)
  await expect(page.getByRole('button', { name: 'Classic' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Bonus' }).click()
  await page.getByRole('button', { name: 'Switch mode' }).click()
  await expect(page).toHaveURL(/\?mode=bonus$/)
  await expect(page.getByRole('button', { name: 'Bonus' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#snake-hint')).toBeVisible()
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

test('Stack: after closing Scores or Help, Space plays instead of reopening the dialog', async ({ page }) => {
  await page.route('**/v3/query', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [] }) }))
  await page.goto('/games/stack/')
  const status = page.locator('#stack-status')
  await page.locator('#web10-account-open').click()
  await page.locator('#web10-account-panel').getByRole('button', { name: 'Leaderboard' }).click()
  await expect(page.locator('#scores-dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#scores-dialog')).toBeHidden()
  await page.keyboard.press('Space')
  await expect(page.locator('#scores-dialog')).toBeHidden()
  await expect(status).toHaveText('Tower started')

  await page.getByRole('button', { name: 'How to play' }).click()
  await expect(page.locator('#help')).toBeVisible()
  await page.locator('#help').getByRole('button', { name: 'Play' }).click()
  await expect(page.locator('#help')).toBeHidden()
  await page.keyboard.press('Space')
  await expect(page.locator('#help')).toBeHidden()
  await expect(status).not.toHaveText('Tower started')
})

test('Tetris: drop, pause, restart; an Escaped confirm keeps the game', async ({ page }) => {
  await page.goto('/games/tetris/')
  const score = page.locator('#tetris-score')
  await page.keyboard.press('Space')
  await expect(score).not.toHaveText('0')
  await page.keyboard.press('r')
  await page.getByRole('button', { name: 'Start over' }).click()
  await expect(score).toHaveText('0')
  await page.getByRole('button', { name: 'B Drop' }).click()
  await expect(score).not.toHaveText('0')
  await page.keyboard.press('r')
  await page.keyboard.press('Escape')
  await expect(score).not.toHaveText('0')
  await page.keyboard.press('p')
  await expect(page.locator('#tetris-overlay')).toBeVisible()
  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.locator('#tetris-overlay')).toBeHidden()
})

test('Tetris: after closing Scores or Help, Space drops the piece instead of reopening the dialog', async ({ page }) => {
  await page.route('**/v3/query', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [] }) }))
  await page.goto('/games/tetris/')
  const score = page.locator('#tetris-score')
  await page.locator('#web10-account-open').click()
  await page.locator('#web10-account-panel').getByRole('button', { name: 'Leaderboard' }).click()
  await expect(page.locator('#scores-dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#scores-dialog')).toBeHidden()
  await page.keyboard.press('Space')
  await expect(page.locator('#scores-dialog')).toBeHidden()
  await expect(score).not.toHaveText('0')

  const before = Number(await score.textContent())
  await page.getByRole('button', { name: 'How to play' }).click()
  await expect(page.locator('#help')).toBeVisible()
  await page.locator('#help').getByRole('button', { name: 'Play' }).click()
  await expect(page.locator('#help')).toBeHidden()
  await page.keyboard.press('Space')
  await expect(page.locator('#help')).toBeHidden()
  await expect.poll(async () => Number(await score.textContent())).toBeGreaterThan(before)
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

test('Logic Grid: marks X/O with Auto-X, undo, clue check-off, sizes, check, hint, and leaderboard modes', async ({ page }) => {
  await page.goto('/games/logic-grid/?size=small&seed=42')
  await expect(page.locator('#logic-title')).toBeVisible()
  await expect(page.locator('.lg-cell')).toHaveCount(48) // 3 blocks * 4x4

  // Cycle click: empty -> X -> O (with Auto-X filling row/col in sub-grid) -> Undo
  const firstCell = page.locator('.lg-cell').first()
  await firstCell.click()
  await expect(firstCell).toHaveClass(/is-x/)
  await firstCell.click()
  await expect(firstCell).toHaveClass(/is-o/)
  await expect(page.locator('.lg-cell.is-auto')).toHaveCount(6)
  await page.locator('#logic-undo').click()
  await expect(firstCell).toHaveClass(/is-x/)
  await expect(page.locator('.lg-cell.is-auto')).toHaveCount(0)

  // Check marks against the solution and cross off a clue
  await page.locator('#logic-check').click()
  await expect(page.locator('#logic-feedback')).toBeVisible()
  const firstClue = page.locator('.clue-item').first()
  await firstClue.click()
  await expect(firstClue).toHaveClass(/is-done/)

  // Hint reveals a true O and flags the puzzle as unranked
  await page.locator('#logic-hint').click()
  await expect(page.locator('#logic-ranked')).toContainText('Unranked')

  // Switching size asks for confirmation while marks exist, then loads Medium (6*16=96) and Large (6*25=150)
  await page.locator('[data-size="medium"]').click()
  await page.locator('#logic-confirm-yes').click()
  await expect(page).toHaveURL(/size=medium/)
  await expect(page.locator('.lg-cell')).toHaveCount(96)
  await page.locator('[data-size="large"]').click()
  await expect(page).toHaveURL(/size=large/)
  await expect(page.locator('.lg-cell')).toHaveCount(150)

  // Separate leaderboard mode buttons exist per size
  await page.route('**/v3/query', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [] }) }))
  await page.locator('#web10-account-open').click()
  await page.locator('#web10-account-panel').getByRole('button', { name: 'Leaderboard' }).click()
  await expect(page.locator('[data-score-mode="large"]')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Close' }).click()
})

test('Sky Flap: starts on tap/Space, hides prompt, and crashes cleanly', async ({ page }) => {
  await page.goto('/games/sky-flap/')
  await expect(page.locator('#sky-flap-prompt')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.locator('#sky-flap-prompt')).toBeHidden()
  await expect(page.locator('#sky-flap-live')).toBeVisible()
  // Let gravity carry the bird to the ground to verify end card + quick restart
  await expect(page.locator('#sky-flap-result')).toBeVisible({ timeout: 5000 })
  await page.locator('#sky-flap-retry').click()
  await expect(page.locator('#sky-flap-result')).toBeHidden()
})

test('2048: slides tiles, switches 4x4/5x5 URL modes, and marks undo unranked', async ({ page }) => {
  await page.goto('/games/2048/')
  await expect(page.locator('.cell')).toHaveCount(16)
  await expect(page.locator('.tile')).toHaveCount(2)
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowDown')
  }
  await expect(page.locator('#g2048-undo')).toBeEnabled()
  await page.locator('#g2048-undo').click()
  await expect(page.locator('#g2048-unranked')).toBeVisible()
  await expect(page.locator('#g2048-score')).toHaveAttribute('data-ranked', 'false')

  await page.locator('[data-size="5"]').click()
  const confirm = page.locator('#g2048-confirm-dialog')
  if (await confirm.isVisible()) await confirm.getByRole('button', { name: 'New game' }).click()
  await expect(page).toHaveURL(/size=5/)
  await expect(page.locator('.cell')).toHaveCount(25)
})

test('Stack: starts and drops slabs on tap/Space', async ({ page }) => {
  await page.goto('/games/stack/')
  await expect(page.locator('#stack-prompt')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.locator('#stack-prompt')).toBeHidden()
  await page.waitForTimeout(1050)
  await page.keyboard.press('Space')
  await expect(page.locator('#stack-score')).not.toHaveText('0')
})

test('Web10 Blocks: selects tray piece and places with keyboard', async ({ page }) => {
  await page.goto('/games/web10-blocks/')
  await expect(page.locator('#bb-tray .slot')).toHaveCount(3)
  await page.keyboard.press('1')
  await expect(page.locator('#bb-tray .slot').first()).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Space')
  await expect(page.locator('#blocks-score')).not.toHaveText('0')
})

test('Web10 Blocks: dragging over a valid cell snaps cleanly without a double ghost, and Escape cancels cleanly', async ({ page }) => {
  await page.goto('/games/web10-blocks/')
  const slot = page.locator('#bb-tray .slot').first()
  const canvas = page.locator('#bb-canvas')
  const ghost = page.locator('#bb-ghost')
  const slotBox = (await slot.boundingBox())!
  const canvasBox = (await canvas.boundingBox())!

  // Drag straight onto the center of the empty 8x8 board.
  await page.mouse.move(slotBox.x + slotBox.width / 2, slotBox.y + slotBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2, { steps: 10 })
  await expect(slot).toHaveClass(/is-dragging/)
  await expect(ghost).toBeHidden()

  // Escape cancels cleanly and restores the tray slot.
  await page.keyboard.press('Escape')
  await expect(ghost).toBeHidden()
  await expect(slot).not.toHaveClass(/is-dragging/)
  await page.mouse.up()
  await expect(page.locator('#blocks-score')).toHaveText('0')

  // Dragging onto the board and releasing places the piece and scores.
  await page.mouse.move(slotBox.x + slotBox.width / 2, slotBox.y + slotBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(page.locator('#blocks-score')).not.toHaveText('0')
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

test('Bubble Shooter: Ceiling and Waves modes switch via URL and controls', async ({ page }) => {
  await page.goto('/games/bubble-shooter/')
  await expect(page.locator('[data-mode="ceiling"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#stage-label')).toHaveText('Lv')
  await page.locator('[data-mode="waves"]').click()
  await expect(page).toHaveURL(/mode=waves/)
  await expect(page.locator('[data-mode="waves"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#stage-label')).toHaveText('Wave')
  await page.keyboard.press('Space')
  await expect(page.locator('#shots-value')).toHaveText('1')
  await expect(page.locator('#score-value')).not.toHaveText('0')
})

const WORLD = '/games/web10-worlds/?world=Meadow&seed=7&time=noon'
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

test('Web10 Worlds: a saved file opens as its own world, and clearing can be undone', async ({ page }) => {
  await enterAndDig(page)
  const count = await built(page)
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('button', { name: 'My worlds' }).click()
  await page.getByText('Files and sound').click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save world file' }).click()])
  const path = await file.path()
  await page.locator('#open-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nope') })
  await expect(page.locator('#file-status')).toHaveText('That file is not a world.')
  await page.getByRole('button', { name: 'Clear the building' }).click()
  await page.locator('#clear-dialog').getByRole('button', { name: 'Clear' }).click()
  await expect(page.locator('#world-changed')).toHaveText('0')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.keyboard.press('z')
  await expect(page.locator('#world-changed')).toHaveText(String(count))
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('button', { name: 'My worlds' }).click()
  await page.locator('#open-file').setInputFiles(path)
  await expect(page).toHaveURL(/save=/)
  await expect(page.locator('#world-changed')).toHaveText(String(count))
  await page.getByRole('button', { name: 'My worlds' }).click()
  await expect(page.locator('#worlds li')).toHaveCount(2)
})

test('Web10 Worlds: signed out, several named saves work and nothing is sent', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (request) => { if (/\/v3\//.test(request.url()) && !request.url().endsWith('/apps/register')) calls.push(request.url()) })
  await enterAndDig(page)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.locator('#where')).toHaveText('Only saved in this browser.')
  await page.getByRole('button', { name: 'My worlds' }).click()
  await expect(page).toHaveURL(/panel=worlds/)
  await page.getByLabel('This world').fill('Castle')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Save as a new world' }).click()
  await expect(page.locator('#worlds li')).toHaveCount(2)
  await expect(page.locator('#worlds [aria-current]')).toContainText('Castle copy')
  await page.reload()
  await expect(page.locator('#menu')).toBeVisible() // the panel is part of the address
  await page.getByRole('button', { name: 'Delete Castle copy' }).click()
  await page.locator('#delete-yes').click()
  await expect(page.locator('#worlds li')).toHaveCount(1)
  expect(calls).toEqual([])
})

test('Web10 Worlds: an invitation to a private world asks you to sign in', async ({ page }) => {
  await page.route('**/v3/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  await page.goto('/games/web10-worlds/?join=ada~1234567890')
  await expect(page.locator('#gate')).toHaveText('This is ada’s world. Sign in to come in.')
  await expect(page.locator('#play')).toBeHidden()
  await page.reload()
  await expect(page.locator('#gate')).toBeVisible()
})

test('Web10 Worlds: world name sets the seed, optional seed overrides, duplicate names are blocked, and back returns', async ({ page }) => {
  await page.goto(WORLD)
  await expect(page.locator('#types')).toHaveCount(0)
  await expect(page).toHaveURL(/world=Meadow&seed=7/)
  await page.locator('#start-name').fill('Cedar Cove')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/world=Cedar(\+|%20)Cove/)
  await expect(page).not.toHaveURL(/seed=/)
  await page.locator('#seed-opt summary').click()
  await page.getByLabel('Custom seed').fill('99')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/world=Cedar(\+|%20)Cove/)
  await expect(page).toHaveURL(/seed=99/)
  // Once Cedar Cove is saved, another world cannot take its name (case-insensitive).
  await page.getByRole('button', { name: 'New world' }).click()
  await page.locator('#start-name').fill('cedar cove')
  await page.keyboard.press('Enter')
  await expect(page.locator('#start-error')).toContainText('already have a world named')
  // And Cedar Cove is visible in My worlds even without editing any blocks.
  await page.getByRole('button', { name: 'My worlds' }).click()
  await expect(page.locator('#worlds li')).toContainText('Cedar Cove')
})

test('Web10 Worlds: side worlds, portal wand, and Explore tab live in the URL', async ({ page }) => {
  await page.route('**/v3/groups/directory**', (r) => r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      groups: [{ group_id: 'api.localhost/groups/users/alice/web10-world-1234567890', slug: 'web10-world-1234567890' }],
    }),
  }))
  await page.route('**/v3/read', (r) => r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{
      doc_id: 'doc-1',
      author_key: 'alice',
      body: {
        kind: 'world', v: 1, tags: ['world'],
        world: 'api.localhost/groups/users/alice/web10-world-1234567890',
        name: 'Alice Plaza', seed: 42, terrain: 3, blocks: 120,
        mods: ['mika'], builders: ['bob'], publicBuild: true, discoverable: true,
        at: Date.now(),
      },
    }]),
  }))
  await page.goto(WORLD)
  await page.getByRole('button', { name: 'My worlds' }).click()
  await page.getByRole('tab', { name: 'Explore' }).click()
  await expect(page).toHaveURL(/panel=explore/)
  await expect(page.locator('#explore-list')).toContainText('Alice Plaza')
  await expect(page.locator('#explore-list')).toContainText('open build')

  await page.getByRole('tab', { name: 'Side worlds' }).click()
  await expect(page).toHaveURL(/panel=multiverse/)
  await page.locator('#realm-name').fill('Sky Studio')
  await page.getByLabel('World terrain style').selectOption('flat')
  await page.getByRole('button', { name: 'Create world' }).click()
  await expect(page.locator('#realms-list')).toContainText('Sky Studio')
  await page.locator('#realms-list li', { hasText: 'Sky Studio' }).getByRole('button', { name: 'Enter' }).click()
  await expect(page).toHaveURL(/dim=sky-studio/)
  await page.reload()
  await expect(page).toHaveURL(/dim=sky-studio/)

  // Pick the Portal wand and place a portal linking back to the main world.
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.keyboard.press('e')
  await page.locator('#kit').getByRole('button', { name: 'Portal' }).click()
  await expect(async () => {
    await page.keyboard.press('ArrowDown', { delay: 80 })
    await page.keyboard.press('Enter')
    expect(await page.locator('#portal-dialog').isVisible()).toBe(true)
  }).toPass()
  await page.locator('#portal-form').getByRole('button', { name: 'Place portal' }).click()
  await expect(page.locator('#toast')).toContainText('Portal linked to Main world')
})

test('Web10 Worlds: chat slash commands (/help, /mv, /wand, /rg) work offline', async ({ page }) => {
  await page.goto(WORLD)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.keyboard.press('/')
  await expect(page.locator('#chat-form')).toBeVisible()
  await page.locator('#chat-help').click()
  await expect(page.locator('#chat-list')).toContainText('/side create')
  await page.locator('#chat-input').fill('/side create FlatLab flat')
  await page.locator('#chat-send').click()
  await expect(page.locator('#chat-list')).toContainText('Created FlatLab')
  await page.locator('#chat-input').fill('/wand portal')
  await page.locator('#chat-send').click()
  await expect(page.locator('#wand')).toHaveText('Portal')
  await page.locator('#chat-input').fill('/rg locked')
  await page.locator('#chat-send').click()
  await expect(page.locator('#chat-list')).toContainText('Owner only')
  await page.locator('#chat-input').fill('/mv tp flatlab')
  await page.locator('#chat-send').click()
  await expect(page).toHaveURL(/dim=flatlab/)
  // Set a named warp, reload, list it, warp back to it, and delete it.
  await page.keyboard.press('/')
  await page.locator('#chat-input').fill('/setspawn')
  await page.locator('#chat-send').click()
  await expect(page.locator('#chat-list')).toContainText('Set spawn for FlatLab')
  await page.keyboard.down('w')
  await page.waitForTimeout(400)
  await page.keyboard.up('w')
  await page.keyboard.press('/')
  await page.locator('#chat-input').fill('/spawn')
  await page.locator('#chat-send').click()
  await expect(page.locator('#toast')).toContainText('Teleported to spawn')
  await page.keyboard.press('/')
  await page.locator('#chat-input').fill('/setwarp Studio')
  await page.locator('#chat-send').click()
  await expect(page.locator('#chat-list')).toContainText('Saved warp "Studio"')
  await page.reload()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.keyboard.press('/')
  await page.locator('#chat-input').fill('/warps')
  await page.locator('#chat-send').click()
  await expect(page.locator('#chat-list')).toContainText('Studio')
  await page.locator('#chat-input').fill('/warp studio')
  await page.locator('#chat-send').click()
  await expect(page.locator('#toast')).toContainText('Warped to Studio')
  await page.keyboard.press('/')
  await page.locator('#chat-input').fill('/delwarp studio')
  await page.locator('#chat-send').click()
  await expect(page.locator('#chat-list')).toContainText('Deleted warp "Studio"')
  // Pressing Escape in chat closes chat ONLY and keeps you in play mode.
  await page.keyboard.press('Escape')
  await expect(page.locator('#chat-form')).toBeHidden()
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'play')
  // Pressing Escape again while playing opens the Pause menu instead of kicking to title.
  await page.keyboard.press('Escape')
  await expect(page.locator('#pause-dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Back to game' }).click()
  await expect(page.locator('#pause-dialog')).toBeHidden()
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'play')
  // Typing /wand (or //wand) equips the selection wand right away.
  await page.keyboard.press('/')
  await page.locator('#chat-input').fill('//wand')
  await page.locator('#chat-send').click()
  await expect(page.locator('#chat-form')).toBeHidden()
  await expect(page.locator('#wand')).toHaveText('Wand')
  await expect(page.locator('#toast')).toContainText('left click pos1, right click pos2')
})

test('Web10 Worlds: pointer lock returns after //wand, chat Escape, Game menu, and canvas click', async ({ page }) => {
  await page.addInitScript(() => {
    let lockedEl: Element | null = null
    let allowLock = true
    ;(window as unknown as Record<string, unknown>).__setAllowLock = (next: boolean) => { allowLock = next }
    ;(window as unknown as Record<string, unknown>).__lockCalls = 0
    Object.defineProperty(document, 'pointerLockElement', {
      get: () => lockedEl,
      configurable: true,
    })
    HTMLCanvasElement.prototype.requestPointerLock = function () {
      ;(window as unknown as Record<string, number>).__lockCalls += 1
      if (!allowLock) return Promise.reject(new DOMException('refused', 'SecurityError'))
      lockedEl = this
      document.dispatchEvent(new Event('pointerlockchange'))
      return Promise.resolve()
    }
    document.exitPointerLock = function () {
      if (!lockedEl) return
      lockedEl = null
      document.dispatchEvent(new Event('pointerlockchange'))
    }
  })
  await page.goto(WORLD)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('body')).not.toHaveAttribute('data-free', '')
  await expect(page.locator('#cross')).toBeVisible()

  // Running //wand closes chat and re-acquires pointer lock so mouse-move keeps turning the camera.
  const runCmd = async (cmd: string): Promise<void> => {
    if (!await page.locator('#chat-form').isVisible()) await page.keyboard.press('/')
    await page.locator('#chat-input').fill(cmd)
    await page.locator('#chat-send').click()
  }
  const expectLocked = async (): Promise<void> => {
    await expect.poll(() => page.evaluate(() => Boolean(document.pointerLockElement))).toBe(true)
    await expect(page.locator('body')).not.toHaveAttribute('data-free', '')
    await expect(page.locator('#cross')).toBeVisible()
  }

  // Auto-closing commands: //wand, /mv tp, /warp, /paste.
  await runCmd('//wand')
  await expect(page.locator('#wand')).toHaveText('Wand')
  await expectLocked()

  await runCmd('/mv create FlatLab flat')
  await runCmd('/mv tp flatlab')
  await expect(page).toHaveURL(/dim=flatlab/)
  await expectLocked()

  await runCmd('/setwarp Home')
  await runCmd('/warp Home')
  await expect(page.locator('#toast')).toContainText('Warped to Home')
  await expectLocked()

  await runCmd('/pos1')
  await runCmd('/pos2')
  await runCmd('/set stone')
  await runCmd('/copy')
  await runCmd('/rotate 90')
  await runCmd('/paste')
  await expectLocked()

  // Stay-open commands closed via the × button restore pointer lock too.
  await runCmd('/help')
  await page.locator('#chat-close').click()
  await expect(page.locator('#chat-form')).toBeHidden()
  await expectLocked()

  // Dialog-opening commands (/explore) do not spuriously grab lock before opening and restore lock on close.
  const beforeExplore = await page.evaluate(() => (window as unknown as { __lockCalls: number }).__lockCalls)
  await runCmd('/explore')
  await expect(page.locator('#menu')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __lockCalls: number }).__lockCalls)).toBe(beforeExplore)
  await page.locator('#menu').getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('#menu')).toBeHidden()
  await expectLocked()

  // Resuming from the Game menu re-acquires pointer lock.
  await page.keyboard.press('Escape')
  await expect(page.locator('#pause-dialog')).toBeVisible()
  // Screenshot mode hides menus/HUD with a top-right Back to menu button (and Escape also returns).
  await page.getByRole('button', { name: 'Screenshot mode' }).click()
  await expect(page.locator('#pause-dialog')).toBeHidden()
  await expect(page.locator('body')).toHaveAttribute('data-screenshot', '')
  await expect(page.locator('#screenshot-back')).toBeVisible()
  await expect(page.locator('#hud')).toBeHidden()
  await page.locator('#screenshot-back').click()
  await expect(page.locator('body')).not.toHaveAttribute('data-screenshot', '')
  await expect(page.locator('#pause-dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Back to game' }).click()
  await expect(page.locator('#pause-dialog')).toBeHidden()
  await expectLocked()

  // If closing chat with Escape is refused pointer lock, free mode stays active without opening pause,
  // dragging does not spam lock requests, and a subsequent canvas click re-acquires pointer lock.
  await page.evaluate(() => (window as unknown as { __setAllowLock: (v: boolean) => void }).__setAllowLock(false))
  await page.keyboard.press('/')
  await page.keyboard.press('Escape')
  await expect(page.locator('#chat-form')).toBeHidden()
  await expect(page.locator('#pause-dialog')).toBeHidden()
  await expect(page.locator('body')).toHaveAttribute('data-free', '')

  const beforeDrag = await page.evaluate(() => (window as unknown as { __lockCalls: number }).__lockCalls)
  await page.mouse.move(640, 400)
  await page.mouse.down()
  await page.mouse.move(740, 400, { steps: 5 })
  await page.mouse.up()
  expect(await page.evaluate(() => (window as unknown as { __lockCalls: number }).__lockCalls)).toBe(beforeDrag)

  await page.evaluate(() => (window as unknown as { __setAllowLock: (v: boolean) => void }).__setAllowLock(true))
  await page.mouse.click(640, 400)
  await expectLocked()
})

test('Web10 Worlds: ?join= syncs live warps, retries failed layer fetches, and recognizes an existing session cookie', async ({ page }) => {
  const gid = 'api.localhost/groups/users/alice/web10-world-1234567890'
  const layerDoc = 'layer-alice-1'
  let layerCalls = 0
  const fakePayload = Buffer.from(JSON.stringify({
    username: 'samhanks',
    provider: 'api.localhost',
    expires: new Date(Date.now() + 3_600_000).toISOString(),
  })).toString('base64url')
  const fakeJwt = `hdr.${fakePayload}.sig`

  // Signed in on web10 games via shared cookie, WITHOUT web10-worlds-linked in localStorage.
  await page.context().addCookies([{ name: 'token', value: fakeJwt, domain: '127.0.0.1', path: '/' }])
  await page.addInitScript(({ gid, layerDoc }) => {
    // Seed a stale localStorage entry from a previous account with no warps and pointing at the owner's layer doc.
    localStorage.setItem('web10-worlds:v2:42:1234567890', JSON.stringify({
      document: { format: 'web10-worlds', version: 2, terrain: 3, seed: 42, edits: [] },
      blocks: 0,
      pose: null,
      hour: 'morning',
      at: Date.now() - 10_000,
      name: 'Alice Fort',
      net: { gid, account: 'api.localhost/alice', layer: layerDoc, pending: false },
      dims: [{ id: 'overworld', name: 'Main world', seed: 42, style: 'biomes', access: 'builders' }],
      portals: [],
      warps: [],
    }))
  }, { gid, layerDoc })

  await page.route('**/v3/access/verify', (r) => r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ status: 'missing' }),
  }))
  await page.route('**/v3/read', async (r) => {
    const body = r.request().postDataJSON() as { doc_id?: string; service?: string }
    if (body.service === 'web10_world_chat') {
      await r.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      return
    }
    if (body.doc_id === layerDoc) {
      layerCalls += 1
      if (layerCalls === 1) {
        await r.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"transient"}' })
        return
      }
      await r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          doc_id: layerDoc,
          author_key: 'alice',
          body: { kind: 'layer', v: 1, world: gid, runs: [['0,0', 256, 3, 2, Date.now()]] },
        }),
      })
      return
    }
    await r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{
        doc_id: 'card-1',
        author_key: 'alice',
        body: {
          kind: 'world', v: 1, tags: ['world'], world: gid, name: 'Alice Fort', seed: 42, terrain: 3,
          blocks: 3, mods: [], builders: ['samhanks'], publicBuild: true, discoverable: true,
          dimensions: [{ id: 'overworld', name: 'Main world', seed: 42, style: 'biomes', access: 'builders' }],
          portals: [],
          warps: [{ id: 'w1', name: 'home', dim: 'overworld', x: 12.5, y: 26, z: 18.5, yaw: 0, pitch: 0 }],
          at: Date.now(),
        },
      }]),
    })
  })
  await page.route('**/v3/query', (r) => r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      rows: [{ doc: layerDoc, author: 'alice', kind: 'layer', label: '', at: '2026-12-28 12:00:00.000', age: 5 }],
    }),
  }))

  await page.goto('/games/web10-worlds/?join=alice~1234567890')
  // Recognizes existing web10 games cookie and asks for worlds access instead of double sign-in.
  await expect(page.locator('#where')).toContainText('Signed in as samhanks')
  await expect(page.locator('#where-act')).toHaveText('Allow worlds access')

  // First layer fetch returns 500; second poll must retry (not poison `seen`) and load Alice's blocks!
  await expect.poll(() => Number(layerCalls)).toBeGreaterThanOrEqual(2)
  await expect.poll(async () => Number(await page.locator('#world-changed').textContent())).toBeGreaterThan(0)

  // Live card warp ("home") is synced even though localStorage had stale empty warps.
  await page.getByRole('button', { name: 'Look around' }).click()
  await page.keyboard.press('/')
  await page.locator('#chat-input').fill('/warp home')
  await page.locator('#chat-send').click()
  await expect(page.locator('#toast')).toContainText('Warped to home')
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
  await page.getByRole('button', { name: '3m' }).click()
  await expect(page).toHaveURL(/mins=3/)
  await page.getByRole('button', { name: 'Your avatar' }).click()
  await expect(page).toHaveURL(/screen=locker/)
  await page.getByRole('button', { name: 'Hat' }).click()
  await page.getByRole('button', { name: 'crown' }).click()
  await page.reload()
  await expect(page.locator('#locker')).toBeVisible()
  await expect(page).toHaveURL(/mins=3/)
  await page.getByRole('button', { name: 'Hat' }).click()
  await expect(page.getByRole('button', { name: 'crown' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Play online' }).click()
  await expect(page).toHaveURL(/screen=online/)
  await expect(page.locator('#online-note')).toContainText(/cannot be reached|No|Nobody|Looking/)
})

test('web10 paintball: move, throw, live standings, mute, pause and leave', async ({ page }) => {
  await page.goto(PAINTBALL)
  await page.getByRole('button', { name: '3m' }).click()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'play')
  await expect(page.locator('#time')).toHaveText(/^[23]:/)
  await expect(page.locator('#live-board')).toBeVisible()
  await expect(page.locator('#lead-pill')).toBeVisible()
  await expect(page.locator('#board-rows li')).toHaveCount(5)
  await expect(page.locator('#board-rows li.me')).toHaveCount(1)
  await expect(page.locator('#radar')).toBeVisible()
  await page.keyboard.press('l')
  await expect(page.locator('#live-board')).toHaveAttribute('data-collapsed', 'true')
  await page.keyboard.press('l')
  await expect(page.locator('#live-board')).toHaveAttribute('data-collapsed', 'false')
  await page.getByRole('button', { name: 'Open full scoreboard' }).click()
  await expect(page.locator('#scores')).toBeVisible()
  await page.locator('#scores').click()
  await expect(page.locator('#scores')).toBeHidden()
  await page.getByRole('button', { name: 'Mute sound' }).click()
  await expect(page.locator('#mute-bar')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Unmute sound' }).click()
  await expect(page.locator('#mute-bar')).toHaveAttribute('aria-pressed', 'false')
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
  await expect(page.locator('#restart-solo')).toBeVisible()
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

test('Fractal Maker: canvas accepts drag pan, smooth wheel zoom, double-click, arrows, and design editing', async ({ page }) => {
  await page.goto('/art/fractal-maker/')
  const canvas = page.locator('#fractal-canvas')
  await expect(canvas).toHaveCSS('pointer-events', 'auto')
  const badge = page.locator('#fm-zoom-badge')
  const initialZoom = await badge.textContent()
  const beforePan = await canvas.screenshot()

  // Dragging pans the fractal.
  await page.mouse.move(640, 320)
  await page.mouse.down()
  await page.mouse.move(780, 260, { steps: 6 })
  await page.mouse.up()
  expect(await canvas.screenshot()).not.toEqual(beforePan)

  // Scrolling zooms smoothly under the pointer.
  await page.mouse.wheel(0, -180)
  await expect(badge).not.toHaveText(initialZoom!)
  const afterWheel = Number.parseFloat((await badge.textContent())!)
  expect(afterWheel).toBeGreaterThan(Number.parseFloat(initialZoom!))

  // Double-click zooms in 2x, Shift+double-click zooms back out.
  await page.mouse.dblclick(640, 320)
  await expect.poll(async () => Number.parseFloat((await badge.textContent())!)).toBeGreaterThan(afterWheel * 1.8)
  await page.keyboard.down('Shift')
  await page.mouse.dblclick(640, 320)
  await page.keyboard.up('Shift')
  await expect.poll(async () => Number.parseFloat((await badge.textContent())!)).toBeCloseTo(afterWheel, 1)

  // Keyboard arrows and +/- work.
  const beforeArrow = await canvas.screenshot()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  expect(await canvas.screenshot()).not.toEqual(beforeArrow)
  await page.keyboard.press('Equal')
  await expect.poll(async () => Number.parseFloat((await badge.textContent())!)).toBeGreaterThan(afterWheel * 1.1)

  // Design mode: click adds a point, drag empty space pans without adding, Space undoes.
  await page.getByRole('button', { name: 'Design' }).click()
  const levelBadge = page.locator('#fm-level-badge')
  const startPts = Number.parseInt((await levelBadge.textContent())!, 10)
  await page.mouse.move(140, 180)
  await page.mouse.down()
  await page.mouse.move(260, 220, { steps: 6 })
  await page.mouse.up()
  await expect(levelBadge).toHaveText(`${startPts} pts`)
  await page.mouse.click(200, 200)
  await expect(levelBadge).toHaveText(`${startPts + 1} pts`)
  await page.keyboard.press('Space')
  await expect(levelBadge).toHaveText(`${startPts} pts`)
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
    await page.goto('/games/web10-worlds/?world=Meadow&seed=7&time=noon')
    await page.getByRole('button', { name: 'Play', exact: true }).tap()
    // Aim down at the ground within Hand reach (terrain near spawn varies by seed).
    await expect(async () => {
      await page.mouse.move(187, 460)
      await page.mouse.down()
      await page.mouse.move(187, 260, { steps: 6 })
      await page.mouse.up()
      await page.touchscreen.tap(187, 480)
      expect(Number(await page.locator('#world-changed').textContent())).toBeGreaterThan(0)
    }).toPass()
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
    await expect(page.locator('#live-board')).toBeVisible()
    const board = (await page.locator('#live-board').boundingBox())!
    const throwBtn = (await page.getByRole('button', { name: 'Throw' }).boundingBox())!
    expect(board.y + board.height).toBeLessThan(throwBtn.y)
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

  test('Fractal Maker: pinch zooms and single-finger drag pans on touch', async ({ page }) => {
    await page.goto('/art/fractal-maker/')
    const canvas = page.locator('#fractal-canvas')
    const badge = page.locator('#fm-zoom-badge')
    const initialZoom = Number.parseFloat((await badge.textContent())!)
    const beforeDrag = await canvas.screenshot()

    // Single-finger drag pans.
    await page.evaluate(() => {
      const el = document.querySelector('#fractal-canvas')!
      el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 180, clientY: 360, bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 250, clientY: 300, bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 250, clientY: 300, bubbles: true }))
    })
    expect(await canvas.screenshot()).not.toEqual(beforeDrag)

    // Two-finger pinch zooms in.
    await page.evaluate(() => {
      const el = document.querySelector('#fractal-canvas')!
      el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 10, pointerType: 'touch', clientX: 140, clientY: 360, bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 220, clientY: 360, bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 10, pointerType: 'touch', clientX: 90, clientY: 360, bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 11, pointerType: 'touch', clientX: 270, clientY: 360, bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 10, pointerType: 'touch', clientX: 90, clientY: 360, bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 270, clientY: 360, bubbles: true }))
    })
    await expect.poll(async () => Number.parseFloat((await badge.textContent())!)).toBeGreaterThan(initialZoom * 1.8)
  })
})

test('Diggity Run: audiobook-only start, hero/mode controls, zero TTS or boot traffic', async ({ page }) => {
  const remoteCalls: string[] = []
  page.on('request', (req) => {
    if (/archive\.org|wikisource\.org|jsdelivr\.net|huggingface\.co/.test(req.url())) remoteCalls.push(req.url())
  })
  await page.goto('/games/diggity-run/')
  expect(remoteCalls).toEqual([])
  await expect(page.locator('#diggity-overlay')).toBeVisible()
  await expect(page.locator('#diggity-start-btn')).toHaveText('Choose Audiobook')
  await expect(page.locator('#opt-tts')).toHaveCount(0)
  await expect(page.locator('#p-pair-text')).toHaveCount(0)
  await page.getByRole('button', { name: 'Dog' }).click()
  await expect(page).toHaveURL(/hero=dog/)
  await expect(page.locator('#diggity-lives')).toHaveText('∞')
  await expect(page.locator('#diggity-score')).toHaveText('0')
})

test('Diggity Run: loads Archive.org chapters and silently fetches Wikisource text in the background', async ({ page }) => {
  const remoteCalls: string[] = []
  page.on('request', (req) => {
    if (/archive\.org|wikisource\.org|jsdelivr\.net|huggingface\.co/.test(req.url())) remoteCalls.push(req.url())
  })
  await page.route('**/archive.org/metadata/alice_in_wonderland_librivox/files', async (r) => {
    await r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        result: [
          { name: 'ch01_64kb.mp3', format: '64Kbps MP3', track: '1/2', length: '10:40', size: '5000000', title: 'Chapter 1: Rabbit-Hole' },
          { name: 'ch02_64kb.mp3', format: '64Kbps MP3', track: '2/2', length: '12:15', size: '5800000', title: 'Chapter 2: Pool of Tears' },
        ],
      }),
    })
  })
  await page.route('**/archive.org/download/alice_in_wonderland_librivox/*.mp3', async (r) => {
    await r.fulfill({ status: 200, contentType: 'audio/mpeg', body: '' })
  })
  await page.route('**/en.wikisource.org/w/api.php*', async (r) => {
    await r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        parse: {
          title: "Alice's Adventures in Wonderland (1866)/Chapter 1",
          text: '<p>' + 'Alice was beginning to get very tired of sitting by her sister on the bank and having nothing to do. '.repeat(10) + '</p>',
        },
      }),
    })
  })

  await page.goto('/games/diggity-run/')
  // Zero remote traffic before the player explicitly picks a book.
  expect(remoteCalls).toEqual([])

  await page.locator('#diggity-book-open').click()
  await expect(page.locator('#diggity-book-dialog')).toBeVisible()
  await page.locator('#diggity-book-dialog').getByRole('button', { name: /Alice's Adventures in Wonderland/ }).click()
  await expect(page.locator('#ab-chapter-box')).toBeVisible()
  await page.getByRole('button', { name: /Chapter 1: Rabbit-Hole/ }).click()
  await expect(page.locator('#player-source-badge')).toHaveText('AUDIOBOOK')
  await expect(page.locator('#diggity-lives')).toHaveText('∞')
  // Background Wikisource text lookup fired silently with zero user action.
  await expect.poll(() => remoteCalls.some((u) => u.includes('wikisource.org'))).toBe(true)
  await expect(page.locator('#p-sync-pill')).toBeVisible()
})

/** A silent 64 kbps, 48 kHz mono MPEG-1 Layer III file: 192-byte frames of 24 ms. */
function silentMp3(seconds: number): Buffer {
  const frame = Buffer.alloc(192)
  frame.set([0xff, 0xfb, 0x54, 0xc4])
  return Buffer.concat(Array.from({ length: Math.ceil(seconds / 0.024) }, () => frame))
}

async function stubDiggityBook(page: import('@playwright/test').Page, opts: { seconds: number; failAudio?: () => boolean }) {
  const mp3 = silentMp3(opts.seconds)
  await page.route('**/archive.org/metadata/*/files', (r) => r.fulfill({
    json: {
      result: [1, 2, 3].map((n) => ({
        name: `ch0${n}_64kb.mp3`, format: '64Kbps MP3', track: `${n}/3`, length: String(opts.seconds), size: String(mp3.length), title: `Chapter ${n}`,
      })),
    },
  }))
  await page.route('**/archive.org/download/**', (r) => {
    if (opts.failAudio?.()) return r.abort()
    const range = /bytes=(\d+)-(\d*)/.exec(r.request().headers()['range'] ?? '')
    const from = range ? Number(range[1]) : 0
    const to = range?.[2] ? Math.min(Number(range[2]), mp3.length - 1) : mp3.length - 1
    return r.fulfill({
      status: range ? 206 : 200,
      headers: {
        'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'access-control-allow-origin': '*',
        ...(range ? { 'content-range': `bytes ${from}-${to}/${mp3.length}` } : {}),
      },
      body: mp3.subarray(from, to + 1),
    })
  })
  await page.route('**/en.wikisource.org/**', (r) => r.fulfill({
    json: { parse: { text: `<p>${'Alice was beginning to get very tired of sitting by her sister on the bank. '.repeat(20)}</p>` } },
  }))
  // Stands in for Transformers.js, slow enough that a chapter switch lands mid-transcription.
  await page.route('**/cdn.jsdelivr.net/**', (r) => r.fulfill({
    contentType: 'text/javascript',
    headers: { 'access-control-allow-origin': '*' },
    body: `export const env = {}
      export const pipeline = async () => async () => {
        await new Promise((done) => setTimeout(done, 400))
        const text = 'Alice was beginning to get very tired of sitting by her sister on the bank.'
        return { text, chunks: [{ text, timestamp: [0, 6] }] }
      }`,
  }))
}

async function openDiggityChapter(page: import('@playwright/test').Page, book: RegExp, chapter: number) {
  await page.locator('#diggity-book-open').click()
  await page.locator('#ab-list').getByRole('button', { name: book }).click()
  await page.locator('.chapter-btn').filter({ hasText: `${chapter}. Chapter ${chapter}` }).click()
}

test('Diggity Run: every chapter and book opened after the first still syncs', async ({ page }) => {
  await stubDiggityBook(page, { seconds: 120 })
  await page.goto('/games/diggity-run/')
  const pill = page.locator('#p-sync-pill')
  await openDiggityChapter(page, /Alice's Adventures/, 1)
  await expect(pill).toHaveText('Synced')
  await page.locator('#p-next-ch').click()
  await expect(page.locator('#player-sub')).toContainText('Chapter 2')
  await expect(pill).toHaveText('Synced')
  await page.locator('#p-chapters').selectOption('2')
  await expect(page.locator('#player-sub')).toContainText('Chapter 3')
  await expect(pill).toHaveText('Synced')
  await page.locator('#p-prev-ch').click()
  await expect(page.locator('#player-sub')).toContainText('Chapter 2')
  await expect(pill).toHaveText('Synced')
  await openDiggityChapter(page, /The Time Machine/, 1)
  await expect(page.locator('#player-title')).toHaveText('The Time Machine')
  await expect(pill).toHaveText('Synced')
})

test('Diggity Run: browsing another book leaves the playing one alone', async ({ page }) => {
  await stubDiggityBook(page, { seconds: 120 })
  await page.goto('/games/diggity-run/')
  await openDiggityChapter(page, /Alice's Adventures/, 1)
  await page.locator('#diggity-book-open').click()
  await page.locator('#ab-list').getByRole('button', { name: /Dracula/ }).click()
  await expect(page.locator('#ab-selected-title')).toHaveText('Dracula (3 chapters)')
  await page.locator('#lib-close-x').click()
  await expect(page.locator('#player-title')).toHaveText("Alice's Adventures in Wonderland")
  await page.locator('#p-next-ch').click()
  await expect(page).toHaveURL(/book=alice_in_wonderland_librivox&ch=2/)
})

test('Diggity Run: player buttons work, speed survives a chapter change, and a dead stream can be retried', async ({ page }) => {
  let failAudio = false
  await page.addInitScript(() => {
    const NativeAudio = window.Audio
    window.Audio = function () {
      const el = new NativeAudio()
      ;(window as unknown as { __audio: HTMLAudioElement }).__audio = el
      return el
    } as unknown as typeof Audio
  })
  await stubDiggityBook(page, { seconds: 120, failAudio: () => failAudio })
  await page.goto('/games/diggity-run/')
  const audio = (key: 'currentTime' | 'playbackRate' | 'paused') =>
    page.evaluate((k) => (window as unknown as { __audio: HTMLAudioElement }).__audio[k], key)
  const play = page.locator('#p-play')

  await openDiggityChapter(page, /Alice's Adventures/, 1)
  await expect(play).toHaveText('Pause')
  await page.locator('#p-fwd-30').click()
  await expect.poll(() => audio('currentTime')).toBeGreaterThan(29)
  await page.locator('#p-back-15').click()
  await expect.poll(() => audio('currentTime')).toBeLessThan(29)
  await play.click()
  await expect(play).toHaveText('Play')
  expect(await audio('paused')).toBe(true)
  await play.click()
  await expect(play).toHaveText('Pause')

  await page.locator('#p-rate').selectOption('1.5')
  await page.locator('#p-next-ch').click()
  await expect(play).toHaveText('Pause')
  expect(await audio('playbackRate')).toBe(1.5)

  failAudio = true
  await page.locator('#p-next-ch').click()
  await expect(play).toHaveText('Retry')
  failAudio = false
  await play.click()
  await expect(play).toHaveText('Pause')
})

test('Diggity Run: finishing the last chapter completes the book', async ({ page }) => {
  await stubDiggityBook(page, { seconds: 4 })
  await page.goto('/games/diggity-run/')
  await openDiggityChapter(page, /Alice's Adventures/, 2)
  await expect(page.locator('#player-sub')).toContainText('Chapter 3', { timeout: 10_000 })
  await expect(page.locator('#diggity-overlay-title')).toHaveText('Book Complete!', { timeout: 10_000 })
})

test('Web10 Quest: walks sideways with the profile sprite, mirrors left, then stands still', async ({ page }) => {
  await page.goto('/games/web10-quest/')
  const canvas = page.locator('#dc-canvas')
  await canvas.focus()
  await expect(canvas).toHaveAttribute('data-pose', /^front-/) // spawns facing front
  await page.keyboard.press('ArrowRight')
  await expect(canvas).toHaveAttribute('data-pose', /^side-[02]-walking$/) // contact frame, facing right
  await expect(canvas).toHaveAttribute('data-pose', 'side-1') // settles on the idle profile frame
  await page.waitForTimeout(400)
  await expect(canvas).toHaveAttribute('data-pose', 'side-1') // and holds it
  await page.keyboard.press('ArrowLeft')
  await expect(canvas).toHaveAttribute('data-pose', /^side-[02]-flip-walking$/) // mirrored for left
  await expect(canvas).toHaveAttribute('data-pose', 'side-1-flip')
  await page.keyboard.press('ArrowDown')
  await expect(canvas).toHaveAttribute('data-pose', /^front-/) // down walks the front sprite again
  await expect(page.locator('#dc-pos')).toHaveText('8,10')
  await page.keyboard.press('ArrowUp')
  await expect(canvas).toHaveAttribute('data-pose', /^back-/) // up walks the new back-facing sprite!
})

test('Web10 Quest: autosaves locally, survives a refresh, and sends nothing while signed out', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (request) => { if (/\/v3\//.test(request.url()) || /wapi\.js/.test(request.url())) calls.push(request.url()) })
  await page.goto('/games/web10-quest/')
  await expect(page.locator('#dc-save-chip')).toContainText('Saved')
  await page.locator('#dc-canvas').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#dc-pos')).toHaveText('11,9')
  await page.reload()
  await expect(page.locator('#dc-pos')).toHaveText('11,9')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('web10-dreamcast-rpg:save:v1')!))
  expect(saved).toMatchObject({ schema_version: 2, world_tier: 1, hero: { playerX: 11, playerY: 9 }, owner: null })
  expect(saved.world_deltas.villagesFound).toContain('village-0-0')
  await page.waitForTimeout(5500) // past the web10 push debounce
  expect(calls).toEqual([])
})

test('Web10 Quest: the save dialog explains sync and offers sign-in', async ({ page }) => {
  await page.goto('/games/web10-quest/')
  await page.getByRole('button', { name: /Saved/ }).click()
  const dialog = page.locator('#dc-save-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Saved on this device')
  await expect(page.getByRole('button', { name: 'Sign in & sync' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop syncing here' })).toBeHidden()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
})

/** A fake web10 node for the Web10 Quest cloud save: one private group, one doc list. */
async function mockWorldsNode(page: Page, docs: Array<{ doc_id: string; body: WorldSave }>) {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  const baseURL = new URL(page.url() === 'about:blank' ? 'http://127.0.0.1' : page.url()).origin
  void baseURL
  await page.context().addCookies([{ name: 'token', value: jwt, url: `http://127.0.0.1:${process.env.APPATHON_E2E_PORT ?? 4173}` }])
  await page.addInitScript(() => localStorage.setItem('web10-dreamcast-rpg:cloud-linked', '1'))
  const calls: Array<{ path: string; payload: Record<string, any> }> = []
  await page.route('**/v3/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/v3/', '')
    const payload = (route.request().postDataJSON() ?? {}) as Record<string, any>
    calls.push({ path, payload })
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (path === 'access/verify') return json({ status: 'ok' })
    if (path === 'groups/create') return json({ group_id: 'api.localhost/groups/users/alice/web10-dreamcast' })
    if (path === 'read') return json(docs)
    if (path === 'create') { const doc = { doc_id: `doc-${docs.length + 1}`, body: payload.body }; docs.push(doc); return json(doc) }
    if (path === 'update') { const doc = docs.find((d) => d.doc_id === payload.doc_id); if (doc) doc.body = payload.body; return json(doc ?? {}) }
    return json({})
  })
  return calls
}

const remoteWorld = (id: string, iso: string, tweak: (s: ReturnType<typeof createInitialState>) => void): WorldSave => {
  const s = createInitialState('alien', 777, id)
  tweak(s)
  return serializeWorld(s, { username: 'alice', provider: 'api.localhost' }, new Date(iso))
}

test('Web10 Quest: signed in, steps are written to web10 as one versioned world document', async ({ page }) => {
  const docs: Array<{ doc_id: string; body: WorldSave }> = []
  const calls = await mockWorldsNode(page, docs)
  await page.goto('/games/web10-quest/')
  await expect(page.locator('#dc-save-chip')).toContainText('Synced')
  await page.locator('#dc-canvas').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => docs.length, { timeout: 9000 }).toBe(1) // debounced, one write for both steps
  const saved = docs[0]!.body
  expect(saved).toMatchObject({ schema_version: 2, owner: { username: 'alice', provider: 'api.localhost' }, hero: { playerX: 10, playerY: 9 } })
  expect(calls.find((c) => c.path === 'create')!.payload).toMatchObject({ service: 'web10_dreamcast_worlds', groups: ['api.localhost/groups/users/alice/web10-dreamcast'] })
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => docs[0]!.body.hero.playerX, { timeout: 9000 }).toBe(11) // later steps update the same document
  expect(docs).toHaveLength(1)
  await page.getByRole('button', { name: /Synced/ }).click()
  await expect(page.locator('#dc-save-dialog')).toContainText('Synced to web10 as @alice')
})

test('Web10 Quest: a fresh device pulls the web10 world without asking', async ({ page }) => {
  const docs = [{ doc_id: 'doc-1', body: remoteWorld('world-cloud', '2026-12-26T10:00:00Z', (s) => { s.playerX = 14; s.kills = 7 }) }]
  await mockWorldsNode(page, docs)
  await page.goto('/games/web10-quest/')
  await expect(page.locator('#dc-pos')).toHaveText('14,9')
  await expect(page.locator('#dc-ko')).toHaveText('7')
  await expect(page.locator('#dc-conflict-dialog')).toBeHidden()
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('web10-dreamcast-rpg:save:v1')!))
  expect(local.world_id).toBe('world-cloud')
})

test('Web10 Quest: two different worlds ask first, and nothing is overwritten until you choose', async ({ page }) => {
  const cloud = remoteWorld('world-cloud', '2026-12-27T12:00:00Z', (s) => { s.playerX = 20; s.kills = 9 })
  const docs = [{ doc_id: 'doc-1', body: cloud }]
  const local = remoteWorld('world-local', '2026-12-26T09:00:00Z', (s) => { s.playerX = 9; s.kills = 2 })
  await page.addInitScript((save) => { if (!localStorage.getItem('web10-dreamcast-rpg:save:v1')) localStorage.setItem('web10-dreamcast-rpg:save:v1', JSON.stringify(save)) }, local)
  const calls = await mockWorldsNode(page, docs)
  await page.goto('/games/web10-quest/')
  await expect(page.locator('#dc-pos')).toHaveText('9,9') // this device's world loaded first
  const dialog = page.locator('#dc-conflict-dialog')
  await expect(dialog).toBeVisible()
  await expect(page.locator('#dc-conflict-local')).toContainText('2 KO')
  await expect(page.locator('#dc-conflict-remote')).toContainText('9 KO')
  expect(calls.filter((c) => c.path === 'create' || c.path === 'update')).toEqual([])

  await dialog.getByRole('button', { name: 'Keep this device' }).click()
  await expect.poll(() => docs.length).toBe(2) // pushed alongside — the other cloud world is untouched
  expect(docs[0]!.body).toEqual(cloud)
  expect(docs[1]!.body.world_id).toBe('world-local')
  await expect(page.locator('#dc-pos')).toHaveText('9,9')
})

test('Web10 Quest: choosing the web10 world replaces this device and keeps a backup', async ({ page }) => {
  const docs = [{ doc_id: 'doc-1', body: remoteWorld('world-cloud', '2026-12-27T12:00:00Z', (s) => { s.playerX = 20; s.kills = 9 }) }]
  const local = remoteWorld('world-local', '2026-12-26T09:00:00Z', (s) => { s.playerX = 9; s.kills = 2 })
  await page.addInitScript((save) => { if (!localStorage.getItem('web10-dreamcast-rpg:save:v1')) localStorage.setItem('web10-dreamcast-rpg:save:v1', JSON.stringify(save)) }, local)
  await mockWorldsNode(page, docs)
  await page.goto('/games/web10-quest/')
  await page.locator('#dc-conflict-dialog').getByRole('button', { name: 'Use the web10 save' }).click()
  await expect(page.locator('#dc-pos')).toHaveText('20,9')
  await expect(page.locator('#dc-ko')).toHaveText('9')
  const backup = await page.evaluate(() => JSON.parse(localStorage.getItem('web10-dreamcast-rpg:save:v1:replaced')!))
  expect(backup.world_id).toBe('world-local')
  await expect(page.locator('#dc-save-chip')).toContainText('Synced')
})

test('Web10 Quest: signed out of web10 on a linked device shows Sign in and never writes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('web10-dreamcast-rpg:cloud-linked', '1'))
  const writes: string[] = []
  await page.route('**/v3/**', (r) => {
    const path = new URL(r.request().url()).pathname
    if (path !== '/v3/apps/register') writes.push(path) // the SDK's own anonymous app ping is not a save
    return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  await page.goto('/games/web10-quest/')
  await expect(page.locator('#dc-save-chip')).toContainText('Sign in')
  await page.locator('#dc-canvas').focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(4500)
  expect(writes).toEqual([])
  await expect(page.locator('#dc-pos')).toHaveText('9,9') // play continues, saved on the device
})

test('Web10 Quest: owner shares a world with viewer role, removes a viewer, toggles link, and lists shared worlds', async ({ page }) => {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  await page.context().addCookies([{ name: 'token', value: jwt, url: `http://127.0.0.1:${process.env.APPATHON_E2E_PORT ?? 4173}` }])
  await page.addInitScript(() => localStorage.setItem('web10-dreamcast-rpg:cloud-linked', '1'))

  const aliceWorld = remoteWorld('world-alice', '2026-12-27T10:00:00Z', (s) => { s.playerX = 12; s.kills = 4 })
  const bobWorld = (() => {
    const s = createInitialState('ranger', 888, 'world-bob')
    s.playerX = 9
    s.kills = 6
    return serializeWorld(s, { username: 'bob', provider: 'api.localhost' }, new Date('2026-12-27T11:00:00Z'))
  })()
  const bobShareGroup = 'api.localhost/groups/users/bob/dreamcast-doc-bob'
  const groups = new Map<string, { group_id: string; tags: string[]; members: Map<string, string>; roles: unknown[] }>([
    [bobShareGroup, { group_id: bobShareGroup, tags: ['web10-dreamcast-share'], members: new Map([['bob', 'owner'], ['alice', 'viewer']]), roles: [] }],
  ])
  const docs = new Map<string, { doc_id: string; author_key: string; body: WorldSave; groups: string[] }>([
    ['doc-1', { doc_id: 'doc-1', author_key: 'alice', body: aliceWorld, groups: ['api.localhost/groups/users/alice/web10-dreamcast'] }],
    ['doc-bob', { doc_id: 'doc-bob', author_key: 'bob', body: bobWorld, groups: [bobShareGroup] }],
    // Spoofed doc authored by mallory in bob's share group must not appear.
    ['doc-spoof', { doc_id: 'doc-spoof', author_key: 'mallory', body: remoteWorld('world-spoof', '2026-12-28T00:00:00Z', () => undefined), groups: [bobShareGroup] }],
  ])
  const calls: Array<{ path: string; payload: Record<string, any> }> = []
  await page.route('**/v3/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/v3/', '')
    const payload = (route.request().postDataJSON() ?? {}) as Record<string, any>
    calls.push({ path, payload })
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    if (path === 'access/verify') return json({ status: 'ok' })
    if (path === 'groups/create') {
      const gid = `api.localhost/groups/users/alice/${String(payload.name).toLowerCase()}`
      if (!groups.has(gid)) {
        groups.set(gid, {
          group_id: gid,
          tags: payload.tags ?? [],
          roles: payload.roles ?? [],
          members: new Map((payload.members ?? []).map((m: any) => [m.member_key, m.role])),
        })
      }
      return json({ group_id: gid })
    }
    if (path === 'groups/list') {
      const tags = (payload.tags ?? []) as string[]
      return json([...groups.values()].filter((g) => g.members.has('alice') && tags.every((t) => g.tags.includes(t))).map((g) => ({ group_id: g.group_id })))
    }
    if (path === 'groups/members/list') {
      const g = groups.get(payload.group_id)
      return g ? json([...g.members.entries()].map(([member_key, role]) => ({ member_key, role }))) : json({ detail: 'not found' }, 404)
    }
    if (path === 'groups/members/add') {
      groups.get(payload.group_id)?.members.set(payload.member_key, payload.role)
      return json({ member_key: payload.member_key, role: payload.role })
    }
    if (path === 'groups/members/remove') {
      groups.get(payload.group_id)?.members.delete(payload.member_key)
      return json({ member_key: payload.member_key })
    }
    if (path === 'attachment') {
      const d = docs.get(payload.doc_id)
      if (d && payload.attached !== false && !d.groups.includes(payload.group_id)) d.groups.push(payload.group_id)
      return json({ doc_id: payload.doc_id, group_id: payload.group_id, attached: payload.attached !== false })
    }
    if (path === 'read') {
      if (payload.doc_id) {
        const d = docs.get(payload.doc_id)
        return d ? json(d) : json({ detail: 'not found' }, 404)
      }
      const wanted = new Set(payload.groups ?? [])
      return json([...docs.values()].filter((d) => d.groups.some((g) => wanted.has(g))))
    }
    return json({})
  })

  await page.goto('/games/web10-quest/')
  await expect(page.locator('#dc-save-chip')).toContainText('Synced')
  await page.getByRole('button', { name: /Synced/ }).click()
  const sharedList = page.locator('#dc-shared-list')
  await expect(sharedList).toContainText('@bob')
  await expect(sharedList).not.toContainText('mallory')

  await page.getByRole('button', { name: 'Share world' }).click()
  await expect(page).toHaveURL(/dialog=share/)
  const dialog = page.locator('#dc-share-dialog')
  await expect(dialog).toBeVisible()
  await page.locator('#dc-share-input').fill('@bob')
  await page.locator('#dc-share-add').click()
  await expect(page.locator('#dc-share-people')).toContainText('bob')
  const shareGroupCall = calls.find((c) => c.path === 'groups/create' && c.payload.name === 'dreamcast-doc-1')!
  expect(shareGroupCall.payload.join_policy).toBe('invite')
  expect(shareGroupCall.payload.tags).toEqual(['web10-dreamcast-share'])
  expect(shareGroupCall.payload.roles).toContainEqual({ name: 'viewer', permissions: { web10_dreamcast_worlds: ['readAll'] } })
  expect(groups.get('api.localhost/groups/users/alice/dreamcast-doc-1')!.members.get('bob')).toBe('viewer')
  expect(groups.get('api.localhost/groups/users/alice/dreamcast-doc-1')!.members.has('anyone')).toBe(false)

  // Toggle Anyone with the link ON and OFF.
  const linkSwitch = page.locator('#dc-share-link')
  await linkSwitch.check()
  await expect(page.locator('#dc-share-link-note')).toContainText('No account needed')
  expect(groups.get('api.localhost/groups/users/alice/dreamcast-doc-1')!.members.get('anyone')).toBe('viewer')
  await linkSwitch.uncheck()
  await expect(page.locator('#dc-share-link-note')).toContainText('Only the people above')
  expect(groups.get('api.localhost/groups/users/alice/dreamcast-doc-1')!.members.has('anyone')).toBe(false)

  // Remove bob.
  await page.getByRole('button', { name: 'Remove bob' }).click()
  await expect(page.locator('#dc-share-people')).not.toContainText('bob')
  await page.locator('#dc-share-close').click()
  await expect(page).not.toHaveURL(/dialog=share/)
})

test('Web10 Quest: signed-out visitor walks through a shared world read-only without touching localStorage or web10', async ({ page }) => {
  const localOwn = remoteWorld('world-mine', '2026-12-26T08:00:00Z', (s) => { s.playerX = 10; s.kills = 2 })
  await page.addInitScript((save) => {
    if (!localStorage.getItem('web10-dreamcast-rpg:save:v1')) {
      localStorage.setItem('web10-dreamcast-rpg:save:v1', JSON.stringify(save))
    }
  }, localOwn)
  const visitedWorld = (() => {
    const s = createInitialState('alien', 555, 'world-alice')
    s.playerX = 8
    s.playerY = 9
    s.kills = 7
    s.openedChestKeys.add('12,6')
    return serializeWorld(s, { username: 'alice', provider: 'api.localhost' }, new Date('2026-12-27T12:00:00Z'))
  })()
  const writes: string[] = []
  await page.route('**/v3/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/v3/', '')
    const payload = (route.request().postDataJSON() ?? {}) as Record<string, any>
    if (path !== 'read' && path !== 'apps/register') writes.push(path)
    if (path === 'read' && payload.doc_id === 'doc-shared') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ doc_id: 'doc-shared', author_key: 'alice', body: visitedWorld }) })
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'not found' }) })
  })

  await page.goto('/games/web10-quest/?visit=doc-shared')
  await expect(page.locator('#dc-visit-chip')).toContainText('Visiting @alice')
  await expect(page.locator('#dc-save-chip')).toBeHidden()
  await expect(page.locator('#dc-restart')).toBeHidden()
  await expect(page.locator('#dc-pos')).toHaveText('8,9')
  await expect(page.locator('#dc-ko')).toHaveText('7')
  await expect(page.locator('#dc-banner')).toContainText('read-only')

  await page.locator('#dc-canvas').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#dc-pos')).toHaveText('9,9')
  await expect(page.locator('#dc-canvas')).toHaveAttribute('data-pose', /^side-/)
  await page.waitForTimeout(300)
  expect(writes).toEqual([])

  // Visitor's own localStorage save is completely untouched.
  const storedAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('web10-dreamcast-rpg:save:v1')!))
  expect(storedAfter.world_id).toBe('world-mine')
  expect(storedAfter.hero.playerX).toBe(10)

  // Leaving visit mode restores their own world.
  await page.locator('#dc-visit-exit').click()
  await expect(page).not.toHaveURL(/visit=/)
  await expect(page.locator('#dc-pos')).toHaveText('10,9')
  await expect(page.locator('#dc-ko')).toHaveText('2')
})

test('Web10 Quest: missing or private visit link shows a clean error with Back to my world', async ({ page }) => {
  await page.route('**/v3/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/v3/', '')
    if (path === 'read') return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ detail: 'Forbidden' }) })
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/games/web10-quest/?visit=doc-private')
  const dialog = page.locator('#dc-visit-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Sign in to visit')
  await expect(page.locator('#dc-visit-signin')).toBeVisible()
  await page.locator('#dc-visit-back').click()
  await expect(page).not.toHaveURL(/visit=/)
})

test('Web10 Quest: move, switch class, and inspect 10 gear slots', async ({ page }) => {
  await page.goto('/games/web10-quest/')
  await page.getByRole('button', { name: 'Alien' }).click()
  await expect(page).toHaveURL(/hero=alien/)
  await page.keyboard.press('ArrowRight')
  await page.getByRole('button', { name: 'Gear (10)' }).click()
  await expect(page.locator('.gear-slot')).toHaveCount(10)
  await page.keyboard.press('Escape')
})

test('Web10 Quest: real-time A/B controls, Mad-Libs quest log, and 8 Vaults atlas', async ({ page }) => {
  await page.goto('/games/web10-quest/')
  await page.locator('#dc-canvas').focus()
  await page.keyboard.press('KeyZ') // Slot A slash
  await page.keyboard.press('KeyX') // Slot B shot
  await page.getByRole('button', { name: 'Quests' }).click()
  await expect(page.locator('#dc-quests-dialog')).toBeVisible()
  await expect(page.locator('#dc-quest-combo')).toContainText('729,000,000')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Vaults' }).click()
  await expect(page.locator('#dc-atlas-dialog')).toBeVisible()
  await expect(page.locator('#dc-vault-list li')).toHaveCount(8)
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

test('account button appears across shelves, hubs, games, and art with zero network calls when signed out', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (request) => {
    if (/\/v3\//.test(request.url()) || /wapi\.js/.test(request.url())) calls.push(request.url())
  })
  for (const path of ['/', '/games/', '/art/', '/hubs/', '/games/stack/', '/art/art-toys/']) {
    await page.goto(path)
    await expect(page.locator('#web10-account-open'), path).toBeVisible()
  }
  expect(calls).toEqual([])
  await page.locator('#web10-account-open').click()
  const panel = page.locator('#web10-account-panel')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Sign in to save your art')
  await expect(panel.getByRole('button', { name: 'Sign in with web10' })).toBeVisible()
  for (const app of ['Social', 'Games', 'Art', 'Drive', 'Hubs']) {
    await expect(panel.getByRole('link', { name: app, exact: true })).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()

  // On games, the identity card pitches saving scores and joining the leaderboard.
  await page.goto('/games/tetris/')
  await page.locator('#web10-account-open').click()
  await expect(panel).toContainText('web10 Games')
  await expect(panel).toContainText('Claim your spot on the board!')
  await expect(panel).toContainText('Climb the leaderboard')
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
})

test('account menu shows web10 profile, lazy-loads groups, previews before switching, persists across apps, and signs out', async ({ page }) => {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ username: 'alice', provider: 'api.localhost', expires: '2099-01-01T00:00:00Z' })}.sig`
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const groupId = 'api.localhost/groups/users/alice/century-club'
  const calls: string[] = []
  await page.context().addCookies([{ name: 'token', value: jwt, url: `http://127.0.0.1:${process.env.APPATHON_E2E_PORT ?? 4173}` }])
  await page.route('https://media.web10.app/alice.jpg', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(pixel.split(',')[1]!, 'base64') }))
  await page.route('https://media.web10.app/club.jpg', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(pixel.split(',')[1]!, 'base64') }))
  await page.route('**/v3/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    calls.push(path)
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    if (path === '/v3/groups/list') return json([{ group_id: groupId, my_role: 'owner' }])
    if (path === '/v3/groups/get') return json({ group_id: groupId, roles: [{ name: 'owner', permissions: { '*': ['readAll', 'create'] } }] })
    if (path === '/v3/query') {
      const sql = (route.request().postDataJSON() as { sql?: string })?.sql ?? ''
      if (sql.includes('FROM profile')) {
        return json({ rows: [{ author_key: 'alice', body: JSON.stringify({ display_name: 'Alice Vance' }), avatar_url: 'https://media.web10.app/alice.jpg' }] })
      }
      if (sql.includes('web10-social-group-identity')) {
        return json({ rows: [{ group_id: groupId, author_key: 'alice', body: JSON.stringify({ name: 'Century Club' }), avatar_url: 'https://media.web10.app/club.jpg' }] })
      }
      return json({ rows: [] })
    }
    return json({})
  })

  await page.goto('/games/stack/')
  await expect(page.locator('#web10-account-open img.w10-acc-avatar')).toHaveAttribute('src', 'https://media.web10.app/alice.jpg')
  // Eligible groups are never fetched until the popover opens.
  expect(calls.filter((p) => p === '/v3/groups/list')).toEqual([])

  await page.locator('#web10-account-open').click()
  const panel = page.locator('#web10-account-panel')
  await expect(panel).toContainText('Alice Vance')
  await expect(panel.getByRole('link', { name: 'View profile on Social' })).toHaveAttribute('href', 'http://social.localhost/u/alice')
  // Identity picker starts collapsed by default until the player opens it.
  const idToggle = panel.getByRole('button', { name: /Switch identity/ })
  await expect(idToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(panel.getByRole('option', { name: /Century Club/ })).toHaveCount(0)
  await idToggle.click()
  await expect(idToggle).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('option', { name: /Century Club/ })).toBeVisible()

  // Previewing does not commit until Use identity is clicked; Escape discards preview.
  await panel.getByRole('option', { name: /Century Club/ }).click()
  await expect(panel.getByRole('button', { name: 'Use identity' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(page.locator('#web10-account-open')).toHaveAttribute('data-acting', 'personal')

  // Reopen, expand Switch identity, select, and confirm.
  await page.locator('#web10-account-open').click()
  await panel.getByRole('button', { name: /Switch identity/ }).click()
  await panel.getByRole('option', { name: /Century Club/ }).click()
  await panel.getByRole('button', { name: 'Use identity' }).click()
  await expect(page.locator('#web10-account-open')).toHaveAttribute('data-acting', 'group')
  await expect(panel).toContainText('Acting as @century-club')
  await expect(panel.getByRole('link', { name: 'View group on Social' })).toBeVisible()

  // Persists across navigating to another Appathon app (same origin).
  await page.goto('/art/art-toys/')
  await expect(page.locator('#web10-account-open')).toHaveAttribute('data-acting', 'group')

  // And across the launcher shelf.
  await page.goto('/')
  await expect(page.locator('#web10-account-open')).toHaveAttribute('data-acting', 'group')

  // Sign out resets everything.
  await page.locator('#web10-account-open').click()
  await panel.getByRole('button', { name: /Sign out @alice/ }).click()
  await expect(page.locator('#web10-account-open')).toHaveAttribute('data-acting', 'none')
})

test('account menu always stacks above game canvases and controls (Tetris regression)', async ({ page }) => {
  for (const vp of [{ width: 680, height: 760 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(vp)
    await page.goto('/games/tetris/')
    await page.locator('#web10-account-open').click()
    const panel = page.locator('.w10-acc-panel')
    await expect(panel).toBeVisible()
    const hitTop = await page.evaluate(() => {
      const p = document.querySelector('.w10-acc-panel')!
      const r = p.getBoundingClientRect()
      if (r.top < 0 || r.bottom > window.innerHeight + 1 || r.left < 0 || r.right > window.innerWidth + 1) return false
      const samples: Array<[number, number]> = [
        [r.left + r.width * 0.25, r.top + r.height * 0.25],
        [r.left + r.width * 0.25, r.top + r.height * 0.65],
        [r.left + r.width * 0.5, r.top + r.height * 0.85],
      ]
      return samples.every(([x, y]) => {
        const el = document.elementFromPoint(x, y)
        return el !== null && p.contains(el)
      })
    })
    expect(hitTop, `${vp.width}x${vp.height}`).toBe(true)
  }
})
