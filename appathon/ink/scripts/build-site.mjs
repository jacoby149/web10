// Builds the standalone Cloudflare Pages site for ink.web10.app:
//   dist-sites/ink
// Deploy with:
//   wrangler pages deploy dist-sites/ink --project-name web10-ink --branch dev
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const dist = join(root, 'dist')
const out = join(root, 'dist-sites/ink')

execFileSync('bun', ['run', 'build'], {
  cwd: root,
  stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, BUILD_INK: '1' },
})

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const files = (dir) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(dir, name)).isFile())

/** Copies the built asset graph referenced by ink/index.html. */
function copyPage(page) {
  const names = files(join(dist, 'assets'))
  const seen = new Set()
  const follow = (body) => {
    for (const name of names) {
      if (!seen.has(name) && body.includes(name)) {
        seen.add(name)
        if (/\.(js|css)$/.test(name)) follow(readFileSync(join(dist, 'assets', name), 'utf8'))
      }
    }
  }
  follow(readFileSync(join(dist, page), 'utf8'))
  for (const name of seen) cpSync(join(dist, 'assets', name), join(out, 'assets', name))
}

// Serve Ink cleanly at both `/` (canonical for ink.web10.app) and `/ink/` (matches relative links).
cpSync(join(dist, 'ink'), join(out, 'ink'), { recursive: true })
copyPage('ink/index.html')

// Keep the manifest link next to its icons under `/ink/` so relative icon URLs resolve.
const inkHtmlPath = join(out, 'ink/index.html')
writeFileSync(
  inkHtmlPath,
  readFileSync(inkHtmlPath, 'utf8').replace(
    /(<link\s+rel="manifest"\s+href=")[^"]+(")/,
    '$1./manifest.json$2',
  ),
)

// Also publish root-level brand & metadata assets so `/favicon.ico`, `/og-image.png`,
// `/apple-touch-icon.png`, and `/icon.*` return 200 directly at https://ink.web10.app/.
for (const asset of ['favicon.ico', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'og-image.png', 'manifest.json']) {
  const src = join(dist, 'ink', asset)
  if (existsSync(src)) cpSync(src, join(out, asset))
}

// Preserve query params (`/?story=...`, `/?u=...`) when redirecting root to `/ink/`
// so relative asset paths inside `ink/index.html` always resolve identically.
writeFileSync(join(out, '_redirects'), '/ /ink/ 302\n')
writeFileSync(
  join(out, '404.html'),
  '<!doctype html><meta charset="utf-8"><title>Not found · web10 Ink</title><p>Not found. <a href="/ink/">Open web10 Ink</a></p>\n',
)
writeFileSync(join(out, '_headers'), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

/manifest.json
  Content-Type: application/manifest+json; charset=utf-8
  Access-Control-Allow-Origin: *

/favicon.ico
  Access-Control-Allow-Origin: *

/icon*
  Access-Control-Allow-Origin: *

/apple-touch-icon.png
  Access-Control-Allow-Origin: *

/og-image.png
  Access-Control-Allow-Origin: *

/ink/manifest.json
  Content-Type: application/manifest+json; charset=utf-8
  Access-Control-Allow-Origin: *

/ink/favicon.ico
  Access-Control-Allow-Origin: *

/ink/icon*
  Access-Control-Allow-Origin: *

/ink/apple-touch-icon.png
  Access-Control-Allow-Origin: *

/ink/og-image.png
  Access-Control-Allow-Origin: *

/ink/assistant-contract.json
  Access-Control-Allow-Origin: *

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`)

const all = files(out)
const LIMIT = 25 * 1024 * 1024
const over = all.filter((name) => statSync(join(out, name)).size > LIMIT)
if (over.length) throw new Error(`ink: over the 25 MiB Pages limit: ${over.join(', ')}`)
if (!existsSync(join(out, 'ink/index.html'))) throw new Error('ink/index.html missing from output')
console.log(`${relative(root, out)}: ${all.length} files, ${Math.round(all.reduce((n, name) => n + statSync(join(out, name)).size, 0) / 1e6)} MB`)
