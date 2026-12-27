/**
 * Numbers theatre removal (2026-12-27):
 * permanent mastered vocab is not a "today" count, forecasts have no floors
 * or guaranteed boosts, animation badges promise no XP, legacy activity
 * writers invent no study minutes, and XP level titles claim no Band.
 */
process.env.TZ = 'Asia/Dhaka';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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

const {
  createDefaultDailySprintProgress,
  getTodayDateKey,
  sanitizeDailySprintProgress,
  mergeDailySprintProgress,
  toggleMasteredVocab,
  markVocabMasteredToday
} = await import('../../utils/dailySprintProgressStore');
const { computeSmartSprintIntelligence } = await import('../../utils/adaptiveLearningPath');
const { computeSmartSprintBrief } = await import('../../utils/smartSprintBrief');
const {
  getStreakState,
  localDateKey,
  toggleMissionProgress,
  recordMissionComplete,
  recordDailyChallengeComplete,
  recordHintRecoveryXp,
  recordSpokenWarmupComplete
} = await import('../../services/streakService');
const { getGamificationStats } = await import('../../services/achievementService');

const ids = (n: number, prefix = 'v') => Array.from({ length: n }, (_, i) => `${prefix}_${i}`);
const readSrc = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

describe('mastered vocab: permanent union vs dated today set', () => {
  beforeEach(() => store.clear());

  it('legacy record: permanent preserved, today is honest zero (undated)', () => {
    const s = sanitizeDailySprintProgress({ dateKey: getTodayDateKey(), masteredVocabIds: ids(80) });
    assert.equal(s.masteredVocabIds.length, 80);
    assert.equal(s.masteredTodayIds.length, 0);
  });

  it('dated today set kept, intersected with permanent; stale date empties today only', () => {
    const today = sanitizeDailySprintProgress({
      dateKey: getTodayDateKey(),
      masteredVocabIds: ['a', 'b', 'c'],
      masteredTodayIds: ['b', 'not-permanent'],
      masteredTodayDateKey: getTodayDateKey()
    });
    assert.deepEqual(today.masteredTodayIds, ['b']);

    const stale = sanitizeDailySprintProgress({
      dateKey: '2000-01-01',
      masteredVocabIds: ['a', 'b'],
      masteredTodayIds: ['a', 'b'],
      masteredTodayDateKey: '2000-01-01'
    });
    assert.equal(stale.masteredVocabIds.length, 2);
    assert.equal(stale.masteredTodayIds.length, 0);
    assert.equal(stale.masteredTodayDateKey, getTodayDateKey());
  });

  it('toggle/bulk writers keep permanent and today in sync', () => {
    let s = createDefaultDailySprintProgress();
    s = toggleMasteredVocab(s, 'a');
    assert.deepEqual(s.masteredVocabIds, ['a']);
    assert.deepEqual(s.masteredTodayIds, ['a']);
    s = markVocabMasteredToday(s, ['b', 'c']);
    assert.equal(s.masteredTodayIds.length, 3);
    s = toggleMasteredVocab(s, 'a'); // un-master removes from both
    assert.deepEqual(s.masteredVocabIds, ['b', 'c']);
    assert.deepEqual(s.masteredTodayIds, ['b', 'c']);
  });

  it('merge unions today sets but a stale remote cannot resurrect yesterday', () => {
    const local = {
      ...createDefaultDailySprintProgress(),
      masteredVocabIds: ['a'],
      masteredTodayIds: ['a'],
      masteredTodayDateKey: getTodayDateKey()
    };
    const merged = mergeDailySprintProgress(local, {
      dateKey: '2000-01-01',
      masteredVocabIds: ['x', 'y'],
      masteredTodayIds: ['x', 'y'],
      masteredTodayDateKey: '2000-01-01'
    });
    assert.equal(merged.masteredVocabIds.length, 3);
    assert.deepEqual(merged.masteredTodayIds, ['a']);
  });

  it('today consumers count the today set only, not the permanent union', () => {
    const sprint = sanitizeDailySprintProgress({
      dateKey: getTodayDateKey(),
      masteredVocabIds: ids(86) // a full quota mastered on previous days
    });
    const emptyStreak = {
      totalXp: 0, currentStreak: 0, longestStreak: 0, lastActiveDate: null,
      xpByDate: {}, minutesByDate: {}, completedMissionsByDate: {}, awarded: {}
    };
    const report = computeSmartSprintIntelligence(sprint, {
      streakState: emptyStreak as any, mistakes: [], difficultyPreference: 'auto'
    });
    assert.equal(report.completedTargetsToday, 0);
    assert.equal(report.todayCompletionPct, 0);
    assert.equal(computeSmartSprintBrief(null, sprint).todayReadinessPct, 0);
    assert.match(readSrc('src/components/home/DailySprintProgressRingCard.tsx'), /masteredTodayIds/);
  });
});

