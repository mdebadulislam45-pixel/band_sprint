import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  comparisonDelta,
  cursorFollowStep,
  easingPath,
  flipTransform,
  flowNodePositions,
  kineticActiveWord,
  ringDash,
  segmentFills,
  slidingTabIndicator,
  sparkleParticles,
  stepStates,
  submitMorphLayout,
  swipeDeleteDecision,
  swipeRevealWidth
} from '../../components/common/reelEffects2Logic';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('8-reel effects logic', () => {
  it('segmented progress fills partially and clamps', () => {
    assert.deepEqual(segmentFills(0, 100, 4), [0, 0, 0, 0]);
    assert.deepEqual(segmentFills(50, 100, 4), [1, 1, 0, 0]);
    assert.deepEqual(segmentFills(62.5, 100, 4), [1, 1, 0.5, 0]);
    assert.deepEqual(segmentFills(999, 100, 4), [1, 1, 1, 1]);
    assert.deepEqual(segmentFills(5, 0, 3), [0, 0, 0]);
  });

  it('numbered steps and flow nodes', () => {
    assert.deepEqual(stepStates(3, 1), ['done', 'active', 'upcoming']);
    assert.deepEqual(stepStates(3, 99), ['done', 'done', 'active']);
    const nodes = flowNodePositions(5);
    assert.equal(nodes.length, 5);
    assert.ok(nodes[0].xPct < nodes[4].xPct);
    assert.ok(nodes.every((n) => n.yPct >= 20 && n.yPct <= 80));
  });

  it('kinetic captions highlight in sequence', () => {
    assert.equal(kineticActiveWord(5, 0), -1);
    assert.equal(kineticActiveWord(5, 0.21), 1);
    assert.equal(kineticActiveWord(5, 1), 4);
    assert.equal(kineticActiveWord(0, 0.5), -1);
  });

  it('easing graph path spans the box', () => {
    const d = easingPath(0.22, 1, 0.36, 1);
    assert.match(d, /^M0\.00,100\.00/);
    assert.match(d, /L100\.00,0\.00$/);
  });

  it('submit morph, sliding tab, flip, comparison, ring', () => {
    assert.equal(submitMorphLayout('idle').widthScale, 1);
    assert.equal(submitMorphLayout('busy').showSpinner, true);
    assert.equal(submitMorphLayout('done').showCheck, true);
    assert.deepEqual(slidingTabIndicator(4, 2), { leftPct: 50, widthPct: 25 });
    assert.deepEqual(flipTransform(true), { rotateY: 180, frontVisible: false });
    assert.deepEqual(comparisonDelta(6, 8), { delta: 2, leader: 'right' });
    assert.deepEqual(comparisonDelta(7, 7), { delta: 0, leader: 'tie' });
    const ring = ringDash(50, 100, 34);
    assert.ok(Math.abs(ring.dashOffset - ring.circumference / 2) < 0.001);
  });

  it('swipe delete thresholds and reveal cap', () => {
    assert.equal(swipeDeleteDecision(-130, 0, 320), 'delete');
    assert.equal(swipeDeleteDecision(-40, -0.8, 320), 'delete');
    assert.equal(swipeDeleteDecision(-40, 0, 320), 'reset');
    assert.equal(swipeDeleteDecision(50, -2, 320), 'reset');
    assert.equal(swipeRevealWidth(-999, 320), 192);
  });

  it('sparkle is seeded-deterministic and cursor never teleports', () => {
    assert.deepEqual(sparkleParticles(7, 12), sparkleParticles(7, 12));
    assert.equal(sparkleParticles(7, 12).length, 12);
    const step = cursorFollowStep({ x: 0, y: 0 }, { x: 10000, y: -10000 });
    assert.ok(Math.abs(step.x) <= 48 && Math.abs(step.y) <= 48);
  });
});

describe('8-reel effects wiring', () => {
  const css = read('src/index.css');
  const components = read('src/components/common/ReelEffects2.tsx');

  it('all fourteen effects exist as components', () => {
    for (const name of [
      'SegmentedProgress', 'NumberedStepCards', 'KineticCaption', 'EasingGraph',
      'SubmitMorphButton', 'SlidingTabs', 'SwipeDeleteRow', 'FlipCard3D',
      'ComparisonPanels', 'FloatingGlassCard', 'FlowDiagram', 'ProgressRing',
      'SparkleBurst', 'CursorFollower'
    ]) {
      assert.match(components, new RegExp(`export const ${name}`), name);
    }
    assert.match(components, /usePremiumEffectsEnabled/);
  });

  it('wired into real surfaces', () => {
    assert.match(read('src/components/HomeDashboard.tsx'), /SegmentedProgress/);
    assert.match(read('src/components/HomeDashboard.tsx'), /SparkleBurst/);
    const landing = read('src/components/landing/PreLoginLanding.tsx');
    for (const name of ['NumberedStepCards', 'FlowDiagram', 'ComparisonPanels', 'FloatingGlassCard', 'KineticCaption', 'EasingGraph', 'FlipCard3D', 'ProgressRing']) {
      assert.match(landing, new RegExp(name), name);
    }
    assert.match(read('src/components/landing/LandingInteractiveSandbox.tsx'), /SlidingTabs/);
    assert.match(read('src/components/pages/SupportPage.tsx'), /SubmitMorphButton/);
    assert.match(read('src/components/pages/CommunityPage.tsx'), /SwipeDeleteRow/);
    assert.match(read('src/App.tsx'), /CursorFollower/);
    assert.match(read('src/App.tsx'), /!hideExamChrome && <CursorFollower/);
  });

  it('exam-quiet and reduced motion still the layer', () => {
    assert.match(css, /bs-exam-quiet \.bs-cursor-follower/);
    assert.match(css, /bs-exam-quiet \.bs-sparkle-burst/);
    assert.match(css, /prefers-reduced-motion: reduce[\s\S]*\.bs-glass-card--floating/);
    assert.match(css, /bandsprint-reduce-motion \.bs-sliding-tab-indicator/);
    assert.match(css, /\.bs-flip3d-scene \{ perspective:1100px/);
    assert.match(css, /backdrop-filter:blur\(14px\)/);
  });
});
