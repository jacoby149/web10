/** Generates manifest.json, icon.svg, icon-192.png, and icon-512.png for every
 * game and art tool from the shared shelf covers in shared/entries.ts. */

import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { entries } from '../shared/entries.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const { chromium } = require('@playwright/test')

function metaContent(html, name) {
  const match = html.match(new RegExp(`<meta\\s+name="${name}"\\s+content="([^"]*)"`, 'i'))
  return match?.[1]?.trim() ?? ''
}

function linkTags(html) {
  if (html.includes('rel="manifest"')) return html
  const tags = [
    '    <link rel="manifest" href="manifest.json" />',
    '    <link rel="icon" href="icon.svg" type="image/svg+xml" />',
    '    <link rel="apple-touch-icon" href="icon-192.png" />',
  ].join('\n')
  return html.replace(/(\s*<title>)/, `\n${tags}$1`)
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 512, height: 512 } })

for (const entry of entries) {
  const dir = resolve(root, entry.path)
  const indexPath = resolve(dir, 'index.html')
  const html = readFileSync(indexPath, 'utf8')
  const description = metaContent(html, 'description') || entry.name
  const themeColor = metaContent(html, 'theme-color') || '#111210'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="512" height="512">${entry.cover}</svg>\n`

  writeFileSync(resolve(dir, 'icon.svg'), svg)
  const manifest = {
    name: `${entry.name} · web10 ${entry.kind}`,
    short_name: entry.name,
    description,
    categories: entry.categories,
    start_url: './',
    display: 'standalone',
    background_color: themeColor,
    theme_color: themeColor,
    icons: [
      { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  }
  writeFileSync(resolve(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  writeFileSync(indexPath, linkTags(html))

  for (const size of [192, 512]) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;overflow:hidden;background:${themeColor}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="${size}" height="${size}" style="display:block">${entry.cover}</svg></body></html>`)
    await page.screenshot({ path: resolve(dir, `icon-${size}.png`) })
  }
  console.log('generated', entry.path)
}

const driveIcon = resolve(root, 'drive/icon.svg')
try {
  const svg = readFileSync(driveIcon, 'utf8')
  for (const size of [192, 512]) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;overflow:hidden;background:#09090b">${svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}" style="display:block"`)}</body></html>`)
    await page.screenshot({ path: resolve(root, `drive/icon-${size}.png`) })
  }
  console.log('generated drive/icon-{192,512}.png')
} catch {
  // drive/icon.svg is optional when regenerating shelf assets only.
}

await browser.close()
