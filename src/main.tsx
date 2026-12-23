import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './context/ThemeContext';
import './index.css';
import './styles/barnabyPhysics.css';

import { registerSW } from 'virtual:pwa-register';

if (typeof window !== 'undefined') {
  if (import.meta.env.PROD) {
    try {
      // Wave 10-3 update prompt: a new deploy never reloads the page by
      // itself (that could destroy an in-progress exam). The banner is
      // suppressed on exam routes and re-checked until the student is on
      // a safe page; only their tap applies the update.
      const EXAM_ROUTE = /(\/exam(\/|$)|mock-tests|cdielts|live-mock|full-mock)/i;
      let pendingUpdate: (() => Promise<void>) | null = null;
      let updateBanner: HTMLDivElement | null = null;
      const maybeShowUpdateBanner = () => {
        if (!pendingUpdate || updateBanner) return;
        if (EXAM_ROUTE.test(window.location.pathname)) return;
        updateBanner = document.createElement('div');
        updateBanner.setAttribute('role', 'status');
        updateBanner.style.cssText =
          'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:120;' +
          'display:flex;gap:10px;align-items:center;justify-content:space-between;' +
          'background:#0F4C45;color:#fff;border-radius:14px;padding:12px 14px;' +
          'font:600 13px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.25)';
        const label = document.createElement('span');
        label.textContent = 'A new version of BandSprint is ready.';
        const actions = document.createElement('span');
        actions.style.cssText = 'display:flex;gap:8px;flex-shrink:0';
        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.textContent = 'Update now';
        applyBtn.style.cssText =
          'min-height:44px;padding:0 14px;border:0;border-radius:10px;background:#F4A62A;color:#0E1F1E;font-weight:800;cursor:pointer';
        applyBtn.onclick = () => { void pendingUpdate?.(); };
        const laterBtn = document.createElement('button');
        laterBtn.type = 'button';
        laterBtn.textContent = 'Later';
        laterBtn.style.cssText =
          'min-height:44px;padding:0 12px;border:1px solid rgba(255,255,255,.5);border-radius:10px;background:transparent;color:#fff;font-weight:700;cursor:pointer';
        laterBtn.onclick = () => { updateBanner?.remove(); updateBanner = null; };
        actions.append(applyBtn, laterBtn);
        updateBanner.append(label, actions);
        document.body.appendChild(updateBanner);
      };
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          pendingUpdate = () => updateSW(true);
          maybeShowUpdateBanner();
          // Re-check as the student navigates (SPA route changes do not
          // reload): the banner appears once they leave an exam route.
          window.setInterval(maybeShowUpdateBanner, 5000);
        },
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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>
);

