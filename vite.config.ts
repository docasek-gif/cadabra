import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// Relative base so the app works from any folder, e.g. user.github.io/cadabra/
export default defineConfig({
  base: './',
  // The engine worker uses modern imports (supported by every browser we target).
  worker: { format: 'es' },
  // The OpenCascade loader finds its .wasm file relative to itself; pre-bundling
  // it in dev mode would break that.
  optimizeDeps: { exclude: ['replicad-opencascadejs'] },
  // Three.js (the 3D view) is ~570 kB before compression. It loads only on screens
  // that show a model, never on the home screen, so the default 500 kB warning is noise.
  build: { chunkSizeWarningLimit: 700 },
  plugins: [
    preact(),
    VitePWA({
      // 'prompt' = a new version waits until the app is closed and reopened,
      // so a kid is never reloaded in the middle of building something.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*', 'fonts/*'],
      workbox: {
        // .wasm is the CAD engine: it must be saved for offline use like everything else.
        globPatterns: ['**/*.{js,css,html,woff2,ttf,png,svg,ico,webmanifest,wasm}'],
        // The engine is about 23 MB; Workbox skips files over 2 MB unless told otherwise.
        maximumFileSizeToCacheInBytes: 30 * 1024 * 1024,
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
