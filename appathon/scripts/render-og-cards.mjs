/** Generates bespoke 1200x630 opaque Open Graph cards (og-image.png) and
 * injects idempotent OG/Twitter meta tags into every Appathon game, art tool,
 * hub, shelf, and Drive HTML entry point. */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { entries } from '../shared/entries.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const { chromium } = require('@playwright/test')

const GAMES_ORIGIN = 'https://games.web10.app'
const DRIVE_ORIGIN = 'https://drive.web10.app'
const fontFile = resolve(root, 'node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2')
const fontDataUrl = `data:font/woff2;base64,${readFileSync(fontFile).toString('base64')}`

const HUBS = [
  { slug: 'chesshub', code: 'CH', name: 'ChessHub', description: 'One home for your chess identities and games across services.', color: '#1f2937', accent: '#60a5fa' },
  { slug: 'musichub', code: 'MH', name: 'MusicHub', description: 'Connect separate music identities and collections to your web10 profile.', color: '#1e1b4b', accent: '#a78bfa' },
  { slug: 'streamhub', code: 'SH', name: 'StreamHub', description: 'Keep a private watchlist across streaming services and share only what you choose.', color: '#0f172a', accent: '#38bdf8' },
  { slug: 'gameshub', code: 'GH', name: 'GamesHub', description: 'A curated profile hub for the games and streamers you explicitly follow.', color: '#14261c', accent: '#4ade80' },
  { slug: 'torahhub', code: 'TH', name: 'TorahHub', description: 'Collect Sefaria sources, Torah Anytime lectures, and study ideas with attribution.', color: '#271c10', accent: '#fbbf24' },
]

function metaContent(html, name) {
  const match = html.match(new RegExp(`<meta\\s+name="${name}"\\s+content="([^"]*)"`, 'i'))
  return match?.[1]?.trim() ?? ''
}

