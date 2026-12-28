import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  IELTS_QUESTION_BANK,
  QUESTION_BANK_MERGED_INTO,
  questionBankTitleKey,
} from '../../data/ieltsQuestionBankData';
import { planListeningSection } from '../../listeningAudio/pipeline';
import {
  ESTIMATED_SPEECH_WORDS_PER_SEC,
  estimateSpeechSeconds,
} from '../../utils/listeningCaptions';
import { getListeningModeSets } from '../../utils/listeningModeContent';
import { criticalOverlapArea, pickDockSpot } from '../../components/barnaby/barnabyGuard';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

// ---- 901px / short-height layout ----

test('layout: sidebar scrolls instead of Install overlapping Profile at short heights', () => {
  const src = read('../../components/navigation/DesktopSidebar.tsx');
  assert.match(src, /\[@media\(max-height:640px\)\]:overflow-y-auto/);
  assert.match(src, /\[@media\(max-height:640px\)\]:flex-none/);
  assert.match(src, /\[@media\(max-height:640px\)\]:overflow-visible/);
});

test('layout: nav drawer closes on any route change', () => {
  const app = read('../../App.tsx');
  assert.match(app, /useEffect\(\(\) => \{\s*setIsMobileMenuOpen\(false\);\s*\}, \[currentPath\]\)/);
});

