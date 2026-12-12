import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BARNABY_LOCOMOTION_STATES,
  BarnabyRect,
  clampBarnabyPosition,
  computeFacing,
  computeFlightDurationMs,
  computeOverlapArea,
  computeWalkStepTarget,
  findNonObstructiveSpot,
  generateCandidatePerches,
  getBarnabySize,
  getSafeViewportBounds,
  isPositionObstructed,
  pickApproachTarget,
  pickNextRoamTarget,
  pickRestPerch
} from '../../services/barnabyRoamEngine';
import { BarnabyDragonAvatar } from '../../components/common/BarnabyDragonAvatar';

describe('Barnaby Independent Freely Roaming Companion — Spatial Engine & Locomotion', () => {
  it('adapts character dimensions and safe bounds cleanly across desktop and mobile viewports', () => {
    const desktopSize = getBarnabySize(1360);
    const mobileSize = getBarnabySize(390);

    assert.ok(desktopSize.width > mobileSize.width);
    assert.ok(desktopSize.height > mobileSize.height);

    const desktopBounds = getSafeViewportBounds(1360, 768);
    assert.ok(desktopBounds.minY >= 68);
    assert.ok(desktopBounds.maxX <= 1360 - desktopSize.width);

    const mobileBounds = getSafeViewportBounds(390, 844);
    // Respects mobile bottom navigation bar
    assert.ok(mobileBounds.maxY <= 844 - mobileSize.height - 80);

    // Extreme out-of-bounds points are clamped strictly inside the visible viewport
    const clampedHigh = clampBarnabyPosition({ x: 9999, y: 9999 }, 390, 844);
    assert.equal(clampedHigh.x, mobileBounds.maxX);
    assert.equal(clampedHigh.y, mobileBounds.maxY);

    const clampedLow = clampBarnabyPosition({ x: -200, y: -50 }, 1360, 768);
    assert.equal(clampedLow.x, desktopBounds.minX);
    assert.equal(clampedLow.y, desktopBounds.minY);
  });

  it('avoids critical modals, active inputs, and primary buttons when choosing destinations or evading', () => {
    const vw = 1360;
    const vh = 768;
    const size = getBarnabySize(vw);

    // Place a critical dialog covering the bottom-right corner where Barnaby sits
    const modalObstacle: BarnabyRect = {
      left: 980,
      top: 480,
      right: 1350,
      bottom: 760,
      priority: 'critical'
    };

    const sittingInModal = { x: 1220, y: 610 };
    assert.equal(isPositionObstructed(sittingInModal, size, [modalObstacle]), true);

    const evaded = findNonObstructiveSpot({
      current: sittingInModal,
      viewportWidth: vw,
      viewportHeight: vh,
      obstacles: [modalObstacle]
    });
    assert.ok(evaded, 'Expected Barnaby to evade overlapping modal');
    assert.equal(
      isPositionObstructed(evaded!, size, [modalObstacle]),
      false,
      'Evaded spot must not overlap the critical modal'
    );

    // Autonomous roaming target must also avoid the modal and travel meaningfully
    const nextRoam = pickNextRoamTarget({
      current: { x: 1220, y: 120 },
      viewportWidth: vw,
      viewportHeight: vh,
      obstacles: [modalObstacle],
      rng: () => 0.2
    });
    const overlap = computeOverlapArea(
      {
        left: nextRoam.point.x,
        top: nextRoam.point.y,
        right: nextRoam.point.x + size.width,
        bottom: nextRoam.point.y + size.height
      },
      modalObstacle
    );
    assert.equal(overlap, 0);
  });

  it('strictly refuses obstructed spots across rng samples and steps off buttons, chips, search boxes, and card text immediately', () => {
    const vw = 1280;
    const vh = 760;
    const size = getBarnabySize(vw);

    // Simulate dense central workspace obstacles: search box, filter chips, card heading, card text, CTA button
    const uiObstacles: BarnabyRect[] = [
      { left: 320, top: 90, right: 980, bottom: 150, priority: 'high' }, // Search box
      { left: 320, top: 165, right: 980, bottom: 215, priority: 'high' }, // Filter chips
      { left: 320, top: 240, right: 1120, bottom: 320, priority: 'high' }, // Card heading
      { left: 320, top: 330, right: 1120, bottom: 560, priority: 'high' }, // Card body text
      { left: 320, top: 575, right: 620, bottom: 635, priority: 'high' } // Action button
    ];

    // Even a modest overlap with high-priority card text/button/chip flags obstructed
    const sittingOnCardHeading = { x: 400, y: 260 };
    assert.equal(isPositionObstructed(sittingOnCardHeading, size, uiObstacles), true);

    const movedOff = findNonObstructiveSpot({
      current: sittingOnCardHeading,
      viewportWidth: vw,
      viewportHeight: vh,
      obstacles: uiObstacles
    });
    assert.ok(movedOff, 'Expected immediate move-off target when landing on card heading');
    assert.equal(
      isPositionObstructed(movedOff!, size, uiObstacles),
      false,
      'Move-off destination must not overlap any button, chip, search box, or card text'
    );

    // Every single rng value must select an unobstructed spot when clear spots exist
    for (let step = 0; step < 20; step++) {
      const r = step / 20;
      const roam = pickNextRoamTarget({
        current: { x: 1180, y: 620 },
        viewportWidth: vw,
        viewportHeight: vh,
        obstacles: uiObstacles,
        rng: () => r
      });
      assert.equal(
        isPositionObstructed(roam.point, size, uiObstacles),
        false,
        `pickNextRoamTarget must never land on an obstacle (rng=${r})`
      );
    }
  });

  it('computes smooth proportional flight durations, directional facing, walking steps, and resting perches', () => {
    const shortMs = computeFlightDurationMs({ x: 100, y: 100 }, { x: 180, y: 120 });
    const longMs = computeFlightDurationMs({ x: 100, y: 100 }, { x: 1100, y: 600 });
    assert.ok(shortMs >= 800 && shortMs < longMs);
    assert.ok(longMs <= 2100);

    assert.equal(computeFacing({ x: 500, y: 200 }, { x: 200, y: 200 }), 'left');
    assert.equal(computeFacing({ x: 200, y: 200 }, { x: 600, y: 200 }), 'right');

    const perches = generateCandidatePerches(1360, 768);
    assert.ok(perches.length >= 15);

    const userChosenSpot = { x: 1180, y: 540 };
    const rest = pickRestPerch({
      current: { x: 400, y: 200 },
      viewportWidth: 1360,
      viewportHeight: 768,
      obstacles: [],
      userRestSpot: userChosenSpot
    });
    assert.deepEqual(rest, userChosenSpot);

    const walk = computeWalkStepTarget({
      current: { x: 900, y: 600 },
      viewportWidth: 1360,
      viewportHeight: 768,
      obstacles: []
    });
    assert.ok(walk);
    assert.ok(Math.abs(walk!.point.x - 900) >= 40);

    const approach = pickApproachTarget({
      current: { x: 300, y: 300 },
      viewportWidth: 1360,
      viewportHeight: 768,
      obstacles: []
    });
    assert.ok(approach.x >= 0 && approach.y >= 68);
  });

  it('enforces DOM obstacle sampling for chips/search/headings/text and immediate landing evasion contracts', () => {
    const engineSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/barnabyRoamEngine.ts'),
      'utf8'
    );
    const floatingSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/FloatingBarnaby.tsx'),
      'utf8'
    );

    // Roam engine must sample filter chips, search boxes, card headings, and card text
    assert.match(engineSrc, /\[role="search"\]/);
    assert.match(engineSrc, /\[role="searchbox"\]/);
    assert.match(engineSrc, /\[aria-pressed\]/);
    assert.match(engineSrc, /h4, h5, h6, main p/);
    assert.match(engineSrc, /hasDirectVisibleText/);

    // FloatingBarnaby must immediately evade on landing or DOM change without mid-flight facing cancel
    assert.match(floatingSrc, /evasionStreakRef/);
    assert.match(floatingSrc, /isEvadingActive/);
    assert.match(floatingSrc, /facingDirectionRef/);
  });

  it('renders all Barnaby locomotion postures cleanly while strictly preserving TTS-gated mouth animation', () => {
    for (const loc of BARNABY_LOCOMOTION_STATES) {
      const html = renderToStaticMarkup(
        React.createElement(BarnabyDragonAvatar, {
          variant: 'full',
          framed: 'none',
          size: 'studio',
          state: 'idle',
          locomotion: loc,
          facing: loc === 'flying' ? 'left' : 'right',
          isSpeaking: false
        })
      );
      assert.match(html, new RegExp(`data-locomotion="${loc}"`));
      assert.match(html, /data-variant="full"/);
      assert.doesNotMatch(html, /data-mouth-state="speaking-active"/);

      if (loc === 'flying') {
        assert.match(html, /data-barnaby-pose="hover"/);
        assert.match(html, /data-facing="left"/);
      }
      if (loc === 'walking') {
        assert.match(html, /data-barnaby-pose="walk"/);
        assert.match(html, /--barnaby-gaze-flip-x:-1/);
        assert.match(html, /barnaby-rig-cat-tail/);
      }
      if (loc === 'looking') {
        assert.match(html, /barnaby-rig-look-head/);
      }
    }
  });
});
