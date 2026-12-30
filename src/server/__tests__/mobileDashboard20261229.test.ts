import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

// Mobile dashboard fix (OPPO screenshot, 360-412px): the Up Next card's
// UI-sounds toggle sat shrink-0 beside the heading, squeezing title +
// reason into a narrow left column; the Time-you-have row cramped;
// floating Barnaby parked over the card's bottom-right corner.

test('card header stacks on mobile, side-by-side from sm up', () => {
  const primitives = read('src/components/common/DesignPrimitives.tsx');
  assert.match(
    primitives,
    /flex flex-col gap-3 min-w-0 sm:flex-row sm:items-start sm:justify-between/
  );
  assert.match(primitives, /<div className="min-w-0 w-full space-y-1">/);
  assert.match(primitives, /\{action && <div className="w-full shrink-0 sm:w-auto">\{action\}<\/div>\}/);
  // The old always-row header must not come back.
  assert.doesNotMatch(primitives, /flex items-start justify-between gap-3 min-w-0/);
});

test('up next toggle is a full-width row below the heading on mobile', () => {
  const card = read('src/components/home/SmartNextActionCard.tsx');
  assert.match(
    card,
    /action=\{<UiSoundToggle className="w-full justify-between sm:w-auto sm:justify-start" \/>\}/
  );
  const toggle = read('src/components/common/UiSoundToggle.tsx');
  assert.match(toggle, /className\?: string/);
  assert.match(toggle, /<span className="flex-1 text-left leading-tight">/);
});

test('time-you-have row stacks: label, equal segmented control, fit note', () => {
  const card = read('src/components/home/SmartNextActionCard.tsx');
  assert.match(card, /flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-testid="up-next-budget"/);
  assert.match(
    card,
    /grid w-full grid-cols-3 rounded-xl[^"]*sm:inline-flex sm:w-auto/
  );
  assert.match(card, /min-h-\[44px\] min-w-0 px-2 py-2[^`]*whitespace-nowrap[^`]*sm:px-3\.5/);
  assert.match(card, /data-testid="up-next-budget-fit"/);
});

test('up next CTA full width on mobile; signal tiles wrap-safe', () => {
  const card = read('src/components/home/SmartNextActionCard.tsx');
  assert.match(card, /<Magnetic className="w-full sm:w-auto">/);
  assert.match(card, /btn-primary bs-liquid-btn cursor-pointer min-h-\[46px\] w-full sm:w-auto/);
  assert.match(card, /grid grid-cols-2 lg:grid-cols-4/);
  assert.match(card, /block break-words text-base sm:text-lg font-bold font-mono/);
});

test('floating Barnaby: smaller on phones, docked above bottom nav, card is no-park', () => {
  const barnaby = read('src/components/FloatingBarnaby.tsx');
  assert.match(
    barnaby,
    /pointer-events-auto relative ml-auto w-\[52px\] h-\[52px\] min-\[413px\]:w-\[60px\] min-\[413px\]:h-\[60px\] sm:w-\[72px\] sm:h-\[72px\] md:w-\[84px\] md:h-\[84px\]/
  );
  assert.match(barnaby, /\[--barnaby-dock-bottom:80px\] md:\[--barnaby-dock-bottom:24px\]/);
  // Guard treats whole tagged cards as critical obstacles, not just
  // buttons/headings, so he cannot settle over card body/CTA corner.
  const guard = read('src/components/barnaby/barnabyGuard.ts');
  const selector = guard.slice(guard.indexOf('EXTRA_OBSTACLE_SELECTOR'));
  assert.ok(
    selector.indexOf("'[data-barnaby-avoid]'") < selector.indexOf("'[role=\"menu\"]'"),
    'data-barnaby-avoid must lead the obstacle selector (320 cap)'
  );
  const card = read('src/components/home/SmartNextActionCard.tsx');
  assert.match(card, /testId="smart-next-action-card"[^>]*barnabyAvoid/);
  const primitives = read('src/components/common/DesignPrimitives.tsx');
  assert.match(primitives, /data-barnaby-avoid=\{barnabyAvoid \? 'true' : undefined\}/);
});

test('header uses the B-arrow mark; no old triangle logo remains', () => {
  const header = read('src/components/navigation/AppHeader.tsx');
  assert.match(header, /import \{ BandSprintMark \} from '\.\.\/common\/BandSprintMark';/);
  assert.match(header, /<BandSprintMark size=\{32\} \/>/);
  const mark = read('src/components/common/BandSprintMark.tsx');
  assert.match(mark, /B whose two bowls are forward arrows/);
  for (const rel of [
    'src/components/navigation/AppHeader.tsx',
    'src/components/navigation/DesktopSidebar.tsx',
    'src/components/landing/LandingHeader.tsx',
    'public/favicon.svg',
    'public/logo.svg'
  ]) {
    assert.doesNotMatch(read(rel), /<polygon/i, `${rel} still has a polygon/triangle logo`);
  }
  assert.match(read('public/favicon.svg'), /M88 44h62l48 40-48 40H88Z/);
});

test('hero metric tiles tighten on mobile without dropping to one column', () => {
  const home = read('src/components/HomeDashboard.tsx');
  assert.match(home, /p-3 sm:p-8 text-left/); // audit 6.1 compact mobile hero
  assert.match(home, /grid grid-cols-3 lg:grid-cols-1 xl:grid-cols-3/);
  assert.equal((home.match(/px-2 sm:px-3\.5 py-1\.5 sm:py-3\.5/g) || []).length, 3);
});
