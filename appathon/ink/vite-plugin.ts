import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { extname, join, resolve } from 'node:path'
import type { Connect, Plugin } from 'vite'

const types: Record<string, string> = {
  '.html': 'text/html',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

const STORE_ASSETS = [
  'manifest.json',
  'favicon.ico',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
  'og-image.png',
  'assistant-contract.json',
]

/** Serves `/ink/wapi.js` during dev/preview and emits Ink assets when `BUILD_INK=1`. */
export function inkFiles(root: string): Plugin {
  const wapi = resolve(root, '../sdk/dist/wapi.js')
  const inkDir = resolve(root, 'ink')

  const sendFile = (res: ServerResponse, path: string, next: () => void) => {
    if (!existsSync(path) || !statSync(path).isFile()) return next()
    res.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    createReadStream(path).pipe(res)
  }

  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const url = (req.url ?? '').split('?')[0]!
    if (url === '/ink/wapi.js') return sendFile(res, wapi, next)
    if (url.startsWith('/ink/') && STORE_ASSETS.includes(url.slice('/ink/'.length))) {
      return sendFile(res, join(inkDir, url.slice('/ink/'.length)), next)
    }
    return next()
  }

  return {
    name: 'web10-ink-files',
    configureServer(server) { server.middlewares.use(serve) },
    configurePreviewServer(server) { server.middlewares.use(serve) },
    generateBundle() {
      if (process.env.BUILD_INK !== '1') return
      this.emitFile({ type: 'asset', fileName: 'ink/wapi.js', source: readFileSync(wapi) })
      for (const asset of STORE_ASSETS) {
        const path = join(inkDir, asset)
        if (existsSync(path)) this.emitFile({ type: 'asset', fileName: `ink/${asset}`, source: readFileSync(path) })
      }
    },
  }
}
