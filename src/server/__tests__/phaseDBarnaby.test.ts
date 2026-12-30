import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BARNABY_DRAG_THRESHOLD_PX,
  clampPersistedPosition,
  clampPosition,
  computeDragPosition,
  findClearParkPosition,
  getBarnabyCharacterSize,
  getBarnabyFootprint,
  getBubbleMaxWidth,
  isDragThresholdExceeded,
  nextBlinkDelayMs,
  parseSafeAreaInsets,
  placeBubble,
  rectOverlapArea,
  shouldBlink,
} from '../../utils/barnabyPosition';
import {
  buildBarnabyHint,
  buildBarnabyStudyPlan,
  extractSkillBandsFromHistory,
  isBarnabyExamRoute,
  readBarnabyBaseline,
  shouldRevealHintAnswer,
  type BarnabyStorageLike,
} from '../../utils/barnabyBaseline';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function storageFrom(entries: Record<string, unknown>): BarnabyStorageLike {
  const map = new Map(
    Object.entries(entries).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );
  return { getItem: (key: string) => map.get(key) ?? null };
}

describe('Phase D — Barnaby position clamping', () => {
  it('character size matches rendered breakpoints; footprint includes utility strip', () => {
    // Audit 6.1: sizes now match the rendered JSX exactly
    // (52 / 60 / 72 / 84) instead of the old inflated 76/92/104.
    assert.equal(getBarnabyCharacterSize(390), 52);
    assert.equal(getBarnabyCharacterSize(412), 52);
    assert.equal(getBarnabyCharacterSize(413), 60);
    assert.equal(getBarnabyCharacterSize(639), 60);
    assert.equal(getBarnabyCharacterSize(640), 72);
    assert.equal(getBarnabyCharacterSize(767), 72);
    assert.equal(getBarnabyCharacterSize(768), 84);
    assert.equal(getBarnabyCharacterSize(1440), 84);
    assert.deepEqual(getBarnabyFootprint(390), { width: 52, height: 100 });
    assert.deepEqual(getBarnabyFootprint(1440), { width: 84, height: 132 });
  });

  it('clamps the full footprint inside the viewport on every edge', () => {
    const size = getBarnabyFootprint(390);
    const viewport = { width: 390, height: 844 };
    const opts = { size, viewport, edgeMargin: 10, minTop: 76, bottomClearance: 76 };
    assert.deepEqual(clampPosition({ x: 9999, y: 9999 }, opts), {
      x: 390 - 10 - 52,
      y: 844 - 76 - 100,
    });
    assert.deepEqual(clampPosition({ x: -500, y: -500 }, opts), { x: 10, y: 76 });
    // In-bounds positions pass through unchanged (rounded).
    assert.deepEqual(clampPosition({ x: 100.4, y: 200.6 }, opts), { x: 100, y: 201 });
  });

  it('honours safe-area insets and visual-viewport offsets', () => {
    const clamped = clampPosition(
      { x: 9999, y: 9999 },
      {
        size: { width: 76, height: 124 },
        viewport: { width: 390, height: 700, offsetLeft: 0, offsetTop: 120 },
        insets: { top: 47, right: 0, bottom: 34, left: 0 },
        edgeMargin: 10,
        minTop: 76,
        bottomClearance: 76,
      }
    );
    assert.equal(clamped.x, 390 - 10 - 76);
    assert.equal(clamped.y, 120 + 700 - 34 - 76 - 124);
    const topLeft = clampPosition(
      { x: -10, y: -10 },
      {
        size: { width: 76, height: 124 },
        viewport: { width: 390, height: 700, offsetTop: 120 },
        insets: { top: 47, left: 12 },
        edgeMargin: 10,
        minTop: 76,
        bottomClearance: 76,
      }
    );
    assert.deepEqual(topLeft, { x: 22, y: 120 + 47 + 76 });
  });

  it('re-clamps a persisted position from a larger screen; rejects malformed data', () => {
    const opts = {
      size: getBarnabyFootprint(360),
      viewport: { width: 360, height: 640 },
      edgeMargin: 10,
      minTop: 76,
      bottomClearance: 76,
    };
    assert.deepEqual(clampPersistedPosition({ x: 1800, y: 1000 }, opts), {
      x: 360 - 10 - 52,
      y: 640 - 76 - 100,
    });
    assert.deepEqual(
      clampPersistedPosition(JSON.stringify({ x: 50, y: 100 }), opts),
      { x: 50, y: 100 }
    );
    assert.equal(clampPersistedPosition('not json', opts), null);
    assert.equal(clampPersistedPosition({ x: 'left' }, opts), null);
    assert.equal(clampPersistedPosition(null, opts), null);
  });

  it('parses safe-area inset probe values', () => {
    assert.deepEqual(
      parseSafeAreaInsets({ top: '47px', right: '0px', bottom: '34px', left: '' }),
      { top: 47, right: 0, bottom: 34, left: 0 }
    );
    assert.deepEqual(parseSafeAreaInsets({}), { top: 0, right: 0, bottom: 0, left: 0 });
  });
});

