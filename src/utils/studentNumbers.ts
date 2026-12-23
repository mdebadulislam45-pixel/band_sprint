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
import { getWeeklyXp, localDateKey, type StreakState } from '../services/streakService';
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
 * One streak number everywhere, derived only from recorded study activity.
 * The synced profile streak is a legacy login counter (it incremented on
 * consecutive-day sign-ins with no study required), so it is never evidence
 * of a study streak and is deliberately ignored here. The stored value is
 * left untouched; only the display derivation changed.
 */
export function deriveStreakDays(
  localCurrentStreak: number | null | undefined,
  _profileStreakDays?: number | null | undefined
): number {
  return safeCount(localCurrentStreak);
}

export interface DerivedActivitySummary {
  /** Consecutive active days ending today (or yesterday if today is pending). */
  streakDays: number;
  activeToday: boolean;
  /** Explicitly logged study minutes today — never fabricated from XP. */
  todayMinutes: number;
  weeklyXp: number;
  /** Last 7 local dates, oldest first, with whether study was recorded. */
  last7Days: Array<{ dateKey: string; active: boolean; xp: number; minutes: number }>;
  activeDaysLast30: number;
  activeDateKeys: string[];
}

function shiftKey(baseKey: string, deltaDays: number): string {
  const d = new Date(`${baseKey}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return localDateKey(d);
}

/**
 * The one activity record every counter reads: streak-store XP/minutes/
 * missions plus evaluated exam history dates. Streak, weekly XP, today's
 * minutes, weekly dots and heatmap must all derive from this set so they
 * can never contradict each other (7-day streak beside 0 XP / empty dots).
 */
export function deriveActivitySummary(params: {
  streakState: StreakState;
  examHistory?: readonly ExamHistoryRecord[] | null;
  todayKey?: string;
}): DerivedActivitySummary {
  const { streakState } = params;
  const today = params.todayKey ?? localDateKey();
  const active = new Set<string>();
  const addDates = (rec: Record<string, unknown> | undefined, positive: (v: unknown) => boolean) => {
    if (!rec) return;
    for (const [key, value] of Object.entries(rec)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(key) && positive(value)) active.add(key);
    }
  };
  addDates(streakState.xpByDate, (v) => typeof v === 'number' && v > 0);
  addDates(streakState.minutesByDate, (v) => typeof v === 'number' && v > 0);
  addDates(streakState.completedMissionsByDate, (v) => Array.isArray(v) && v.length > 0);
  for (const rec of params.examHistory ?? []) {
    const ts = (rec as { timestamp?: unknown })?.timestamp;
    if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
      active.add(localDateKey(new Date(ts)));
    }
  }
  // A freeze/rescue can keep lastActiveDate current without XP; only count
  // it when it extends an otherwise evidenced run ending yesterday/today.
  let streakDays = 0;
  let cursor = active.has(today) ? today : shiftKey(today, -1);
  while (active.has(cursor)) {
    streakDays += 1;
    cursor = shiftKey(cursor, -1);
  }
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const dateKey = shiftKey(today, i - 6);
    return {
      dateKey,
      active: active.has(dateKey),
      xp: Math.max(0, streakState.xpByDate[dateKey] || 0),
      minutes: Math.max(0, streakState.minutesByDate[dateKey] || 0)
    };
  });
  const cutoff30 = shiftKey(today, -29);
  return {
    streakDays,
    activeToday: active.has(today),
    todayMinutes: Math.max(0, Math.round(streakState.minutesByDate[today] || 0)),
    weeklyXp: last7Days.reduce((sum, d) => sum + d.xp, 0),
    last7Days,
    activeDaysLast30: [...active].filter((k) => k >= cutoff30 && k <= today).length,
    activeDateKeys: [...active].sort()
  };
}

/** "1 card" / "2 cards" — one plural rule for every count label. */
export function plural(count: number, singular: string, pluralForm?: string): string {
  return `${count} ${count === 1 ? singular : pluralForm ?? `${singular}s`}`;
}

/** Honest next-review label derived from nextReviewAt, never the stale interval. */
export function deriveNextReviewLabel(
  mistakes: readonly MistakeItem[] | null | undefined,
  now: number = Date.now()
): string | null {
  const list = Array.isArray(mistakes) ? mistakes.filter((m) => m && !m.mastered) : [];
  if (list.length === 0) return null;
  const due = deriveDueMistakes(list, now);
  if (due.length > 0) return `${plural(due.length, 'card')} due now`;
  const nextAt = Math.min(...list.map((m) => m.nextReviewAt ?? Number.POSITIVE_INFINITY));
  if (!Number.isFinite(nextAt)) return 'Due now';
  const days = Math.ceil((nextAt - now) / 86_400_000);
  return days <= 1 ? 'Next review tomorrow' : `Next review in ${days} days`;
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
  /** Evaluated-history-only view (Analytics/Badges semantics), same derivation. */
  evaluated: {
    overallLatest: number | null;
    perSkillBest: Record<DiagnosticSkill, number | null>;
    evaluatedSkillCount: number;
  };
  /** Resolved once: diagnostic -> profile -> survey -> 7.5. */
  targetBand: number;
}

export function deriveSkillBands(params: {
  examHistory?: readonly ExamHistoryRecord[] | null;
  diagnostic?: DiagnosticResult | null;
  targetBand?: number;
  profileTargetBand?: number;
  surveyTargetBand?: number;
  mistakes?: readonly MistakeItem[] | null;
}): DerivedSkillBands {
  const examHistory = params.examHistory ?? [];
  const diagnostic = params.diagnostic ?? null;
  const resolvedTarget =
    params.targetBand ?? diagnostic?.targetBand ?? params.profileTargetBand ?? params.surveyTargetBand;
  const predictor = computeDashboardScorePredictor({
    examHistory,
    diagnostic,
    targetBand: resolvedTarget,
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
    completedFullMockCount: predictor.completedFullMockCount,
    evaluated: {
      overallLatest: agg.overall.latest,
      perSkillBest: {
        listening: agg.skills.listening.best,
        reading: agg.skills.reading.best,
        writing: agg.skills.writing.best,
        speaking: agg.skills.speaking.best
      },
      evaluatedSkillCount: agg.evaluatedAnySkillCount
    },
    targetBand: predictor.targetBand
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
