import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { DEFAULT_SITE_URL, resolveSiteUrl } from './src/config/siteUrl';
// @ts-ignore - plain .mjs build helper, no types needed here
import { generateIcons } from './scripts/generateIcons.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const buildVersion =
  process.env.VITE_BUILD_VERSION || new Date().toISOString();

// Canonical origin, resolved once at build time: VITE_SITE_URL, then
// APP_URL (already set on Render), then the live onrender default.
// bandsprint.app is NOT bought yet, so with no env change this is
// exactly today's host and nothing moves. On domain day the owner
// sets APP_URL (docs/DOMAIN-READINESS.md) and one redeploy rewrites
// index.html canonical/OG/JSON-LD, the manifest related-app URL,
// dist/robots.txt and — via the define below — every client-side
// canonical, in step with the server's APP_URL-driven sitemap/SEO.
const siteUrl = resolveSiteUrl(
  process.env.VITE_SITE_URL,
  process.env.APP_URL
);

/**
 * Rewrite the default origin baked into index.html (canonical, OG,
 * Twitter, JSON-LD) to the resolved site URL, and stamp the same
 * origin into dist/robots.txt (public/robots.txt is copied verbatim
 * and its Sitemap line must be absolute). No-op while siteUrl is the
 * default, so today's build is byte-identical in these surfaces.
 */
const siteUrlPlugin = {
  name: 'bandsprint-site-url',
  transformIndexHtml(html: string) {
    return siteUrl === DEFAULT_SITE_URL
      ? html
      : html.split(DEFAULT_SITE_URL).join(siteUrl);
  },
  writeBundle(options: { dir?: string }) {
    if (siteUrl === DEFAULT_SITE_URL || !options.dir) return;
    const robotsPath = path.join(options.dir, 'robots.txt');
    if (!fs.existsSync(robotsPath)) return;
    const robots = fs.readFileSync(robotsPath, 'utf8');
    fs.writeFileSync(
      robotsPath,
      robots.split(DEFAULT_SITE_URL).join(siteUrl),
      'utf8'
    );
  }
};

