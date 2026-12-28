/** Renders the root games.web10.app icon PNGs and 1200x630 Open Graph card
 * from appathon/icon.svg using the self-hosted Space Grotesk Variable font. */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const { chromium } = require('@playwright/test')

const iconSvg = readFileSync(resolve(root, 'icon.svg'), 'utf8')
const fontFile = resolve(root, 'node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2')
const fontDataUrl = `data:font/woff2;base64,${readFileSync(fontFile).toString('base64')}`

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 })

for (const [file, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  await page.setViewportSize({ width: size, height: size })
  const sized = iconSvg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}" style="display:block"`)
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;overflow:hidden;background:#09090b">${sized}</body></html>`)
  await page.screenshot({ path: resolve(root, file) })
  console.log('generated', file)
}

await page.setViewportSize({ width: 1200, height: 630 })
const ogSvg = iconSvg.replace(/width="\d+" height="\d+"/, 'width="196" height="196" style="display:block;flex:none"')
await page.setContent(`<!doctype html><html><head><style>
  @font-face {
    font-family: "Space Grotesk Variable";
    src: url("${fontDataUrl}") format("woff2");
    font-weight: 300 700;
    font-display: block;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 1200px; height: 630px; overflow: hidden; background: #09090b; }
  body {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 28px;
    color: #fafafa;
    font-family: "Space Grotesk Variable", system-ui, sans-serif;
    background:
      radial-gradient(ellipse 68% 62% at 50% 42%, rgba(4, 103, 242, 0.28), transparent 72%),
      radial-gradient(ellipse 38% 34% at 24% 78%, rgba(76, 151, 255, 0.12), transparent 70%),
      #09090b;
  }
  .lockup {
    display: flex;
    align-items: center;
    gap: 32px;
  }
  .wordmark {
    display: flex;
    align-items: baseline;
    font-size: 98px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.04em;
    color: #fafafa;
  }
  .wordmark em {
    font-style: normal;
    color: #a8ceff;
  }
  .wordmark span {
    margin-left: 18px;
    font-weight: 500;
    color: #d4d4d8;
    letter-spacing: -0.03em;
  }
  .tagline {
    margin: 0;
    font-size: 28px;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: #a1a1aa;
  }
  .dots {
    display: flex;
    gap: 14px;
    margin-top: 6px;
  }
  .dots i {
    display: block;
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }
</style></head><body>
  <div class="lockup">
    ${ogSvg}
    <div class="wordmark">web<em>10</em><span>games</span></div>
  </div>
  <p class="tagline">Free arcade games &amp; creative tools · yours on web10</p>
  <div class="dots" aria-hidden="true">
    <i style="background:#facc15"></i>
    <i style="background:#ff5c7c"></i>
    <i style="background:#4ade80"></i>
    <i style="background:#a8ceff"></i>
  </div>
</body></html>`)
await page.evaluate(() => document.fonts.ready)
await page.screenshot({ path: resolve(root, 'og-image.png') })
console.log('generated og-image.png')

await browser.close()
