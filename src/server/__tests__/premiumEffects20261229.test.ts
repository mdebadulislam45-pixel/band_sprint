import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  confettiAllowed,
  magneticOffset,
  parallaxOffset,
  premiumEffectsAllowed,
  routeTransitionClass,
  spotlightPosition
} from '../../components/common/premiumEffectsLogic.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('premium effects gate', () => {
  it('allows effects only when every gate is clear', () => {
    assert.equal(premiumEffectsAllowed({}), true);
    assert.equal(premiumEffectsAllowed({ reducedMotion: true }), false);
    assert.equal(premiumEffectsAllowed({ inAppReduceMotion: true }), false);
    assert.equal(premiumEffectsAllowed({ coarsePointer: true }), false);
    assert.equal(premiumEffectsAllowed({ examActive: true }), false);
  });

  it('confetti never fires in an exam, reduced motion, or hidden tab', () => {
    assert.equal(confettiAllowed({}), true);
    assert.equal(confettiAllowed({ examActive: true }), false);
    assert.equal(confettiAllowed({ reducedMotion: true }), false);
    assert.equal(confettiAllowed({ inAppReduceMotion: true }), false);
    assert.equal(confettiAllowed({ documentHidden: true }), false);
  });
});

describe('premium effects math', () => {
  const rect = { left: 100, top: 100, width: 200, height: 100 };

  it('magnetic pull is centred, scaled, and hard-capped', () => {
    assert.deepEqual(magneticOffset(rect, { x: 200, y: 150 }), { x: 0, y: 0 });
    const near = magneticOffset(rect, { x: 210, y: 160 });
    assert.ok(near.x > 0 && near.x <= 7 && near.y > 0 && near.y <= 7);
    const far = magneticOffset(rect, { x: 5000, y: -5000 });
    assert.equal(far.x, 7);
    assert.equal(far.y, -7);
    assert.deepEqual(magneticOffset({ left: 0, top: 0, width: 0, height: 0 }, { x: 5, y: 5 }), {
      x: 0,
      y: 0
    });
  });

  it('spotlight position clamps to percentages', () => {
    assert.deepEqual(spotlightPosition(rect, { x: 200, y: 150 }), { xPct: 50, yPct: 50 });
    assert.deepEqual(spotlightPosition(rect, { x: -50, y: 9999 }), { xPct: 0, yPct: 100 });
  });

  it('parallax is subtle and depth-capped', () => {
    assert.equal(parallaxOffset(0.5, 12), 0);
    assert.equal(parallaxOffset(0, 12), 12);
    assert.equal(parallaxOffset(1, 12), -12);
    assert.equal(parallaxOffset(0, 999), 16);
    assert.equal(parallaxOffset(2, 12), -12);
  });

  it('exam routes get no entrance animation, only the quiet scope', () => {
    assert.equal(routeTransitionClass(true), 'page-shell bs-exam-quiet');
    assert.match(routeTransitionClass(false), /bs-route-enter--premium/);
    assert.doesNotMatch(routeTransitionClass(true), /bs-route-enter/);
  });
});

describe('premium effects wiring', () => {
  it('App scopes strict exam routes quiet and animates the rest', () => {
    const app = read('src/App.tsx');
    assert.match(app, /routeTransitionClass\(hideExamChrome\)/);
  });

  it('CSS stills every premium effect in exam-quiet and reduced motion', () => {
    const css = read('src/index.css');
    assert.match(css, /\.bs-exam-quiet \*[\s\S]*animation: none !important/);
    assert.match(css, /\.bs-exam-quiet \.bs-aurora/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.bs-route-enter--premium/);
    assert.match(css, /\.bandsprint-reduce-motion \.bs-aurora-orb/);
    assert.match(css, /\.bs-premium-glow::before/);
    assert.match(css, /--bs-skeleton-delay/);
  });

  it('dashboard hero and smart-next card use the premium layer', () => {
    const home = read('src/components/HomeDashboard.tsx');
    assert.match(home, /AuroraBackdrop/);
    assert.match(home, /ParallaxLayer depth=\{10\}/);
    assert.match(home, /<Magnetic>/);
    const smart = read('src/components/home/SmartNextActionCard.tsx');
    assert.match(smart, /GlowSpotlight/);
    assert.match(smart, /<Magnetic>/);
  });

  it('reveal de-blurs and stagger honours reduced motion', () => {
    const motion = read('src/components/common/MotionPrimitives.tsx');
    assert.match(motion, /filter: reduceMotion \? 'blur\(0px\)' : 'blur\(4px\)'/);
    assert.match(motion, /opacity: reduceMotion \? 1 : 0\.85/);
  });

  it('streak and ring confetti go through the shared gate', () => {
    assert.match(read('src/components/common/StreakCounterBadge.tsx'), /confettiAllowed\(/);
    assert.match(read('src/components/home/DailySprintProgressRingCard.tsx'), /confettiAllowed\(/);
  });

  it('waveform uses the brand gradient, not off-brand blue', () => {
    const wave = read('src/components/audio/AudioPlaybackWaveform.tsx');
    assert.match(wave, /bs-waveform-bar--playing/);
    assert.doesNotMatch(wave, /#2563EB|#38BDF8|#06B6D4/);
  });
});
