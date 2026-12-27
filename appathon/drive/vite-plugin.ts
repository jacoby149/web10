import { cpSync, createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import type { Connect, Plugin } from 'vite'

const types: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.woff2': 'font/woff2', '.css': 'text/css',
}

/** ArtCraft builds may only talk to the address they are served from. */
export const craftCsp = (drive: string) => [
  "default-src 'self' data: blob:", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:", "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' data: blob:", "worker-src 'self' blob:", `frame-ancestors 'self' ${drive}`, "object-src 'none'", "base-uri 'self'", "form-action 'none'",
].join('; ')

const STORE_ASSETS = ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'assistant-contract.json']

/** Serves wapi.js, Excalidraw's fonts and the pinned ArtCraft builds. */
export function driveFiles(root: string): Plugin {
  const wapi = resolve(root, '../sdk/dist/wapi.js')
  const driveDir = resolve(root, 'drive')
  const fonts = resolve(root, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts')
  const craft = resolve(root, '.craft')

  const file = (res: ServerResponse, path: string, next: () => void) => {
    if (!existsSync(path) || !statSync(path).isFile()) return next()
    res.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    createReadStream(path).pipe(res)
  }
  const inside = (base: string, rest: string) => {
    const path = resolve(base, `.${decodeURIComponent(rest)}`)
    return path === base || path.startsWith(base + sep) ? path : base
  }
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const url = (req.url ?? '').split('?')[0]!
    if (url === '/drive/wapi.js') return file(res, wapi, next)
    if (url.startsWith('/drive/fonts/')) return file(res, inside(fonts, url.slice('/drive/fonts'.length)), next)
    if (!url.startsWith('/craft/')) return next()
    let path = inside(craft, url.slice('/craft'.length))
    if (url.endsWith('/')) path = join(path, 'index.html')
    if (!existsSync(path)) { res.statusCode = 404; res.end('Not installed. Run: bun run craft'); return }
    const drive = process.env.VITE_DRIVE_ORIGIN?.replaceAll(',', ' ') ?? `http://${(req.headers.host ?? '').replace(/^craft\./, 'drive.')}`
    res.setHeader('Content-Security-Policy', craftCsp(drive))
    if (/-[0-9a-f]{12,}/.test(path)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    file(res, path, next)
  }

  return {
    name: 'web10-drive-files',
    configureServer(server) { server.middlewares.use(serve) },
    configurePreviewServer(server) { server.middlewares.use(serve) },
    generateBundle() {
      if (process.env.BUILD_DRIVE !== '1') return
      this.emitFile({ type: 'asset', fileName: 'drive/wapi.js', source: readFileSync(wapi) })
      for (const asset of STORE_ASSETS) {
        const path = join(driveDir, asset)
        if (existsSync(path)) this.emitFile({ type: 'asset', fileName: `drive/${asset}`, source: readFileSync(path) })
      }
      for (const name of readdirSync(fonts, { recursive: true, encoding: 'utf8' })) {
        const path = join(fonts, name)
        if (statSync(path).isFile()) this.emitFile({ type: 'asset', fileName: `drive/fonts/${name}`, source: readFileSync(path) })
      }
    },
    writeBundle(options) {
      // Opt-in: the builds add about 1 GB. Hosts can also serve .craft directly.
      if (process.env.BUILD_DRIVE === '1' && process.env.DRIVE_BUNDLE_CRAFT === '1' && existsSync(craft)) cpSync(craft, join(options.dir!, 'craft'), { recursive: true })
    },
  }
}
