import { ExamHistoryRecord, MistakeItem } from '../types';
import { DiagnosticResult, DiagnosticSkill } from '../services/diagnosticResultStore';
import { aggregateExamHistory, IeltsSkillKey, validateOptionalHalfBand } from './historyAggregation';
import { roundOfficialIELTSBand } from './scoringIntegrity';

export const SCORE_PREDICTOR_DISCLAIMER =
  'Diagnostic estimate — not an evaluated score, and not a guaranteed IELTS result.';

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
  /** Evidence points blended into estimatedBand (history + diagnostic). */
  evidenceCount: number;
  isWeakest: boolean;
  unresolvedMistakeCount: number;
  nextDrill: SkillDrillRecommendation;
}

export interface NormalizedDiagnosticBaseline {
  createdAt: number;
  targetBand: number;
  weakest: DiagnosticSkill;
  /** Null per skill = no valid evidence for that skill; never clamped into a band. */
  scores: Record<DiagnosticSkill, number | null> & { overall: number | null };
  /** Skills with a valid diagnostic score. */
  evidencedSkills: DiagnosticSkill[];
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

/**
 * Normalizes a stored diagnostic at read time. A skill only counts when its
 * stored score is a valid half-band; missing/invalid scores stay null
 * ("Not assessed") instead of being clamped into an invented band, and an
 * overall exists only when all four skills are evidenced.
 */
export function normalizeCompletedDiagnosticScores(
  diagnostic: DiagnosticResult | null | undefined
): NormalizedDiagnosticBaseline | null {
  if (!diagnostic || typeof diagnostic !== 'object' || !diagnostic.scores) {
    return null;
  }
  const scores: Record<DiagnosticSkill, number | null> = {
    listening: validateOptionalHalfBand(diagnostic.scores.listening, 0.5),
    reading: validateOptionalHalfBand(diagnostic.scores.reading, 0.5),
    writing: validateOptionalHalfBand(diagnostic.scores.writing, 1.0),
    // Untouched speaking sliders are not a self-rated baseline.
    speaking:
      diagnostic.speakingSelfRated === false
        ? null
        : validateOptionalHalfBand(diagnostic.scores.speaking, 1.0)
  };
  const evidencedSkills = (Object.keys(scores) as DiagnosticSkill[]).filter(
    (k) => scores[k] !== null
  );
  if (evidencedSkills.length === 0) return null;
  const overall =
    evidencedSkills.length === 4
      ? roundOfficialIELTSBand(
          ((scores.listening as number) +
            (scores.reading as number) +
            (scores.writing as number) +
            (scores.speaking as number)) /
            4
        )
      : null;
  const validWeakest: DiagnosticSkill =
    diagnostic.weakest && diagnostic.weakest in SKILL_DISPLAY_LABEL && scores[diagnostic.weakest] !== null
      ? diagnostic.weakest
      : [...evidencedSkills].sort(
          (a, b) => (scores[a] as number) - (scores[b] as number)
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
    scores: { ...scores, overall },
    evidencedSkills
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
  const { examHistory = [], diagnostic = null, targetBand, mistakes = [] } = params;
  const agg = aggregateExamHistory(examHistory);
  const normDiag = normalizeCompletedDiagnosticScores(diagnostic);
  const safeTarget =
    typeof targetBand === 'number' && Number.isFinite(targetBand)
      ? Math.max(4.0, Math.min(9.0, roundOfficialIELTSBand(targetBand)))
      : normDiag?.targetBand ?? 7.5;

  const hasDiagnostic = normDiag !== null;
  const hasFullMock = agg.overall.latest !== null;
  const completedFullMockCount = agg.completedFullMockCount;
  const diagTs = normDiag?.createdAt ?? 0;

  // ALL skill evidence is preserved and blended with recency weighting:
  // older evaluated records are never dropped because a newer diagnostic
  // (or a newer drill) exists, and a lone latest score never erases the
  // history behind it. Evaluated history outweighs the diagnostic
  // (self-rated/heuristic parts), and weight halves every 60 days
  // relative to that skill's newest evidence.
  const HALF_LIFE_MS = 60 * 24 * 60 * 60 * 1000;
  const DIAGNOSTIC_WEIGHT = 0.35;
  interface EvidencePoint {
    band: number;
    timestamp: number;
    source: 'full_mock' | 'evaluated' | 'diagnostic';
  }
  const skillKeys: IeltsSkillKey[] = ['listening', 'reading', 'writing', 'speaking'];
  const bandField: Record<IeltsSkillKey, 'listeningBand' | 'readingBand' | 'writingBand' | 'speakingBand'> = {
    listening: 'listeningBand',
    reading: 'readingBand',
    writing: 'writingBand',
    speaking: 'speakingBand'
  };
  const evidenceBySkill = new Map<DiagnosticSkill, EvidencePoint[]>();
  for (const skill of skillKeys) {
    const points: EvidencePoint[] = [];
    for (const ev of agg.evaluatedRecords) {
      const band = ev[bandField[skill]];
      if (band === null) continue;
      points.push({
        band,
        timestamp:
          typeof ev.record.timestamp === 'number' && Number.isFinite(ev.record.timestamp)
            ? ev.record.timestamp
            : 0,
        source: ev.isCompletedFullMock ? 'full_mock' : 'evaluated'
      });
    }
    if (normDiag && normDiag.scores[skill] !== null) {
      points.push({ band: normDiag.scores[skill] as number, timestamp: diagTs, source: 'diagnostic' });
    }
    evidenceBySkill.set(skill, points);
  }
  const hasAnyEvidence = skillKeys.some((skill) => (evidenceBySkill.get(skill) ?? []).length > 0);

  if (!hasAnyEvidence) {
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
  const entries: PredictedSkillEntry[] = [];
  const bandMap: Record<DiagnosticSkill, number> = {
    listening: 0,
    reading: 0,
    writing: 0,
    speaking: 0
  };

  for (const skill of skillKeys) {
    const points = evidenceBySkill.get(skill) ?? [];
    if (points.length === 0) continue; // not assessed — never invented
    const newestTs = Math.max(...points.map((pt) => pt.timestamp));
    let weightSum = 0;
    let weightedBand = 0;
    for (const pt of points) {
      const ageMs = Math.max(0, newestTs - pt.timestamp);
      const recency = Math.pow(0.5, ageMs / HALF_LIFE_MS);
      const weight = recency * (pt.source === 'diagnostic' ? DIAGNOSTIC_WEIGHT : 1);
      weightSum += weight;
      weightedBand += pt.band * weight;
    }
    const estimatedBand = roundOfficialIELTSBand(weightedBand / weightSum);
    const sources = new Set(points.map((pt) => pt.source));
    const diagLabel =
      skill === 'speaking'
        ? 'Diagnostic · self-rated'
        : skill === 'writing'
          ? 'Diagnostic · heuristic estimate'
          : '10-Min Diagnostic';
    let sourceLabel: string;
    if (points.length === 1) {
      sourceLabel =
        points[0].source === 'diagnostic'
          ? diagLabel
          : points[0].source === 'full_mock'
            ? 'Full Mock Test'
            : 'Evaluated Practice';
    } else if (sources.has('diagnostic') && (sources.has('full_mock') || sources.has('evaluated'))) {
      sourceLabel = `Weighted · ${points.length} results (evaluated + diagnostic)`;
    } else if (sources.has('full_mock') && sources.has('evaluated')) {
      sourceLabel = `Weighted · ${points.length} evaluated results`;
    } else if (sources.has('full_mock')) {
      sourceLabel = `Weighted · ${points.length} full mocks`;
    } else {
      sourceLabel = `Weighted · ${points.length} evaluated results`;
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
      evidenceCount: points.length,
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

  // Overall is the mean of the four blended skill estimates, and only
  // exists when all four skills are evidenced.
  const overallEstimate =
    entries.length === 4
      ? roundOfficialIELTSBand(
          (bandMap.listening + bandMap.reading + bandMap.writing + bandMap.speaking) / 4
        )
      : null;

  let basisLabel = 'Based on 10-Min Diagnostic';
  if (hasFullMock && hasDiagnostic) {
    basisLabel =
      completedFullMockCount > 1
        ? `Weighted after Full Mock #${completedFullMockCount} + diagnostic`
        : 'Weighted after Full Mock Test + diagnostic';
  } else if (hasFullMock) {
    basisLabel =
      completedFullMockCount > 1
        ? `Updated after Full Mock #${completedFullMockCount}`
        : 'Updated after Full Mock Test';
  } else if (hasDiagnostic && agg.evaluatedAnySkillCount > 0) {
    basisLabel = 'Diagnostic + Recent Mock Practice';
  } else if (!hasDiagnostic && agg.evaluatedAnySkillCount > 0) {
    basisLabel = 'Evaluated Practice';
  }

  return {
    status: 'ready',
    hasDiagnostic,
    hasFullMock,
    completedFullMockCount,
    basisLabel,
    overallEstimate,
    targetBand: safeTarget,
    gapToTarget: overallEstimate === null ? null : Number((safeTarget - overallEstimate).toFixed(1)),
    disclaimer: SCORE_PREDICTOR_DISCLAIMER,
    orderedSkills,
    weakestSkill: orderedSkills[0] ?? null
  };
}
