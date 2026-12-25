import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    // Web10 Worlds is WebGL; headless Chromium otherwise draws it on the CPU.
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist'] },
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'bun run dev -- --port 4173',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
