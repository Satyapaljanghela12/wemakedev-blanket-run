import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: './test/global-setup.ts',
    silent: true,
    include: ['test/**/*.test.ts'],
    testTimeout: 60000,
    hookTimeout: 45000,
  },
})