describe('Phase D — Barnaby drag precision', () => {
  it('threshold keeps taps as taps and only then starts a drag', () => {
    const start = { x: 100, y: 100 };
    assert.equal(isDragThresholdExceeded(start, { x: 102, y: 103 }), false);
    assert.equal(
      isDragThresholdExceeded(start, { x: 100 + BARNABY_DRAG_THRESHOLD_PX, y: 100 }),
      true
    );
  });

  it('tracks 1:1 from the grab point with no offset jump, clamped at edges', () => {
    const clamp = {
      size: getBarnabyFootprint(800),
      viewport: { width: 800, height: 600 },
      edgeMargin: 10,
      minTop: 76,
      bottomClearance: 12,
    };
    // Grabbed 30px inside the character; moving pointer +50/+20 moves Barnaby +50/+20.
    assert.deepEqual(
      computeDragPosition({
        origin: { x: 200, y: 200 },
        start: { x: 230, y: 240 },
        current: { x: 280, y: 260 },
        clamp,
      }),
      { x: 250, y: 220 }
    );
    const edge = computeDragPosition({
      origin: { x: 200, y: 200 },
      start: { x: 230, y: 240 },
      current: { x: 5000, y: 5000 },
      clamp,
    });
    assert.equal(edge.x, 800 - 10 - 84);
    assert.equal(edge.y, 600 - 12 - 132);
  });

  it('captures the pointer on press and limits touch-action to the handle', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /e\.currentTarget\.setPointerCapture\?\.\(e\.pointerId\)/);
    assert.match(floating, /style=\{\{ touchAction: 'none' \}\}/);
    // Root no longer swallows touch scrolling for the whole footprint.
    assert.doesNotMatch(floating, /transform: `translate3d\(\$\{Math\.round\(pos\.x \+ drawerClearDx\)\}px, \$\{Math\.round\(pos\.y\)\}px, 0\)`,\n\s+touchAction/);
  });
});

describe('Phase D — Barnaby parking avoids controls', () => {
  it('finds the nearest clear spot and returns null when everything is covered', () => {
    const size = getBarnabyFootprint(800);
    const viewport = { width: 800, height: 600 };
    const button = { left: 600, top: 400, right: 760, bottom: 460 };
    const parked = findClearParkPosition({
      current: { x: 620, y: 380 },
      size,
      viewport,
      edgeMargin: 10,
      minTop: 76,
      bottomClearance: 12,
      obstacles: [button],
    });
    assert.ok(parked);
    assert.equal(
      rectOverlapArea(
        { left: parked!.x, top: parked!.y, right: parked!.x + size.width, bottom: parked!.y + size.height },
        button
      ),
      0
    );
    const nowhere = findClearParkPosition({
      current: { x: 100, y: 100 },
      size,
      viewport,
      obstacles: [{ left: 0, top: 0, right: 800, bottom: 600 }],
    });
    assert.equal(nowhere, null);
  });

  it('manual-drop hold + obstacle parking + drag snap-back', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /manualDropAtRef/);
    assert.doesNotMatch(
      floating,
      /if \(\n\s+isDragging \|\|\n\s+hasManualDropHoldRef\.current \|\|/
    );
    // Obstacle avoidance parks expanded Barnaby at the nearest safe
    // spot instead of covering a real control (by design now).
    assert.match(floating, /pickSafeParkSpot/);
    assert.match(floating, /drag snap-back/);
    assert.match(floating, /orientationchange/);
    assert.match(floating, /visualViewport/);
  });
});

