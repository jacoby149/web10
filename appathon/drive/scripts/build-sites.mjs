// Builds the two Cloudflare Pages sites Drive needs:
//   dist-sites/drive  drive.web10.app: Drive itself, which holds a login
//   dist-sites/craft  craft.web10.app: the editor holder and ArtCraft builds, no login
// Neither site contains the other's pages, so an editor can never run on the
// address that holds the login.
//   node drive/scripts/build-sites.mjs           sharing off
//   DRIVE_SHARING=1 node drive/scripts/build-sites.mjs
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants } from 'node:zlib'
import { absolutizeDriveHtml, craftCsp } from '../vite-plugin.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const dist = join(root, 'dist')
const out = join(root, 'dist-sites')
const craft = join(root, '.craft')
const drive = process.env.VITE_DRIVE_ORIGIN ?? 'https://drive.web10.app'
const LIMIT = 25 * 1024 * 1024
const PART = 20 * 1024 * 1024

const read = (name) => JSON.parse(readFileSync(join(root, 'drive/src', name), 'utf8'))
const wanted = [...Object.values(read('registry.json')).map((a) => [a.craft, a.sha256]), ...Object.entries(read('studio.json')).map(([id, a]) => [id, a.sha256])]
for (const [name, sha] of wanted) {
  const stamp = join(craft, name, '.sha256')
  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== sha) throw new Error(`${name} is missing or out of date. Run: bun run craft`)
}

const sharing = process.env.DRIVE_SHARING === '1'
execFileSync('bun', ['run', 'build'], {
  cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, BUILD_DRIVE: '1', DRIVE_BUNDLE_CRAFT: '', VITE_DRIVE_SHARING: sharing ? '1' : '0' },
})
rmSync(out, { recursive: true, force: true })

const files = (dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(dir, name)).isFile())
const text = (site, name, body) => writeFileSync(join(out, site, name), body)

/** Copies the built files a page needs, following every reference between them. */
function copyPage(site, page) {
  const names = files(join(dist, 'assets'))
  const seen = new Set()
  const follow = (body) => {
    for (const name of names) if (!seen.has(name) && body.includes(name)) {
      seen.add(name)
      if (/\.(js|css)$/.test(name)) follow(readFileSync(join(dist, 'assets', name), 'utf8'))
    }
  }
  follow(readFileSync(join(dist, page), 'utf8'))
  for (const name of seen) cpSync(join(dist, 'assets', name), join(out, site, 'assets', name))
}

mkdirSync(join(out, 'drive'), { recursive: true })
cpSync(join(dist, 'drive'), join(out, 'drive/drive'), { recursive: true, filter: (path) => !path.endsWith('holder.html') })
copyPage('drive', 'drive/index.html')
// Rewrite asset refs to root-absolute paths so nested category routes (/docs/<id>, /sheets/<id>, …)
// load every asset cleanly. Emit index.html at both / and /drive/ with NO top-level 404.html so
// Cloudflare Pages' native SPA fallback serves deep links with HTTP 200 (and keeps /assets/ 404s real).
const driveIndex = absolutizeDriveHtml(readFileSync(join(dist, 'drive/index.html'), 'utf8'))
text('drive', 'index.html', driveIndex)
text('drive', 'drive/index.html', driveIndex)
if (existsSync(join(dist, 'drive/og-image.png'))) cpSync(join(dist, 'drive/og-image.png'), join(out, 'drive/og-image.png'))
mkdirSync(join(out, 'drive/assets'), { recursive: true })
text('drive', 'assets/404.html', '<!doctype html><title>Not found</title><p>Asset not found.</p>\n')
text('drive', '_headers', `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

/drive/manifest.json
  Content-Type: application/manifest+json; charset=utf-8
  Access-Control-Allow-Origin: *

/drive/icon*
  Access-Control-Allow-Origin: *

/og-image.png
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400

/drive/og-image.png
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400

/drive/assistant-contract.json
  Access-Control-Allow-Origin: *

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`)

mkdirSync(join(out, 'craft/drive'), { recursive: true })
cpSync(join(dist, 'drive/holder.html'), join(out, 'craft/drive/holder.html'))
copyPage('craft', 'drive/holder.html')

// Pages refuses files over 25 MiB. Larger ones are compressed, cut into parts
// and joined again by _worker.js.
const large = {}
for (const [name] of wanted) for (const file of files(join(craft, name))) {
  const from = join(craft, name, file)
  if (file.split('/').some((part) => part.startsWith('.')) || /\.(br|gz)$/.test(file)) continue
  const path = `/craft/${name}/${file}`
  if (statSync(from).size <= LIMIT) { cpSync(from, join(out, 'craft', path)); continue }
  const bytes = readFileSync(from)
  const packed = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } })
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 20)
  const parts = []
  mkdirSync(join(out, 'craft/parts'), { recursive: true })
  for (let at = 0; at < packed.length; at += PART) {
    parts.push(`/parts/${hash}-${parts.length}.bin`)
    writeFileSync(join(out, 'craft', parts.at(-1)), packed.subarray(at, at + PART))
  }
  large[path] = { etag: `"${hash}"`, type: file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream', fixed: /-[0-9a-f]{12,}/.test(file), parts }
  console.log(path, bytes.length, '->', packed.length, `in ${parts.length}`)
}

const csp = craftCsp(drive)
text('craft', '_worker.js', readFileSync(join(root, 'drive/scripts/craft-worker.js'), 'utf8')
  .replace('/* LARGE */ {}', () => JSON.stringify(large)).replace('/* CSP */ \'\'', () => JSON.stringify(csp)))
text('craft', '_routes.json', JSON.stringify({ version: 1, include: Object.keys(large), exclude: [] }))
text('craft', '404.html', '<!doctype html><title>Not found</title><p>Not found.</p>\n')
text('craft', '_headers', `/*
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex

/craft/*
  Content-Security-Policy: ${csp}

/drive/*
  Content-Security-Policy: ${csp}

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`)

for (const site of ['drive', 'craft']) {
  const all = files(join(out, site))
  const over = all.filter((name) => statSync(join(out, site, name)).size > LIMIT)
  if (over.length) throw new Error(`${site}: over the 25 MiB Pages limit: ${over.join(', ')}`)
  console.log(`${relative(root, join(out, site))}: ${all.length} files, ${Math.round(all.reduce((n, name) => n + statSync(join(out, site, name)).size, 0) / 1e6)} MB`)
}
if (existsSync(join(out, 'craft/drive/index.html')) || existsSync(join(out, 'drive/craft')) || existsSync(join(out, 'drive/drive/holder.html'))) throw new Error('The two sites overlap.')
console.log(`Sharing is ${sharing ? 'ON: the web10 node must run API 6.56.1 or newer' : 'off'}`)
