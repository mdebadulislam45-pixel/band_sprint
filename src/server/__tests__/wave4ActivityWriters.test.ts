/**
 * Wave 4C — activity writers + Wave 2 deferrals.
 * Mock/diagnostic/vocab/practice completions log XP/minutes honestly into
 * the single activity record, idempotently; daily-sprint date keys are
 * local with migration-safe legacy UTC reads; untouched diagnostic sliders
 * are not a baseline; the Analytics format filter filters historyAgg.
 */
process.env.TZ = 'Asia/Dhaka';

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// --- localStorage / window shims (before importing stores that read them) ---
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
  recordCompletionActivity,
  getStreakState,
  localDateKey,
  XP_DIAGNOSTIC,
  XP_PRACTICE,
  XP_VOCAB_WORD
} = await import('../../services/streakService');
const { deriveDiagnosticSpeaking, saveDiagnosticResult } = await import(
  '../../services/diagnosticResultStore'
);
const { normalizeCompletedDiagnosticScores } = await import('../../utils/scorePredictor');
const { saveVocabProgress } = await import('../../utils/vocabProgressStore');
const {
  getTodayDateKey,
  legacyUtcDateKey,
  isTodayDateKey,
  addDaysToDateKey,
  sanitizeDailySprintProgress
} = await import('../../utils/dailySprintProgressStore');
const { aggregateExamHistory } = await import('../../utils/historyAggregation');
const { registerUser, recordExamAttempt, getActiveUser } = await import(
  '../../utils/userStorage'
);
import type { ExamHistoryRecord } from '../../types';
import type { DiagnosticResult } from '../../services/diagnosticResultStore';

const today = localDateKey();

beforeEach(() => store.clear());

describe('Wave 4C — completion activity writers', () => {
  it('logs labelled XP + measured minutes once; retry does not double-count', () => {
    const first = recordCompletionActivity({
      source: 'mock',
      completionId: 'exam_a',
      xp: 100,
      elapsedSeconds: 754,
      attemptedCount: 80
    });
    assert.equal(first.recorded, true);
    assert.equal(first.state.xpByDate[today], 100);
    assert.equal(first.state.minutesByDate[today], 12); // floor(754/60), not invented
    assert.ok(first.state.awarded[today].includes('mock:exam_a'));

    const retry = recordCompletionActivity({
      source: 'mock',
      completionId: 'exam_a',
      xp: 100,
      elapsedSeconds: 754,
      attemptedCount: 80
    });
    assert.equal(retry.recorded, false);
    assert.equal(retry.state.totalXp, 100);
    assert.equal(retry.state.minutesByDate[today], 12);
  });

  it('once-ever: an award from a previous day still blocks a later retry', () => {
    store.set(
      'bandsprint_streak_v1',
      JSON.stringify({
        totalXp: 50,
        currentStreak: 1,
        longestStreak: 1,
        lastActiveDate: '2026-12-20',
        xpByDate: { '2026-12-20': 50 },
        minutesByDate: {},
        completedMissionsByDate: {},
        awarded: { '2026-12-20': ['diagnostic:diag_old'] }
      })
    );
    const again = recordCompletionActivity({
      source: 'diagnostic',
      completionId: 'diag_old',
      xp: XP_DIAGNOSTIC,
      attemptedCount: 10
    });
    assert.equal(again.recorded, false);
    assert.equal(getStreakState().totalXp, 50);
  });

  it('no attempted evidence or no id = no XP and no minutes', () => {
    assert.equal(
      recordCompletionActivity({ source: 'practice', completionId: 'p1', xp: 25 }).recorded,
      false
    );
    assert.equal(
      recordCompletionActivity({
        source: 'practice',
        completionId: '',
        xp: 25,
        attemptedCount: 5
      }).recorded,
      false
    );
    assert.equal(getStreakState().totalXp, 0);
  });

  it('unknown elapsed = XP with zero minutes, never fabricated minutes', () => {
    const r = recordCompletionActivity({
      source: 'vocab',
      completionId: 'mastered:w1',
      xp: XP_VOCAB_WORD,
      attemptedCount: 1
    });
    assert.equal(r.recorded, true);
    assert.equal(r.state.minutesByDate[today] ?? 0, 0);
  });

  it('recordExamAttempt logs practice XP, stamps format, dedupes by id', () => {
    registerUser('Wave Four', 'wave4@bandsprint.bd', 7.5, 'General Training', 'UK');
    const attempt = {
      id: 'listening_wave4_1',
      examType: 'listening_only' as const,
      overallBand: null,
      listeningBand: 7.0,
      readingBand: null,
      writingBand: null,
      speakingBand: null,
      wordCount: 0,
      submissionType: 'manual' as const,
      correctCount: 30,
      totalQuestions: 40,
      elapsedSeconds: 1830
    };
    recordExamAttempt(attempt);
    recordExamAttempt(attempt); // retry / re-render
    const user = getActiveUser()!;
    assert.equal(user.progress.examHistory.length, 1);
    assert.equal(user.progress.examHistory[0].format, 'General Training');
    const streak = getStreakState();
    assert.equal(streak.xpByDate[today], XP_PRACTICE);
    assert.equal(streak.minutesByDate[today], 30);
    assert.ok(streak.awarded[today].includes('practice:listening_wave4_1'));
  });

  it('diagnostic completion logs once; cloud restore (skipCloud) does not', () => {
    const res: DiagnosticResult = {
      id: 'diag_wave4_1',
      createdAt: Date.now(),
      targetBand: 7.5,
      examDate: '',
      dailyMinutes: 60,
      examType: 'Academic',
      scores: { listening: 6.5, reading: 5.5, writing: 6.0, speaking: 0, overall: 6.0 },
      correct: { listening: 4, reading: 3 },
      weakest: 'reading',
      writingWords: 180,
      speakingRecorded: false,
      speakingSelfRated: false,
      speakingRatingsTouched: [],
      elapsedSeconds: 601,
      attemptedCount: 11
    };
    saveDiagnosticResult(res, { skipCloud: true });
    assert.equal(getStreakState().totalXp, 0);
    saveDiagnosticResult(res);
    saveDiagnosticResult(res);
    const streak = getStreakState();
    assert.equal(streak.xpByDate[today], XP_DIAGNOSTIC);
    assert.equal(streak.minutesByDate[today], 10);
  });

  it('vocab: newly mastered logs once per item; toggle/restore cannot farm', () => {
    saveVocabProgress({ masteredVocabIds: ['w_a', 'w_b'] });
    assert.equal(getStreakState().totalXp, XP_VOCAB_WORD * 2);
    saveVocabProgress({ masteredVocabIds: ['w_a'] }); // un-master
    saveVocabProgress({ masteredVocabIds: ['w_a', 'w_b'] }); // re-master
    assert.equal(getStreakState().totalXp, XP_VOCAB_WORD * 2);
    saveVocabProgress({ masteredVocabIds: ['w_a', 'w_b', 'w_c'] }, { skipCloud: true });
    assert.equal(getStreakState().totalXp, XP_VOCAB_WORD * 2);
  });
});