function escapeAttr(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function hexLuminance(hex) {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  if (!/^[0-9a-f]{6}$/i.test(full)) return 0.1
  const r = parseInt(full.slice(0, 2), 16) / 255
  const g = parseInt(full.slice(2, 4), 16) / 255
  const b = parseInt(full.slice(4, 6), 16) / 255
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function cardHtml({ title, description, badge, themeColor, coverSvg, viewBox = '0 0 200 200', codeMark, accent }) {
  const lum = hexLuminance(themeColor)
  const isLight = lum > 0.45
  const bg = isLight ? themeColor : '#0b0e18'
  const ink = isLight ? '#14171f' : '#fafafa'
  const muted = isLight ? 'rgba(20, 23, 31, 0.74)' : 'rgba(228, 228, 231, 0.78)'
  const pillBg = isLight ? 'rgba(20, 23, 31, 0.09)' : 'rgba(255, 255, 255, 0.11)'
  const pillBorder = isLight ? 'rgba(20, 23, 31, 0.16)' : 'rgba(255, 255, 255, 0.18)'
  const glow = accent || (isLight ? 'rgba(4, 103, 242, 0.18)' : themeColor)
  const frameBg = isLight ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.06)'
  const frameBorder = isLight ? 'rgba(20,23,31,0.12)' : 'rgba(255,255,255,0.16)'

  const artMarkup = coverSvg
    ? `<svg viewBox="${escapeAttr(viewBox)}" width="380" height="380" style="display:block;border-radius:30px">${coverSvg}</svg>`
    : `<div class="code-mark" style="background:linear-gradient(135deg, ${accent || '#0467f2'}, rgba(9,9,11,0.85))">${escapeAttr(codeMark || 'W10')}</div>`

  return `<!doctype html><html><head><style>
    @font-face {
      font-family: "Space Grotesk Variable";
      src: url("${fontDataUrl}") format("woff2");
      font-weight: 300 700;
      font-display: block;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 1200px; height: 630px; overflow: hidden; background: ${bg}; }
    body {
      position: relative;
      display: grid;
      grid-template-columns: 1fr 440px;
      align-items: center;
      gap: 44px;
      padding: 64px 72px;
      color: ${ink};
      font-family: "Space Grotesk Variable", system-ui, sans-serif;
      background:
        radial-gradient(ellipse 65% 80% at 82% 50%, ${glow}55, transparent 70%),
        radial-gradient(ellipse 50% 60% at 15% 18%, ${glow}28, transparent 72%),
        ${bg};
    }
    .copy { display: flex; flex-direction: column; gap: 22px; min-width: 0; z-index: 1; }
    .badge {
      display: inline-flex;
      width: fit-content;
      align-items: center;
      gap: 10px;
      padding: 9px 18px;
      border-radius: 9999px;
      background: ${pillBg};
      border: 1.5px solid ${pillBorder};
      font-size: 20px;
      font-weight: 600;
      letter-spacing: 0.02em;
    }
    .badge i {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #0467f2;
    }
    h1 {
      margin: 0;
      font-size: ${title.length > 16 ? '64px' : '78px'};
      font-weight: 700;
      line-height: 0.98;
      letter-spacing: -0.04em;
    }
    p {
      margin: 0;
      font-size: 28px;
      line-height: 1.32;
      color: ${muted};
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .cta {
      margin-top: 8px;
      display: inline-flex;
      width: fit-content;
      align-items: center;
      gap: 10px;
      padding: 12px 24px;
      border-radius: 14px;
      background: #0467f2;
      color: #fafafa;
      font-size: 22px;
      font-weight: 600;
      box-shadow: 0 10px 28px rgba(4, 103, 242, 0.34);
    }
    .art-wrap {
      display: grid;
      place-items: center;
      width: 420px;
      height: 420px;
      padding: 20px;
      border-radius: 42px;
      background: ${frameBg};
      border: 2px solid ${frameBorder};
      box-shadow: 0 28px 70px rgba(0, 0, 0, ${isLight ? '0.16' : '0.48'});
      transform: rotate(2.5deg);
    }
    .code-mark {
      display: grid;
      place-items: center;
      width: 380px;
      height: 380px;
      border-radius: 30px;
      color: #fafafa;
      font-size: 132px;
      font-weight: 700;
      letter-spacing: -0.05em;
    }
  </style></head><body>
    <div class="copy">
      <div class="badge"><i></i>${escapeAttr(badge)}</div>
      <h1>${escapeAttr(title)}</h1>
      <p>${escapeAttr(description)}</p>
      <div class="cta">${escapeAttr(badge.includes('art') ? 'Open tool →' : badge.includes('Drive') ? 'Open Drive →' : badge.includes('Learning') ? 'Start learning →' : badge.includes('hub') ? 'Open hub →' : 'Play now →')}</div>
    </div>
    <div class="art-wrap">${artMarkup}</div>
  </body></html>`
}

function upsertSocialMeta(html, { title, description, url, image, siteName, imageAlt }) {
  // Remove any previous OG/Twitter block we control so reruns are strictly idempotent.
  const stripped = html
    .replace(/\n?\s*<meta\s+property="og:[^"]+"\s+content="[^"]*"\s*\/?>/gi, '')
    .replace(/\n?\s*<meta\s+name="twitter:[^"]+"\s+content="[^"]*"\s*\/?>/gi, '')

  const block = [
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:site_name" content="${escapeAttr(siteName)}" />`,
    `    <meta property="og:title" content="${escapeAttr(title)}" />`,
    `    <meta property="og:description" content="${escapeAttr(description)}" />`,
    `    <meta property="og:url" content="${escapeAttr(url)}" />`,
    `    <meta property="og:image" content="${escapeAttr(image)}" />`,
    `    <meta property="og:image:width" content="1200" />`,
    `    <meta property="og:image:height" content="630" />`,
    `    <meta property="og:image:alt" content="${escapeAttr(imageAlt)}" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${escapeAttr(title)}" />`,
    `    <meta name="twitter:description" content="${escapeAttr(description)}" />`,
    `    <meta name="twitter:image" content="${escapeAttr(image)}" />`,
  ].join('\n')

  if (/<title>/i.test(stripped)) {
    return stripped.replace(/(\s*<title>)/i, `\n${block}$1`)
  }
  return stripped.replace(/<\/head>/i, `${block}\n  </head>`)
}

function findFallbackExecutable() {
  const cache = resolve(homedir(), 'Library/Caches/ms-playwright')
  if (!existsSync(cache)) return undefined
  const dirs = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()
  for (const d of dirs) {
    for (const rel of ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell', 'chrome-linux/headless_shell']) {
      const candidate = resolve(cache, d, rel)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

async function launchBrowser() {
  try { return await chromium.launch() } catch {
    const executablePath = findFallbackExecutable()
    if (!executablePath) throw new Error('No Chromium executable found; run npx playwright install chromium')
    return chromium.launch({ executablePath })
  }
}

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })

// 1. All 17 games + 4 art tools
for (const entry of entries) {
  const dir = resolve(root, entry.path)
  const indexPath = resolve(dir, 'index.html')
  const html = readFileSync(indexPath, 'utf8')
  const description = metaContent(html, 'description') || entry.name
  const themeColor = metaContent(html, 'theme-color') || '#09090b'
  const siteName = entry.kind === 'art' ? 'web10 art' : 'web10 games'
  const url = `${GAMES_ORIGIN}/${entry.path}`
  const image = `${url}og-image.png`

  await page.setContent(cardHtml({
    title: entry.name,
    description,
    badge: siteName,
    themeColor,
    coverSvg: entry.cover,
  }))
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: resolve(dir, 'og-image.png') })

  const nextHtml = upsertSocialMeta(html, {
    title: `${entry.name} · ${siteName}`,
    description,
    url,
    image,
    siteName,
    imageAlt: `${entry.name} cover artwork`,
  })
  writeFileSync(indexPath, nextHtml)
  console.log('og', entry.path)
}

