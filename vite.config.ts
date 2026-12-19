import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// Relative base so the app works from any folder, e.g. user.github.io/cadabra/
export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      // 'prompt' = a new version waits until the app is closed and reopened,
      // so a kid is never reloaded in the middle of building something.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*', 'fonts/*'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,ico,webmanifest}'],
        clientsClaim: true,
        navigateFallback: 'index.html',
      },
      manifest: {
        name: 'Cadabra',
        short_name: 'Cadabra',
        description: 'Free CAD app for kids. Works offline.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#eef6ff',
        theme_color: '#1f5fcc',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
});
