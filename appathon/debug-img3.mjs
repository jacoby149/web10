import { chromium } from '@playwright/test'
const b64 = process.env.PXB64
const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto('about:blank')
const r = await page.evaluate(async (b64) => {
  const img = new Image()
  const done = (how) => { window.__r = { how, w: img.naturalWidth, h: img.naturalHeight } }
  img.onload = () => done('load')
  img.onerror = () => done('error')
  img.src = 'data:image/jpeg;base64,' + b64
  return await new Promise((resolve) => {
    const t = setInterval(() => { if (window.__r) { clearInterval(t); resolve(window.__r) } }, 50)
    setTimeout(() => { clearInterval(t); resolve(window.__r ?? { how: 'timeout' }) }, 5000)
  })
}, b64)
console.log(JSON.stringify(r))
await browser.close()
