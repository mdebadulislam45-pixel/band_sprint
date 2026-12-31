import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('reel effects cover every page: press, stagger, shared, shimmer, easing, charts, glass', () => {
  const css = read('src/index.css');
  for (const marker of [
    '--bs-ease-spring:', '--bs-press-scale:', 'scale(var(--bs-press-scale))',
    '--bs-stagger-i', '@view-transition', 'view-transition-name:bs-hero',
    'view-transition-name:bs-logo', 'bs-shimmer', '[aria-busy="true"]',
    'recharts-line-curve', 'bs-chart-draw', 'bs-chart-grow', 'bs-chart-pop',
    'backdrop-filter:blur(10px)'
  ]) assert.ok(css.includes(marker), `missing ${marker}`);
  // App-wide selectors, not homepage-scoped.
  assert.ok(css.includes('main button:active'));
  assert.ok(!css.includes('.home-page button:active'));
});

test('exam-quiet and reduced-motion still the reel layer', () => {
  const css = read('src/index.css');
  const tail = css.slice(css.indexOf('Reel effects every page'));
  assert.ok(tail.includes('.bs-exam-quiet *'));
  assert.ok(tail.includes('prefers-reduced-motion: reduce'));
  assert.ok(tail.includes('.bandsprint-reduce-motion'));
});

test('AppEffects tags shared hero/logo and stagger indices on every route', () => {
  const fx = read('src/components/common/AppEffects.tsx');
  assert.ok(fx.includes("classList.add('bs-shared-hero')"));
  assert.ok(fx.includes("classList.add('bs-shared-logo')"));
  assert.ok(fx.includes('--bs-stagger-i'));
  const app = read('src/App.tsx');
  assert.ok(app.includes('<AppEffects disabled={hideExamChrome}'));
});
