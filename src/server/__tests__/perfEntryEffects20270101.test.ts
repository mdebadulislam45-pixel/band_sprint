import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

/* 2027-01-01 perceived-performance batch (reaudit P1 8-9 + "site
   feels slow"): cheap effects, non-blocking fonts, entry CSS trims.
   Premium effects, exam-quiet and reduced-motion stops stay. */

test('AppEffects mutation scans are incremental and frame-coalesced', () => {
  const fx = read('src/components/common/AppEffects.tsx');
  assert.ok(fx.includes('pendingRoots'), 'added-subtree roots are collected');
  assert.ok(fx.includes('requestAnimationFrame(flushScans)'), 'scans coalesce per frame');
  assert.ok(fx.includes('scan(root, true)'), 'reveal scan is scoped to added roots');
  assert.ok(fx.includes('scanKinetic(root, true)'), 'kinetic scan is scoped to added roots');
  assert.ok(
    !fx.includes('new MutationObserver(() => { scan(); scanKinetic(); })'),
    'no full-main rescan on every mutation'
  );
  // Hard stops intact.
  assert.ok(fx.includes('prefers-reduced-motion: reduce'));
  assert.ok(fx.includes('bandsprint-reduce-motion'));
  assert.ok(fx.includes('__BANDSPRINT_ACTIVE_EXAM__'));
  assert.ok(!/cursor.?follower/i.test(fx.replace(/NO cursor follower/, '')));
});

test('tilt/magnetic rects are cached, parallax var is shell-scoped', () => {
  const fx = read('src/components/common/AppEffects.tsx');
  assert.ok(fx.includes('tiltRect'), 'tilt rect cached on entry');
  assert.ok(fx.includes('magnetRect'), 'magnetic rect cached on entry');
  assert.ok(fx.includes("querySelector<HTMLElement>('.page-shell')"));
  assert.ok(
    !fx.includes("document.documentElement.style.setProperty(\n          '--bs-parallax-y'"),
    'parallax var no longer written on <html> every scroll frame'
  );
});

test('glass blur only where visible (dark), cheaper on coarse pointers', () => {
  const css = read('src/index.css');
  assert.ok(css.includes('.dark main .bs-card,.dark main .bs-panel{'));
  assert.ok(css.includes('backdrop-filter:blur(10px)'), 'dark desktop glass kept');
  assert.ok(css.includes('backdrop-filter:blur(6px)'), 'coarse-pointer blur reduced');
  assert.ok(
    !/(^|\n)main \.bs-card,main \.bs-panel\{\s*\n\s*backdrop-filter/.test(css),
    'no backdrop-filter on opaque light cards'
  );
  // Exam-quiet still kills it.
  assert.ok(css.includes('backdrop-filter:none !important'));
});

test('entry CSS excludes server/tests/docs from Tailwind detection', () => {
  const css = read('src/index.css');
  for (const marker of ['@source not "../server.ts"', '@source not "./server"',
    '@source not "../docs"', '@source not "../scripts"']) {
    assert.ok(css.includes(marker), `missing ${marker}`);
  }
});

test('fonts preload non-blocking, activated by entry bundle, CSP-safe', () => {
  const html = read('index.html');
  assert.ok(html.includes('id="bs-fonts"'));
  assert.ok(html.includes('rel="preload"'));
  assert.ok(!html.includes('onload='), 'no inline handler (prod CSP blocks it)');
  const main = read('src/main.tsx');
  assert.ok(main.includes("getElementById('bs-fonts')"));
  assert.ok(main.includes("setAttribute('rel', 'stylesheet')"));
});

test('barnaby physics CSS out of entry; live spark rule inlined', () => {
  const main = read('src/main.tsx');
  assert.ok(!main.includes("import './styles/barnabyPhysics.css'"));
  const crest = read('src/components/common/BarnabyCrest.tsx');
  assert.ok(!crest.includes('barnabyPhysics.css'), 'no .css import (breaks tsx SSR tests)');
  const css = read('src/index.css');
  assert.ok(css.includes('.barnaby-spark-accent'));
  assert.ok(css.includes('@keyframes barnaby-constellation-spark'));
});

test('binary asset deletion blocker is documented, not faked', () => {
  const doc = read('docs/ASSET-CLEANUP-BLOCKER.md');
  assert.ok(doc.includes('0e0a5621c4b5394f8791f56e713c3f69.glb'));
  assert.ok(doc.includes('11,166,212'));
  assert.ok(doc.includes('git rm'));
  assert.ok(/not done|blocked/i.test(doc));
});