describe('forecast floors removed: honest zero stays zero', () => {
  beforeEach(() => store.clear());
  const emptyStreak = {
    totalXp: 0, currentStreak: 0, longestStreak: 0, lastActiveDate: null,
    xpByDate: {}, minutesByDate: {}, completedMissionsByDate: {}, awarded: {}
  };

  it('zero activity forecasts zero (no 18 floor, no weekly floor of 1)', () => {
    const report = computeSmartSprintIntelligence(createDefaultDailySprintProgress(), {
      streakState: emptyStreak as any, mistakes: [], difficultyPreference: 'auto'
    });
    assert.equal(report.velocityScore, 0);
    assert.equal(report.velocityDeltaPct, 0);
    assert.equal(report.projectedSevenDayReadiness, 0);
    assert.equal(report.projectedWeeklyCompletions, 0);
    for (const p of report.velocityTrendPoints.filter((x) => x.isPrediction)) {
      assert.equal(p.predictedVelocity, 0);
    }
  });

  it('first active day is not +100% velocity', () => {
    const today = localDateKey();
    const streak = {
      ...emptyStreak, currentStreak: 1, lastActiveDate: today,
      xpByDate: { [today]: 75 }, minutesByDate: { [today]: 45 }
    };
    const report = computeSmartSprintIntelligence(createDefaultDailySprintProgress(), {
      streakState: streak as any, mistakes: [], difficultyPreference: 'auto'
    });
    assert.ok(report.velocityScore > 0);
    assert.equal(report.velocityDeltaPct, 0);
  });
});

describe('legacy writers invent no study minutes', () => {
  beforeEach(() => store.clear());

  it('challenge/hint/warmup/mission writers credit XP with 0 minutes', () => {
    recordDailyChallengeComplete();
    recordHintRecoveryXp('q1');
    recordSpokenWarmupComplete();
    recordMissionComplete('m1');
    const s = getStreakState();
    assert.ok(s.totalXp > 0);
    assert.equal(s.minutesByDate[localDateKey()] ?? 0, 0);
  });

  it('toggleMissionProgress checkbox credits no minutes either way', () => {
    const on = toggleMissionProgress('sprint_vocab_idioms', 10, ['sprint_vocab_idioms']);
    assert.equal(on.minutesDelta, 0);
    assert.equal(on.state.minutesByDate[localDateKey()] ?? 0, 0);
    const off = toggleMissionProgress('sprint_vocab_idioms', 10, ['sprint_vocab_idioms']);
    assert.equal(off.minutesDelta, 0);
    assert.equal(off.state.minutesByDate[localDateKey()] ?? 0, 0);
  });
});

describe('badge XP promise and Band level titles removed', () => {
  beforeEach(() => store.clear());

  it('BarnabyBadgesModule shows no +XP label for animation badges', () => {
    const src = readSrc('src/components/progress/BarnabyBadgesModule.tsx');
    assert.ok(!src.includes('+{badge.xpReward} XP'));
  });

  it('XP level titles claim no Band', () => {
    const stats = getGamificationStats(
      [{ isUnlocked: true, xpReward: 5000 } as any],
      null
    );
    assert.equal(stats.levelTitle, 'XP Master');
    assert.ok(!/Band/.test(stats.levelTitle));
    // Level-title lines only (milestone badge subtitles may cite earned Bands).
    assert.ok(!/minXp:[^}]*title: '[^']*Band/.test(readSrc('src/services/achievementService.ts')));
    assert.ok(!/minXp:[^}]*title: '[^']*Band/.test(readSrc('src/services/barnabyCompanionStore.ts')));
  });
});
