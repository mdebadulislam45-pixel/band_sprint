import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Wave 4.1 Barnaby docked, never roams', () => {
  const floating = read('src/components/FloatingBarnaby.tsx');
  const config = read('src/components/barnaby/barnabyFloatingConfig.ts');
  const badge = read('src/components/barnaby/BarnabyDockedBadge.tsx');

  it('defaults to docked badge; expand is per-session only, never persisted', () => {
    assert.match(config, /bandsprint_barnaby_float_minimized_v4/);
    assert.match(config, /sessionStorage\.getItem\(EXPANDED_SESSION_KEY\) !== 'true'/);
    assert.doesNotMatch(floating, /localStorage\.setItem\(MINIMIZED_STORAGE_KEY/);
    // Expand starts from safe corner on tap only
    assert.match(floating, /resetToCornerRef\.current\(\);\s*\n\s*toggleMinimized\(false\)/);
  });

  it('has no autonomous traversal leg', () => {
    assert.doesNotMatch(floating, /pickNextRoamTarget/);
    assert.doesNotMatch(floating, /stepRoam/);
    assert.doesNotMatch(floating, /setAutonomousPhase\('walking_out'\)/);
    assert.doesNotMatch(floating, /setAutonomousPhase\('walking_back'\)/);
    // pickSafeParkSpot is intentional obstacle avoidance, not roaming:
    // it only runs when the expanded footprint obstructs a real control,
    // moves to the nearest safe spot, and docks to the badge if none.
    assert.match(floating, /isInteractiveObstructed\(cur, size, obstacles\)/);
    assert.match(floating, /pickSafeParkSpot\(\{/);
    assert.match(floating, /else if \(!spot\) \{\s*\n\s*toggleMinimized\(true\);/);
    assert.match(floating, /auto-docks on route change/);
  });

  it('route tip shows on page entry above the dock, route-scoped, exam-safe', () => {
    assert.match(floating, /getRouteBubbleTips\(normalizedPath\)/);
    assert.match(floating, /bubbleMatchesRoute\(microBubbleRoute, normalizedPath\)/);
    // Bubble rendered in docked branch as well as expanded branch
    assert.ok((floating.match(/<BarnabyMicroBubble/g) || []).length >= 2);
    assert.match(floating, /isCdExamPath\(normalizedPathRef\.current\)/);
  });

  it('docked badge keeps blink, z-30 layer and attached hide x', () => {
    assert.match(badge, /floating-barnaby-docked-dismiss/);
    assert.match(badge, /isBlinking/);
    assert.match(badge, /z-30/);
    assert.doesNotMatch(badge, /z-\[55\]/);
    assert.doesNotMatch(floating, /z-\[55\]/);
  });
});
