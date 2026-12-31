/**
 * Per-part Speaking aggregation + capture/question binding (pure module).
 *
 * Honesty rules enforced here, independent of any UI:
 * - An overall Speaking band exists ONLY when Parts 1, 2 and 3 were each
 *   assessed from recorded audio with all four criteria present AND with
 *   enough evidence depth: a single short turn in Part 1 or Part 3 is
 *   insufficient evidence for a complete assessment, however it scored.
 * - Anything else is a labelled partial/diagnostic result: overallBand is
 *   null and the missing parts are listed by number. A single part's band
 *   (e.g. the Part 2 long turn) is never promoted to an overall band.
 * - Local heuristic criterion numbers (Practice) are estimates, never
 *   examiner bands, and must be labelled as such wherever shown.
 * - A recording is bound to exactly one questionId at capture time. A
 *   capture whose questionId is missing, mismatched, or stale (started
 *   before the question was presented / for another session) is rejected
 *   and can never be assessed as that question's answer.
 */

export type SpeakingPartNumber = 1 | 2 | 3;

export const SPEAKING_PARTS: readonly SpeakingPartNumber[] = [1, 2, 3];

export type SpeakingEvidenceKind = 'recorded_audio' | 'transcript_only' | 'none';

export interface SpeakingCriterionBands {
  fluency: number | null;
  lexical: number | null;
  grammar: number | null;
  pronunciation: number | null;
}

export interface SpeakingTurnResult {
  part: SpeakingPartNumber;
  questionId: string;
  /** 'assessed' only when the evaluator returned all four criteria. */
  status: 'assessed' | 'partial' | 'unassessed' | 'unavailable';
  evidence: SpeakingEvidenceKind;
  criteria: SpeakingCriterionBands;
  /** Turn band as returned/computed; null unless fully assessed. */
  band: number | null;
  wordCount?: number;
}

export interface SpeakingPartResult {
  part: SpeakingPartNumber;
  status: 'assessed' | 'partial' | 'unassessed' | 'unavailable';
  evidence: SpeakingEvidenceKind;
  criteria: SpeakingCriterionBands;
  /** Mean of the part's assessed recorded-audio turns; null if none.
   *  Diagnostic only while evidenceSufficient is false. */
  partBand: number | null;
  assessedQuestionIds: string[];
  unassessedQuestionIds: string[];
  /** Distinct assessed recorded-audio turns / their total words. */
  assessedTurnCount: number;
  assessedWordCount: number;
  /** Minimum distinct turns + words this part needs (see constants). */
  requiredTurnCount: number;
  requiredWordCount: number;
  /** True only when turn + word depth both meet the minimum. */
  evidenceSufficient: boolean;
}

/**
 * Minimum evidence depth per part. Real IELTS Speaking: Part 1 is
 * several short answers, Part 2 one 1–2 minute long turn, Part 3
 * several extended answers. One assessed turn in Part 1/3 (or a
 * few-words Part 2) cannot support a complete band.
 */
export const SPEAKING_MIN_ASSESSED_TURNS: Record<SpeakingPartNumber, number> = {
  1: 3,
  2: 1,
  3: 3
};
export const SPEAKING_MIN_ASSESSED_WORDS: Record<SpeakingPartNumber, number> = {
  1: 60,
  2: 80,
  3: 90
};

export interface SpeakingAggregation {
  status: 'complete' | 'partial';
  /** Parts assessed but below minimum evidence depth (insufficient
   *  evidence — diagnostic only, blocks 'complete'). */
  insufficientParts: SpeakingPartNumber[];
  /** Non-null ONLY when status is 'complete'. */
  overallBand: number | null;
  /** Criterion means across assessed parts; diagnostic when partial. */
  criteria: SpeakingCriterionBands;
  parts: SpeakingPartResult[];
  assessedParts: SpeakingPartNumber[];
  missingParts: SpeakingPartNumber[];
  /**
   * Mean of assessed part bands for a partial result. Diagnostic only —
   * never an overall Speaking band. Null when no part was assessed, and
   * null when complete (overallBand carries the real figure then).
   */
  diagnosticIndex: number | null;
  label: string;
}

