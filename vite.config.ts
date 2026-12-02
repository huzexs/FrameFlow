import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {buildExternalApiUrlPattern} from './src/lib/pwaPolicy.ts';

function buildSampleAssetManifestEntries(): Array<{url: string; revision: string}> {
  const imagesDir = path.resolve(__dirname, 'src/assets/images');
  if (!fs.existsSync(imagesDir)) {
    return [];
  }
  return fs
    .readdirSync(imagesDir)
    .filter((name) => /\.(jpe?g|png|webp|svg)$/i.test(name))
    .map((name) => {
      const content = fs.readFileSync(path.join(imagesDir, name));
      const revision = crypto.createHash('md5').update(content).digest('hex');
      return {
        url: `/src/assets/images/${name}`,
        revision,
      };
    });
}

export default defineConfig(({mode}) => {
  const viteEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const rawApiBaseUrl = process.env.VITE_API_BASE_URL ?? viteEnv.VITE_API_BASE_URL;
  const externalApiUrlPattern = buildExternalApiUrlPattern(rawApiBaseUrl, process.env.APP_URL);

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      VitePWA({
        registerType: 'prompt',
        manifest: false,
        includeAssets: [],
        workbox: {
          cleanupOutdatedCaches: true,
          skipWaiting: false,
          clientsClaim: false,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,webmanifest}'],
          additionalManifestEntries: buildSampleAssetManifestEntries(),
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api(?:\/|$)/,
            /^\/__\//,
            /^\/assets\//,
            /^\/src\//,
            /^\/[^/?]+\.[^/]+$/,
          ],
          runtimeCaching: [
            // Strict cache exclusions: API (same-origin & external VITE_API_BASE_URL), authentication, billing, and private cloud storage
            ...(externalApiUrlPattern
              ? [
                  {
                    urlPattern: externalApiUrlPattern,
                    handler: 'NetworkOnly' as const,
                  },
                ]
              : []),
            {
              urlPattern: ({url}) => url.pathname === '/api' || url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({url}) => url.pathname.startsWith('/__/'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/(identitytoolkit|securetoken|firebaseinstallations|firestore|www)\.googleapis\.com\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/accounts\.google\.com\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/.*\.firebaseapp\.com\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/(.*\.)?(stripe\.com|paystack\.co)\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/.*\.(r2\.cloudflarestorage\.com|amazonaws\.com)\/.*/i,
              handler: 'NetworkOnly',
            },
            // Safe public local sample/showcase images (dev & runtime support)
            {
              urlPattern: ({url, sameOrigin}) =>
                sameOrigin && url.pathname.startsWith('/src/assets/images/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'ff-sample-images-v1',
                expiration: {
                  maxEntries: 16,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            // Public Google Fonts stylesheets & static font binaries
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'ff-google-fonts-css',
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'ff-google-fonts-files',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
