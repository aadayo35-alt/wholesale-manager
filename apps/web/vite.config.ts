import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

export default defineConfig(({ mode, command }) => {
  // The environment lives in the repository root so that the web app and the
  // API read the same `.env` file.
  const envDir = path.resolve(__dirname, '../..');
  const env = loadEnv(mode, envDir, '');

  // The dev server proxies /api and /socket.io to the local backend, so the
  // browser only ever talks to one origin. In production the API serves this
  // bundle itself, which keeps the same-origin behaviour.
  //
  // The target follows the port the API really listens on. Without this the
  // default (3000) was used even when `.env` set a different `PORT`, and
  // every list request failed with "the data could not be loaded" although
  // the browser itself was online.
  const proxyTarget =
    env.VITE_API_PROXY_TARGET && env.VITE_API_PROXY_TARGET.length > 0
      ? env.VITE_API_PROXY_TARGET
      : `http://localhost:${env.PORT ?? '3000'}`;

  // A proxy that points at a different port than the API listens on makes
  // every request fail, so the mismatch is reported right away.
  const apiPort = env.PORT ?? '3000';
  const proxyPort = /:(\d+)\/?$/.exec(proxyTarget)?.[1];
  if (proxyPort && proxyPort !== apiPort) {
    console.warn(
      `[vite] The API proxy points at port ${proxyPort}, but the API listens on port ${apiPort}. ` +
        'Set VITE_API_PROXY_TARGET to the port the API really uses.',
    );
  }

  return {
    envDir,
    define: {
      // React ships a CommonJS entry point that picks the development build
      // when `process.env.NODE_ENV` is not replaced. Vite replaces the value
      // in the app code, but the CommonJS modules inside node_modules keep the
      // condition, so the whole development build of React would end up in
      // the bundle. Replacing it here removes it.
      //
      // Only the production build is touched - the dev server keeps the
      // development build so React DevTools and the fast refresh work.
      ...(command === 'build'
        ? { 'process.env.NODE_ENV': JSON.stringify('production') }
        : {}),
    },
    esbuild: {
      // Vite turns this on whenever the build is not production. Because we
      // replace `process.env.NODE_ENV` with "production" the React runtime
      // resolves to the production files, which do not export `jsxDEV`.
      // Compiling the app with the dev transform would then call a function
      // that does not exist, so the JSX transform has to use the production
      // runtime as well.
      jsxDev: false,
    },
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.svg',
          'icons/icon-192.png',
          'icons/icon-512.png',
          'icons/icon-192.webp',
          'icons/icon-512.webp',
        ],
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
            // WebP is smaller, PNG is the fallback for browsers that do not
            // support it yet.
            { src: '/icons/icon-192.webp', sizes: '192x192', type: 'image/webp' },
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.webp', sizes: '512x512', type: 'image/webp' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: '/icons/icon-512.webp',
              sizes: '512x512',
              type: 'image/webp',
              purpose: 'maskable',
            },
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
          globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2}'],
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
      rollupOptions: {
        output: {
          // The third-party libraries change far less often than the app
          // code. Splitting them into their own chunks means an ordinary
          // update of the app does not force the browser to download the
          // framework again, and the browser can keep the cached copy.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) {
              return 'react';
            }
            if (id.includes('/react-router')) return 'router';
            if (id.includes('/@tanstack/')) return 'query';
            return undefined;
          },
        },
      },
    },
  };
});
