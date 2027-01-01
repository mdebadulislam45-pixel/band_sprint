import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
// @ts-ignore plain .mjs build helper
import { ICON_FILES, ICON_VERSION } from '../../../scripts/generateIcons.mjs';
import { cacheControlForStaticPath } from '../compression';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('install icons ship under versioned URLs so installed PWAs refresh the logo', () => {
  assert.equal(ICON_VERSION, 3);
  const names = ICON_FILES.map(([name]: [string]) => name);
  for (const name of [
    'bandsprint-192-v3.png',
    'bandsprint-512-v3.png',
    'bandsprint-maskable-512-v3.png',
    'apple-touch-icon-v3.png'
  ]) assert.ok(names.includes(name), `generator writes ${name}`);

  const vite = read('vite.config.ts');
  assert.match(vite, /src: '\/bandsprint-192-v3\.png'/);
  assert.match(vite, /src: '\/bandsprint-maskable-512-v3\.png'/);
  assert.match(vite, /brand-icons-v3/);
  assert.match(vite, /handler: 'NetworkFirst'/);
  assert.doesNotMatch(vite, /src: '\/pwa-(?:192|512|maskable)/);

  // Single manifest source: vite-plugin-pwa generates it from
  // vite.config.ts; the hand-written public/ duplicate is gone.
  assert.equal(fs.existsSync(path.join(repoRoot, 'public/manifest.webmanifest')), false);
  assert.match(vite, /manifestFilename: 'manifest\.webmanifest'/);
  assert.match(vite, /src: '\/bandsprint-512-v3\.png'/);

  const html = read('index.html');
  assert.match(html, /favicon\.svg\?v=3/);
  assert.match(html, /apple-touch-icon-v3\.png/);

  // Unversioned brand URLs revalidate; versioned ones are immutable.
  assert.equal(cacheControlForStaticPath('/dist/favicon.svg'), 'no-cache, must-revalidate');
  assert.equal(cacheControlForStaticPath('/dist/logo.svg'), 'no-cache, must-revalidate');
  assert.equal(
    cacheControlForStaticPath('/dist/bandsprint-192-v3.png'),
    'public, max-age=31536000, immutable'
  );
});

test('effects run app-wide, flat human look, exam/reduced-motion still', () => {
  const app = read('src/App.tsx');
  assert.match(app, /<AppEffects disabled=\{hideExamChrome\} routeKey=\{currentPath\} \/>/);

  const fx = read('src/components/common/AppEffects.tsx');
  assert.match(fx, /main section, main article, main \.bs-card, main \.bs-panel/);
  assert.match(fx, /prefers-reduced-motion/);
  assert.match(fx, /bandsprint-reduce-motion/);
  assert.match(fx, /__BANDSPRINT_ACTIVE_EXAM__/);

  const css = read('src/index.css');
  // Restored effects (flat emerald/amber, no purple glow/glass).
  assert.match(css, /\.bs-reveal\.bs-inview/);
  assert.match(css, /\.page-shell::before/);
  assert.match(css, /\.btn-primary:hover, \.bs-liquid-btn:hover/);
  assert.match(css, /\.bs-premium-glow::before \{[^}]*radial-gradient/);
  assert.match(css, /\.bs-aurora \{ display: block !important/);
  assert.match(css, /\.bs-sparkle-burst \{ display: block !important/);
  assert.doesNotMatch(css.slice(css.indexOf('App-wide effects layer')), /#8b5cf6|#a855f7|violet|indigo/i);
  // Hard stops.
  assert.match(css, /\.bs-exam-quiet \.bs-reveal/);
  assert.match(css, /\.bandsprint-reduce-motion \.bs-reveal/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.bs-reveal/);

  // Named components wired beyond the homepage.
  assert.match(read('src/components/HomeDashboard.tsx'), /<AuroraBackdrop \/>/);
  assert.match(read('src/components/navigation/AppHeader.tsx'), /<Magnetic>/);
});
