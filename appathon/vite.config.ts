import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))
const hubs = ['chesshub', 'musichub', 'streamhub', 'gameshub', 'torahhub']
const gameContracts = ['snake', 'bubble-shooter', 'tetris', 'minesweeper', 'solitaire', 'spider', 'brick-breaker', 'diggity-run', 'dreamcast-rpg', 'math-run', 'web10-worlds', 'web10-paintball']
const artContracts = ['voxel-painter', 'painter-studio', 'art-toys']

export default defineConfig({
  root,
  base: './',
  plugins: [{
    name: 'appathon-static-assistant-contracts',
    generateBundle() {
      for (const hub of hubs) {
        this.emitFile({
          type: 'asset',
          fileName: `hubs/${hub}/assistant-contract.json`,
          source: readFileSync(resolve(root, `hubs/${hub}/assistant-contract.json`)),
        })
      }
      for (const game of gameContracts) {
        this.emitFile({
          type: 'asset',
          fileName: `games/${game}/assistant-contract.json`,
          source: readFileSync(resolve(root, `games/${game}/assistant-contract.json`)),
        })
      }
      for (const tool of artContracts) {
        this.emitFile({
          type: 'asset',
          fileName: `art/${tool}/assistant-contract.json`,
          source: readFileSync(resolve(root, `art/${tool}/assistant-contract.json`)),
        })
      }
    },
  }],
  build: {
    rollupOptions: {
      input: {
        home: resolve(root, 'index.html'),
        games: resolve(root, 'games/index.html'),
        art: resolve(root, 'art/index.html'),
        snake: resolve(root, 'games/snake/index.html'),
        bubbleShooter: resolve(root, 'games/bubble-shooter/index.html'),
        tetris: resolve(root, 'games/tetris/index.html'),
        minesweeper: resolve(root, 'games/minesweeper/index.html'),
        solitaire: resolve(root, 'games/solitaire/index.html'),
        spider: resolve(root, 'games/spider/index.html'),
        brickBreaker: resolve(root, 'games/brick-breaker/index.html'),
        diggityRun: resolve(root, 'games/diggity-run/index.html'),
        dreamcastRpg: resolve(root, 'games/dreamcast-rpg/index.html'),
        mathRun: resolve(root, 'games/math-run/index.html'),
        web10Worlds: resolve(root, 'games/web10-worlds/index.html'),
        web10Paintball: resolve(root, 'games/web10-paintball/index.html'),
        voxelPainter: resolve(root, 'art/voxel-painter/index.html'),
        painterStudio: resolve(root, 'art/painter-studio/index.html'),
        artToys: resolve(root, 'art/art-toys/index.html'),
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