/** Mandatory label for local heuristic Practice criterion numbers. */
export const LOCAL_HEURISTIC_ESTIMATE_LABEL =
  'Local heuristic estimate — not an examiner band';

export function formatLocalHeuristicEstimate(band: number | null | undefined): string {
  if (typeof band !== 'number' || !Number.isFinite(band)) {
    return `${LOCAL_HEURISTIC_ESTIMATE_LABEL}: unassessed`;
  }
  return `${LOCAL_HEURISTIC_ESTIMATE_LABEL}: ${band.toFixed(1)}`;
}

/** IELTS rounding: .25 rounds up to the next half band, .75 to the next whole. */
export function roundSpeakingBand(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.max(0, Math.min(9, raw));
  const whole = Math.floor(clamped);
  const frac = clamped - whole;
  if (frac >= 0.75 - 1e-9) return Math.min(9, whole + 1);
  if (frac >= 0.25 - 1e-9) return whole + 0.5;
  return whole;
}

function isValidBand(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 1 &&
    value <= 9 &&
    Math.abs(value * 2 - Math.round(value * 2)) < 1e-6
  );
}

const CRITERION_KEYS = ['fluency', 'lexical', 'grammar', 'pronunciation'] as const;

function emptyCriteria(): SpeakingCriterionBands {
  return { fluency: null, lexical: null, grammar: null, pronunciation: null };
}

function hasAllCriteria(criteria: SpeakingCriterionBands): boolean {
  return CRITERION_KEYS.every((key) => isValidBand(criteria[key]));
}

/**
 * A turn counts toward its part only when it was assessed from its own
 * recorded audio with all four criteria (Pronunciation included).
 * Transcript-only turns can never carry a part to 'assessed'.
 */
function isCountableTurn(turn: SpeakingTurnResult): boolean {
  return (
    turn.status === 'assessed' &&
    turn.evidence === 'recorded_audio' &&
    Boolean(turn.questionId) &&
    hasAllCriteria(turn.criteria)
  );
}

function meanBand(values: number[]): number | null {
  if (values.length === 0) return null;
  return roundSpeakingBand(values.reduce((sum, v) => sum + v, 0) / values.length);
}

/**
 * Collapse one part's turn results into a per-part result. The part is
 * 'assessed' only when at least one turn was assessed from recorded
 * audio; criterion/part bands are means over those countable turns only.
 * Turns that were recorded but not assessed stay listed, not hidden.
 */
export function buildSpeakingPartResult(
  part: SpeakingPartNumber,
  turns: readonly SpeakingTurnResult[],
  expectedQuestionIds: readonly string[] = []
): SpeakingPartResult {
  const partTurns = turns.filter((turn) => turn.part === part);
  // Distinct questions only: re-assessing the same question replaces
  // its turn, it never counts as extra evidence depth.
  const countableByQuestion = new Map<string, SpeakingTurnResult>();
  for (const turn of partTurns.filter(isCountableTurn)) {
    countableByQuestion.set(turn.questionId, turn);
  }
  const countable = Array.from(countableByQuestion.values());
  const assessedWordCount = countable.reduce(
    (sum, turn) =>
      sum + (typeof turn.wordCount === 'number' && Number.isFinite(turn.wordCount) && turn.wordCount > 0
        ? Math.floor(turn.wordCount)
        : 0),
    0
  );
  const requiredTurnCount = SPEAKING_MIN_ASSESSED_TURNS[part];
  const requiredWordCount = SPEAKING_MIN_ASSESSED_WORDS[part];
  const evidenceSufficient =
    countable.length >= requiredTurnCount && assessedWordCount >= requiredWordCount;
  const assessedQuestionIds = countable.map((turn) => turn.questionId);
  const seen = new Set(partTurns.map((turn) => turn.questionId));
  const unassessedQuestionIds = [
    ...partTurns.filter((turn) => !isCountableTurn(turn)).map((turn) => turn.questionId),
    ...expectedQuestionIds.filter((id) => !seen.has(id))
  ];

  if (countable.length === 0) {
    const anyTranscriptOnly = partTurns.some(
      (turn) => turn.evidence === 'transcript_only' && turn.status !== 'unavailable'
    );
    const anyUnavailable = partTurns.some((turn) => turn.status === 'unavailable');
    return {
      part,
      status: anyTranscriptOnly ? 'partial' : anyUnavailable ? 'unavailable' : 'unassessed',
      evidence: anyTranscriptOnly ? 'transcript_only' : 'none',
      criteria: emptyCriteria(),
      partBand: null,
      assessedQuestionIds: [],
      unassessedQuestionIds,
      assessedTurnCount: 0,
      assessedWordCount: 0,
      requiredTurnCount,
      requiredWordCount,
      evidenceSufficient: false
    };
  }

  const criteria = emptyCriteria();
  for (const key of CRITERION_KEYS) {
    criteria[key] = meanBand(countable.map((turn) => turn.criteria[key] as number));
  }
  const turnBands = countable
    .map((turn) =>
      isValidBand(turn.band)
        ? turn.band
        : meanBand(CRITERION_KEYS.map((key) => turn.criteria[key] as number))
    )
    .filter((band): band is number => band !== null);

  return {
    part,
    status: 'assessed',
    evidence: 'recorded_audio',
    criteria,
    partBand: meanBand(turnBands),
    assessedQuestionIds,
    unassessedQuestionIds,
    assessedTurnCount: countable.length,
    assessedWordCount,
    requiredTurnCount,
    requiredWordCount,
    evidenceSufficient
  };
}

