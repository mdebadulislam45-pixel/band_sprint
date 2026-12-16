import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './context/ThemeContext';
import './index.css';
import './styles/barnabyPhysics.css';

import { registerSW } from 'virtual:pwa-register';

if (typeof window !== 'undefined') {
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
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>
);

