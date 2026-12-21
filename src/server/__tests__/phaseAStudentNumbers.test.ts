import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveStreakDays,
  deriveSkillBands,
  deriveVaultCounts,
  deriveDueMistakes,
  deriveReadiness,
  READINESS_EMPTY_MESSAGE
} from '../../utils/studentNumbers';
import type { DiagnosticResult } from '../../services/diagnosticResultStore';
import type { MistakeItem } from '../../types';

const diagnostic: DiagnosticResult = {
  id: 'diag-1',
  createdAt: 1_700_000_000_000,
  targetBand: 7.5,
  examDate: '2027-01-24',
  dailyMinutes: 30,
  examType: 'Academic',
  scores: { listening: 6.0, reading: 6.5, writing: 6.5, speaking: 6.5, overall: 6.5 },
  correct: { listening: 24, reading: 26 },
  weakest: 'listening',
  writingWords: 210,
  speakingRecorded: true
};

function mistake(partial: Partial<MistakeItem>): MistakeItem {
  return {
    id: 'm1',
    timestamp: 1,
    module: 'listening',
    title: 'Trap',
    userAnswer: 'a',
    correctAnswer: 'b',
    explanation: 'why',
    ...partial
  } as MistakeItem;
}

describe('Phase A1 — one source of truth for student numbers', () => {
  it('streak is the larger of local and profile on every page (5 vs 0 audit case)', () => {
    assert.equal(deriveStreakDays(0, 5), 5);
    assert.equal(deriveStreakDays(5, 0), 5);
    assert.equal(deriveStreakDays(3, 3), 3);
    assert.equal(deriveStreakDays(null, undefined), 0);
    assert.equal(deriveStreakDays(-2, Number.NaN), 0);
  });

  it('diagnostic-only student gets the same four bands everywhere (not "Not assessed")', () => {
    const derived = deriveSkillBands({ examHistory: [], diagnostic, targetBand: 7.5 });
    assert.deepEqual(derived.skillBands, {
      listening: 6.0,
      reading: 6.5,
      writing: 6.5,
      speaking: 6.5
    });
    assert.equal(derived.overallBand, 6.5);
    assert.equal(derived.hasBaseline, true);
    assert.match(derived.basisLabel, /Diagnostic/);
  });

  it('no diagnostic and no mock means every skill is honestly unassessed', () => {
    const derived = deriveSkillBands({ examHistory: [], diagnostic: null, targetBand: 7.5 });
    assert.deepEqual(derived.skillBands, {
      listening: null,
      reading: null,
      writing: null,
      speaking: null
    });
    assert.equal(derived.overallBand, null);
    assert.equal(derived.hasBaseline, false);
  });

  it('vault due count uses one definition: unmastered and due time reached', () => {
    const now = 1_000_000;
    const mistakes = [
      mistake({ id: 'due', nextReviewAt: now - 1 }),
      mistake({ id: 'future', nextReviewAt: now + 86_400_000 }),
      mistake({ id: 'mastered-due', mastered: true, nextReviewAt: now - 1 }),
      mistake({ id: 'no-date' })
    ];
    const counts = deriveVaultCounts(mistakes, now);
    assert.equal(counts.total, 4);
    assert.equal(counts.unmastered, 3);
    assert.equal(counts.due, 2);
    assert.equal(counts.mastered, 1);
    assert.deepEqual(
      deriveDueMistakes(mistakes, now).map((m) => m.id),
      ['due', 'no-date']
    );
    assert.deepEqual(deriveVaultCounts(null, now), {
      total: 0,
      unmastered: 0,
      due: 0,
      mastered: 0
    });
  });

  it('readiness shows a percentage only with a baseline, always with its basis', () => {
    const ready = deriveReadiness({
      overallBand: 6.5,
      targetBand: 7.5,
      hasBaseline: true,
      basisLabel: 'Based on 10-Min Diagnostic'
    });
    assert.equal(ready.pct, 87);
    assert.equal(ready.basisLabel, 'Based on 10-Min Diagnostic');

    const noBaseline = deriveReadiness({
      overallBand: null,
      targetBand: 7.5,
      hasBaseline: false,
      basisLabel: 'Baseline Needed'
    });
    assert.equal(noBaseline.pct, null);
    assert.equal(noBaseline.emptyMessage, READINESS_EMPTY_MESSAGE);
  });
});
