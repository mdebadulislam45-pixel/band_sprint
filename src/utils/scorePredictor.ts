import { ExamHistoryRecord, MistakeItem } from '../types';
import { DiagnosticResult, DiagnosticSkill } from '../services/diagnosticResultStore';
import { aggregateExamHistory, IeltsSkillKey, validateOptionalHalfBand } from './historyAggregation';
import { roundOfficialIELTSBand } from './scoringIntegrity';

export const SCORE_PREDICTOR_DISCLAIMER =
  'Estimate only based on your recent test performance — not a guaranteed IELTS result.';

export interface SkillDrillRecommendation {
  label: string;
  route: string;
  durationLabel: string;
  focusReason: string;
}

export interface PredictedSkillEntry {
  skill: DiagnosticSkill;
  label: string;
  estimatedBand: number;
  targetBand: number;
  gapToTarget: number;
  sourceLabel: string;
  isWeakest: boolean;
  unresolvedMistakeCount: number;
  nextDrill: SkillDrillRecommendation;
}

export interface NormalizedDiagnosticBaseline {
  createdAt: number;
  targetBand: number;
  weakest: DiagnosticSkill;
  scores: Record<DiagnosticSkill, number> & { overall: number };
}

export interface ScorePredictorResult {
  status: 'ready' | 'awaiting_baseline';
  hasDiagnostic: boolean;
  hasFullMock: boolean;
  completedFullMockCount: number;
  basisLabel: string;
  overallEstimate: number | null;
  targetBand: number;
  gapToTarget: number | null;
  disclaimer: string;
  /** Always ordered with the weakest skill strictly at index 0 when status === 'ready' */
  orderedSkills: PredictedSkillEntry[];
  weakestSkill: PredictedSkillEntry | null;
}

const SKILL_DISPLAY_LABEL: Record<DiagnosticSkill, string> = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking'
};

const SKILL_TIE_PRIORITY: Record<DiagnosticSkill, number> = {
  writing: 0,
  speaking: 1,
  reading: 2,
  listening: 3
};

const RECOMMENDED_DRILLS: Record<DiagnosticSkill, SkillDrillRecommendation> = {
  listening: {
    label: 'Listening Audio & Caption Drill',
    route: '/practice/listening/practice',
    durationLabel: '12–15 min',
    focusReason: 'Replay Section 1–4 audio with live captions and distractor notes to recover lost marks.'
  },
  reading: {
    label: 'Guided Reading & TFNG Practice',
    route: '/practice/reading/practice',
    durationLabel: '15–20 min',
    focusReason: 'Practise split-screen passage scanning and True/False/Not Given logic without timer stress.'
  },
  writing: {
    label: 'Writing Task 1 & 2 Rubric Lab',
    route: '/practice/writing',
    durationLabel: '20–25 min',
    focusReason: 'Target Task Response, Coherence, Vocabulary & Grammar with instant band feedback.'
  },
  speaking: {
    label: 'Untimed Speaking Practice Interview',
    route: '/practice/speaking/practice',
    durationLabel: '10–15 min',
    focusReason: 'Practise Parts 1–3 aloud with pronunciation, fluency, and Band 8+ model comparisons.'
  }
};

function clampDiagnosticBand(raw: unknown, minBand: number = 1.0): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return minBand;
  }
  const clamped = Math.max(minBand, Math.min(9.0, raw));
  return roundOfficialIELTSBand(clamped);
}

/**
 * Normalizes a completed DiagnosticResult at read time so that every skill
 * and the overall baseline always resolve to valid IELTS half-bands (>= 1.0)
 * and never degrade to null / "Not assessed".
 */
