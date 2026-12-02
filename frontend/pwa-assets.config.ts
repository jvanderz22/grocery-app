import { defineConfig } from '@vite-pwa/assets-generator/config'

// Regenerate the PNG icons in public/ after editing public/icon.svg:
//   npm run generate-pwa-assets
// Maskable/Apple variants fill the rounded corners with the brand green so
// the OS can crop them to its own shape.
const BRAND = '#16a34a'

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    transparent: { sizes: [64, 192, 512], favicons: [[48, 'favicon.ico']], padding: 0 },
    maskable: { sizes: [512], padding: 0, resizeOptions: { background: BRAND } },
    apple: { sizes: [180], padding: 0, resizeOptions: { background: BRAND } },
  },
  images: ['public/icon.svg'],
})