describe('Phase D — Barnaby bubble placement', () => {
  const anchor = { left: 290, top: 660, right: 366, bottom: 736 };
  const dismiss = { left: 346, top: 656, right: 370, bottom: 680 };

  it('places the bubble above a bottom-parked Barnaby, clamped in viewport', () => {
    const placed = placeBubble({
      anchor,
      bubble: { width: 248, height: 90 },
      viewport: { width: 390, height: 844 },
      dismissRect: dismiss,
      minTop: 64,
      bottomClearance: 84,
    });
    assert.equal(placed.placement, 'above');
    assert.equal(placed.overlapsAnchor, false);
    assert.ok(placed.x >= 12 && placed.x + 248 <= 390 - 12);
    assert.ok(placed.y + 90 <= anchor.top);
  });

  it('flips below when Barnaby is near the top', () => {
    const placed = placeBubble({
      anchor: { left: 290, top: 76, right: 366, bottom: 152 },
      bubble: { width: 248, height: 90 },
      viewport: { width: 390, height: 844 },
      dismissRect: { left: 346, top: 72, right: 370, bottom: 96 },
      minTop: 64,
      bottomClearance: 84,
    });
    assert.equal(placed.placement, 'below');
    assert.equal(placed.overlapsAnchor, false);
    assert.ok(placed.y >= 152);
  });

  it('never covers the dismiss button; flags overlap so the caller waits', () => {
    const placed = placeBubble({
      anchor: { left: 140, top: 300, right: 216, bottom: 376 },
      bubble: { width: 248, height: 400 },
      viewport: { width: 390, height: 640 },
      dismissRect: { left: 196, top: 296, right: 220, bottom: 320 },
      minTop: 64,
      bottomClearance: 84,
    });
    if (!placed.overlapsAnchor) {
      assert.equal(
        rectOverlapArea(
          { left: placed.x, top: placed.y, right: placed.x + 248, bottom: placed.y + 400 },
          { left: 196, top: 296, right: 220, bottom: 320 }
        ),
        0
      );
    } else {
      assert.equal(placed.overlapsAnchor, true);
    }
  });

  it('caps bubble width to the viewport minus insets', () => {
    assert.equal(getBubbleMaxWidth(390), 248);
    assert.equal(getBubbleMaxWidth(280), 248);
    assert.equal(getBubbleMaxWidth(260), 236);
    assert.equal(getBubbleMaxWidth(390, { left: 47, right: 47 }), 248);
    assert.ok(getBubbleMaxWidth(320, { left: 47, right: 47 }) <= 202);
  });

  it('bubble waits over interactives anywhere, with sensible pointer-events', () => {
    const bubble = read('src/components/barnaby/BarnabyMicroBubble.tsx');
    assert.match(bubble, /isObstructing/);
    assert.match(read('src/components/barnaby/barnabyGuard.ts'), /BUBBLE_OBSTRUCTION_SELECTOR/);
    assert.doesNotMatch(bubble, /main p, main li/);
    assert.match(bubble, /visible && text && !isObstructing/);
    assert.match(bubble, /placeBubble/);
    assert.match(bubble, /pointer-events-none/);
    assert.match(bubble, /MutationObserver/);
    // touch-action only on the drag handle header, not the whole bubble
    assert.doesNotMatch(bubble, /transform: `translate3d\(\$\{screenPos\.x\}px, \$\{screenPos\.y\}px, 0\)`,\n\s+touchAction/);
  });
});