// 2. Art shelf OG card (distinct from Games shelf)
{
  const artIcon = readFileSync(resolve(root, 'art/icon.svg'), 'utf8')
  const innerMatch = artIcon.match(/<svg[^>]*>([\s\S]*)<\/svg>/i)
  await page.setContent(cardHtml({
    title: 'web10 art',
    description: 'Voxel Painter, Painter, Art Toys, and Fractal Maker — creative tools that live on your web10.',
    badge: 'web10 art',
    themeColor: '#09090b',
    accent: '#a855f7',
    coverSvg: innerMatch ? innerMatch[1] : undefined,
  }))
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: resolve(root, 'art/og-image.png') })
  const indexPath = resolve(root, 'art/index.html')
  const html = readFileSync(indexPath, 'utf8')
  writeFileSync(indexPath, upsertSocialMeta(html, {
    title: 'web10 art',
    description: 'Voxel Painter, Painter, Art Toys, and Fractal Maker — creative tools that live on your web10.',
    url: `${GAMES_ORIGIN}/art/`,
    image: `${GAMES_ORIGIN}/art/og-image.png`,
    siteName: 'web10 art',
    imageAlt: 'web10 art creative tools',
  }))
  console.log('og art/')
}

// 3. Hubs shelf + 5 individual hubs
{
  await page.setContent(cardHtml({
    title: 'web10 hubs',
    description: 'Small, assistant-ready apps that bring your chess, music, streaming, games, and study into web10 Social.',
    badge: 'web10 hubs',
    themeColor: '#09090b',
    accent: '#0467f2',
    codeMark: 'HUB',
  }))
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: resolve(root, 'hubs/og-image.png') })
  const indexPath = resolve(root, 'hubs/index.html')
  writeFileSync(indexPath, upsertSocialMeta(readFileSync(indexPath, 'utf8'), {
    title: 'web10 hubs',
    description: 'Small, assistant-ready apps that bring your interests into web10 Social.',
    url: `${GAMES_ORIGIN}/hubs/`,
    image: `${GAMES_ORIGIN}/hubs/og-image.png`,
    siteName: 'web10 hubs',
    imageAlt: 'web10 hubs',
  }))
  console.log('og hubs/')

  for (const hub of HUBS) {
    const dir = resolve(root, `hubs/${hub.slug}`)
    const indexPath = resolve(dir, 'index.html')
    await page.setContent(cardHtml({
      title: hub.name,
      description: hub.description,
      badge: 'web10 hubs',
      themeColor: hub.color,
      accent: hub.accent,
      codeMark: hub.code,
    }))
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: resolve(dir, 'og-image.png') })
    writeFileSync(indexPath, upsertSocialMeta(readFileSync(indexPath, 'utf8'), {
      title: `${hub.name} · web10 hubs`,
      description: hub.description,
      url: `${GAMES_ORIGIN}/hubs/${hub.slug}/`,
      image: `${GAMES_ORIGIN}/hubs/${hub.slug}/og-image.png`,
      siteName: 'web10 hubs',
      imageAlt: `${hub.name} hub preview`,
    }))
    console.log(`og hubs/${hub.slug}/`)
  }
}

