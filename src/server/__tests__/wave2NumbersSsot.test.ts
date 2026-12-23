import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveActivitySummary,
  deriveNextReviewLabel,
  deriveSkillBands,
  plural
} from '../../utils/studentNumbers';
import { normalizeCompletedDiagnosticScores } from '../../utils/scorePredictor';
import { computeExamRunwayPlan } from '../../components/progress/ExamReadinessCurveCard';
import {
  buildCombinedUsefulPhrases,
  USEFUL_PHRASE_CATEGORIES
} from '../../components/pages/UsefulPhrasesPage';
import type { StreakState } from '../../services/streakService';
import type { DiagnosticResult } from '../../services/diagnosticResultStore';
import type { MistakeItem } from '../../types';

function streakState(partial: Partial<StreakState>): StreakState {
  return {
    totalXp: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastActiveDate: null,
    xpByDate: {},
    minutesByDate: {},
    completedMissionsByDate: {},
    awardedKeysByDate: {},
    ...partial
  } as StreakState;
}

const diagnostic: DiagnosticResult = {
  id: 'diag-wave2',
  createdAt: 1_700_000_000_000,
  targetBand: 7.5,
  examDate: '2027-02-19',
  dailyMinutes: 60,
  examType: 'Academic',
  scores: { listening: 7.5, reading: 5.5, writing: 7.0, speaking: 5.5, overall: 6.5 },
  correct: { listening: 4, reading: 3 },
  weakest: 'reading',
  writingWords: 210,
  speakingRecorded: false
};

describe('Wave 2 — numbers tell one story', () => {
  it('login-only days are not a study streak; streak decays after a gap', () => {
    const summary = deriveActivitySummary({
      streakState: streakState({
        currentStreak: 7,
        xpByDate: { '2026-12-20': 50, '2026-12-21': 50 }
      }),
      examHistory: [],
      todayKey: '2026-12-23'
    });
    assert.equal(summary.streakDays, 0);
    assert.equal(summary.todayMinutes, 0);
  });

  it('weekly XP and last-7-days dots share one window', () => {
    const summary = deriveActivitySummary({
      streakState: streakState({
        xpByDate: { '2026-12-23': 40, '2026-12-17': 10, '2026-12-10': 999 },
        minutesByDate: { '2026-12-23': 25 }
      }),
      examHistory: [],
      todayKey: '2026-12-23'
    });
    assert.equal(summary.weeklyXp, 50);
    assert.equal(summary.todayMinutes, 25);
    assert.equal(summary.streakDays, 1);
    assert.equal(summary.last7Days.filter((d) => d.active).length, 2);
  });

  it('partial diagnostic never fabricates missing skills or an overall', () => {
    const partial = {
      ...diagnostic,
      scores: { listening: 7.5, reading: 0, writing: Number.NaN, speaking: 5.5, overall: 6.5 }
    } as DiagnosticResult;
    const normalized = normalizeCompletedDiagnosticScores(partial);
    assert.ok(normalized);
    assert.equal(normalized.scores.reading, null);
    assert.equal(normalized.scores.writing, null);
    assert.equal(normalized.scores.overall, null);
    const derived = deriveSkillBands({ examHistory: [], diagnostic: partial });
    assert.equal(derived.overallBand, null);
    assert.equal(derived.evaluated.overallLatest, null);
    assert.equal(derived.evaluated.evaluatedSkillCount, 0);
  });

  it('diagnostic estimate and evaluated stats are labelled separately', () => {
    const derived = deriveSkillBands({ examHistory: [], diagnostic });
    assert.equal(derived.overallBand, 6.5);
    assert.equal(derived.evaluated.overallLatest, null);
    assert.equal(derived.targetBand, 7.5);
  });

  it('forecast never promises the exact target and needs a baseline', () => {
    const plan = computeExamRunwayPlan({
      examDate: '2027-02-19',
      currentBand: 6.5,
      targetBand: 7.5,
      streakDays: 7,
      dailyMinutes: 60
    });
    const last = plan.trajectoryPoints[plan.trajectoryPoints.length - 1];
    assert.ok(last);
    assert.ok(last.projectedBand < 7.5, `endpoint ${last.projectedBand} must fall short of promised target`);
    assert.ok(last.projectedLow <= last.projectedBand && last.projectedHigh >= last.projectedBand);
    const noBaseline = computeExamRunwayPlan({
      examDate: '2027-02-19',
      currentBand: null,
      targetBand: 7.5,
      streakDays: 7,
      dailyMinutes: 60
    });
    assert.equal(noBaseline.trajectoryPoints.length, 0);
  });

  it('phrase packs partition the headline total exactly', () => {
    const phrases = buildCombinedUsefulPhrases();
    const packSum = USEFUL_PHRASE_CATEGORIES.filter((c) => c !== 'All').reduce(
      (sum, cat) => sum + phrases.filter((p) => p.category === cat).length,
      0
    );
    assert.equal(packSum, phrases.length);
  });

  it('next-review label derives from nextReviewAt and pluralises', () => {
    const now = Date.parse('2026-12-23T12:00:00');
    const mk = (nextReviewAt: number): MistakeItem =>
      ({ id: 'm', timestamp: 1, module: 'vocab', title: 't', userAnswer: 'a', correctAnswer: 'b', explanation: 'e', nextReviewAt }) as MistakeItem;
    assert.equal(deriveNextReviewLabel([mk(now - 1000)], now), '1 card due now');
    assert.equal(deriveNextReviewLabel([mk(now + 2 * 86_400_000)], now), 'Next review in 2 days');
    assert.equal(plural(1, 'phrase'), '1 phrase');
    assert.equal(plural(2, 'phrase'), '2 phrases');
    assert.equal(plural(1, 'card'), '1 card');
  });
});
