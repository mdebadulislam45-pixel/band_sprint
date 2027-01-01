import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// Legal pages are rare first loads; keep their text out of the entry
// chunk for everyone else. Still renders before App/auth below.
const LegalPage = lazy(() =>
  import('./components/pages/LegalPage').then((m) => ({ default: m.LegalPage }))
);
import { ThemeProvider } from './context/ThemeContext';
import './index.css';
// Perf (2027-01-01): barnabyPhysics.css (5.1KB) is NOT imported here
// any more — its only live class (.barnaby-spark-accent, BarnabyCrest)
// is inlined in index.css; the rest was dead classes.
// Activate the preloaded font stylesheet (see index.html #bs-fonts):
// fetched in parallel with the shell, applied now without ever
// blocking first paint on Google Fonts.
if (typeof document !== 'undefined') {
  document.getElementById('bs-fonts')?.setAttribute('rel', 'stylesheet');
}
// Capture beforeinstallprompt at entry: install UI lives in lazy chunks,
// and Chrome fires the event once — a late listener loses real install.
import './components/common/pwaInstall';

import { registerSW } from 'virtual:pwa-register';
import { applyAccessibilityPrefs, loadAccessibilityPrefs } from './utils/community';

if (typeof window !== 'undefined') {
  applyAccessibilityPrefs(loadAccessibilityPrefs());
  if (import.meta.env.PROD) {
    try {
      // REGRESSION FIX (2026-12-24): registerType is autoUpdate with
      // skipWaiting/clientsClaim (vite.config.ts). The previous 'prompt'
      // mode stranded existing clients on the old precached shell forever
      // (new SW stuck in 'waiting', banner code in the never-loaded new
      // bundle), and every lazy route fetched deleted chunk hashes.
      // Exam safety is kept here instead: onNeedReload defers the reload
      // while an exam route is open and applies it once the student
      // leaves, so a deploy never destroys an in-progress exam.
      const EXAM_ROUTE = /(\/exam(\/|$)|mock-test|cdielts|cd-exam|exam-mode|exam-room|live-mock|full-mock)/i;
      let reloadDeferred = false;
      const applyReloadWhenSafe = () => {
        if (!EXAM_ROUTE.test(window.location.pathname)) {
          window.location.reload();
          return;
        }
        if (reloadDeferred) return;
        reloadDeferred = true;
        const timer = window.setInterval(() => {
          if (!EXAM_ROUTE.test(window.location.pathname)) {
            window.clearInterval(timer);
            window.location.reload();
          }
        }, 5000);
      };
      registerSW({
        immediate: true,
        onNeedReload: applyReloadWhenSafe,
        onOfflineReady() {
          window.dispatchEvent(new CustomEvent('bandsprint_pwa_offline_ready'));
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          // Long-lived PWA sessions must pick up new deploys without a
          // manual cache clear: poll for updates hourly and whenever
          // the tab becomes visible again.
          const checkForUpdate = () => {
            void registration.update().catch(() => {});
          };
          window.setInterval(checkForUpdate, 60 * 60 * 1000);
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') checkForUpdate();
          });
        }
      });
    } catch {
      // Ignore registration issues in restricted embedded contexts
    }
  } else if ('serviceWorker' in navigator) {
    // In dev mode, /sw.js falls back to index.html; unregister any stale SW from earlier sessions
    // so it cannot intercept or break dynamic imports like HomeDashboard.tsx.
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => {
          void reg.unregister();
        });
      })
      .catch(() => {});
  }
}

// Public legal pages render before App/auth: /privacy and /terms must
// open with no login, session restore, or landing-page gate.
// Case/encoding/slash variants (/PRIVACY, //terms, /%70rivacy) are the
// same public page, not a 404: normalize like the router does.
const legalPath = typeof window !== 'undefined'
  ? (() => {
      let raw = window.location.pathname;
      try { raw = decodeURIComponent(raw); } catch { /* keep raw */ }
      return raw.toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    })()
  : '';
const legalTab = legalPath === '/privacy' ? 'privacy' : legalPath === '/terms' ? 'terms' : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      {legalTab ? (
          <Suspense fallback={null}>
            <LegalPage tab={legalTab} />
          </Suspense>
        ) : (
          <App />
        )}
    </ThemeProvider>
  </React.StrictMode>
);