// 4. web10 Drive OG card
{
  const driveIcon = readFileSync(resolve(root, 'drive/icon.svg'), 'utf8')
  const innerMatch = driveIcon.match(/<svg[^>]*>([\s\S]*)<\/svg>/i)
  await page.setContent(cardHtml({
    title: 'web10 Drive',
    description: 'Docs, sheets, slides, notes, whiteboards, and PDFs stored on your own web10.',
    badge: 'web10 Drive',
    themeColor: '#09090b',
    accent: '#0467f2',
    coverSvg: innerMatch ? innerMatch[1] : undefined,
  }))
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: resolve(root, 'drive/og-image.png') })
  const indexPath = resolve(root, 'drive/index.html')
  writeFileSync(indexPath, upsertSocialMeta(readFileSync(indexPath, 'utf8'), {
    title: 'web10 Drive',
    description: 'Docs, sheets, slides, notes, whiteboards, and PDFs stored on your own web10.',
    url: `${DRIVE_ORIGIN}/`,
    image: `${DRIVE_ORIGIN}/og-image.png`,
    siteName: 'web10 Drive',
    imageAlt: 'web10 Drive',
  }))
  console.log('og drive/')
}

// 5. web10 Learning OG cards (home + Math + Reading)
const LEARNING_ORIGIN = 'https://learning.web10.app'
for (const item of [
  { dir: 'learning', url: `${LEARNING_ORIGIN}/`, image: `${LEARNING_ORIGIN}/og-image.png`, title: 'web10 Learning', description: 'Small-step math and reading sheets to print or write on by hand.', badge: 'web10 Learning', accent: '#0467f2' },
  { dir: 'learning/math', url: `${LEARNING_ORIGIN}/math/`, image: `${LEARNING_ORIGIN}/math/og-image.png`, title: 'web10 Math', description: 'Small-step math sheets to write on or print.', badge: 'web10 Learning', accent: '#0467f2' },
  { dir: 'learning/reading', url: `${LEARNING_ORIGIN}/reading/`, image: `${LEARNING_ORIGIN}/reading/og-image.png`, title: 'web10 Reading', description: 'Small-step reading and writing sheets to use on screen or print.', badge: 'web10 Learning', accent: '#10b981' },
]) {
  const iconSvg = readFileSync(resolve(root, `${item.dir}/icon.svg`), 'utf8')
  const innerMatch = iconSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i)
  const vbMatch = iconSvg.match(/viewBox="([^"]+)"/i)
  await page.setContent(cardHtml({
    title: item.title,
    description: item.description,
    badge: item.badge,
    themeColor: '#09090b',
    accent: item.accent,
    viewBox: vbMatch?.[1] ?? '0 0 200 200',
    coverSvg: innerMatch ? innerMatch[1] : undefined,
  }))
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: resolve(root, `${item.dir}/og-image.png`) })
  const indexPath = resolve(root, `${item.dir}/index.html`)
  writeFileSync(indexPath, upsertSocialMeta(readFileSync(indexPath, 'utf8'), {
    title: item.title,
    description: item.description,
    url: item.url,
    image: item.image,
    siteName: 'web10 Learning',
    imageAlt: item.title,
  }))
  console.log(`og ${item.dir}/`)
}

await browser.close()
console.log('ALL_OG_CARDS_DONE')
