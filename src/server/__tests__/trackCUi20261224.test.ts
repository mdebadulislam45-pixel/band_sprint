import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SPEAKING_EVAL_UI_TIMEOUT_MS,
  UiTimeoutError,
  isUiTimeoutError,
  withUiTimeout,
} from '../../utils/uiTimeout.ts';
import {
  OVERALL_PLAN_PERCENT_LABEL,
  ROADMAP_MILESTONES_PERCENT_LABEL,
  ROADMAP_TASKS_PERCENT_LABEL,
  SPRINT_PLAN_PERCENT_LABEL,
  TODAY_PLAN_PERCENT_LABEL,
} from '../../utils/studentNumbers.ts';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

// Track C UI (2026-12-24): Speaking button stuck ~1min, Barnaby bottom
// clipped, plan % scope labels (today vs roadmap vs overall).

test('withUiTimeout resolves fast work and rejects slow work as a timeout', async () => {
  assert.equal(await withUiTimeout(Promise.resolve(42), 1_000, 'Speaking feedback'), 42);
  const slow = new Promise((resolve) => setTimeout(() => resolve('late'), 200));
  await assert.rejects(
    withUiTimeout(slow, 20, 'Speaking feedback'),
    (err: unknown) => isUiTimeoutError(err) && err instanceof UiTimeoutError
  );
  // The late result is ignored by the settled race; nothing to assert on
  // `slow` itself, but the timeout bound must stay well under a minute.
  assert.ok(SPEAKING_EVAL_UI_TIMEOUT_MS <= 30_000);
});

test('Speaking evaluation buttons time out, reset, and show a retryable error', () => {
  const practice = read('src/components/speaking/SpeakingPracticeMode.tsx');
  assert.match(practice, /withUiTimeout\(/);
  assert.match(practice, /SPEAKING_EVAL_TIMEOUT_MESSAGE/);
  assert.match(practice, /data-testid="speaking-practice-feedback-error"/);
  assert.match(practice, /Retry AI Practice Feedback/);
  assert.match(practice, /setIsCheckingFeedback\(false\)/);

  const lab = read('src/components/pages/SpeakingLabPage.tsx');
  assert.match(lab, /withUiTimeout\(/);
  assert.match(lab, /data-testid="speaking-lab-eval-error"/);
  assert.match(lab, /Retry Fluency vs\. Coherence Spider Chart/);
  assert.match(lab, /setIsEvaluatingCustom\(false\)/);

  const cue = read('src/components/CueScratchpad.tsx');
  assert.match(cue, /withUiTimeout\(/);
  assert.match(cue, /data-testid="cue-card-eval-error"/);
  assert.match(cue, /Retry Feedback & Band Score/);

  const part23 = read('src/components/speaking/Part23StressTestStudio.tsx');
  assert.match(part23, /withUiTimeout\(askBarnabyCompanion\(/);
  assert.match(part23, /data-testid="part23-eval-notice"/);
  assert.match(part23, /timed out after 30s/);
});

test('Barnaby dock clears the bottom nav and safe area on mobile and desktop', () => {
  const dock = read('src/components/barnaby/BarnabyDockedBadge.tsx');
  assert.match(dock, /\[--barnaby-dock-bottom:96px\] md:\[--barnaby-dock-bottom:24px\]/);
  assert.match(dock, /env\(safe-area-inset-bottom, 0px\)/);
  assert.match(dock, /flex h-7 w-7/); // dismiss not clipped / tappable
  assert.ok(!dock.includes('--barnaby-dock-bottom:74px'));

  const floating = read('src/components/FloatingBarnaby.tsx');
  assert.match(floating, /\[--barnaby-dock-bottom:80px\] md:\[--barnaby-dock-bottom:24px\]/);
  assert.ok(!floating.includes('--barnaby-dock-bottom:76px'));

  const drawer = read('src/components/BarnabyTutorDrawer.tsx');
  assert.match(drawer, /pb-\[env\(safe-area-inset-bottom,0px\)\]/);
  assert.match(drawer, /pb-\[max\(1rem,env\(safe-area-inset-bottom,0px\)\)\]/);

  const app = read('src/App.tsx');
  assert.match(app, /pb-\[calc\(13\.75rem\+env\(safe-area-inset-bottom,0px\)\)\]/);
});

test('plan % labels name their scope: today vs roadmap vs overall', () => {
  assert.match(TODAY_PLAN_PERCENT_LABEL, /today/);
  assert.match(ROADMAP_TASKS_PERCENT_LABEL, /roadmap tasks/);
  assert.match(ROADMAP_MILESTONES_PERCENT_LABEL, /roadmap milestones/);
  assert.match(OVERALL_PLAN_PERCENT_LABEL, /overall plan/);
  assert.match(SPRINT_PLAN_PERCENT_LABEL, /14-day sprint plan/);

  const studyPlan = read('src/components/pages/StudyPlanPage.tsx');
  assert.match(studyPlan, /\{progressPercent\}% \{OVERALL_PLAN_PERCENT_LABEL\}/);
  assert.match(studyPlan, /\{TODAY_PLAN_PERCENT_LABEL\}/);

  const roadmap = read('src/components/progress/GuidedStudyRoadmapPanel.tsx');
  assert.match(roadmap, /\{pct\}% \{ROADMAP_TASKS_PERCENT_LABEL\}/);
  assert.ok(!roadmap.includes('Track Progress:'));

  const path_ = read('src/components/learn/InteractiveLearningPath.tsx');
  assert.match(path_, /Roadmap completion/);
  assert.match(path_, /\{ROADMAP_MILESTONES_PERCENT_LABEL\}/);

  for (const rel of [
    'src/components/home/DailySprintMissionHub.tsx',
    'src/components/home/DailySprintProgressRingCard.tsx',
  ]) {
    assert.match(read(rel), /TODAY_PLAN_PERCENT_LABEL/, rel);
  }

  assert.match(
    read('src/components/daily/PomodoroDailySprintHub.tsx'),
    /of today's sprint targets done/
  );
  assert.match(
    read('src/components/daily/SmartSprintIntelligenceOverlay.tsx'),
    /of today's plan done/
  );
  assert.match(read('src/components/home/DailyGoalMomentumCard.tsx'), /of today's study goal/);
  assert.match(read('src/components/home/HomeExtendedBlocks.tsx'), /Today’s study goal/);
  assert.match(read('src/components/pages/SprintCalendarPage.tsx'), /SPRINT_PLAN_PERCENT_LABEL/);
});
