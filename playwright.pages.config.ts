import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/pages',
  reporter: 'list',
  use: { channel: 'msedge', headless: true, baseURL: 'http://127.0.0.1:4174/RafiqAlQuran/' },
  webServer: {
    command: 'node scripts/serve-pages-subpath.mjs --repo=RafiqAlQuran',
    url: 'http://127.0.0.1:4174/RafiqAlQuran/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
