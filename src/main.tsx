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
      registerSW({
        immediate: true,
        onOfflineReady() {
          window.dispatchEvent(new CustomEvent('bandsprint_pwa_offline_ready'));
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

