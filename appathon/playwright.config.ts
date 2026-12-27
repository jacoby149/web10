import { defineConfig } from '@playwright/test'

// Parallel workspaces each run their own dev server; a fixed port would let one
// silently test another checkout's code. Set APPATHON_E2E_PORT to pick a free one.
const PORT = Number(process.env.APPATHON_E2E_PORT ?? 4173)

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    browserName: 'chromium',
    // Web10 Worlds is WebGL; headless Chromium otherwise draws it on the CPU.
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist'] },
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: `bun run dev -- --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
