import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

export default defineConfig(({ mode }) => {
  // The environment lives in the repository root so that the web app and the
  // API read the same `.env` file.
  const envDir = path.resolve(__dirname, '../..');
  const env = loadEnv(mode, envDir, '');

  // The dev server proxies /api and /socket.io to the local backend, so the
  // browser only ever talks to one origin. In production the API serves this
  // bundle itself, which keeps the same-origin behaviour.
  const proxyTarget = env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000';

  return {
    envDir,
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
        manifest: {
          name: 'Wholesale Manager',
          short_name: 'Wholesale Manager',
          description: 'Offline-first wholesale business management system',
          theme_color: '#0F2A4A',
          background_color: '#F1F4F8',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: '/icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // The API must never be served from the cache: financial data has to
          // be read live from the local server.
          navigateFallback: '/index.html',
          globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: {
        '@wholesale/types': path.resolve(__dirname, '../../shared/types/src/index.ts'),
        '@wholesale/validation': path.resolve(__dirname, '../../shared/validation/src/index.ts'),
        '@wholesale/constants': path.resolve(__dirname, '../../shared/constants/src/index.ts'),
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      host: true,
      port: 5173,
      strictPort: false,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
        },
        '/socket.io': {
          target: proxyTarget,
          changeOrigin: true,
          ws: true,
        },
      },
    },
    preview: {
      host: true,
      port: 4173,
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
    },
  };
});
