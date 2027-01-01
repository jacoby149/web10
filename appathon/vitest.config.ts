import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['shared/**/*.test.ts', 'games/**/*.test.ts', 'art/**/*.test.ts', 'drive/**/*.test.ts', 'ink/**/*.test.ts', 'learning/**/*.test.ts'],
  },
})
