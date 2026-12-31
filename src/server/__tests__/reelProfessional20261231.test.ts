import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('kinetic typography: word split, key-word highlight sweep, a11y preserved', () => {
  const fx = read('src/components/common/AppEffects.tsx');
  assert.ok(fx.includes('bs-kinetic-head-word'));
  assert.ok(fx.includes('bs-kinetic-key'));
  assert.ok(fx.includes("el.setAttribute('aria-label', text)"));
  assert.ok(fx.includes('aria-hidden="true"'));
  // Nested-markup headings untouched; restore on cleanup.
  assert.ok(fx.includes('Node.TEXT_NODE'));
  assert.ok(fx.includes('kineticRestore'));
  const css = read('src/index.css');
  for (const marker of ['bs-kinetic-in', 'bs-highlight-sweep', '--bs-word-i']) {
    assert.ok(css.includes(marker), `missing ${marker}`);
  }
});

test('cards, rows, toggles, charts, status, modal professional layer every page', () => {
  const css = read('src/index.css');
  for (const marker of [
    'main .bs-card:hover', 'bs-row-cascade', '--bs-row-i',
    'main tbody tr:hover', '[role="switch"] > span',
    'bs-toggle-pop', 'bs-status-pop', 'recharts-pie-sector',
    'recharts-default-tooltip', 'bs-modal-in',
    '[role="dialog"]:not([data-exam-dialog])'
  ]) assert.ok(css.includes(marker), `missing ${marker}`);
  assert.ok(!css.includes('.home-page .bs-card:hover'));
});

test('exam-quiet and reduced-motion still the professional layer', () => {
  const css = read('src/index.css');
  const tail = css.slice(css.indexOf('Professional reel layer'));
  assert.ok(tail.includes('.bs-exam-quiet .bs-kinetic-head-word'));
  assert.ok(tail.includes('prefers-reduced-motion: reduce'));
  assert.ok(tail.includes('.bandsprint-reduce-motion .bs-kinetic-head-word'));
  // Content never stuck invisible when motion is off.
  assert.ok(tail.includes('opacity:1 !important'));
});
