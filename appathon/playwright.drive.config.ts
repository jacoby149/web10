import { defineConfig } from '@playwright/test'

// Needs a running local web10 stack; see drive/README.md.
export default defineConfig({
  testDir: './e2e',
  testMatch: 'drive.connected.ts',
  workers: 3,
  fullyParallel: true,
  reporter: 'list',
  expect: { timeout: 12_000 },
  use: { browserName: 'chromium', launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] }, screenshot: 'only-on-failure' },
  webServer: {
    command: 'bun run dev -- --port 4174',
    url: 'http://127.0.0.1:4174/drive/',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
