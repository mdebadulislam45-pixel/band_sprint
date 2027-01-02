/**
 * Priority 2 (data) + Priority 3 (IELTS honesty) regressions, 2026-12-31:
 * per-record sync merge, Pomodoro union, vault dedupe, speaking depth,
 * analytics session counting, predictor evidence preservation, Daily
 * Sprint today counts, and artificial floor removal.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  createDefaultDailySprintProgress,
  deriveDailySprintTodayCounts,
  getTodayDateKey,
  mergeDailySprintProgress,
  recordPomodoroFocus,
  sanitizeDailySprintProgress
} from '../../utils/dailySprintProgressStore';
import { mergeStudyStatePayload, payloadsEqual } from '../../utils/studyStateMerge';
import {
  mergeMistakeItems,
  mistakeDedupeKey
} from '../../utils/vaultStorage';
import type { MistakeItem } from '../../types';
import {
  aggregateSpeakingParts,
  buildSpeakingPartResult,
  speakingQuestionId,
  type SpeakingTurnResult
} from '../../lib/speakingAggregation';
import {
  aggregateCandidateAnalyticsEvents,
  buildSafeHistoryFallbackEvents
} from '../../utils/historyAggregation';
import { computeDashboardScorePredictor } from '../../utils/scorePredictor';
import { rewriteText } from '../../services/rewriterEngine';

const today = getTodayDateKey();

function mistake(overrides: Partial<MistakeItem>): MistakeItem {
  return {
    id: 'm1',
    timestamp: 1000,
    module: 'reading',
    title: 'TFNG trap',
    prompt: 'Statement about rewilding projects.',
    questionType: 'True / False / Not Given',
    userAnswer: 'TRUE',
    correctAnswer: 'FALSE',
    explanation: 'x',
    mastered: false,
    repetition: 0,
    nextReviewAt: 1000,
    ...overrides
  };
}

test('Pomodoro merge unions sessions from both devices (no max undercount)', () => {
  const base = createDefaultDailySprintProgress();
  const deviceA = recordPomodoroFocus(base, { minutes: 25, earnedBlock: true, id: 'a1' });
  const deviceB = recordPomodoroFocus(
    recordPomodoroFocus(base, { minutes: 25, earnedBlock: true, id: 'b1' }),
    { minutes: 15, earnedBlock: false, id: 'b2' }
  );
  const merged = mergeDailySprintProgress(deviceA, deviceB);
  assert.equal(merged.pomodoroBlocksCompleted, 2);
  assert.equal(merged.pomodoroFocusMinutesLogged, 65);
  assert.equal(merged.pomodoroSessions?.length, 3);
  // Idempotent: merging the merged state with either device again is stable.
  const again = mergeDailySprintProgress(merged, deviceA);
  assert.equal(again.pomodoroBlocksCompleted, 2);
  assert.equal(again.pomodoroFocusMinutesLogged, 65);
});

test('Pomodoro legacy baseline is shared, not double-counted', () => {
  const legacy = {
    ...createDefaultDailySprintProgress(),
    pomodoroBlocksCompleted: 2,
    pomodoroFocusMinutesLogged: 50,
    pomodoroSessions: []
  };
  const a = recordPomodoroFocus(legacy, { minutes: 25, earnedBlock: true, id: 'a1' });
  const b = recordPomodoroFocus(legacy, { minutes: 25, earnedBlock: true, id: 'b1' });
  const merged = mergeDailySprintProgress(a, b);
  assert.equal(merged.pomodoroBlocksCompleted, 4); // 2 legacy + a1 + b1
  assert.equal(merged.pomodoroFocusMinutesLogged, 100);
});

test('recordPomodoroFocus with a repeated session id never double-counts', () => {
  const once = recordPomodoroFocus(createDefaultDailySprintProgress(), {
    minutes: 25,
    earnedBlock: true,
    id: 'same'
  });
  const twice = recordPomodoroFocus(once, { minutes: 25, earnedBlock: true, id: 'same' });
  assert.equal(twice.pomodoroBlocksCompleted, 1);
  assert.equal(twice.pomodoroFocusMinutesLogged, 25);
});

test('study-state merge: stale device cannot delete unseen records', () => {
  const cloud = {
    masteredVocabIds: ['v1', 'v2'],
    savedVocabIds: [],
    c1MasteredIds: [],
    masteredAtById: {},
    updatedAt: 2000
  };
  const staleDevice = {
    masteredVocabIds: ['v3'],
    savedVocabIds: ['s1'],
    c1MasteredIds: [],
    masteredAtById: {},
    updatedAt: 1000
  };
  const merged = mergeStudyStatePayload('vocabProgress', staleDevice, cloud) as {
    masteredVocabIds: string[];
    savedVocabIds: string[];
  };
  assert.deepEqual(new Set(merged.masteredVocabIds), new Set(['v1', 'v2', 'v3']));
  assert.deepEqual(merged.savedVocabIds, ['s1']);
});

test('study-state merge: scalar settings keep the newer timestamp', () => {
  const cloudSetup = { targetBand: 7.5, examDate: null, examMode: 'Academic', mockSetId: 'practice-16', scope: 'full', updatedAt: 5000 };
  const staleSetup = { ...cloudSetup, targetBand: 6.0, updatedAt: 1000 };
  assert.equal(
    (mergeStudyStatePayload('examSetup', staleSetup, cloudSetup) as { targetBand: number }).targetBand,
    7.5
  );
  const freshSetup = { ...cloudSetup, targetBand: 8.0, updatedAt: 9000 };
  assert.equal(
    (mergeStudyStatePayload('examSetup', freshSetup, cloudSetup) as { targetBand: number }).targetBand,
    8.0
  );
  const cloudDiag = { id: 'd2', createdAt: 5000 };
  const staleDiag = { id: 'd1', createdAt: 1000 };
  assert.equal(
    (mergeStudyStatePayload('diagnostic', staleDiag, cloudDiag) as { id: string }).id,
    'd2'
  );
  assert.ok(payloadsEqual({ a: 1, b: [2] }, { b: [2], a: 1 }));
});

test('vault dedupe: same title, different questions both survive', () => {
  const a = mistake({ id: 'a' });
  const b = mistake({
    id: 'b',
    prompt: 'A completely different statement about dams.',
    correctAnswer: 'NOT GIVEN'
  });
  assert.notEqual(mistakeDedupeKey(a), mistakeDedupeKey(b));
  assert.equal(mergeMistakeItems([a], [b]).length, 2);
});

test('vault dedupe: case/punctuation variants of one question merge, newer wins', () => {
  const older = mistake({ id: 'old', mastered: true, updatedAt: 1000 });
  const newer = mistake({
    id: 'new',
    title: 'tfng TRAP!!',
    prompt: 'statement about rewilding projects',
    correctAnswer: 'false.',
    mastered: false,
    updatedAt: 2000
  });
  assert.equal(mistakeDedupeKey(older), mistakeDedupeKey(newer));
  const merged = mergeMistakeItems([newer], [older]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'new');
  assert.equal(merged[0].mastered, false);
});

test('vault merge: stale cloud copy cannot revert a newer local edit', () => {
  const local = mistake({ id: 'x', mastered: true, repetition: 3, updatedAt: 9000 });
  const staleCloud = mistake({ id: 'x', mastered: false, repetition: 0, updatedAt: 1000 });
  const merged = mergeMistakeItems([local], [staleCloud]);
  assert.equal(merged[0].mastered, true);
  assert.equal(merged[0].repetition, 3);
});

function speakingTurn(
  part: 1 | 2 | 3,
  idx: number,
  band: number,
  wordCount: number
): SpeakingTurnResult {
  return {
    part,
    questionId: speakingQuestionId('set-x', part, idx),
    status: 'assessed',
    evidence: 'recorded_audio',
    criteria: { fluency: band, lexical: band, grammar: band, pronunciation: band },
    band,
    wordCount
  };
}

test('speaking: one turn per part is insufficient evidence, never complete', () => {
  const agg = aggregateSpeakingParts([
    buildSpeakingPartResult(1, [speakingTurn(1, 0, 7, 40)]),
    buildSpeakingPartResult(2, [speakingTurn(2, 0, 7, 140)]),
    buildSpeakingPartResult(3, [speakingTurn(3, 0, 7, 45)])
  ]);
  assert.equal(agg.status, 'partial');
  assert.equal(agg.overallBand, null);
  assert.deepEqual(agg.insufficientParts, [1, 3]);
  assert.match(agg.label, /Insufficient evidence/);
});

test('speaking: short Part 2 long turn is insufficient; full depth completes', () => {
  const shortP2 = aggregateSpeakingParts([
    buildSpeakingPartResult(1, [0, 1, 2].map((i) => speakingTurn(1, i, 7, 30))),
    buildSpeakingPartResult(2, [speakingTurn(2, 0, 7, 25)]),
    buildSpeakingPartResult(3, [0, 1, 2].map((i) => speakingTurn(3, i, 7, 40)))
  ]);
  assert.equal(shortP2.status, 'partial');
  assert.deepEqual(shortP2.insufficientParts, [2]);

  const full = aggregateSpeakingParts([
    buildSpeakingPartResult(1, [0, 1, 2].map((i) => speakingTurn(1, i, 7, 30))),
    buildSpeakingPartResult(2, [speakingTurn(2, 0, 7, 140)]),
    buildSpeakingPartResult(3, [0, 1, 2].map((i) => speakingTurn(3, i, 7, 40)))
  ]);
  assert.equal(full.status, 'complete');
  assert.equal(full.overallBand, 7);
});

test('speaking: re-assessing the same question is not extra depth', () => {
  const part = buildSpeakingPartResult(1, [
    speakingTurn(1, 0, 6, 30),
    speakingTurn(1, 0, 8, 30),
    speakingTurn(1, 0, 8, 30)
  ]);
  assert.equal(part.assessedTurnCount, 1);
  assert.equal(part.evidenceSufficient, false);
});

test('analytics: one full mock counts as one session, four module scores', () => {
  const history = [
    {
      id: 'mock1',
      timestamp: 1_700_000_000_000,
      examType: 'full_mock',
      overallBand: 6.5,
      listeningBand: 7,
      readingBand: 6.5,
      writingBand: 6,
      speakingBand: 6.5,
      correctCount: 30,
      totalQuestions: 40,
      wordCount: 430,
      writingTasksCompleted: 2,
      speakingPronunciationObservable: true,
      completedSkills: { listening: true, reading: true, writing: true, speaking: true }
    } as never
  ];
  const events = buildSafeHistoryFallbackEvents(history);
  assert.equal(events.length, 4);
  const view = aggregateCandidateAnalyticsEvents(events);
  assert.equal(view.totalRecorded, 1);
  assert.equal(view.totalEvents, 4);
  assert.equal(view.completedCount, 1);
  assert.equal(view.evaluatedCount, 1);
  assert.equal(view.scorePoints.length, 4);
  assert.equal(view.moduleAttemptCounts.listening, 1);
});

test('predictor: older evaluated evidence survives a newer diagnostic', () => {
  const pred = computeDashboardScorePredictor({
    diagnostic: {
      id: 'd1',
      createdAt: 1_700_100_000_000,
      targetBand: 7.5,
      examDate: '',
      dailyMinutes: 45,
      examType: 'Academic',
      scores: { listening: 5, reading: 5, writing: 0, speaking: 5, overall: 5 },
      correct: { listening: 2, reading: 2 },
      weakest: 'listening',
      writingWords: 0,
      speakingRecorded: false,
      speakingSelfRated: false
    } as never,
    examHistory: [
      {
        id: 'w1',
        timestamp: 1_700_000_000_000,
        examType: 'writing_only',
        overallBand: null,
        writingBand: 6.5,
        correctCount: 0,
        totalQuestions: 0,
        wordCount: 300,
        completedSkills: { writing: true }
      } as never
    ]
  });
  const writing = pred.orderedSkills.find((s) => s.skill === 'writing');
  assert.ok(writing, 'older evaluated Writing must not be dropped');
  assert.equal(writing.estimatedBand, 6.5);
  // Speaking diagnostic was not self-rated and has no history: absent.
  assert.equal(pred.orderedSkills.find((s) => s.skill === 'speaking'), undefined);
  assert.equal(pred.overallEstimate, null);
});

test('predictor: recency-weighted blend keeps history, latest weighs most', () => {
  const day = 24 * 60 * 60 * 1000;
  const t0 = 1_700_000_000_000;
  const reading = (id: string, ts: number, band: number) =>
    ({
      id,
      timestamp: ts,
      examType: 'reading_only',
      overallBand: null,
      readingBand: band,
      correctCount: 30,
      totalQuestions: 40,
      wordCount: 0,
      completedSkills: { reading: true }
    }) as never;
  const pred = computeDashboardScorePredictor({
    diagnostic: null,
    examHistory: [reading('r-old', t0, 5), reading('r-new', t0 + 120 * day, 7)]
  });
  assert.equal(pred.status, 'ready');
  const entry = pred.orderedSkills.find((s) => s.skill === 'reading');
  assert.ok(entry);
  assert.equal(entry.evidenceCount, 2);
  // Weighted toward the recent 7.0 but pulled below it by the older 5.0.
  assert.ok(entry.estimatedBand > 5 && entry.estimatedBand < 7);
  assert.equal(entry.estimatedBand, 6.5);
});

test('Daily Sprint today counts: no cross-category compensation, stale = empty', () => {
  const state = {
    ...createDefaultDailySprintProgress(),
    masteredTodayIds: ['v1'],
    masteredTodayDateKey: today,
    masteredVocabIds: ['v1'],
    masteredIdiomIds: Array.from({ length: 50 }, (_, i) => `i${i}`),
    masteredPhraseIds: [],
    masteredSpellingIds: [],
    masteredGrammarIds: []
  };
  const counts = deriveDailySprintTodayCounts(state, 30);
  assert.equal(counts.idioms, 10); // capped at quota, surplus compensates nothing
  assert.equal(counts.doneTotal, 11);
  assert.equal(counts.quotaTotal, 106); // 86 + default 10 synonyms + 10 sentence structures/day

  const stale = { ...state, dateKey: '2020-01-01', masteredTodayDateKey: '2020-01-01' };
  const staleCounts = deriveDailySprintTodayCounts(stale, 30);
  assert.equal(staleCounts.doneTotal, 0);
});

test('no artificial floors: low exam estimate stays low, missing band dropped', () => {
  const low = sanitizeDailySprintProgress({
    ...createDefaultDailySprintProgress(),
    lastExamSummary: {
      dateKey: today,
      completedAt: new Date().toISOString(),
      totalCorrect: 2,
      totalQuestions: 16,
      scorePct: 13,
      estimatedBand: 2.5
    }
  });
  assert.equal(low.lastExamSummary?.estimatedBand, 2.5);

  const missing = sanitizeDailySprintProgress({
    ...createDefaultDailySprintProgress(),
    lastExamSummary: {
      dateKey: today,
      completedAt: new Date().toISOString(),
      totalCorrect: 2,
      totalQuestions: 16,
      scorePct: 13
    }
  });
  assert.equal(missing.lastExamSummary, null);
});

test('rewriter estimate has no 4.5 floor', () => {
  const result = rewriteText('Cats sleep. Dogs run fast today now.');
  assert.ok(result.bandEstimate < 4.5, `expected <4.5, got ${result.bandEstimate}`);
});

test('sync wiring: transactional merge + revision, no whole-store setDoc push', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/firebaseSyncService.ts'),
    'utf8'
  );
  assert.match(src, /runTransaction\(db/);
  assert.match(src, /mergeStudyStatePayload\(kind, payload, existingPayload\)/);
  assert.match(src, /revision/);
  assert.match(src, /pushMergedIfCloudStale/);
  assert.match(src, /mergeMistakeItems\(local, remoteMistakes, tombstones\)/);
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rules, /'revision'/);
  assert.match(rules, /'pomodoroSessions'/);
  assert.match(rules, /'masteredTodayIds'/);
});
