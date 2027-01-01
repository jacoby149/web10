import { expect, test, type Page } from '@playwright/test'

const BASE_ARTICLES = [
  {
    doc_id: 'story-featured',
    author_key: 'maya',
    created_at: '2026-12-27T14:00:00Z',
    updated_at: '2026-12-27T14:00:00Z',
    body: {
      format: 'web10-ink-article',
      v: 1,
      title: 'Why the Small Web Feels Alive Again',
      subtitle: 'Notes on owning your archive, publishing slowly, and writing without an engagement trap.',
      markdown: [
        'For a decade we rented our best writing from platforms that could throttle it overnight.',
        '',
        '## A quieter kind of publishing',
        '',
        'When every essay lives in a collection you actually own, the rhythm changes. You stop chasing spikes and start building a body of work.',
        '',
        '> The best archive is the one that outlives the app you typed it in.',
        '',
        '- Draft privately in your own node',
        '- Publish to Discover when the piece is ready',
        '- Link straight from web10 Social',
      ].join('\n'),
      tags: ['essays', 'web10', 'indie-web'],
      cover_url: null,
      read_minutes: 4,
      status: 'published',
      published_at: '2026-12-27T14:00:00Z',
    },
  },
  {
    doc_id: 'story-second',
    author_key: 'devon',
    created_at: '2026-12-26T18:00:00Z',
    updated_at: '2026-12-26T18:00:00Z',
    body: {
      format: 'web10-ink-article',
      v: 1,
      title: 'Designing Calm Reading Rooms on the Browser',
      subtitle: 'Measure, serif rhythm, and why dark mode should never be pure black.',
      markdown: 'A good reading column sits near **68 characters** wide with generous line height.',
      tags: ['design', 'typography'],
      cover_url: null,
      read_minutes: 3,
      status: 'published',
      published_at: '2026-12-26T18:00:00Z',
    },
  },
]

async function mockInkApi(page: Page) {
  await page.route('http://api.localhost/**', async (route) => {
    const req = route.request()
    const url = req.url()
    if (url.endsWith('/v3/query') && req.method() === 'POST') {
      const payload = req.postDataJSON() as { sql?: string; prepare?: { face?: unknown } }
      if (payload.prepare?.face) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            rows: [
              { author_key: 'maya', body: { display_name: 'Maya Patel', bio: 'Essays on independent publishing and calm software.' } },
              { author_key: 'devon', body: { display_name: 'Devon Brooks', bio: 'Interface designer & typographer.' } },
            ],
          }),
        })
        return
      }
      const sql = payload.sql ?? ''
      let rows = BASE_ARTICLES
      if (sql.includes("doc_id = 'story-featured'")) rows = [BASE_ARTICLES[0]!]
      else if (sql.includes("doc_id = 'story-second'")) rows = [BASE_ARTICLES[1]!]
      else if (sql.includes("author_key IN ('maya')")) rows = [BASE_ARTICLES[0]!]
      else if (sql.includes("'design'")) rows = [BASE_ARTICLES[1]!]
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ rows }),
      })
      return
    }
    await route.fulfill({ status: 404, body: JSON.stringify({ detail: 'unmocked' }) })
  })
}

