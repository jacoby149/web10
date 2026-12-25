import { chromium } from '@playwright/test'

const browser = await chromium.launch()
const page = await browser.newPage()
const log = (msg) => console.log('[dbg]', msg)

await page.route('https://media.web10.app/alice.jpg', (r) => {
  return r.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAf/bAQMBAO8f8QAAAA==', 'base64') })
})

await page.goto('about:blank')
const result = await page.evaluate(async () => {
  try {
    const res = await fetch('https://media.web10.app/alice.jpg')
    const buf = await res.arrayBuffer()
    const bytes = [...new Uint8Array(buf).slice(0, 16)]
    return { status: res.status, type: res.type, len: buf.byteLength, bytes }
  } catch (e) {
    return { error: String(e) }
  }
})
log('fetch result: ' + JSON.stringify(result))

// Also try the same bytes via a data URL
const dataResult = await page.evaluate(async () => {
  const img = new Image()
  const done = (how) => { window.__r = { how, w: img.naturalWidth, h: img.naturalHeight } }
  img.onload = () => done('load')
  img.onerror = () => done('error')
  img.src = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAf/bAQMBAO8f8QAAAA=='
  return await new Promise((resolve) => {
    const t = setInterval(() => { if (window.__r) { clearInterval(t); resolve(window.__r) } }, 50)
    setTimeout(() => { clearInterval(t); resolve(window.__r ?? { how: 'timeout' }) }, 5000)
  })
})
log('data-url result: ' + JSON.stringify(dataResult))
await browser.close()
