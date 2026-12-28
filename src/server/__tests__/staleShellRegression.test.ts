import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isAssetLikePath } from '../spaFallback.ts';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

// Regression 2026-12-24: after push 723163c, Home worked but
// Practice/Learn/Progress/Profile/Vocabulary all hit the error boundary.
// Root cause chain: registerType 'prompt' + skipWaiting:false stranded
// existing autoUpdate clients on the old precached shell; its lazy routes
// fetched deleted chunk hashes; the SPA fallback answered index.html
// (200 text/html), so dynamic import() died on MIME and lazyWithRetry's
// plain reload re-served the same stale shell.

test('missing hashed chunks 404 instead of SPA index.html', () => {
  assert.equal(isAssetLikePath('/assets/PracticePage-AbCd1234.js'), true);
  assert.equal(isAssetLikePath('/assets/index-XyZ.css'), true);
  assert.equal(isAssetLikePath('/sw.js'), true);
  assert.equal(isAssetLikePath('/manifest.webmanifest'), true);
  assert.equal(isAssetLikePath('/practice'), false);
  assert.equal(isAssetLikePath('/learn/vocab'), false);
  assert.equal(isAssetLikePath('/progress'), false);
  assert.equal(isAssetLikePath('/profile/settings'), false);
  const server = read('server.ts');
  assert.match(server, /isAssetLikePath\(req\.path\)/);
  assert.match(server, /Asset not found/);
});

test('SW auto-updates so stale clients cannot strand on old shell', () => {
  const vite = read('vite.config.ts');
  assert.match(vite, /registerType: 'autoUpdate'/);
  assert.match(vite, /skipWaiting: true/);
  assert.match(vite, /clientsClaim: true/);
  assert.ok(!vite.includes("registerType: 'prompt'"));
});

test('update reload defers on exam routes only', () => {
  const main = read('src/main.tsx');
  assert.match(main, /onNeedReload: applyReloadWhenSafe/);
  assert.match(main, /EXAM_ROUTE\.test\(window\.location\.pathname\)/);
  assert.ok(!main.includes('onNeedRefresh'));
});

test('chunk-load recovery purges SW caches before reloading', () => {
  const app = read('src/App.tsx');
  assert.match(app, /caches\.delete/);
  assert.match(app, /getRegistrations\(\)/);
  assert.match(app, /r\.unregister\(\)/);
  assert.match(app, /error loading dynamically imported module/);
});

test('hub routes stay lazy chunks precached in the shell', () => {
  const vite = read('vite.config.ts');
  for (const hub of ['HomeDashboard', 'PracticePage', 'LearnPage', 'ProgressPage', 'ProfilePage']) {
    assert.ok(vite.includes(`assets/${hub}-*.js`), `${hub} precached`);
  }
  const app = read('src/App.tsx');
  for (const hub of ['PracticePage', 'LearnPage', 'ProgressPage', 'ProfilePage', 'VocabDeck']) {
    assert.ok(app.includes(hub), `${hub} routed`);
  }
});

test('Barnaby docks bottom-right and is not route-hidden on Progress', () => {
  const barnaby = read('src/components/FloatingBarnaby.tsx');
  assert.match(barnaby, /right: 'calc\(20px \+ env\(safe-area-inset-right/);
  assert.match(barnaby, /--barnaby-dock-bottom/);
  assert.ok(!barnaby.includes("'/progress'") || !/pathname === '\/progress'/.test(barnaby));
});
