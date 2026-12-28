import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_DAILY_MINUTES, DEFAULT_TARGET_BAND, resolveTargetBand } from '../../utils/studentNumbers';
import { DEFAULT_PLANNER_STATE } from '../../router/plannerState';
import { computeLearningPathNodes } from '../../components/learn/InteractiveLearningPath';

const read = (p: string) => readFileSync(p, 'utf8');

describe('Gemini 7.1 remaining consistency', () => {
  it('target: canonical 7.5 default, saved wins, no surface invents 8.0', () => {
    assert.equal(DEFAULT_TARGET_BAND, 7.5);
    assert.equal(resolveTargetBand({}).band, 7.5);
    assert.equal(resolveTargetBand({ profile: 6.5, survey: 8 }).band, 6.5);
    for (const f of [
      'src/components/learn/InteractiveLearningPath.tsx',
      'src/components/vocab/VocabLearnerBoard.tsx',
      'src/components/writing/SentenceUpgradeClinic.tsx',
    ]) assert.doesNotMatch(read(f), /\|\| 8\.0|useState<number>\(8\.0\)|Math\.max\(8\.0/, f);
    assert.match(read('src/components/auth/LoginScreen.tsx'), /loadOnboardingSurvey\(\)\?\.targetBand/);
    assert.match(read('src/components/diagnostic/DiagnosticTest.tsx'), /loadExamSetup\(\)\.targetBand/);
  });

  it('learning path goal band follows saved target, not 8.0 floor', () => {
    const base = { user: null, diagnostic: null, currentEstimate: null, sprint: { masteredVocabIds: [], masteredPhraseIds: [], masteredIdiomIds: [], masteredGrammarIds: [], masteredSpellingIds: [], quotaTier: 'standard', lastExamSummary: null }, manualCompletedIds: [] } as never;
    assert.equal(computeLearningPathNodes({ ...(base as object), targetBand: 6.5 } as never).goalBand, 6.5);
    assert.equal(computeLearningPathNodes({ ...(base as object), targetBand: 0 } as never).goalBand, 7.5);
  });

  it('track + daily: saved seeds, planner default = canonical daily goal', () => {
    assert.equal(DEFAULT_PLANNER_STATE.dailyMinutes, DEFAULT_DAILY_MINUTES);
    assert.equal(DEFAULT_PLANNER_STATE.targetBand, DEFAULT_TARGET_BAND);
    for (const f of [
      'src/components/diagnostic/DiagnosticTest.tsx',
      'src/components/AuthModal.tsx',
      'src/components/onboarding/OnboardingDiagnosticFunnel.tsx',
      'src/components/BarnabyCompanion.tsx',
      'src/components/BarnabyTutorDrawer.tsx',
    ]) assert.match(read(f), /deriveExamTrack\(\{/, f);
    assert.doesNotMatch(read('src/components/pages/CoachesPage.tsx'), /useState\(60\)/);
    assert.doesNotMatch(read('src/components/diagnostic/DiagnosticTest.tsx'), /useState\(60\)/);
    assert.match(read('src/components/BarnabyCompanion.tsx'), /deriveDailyMinutes\(\{/);
  });

  it('weakest: never invented while unassessed', () => {
    assert.doesNotMatch(read('src/components/landing/PreLoginLanding.tsx'), /\|\| 'speaking'/);
    assert.doesNotMatch(read('src/components/auth/PersonalizationFlow.tsx'), /useState<string>\('Writing'\)/);
    assert.match(read('src/components/auth/PersonalizationFlow.tsx'), /'Not sure'/);
  });

  it('daily sprint count: 4 ring tasks vs 5 quota pools named distinctly', () => {
    const learn = read('src/components/pages/LearnPage.tsx');
    assert.match(learn, /4 daily ring tasks fed by 5 quota pools/);
    assert.doesNotMatch(learn, /30–50 Spelling/);
    assert.match(read('src/utils/streakReminderService.ts'), /DAILY_RING_TASK_IDS = \[\s*'sprint_vocab_idioms',\s*'sprint_grammar_accuracy',\s*'sprint_timed_drill',\s*'sprint_vault_review'\s*\]/);
  });

  it('barnaby dock: transparent square does not block CTAs beneath', () => {
    const badge = read('src/components/barnaby/BarnabyDockedBadge.tsx');
    assert.match(badge, /pointer-events-none fixed z-30/);
    assert.equal((badge.match(/pointer-events-auto/g) || []).length, 2);
  });

  it('deploy/cache: returning clients get new build, exam reload deferred', () => {
    const vite = read('vite.config.ts');
    assert.match(vite, /registerType: 'autoUpdate'/);
    assert.match(vite, /skipWaiting: true/);
    assert.match(vite, /clientsClaim: true/);
    assert.match(vite, /cleanupOutdatedCaches: true/);
    const main = read('src/main.tsx');
    assert.match(main, /onNeedReload: applyReloadWhenSafe/);
    assert.match(main, /registration\.update\(\)/);
    assert.match(main, /visibilitychange/);
  });
});
