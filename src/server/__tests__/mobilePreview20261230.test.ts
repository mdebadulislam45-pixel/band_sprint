import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

// Mobile preview 2026-12-30: reveal variants must settle at transform:none
// (specificity bug left cards shifted ±22px, clipped + 10px overflow),
// and phones get compact headings/heroes.
const css = fs.readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

test('reveal inview reset out-specifies variant travel', () => {
  assert.match(css, /\.bs-reveal\[data-bs-variant\]\.bs-inview \{ transform: none; opacity: 1; \}/);
  assert.match(css, /html, body \{ overflow-x: clip; \}/);
});

test('mobile: no sideways reveal, compact headings, no heading marker', () => {
  const mobile = css.slice(css.indexOf('Mobile preview pass 2026-12-30'));
  assert.match(mobile, /@media \(max-width: 640px\)/);
  assert.match(mobile, /data-bs-variant="left"\][\s\S]*?translateY\(12px\)/);
  assert.match(mobile, /main h1 \{ font-size: 1\.25rem !important/);
  assert.match(mobile, /\.bs-reveal :is\(h1, h2\) \{ background-size: 0% 3px !important; \}/);
});

test('hero banners use compact mobile padding', () => {
  for (const f of [
    '../../components/HomeDashboard.tsx',
    '../../components/pages/PracticePage.tsx',
    '../../components/pages/DailySprintPage.tsx',
    '../../components/vocab/VocabSprintHeader.tsx',
  ]) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(src, /p-3(?:\.5)? sm:p-[78]/, f); // compact mobile hero padding (p-3 or p-3.5)
  }
});
