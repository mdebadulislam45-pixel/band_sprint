/**
 * 2026-12-26 — streak/badge/vocab numbers, partner breadcrumb/discoverability,
 * Barnaby overlay on the partner call, content-depth honesty.
 *
 * Real bugs fixed:
 * - Vocab mastered caps (750 deck store; 50/500/50 Daily Sprint) silently
 *   truncated mastered ids, so deck/badge/backup counts disagreed.
 * - Badge vocab count ignored the canonical progress store and could exceed
 *   the deduped union via duplicate legacy card ids; alternative-path
 *   badges rescaled progress into invented days/rules.
 * - Sprint Calendar seeded Day 1 complete, read streak without exam
 *   history, and unlocked "streak milestones" from plan-day ticks (30-day
 *   milestone unreachable inside a 14-day plan).
 * - Reminder streak ignored exam-only days.
 * - Partner pages: header breadcrumb said "Learn > BandSprint" (no title),
 *   no in-page trail, and partners were only reachable via Learn > Coaches.
 * - Floating Barnaby dock covered the partner-call sticky composer bar.
 * - Model answers: 4 samples (1 full-length, Writing only) sold as a
 *   "Band 9 model essay & speaking reference library"; vocab "B2-C2"
 *   despite A2/B1 items; grammar/partner counts hardcoded.
 */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  }
};
(globalThis as any).window = { dispatchEvent: () => true };
(globalThis as any).CustomEvent = class {
  type: string;
  detail: any;
  constructor(type: string, opts?: { detail?: any }) {
    this.type = type;
    this.detail = opts?.detail;
  }
};

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

const { sanitizeVocabProgress, MAX_MASTERED_VOCAB_IDS } = await import(
  '../../utils/vocabProgressStore'
);
const {
  sanitizeDailySprintProgress,
  mergeDailySprintProgress,
  createDefaultDailySprintProgress,
  getTodayDateKey,
  MAX_DAILY_MASTERED_VOCAB_IDS
} = await import('../../utils/dailySprintProgressStore');
const { evaluateAchievements, getAchievementCounts } = await import(
  '../../services/achievementService'
);
const { isPartnerCallPath } = await import('../../router/useAppRouter');
const {
  MODEL_ANSWER_COUNT,
  MODEL_ANSWER_FULL_LENGTH_COUNT,
  GRAMMAR_RULE_COUNT
} = await import('../../data/contentCounts');
const { BAND_9_MODEL_ANSWERS } = await import('../../data/band9ModelAnswers');
const { IELTS_GRAMMAR_DATA } = await import('../../data/grammarData');
const { SPEAKING_PARTNERS } = await import('../../utils/speakingPartners');

const ids = (n: number, prefix = 'v') =>
  Array.from({ length: n }, (_, i) => `${prefix}_${i}`);

describe('vocab mastered numbers cannot silently cap', () => {
  beforeEach(() => store.clear());

  it('deck progress store keeps more than the old 750 mastered ids', () => {
    assert.ok(MAX_MASTERED_VOCAB_IDS > 2797, 'cap must exceed shipped deck');
    const state = sanitizeVocabProgress({ masteredVocabIds: ids(900) });
    assert.equal(state.masteredVocabIds.length, 900);
  });

  it('Daily Sprint mastered vocab survives load, rollover and merge past 50', () => {
    const today = sanitizeDailySprintProgress({
      dateKey: getTodayDateKey(),
      masteredVocabIds: ids(80)
    });
    assert.equal(today.masteredVocabIds.length, 80);

    const rolled = sanitizeDailySprintProgress({
      dateKey: '2000-01-01',
      masteredVocabIds: ids(80)
    });
    assert.equal(rolled.masteredVocabIds.length, 80);

    const local = { ...createDefaultDailySprintProgress(), masteredVocabIds: ids(40, 'a') };
    const merged = mergeDailySprintProgress(local, {
      dateKey: getTodayDateKey(),
      masteredVocabIds: ids(40, 'b')
    });
    assert.equal(merged.masteredVocabIds.length, 80);
    assert.ok(MAX_DAILY_MASTERED_VOCAB_IDS >= 500);
  });

  it('badge vocab count is the deduped union incl. canonical progress store', () => {
    // Canonical store: 3 mastered. Legacy deck flags: same 3 + duplicates.
    store.set(
      'bandsprint_vocab_progress_v1',
      JSON.stringify({ masteredVocabIds: ['a', 'b', 'c'], savedVocabIds: [], c1MasteredIds: [] })
    );
    store.set(
      'ielts_vocab_cards_v5',
      JSON.stringify([
        { id: 'a', mastered: true },
        { id: 'a', mastered: true },
        { id: 'b', mastered: true },
        { id: 'c', mastered: true },
        { id: 'd', mastered: false }
      ])
    );
    const badges = evaluateAchievements(null, 0);
    const vocab50 = badges.find((b) => b.id === 'vocab_50');
    assert.ok(vocab50);
    assert.equal(vocab50.currentValue, 3, 'union of 3, not raw flag count 4');
  });

  it('alternative-path badges never invent days/rules in currentValue', () => {
    const src = readSrc('src/services/achievementService.ts');
    assert.doesNotMatch(src, /dailyTargetDaysCompleted \/ 5\) \* 14/);
    assert.doesNotMatch(src, /currentValue: isGrammarGuru \? 6/);
    const badges = evaluateAchievements(null, 0);
    const legend = badges.find((b) => b.id === 'sprint_legend');
    assert.ok(legend);
    assert.equal(legend.currentValue, 0);
    assert.equal(legend.isUnlocked, false);
  });

  it('Barnaby badges module derives the milestone total', () => {
    const src = readSrc('src/components/progress/BarnabyBadgesModule.tsx');
    assert.doesNotMatch(src, /21 milestone badges/);
    assert.match(src, /getAchievementCounts\(evaluateAchievements/);
    const counts = getAchievementCounts(evaluateAchievements(null, 0));
    assert.equal(counts.totalCount, evaluateAchievements(null, 0).length);
    assert.ok(counts.totalCount > 0);
  });
});

