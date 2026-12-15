import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import packageInfo from './package.json' with { type: 'json' }

const packageVersion = packageInfo.version
const base = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITE_BASE_PATH ?? '/'

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(packageVersion),
    __BUILD_TIMESTAMP__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [react(), VitePWA({ registerType: 'autoUpdate', injectRegister: null, includeAssets: [], manifest: {
    name: 'رفيق القرآن — رواية ورش', short_name: 'رفيق القرآن', lang: 'ar', dir: 'rtl', display: 'standalone',
    theme_color: '#171a18', background_color: '#f7f6f1', start_url: base, scope: base,
    icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
  }, workbox: { navigateFallback: 'index.html', globPatterns: ['**/*.{js,css,html,svg,woff2,json,txt,md}'], maximumFileSizeToCacheInBytes: 5 * 1024 * 1024 } })],
})