describe('Wave 4C — daily-sprint local date keys', () => {
  it('today key is the local (Asia/Dhaka) date, not UTC', () => {
    // 2026-12-22T19:30Z is 2026-12-23 01:30 in Dhaka.
    const instant = new Date('2026-12-22T19:30:00Z');
    assert.equal(getTodayDateKey(instant), '2026-12-23');
    assert.equal(legacyUtcDateKey(instant), '2026-12-22');
  });

  it('addDaysToDateKey does local calendar arithmetic', () => {
    assert.equal(addDaysToDateKey('2026-12-31', 1), '2027-01-01');
    assert.equal(addDaysToDateKey('2026-03-01', -1), '2026-02-28');
  });

  it('migration-safe read: legacy UTC key for today keeps the day, re-keyed local', () => {
    const legacy = legacyUtcDateKey();
    assert.equal(isTodayDateKey(legacy), true);
    const state = sanitizeDailySprintProgress({
      dateKey: legacy,
      quotaTier: 'standard',
      pomodoroBlocksCompleted: 2,
      pomodoroFocusMinutesLogged: 50,
      masteredVocabIds: ['v1'],
      masteredIdiomIds: [],
      masteredPhraseIds: [],
      masteredSpellingIds: [],
      masteredGrammarIds: [],
      reviewQueueIds: [],
      reviewSchedule: {},
      lastExamSummary: {
        dateKey: legacy,
        completedAt: new Date().toISOString(),
        totalCorrect: 12,
        totalQuestions: 16,
        scorePct: 75,
        estimatedBand: 6.5
      }
    });
    assert.equal(state.dateKey, getTodayDateKey());
    assert.deepEqual(state.masteredVocabIds, ['v1']);
    assert.equal(state.pomodoroBlocksCompleted, 2);
    assert.equal(state.lastExamSummary?.dateKey, getTodayDateKey());
  });

  it('a genuinely old day still rolls over', () => {
    const state = sanitizeDailySprintProgress({
      dateKey: '2020-01-01',
      masteredVocabIds: ['v1'],
      reviewQueueIds: [],
      reviewSchedule: {},
      lastExamSummary: null
    });
    assert.equal(state.dateKey, getTodayDateKey());
    // Mastered vocab is permanent learning — preserved across rollover
    // (reaudit: mastered 8 -> 0 overnight).
    assert.deepEqual(state.masteredVocabIds, ['v1']);
  });
});