export function normalizeCompletedDiagnosticScores(
  diagnostic: DiagnosticResult | null | undefined
): NormalizedDiagnosticBaseline | null {
  if (!diagnostic || typeof diagnostic !== 'object' || !diagnostic.scores) {
    return null;
  }

  const listening =
    validateOptionalHalfBand(diagnostic.scores.listening, 0.5) ??
    clampDiagnosticBand(diagnostic.scores.listening, 1.0);
  const reading =
    validateOptionalHalfBand(diagnostic.scores.reading, 0.5) ??
    clampDiagnosticBand(diagnostic.scores.reading, 1.0);
  const writing =
    validateOptionalHalfBand(diagnostic.scores.writing, 1.0) ??
    clampDiagnosticBand(diagnostic.scores.writing, 1.0);
  const speaking =
    validateOptionalHalfBand(diagnostic.scores.speaking, 1.0) ??
    clampDiagnosticBand(diagnostic.scores.speaking, 1.0);

  const computedOverall = roundOfficialIELTSBand((listening + reading + writing + speaking) / 4);
  const overall = Math.max(1.0, computedOverall);

  const validWeakest: DiagnosticSkill =
    diagnostic.weakest && diagnostic.weakest in SKILL_DISPLAY_LABEL
      ? diagnostic.weakest
      : (['listening', 'reading', 'writing', 'speaking'] as DiagnosticSkill[]).sort(
          (a, b) =>
            ({ listening, reading, writing, speaking }[a] -
            { listening, reading, writing, speaking }[b])
        )[0];

  const validTarget =
    typeof diagnostic.targetBand === 'number' && Number.isFinite(diagnostic.targetBand)
      ? Math.max(4.0, Math.min(9.0, roundOfficialIELTSBand(diagnostic.targetBand)))
      : 7.5;

  return {
    createdAt:
      typeof diagnostic.createdAt === 'number' && Number.isFinite(diagnostic.createdAt)
        ? diagnostic.createdAt
        : 0,
    targetBand: validTarget,
    weakest: validWeakest,
    scores: {
      listening,
      reading,
      writing,
      speaking,
      overall
    }
  };
}

function countMistakesBySkill(mistakes: readonly MistakeItem[] | null | undefined): Record<DiagnosticSkill, number> {
  const counts: Record<DiagnosticSkill, number> = {
    listening: 0,
    reading: 0,
    writing: 0,
    speaking: 0
  };
  if (!Array.isArray(mistakes)) return counts;
  for (const item of mistakes) {
    if (!item || item.mastered) continue;
    const mod = item.module;
    if (mod === 'listening' || mod === 'reading' || mod === 'writing' || mod === 'speaking') {
      const skill: DiagnosticSkill = mod;
      counts[skill] += 1;
    }
  }
  return counts;
}

