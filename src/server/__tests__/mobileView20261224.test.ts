import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isValidDiagnosticResult } from '../../services/diagnosticResultStore.ts';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

// Mobile audit 2026-12-24 (390x844 + 360x844, headless Chromium, seeded
// signed-in): no horizontal page overflow, bottom nav present on hub
// routes, Barnaby docked above nav. Defects fixed below.

test('malformed stored diagnostic reads as none, never crashes Learn', () => {
  // The exact flat shape that crashed /learn with
  // "Cannot read properties of undefined (reading 'overall')".
  assert.equal(isValidDiagnosticResult({ overall: 6.5, listening: 7.5 }), false);
  assert.equal(isValidDiagnosticResult(null), false);
  assert.equal(isValidDiagnosticResult('x'), false);
  assert.equal(
    isValidDiagnosticResult({
      scores: { listening: 7.5, reading: 5.5, writing: 7, speaking: 5.5, overall: 6.5 },
      weakest: 'reading'
    }),
    true
  );
  assert.equal(
    isValidDiagnosticResult({
      scores: { listening: 7.5, reading: 5.5, writing: 7, speaking: 5.5, overall: '6.5' },
      weakest: 'reading'
    }),
    false
  );
  assert.equal(
    isValidDiagnosticResult({
      scores: { listening: 7.5, reading: 5.5, writing: 7, speaking: 5.5, overall: 6.5 },
      weakest: 'vocab'
    }),
    false
  );
});

test('Barnaby bubble is narrower on phones and its buttons are tappable', () => {
  const bubble = read('src/components/barnaby/BarnabyMicroBubble.tsx');
  assert.match(bubble, /max-w-\[min\(184px,calc\(100vw-24px\)\)\]/); // narrower phone bubble
  assert.match(bubble, /preferredMaxWidth: viewport\.width < 640 \? 184 : 248/);
  assert.ok(!bubble.includes('className={`p-1 rounded-full'));
  assert.ok(!bubble.includes('className="p-1 rounded-full'));
  const dock = read('src/components/barnaby/BarnabyDockedBadge.tsx');
  assert.match(dock, /h-\[52px\] w-\[52px\][^`]*md:h-16 md:w-16/); // 52px phone dock (>44 target), 64px desktop
  assert.match(dock, /flex h-11 w-11 min-h-\[44px\] min-w-\[44px\]/); // real 44px hide target
  assert.ok(!dock.includes('flex h-5 w-5'));
  assert.match(dock, /calc\(20px \+ env\(safe-area-inset-right/); // hide-x not clipped at edge
});

test('header back/avatar and chart range buttons meet tap-target size', () => {
  const header = read('src/components/navigation/AppHeader.tsx');
  assert.match(header, /min-w-\[44px\] min-h-\[44px\] px-2 sm:px-3/);
  assert.match(header, /relative min-w-\[44px\] min-h-\[44px\]/);
  const chart = read('src/components/progress/DailyBandTrendChart.tsx');
  assert.match(chart, /min-h-\[40px\] min-w-\[44px\] px-3 py-1\.5/);
});

test('home skill descriptions wrap instead of truncating on mobile', () => {
  const home = read('src/components/home/HomeExtendedBlocks.tsx');
  assert.ok(!home.includes('dark:text-slate-400 truncate'));
});

test('progress tabs scroll without a visible scrollbar', () => {
  const progress = read('src/components/pages/ProgressPage.tsx');
  assert.match(progress, /overflow-x-auto snap-x \[scrollbar-width:none\]/);
});