test('web10 Ink renders Discover, Reader, and Author views signed out with zero overflow', async ({ page }) => {
  await mockInkApi(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/ink/', { waitUntil: 'networkidle' })

  await expect(page.getByTestId('ink-feed-view')).toBeVisible()
  await expect(page.getByText('Why the Small Web Feels Alive Again')).toBeVisible()
  await expect(page.getByText('Maya Patel')).toBeVisible()

  await page.screenshot({ path: '../.context/ink-feed-desktop.png', fullPage: true })

  // Open featured story -> URL updates and serif reader renders Markdown
  await page.getByRole('button', { name: 'Why the Small Web Feels Alive Again' }).click()
  await expect(page).toHaveURL(/story=story-featured/)
  await expect(page.getByTestId('ink-reader-view')).toBeVisible()
  await expect(page.getByText('A quieter kind of publishing')).toBeVisible()
  await expect(page.getByTestId('ink-post-social')).toHaveAttribute('href', /social\.localhost\/feed\?compose=1/)
  await page.screenshot({ path: '../.context/ink-reader-desktop.png', fullPage: true })

  // Open author mini-publication -> URL updates
  await page.getByRole('button', { name: /Maya Patel/ }).click()
  await expect(page).toHaveURL(/\?u=maya/)
  await expect(page.getByTestId('ink-author-view')).toBeVisible()
  await expect(page.getByText('Essays on independent publishing and calm software.')).toBeVisible()

  // Mobile 375px check + light theme screenshot
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/ink/', { waitUntil: 'networkidle' })
  await expect(page.getByText('Why the Small Web Feels Alive Again')).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  expect(overflow).toBe(false)
  await page.screenshot({ path: '../.context/ink-feed-mobile.png', fullPage: true })

  // Dark theme check
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/ink/?theme=dark', { waitUntil: 'networkidle' })
  await expect(page.getByText('Why the Small Web Feels Alive Again')).toBeVisible()
  await page.screenshot({ path: '../.context/ink-feed-dark-desktop.png', fullPage: true })

  // Light theme reader check
  await page.goto('/ink/?theme=light&story=story-featured', { waitUntil: 'networkidle' })
  await expect(page.getByText('A quieter kind of publishing')).toBeVisible()
  await page.screenshot({ path: '../.context/ink-reader-light-desktop.png', fullPage: true })
})

function fakeJwt(username: string): string {
  const b64 = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url')
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    username,
    provider: 'api.localhost',
    site: 'ink.localhost',
    target: 'api.localhost',
    expires: new Date(Date.now() + 3600_000).toISOString(),
  })}.sig`
}

async function mockModeratedInkApi(page: Page, isAdmin: boolean) {
  let visible = [...BASE_ARTICLES]
  const hidden: Array<Record<string, unknown>> = []
  let autoHideUsers: string[] = []
  let words = ['zorbax']
  let moderationEnabled = true
  let autoModerate = true

  await page.route('http://api.localhost/**', async (route) => {
    const req = route.request()
    const url = req.url()
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

    if (url.endsWith('/am_admin')) return json({ admin: isAdmin })
    if (url.endsWith('/config')) {
      if (!isAdmin) return json({ detail: 'forbidden' }, 403)
      return json({
        moderation_enabled: moderationEnabled,
        auto_moderate: autoModerate,
        sensitive_words: words,
        auto_hide_users: autoHideUsers,
      })
    }
    if (url.endsWith('/config/update')) {
      if (!isAdmin) return json({ detail: 'forbidden' }, 403)
      const data = req.postDataJSON() as { update?: Record<string, unknown> }
      if (Array.isArray(data.update?.sensitive_words)) words = data.update.sensitive_words as string[]
      if (typeof data.update?.moderation_enabled === 'boolean') moderationEnabled = data.update.moderation_enabled
      if (typeof data.update?.auto_moderate === 'boolean') autoModerate = data.update.auto_moderate
      return json({ status: 'updated' })
    }
    if (url.endsWith('/v3/moderation/flags')) {
      if (!isAdmin) return json({ detail: 'forbidden' }, 403)
      return json({
        flags: [{
          username: 'maya',
          flag_count: 1,
          last_flagged: '2026-12-28T10:00:00Z',
          matched_words: ['zorbax'],
          doc_ids: ['story-featured'],
        }],
      })
    }
    if (url.endsWith('/v3/groups/hidden')) {
      if (!isAdmin) return json({ detail: 'forbidden' }, 403)
      return json({ hidden })
    }
    if (url.endsWith('/v3/groups/hide')) {
      if (!isAdmin) return json({ detail: 'forbidden' }, 403)
      const data = req.postDataJSON() as { doc_id: string }
      const target = visible.find((a) => a.doc_id === data.doc_id)
      if (target) {
        visible = visible.filter((a) => a.doc_id !== data.doc_id)
        hidden.unshift({
          doc_id: target.doc_id,
          author_key: target.author_key,
          hidden_at: '2027-01-01T12:00:00Z',
          moderator_key: 'admin',
          service: 'web10_ink_articles',
          body: target.body,
        })
      }
      return json({ status: 'hidden' })
    }
    if (url.endsWith('/v3/groups/unhide')) {
      if (!isAdmin) return json({ detail: 'forbidden' }, 403)
      const data = req.postDataJSON() as { doc_id: string }
      const idx = hidden.findIndex((h) => h.doc_id === data.doc_id)
      if (idx >= 0) {
        const [item] = hidden.splice(idx, 1)
        const original = BASE_ARTICLES.find((a) => a.doc_id === item?.doc_id)
        if (original && !visible.some((a) => a.doc_id === original.doc_id)) {
          visible = [original, ...visible]
        }
      }
      return json({ status: 'restored' })
    }
    if (url.endsWith('/v3/moderation/auto-hide')) {
      if (!isAdmin) return json({ detail: 'forbidden' }, 403)
      const data = req.postDataJSON() as { username: string; hide: boolean }
      if (data.hide && !autoHideUsers.includes(data.username)) autoHideUsers = [...autoHideUsers, data.username]
      if (!data.hide) autoHideUsers = autoHideUsers.filter((u) => u !== data.username)
      return json({ auto_hide_users: autoHideUsers })
    }
    if (url.endsWith('/v3/query') && req.method() === 'POST') {
      const payload = req.postDataJSON() as { sql?: string; prepare?: { face?: unknown } }
      if (payload.prepare?.face) {
        return json({
          rows: [
            { author_key: 'maya', body: { display_name: 'Maya Patel', bio: 'Essays.' } },
            { author_key: 'devon', body: { display_name: 'Devon Brooks', bio: 'Design.' } },
          ],
        })
      }
      const sql = payload.sql ?? ''
      if (sql.includes("doc_id = 'story-featured'")) {
        return json({ rows: visible.filter((a) => a.doc_id === 'story-featured') })
      }
      return json({ rows: visible })
    }
    return json({ detail: 'unmocked' }, 404)
  })
}

test('non-admin sees zero moderation controls and cannot open ?tab=moderation', async ({ page, context }) => {
  await context.addCookies([{
    name: 'token',
    value: fakeJwt('reader'),
    domain: '127.0.0.1',
    path: '/',
  }])
  await mockModeratedInkApi(page, false)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/ink/', { waitUntil: 'networkidle' })

  await expect(page.getByTestId('ink-tab-moderation')).toHaveCount(0)
  await expect(page.getByTestId('ink-hide-story-story-featured')).toHaveCount(0)

  await page.goto('/ink/?tab=moderation', { waitUntil: 'networkidle' })
  await expect(page.getByTestId('ink-not-found')).toBeVisible()
  await expect(page.getByTestId('ink-moderation-view')).toHaveCount(0)
})

test('node admin can hide a story from Discover, review flags, and restore it', async ({ page, context }) => {
  await context.addCookies([{
    name: 'token',
    value: fakeJwt('admin'),
    domain: '127.0.0.1',
    path: '/',
  }])
  await mockModeratedInkApi(page, true)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/ink/', { waitUntil: 'networkidle' })

  // Moderation tab & inline Hide are visible for node admins.
  await expect(page.getByTestId('ink-tab-moderation')).toBeVisible()
  await expect(page.getByTestId('ink-hide-story-story-featured')).toBeVisible()

  // Hide story from Discover directly.
  await page.getByTestId('ink-hide-story-story-featured').click()
  await expect(page.getByText('Why the Small Web Feels Alive Again')).toHaveCount(0)

  // Open Moderation tab -> hidden stories + review queue shown, NO ban control.
  await page.getByTestId('ink-tab-moderation').click()
  await expect(page).toHaveURL(/tab=moderation/)
  await expect(page.getByTestId('ink-moderation-view')).toBeVisible()
  await expect(page.getByTestId('ink-mod-hidden-story-featured')).toBeVisible()
  await expect(page.getByTestId('ink-mod-flag-maya')).toContainText('zorbax')
  await expect(page.getByRole('button', { name: /ban/i })).toHaveCount(0)

  await page.screenshot({ path: '../.context/ink-moderation-desktop.png', fullPage: true })

  // Mobile 375px overflow check + screenshot.
  await page.setViewportSize({ width: 375, height: 812 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  expect(overflow).toBe(false)
  await page.screenshot({ path: '../.context/ink-moderation-mobile.png', fullPage: true })

  // Dark theme moderation screenshot.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/ink/?theme=dark&tab=moderation', { waitUntil: 'networkidle' })
  await expect(page.getByTestId('ink-moderation-view')).toBeVisible()
  await page.screenshot({ path: '../.context/ink-moderation-dark-desktop.png', fullPage: true })

  // Light theme moderation screenshot.
  await page.goto('/ink/?theme=light&tab=moderation', { waitUntil: 'networkidle' })
  await expect(page.getByTestId('ink-moderation-view')).toBeVisible()
  await page.screenshot({ path: '../.context/ink-moderation-light-desktop.png', fullPage: true })

  // Unhide restores story to Discover feed.
  await page.getByTestId('ink-mod-unhide-story-featured').click()
  await expect(page.getByTestId('ink-mod-hidden-empty')).toBeVisible()
  await page.getByTestId('ink-tab-discover').click()
  await expect(page.getByText('Why the Small Web Feels Alive Again')).toBeVisible()
})
