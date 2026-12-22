/**
 * Shared derivation for every student-facing number (Phase A1).
 *
 * Dashboard, Practice, Progress and Profile must all read streak, weekly XP,
 * per-skill bands, Mistake Vault due count and readiness from here — no page
 * computes its own version. Before this module the pages disagreed: Practice
 * showed the local streak only while Dashboard/Progress took the max with the
 * profile streak (5-day vs 0-day), and the Progress donut derived skill bands
 * from exam history only, ignoring the diagnostic the Dashboard used
 * ("Not assessed" next to real bands).
 *
 * This module only derives display numbers from existing stored data. It does
 * not change how scores are calculated and never writes storage.
 */
import type { ExamHistoryRecord, MistakeItem } from '../types';
import type { DiagnosticResult, DiagnosticSkill } from '../services/diagnosticResultStore';
import { getWeeklyXp, type StreakState } from '../services/streakService';
import { aggregateExamHistory } from './historyAggregation';
import {
  computeDashboardScorePredictor,
  normalizeCompletedDiagnosticScores,
  type ScorePredictorResult
} from './scorePredictor';

export const SKILL_KEYS: DiagnosticSkill[] = ['listening', 'reading', 'writing', 'speaking'];

function safeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/**
 * One streak number everywhere: the local streak store and the synced profile
 * can each hold part of the truth, so every page shows the larger of the two.
 */
export function deriveStreakDays(
  localCurrentStreak: number | null | undefined,
  profileStreakDays: number | null | undefined
): number {
  return Math.max(safeCount(localCurrentStreak), safeCount(profileStreakDays));
}

export function deriveWeeklyXp(streakState: StreakState): number {
  return getWeeklyXp(streakState);
}

export interface DerivedSkillBands {
  predictor: ScorePredictorResult;
  /** Same band (or null = "Not assessed") on every page. */
  skillBands: Record<DiagnosticSkill, number | null>;
  overallBand: number | null;
  /** Plain-words basis, e.g. "Based on 10-Min Diagnostic". */
  basisLabel: string;
  /** True when a diagnostic or a completed full mock exists. */
  hasBaseline: boolean;
  completedFullMockCount: number;
}

export function deriveSkillBands(params: {
  examHistory?: readonly ExamHistoryRecord[] | null;
  diagnostic?: DiagnosticResult | null;
  targetBand?: number;
  mistakes?: readonly MistakeItem[] | null;
}): DerivedSkillBands {
  const examHistory = params.examHistory ?? [];
  const diagnostic = params.diagnostic ?? null;
  const predictor = computeDashboardScorePredictor({
    examHistory,
    diagnostic,
    targetBand: params.targetBand,
    mistakes: params.mistakes ?? []
  });
  const agg = aggregateExamHistory(examHistory);
  const normDiagnostic = normalizeCompletedDiagnosticScores(diagnostic);

  const skillBands = {} as Record<DiagnosticSkill, number | null>;
  for (const skill of SKILL_KEYS) {
    const entry = predictor.orderedSkills.find((s) => s.skill === skill);
    skillBands[skill] = entry
      ? entry.estimatedBand
      : agg.skills[skill].latest ?? normDiagnostic?.scores[skill] ?? null;
  }

  const overallBand =
    predictor.status === 'ready'
      ? predictor.overallEstimate
      : agg.overall.latest ?? normDiagnostic?.scores.overall ?? null;

  return {
    predictor,
    skillBands,
    overallBand,
    basisLabel: predictor.basisLabel,
    hasBaseline: predictor.hasDiagnostic || predictor.hasFullMock,
    completedFullMockCount: predictor.completedFullMockCount
  };
}

export interface DerivedVaultCounts {
  total: number;
  unmastered: number;
  due: number;
  mastered: number;
}

/** Mistakes due for review right now — the one definition every page uses. */
export function deriveDueMistakes(
  mistakes: readonly MistakeItem[] | null | undefined,
  now: number = Date.now()
): MistakeItem[] {
  if (!Array.isArray(mistakes)) return [];
  return mistakes.filter((m) => m && !m.mastered && (m.nextReviewAt ?? 0) <= now);
}

export function deriveVaultCounts(
  mistakes: readonly MistakeItem[] | null | undefined,
  now: number = Date.now()
): DerivedVaultCounts {
  const list = Array.isArray(mistakes) ? mistakes.filter(Boolean) : [];
  const mastered = list.filter((m) => m.mastered).length;
  return {
    total: list.length,
    unmastered: list.length - mastered,
    due: deriveDueMistakes(list, now).length,
    mastered
  };
}

export interface DerivedReadiness {
  /** Null when there is no baseline — show emptyMessage instead of a %. */
  pct: number | null;
  basisLabel: string;
  emptyMessage: string;
}

export const READINESS_EMPTY_MESSAGE =
  'Complete a diagnostic or full mock to see your readiness';

/**
 * Readiness is overall band as a share of the target band, and it is only
 * shown when a diagnostic or full mock actually backs it — always with its
 * basis in plain words next to the number.
 */
export function deriveReadiness(params: {
  overallBand: number | null;
  targetBand: number;
  hasBaseline: boolean;
  basisLabel: string;
}): DerivedReadiness {
  const { overallBand, targetBand, hasBaseline, basisLabel } = params;
  if (!hasBaseline || overallBand === null || !(targetBand > 0)) {
    return { pct: null, basisLabel, emptyMessage: READINESS_EMPTY_MESSAGE };
  }
  return {
    pct: Math.min(100, Math.round((overallBand / targetBand) * 100)),
    basisLabel,
    emptyMessage: READINESS_EMPTY_MESSAGE
  };
}

/**
 * The one daily-minutes target every page shows: the learner's stored choice
 * (diagnostic first, then profile), never a per-page phase constant.
 */
export function deriveDailyMinutes(params: {
  diagnosticDailyMinutes?: number | null;
  profileDailyMinutes?: number | null;
  surveyDailyMinutes?: number | null;
}): number {
  for (const v of [
    params.diagnosticDailyMinutes,
    params.profileDailyMinutes,
    params.surveyDailyMinutes
  ]) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return Math.round(v);
  }
  return 30;
}
