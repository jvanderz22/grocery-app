import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Backend-owned paths: proxied in dev, and never handled by the service worker
// (API data must always hit the network).
const BACKEND_PATHS = ['/api', '/healthz']

const BRAND = '#16a34a'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // public/ icons are already precached by globPatterns below.
      includeManifestIcons: false,
      manifest: {
        name: 'Grocery List',
        short_name: 'Groceries',
        description: 'Shared grocery list',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#fafafa',
        theme_color: BRAND,
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Precache only the app shell; API calls go straight to the network.
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: BACKEND_PATHS.map((p) => new RegExp(`^${p}(/|$)`)),
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: {
    // Dev server proxies API calls to the FastAPI backend on :8080.
    proxy: Object.fromEntries(BACKEND_PATHS.map((p) => [p, 'http://localhost:8080'])),
  },
  build: { outDir: 'dist' },
})
