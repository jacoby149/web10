// Builds the standalone Cloudflare Pages site for learning.web10.app:
//   dist-sites/learning
// Deploy with:
//   wrangler pages deploy dist-sites/learning --project-name web10-learning --branch dev
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const dist = join(root, 'dist')
const out = join(root, 'dist-sites/learning')

execFileSync('bun', ['run', 'build'], {
  cwd: root,
  stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, BUILD_LEARNING: '1' },
})

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const files = (dir) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(dir, name)).isFile())

/** Copies the built asset graph referenced by an HTML entry point. */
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

const rewriteAssets = (html) => html.replace(/(href|src)="(\.\.\/)+assets\//g, '$1="/assets/')

const pages = [
  ['learning/index.html', 'index.html'],
  ['learning/math/index.html', 'math/index.html'],
  ['learning/reading/index.html', 'reading/index.html'],
]

for (const [src, dest] of pages) {
  copyPage(src)
  const target = join(out, dest)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, rewriteAssets(readFileSync(join(dist, src), 'utf8')))
}

const storeAssets = ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'og-image.png']
for (const asset of storeAssets) {
  cpSync(join(dist, 'learning', asset), join(out, asset))
}
for (const sub of ['math', 'reading']) {
  cpSync(join(root, 'learning', sub, 'icon.svg'), join(out, sub, 'icon.svg'))
  const og = join(root, 'learning', sub, 'og-image.png')
  if (existsSync(og)) cpSync(og, join(out, sub, 'og-image.png'))
}

// Keep /learning/* URLs working if someone copies a local-dev link.
writeFileSync(join(out, '_redirects'), '/learning/ / 302\n/learning/* /:splat 302\n')
writeFileSync(
  join(out, '404.html'),
  '<!doctype html><meta charset="utf-8"><title>Not found · web10 Learning</title><p>Not found. <a href="/">Open web10 Learning</a></p>\n',
)
writeFileSync(join(out, '_headers'), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

/manifest.json
  Content-Type: application/manifest+json; charset=utf-8
  Access-Control-Allow-Origin: *

/icon*
  Access-Control-Allow-Origin: *

/apple-touch-icon.png
  Access-Control-Allow-Origin: *

/og-image.png
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400

/*/og-image.png
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`)

const all = files(out)
const LIMIT = 25 * 1024 * 1024
const over = all.filter((name) => statSync(join(out, name)).size > LIMIT)
if (over.length) throw new Error(`learning: over the 25 MiB Pages limit: ${over.join(', ')}`)
for (const dest of [...pages.map(([, file]) => file), ...storeAssets, 'math/icon.svg', 'reading/icon.svg']) {
  if (!existsSync(join(out, dest))) throw new Error(`${dest} missing from output`)
}
console.log(`${relative(root, out)}: ${all.length} files, ${(all.reduce((n, name) => n + statSync(join(out, name)).size, 0) / 1e6).toFixed(2)} MB`)