export function computeDashboardScorePredictor(params: {
  examHistory?: readonly ExamHistoryRecord[] | null;
  diagnostic?: DiagnosticResult | null;
  targetBand?: number;
  mistakes?: readonly MistakeItem[] | null;
}): ScorePredictorResult {
  const { examHistory = [], diagnostic = null, targetBand = 7.5, mistakes = [] } = params;
  const agg = aggregateExamHistory(examHistory);
  const normDiag = normalizeCompletedDiagnosticScores(diagnostic);
  const safeTarget =
    typeof targetBand === 'number' && Number.isFinite(targetBand)
      ? Math.max(4.0, Math.min(9.0, roundOfficialIELTSBand(targetBand)))
      : normDiag?.targetBand ?? 7.5;

  const hasDiagnostic = normDiag !== null;
  const hasFullMock = agg.overall.latest !== null;
  const completedFullMockCount = agg.completedFullMockCount;

  if (!hasDiagnostic && !hasFullMock) {
    return {
      status: 'awaiting_baseline',
      hasDiagnostic: false,
      hasFullMock: false,
      completedFullMockCount: 0,
      basisLabel: 'Baseline Needed',
      overallEstimate: null,
      targetBand: safeTarget,
      gapToTarget: null,
      disclaimer: SCORE_PREDICTOR_DISCLAIMER,
      orderedSkills: [],
      weakestSkill: null
    };
  }

  const mistakeCounts = countMistakesBySkill(mistakes);
  const diagTs = normDiag?.createdAt ?? 0;
  const fullMockTs = agg.overall.latestTimestamp ?? 0;

  const skillKeys: IeltsSkillKey[] = ['listening', 'reading', 'writing', 'speaking'];
  const entries: PredictedSkillEntry[] = [];
  const bandMap: Record<DiagnosticSkill, number> = {
    listening: 0,
    reading: 0,
    writing: 0,
    speaking: 0
  };
  let anyPostFullMockSkillUpdate = false;

  for (const skill of skillKeys) {
    const hist = agg.skills[skill];
    const histTs = hist.latestTimestamp ?? 0;
    const useHistory = hist.latest !== null && (!hasDiagnostic || histTs >= diagTs);

    let estimatedBand: number;
    let sourceLabel: string;

    if (useHistory && hist.latest !== null) {
      estimatedBand = hist.latest;
      if (hasFullMock && histTs <= fullMockTs) {
        sourceLabel = 'Full Mock Test';
      } else if (hasFullMock && histTs > fullMockTs) {
        sourceLabel = 'Recent Mock Drill';
        anyPostFullMockSkillUpdate = true;
      } else {
        sourceLabel = 'Evaluated Practice';
      }
    } else if (normDiag) {
      estimatedBand = normDiag.scores[skill];
      sourceLabel = '10-Min Diagnostic';
    } else {
      // Unreachable given (!hasDiagnostic && !hasFullMock) guard, keep safe fallback
      estimatedBand = 5.0;
      sourceLabel = 'Full Mock Test';
    }

    bandMap[skill] = estimatedBand;
    const gapToTarget = Number((safeTarget - estimatedBand).toFixed(1));
    const baseDrill = RECOMMENDED_DRILLS[skill];
    const unresolvedCount = mistakeCounts[skill];

    entries.push({
      skill,
      label: SKILL_DISPLAY_LABEL[skill],
      estimatedBand,
      targetBand: safeTarget,
      gapToTarget,
      sourceLabel,
      isWeakest: false,
      unresolvedMistakeCount: unresolvedCount,
      nextDrill: {
        ...baseDrill,
        focusReason:
          unresolvedCount > 0
            ? `${unresolvedCount} unresolved ${SKILL_DISPLAY_LABEL[skill]} item${unresolvedCount === 1 ? '' : 's'} in your vault. ${baseDrill.focusReason}`
            : baseDrill.focusReason
      }
    });
  }

  // Sort strictly ascending by estimatedBand so the weakest skill is ALWAYS index 0
  entries.sort((a, b) => {
    if (a.estimatedBand !== b.estimatedBand) {
      return a.estimatedBand - b.estimatedBand;
    }
    if (normDiag) {
      if (a.skill === normDiag.weakest && b.skill !== normDiag.weakest) return -1;
      if (b.skill === normDiag.weakest && a.skill !== normDiag.weakest) return 1;
    }
    if (a.unresolvedMistakeCount !== b.unresolvedMistakeCount) {
      return b.unresolvedMistakeCount - a.unresolvedMistakeCount;
    }
    return SKILL_TIE_PRIORITY[a.skill] - SKILL_TIE_PRIORITY[b.skill];
  });

  const orderedSkills = entries.map((entry, idx) => ({
    ...entry,
    isWeakest: idx === 0
  }));

  let overallEstimate: number;
  if (hasFullMock && !anyPostFullMockSkillUpdate && (!hasDiagnostic || fullMockTs >= diagTs) && agg.overall.latest !== null) {
    overallEstimate = agg.overall.latest;
  } else {
    overallEstimate = roundOfficialIELTSBand(
      (bandMap.listening + bandMap.reading + bandMap.writing + bandMap.speaking) / 4
    );
  }

  let basisLabel = 'Based on 10-Min Diagnostic';
  if (hasFullMock && (!hasDiagnostic || fullMockTs >= diagTs)) {
    basisLabel =
      completedFullMockCount > 1
        ? `Updated after Full Mock #${completedFullMockCount}`
        : 'Updated after Full Mock Test';
  } else if (hasDiagnostic && agg.evaluatedAnySkillCount > 0) {
    basisLabel = 'Diagnostic + Recent Mock Practice';
  }

  return {
    status: 'ready',
    hasDiagnostic,
    hasFullMock,
    completedFullMockCount,
    basisLabel,
    overallEstimate,
    targetBand: safeTarget,
    gapToTarget: Number((safeTarget - overallEstimate).toFixed(1)),
    disclaimer: SCORE_PREDICTOR_DISCLAIMER,
    orderedSkills,
    weakestSkill: orderedSkills[0] ?? null
  };
}
