import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifestFilename: 'manifest.webmanifest',
      includeAssets: [
        'favicon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png'
      ],
      manifest: {
        id: '/',
        name: 'BandSprint — IELTS Preparation',
        short_name: 'BandSprint',
        description:
          'Smart IELTS preparation with Daily Sprint, Pomodoro focus mode, Bangla explanations, AI Speaking & Writing labs, and offline study packs.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#F7F9F8',
        theme_color: '#0F4C45',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
        shortcuts: [
          {
            name: '5-Min Smart Drill',
            short_name: 'Smart Drill',
            description: 'Quick daily IELTS practice drill with XP and combo multiplier',
            url: '/learn/daily-sprint',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }]
          },
          {
            name: 'Listening Practice',
            short_name: 'Listening',
            description: 'Practice IELTS Listening sections with authentic British MP3 audio',
            url: '/practice/listening',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }]
          },
          {
            name: 'Mistake Vault',
            short_name: 'Vault Rescue',
            description: 'Review and rescue missed spelling traps and grammar errors',
            url: '/progress/mistakes',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }]
          }
        ]
      },
      workbox: {
        mode: 'development',
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,svg,woff,woff2,webmanifest}'],
        globIgnores: ['assets/barnaby/**', 'assets/barnaby-3d/**', 'assets/examiners/**', 'sw.js', 'workbox-*.js'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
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
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      maxParallelFileOps: 4,
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules')) {
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) {
              return 'react-vendor';
            }
            if (id.includes('three')) {
              return 'three-vendor';
            }
            if (id.includes('firebase')) {
              return 'firebase-vendor';
            }
            if (id.includes('pdfjs-dist')) {
              return 'pdf-vendor';
            }
            if (id.includes('jspdf') || id.includes('html2canvas') || id.includes('canvg')) {
              return 'pdf-export-vendor';
            }
            if (id.includes('@google/genai')) {
              return 'genai-vendor';
            }
            if (id.includes('recharts') || id.includes('d3-')) {
              return 'charts-vendor';
            }
            if (id.includes('lucide-react')) {
              return 'icons-vendor';
            }
            if (id.includes('framer-motion') || id.includes('/motion/')) {
              return 'motion-vendor';
            }
            return 'vendor';
          }
          if (id.includes('masterVocabDatabase')) {
            return 'vocab-master';
          }
          if (id.includes('vocabularyData')) {
            return 'vocab-general';
          }
          if (id.includes('sprintLibraryData') || id.includes('sprintTestGenerator')) {
            return 'sprint-data';
          }
          if (id.includes('/data/mockData/') || id.includes('/data/mockExams')) {
            return 'mock-exams-data';
          }
          if (id.includes('practicePapers10to21') || id.includes('volumePrompts10to21')) {
            return 'practice-10-21-data';
          }
          if (id.includes('comprehensiveQuestionBank') || id.includes('expandedModuleQuestionBank') || id.includes('extraComprehensiveQuestions')) {
            return 'question-bank-data';
          }
          if (id.includes('band7to9PhrasesAndIdioms') || id.includes('c1IdiomsAndPhrasesData') || id.includes('collocationsData')) {
            return 'idioms-phrases-data';
          }
          if (id.includes('cambridgeLibraryData') || id.includes('cambridgeTestGenerator')) {
            return 'cambridge-data';
          }
        }
      }
    }
  }
});

