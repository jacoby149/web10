import { chromium } from '@playwright/test'

const browser = await chromium.launch()
const page = await browser.newPage()
const log = (msg) => console.log('[dbg]', msg)

await page.route('**/v3/query', async (route) => {
  const body = await route.request().postDataJSON()
  const isFaceQuery = !!body.sql?.includes('FROM profile')
  log(`query call: face=${isFaceQuery} sql=${(body.sql ?? '').slice(0, 60).replaceAll('\n', ' ')}`)
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      rows: isFaceQuery
        ? [{ author_key: 'alice', body: JSON.stringify({ display_name: 'Alice' }), avatar_url: 'https://media.web10.app/alice.jpg' }]
        : [{ author_key: 'alice', score: 1240, mode: 'wrap' }],
    }),
  })
})
await page.route('**/v3/groups/list**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }))
await page.route('https://media.web10.app/alice.jpg', (r) => {
  log('MEDIA ROUTE HIT')
  return r.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAf/bAQMBAO8f8QAAAA==', 'base64') })
})
page.on('request', (req) => { if (req.url().includes('media.web10.app')) log('request: ' + req.url()) })
page.on('requestfailed', (req) => log('requestfailed: ' + req.url() + ' ' + req.failure()?.errorText))
page.on('console', (m) => { if (m.text().includes('leaderboard')) log('console: ' + m.text()) })

await page.goto('http://127.0.0.1:4173/games/snake/')
await page.getByRole('button', { name: 'Leaderboard' }).click()
await page.getByRole('tab', { name: 'Everyone' }).click()
await page.waitForTimeout(2500)
const html = await page.locator('#lb-list').innerHTML()
log('LIST HTML: ' + html)
await browser.close()