describe('Phase D — Barnaby blink', () => {
  it('blink gate respects reduced motion, sleep, hidden, minimized, focus', () => {
    assert.equal(shouldBlink({}), true);
    assert.equal(shouldBlink({ prefersReducedMotion: true }), false);
    assert.equal(shouldBlink({ isSleeping: true }), false);
    assert.equal(shouldBlink({ isHidden: true }), false);
    assert.equal(shouldBlink({ isMinimized: true }), false);
    assert.equal(shouldBlink({ isFocusMode: true }), false);
    assert.ok(nextBlinkDelayMs(true, () => 0) >= 700);
    assert.ok(nextBlinkDelayMs(false, () => 1) <= 4500);
  });

  it('floating, docked and companion surfaces all drive blink', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /shouldBlink\(/);
    assert.match(floating, /isBlinking=\{isBlinking && canRunNaturalBlink\}/);
    const docked = read('src/components/barnaby/BarnabyDockedBadge.tsx');
    // Dock blink drives the rig's pose-aligned eyelid overlay.
    assert.match(docked, /isBlinking=\{isBlinking && !sleeping\}/);
    assert.match(docked, /shouldBlink\(/);
    const companion = read('src/components/BarnabyCompanion.tsx');
    assert.match(companion, /paused=\{Boolean\(prefersReducedMotion\)\}/);
  });
});

describe('Phase D — Barnaby baseline from stored attempts', () => {
  it('a single evaluated Writing 4.5 is a baseline, not "no baseline"', () => {
    const baseline = readBarnabyBaseline(
      storageFrom({
        ielts_active_user_id_v1: 'user-1',
        ielts_users_directory_v1: [
          {
            id: 'user-1',
            name: 'Imran',
            progress: {
              targetBand: 7.5,
              examDate: '2027-01-24',
              examHistory: [
                {
                  id: 'w1',
                  timestamp: 1000,
                  examType: 'writing_only',
                  writingBand: 4.5,
                  wordCount: 210,
                },
              ],
            },
          },
        ],
      }),
      new Date('2026-12-22T12:00:00')
    );
    assert.equal(baseline.skillBands.writing, 4.5);
    assert.equal(baseline.hasBaseline, true);
    assert.equal(baseline.weakestSkill, 'writing');
    assert.equal(baseline.weakestSource, 'evaluated_attempt');
    assert.match(baseline.summary, /Writing Band 4\.5/);
    assert.match(baseline.summary, /not assessed yet/);
    assert.equal(baseline.examDate, '2027-01-24');
    assert.equal(baseline.daysUntilExam, 33);
  });

  it('reads only the active user and ignores precheck/diagnostic-only records', () => {
    const baseline = readBarnabyBaseline(
      storageFrom({
        ielts_active_user_id_v1: 'user-2',
        ielts_users_directory_v1: [
          {
            id: 'user-1',
            progress: {
              examHistory: [{ id: 'a', timestamp: 1, writingBand: 8.0 }],
            },
          },
          {
            id: 'user-2',
            progress: {
              examHistory: [
                {
                  id: 'b',
                  timestamp: 2,
                  examType: 'writing_only',
                  writingBand: 6.0,
                  assessmentStatus: 'structural_precheck',
                },
              ],
            },
          },
        ],
      })
    );
    assert.equal(baseline.skillBands.writing, null);
    assert.equal(baseline.hasBaseline, false);
  });

  it('latest evaluated band wins per skill; malformed bands are ignored', () => {
    const { skillBands, evaluatedAttemptCount } = extractSkillBandsFromHistory([
      { timestamp: 100, writingBand: 4.5, readingBand: 6.0 },
      { timestamp: 200, writingBand: 5.5 },
      { timestamp: 300, writingBand: 5.3 },
      { timestamp: 400, speakingBand: 'high' },
      null,
      'junk',
    ]);
    assert.equal(skillBands.writing, 5.5);
    assert.equal(skillBands.reading, 6.0);
    assert.equal(skillBands.speaking, null);
    assert.equal(evaluatedAttemptCount, 2);
  });

  it('diagnostic estimate is labelled separately from evaluated bands', () => {
    const baseline = readBarnabyBaseline(
      storageFrom({
        bandsprint_diagnostic_result_v1: {
          createdAt: 1,
          targetBand: 7.0,
          examDate: '2027-01-24',
          scores: { listening: 6.0, reading: 5.5, writing: 4.5, speaking: 6.5, overall: 5.5 },
          weakest: 'writing',
        },
      }),
      new Date('2026-12-22T12:00:00')
    );
    assert.equal(baseline.skillBands.writing, null);
    assert.equal(baseline.diagnosticOverall, 5.5);
    assert.equal(baseline.weakestSkill, 'writing');
    assert.equal(baseline.weakestSource, 'diagnostic_estimate');
    assert.match(baseline.summary, /diagnostic estimate/);
  });
});

