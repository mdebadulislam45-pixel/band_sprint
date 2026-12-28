import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  deriveDailyMinutes,
  deriveExamTrack,
  deriveSkillBands,
  resolveTargetBand,
} from '../../utils/studentNumbers';
import { resolveTargetBand as resolveSetupTarget } from '../../services/examSetupService';
import { buildSprintPlan, sprintBudgetOptions } from '../../utils/dashboardBlueprint';
import { difficultyLabel } from '../../lib/testPaperLibrary';

const read = (p: string) => readFileSync(p, 'utf8');

describe('Gemini 7.3 consistency', () => {
  it('target band: signed-in profile beats stale diagnostic/setup/survey', () => {
    assert.equal(resolveTargetBand({ diagnostic: 8, profile: 7.5, survey: 8 }).band, 7.5);
    assert.deepEqual(
      resolveSetupTarget({
        diagnosticTargetBand: 8,
        profileTargetBand: 7.5,
        savedTargetBand: 8,
        surveyTargetBand: 8,
      }),
      { targetBand: 7.5, source: 'profile' }
    );
    const bands = deriveSkillBands({
      examHistory: [],
      diagnostic: { targetBand: 8 } as never,
      profileTargetBand: 7.5,
      surveyTargetBand: 8,
    });
    assert.equal(bands.targetBand, 7.5);
    assert.equal(bands.targetSource, 'profile');
    assert.match(read('src/components/pages/ProfilePage.tsx'), /resolvedTarget\.band\.toFixed\(1\)/);
  });

  it('track: profile beats stale selected/setup; writers sync both ways', () => {
    assert.equal(
      deriveExamTrack({ selected: 'General Training', profileFormat: 'Academic', setupMode: 'General Training' }),
      'Academic'
    );
    assert.match(read('src/services/examSetupService.ts'), /profileExamMode \?\? saved\.examMode/);
    assert.match(read('src/services/examSetupService.ts'), /user\.progress\.intendedFormat = clean\.examMode/);
    assert.match(read('src/components/pages/ProfilePage.tsx'), /saveExamSetup\(\{/);
    assert.match(read('src/components/pages/ProfilePage.tsx'), /ielts_exam_mode_changed/);
  });

  it('time: daily goal is profile-first and budget options anchor to it', () => {
    assert.equal(deriveDailyMinutes({ diagnosticDailyMinutes: 25, profileDailyMinutes: 30 }), 30);
    assert.deepEqual(sprintBudgetOptions(30), [10, 30, 60]);
    assert.deepEqual(sprintBudgetOptions(45), [10, 45, 60]);
    assert.match(read('src/components/home/DashboardBlueprintCards.tsx'), /loadSprintBudget\(dailyGoalMinutes/);
    assert.match(read('src/components/HomeDashboard.tsx'), /budgetOptions=\{budgetOptions\}/);
  });

  it('weakest: no measured-weakest item without a baseline', () => {
    const plan = buildSprintPlan({
      budget: 30,
      dueVaultCount: 0,
      dueDailyReviewCount: 0,
      weakestSkill: 'writing',
      weakestLabel: 'Writing',
      hasBaseline: false,
    });
    assert.ok(!plan.items.some((i) => i.id === 'weakest-drill'));
    assert.ok(!plan.items.some((i) => /weakest measured/i.test(i.detail)));
    assert.match(read('src/components/HomeDashboard.tsx'), /derivedBands\.hasBaseline\n        \? \(\(predictorWeakest/);
  });

  it('pace: Settings selector uses Listening Practice speeds and persists', () => {
    const panel = read('src/components/profile/AccentAndVoiceStudioPanel.tsx');
    assert.match(panel, /data-testid="profile-voice-pace-selector"/);
    assert.match(panel, /LISTENING_PRACTICE_SPEEDS\.map/);
    assert.match(panel, /setPreferredSpeakingRate\(rate\)/);
    assert.match(panel, /audioService\.setPlaybackRate\(saved, true\)/);
    assert.match(panel, /Strict CD exam stays at 1\.0×/);
  });

  it('Clara composer cannot sticky-overlap the chat', () => {
    const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
    assert.doesNotMatch(panel, /sticky[^\n]*bottom-\[calc\(env\(safe-area-inset-bottom\)/);
    assert.match(panel, /Composer stays in flow/);
    assert.match(panel, /pb-4 scroll-pb-4/);
  });

  it('CEFR: full range preserved on library cards', () => {
    assert.equal(difficultyLabel('B2-C1'), 'Hard · B2–C1');
    assert.equal(difficultyLabel('B1-B2'), 'Foundation · B1–B2');
    assert.equal(difficultyLabel('C1'), 'Hard · C1');
  });

  it('Barnaby: desktop gutter, smaller dock, decorative layers named as such', () => {
    assert.match(read('src/App.tsx'), /hideFloatingBarnaby \? 'lg:pr-8' : 'lg:pr-32'/);
    assert.match(read('src/components/FloatingBarnaby.tsx'), /md:w-\[88px\] md:h-\[88px\]/);
    assert.match(read('src/components/BarnabyRig.tsx'), /data-barnaby-decorative-layer="true"/);
    assert.match(read('src/components/FloatingBarnaby.tsx'), /aria-label="Ask Barnaby IELTS mentor/);
  });

  it('settings/home copy: 4 ring tasks fed by 5 quota pools everywhere', () => {
    assert.match(
      read('src/components/reminders/DailyReminderSettingsPanel.tsx'),
      /4 daily ring tasks \(fed by 5 quota pools\)/
    );
    assert.match(read('src/components/HomeDashboard.tsx'), /4 daily ring tasks fed by 5 Bangla quota pools/);
    assert.doesNotMatch(read('src/components/HomeDashboard.tsx'), /5 Bangla Targets/);
  });
});
