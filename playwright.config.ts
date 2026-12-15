import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  reporter: 'list',
  use: { channel: 'msedge', headless: true, baseURL: 'http://127.0.0.1:4173' },
  webServer: {
    command: 'npm.cmd run preview',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