test('layout: partner-call bars never clip a turn (in-flow composer, tall-only sticky call bar)', () => {
  // Gemini 7.3: the partners-panel composer is in-flow after the chat
  // scroll area — a sticky composer overlapped the last bubble/Hear.
  const panel = read('../../components/coaches/SpeakingPartnersPanel.tsx');
  assert.match(panel, /Composer stays in flow after the chat scroll area/);
  assert.doesNotMatch(panel, /\[@media\(min-height:700px\)\]:sticky/);
  assert.doesNotMatch(panel, /className="sticky bottom-/);
  // The live-call bar still sticks, but only on tall viewports.
  const live = read('../../components/coaches/LivePartnerCall.tsx');
  assert.match(live, /\[@media\(min-height:700px\)\]:sticky/);
  assert.doesNotMatch(live, /className="sticky bottom-/);
});

test('layout: docked Barnaby shifts off controls instead of occluding them', () => {
  const floating = read('../../components/FloatingBarnaby.tsx');
  assert.match(floating, /Docked-badge obstacle avoidance/);
  assert.match(floating, /dockOffset=\{dockOffset\}/);
  const badge = read('../../components/barnaby/BarnabyDockedBadge.tsx');
  assert.match(badge, /dockOffset/);
  assert.match(badge, /translate:/);
  assert.match(badge, /\$\{dockOffset\.dx\}px \$\{dockOffset\.dy\}px/);
});

test('layout: pickDockSpot moves badge off a control even on dense screens', () => {
  const size = { width: 72, height: 72 };
  const viewport = { width: 901, height: 500 };
  const corner = { x: 901 - 72 - 20, y: 500 - 24 - 72 };
  // UI-sounds toggle under the corner + headings elsewhere.
  const obstacles = [
    { left: 635, top: 457, right: 850, bottom: 503, priority: 'critical' as const },
    { left: 280, top: 100, right: 850, bottom: 160, priority: 'critical' as const },
  ];
  assert.ok(criticalOverlapArea(corner, size, obstacles) > 0);
  const spot = pickDockSpot({
    current: corner, size, viewport, obstacles,
    edgeMargin: 10, minTop: 76, bottomClearance: 12,
  });
  assert.ok(spot, 'a better spot exists');
  assert.ok(
    criticalOverlapArea(spot!, size, obstacles) < criticalOverlapArea(corner, size, obstacles),
    'spot occludes less than the corner'
  );
});

// ---- Question Bank near-duplicates / honest count ----

test('question bank: near-duplicates merged, count is the deduped length', () => {
  // Shipped 116 with repeats; 10 near-duplicates collapse away.
  assert.equal(IELTS_QUESTION_BANK.length, 106);
  assert.equal(Object.keys(QUESTION_BANK_MERGED_INTO).length, 10);
  const ids = new Set(IELTS_QUESTION_BANK.map((q) => q.id));
  assert.equal(ids.size, IELTS_QUESTION_BANK.length, 'ids unique');
  for (const [dup, keep] of Object.entries(QUESTION_BANK_MERGED_INTO)) {
    assert.ok(!ids.has(dup), `${dup} should be merged away`);
    assert.ok(ids.has(keep), `${keep} survivor present`);
  }
  // Known clusters: one congestion-pricing, one sponge-cities,
  // one wharf-redevelopment, one tuition item remain.
  const titles = IELTS_QUESTION_BANK.map((q) => q.title.toLowerCase());
  assert.equal(titles.filter((t) => t.includes('congestion pricing')).length, 1);
  assert.equal(titles.filter((t) => t.includes('sponge cities')).length, 1);
  assert.equal(titles.filter((t) => t.includes('university tuition')).length, 1);
  // No same-module pair still has near-identical titles.
  const stop = new Set('the a an and or of to in for on with is are should do you what how why your describe'.split(' '));
  const toks = IELTS_QUESTION_BANK.map((q) => new Set(
    q.title.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
      .filter((w) => w.length > 2 && !stop.has(w))));
  for (let i = 0; i < IELTS_QUESTION_BANK.length; i++) {
    for (let j = i + 1; j < IELTS_QUESTION_BANK.length; j++) {
      if (IELTS_QUESTION_BANK[i].module !== IELTS_QUESTION_BANK[j].module) continue;
      let inter = 0;
      for (const w of toks[i]) if (toks[j].has(w)) inter++;
      const containment = inter / Math.max(1, Math.min(toks[i].size, toks[j].size));
      assert.ok(containment < 0.6,
        `${IELTS_QUESTION_BANK[i].id} vs ${IELTS_QUESTION_BANK[j].id} still near-duplicate titles`);
    }
  }
});

test('question bank: page dedupes cloud drills against curated titles before counting', () => {
  const page = read('../../components/pages/QuestionBankPage.tsx');
  assert.match(page, /dedupedCloudDrills/);
  assert.match(page, /totalBankCount = dedupedCloudDrills\.length \+ IELTS_QUESTION_BANK\.length/);
  assert.equal(
    questionBankTitleKey('Sponge Cities: Rethinking Urban Flood Engineering'),
    questionBankTitleKey('Sponge Cities — Rethinking Urban Flood Engineering!')
  );
});

// ---- Set 17 Part 1 map header ----

test('map: header uses the actual section, never hardcoded SECTION 2', () => {
  const visuals = read('../../components/cdielts/CDIELTSInteractiveVisuals.tsx');
  assert.doesNotMatch(visuals, /UNIVERSITY CAMPUS PLAN · SECTION 2/);
  // Header + plan content derive from the part's actual questions
  // (listeningMapVisual), not a hardcoded campus/section.
  assert.match(visuals, /deriveListeningMapPlan/);
  assert.doesNotMatch(visuals, /Main Dining Hall|North Auditorium/);
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /sectionNumber=\{activePart\}/);
  assert.match(practice, /title=\{activeSection\.title\}/);
  const sheet = read('../../components/cdielts/CDIELTSListeningSheet.tsx');
  assert.match(sheet, /sectionNumber=\{listeningSection\}/);
  assert.match(sheet, /questions=\{group\.items\.map/);
  // Set 17 Part 1 really has a map question, so the header shows there.
  const set17 = getListeningModeSets().find((s) => s.id === 'practice-17')!;
  assert.ok(set17.sections[1].questions.some((q) => /map/i.test(q.type || '')));
  assert.match(set17.sections[1].title, /Section 1/);
});

// ---- Duration estimate stability ----

test('duration: one calibrated speaking rate everywhere', () => {
  // Calibrated to the observed 06:59 Part 2 file (see
  // listeningCaptions): 1.9 words/s averaged with 12.9 chars/s.
  assert.equal(ESTIMATED_SPEECH_WORDS_PER_SEC, 1.9);
  const eleven = 'one two three four five six seven eight nine ten eleven';
  assert.ok(Math.abs(estimateSpeechSeconds(eleven) -
    (11 / 1.9 + eleven.length / 12.9) / 2) < 0.01);
  const pipeline = read('../../listeningAudio/pipeline.ts');
  assert.doesNotMatch(pipeline, /spokenChars \/ 14\.5/);
  assert.match(pipeline, /estimateSectionFileSeconds\(segments\)/);
  const svc = read('../../services/audioService.ts');
  assert.doesNotMatch(svc, /words \/ 2\.05/);
  assert.doesNotMatch(svc, /wordCount \/ 2\.5/);
});

test('duration: file estimates match the stitched file (no load jump)', () => {
  // Anchor: the reaudit Part 2 file is 06:59 (419s); the old
  // dialogue-table estimate showed 05:42 and the words/2.2 +
  // all-plan-pauses estimate 06:36. The one calibrated estimator
  // (speech pace + stitched pauses; trailing check pause is
  // dropped by the server stitcher) lands on the real duration.
  const set17 = getListeningModeSets().find((s) => s.id === 'practice-17')!;
  assert.ok(Math.abs(set17.sections[2].fileEstimatedDurationSec - 419) <= 3,
    `set17 part2 estimate ${set17.sections[2].fileEstimatedDurationSec} vs real 419`);
  // Every section estimate is the plan estimate (one estimator),
  // and Part 4 no longer counts 120s of trailing silence the
  // stitcher never writes.
  for (const set of getListeningModeSets()) {
    for (const part of [1, 2, 3, 4] as const) {
      const estimate = set.sections[part].fileEstimatedDurationSec;
      assert.ok(estimate > 300 && estimate < 540, `${set.id} part ${part}: ${estimate}`);
    }
    assert.ok(set.sections[4].fileEstimatedDurationSec < 430,
      `${set.id} part 4 must not include the dropped 120s outro pause`);
  }
  const plan = planListeningSection('set-x', 'Set X', 1, 'Part 1',
    'Receptionist: Good morning, how can I help you today?\nCaller: I would like to book a room for two nights please.');
  assert.ok(plan.estimatedSeconds > 20, 'estimate includes the baked reading pause');
});

test('duration: displayed total holds estimate until playback advances', () => {
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /audioState\.currentTime > 0\.25/);
  const exam = read('../../components/listening/ListeningExamMockMode.tsx');
  assert.match(exam, /\(s\.currentTime \|\| 0\) > 0\.25/);
});