describe('Wave 4C — diagnostic slider-interaction flag', () => {
  const defaults = { fluency: 3, vocabulary: 3, grammar: 3, pronunciation: 3 };

  it('untouched sliders produce no speaking band and no self-rating', () => {
    const r = deriveDiagnosticSpeaking(defaults, []);
    assert.equal(r.band, null);
    assert.equal(r.selfRated, false);
  });

  it('only touched sliders count toward the band', () => {
    const r = deriveDiagnosticSpeaking({ ...defaults, fluency: 5 }, ['fluency']);
    assert.equal(r.selfRated, true);
    assert.deepEqual(r.touchedKeys, ['fluency']);
    assert.equal(r.band, 7.5); // from fluency 5 alone, defaults excluded
  });

  it('normalize drops speaking when speakingSelfRated is false', () => {
    const diag: DiagnosticResult = {
      id: 'diag_slider',
      createdAt: Date.now(),
      targetBand: 7.5,
      examDate: '',
      dailyMinutes: 60,
      examType: 'Academic',
      // Even a stored mid-scale value must not read as a baseline.
      scores: { listening: 6.5, reading: 5.5, writing: 6.0, speaking: 5.5, overall: 6.0 },
      correct: { listening: 4, reading: 3 },
      weakest: 'speaking',
      writingWords: 180,
      speakingRecorded: false,
      speakingSelfRated: false,
      speakingRatingsTouched: []
    };
    const norm = normalizeCompletedDiagnosticScores(diag)!;
    assert.equal(norm.scores.speaking, null);
    assert.equal(norm.scores.overall, null); // <4 evidenced skills
    assert.notEqual(norm.weakest, 'speaking');
    assert.ok(!norm.evidencedSkills.includes('speaking'));
  });
});

describe('Wave 4C — Analytics format filter on historyAgg', () => {
  const rec = (partial: Partial<ExamHistoryRecord>): ExamHistoryRecord =>
    ({
      id: 'r',
      timestamp: 1_700_000_000_000,
      examType: 'reading_only',
      overallBand: null,
      readingBand: 7.0,
      wordCount: 0,
      submissionType: 'manual',
      correctCount: 30,
      totalQuestions: 40,
      ...partial
    }) as ExamHistoryRecord;

  const history = [
    rec({ id: 'acad', format: 'Academic', timestamp: 1_700_000_000_000 }),
    rec({ id: 'gt', format: 'General Training', readingBand: 6.0, timestamp: 1_700_100_000_000 }),
    rec({ id: 'legacy', timestamp: 1_700_200_000_000 }) // no format stamp
  ];

  it('All includes everything', () => {
    assert.equal(aggregateExamHistory(history, { format: 'All' }).totalAttempts, 3);
    assert.equal(aggregateExamHistory(history).totalAttempts, 3);
  });

  it('Academic excludes explicit General Training; legacy reads as intended', () => {
    const agg = aggregateExamHistory(history, {
      format: 'Academic',
      intendedFormat: 'Academic'
    });
    assert.equal(agg.totalAttempts, 2);
    assert.deepEqual(
      agg.evaluatedRecords.map((e) => e.record.id).sort(),
      ['acad', 'legacy']
    );
  });

  it('General Training with GT intended includes legacy, excludes Academic', () => {
    const agg = aggregateExamHistory(history, {
      format: 'General Training',
      intendedFormat: 'General Training'
    });
    assert.equal(agg.totalAttempts, 2);
    assert.equal(agg.skills.reading.latest, 7.0); // legacy (newest) counts
    const gtOnly = aggregateExamHistory(history, {
      format: 'General Training',
      intendedFormat: 'Academic'
    });
    assert.equal(gtOnly.totalAttempts, 1);
    assert.equal(gtOnly.skills.reading.latest, 6.0);
  });
});
