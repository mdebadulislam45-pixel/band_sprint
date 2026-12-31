/**
 * Speaking per-part aggregation + capture/question binding.
 * Overall band only when Parts 1+2+3 assessed from recorded audio;
 * otherwise labelled partial/diagnostic with missing parts listed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  LOCAL_HEURISTIC_ESTIMATE_LABEL,
  aggregateSpeakingParts,
  buildSpeakingPartResult,
  formatLocalHeuristicEstimate,
  speakingQuestionId,
  validateCaptureQuestionBinding,
  type SpeakingPartNumber,
  type SpeakingTurnResult
} from '../../lib/speakingAggregation';

function turn(
  part: SpeakingPartNumber,
  idx: number,
  band: number,
  overrides: Partial<SpeakingTurnResult> = {}
): SpeakingTurnResult {
  return {
    part,
    questionId: speakingQuestionId('set-x', part, idx),
    status: 'assessed',
    evidence: 'recorded_audio',
    criteria: { fluency: band, lexical: band, grammar: band, pronunciation: band },
    band,
    wordCount: 40,
    ...overrides
  };
}

function partResult(part: SpeakingPartNumber, band: number) {
  // Sufficient evidence depth: Part 1/3 need >=3 distinct assessed
  // turns, Part 2 one long turn (>=80 words).
  const turns =
    part === 2
      ? [turn(part, 0, band, { wordCount: 140 })]
      : [0, 1, 2].map((idx) => turn(part, idx, band, { wordCount: 45 }));
  return buildSpeakingPartResult(
    part,
    turns,
    turns.map((t) => t.questionId)
  );
}

test('complete Parts 1+2+3 from recorded audio yields an overall band', () => {
  const agg = aggregateSpeakingParts([partResult(1, 6.5), partResult(2, 7), partResult(3, 7.5)]);
  assert.equal(agg.status, 'complete');
  assert.equal(agg.overallBand, 7);
  assert.deepEqual(agg.missingParts, []);
  assert.deepEqual(agg.assessedParts, [1, 2, 3]);
  assert.equal(agg.diagnosticIndex, null);
  assert.match(agg.label, /Overall Speaking Band 7\.0/);
});

test('Part 2 only is partial/diagnostic, never an overall band', () => {
  const agg = aggregateSpeakingParts([partResult(2, 8)]);
  assert.equal(agg.status, 'partial');
  assert.equal(agg.overallBand, null);
  assert.deepEqual(agg.missingParts, [1, 3]);
  assert.equal(agg.diagnosticIndex, 8);
  assert.match(agg.label, /Partial \/ diagnostic only/);
  assert.match(agg.label, /missing Part 1, Part 3/);
  assert.match(agg.label, /No overall Speaking band/);
});

test('no assessed parts: overall and diagnostic index both null', () => {
  const agg = aggregateSpeakingParts([]);
  assert.equal(agg.status, 'partial');
  assert.equal(agg.overallBand, null);
  assert.equal(agg.diagnosticIndex, null);
  assert.deepEqual(agg.missingParts, [1, 2, 3]);
});

test('transcript-only part cannot complete the aggregation', () => {
  const transcriptOnly = buildSpeakingPartResult(3, [
    turn(3, 0, 7, {
      status: 'partial',
      evidence: 'transcript_only',
      criteria: { fluency: 7, lexical: 7, grammar: 7, pronunciation: null },
      band: null
    })
  ]);
  assert.equal(transcriptOnly.status, 'partial');
  assert.equal(transcriptOnly.partBand, null);
  const agg = aggregateSpeakingParts([partResult(1, 7), partResult(2, 7), transcriptOnly]);
  assert.equal(agg.status, 'partial');
  assert.equal(agg.overallBand, null);
  assert.deepEqual(agg.missingParts, [3]);
});

test('assessed claim without pronunciation or with invalid band is missing', () => {
  const noPronunciation = {
    ...partResult(1, 7),
    criteria: { fluency: 7, lexical: 7, grammar: 7, pronunciation: null }
  };
  const agg = aggregateSpeakingParts([noPronunciation, partResult(2, 7), partResult(3, 7)]);
  assert.equal(agg.status, 'partial');
  assert.deepEqual(agg.missingParts, [1]);
});

test('per-part result averages only countable recorded turns, lists the rest', () => {
  const result = buildSpeakingPartResult(
    1,
    [
      turn(1, 0, 6),
      turn(1, 1, 7),
      turn(1, 2, 9, { status: 'unavailable', evidence: 'none', band: null })
    ],
    [0, 1, 2, 3].map((i) => speakingQuestionId('set-x', 1, i))
  );
  assert.equal(result.status, 'assessed');
  assert.equal(result.partBand, 6.5);
  assert.equal(result.assessedQuestionIds.length, 2);
  // unavailable turn + never-recorded question both stay visible
  assert.deepEqual(result.unassessedQuestionIds, [
    speakingQuestionId('set-x', 1, 2),
    speakingQuestionId('set-x', 1, 3)
  ]);
});

test('duplicate part entries: last wins, never double-counted', () => {
  const agg = aggregateSpeakingParts([
    partResult(1, 5),
    partResult(1, 7),
    partResult(2, 7),
    partResult(3, 7)
  ]);
  assert.equal(agg.status, 'complete');
  assert.equal(agg.overallBand, 7);
});

test('capture binding accepts its own question, rejects mismatch/stale/unbound', () => {
  const capture = {
    questionId: speakingQuestionId('set-x', 1, 1),
    part: 1 as const,
    turnKey: 'part1-1',
    sessionId: 'session-a',
    capturedAt: 2000,
    blobBytes: 5000,
    durationSec: 20
  };
  const expected = {
    questionId: capture.questionId,
    part: 1 as const,
    sessionId: 'session-a',
    questionPresentedAt: 1000
  };
  assert.equal(validateCaptureQuestionBinding(capture, expected).ok, true);
  assert.equal(
    validateCaptureQuestionBinding(capture, { ...expected, questionId: speakingQuestionId('set-x', 1, 2) }).reason,
    'question_mismatch'
  );
  assert.equal(
    validateCaptureQuestionBinding({ ...capture, questionId: '' }, expected).reason,
    'missing_question_id'
  );
  assert.equal(validateCaptureQuestionBinding(null, expected).reason, 'missing_question_id');
  assert.equal(
    validateCaptureQuestionBinding(capture, { ...expected, sessionId: 'session-b' }).reason,
    'session_mismatch'
  );
  assert.equal(
    validateCaptureQuestionBinding(capture, { ...expected, questionPresentedAt: 3000 }).reason,
    'stale_capture'
  );
  assert.equal(
    validateCaptureQuestionBinding({ ...capture, blobBytes: 0 }, expected).reason,
    'no_audio'
  );
  assert.equal(
    validateCaptureQuestionBinding(capture, { ...expected, part: 3 }).reason,
    'part_mismatch'
  );
});

test('heuristic Practice numbers are labelled local estimates, not examiner bands', () => {
  assert.match(LOCAL_HEURISTIC_ESTIMATE_LABEL, /Local heuristic estimate/);
  assert.match(LOCAL_HEURISTIC_ESTIMATE_LABEL, /not an examiner band/);
  assert.equal(
    formatLocalHeuristicEstimate(6.5),
    'Local heuristic estimate — not an examiner band: 6.5'
  );
  assert.match(formatLocalHeuristicEstimate(null), /unassessed/);
});

test('suite wires aggregation, binding and heuristic label; no Part-2 overall', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/cdielts/CDIELTSSpeakingSuite.tsx'),
    'utf-8'
  );
  assert.ok(src.includes('aggregateSpeakingParts(partResults)'));
  assert.ok(src.includes('validateCaptureQuestionBinding('));
  assert.ok(src.includes('questionId: boundQuestionId'));
  assert.ok(src.includes('LOCAL_HEURISTIC_ESTIMATE_LABEL'));
  assert.ok(src.includes('data-testid="speaking-part-aggregation"'));
  assert.ok(!src.includes('`Overall Band ${evaluation.overallBand'), 'Part 2 band must not be labelled Overall');
  assert.ok(
    src.includes("aggregation?.status === 'complete'"),
    'persist/summary gated on complete aggregation'
  );
});