function isAssessedPart(result: SpeakingPartResult): boolean {
  return (
    result.status === 'assessed' &&
    result.evidence === 'recorded_audio' &&
    isValidBand(result.partBand) &&
    hasAllCriteria(result.criteria) &&
    // Depth gate, recomputed from the record itself so a hand-built or
    // legacy part result with one turn cannot claim completeness.
    result.evidenceSufficient === true &&
    new Set(result.assessedQuestionIds).size >= SPEAKING_MIN_ASSESSED_TURNS[result.part] &&
    (result.assessedWordCount ?? 0) >= SPEAKING_MIN_ASSESSED_WORDS[result.part]
  );
}

/**
 * Aggregate per-part results. Duplicate entries for a part: the last one
 * wins (a re-assessment replaces, never double-counts). Missing entries
 * are treated as unassessed parts, not silently dropped.
 */
export function aggregateSpeakingParts(
  partResults: readonly SpeakingPartResult[]
): SpeakingAggregation {
  const byPart = new Map<SpeakingPartNumber, SpeakingPartResult>();
  for (const result of partResults) {
    if (SPEAKING_PARTS.includes(result.part)) byPart.set(result.part, result);
  }
  const parts = SPEAKING_PARTS.map(
    (part) =>
      byPart.get(part) ?? {
        part,
        status: 'unassessed' as const,
        evidence: 'none' as const,
        criteria: emptyCriteria(),
        partBand: null,
        assessedQuestionIds: [],
        unassessedQuestionIds: [],
        assessedTurnCount: 0,
        assessedWordCount: 0,
        requiredTurnCount: SPEAKING_MIN_ASSESSED_TURNS[part],
        requiredWordCount: SPEAKING_MIN_ASSESSED_WORDS[part],
        evidenceSufficient: false
      }
  );

  const assessed = parts.filter(isAssessedPart);
  const assessedParts = assessed.map((result) => result.part);
  const missingParts = SPEAKING_PARTS.filter((part) => !assessedParts.includes(part));
  const insufficientParts = parts
    .filter(
      (result) =>
        result.status === 'assessed' &&
        result.evidence === 'recorded_audio' &&
        !isAssessedPart(result)
    )
    .map((result) => result.part);

  const criteria = emptyCriteria();
  for (const key of CRITERION_KEYS) {
    criteria[key] = meanBand(assessed.map((result) => result.criteria[key] as number));
  }

  if (missingParts.length === 0) {
    const overallBand = meanBand(
      CRITERION_KEYS.map((key) => criteria[key] as number)
    );
    return {
      status: 'complete',
      insufficientParts: [],
      overallBand,
      criteria,
      parts,
      assessedParts,
      missingParts,
      diagnosticIndex: null,
      label: `Overall Speaking Band ${overallBand?.toFixed(1)} (Parts 1, 2 and 3 assessed from recorded audio)`
    };
  }

  const diagnosticIndex = meanBand(
    assessed.map((result) => result.partBand as number)
  );
  const missingLabel = missingParts.map((part) => `Part ${part}`).join(', ');
  const insufficientLabel =
    insufficientParts.length > 0
      ? ` Insufficient evidence in ${insufficientParts
          .map((part) => `Part ${part}`)
          .join(', ')} (too few assessed turns/words for a complete assessment).`
      : '';
  return {
    status: 'partial',
    insufficientParts,
    overallBand: null,
    criteria,
    parts,
    assessedParts,
    missingParts,
    diagnosticIndex,
    label:
      assessedParts.length === 0
        ? `Partial / diagnostic only — no part fully assessed from recorded audio; missing ${missingLabel}.${insufficientLabel} No overall Speaking band.`
        : `Partial / diagnostic only — ${assessedParts
            .map((part) => `Part ${part}`)
            .join(', ')} assessed; missing ${missingLabel}.${insufficientLabel} No overall Speaking band.`
  };
}

