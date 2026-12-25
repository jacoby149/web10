import { chromium } from '@playwright/test'

const browser = await chromium.launch()
const page = await browser.newPage()
const log = (msg) => console.log('[dbg]', msg)

await page.route('https://media.web10.app/alice.jpg', (r) => {
  log('MEDIA ROUTE HIT')
  return r.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAf/bAQMBAO8f8QAAAA==', 'base64') })
})
page.on('response', (res) => { if (res.url().includes('media.web10.app')) log('response: ' + res.status() + ' ' + res.headers()['content-type']) })

await page.goto('about:blank')
const result = await page.evaluate(async () => {
  const img = new Image()
  img.referrerPolicy = 'no-referrer'
  const done = (how) => {
    window.__r = { how, w: img.naturalWidth, h: img.naturalHeight, src: img.src }
  }
  img.onload = () => done('load')
  img.onerror = () => done('error')
  img.src = 'https://media.web10.app/alice.jpg'
  return await new Promise((resolve) => {
    const t = setInterval(() => { if (window.__r) { clearInterval(t); resolve(window.__r) } }, 50)
    setTimeout(() => { clearInterval(t); resolve(window.__r ?? { how: 'timeout' }) }, 5000)
  })
})
log('in-page image result: ' + JSON.stringify(result))
await browser.close()
