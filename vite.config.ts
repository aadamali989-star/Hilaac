import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-192x192.png',
          'pwa-maskable-512x512.png',
          'screenshot-wide.png',
          'screenshot-narrow.png',
        ],
        manifest: {
          id: '/',
          name: 'Hilaac Health Center Study Suite',
          short_name: 'HilaacStudy',
          description: 'Personal academic task tracker and clinical medical learning suite with offline reader, spaced repetition, and AI tutor.',
          theme_color: '#10234B',
          background_color: '#F8FAFC',
          display: 'standalone',
          display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
          orientation: 'any',
          lang: 'en',
          dir: 'ltr',
          start_url: '/',
          scope: '/',
          categories: ['education', 'medical', 'productivity'],
          prefer_related_applications: false,
          launch_handler: {
            client_mode: 'focus-existing',
          },
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          screenshots: [
            {
              src: '/screenshot-wide.png',
              sizes: '1280x720',
              type: 'image/png',
              form_factor: 'wide',
              label: 'Hilaac Health Center Study Dashboard & Clinical Modules',
            },
            {
              src: '/screenshot-narrow.png',
              sizes: '540x960',
              type: 'image/png',
              form_factor: 'narrow',
              label: 'Hilaac Health Center Mobile Study Workspace',
            },
          ],
          shortcuts: [
            {
              name: 'Tasks & Home',
              short_name: 'Home',
              description: 'Open daily academic tasks and study dashboard',
              url: '/?tab=dashboard',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Subjects & Modules',
              short_name: 'Subjects',
              description: 'Study Pharmacology, Anatomy, Microbiology & Biochemistry',
              url: '/?tab=modules',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Offline Health Books',
              short_name: 'Books',
              description: 'Read saved clinical textbooks and PDFs offline',
              url: '/?tab=reader',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Flashcards',
              short_name: 'Cards',
              description: 'Practice spaced-repetition medical flashcards',
              url: '/?tab=flashcards',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'AI Study Tutor',
              short_name: 'Tutor',
              description: 'Ask clinical study questions in Somali or English',
              url: '/?tab=community',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,mjs,css,html,ico,png,jpg,jpeg,webp,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallbackDenylist: [/^\/api\//, /^\/\.well-known\//],
          runtimeCaching: [
            {
              urlPattern: ({ request }) => request.destination === 'image',
              handler: 'CacheFirst',
              options: {
                cacheName: 'hilaac-images-v1',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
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
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          const publicWellKnown = path.resolve(__dirname, 'public/.well-known');
          const distWellKnown = path.resolve(distDir, '.well-known');
          if (fs.existsSync(distDir) && fs.existsSync(publicWellKnown)) {
            fs.cpSync(publicWellKnown, distWellKnown, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
