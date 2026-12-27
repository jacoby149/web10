import { defineConfig } from '@playwright/test'

// Runs the stateful apps against a real local web10 node; see README.md
// "Testing against a real node". WEB10_PORT is that node's proxy port.
const port = process.env.APPATHON_E2E_PORT ?? '4175'
const web10 = process.env.WEB10_PORT ?? '80'

export default defineConfig({
  testDir: './e2e',
  testMatch: 'stateful.connected.ts',
  workers: 2,
  fullyParallel: true,
  reporter: 'list',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://games.localhost:${port}`,
    browserName: 'chromium',
    launchOptions: {
      args: [
        '--enable-gpu', '--ignore-gpu-blocklist',
        // The apps call http://api.localhost; send that to whichever port the node is on.
        `--host-resolver-rules=MAP api.localhost:80 127.0.0.1:${web10},MAP auth.localhost:80 127.0.0.1:${web10},MAP rtc.localhost:80 127.0.0.1:${web10}`,
      ],
    },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `bun run dev -- --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/games/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