/* ------------------------------------------------------------------ */
/* Capture ↔ question binding                                          */
/* ------------------------------------------------------------------ */

export interface SpeakingCaptureMetadata {
  questionId: string;
  part: SpeakingPartNumber;
  turnKey: string;
  sessionId: string;
  /** Epoch ms when recording started, for the bound question. */
  capturedAt: number;
  blobBytes: number;
  durationSec: number;
}

/** Deterministic question id for a test set / part / question index. */
export function speakingQuestionId(
  setId: string,
  part: SpeakingPartNumber,
  questionIdx: number
): string {
  return `${setId}:part${part}:q${questionIdx}`;
}

export type CaptureBindingRejection =
  | 'missing_question_id'
  | 'question_mismatch'
  | 'part_mismatch'
  | 'session_mismatch'
  | 'stale_capture'
  | 'no_audio';

export interface CaptureBindingVerdict {
  ok: boolean;
  reason: CaptureBindingRejection | null;
  message: string | null;
}

/**
 * Validate that a capture may be assessed as the answer to the expected
 * question. Rejects missing/mismatched questionIds, captures from another
 * part or session, captures that started before the question was
 * presented (stale — e.g. a previous question's recording), and captures
 * with no recorded audio.
 */
export function validateCaptureQuestionBinding(
  capture: SpeakingCaptureMetadata | null | undefined,
  expected: {
    questionId: string;
    part: SpeakingPartNumber;
    sessionId?: string;
    /** Epoch ms the question became current; earlier captures are stale. */
    questionPresentedAt?: number;
  }
): CaptureBindingVerdict {
  const reject = (
    reason: CaptureBindingRejection,
    message: string
  ): CaptureBindingVerdict => ({ ok: false, reason, message });

  if (!capture || !capture.questionId) {
    return reject(
      'missing_question_id',
      'Recording is not bound to a question and cannot be assessed.'
    );
  }
  if (capture.questionId !== expected.questionId) {
    return reject(
      'question_mismatch',
      `Recording belongs to ${capture.questionId}, not ${expected.questionId}; rejected.`
    );
  }
  if (capture.part !== expected.part) {
    return reject('part_mismatch', 'Recording belongs to a different Speaking part; rejected.');
  }
  if (expected.sessionId && capture.sessionId !== expected.sessionId) {
    return reject(
      'session_mismatch',
      'Recording is from a different session; rejected as stale.'
    );
  }
  if (
    typeof expected.questionPresentedAt === 'number' &&
    capture.capturedAt < expected.questionPresentedAt
  ) {
    return reject(
      'stale_capture',
      'Recording started before this question was presented; rejected as stale.'
    );
  }
  if (!(capture.blobBytes > 0) || !(capture.durationSec > 0)) {
    return reject('no_audio', 'Recording has no usable recorded audio; not assessed.');
  }
  return { ok: true, reason: null, message: null };
}