export default defineConfig({
  define: {
    'import.meta.env.VITE_BUILD_VERSION': JSON.stringify(buildVersion),
    // Client canonicals read this; defining it from the resolved
    // build value means APP_URL alone moves client + server together.
    'import.meta.env.VITE_SITE_URL': JSON.stringify(siteUrl),
  },
  plugins: [
    siteUrlPlugin,
    {
      // App icons are rasterised from the logo geometry at build time
      // (scripts/generateIcons.mjs), so the PNGs in dist always match
      // public/favicon.svg and no binary icons need to live in git.
      name: 'bandsprint-icons',
      writeBundle(options: { dir?: string }) {
        if (options.dir) generateIcons(options.dir);
      }
    },
    react(),
    tailwindcss(),
    VitePWA({
      // REGRESSION FIX (2026-12-24): 'prompt' + skipWaiting:false stranded
      // every existing autoUpdate client on the old precached shell: the
      // new SW sat in 'waiting' forever, the banner code lived in the new
      // bundle those clients never loaded, and lazy routes fetched deleted
      // chunk hashes. autoUpdate + skipWaiting/clientsClaim lets the new
      // SW activate and reload stale clients; main.tsx onNeedReload still
      // defers that reload while an exam route is open.
      registerType: 'autoUpdate',
      // Single manifest source: this config generates
      // dist/manifest.webmanifest AND injects its <link> into the
      // built index.html. index.html must not hand-write a second
      // manifest link (that shipped two links in dist).
      manifestFilename: 'manifest.webmanifest',
      includeAssets: [
        'favicon.svg',
        'apple-touch-icon-v3.png',
        'bandsprint-192-v3.png',
        'bandsprint-512-v3.png',
        'bandsprint-maskable-512-v3.png'
      ],
      manifest: {
        id: '/',
        name: 'BandSprint — IELTS Preparation',
        short_name: 'BandSprint',
        description:
          'IELTS practice with Daily Sprint, Bangla explanations and AI Speaking & Writing feedback. Pages and audio you have already opened can work offline; AI feedback and new audio need a connection and sign-in.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        lang: 'en',
        dir: 'ltr',
        categories: ['education', 'productivity'],
        prefer_related_applications: false,
        related_applications: [
          { platform: 'webapp', url: `${siteUrl}/manifest.webmanifest` }
        ],
        background_color: '#F7F9F8',
        theme_color: '#0F4C45',
        icons: [
          {
            src: '/favicon.svg?v=3',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any'
          },
          {
            src: '/bandsprint-192-v3.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/bandsprint-512-v3.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/bandsprint-maskable-512-v3.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
        shortcuts: [
          {
            name: '5-Min Smart Drill',
            short_name: 'Smart Drill',
            description: 'Quick daily IELTS practice drill',
            url: '/learn/daily-sprint',
            icons: [{ src: '/bandsprint-192-v3.png', sizes: '192x192' }]
          },
          {
            name: 'Listening Practice',
            short_name: 'Listening',
            description: 'Practice IELTS Listening sections with generated British-accent audio',
            url: '/practice/listening',
            icons: [{ src: '/bandsprint-192-v3.png', sizes: '192x192' }]
          },
          {
            name: 'Mistake Vault',
            short_name: 'Vault Rescue',
            description: 'Review and rescue missed spelling traps and grammar errors',
            url: '/progress/mistakes',
            icons: [{ src: '/bandsprint-192-v3.png', sizes: '192x192' }]
          }
        ]
      },
      workbox: {
        mode: 'production',
        clientsClaim: true,
        skipWaiting: true,
        cleanupOutdatedCaches: true,
        // Real Web Push handlers (push + notificationclick) live in a
        // static script imported by the generated SW; payloads only
        // arrive when server VAPID keys are configured.
        importScripts: ['/push-handler.js'],
        maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
        // Wave 1 speed: precache only the app shell + the five hub page
        // chunks. Everything else (labs, study-data chunks, heavy vendor
        // chunks, images) is runtime-cached on first use below, instead of
        // downloading ~9.6 MiB / 153 entries in the background on first load
        // and re-precaching changed chunks on every deploy.
        // (favicon/icons/manifest come from includeAssets above)
        globPatterns: [
          'index.html',
          'assets/index-*.{js,css}',
          'assets/react-vendor-*.js',
          'assets/icons-vendor-*.js',
          'assets/motion-vendor-*.js',
          'assets/HomeDashboard-*.js',
          'assets/PracticePage-*.js',
          'assets/LearnPage-*.js',
          'assets/ProgressPage-*.js',
          'assets/ProfilePage-*.js'
        ],
        globIgnores: ['assets/barnaby/**', 'assets/barnaby-3d/**', 'assets/examiners/**', 'sw.js', 'workbox-*.js'],
        navigateFallback: '/index.html',
        // Real files must never be answered with the SPA shell: with only
        // /api/ denylisted, an in-browser navigation to /sitemap.xml (or
        // /robots.txt, /manifest.json, /favicon.ico) returned index.html
        // from the service worker even though the server serves real XML.
        // SPA routes are extensionless, so any dotted final segment is a
        // file request and goes to the network untouched.
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/sitemap\.xml$/,
          /^\/robots\.txt$/,
          /^\/manifest\.(?:json|webmanifest)$/,
          /^\/favicon\.ico$/,
          /\.[a-z0-9]{2,12}$/i
        ],
        runtimeCaching: [
          {
            // Brand icons + manifest: network-first so a new logo /
            // manifest reaches installed clients immediately instead
            // of the 30-day stale-while-revalidate image cache below
            // pinning the old install icon.
            urlPattern: /\/(?:favicon\.svg|logo(?:-mark)?\.svg|bandsprint-[^/]+\.png|apple-touch-icon[^/]*\.png|pwa-[^/]+\.png|icon-\d+\.png|manifest\.webmanifest)(?:\?.*)?$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'brand-icons-v3',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 24, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            // Hashed build assets (labs, data chunks, vendor chunks):
            // cache on first use. Filenames are content-hashed, so a cached
            // entry can never go stale for its URL.
            urlPattern: /\/assets\/[^/]+\.(?:js|css|woff2?)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'hashed-build-assets',
              expiration: { maxEntries: 220, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            // Other images (og, landing art, etc.) on first use. Barnaby /
            // examiner art has its own rule below and matches first there
            // only if listed earlier, so keep this generic rule after it in
            // effect by excluding those paths in the pattern.
            urlPattern: /\/(?!assets\/(?:barnaby|barnaby-3d|examiners)\/)[^?]+\.(?:png|jpe?g|webp|svg|ico)$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'site-images',
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: /\/assets\/(barnaby|barnaby-3d|examiners)\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'mascot-examiner-assets',
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gstatic-fonts-cache',
              expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            // Listening MP3s: the section URL is unversioned (no plan
            // hash) and the server revalidates by ETag, so CacheFirst
            // for 30 days replayed stale/regenerated sections forever
            // and defeated server audio fixes (reaudit 6.6/7.1).
            // NetworkFirst: fresh audio when reachable, cached copy
            // only when generation/network is slow or offline.
            // v3 namespace abandons robotic-era entries on deploy.
            urlPattern: /^(?!.*\/api\/tts\/).*\.mp3(?:\?.*)?$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'listening-audio-mp3-v3',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
              // Never SW-cache labelled degraded sections: a cached
              // formant-fallback copy would replay for 30 days and
              // defeat the server auto-upgrade. Self-contained
              // (Workbox serializes this function into the SW).
              plugins: [{
                cacheWillUpdate: async ({ response }: { response: Response }) =>
                  response.headers.get('x-listening-degraded') ? null : response,
              }]
            }
          },
          {
            // Generated TTS audio is never service-worker cached:
            // synthesis is POST (text in body, not URL), 401s must
            // surface, and degraded fallback audio must not be
            // replayed from cache as if it were studio audio.
            urlPattern: /\/api\/tts(?:\/|$|\?)/i,
            handler: 'NetworkOnly'
          },
          {
            urlPattern: /\/api\/questions\/public-exams/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'public-exams-cache',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] }
            }
          }
        ]
      },
      devOptions: {
        enabled: false
      }
    })
  ],
  resolve: {
    alias: {
      'react': path.resolve(__dirname, 'node_modules/react'),
      'react-dom': path.resolve(__dirname, 'node_modules/react-dom')
    },
    dedupe: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'scheduler'
    ]
  },
  optimizeDeps: {
    // Scan index.html plus lazy-loaded client modules so all dependencies share one consistent browserHash at startup
    entries: [
      'index.html',
      'src/components/**/*.{ts,tsx}',
      'src/utils/**/*.{ts,tsx}',
      'src/services/**/*.{ts,tsx}'
    ],
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'scheduler',
      'framer-motion',
      'lucide-react',
      'canvas-confetti',
      'idb',
      'recharts',
      'three',
      'three/examples/jsm/controls/OrbitControls.js',
      'three/examples/jsm/environments/RoomEnvironment.js',
      'three/addons/environments/RoomEnvironment.js',
      'pdfjs-dist',
      'jspdf',
      'workbox-window',
      'firebase/app',
      'firebase/auth',
      'firebase/firestore'
    ]
  },
  server: {
    port: 3000,
    strictPort: false,
    host: '0.0.0.0',
    // Keep both hmr and ws disabled for iframe/middlewareMode stability:
    // - ws: false creates a no-op WebSocket shim so Vite never binds port 24678
    // - hmr: false signals @vitejs/plugin-react to skip Fast Refresh cleanly
    hmr: false,
    ws: false,
    allowedHosts: true,
    watch: {
      // Ignore runtime-mutated backend storage, caches, build artifacts, and server-only files
      // anchored to __dirname so /app/applet/src remains properly watched
      ignored: [
        path.resolve(__dirname, '.data/**'),
        path.resolve(__dirname, '.audio_cache/**'),
        path.resolve(__dirname, '.aistudio/**'),
        path.resolve(__dirname, '.barnaby_qa_shots/**'),
        path.resolve(__dirname, '.sp5_shots/**'),
        path.resolve(__dirname, 'dist/**'),
        path.resolve(__dirname, 'docs/**'),
        path.resolve(__dirname, 'scripts/**'),
        path.resolve(__dirname, 'tmp/**'),
        path.resolve(__dirname, 'app/**'),
        path.resolve(__dirname, 'server.ts'),
        path.resolve(__dirname, 'src/server/**')
      ]
    },
    fs: {
      deny: [
        '.env',
        '.env.*',
        path.resolve(__dirname, '.data'),
        path.resolve(__dirname, '.audio_cache')
      ]
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // No sourcemaps in production: they would add ~MBs to the deploy for
    // files nobody reads on the live site. (Vite default is already off;
    // this pins the intent so a future config change can't re-enable them.)
    sourcemap: false,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      maxParallelFileOps: 4,
      output: {
        // Wave 1 speed: NO catch-all `vendor` chunk, NO study-data manual
        // chunks, and NO manual chunks for lazy-only libraries. The old
        // config made the entry statically import a 508 KB vendor chunk,
        // the 628 KB jsPDF chunk (Rollup/Vite parks the shared
        // __vitePreload helper inside a manual chunk, so naming a
        // lazy-only library chunk traps the helper there and the entry
        // then imports that whole chunk just for the helper — verified
        // in dist output) and 446 KB of vocab/idiom/practice data.
        // Only the shell's own libraries are named; firebase/pdf/three/
        // charts/genai and all study data split naturally per lazy route.
        manualChunks: (id) => {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) {
            return 'react-vendor';
          }
          if (id.includes('lucide-react')) {
            return 'icons-vendor';
          }
          if (id.includes('framer-motion') || id.includes('/motion/')) {
            return 'motion-vendor';
          }
          return undefined;
        }
      }
    }
  }
});

