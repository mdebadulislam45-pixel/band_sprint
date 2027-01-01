import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BARNABY_DRAWER_Z,
  BARNABY_LAYER_Z,
  BARNABY_QUICK_MENU_Z,
  EXTRA_OBSTACLE_SELECTOR,
  MODAL_LAYER_Z,
  bubbleMatchesRoute,
  collectExtraObstacles,
  getRouteBubbleTips,
  isCdExamPath,
  isInteractiveObstructed,
  pickSafeParkSpot,
} from '../../components/barnaby/barnabyGuard';
import { getBarnabyFootprint } from '../../utils/barnabyPosition';
import type { BarnabyRect } from '../../services/barnabyRoamEngine';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Wave4 Barnaby guard — layering', () => {
  it('modal/dialog layer is always above Barnaby, quick menu and drawer', () => {
    assert.ok(MODAL_LAYER_Z > BARNABY_DRAWER_Z);
    assert.ok(BARNABY_DRAWER_Z > BARNABY_QUICK_MENU_Z);
    assert.ok(BARNABY_QUICK_MENU_Z > BARNABY_LAYER_Z);
    // App modals sit at z-50; Barnaby layers must stay below that too.
    assert.ok(BARNABY_DRAWER_Z < 50);
  });

  it('FloatingBarnaby never raises Barnaby above modals (no z-[55])', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.doesNotMatch(floating, /z-\[55\]/);
    assert.match(floating, /fixed bg-transparent z-30/);
    assert.match(floating, /env\(safe-area-inset-right/);
    assert.match(read('src/components/common/ResponsiveModal.tsx'), /z-\[90\]/);
    assert.match(read('src/components/BarnabyTutorDrawer.tsx'), /z-\[45\]/);
  });

  it('ResponsiveModal traps focus, focuses initially and returns focus', () => {
    const modal = read('src/components/common/ResponsiveModal.tsx');
    assert.match(modal, /previouslyFocused/);
    assert.match(modal, /e\.key !== 'Tab'/);
    assert.match(modal, /aria-modal="true"/);
  });

  it('hide button is inside the clamped container (attached, on-screen)', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /absolute top-0 right-0 z-30 flex h-11 w-11/); // real 44px target
    assert.doesNotMatch(floating, /-top-1 -right-1/);
  });
});

describe('Wave4 Barnaby guard — obstacle parking', () => {
  const size = getBarnabyFootprint(390); // 52x100 (character shrank, audit 6.1)
  const viewport = { width: 390, height: 844 };
  const park = (obstacles: BarnabyRect[]) =>
    pickSafeParkSpot({
      current: { x: 300, y: 600 },
      size,
      viewport,
      edgeMargin: 10,
      minTop: 76,
      bottomClearance: 76,
      obstacles,
    });

  it('extra selector covers menus, dialogs, headings and controls', () => {
    for (const frag of ['[role="menu"]', '[role="dialog"]', 'h1, h2, h3', 'button', 'input', 'nav']) {
      assert.ok(EXTRA_OBSTACLE_SELECTOR.includes(frag), frag);
    }
  });

  it('collectExtraObstacles tags visible controls critical, skips Barnaby overlay', () => {
    const mk = (rect: object, overlay = false) => ({
      closest: () => (overlay ? {} : null),
      getAttribute: () => null,
      getBoundingClientRect: () => rect,
    });
    const doc = {
      querySelectorAll: () => [
        mk({ left: 10, top: 100, right: 110, bottom: 144, width: 100, height: 44 }),
        mk({ left: 300, top: 600, right: 376, bottom: 704, width: 76, height: 104 }, true),
        mk({ left: -200, top: 0, right: -100, bottom: 40, width: 100, height: 40 }),
      ],
    } as unknown as Document;
    const obs = collectExtraObstacles(doc, 390, 844);
    assert.equal(obs.length, 1);
    assert.equal(obs[0].priority, 'critical');
  });

  it('parks fully on-screen and clear of a critical control', () => {
    const button: BarnabyRect = {
      left: 250, top: 560, right: 390, bottom: 720, priority: 'critical',
    };
    const spot = park([button]);
    assert.ok(spot);
    assert.ok(spot.x >= 10 && spot.x + size.width <= 380);
    assert.ok(spot.y >= 76 && spot.y + size.height <= 844 - 76);
    assert.equal(isInteractiveObstructed(spot, size, [button]), false);
  });

  it('returns null (dock) when critical obstacles cover every spot', () => {
    const wall: BarnabyRect = {
      left: 0, top: 0, right: 390, bottom: 844, priority: 'critical',
    };
    assert.equal(park([wall]), null);
  });

  it('strict interactive check: 1px overlap counts', () => {
    const obs: BarnabyRect[] = [
      { left: 351, top: 600, right: 390, bottom: 644, priority: 'critical' }, // 300+52=352: 1px overlap
    ];
    assert.equal(isInteractiveObstructed({ x: 300, y: 600 }, size, obs), true);
    assert.equal(isInteractiveObstructed({ x: 200, y: 600 }, size, obs), false);
  });
});

describe('Wave4 Barnaby guard — bubble route correctness', () => {
  it('bubble only matches its own route', () => {
    assert.equal(bubbleMatchesRoute('/learn', '/learn'), true);
    assert.equal(bubbleMatchesRoute('/learn/', '/learn'), true);
    assert.equal(bubbleMatchesRoute('/learn', '/profile/settings'), false);
    assert.equal(bubbleMatchesRoute(null, '/learn'), false);
  });

  it('tips are route-correct and exam routes get none', () => {
    assert.deepEqual(getRouteBubbleTips('/practice/listening/exam'), []);
    assert.ok(getRouteBubbleTips('/practice/listening').join(' ').includes('Listening'));
    assert.ok(!getRouteBubbleTips('/profile/settings').join(' ').includes('Listening'));
    assert.ok(!getRouteBubbleTips('/learn').join(' ').includes('Speaking Part 2'));
    assert.equal(isCdExamPath('/practice/writing/exam'), true);
    assert.equal(isCdExamPath('/practice/writing'), false);
  });

  it('FloatingBarnaby clears bubble on route change and gates exam bubbles', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /bubbleMatchesRoute\(microBubbleRoute, normalizedPath\)/);
    assert.match(floating, /isCdExamPath\(normalizedPathRef\.current\)/);
    assert.match(floating, /getRouteBubbleTips\(normalizedPath\)/);
  });
});