describe('Phase D — Barnaby study plan and hints', () => {
  it('plan uses actual weak skills, stored band and exam countdown', () => {
    const baseline = readBarnabyBaseline(
      storageFrom({
        ielts_active_user_id_v1: 'u1',
        ielts_users_directory_v1: [
          {
            id: 'u1',
            progress: {
              targetBand: 7.5,
              examDate: '2027-01-24',
              examHistory: [
                { id: 'h1', timestamp: 1, writingBand: 4.5, readingBand: 6.0, listeningBand: 6.5 },
              ],
            },
          },
        ],
      }),
      new Date('2026-12-22T12:00:00')
    );
    const plan = buildBarnabyStudyPlan(baseline, { minutes: 30 });
    assert.match(plan.headline, /Writing/);
    assert.match(plan.headline, /Band 4\.5/);
    assert.match(plan.headline, /33 days to exam day/);
    assert.match(plan.text, /Reading/);
    assert.equal(plan.route, '/practice/writing');
    assert.doesNotMatch(plan.text, /Band 9/);
  });

  it('plan without any baseline routes to diagnostic and invents no band', () => {
    const baseline = readBarnabyBaseline(storageFrom({}));
    const plan = buildBarnabyStudyPlan(baseline);
    assert.equal(plan.route, '/learn/diagnostic');
    assert.doesNotMatch(plan.text, /Band \d/);
  });

  it('hint gives the answer in Practice and reveals nothing in exam context', () => {
    const practice = buildBarnabyHint({
      path: '/practice/reading',
      correctAnswer: 'NOT GIVEN',
      explanation: 'The passage never states it.',
    });
    assert.equal(practice.revealsAnswer, true);
    assert.match(practice.text, /Answer: NOT GIVEN/);
    assert.match(practice.text, /Why:/);

    for (const path of [
      '/practice/reading/exam',
      '/practice/listening/exam',
      '/practice/mock-tests',
    ]) {
      const exam = buildBarnabyHint({ path, correctAnswer: 'NOT GIVEN' });
      assert.equal(exam.revealsAnswer, false, path);
      assert.doesNotMatch(exam.text, /Answer:/);
    }
    assert.equal(
      buildBarnabyHint({ path: '/practice/reading', globalExamActive: true, correctAnswer: 'X' })
        .revealsAnswer,
      false
    );
    assert.equal(isBarnabyExamRoute('/practice/reading'), false);
    assert.equal(shouldRevealHintAnswer({ path: '/practice/writing' }), true);
    assert.equal(shouldRevealHintAnswer({ path: '/practice/writing', mode: 'focus' }), false);
  });

  it('hint without a stored answer gives the direct rule, not a nudge', () => {
    const hint = buildBarnabyHint({
      path: '/practice/reading',
      questionType: 'True/False/Not Given',
    });
    assert.equal(hint.revealsAnswer, true);
    assert.match(hint.text, /FALSE means the passage contradicts/);
    assert.match(hint.text, /NOT GIVEN/);
  });
});
