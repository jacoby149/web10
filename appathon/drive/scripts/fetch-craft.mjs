// Downloads the pinned ArtCraft web builds into appathon/.craft (not in git)
// and refuses any archive whose SHA-256 does not match.
//   node drive/scripts/fetch-craft.mjs [app ...]
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '../../.craft')
const read = (name) => JSON.parse(readFileSync(join(here, '../src', name), 'utf8'))
const builds = Object.fromEntries([
  ...Object.values(read('registry.json')).map((a) => [a.craft, a]),
  ...Object.entries(read('studio.json')),
])
const wanted = process.argv.slice(2)
for (const name of wanted) if (!builds[name]) throw new Error(`Unknown app: ${name}. Known: ${Object.keys(builds).join(', ')}`)

mkdirSync(out, { recursive: true })
for (const [name, { version, sha256 }] of Object.entries(builds)) {
  if (wanted.length && !wanted.includes(name)) continue
  const target = join(out, name)
  const stamp = join(target, '.sha256')
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === sha256) { console.log(`${name} ${version} ready`); continue }
  const url = `https://github.com/storytold/${name}/releases/download/v${version}/${name}-web-${version}.zip`
  console.log(`${name} ${version} downloading`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  const got = createHash('sha256').update(bytes).digest('hex')
  if (got !== sha256) throw new Error(`${name}: SHA-256 is ${got}, expected ${sha256}`)
  const temp = join(out, `.${name}`)
  rmSync(temp, { recursive: true, force: true })
  mkdirSync(temp)
  writeFileSync(join(temp, 'a.zip'), bytes)
  execFileSync('unzip', ['-q', 'a.zip'], { cwd: temp })
  const inner = readdirSync(temp).find((d) => existsSync(join(temp, d, 'index.html')))
  if (!inner) throw new Error(`${name}: no index.html in the archive`)
  rmSync(target, { recursive: true, force: true })
  renameSync(join(temp, inner), target)
  rmSync(temp, { recursive: true, force: true })
  writeFileSync(stamp, sha256)
}
