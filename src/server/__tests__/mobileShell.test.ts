import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

// Mobile shell slice A (360-412px): header crowding, Barnaby blocking,
// bottom nav/content hidden, global wrapping. Source-contract tests in
// the repo's existing convention (src/server/__tests__, node:test).

test('header fits 360px: wordmark hidden <=412, tight gaps, 44px targets kept', () => {
  const header = read('src/components/navigation/AppHeader.tsx');
  // Brand wordmark never competes with controls on small phones.
  assert.match(header, /canGoBack \? 'hidden min-\[430px\]:flex' : 'hidden min-\[413px\]:flex'/); // wordmark + build stamp stack
  assert.match(header, /px-2 min-\[413px\]:px-3/);
  assert.match(header, /gap-0\.5 min-\[413px\]:gap-1 sm:gap-3/);
  assert.match(header, /gap-0\.5 min-\[413px\]:gap-1 sm:gap-2/);
  // Safe-area top padding must add height, not eat the 44px targets.
  assert.match(header, /min-h-14 sm:min-h-16/);
  assert.doesNotMatch(header, /w-full h-14/);
  // Install stays real and visible (icon-only on mobile), Installed check kept.
  assert.match(header, /aria-label="Install BandSprint app"/);
  assert.match(header, /hidden sm:inline">Install</);
  assert.match(header, /hidden sm:inline">Installed ✓</);
  assert.match(header, /promptInstall\(\)/);
  // Account menu cannot exceed the viewport.
  assert.match(header, /w-60 max-w-\[calc\(100vw-16px\)\]/);
  // Worst case at 360px: menu+back+brand (3x44) + search/theme/install/
  // account (4x44) + gaps (2+2 + 2+2+2) + header padding (16) + mid gap (4).
  const worstCase = 7 * 44 + 10 + 16 + 4;
  assert.ok(worstCase <= 360, `header worst case ${worstCase}px exceeds 360px`);
});

test('workspace bottom padding clears bottom nav + Barnaby dock', () => {
  const app = read('src/App.tsx');
  // Dock bottom 80px + footprint 124px (76 character + 48 utility strip)
  // + 16px gap = 220px = 13.75rem, plus safe-area. Was 10.5rem (168px),
  // which left the last CTA under Barnaby.
  assert.match(app, /pb-\[calc\(13\.75rem\+env\(safe-area-inset-bottom,0px\)\)\] md:pb-\[calc\(11rem\+env\(safe-area-inset-bottom,0px\)\)\]/);
  assert.match(app, /min-w-0 px-3 min-\[413px\]:px-4/);
  const css = read('src/index.css');
  assert.match(css, /scroll-padding-bottom: calc\(13\.75rem \+ env\(safe-area-inset-bottom, 0px\)\)/);
});

test('bottom nav stays above Barnaby, safe-area padded, labels truncate', () => {
  const nav = read('src/components/navigation/BottomNav.tsx');
  assert.match(nav, /fixed bottom-0 inset-x-0 z-40/);
  assert.match(nav, /pb-\[max\(0\.5rem,env\(safe-area-inset-bottom\)\)\]/);
  assert.match(nav, /min-w-0 min-h-\[44px\]/);
  assert.match(nav, /truncate max-w-full/);
});

test('Barnaby blocks only his character, not the transparent footprint', () => {
  const barnaby = read('src/components/FloatingBarnaby.tsx');
  // Root footprint (52x100 on phones incl. invisible utility strip) is click-through;
  // only the character (and its controls) receive pointer events.
  assert.match(barnaby, /fixed bg-transparent z-30 pointer-events-none/);
  assert.match(barnaby, /pointer-events-auto relative ml-auto w-\[52px\] h-\[52px\] min-\[413px\]:w-\[60px\] min-\[413px\]:h-\[60px\] sm:w-\[72px\] sm:h-\[72px\] md:w-\[84px\]/);
  // Docked above the bottom nav (80px > ~61px nav), below header/nav z-40
  // and modals z-50; hidden entirely in CD exam / listening / modal open.
  assert.match(barnaby, /\[--barnaby-dock-bottom:80px\] md:\[--barnaby-dock-bottom:24px\]/);
  assert.match(barnaby, /globalExamActive \|\|\s*\n\s*isCdExamRoute/);
  assert.match(barnaby, /isAppModalOpen \? null/);
  // Dismiss: 28px visual chip inside a 44px hit area that stays
  // within the character footprint (audit 6.1: no pseudo-element
  // spill blocking content beside Barnaby).
  assert.match(barnaby, /flex h-11 w-11 min-h-\[44px\] min-w-\[44px\] items-start justify-end/);
  assert.doesNotMatch(barnaby, /after:-inset-2/);
});

test('global CSS guards overflow without breaking sticky header', () => {
  const css = read('src/index.css');
  // clip, not hidden: no scroll container, sticky keeps working.
  assert.match(css, /html, body \{\n  max-width: 100%;\n  overflow-x: clip;/);
  assert.match(css, /body \{ overflow-wrap: break-word; \}/);
  assert.match(css, /img, video, canvas, iframe \{ max-width: 100%; \}/);
  assert.match(css, /pre \{ max-width: 100%; overflow-x: auto; \}/);
  assert.match(css, /\.page-shell \{ min-width: 0; \}/);
  // iOS focus zoom guard + compact spacing at <=412px.
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*?font-size: 16px;/);
  assert.match(css, /@media \(max-width: 412px\)/);
});

test('Barnaby companion card wraps and meets 44px targets on mobile', () => {
  const companion = read('src/components/BarnabyCompanion.tsx');
  assert.doesNotMatch(companion, /min-h-\[(34|36|40)px\]/);
  assert.match(companion, /flex flex-wrap items-center gap-2 shrink-0 max-w-full/);
  assert.match(companion, /w-16 h-16 min-\[413px\]:w-20/);
});
