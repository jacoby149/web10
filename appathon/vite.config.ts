import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { driveFiles } from './drive/vite-plugin.ts'
import { inkFiles } from './ink/vite-plugin.ts'

const root = fileURLToPath(new URL('.', import.meta.url))
const hubs = ['chesshub', 'musichub', 'streamhub', 'gameshub', 'torahhub']
const gameContracts = ['snake', 'sky-flap', '2048', 'stack', 'web10-blocks', 'bubble-shooter', 'tetris', 'minesweeper', 'logic-grid', 'solitaire', 'spider', 'brick-breaker', 'diggity-run', 'web10-quest', 'math-run', 'web10-worlds', 'web10-paintball']
const artContracts = ['voxel-painter', 'painter-studio', 'art-toys', 'fractal-maker']
const storeAssets = ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'og-image.png']
const learningStoreAssets = ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'og-image.png']
const rootBrandAssets = ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'og-image.png']

export default defineConfig({
  root,
  base: './',
  plugins: [react({ include: /(?:drive|ink)\/src\/.*\.tsx$/ }), driveFiles(root), inkFiles(root), {
    name: 'appathon-static-assistant-contracts',
    enforce: 'post',
    configureServer(server) {
      const mime: Record<string, string> = {
        'manifest.json': 'application/manifest+json; charset=utf-8',
        'icon.svg': 'image/svg+xml',
        'icon-192.png': 'image/png',
        'icon-512.png': 'image/png',
        'apple-touch-icon.png': 'image/png',
      }
      server.middlewares.use((req, res, next) => {
        const match = req.url?.split('?')[0]?.match(/^\/games\/(manifest\.json|icon\.svg|icon-192\.png|icon-512\.png|apple-touch-icon\.png)$/)
        if (!match) return next()
        const file = match[1]!
        res.setHeader('Content-Type', mime[file]!)
        res.end(readFileSync(resolve(root, file)))
      })
    },
    generateBundle(_options, bundle) {
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'asset' && /^(?:(?:games|art)\/[^/]+|drive)\/index\.html$/.test(fileName) && typeof chunk.source === 'string') {
          chunk.source = chunk.source
            .replace(/<link rel="manifest" href="[^"]*"\s*\/?>/, '<link rel="manifest" href="manifest.json" />')
            .replace(/<link rel="icon" href="[^"]*" type="image\/svg\+xml"\s*\/?>/, '<link rel="icon" href="icon.svg" type="image/svg+xml" />')
            .replace(/<link rel="apple-touch-icon" href="[^"]*"\s*\/?>/, '<link rel="apple-touch-icon" href="icon-192.png" />')
        }
        if (chunk.type === 'asset' && fileName === 'learning/index.html' && typeof chunk.source === 'string') {
          chunk.source = chunk.source
            .replace(/<link rel="manifest" href="[^"]*"\s*\/?>/, '<link rel="manifest" href="manifest.json" />')
            .replace(/<link rel="icon" href="[^"]*" type="image\/svg\+xml"\s*\/?>/, '<link rel="icon" href="icon.svg" type="image/svg+xml" />')
            .replace(/<link rel="apple-touch-icon" href="[^"]*"\s*\/?>/, '<link rel="apple-touch-icon" href="apple-touch-icon.png" />')
        }
        if (chunk.type === 'asset' && fileName === 'index.html' && typeof chunk.source === 'string') {
          chunk.source = chunk.source
            .replace(/<link rel="manifest" href="[^"]*"\s*\/?>/, '<link rel="manifest" href="./manifest.json" />')
            .replace(/<link rel="icon" href="[^"]*" type="image\/svg\+xml"\s*\/?>/, '<link rel="icon" href="./icon.svg" type="image/svg+xml" />')
            .replace(/<link rel="apple-touch-icon" href="[^"]*"\s*\/?>/, '<link rel="apple-touch-icon" href="./apple-touch-icon.png" />')
            .replace(/<img class="brand-icon" src="[^"]*"/, '<img class="brand-icon" src="./icon.svg"')
        }
        if (chunk.type === 'asset' && fileName === 'games/index.html' && typeof chunk.source === 'string') {
          chunk.source = chunk.source
            .replace(/<link rel="manifest" href="[^"]*"\s*\/?>/, '<link rel="manifest" href="./manifest.json" />')
            .replace(/<link rel="icon" href="[^"]*" type="image\/svg\+xml"\s*\/?>/, '<link rel="icon" href="./icon.svg" type="image/svg+xml" />')
            .replace(/<link rel="apple-touch-icon" href="[^"]*"\s*\/?>/, '<link rel="apple-touch-icon" href="./apple-touch-icon.png" />')
            .replace(/<img class="brand-icon" src="[^"]*"/, '<img class="brand-icon" src="./icon.svg"')
        }
        if (chunk.type === 'asset' && fileName === 'art/index.html' && typeof chunk.source === 'string') {
          chunk.source = chunk.source
            .replace(/<link rel="manifest" href="[^"]*"\s*\/?>/, '<link rel="manifest" href="../manifest.json" />')
            .replace(/<link rel="icon" href="[^"]*" type="image\/svg\+xml"\s*\/?>/, '<link rel="icon" href="./icon.svg" type="image/svg+xml" />')
            .replace(/<link rel="apple-touch-icon" href="[^"]*"\s*\/?>/, '<link rel="apple-touch-icon" href="../apple-touch-icon.png" />')
            .replace(/<img class="brand-icon" src="[^"]*"/, '<img class="brand-icon" src="./icon.svg"')
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: readFileSync(resolve(root, '_headers')),
      })
      this.emitFile({
        type: 'asset',
        fileName: '_redirects',
        source: readFileSync(resolve(root, '_redirects')),
      })
      for (const asset of rootBrandAssets) {
        this.emitFile({
          type: 'asset',
          fileName: asset,
          source: readFileSync(resolve(root, asset)),
        })
      }
      // Mirror the shelf manifest & icons at /games/ so the approved
      // https://games.web10.app/games/ App Store row resolves real JSON/SVG
      // instead of Cloudflare's SPA HTML fallback.
      for (const asset of ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
        this.emitFile({
          type: 'asset',
          fileName: `games/${asset}`,
          source: readFileSync(resolve(root, asset)),
        })
      }
      this.emitFile({
        type: 'asset',
        fileName: 'art/icon.svg',
        source: readFileSync(resolve(root, 'art/icon.svg')),
      })
      this.emitFile({
        type: 'asset',
        fileName: 'art/og-image.png',
        source: readFileSync(resolve(root, 'art/og-image.png')),
      })
      this.emitFile({
        type: 'asset',
        fileName: 'hubs/og-image.png',
        source: readFileSync(resolve(root, 'hubs/og-image.png')),
      })
      for (const hub of hubs) {
        this.emitFile({
          type: 'asset',
          fileName: `hubs/${hub}/assistant-contract.json`,
          source: readFileSync(resolve(root, `hubs/${hub}/assistant-contract.json`)),
        })
        this.emitFile({
          type: 'asset',
          fileName: `hubs/${hub}/og-image.png`,
          source: readFileSync(resolve(root, `hubs/${hub}/og-image.png`)),
        })
      }
      for (const game of gameContracts) {
        this.emitFile({
          type: 'asset',
          fileName: `games/${game}/assistant-contract.json`,
          source: readFileSync(resolve(root, `games/${game}/assistant-contract.json`)),
        })
        for (const asset of storeAssets) {
          this.emitFile({
            type: 'asset',
            fileName: `games/${game}/${asset}`,
            source: readFileSync(resolve(root, `games/${game}/${asset}`)),
          })
        }
      }
      if (process.env.BUILD_LEARNING === '1') {
        for (const asset of learningStoreAssets) {
          this.emitFile({
            type: 'asset',
            fileName: `learning/${asset}`,
            source: readFileSync(resolve(root, `learning/${asset}`)),
          })
        }
      }
      for (const tool of artContracts) {
        this.emitFile({
          type: 'asset',
          fileName: `art/${tool}/assistant-contract.json`,
          source: readFileSync(resolve(root, `art/${tool}/assistant-contract.json`)),
        })
        for (const asset of storeAssets) {
          this.emitFile({
            type: 'asset',
            fileName: `art/${tool}/${asset}`,
            source: readFileSync(resolve(root, `art/${tool}/${asset}`)),
          })
        }
      }
    },
  }],
  optimizeDeps: {
    include: [
      'react', 'react/jsx-dev-runtime', 'react-dom/client', 'lucide-react', '@excalidraw/excalidraw',
      '@tiptap/react', '@tiptap/starter-kit', '@tiptap/markdown', '@tiptap/extension-list', '@tiptap/extensions',
    ],
  },
  build: {
    rollupOptions: {
      input: {
        home: resolve(root, 'index.html'),
        games: resolve(root, 'games/index.html'),
        art: resolve(root, 'art/index.html'),
        snake: resolve(root, 'games/snake/index.html'),
        skyFlap: resolve(root, 'games/sky-flap/index.html'),
        game2048: resolve(root, 'games/2048/index.html'),
        stack: resolve(root, 'games/stack/index.html'),
        web10Blocks: resolve(root, 'games/web10-blocks/index.html'),
        bubbleShooter: resolve(root, 'games/bubble-shooter/index.html'),
        tetris: resolve(root, 'games/tetris/index.html'),
        minesweeper: resolve(root, 'games/minesweeper/index.html'),
        logicGrid: resolve(root, 'games/logic-grid/index.html'),
        solitaire: resolve(root, 'games/solitaire/index.html'),
        spider: resolve(root, 'games/spider/index.html'),
        brickBreaker: resolve(root, 'games/brick-breaker/index.html'),
        diggityRun: resolve(root, 'games/diggity-run/index.html'),
        web10Quest: resolve(root, 'games/web10-quest/index.html'),
        mathRun: resolve(root, 'games/math-run/index.html'),
        web10Worlds: resolve(root, 'games/web10-worlds/index.html'),
        web10Paintball: resolve(root, 'games/web10-paintball/index.html'),
        voxelPainter: resolve(root, 'art/voxel-painter/index.html'),
        painterStudio: resolve(root, 'art/painter-studio/index.html'),
        artToys: resolve(root, 'art/art-toys/index.html'),
        fractalMaker: resolve(root, 'art/fractal-maker/index.html'),
        ...(process.env.BUILD_DRIVE === '1' ? { drive: resolve(root, 'drive/index.html'), driveHolder: resolve(root, 'drive/holder.html') } : {}),
        ...(process.env.BUILD_INK === '1' ? { ink: resolve(root, 'ink/index.html') } : {}),
        ...(process.env.BUILD_LEARNING === '1' ? {
          learning: resolve(root, 'learning/index.html'),
          learningMath: resolve(root, 'learning/math/index.html'),
          learningReading: resolve(root, 'learning/reading/index.html'),
        } : {}),
        hubs: resolve(root, 'hubs/index.html'),
        chesshub: resolve(root, 'hubs/chesshub/index.html'),
        musichub: resolve(root, 'hubs/musichub/index.html'),
        streamhub: resolve(root, 'hubs/streamhub/index.html'),
        gameshub: resolve(root, 'hubs/gameshub/index.html'),
        torahhub: resolve(root, 'hubs/torahhub/index.html'),
        socialContext: resolve(root, 'shared/index.html'),
      },
    },
  },
})
