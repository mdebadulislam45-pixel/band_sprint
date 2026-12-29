import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  magneticOffset, revealVariant, rippleSize, scrollProgress, tiltFromPointer
} from '../../components/common/genzEffectsLogic';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const rect = { left: 0, top: 0, width: 200, height: 100 };

test('tilt/magnetic/scroll caps are felt, never wild', () => {
  const corner = tiltFromPointer(rect, 200, 0);
  assert.ok(Math.abs(corner.rotateY) <= 1.4 && Math.abs(corner.rotateX) <= 1.4);
  assert.equal(corner.spotX, 100);
  const far = magneticOffset(rect, 10000, 10000);
  assert.ok(Math.abs(far.x) <= 4 && Math.abs(far.y) <= 4);
  assert.equal(scrollProgress(0, 2000, 800), 0);
  assert.equal(scrollProgress(1200, 2000, 800), 1);
  assert.equal(scrollProgress(500, 820, 800), 0); // short page: no thread
  assert.ok(rippleSize(400, 60) <= 560);
  assert.deepEqual([0, 1, 2, 3, 4].map(revealVariant), ['up', 'left', 'pop', 'right', 'up']);
});

test('Gen-Z layer is app-wide with hard stops, no cursor follower', () => {
  const css = read('src/index.css');
  for (const marker of [
    '--bs-spring:', 'bs-genz-route', 'data-bs-variant="pop"',
    '.bs-scroll-progress', '.bs-ripple', 'bs-tilt-active',
    'bs-nav-pop', 'bs-progress-shine', '::selection'
  ]) assert.ok(css.includes(marker), marker);
  // Hard stops cover the new layer.
  assert.ok(css.lastIndexOf('prefers-reduced-motion') < css.lastIndexOf('.bs-scroll-progress { display: none'));
  assert.match(css, /\.bandsprint-reduce-motion \.bs-scroll-progress \{ display: none/);
  assert.match(css, /\.bs-exam-quiet \.bs-scroll-progress/);
  assert.doesNotMatch(css, /bs-cursor-follower/);

  const fx = read('src/components/common/AppEffects.tsx');
  assert.match(fx, /navigator\.vibrate/);
  assert.match(fx, /bs-exam-quiet/);
  assert.match(fx, /prefers-reduced-motion/);
  assert.match(fx, /bandsprint-reduce-motion/);
  assert.doesNotMatch(fx, /CursorFollower|cursor-follower/);
});
