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
