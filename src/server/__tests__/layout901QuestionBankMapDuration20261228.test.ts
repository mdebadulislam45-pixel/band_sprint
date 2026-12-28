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
import { getExamSectionAudioDurations } from '../../utils/cdieltsEvaluationEngine';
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

test('layout: partner-call sticky bars only stick on tall viewports', () => {
  for (const rel of [
    '../../components/coaches/SpeakingPartnersPanel.tsx',
    '../../components/coaches/LivePartnerCall.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /\[@media\(min-height:700px\)\]:sticky/, rel);
    assert.doesNotMatch(src, /className="sticky bottom-/, rel);
  }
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
  // Shipped 116 with repeats; 9 near-duplicates collapse away.
  assert.equal(IELTS_QUESTION_BANK.length, 107);
  assert.equal(Object.keys(QUESTION_BANK_MERGED_INTO).length, 9);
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
  assert.match(visuals, /SECTION \$\{sectionNumber\}/);
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /sectionNumber=\{activePart\}/);
  assert.match(practice, /title=\{activeSection\.title\}/);
  const sheet = read('../../components/cdielts/CDIELTSListeningSheet.tsx');
  assert.match(sheet, /sectionNumber=\{listeningSection\}/);
  // Set 17 Part 1 really has a map question, so the header shows there.
  const set17 = getListeningModeSets().find((s) => s.id === 'practice-17')!;
  assert.ok(set17.sections[1].questions.some((q) => /map/i.test(q.type || '')));
  assert.match(set17.sections[1].title, /Section 1/);
});

// ---- Duration estimate stability ----

test('duration: one calibrated speaking rate everywhere', () => {
  assert.equal(ESTIMATED_SPEECH_WORDS_PER_SEC, 2.2);
  assert.ok(Math.abs(estimateSpeechSeconds('one two three four five six seven eight nine ten eleven') - 5) < 0.01);
  const pipeline = read('../../listeningAudio/pipeline.ts');
  assert.doesNotMatch(pipeline, /spokenChars \/ 14\.5/);
  assert.match(pipeline, /spokenWords \/ ESTIMATED_SPEECH_WORDS_PER_SEC/);
  const svc = read('../../services/audioService.ts');
  assert.doesNotMatch(svc, /words \/ 2\.05/);
  assert.doesNotMatch(svc, /wordCount \/ 2\.5/);
});

test('duration: file estimates track dialogue + baked pauses (no +72s load jump)', () => {
  // Parts 1-3 bake 20+15+30=65s of pauses, Part 4 bakes 155s; the
  // estimate may differ from dialogue-table + pauses only by the
  // intro/outro wording swap, well under the old +72s shift.
  for (const set of getListeningModeSets()) {
    const dialogue = getExamSectionAudioDurations(set.id);
    for (const part of [1, 2, 3, 4] as const) {
      const pauses = part === 4 ? 155 : 65;
      const expected = dialogue[part] + pauses;
      const estimate = set.sections[part].fileEstimatedDurationSec;
      // 60s bound: Set 16 Part 1's dialogue table is itself an
      // outlier (1.97 wps vs ~2.21 elsewhere); every other section
      // lands within ~25s.
      assert.ok(Math.abs(estimate - expected) <= 60,
        `${set.id} part ${part}: estimate ${estimate} vs dialogue+pauses ${Math.round(expected)}`);
    }
  }
  const plan = planListeningSection('set-x', 'Set X', 1, 'Part 1',
    'Receptionist: Good morning, how can I help you today?\nCaller: I would like to book a room for two nights please.');
  assert.ok(plan.estimatedSeconds > 65, 'estimate includes baked pauses');
});

test('duration: displayed total holds estimate until playback advances', () => {
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /audioState\.currentTime > 0\.25/);
  const exam = read('../../components/listening/ListeningExamMockMode.tsx');
  assert.match(exam, /\(s\.currentTime \|\| 0\) > 0\.25/);
});
