/** Renders web10 Ink PNG icons (192, 512, 180) and the 1200x630 Open Graph card
 * from appathon/ink/icon.svg using the self-hosted Space Grotesk & Playfair fonts. */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const appathon = resolve(root, '..')
const require = createRequire(import.meta.url)
const { chromium } = require('@playwright/test')

const iconSvg = readFileSync(resolve(root, 'icon.svg'), 'utf8')
const displayFont = resolve(appathon, 'node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2')
const serifFont = resolve(appathon, 'node_modules/@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2')
const displayDataUrl = `data:font/woff2;base64,${readFileSync(displayFont).toString('base64')}`
const serifDataUrl = `data:font/woff2;base64,${readFileSync(serifFont).toString('base64')}`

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
const ogSvg = iconSvg.replace(/width="\d+" height="\d+"/, 'width="164" height="164" style="display:block;flex:none"')
await page.setContent(`<!doctype html><html><head><style>
  @font-face {
    font-family: "Space Grotesk Variable";
    src: url("${displayDataUrl}") format("woff2");
    font-weight: 300 700;
    font-display: block;
  }
  @font-face {
    font-family: "Playfair Display";
    src: url("${serifDataUrl}") format("woff2");
    font-weight: 700;
    font-display: block;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 1200px; height: 630px; overflow: hidden; background: #09090b; }
  body {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 28px;
    color: #fafafa;
    font-family: "Space Grotesk Variable", system-ui, sans-serif;
    background:
      radial-gradient(ellipse 68% 62% at 50% 40%, rgba(4, 103, 242, 0.28), transparent 72%),
      radial-gradient(ellipse 36% 34% at 24% 80%, rgba(125, 182, 255, 0.14), transparent 70%),
      #09090b;
  }
  .lockup { display: flex; align-items: center; gap: 28px; }
  .wordmark { font-size: 92px; font-weight: 700; letter-spacing: -0.04em; line-height: 1; }
  .wordmark .ten { color: #a8ceff; }
  .wordmark .sub { color: #7db6ff; font-family: "Playfair Display", Georgia, serif; font-weight: 700; margin-left: 14px; }
  .tagline { font-size: 30px; color: #a1a1aa; letter-spacing: -0.01em; margin: 0; }
</style></head><body>
  <div class="lockup">${ogSvg}<div class="wordmark">web<span class="ten">10</span><span class="sub">ink</span></div></div>
  <p class="tagline">Write and publish long-form stories you own.</p>
</body></html>`)
await page.screenshot({ path: resolve(root, 'og-image.png') })
console.log('generated og-image.png')

await browser.close()