describe('streak numbers read one activity record', () => {
  it('Sprint Calendar: no seeded Day 1, exam history in, milestones from streak', () => {
    const src = readSrc('src/components/pages/SprintCalendarPage.tsx');
    assert.doesNotMatch(src, /new Set\(\[1\]\)/);
    assert.match(src, /examHistory/);
    assert.doesNotMatch(src, /completedDays\.size >= m\.days/);
    assert.match(src, /bestStreakDays >= m\.days/);
    assert.doesNotMatch(src, /\[3, 7, 14, 30\]\.includes\(next\.size\)/);
    const app = readSrc('src/App.tsx');
    assert.match(app, /SprintCalendarPage[^>]*examHistory=\{user\?\.progress\?\.examHistory\}/);
  });

  it('reminder snapshot accepts exam history and the manager passes it', () => {
    const svc = readSrc('src/utils/streakReminderService.ts');
    assert.match(svc, /deriveActivitySummary\(\{ streakState, examHistory \}\)/);
    const mgr = readSrc('src/components/reminders/DailyReminderManager.tsx');
    assert.match(mgr, /getDailySprintCompletionSnapshot\(user\?\.progress\?\.examHistory\)/);
  });
});

describe('partner breadcrumb + discoverability', () => {
  it('header knows partner titles and renders the full trail', () => {
    const header = readSrc('src/components/navigation/AppHeader.tsx');
    assert.match(header, /'\/learn\/coaches\/partners'\) return 'Speaking Partners'/);
    assert.match(header, /'\/learn\/coaches\/partners\/call'\) return 'Speaking Partner Call'/);
    assert.match(header, /getBreadcrumbTrail/);
    assert.match(header, /data-testid="app-header-breadcrumb"/);
  });

  it('partner pages carry an in-page breadcrumb at every width', () => {
    const panel = readSrc('src/components/coaches/SpeakingPartnersPanel.tsx');
    assert.match(panel, /import \{ Breadcrumbs \}/);
    assert.equal((panel.match(/<Breadcrumbs/g) || []).length, 2);
    assert.match(panel, /label: 'Speaking Partners', path: PARTNER_SELECTION_PATH/);
  });

  it('partners are reachable from Practice, not only Learn > Coaches', () => {
    const practice = readSrc('src/components/pages/PracticePage.tsx');
    assert.match(practice, /data-testid="practice-open-speaking-partners"/);
    assert.match(practice, /onNavigate\('\/learn\/coaches\/partners'\)/);
  });
});

describe('Barnaby overlay blocking', () => {
  it('partner call route clears floating Barnaby; selection keeps him', () => {
    assert.equal(isPartnerCallPath('/learn/coaches/partners/call'), true);
    assert.equal(isPartnerCallPath('/learn/coaches/partners/call?partner=william'), true);
    assert.equal(isPartnerCallPath('/learn/coaches/partners'), false);
    assert.equal(isPartnerCallPath('/learn/coaches'), false);
    const app = readSrc('src/App.tsx');
    assert.match(app, /isPartnerCallPath\(currentPath\)/);
    const floating = readSrc('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /isPartnerCallRoute/);
  });

  it('expanded dismiss is a 44px tap target inside the footprint', () => {
    // Hide X stays inside the footprint (locked); the 28px visual
    // button carries an invisible -inset-2 hit area = 44px target.
    const floating = readSrc('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /flex h-7 w-7 items-center justify-center rounded-full after:absolute after:-inset-2/);
  });
});

describe('content depth honesty', () => {
  it('model-answer and grammar headline counts equal the real banks', () => {
    assert.equal(MODEL_ANSWER_COUNT, BAND_9_MODEL_ANSWERS.length);
    assert.equal(
      MODEL_ANSWER_FULL_LENGTH_COUNT,
      BAND_9_MODEL_ANSWERS.filter((a: any) => !a.isShortened).length
    );
    assert.equal(GRAMMAR_RULE_COUNT, IELTS_GRAMMAR_DATA.length);
    // Writing only — no Speaking samples may be claimed for this bank.
    assert.ok(
      BAND_9_MODEL_ANSWERS.every((a: any) => a.taskType === 'Task 1' || a.taskType === 'Task 2')
    );
  });

  it('inflated depth claims are gone from Learn/landing/model pages', () => {
    const learn = readSrc('src/components/pages/LearnPage.tsx');
    assert.doesNotMatch(learn, /Task 1, Task 2, and Speaking/);
    assert.doesNotMatch(learn, /B2–C2 academic word lists/);
    assert.match(learn, /MODEL_ANSWER_COUNT/);
    assert.match(learn, /GRAMMAR_RULE_COUNT/);
    const landing = readSrc('src/components/landing/PreLoginLanding.tsx');
    assert.doesNotMatch(landing, /model essay & speaking reference library/);
    assert.match(landing, /MODEL_ANSWER_COUNT/);
    const model = readSrc('src/components/pages/ModelAnswersPage.tsx');
    assert.match(model, /BAND_9_MODEL_ANSWERS\.length/);
    assert.match(model, /no Speaking samples here/);
  });

  it('partner count is derived, not the hardcoded word Nine', () => {
    const coaches = readSrc('src/components/pages/CoachesPage.tsx');
    assert.doesNotMatch(coaches, /Nine real conversation partners/);
    assert.match(coaches, /SPEAKING_PARTNERS\.length/);
    assert.ok(SPEAKING_PARTNERS.length > 0);
  });
});
