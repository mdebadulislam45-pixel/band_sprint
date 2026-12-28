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

export const DEFAULT_DAILY_MINUTES = 30;
/** THE default target when the learner never chose one. No surface may invent 8.0 (or any other) instead. */
export const DEFAULT_TARGET_BAND = 7.5;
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
  /** Resolved once: profile -> diagnostic -> survey -> 7.5 default. */
  targetBand: number;
  /** True when targetBand is the 7.5 default, not the learner's choice. */
  targetIsDefault: boolean;
  targetSource: 'diagnostic' | 'profile' | 'survey' | 'default';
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
  // First POSITIVE target wins (explicit override, then the signed-in
  // profile -> diagnostic -> survey). Profile is canonical: a stale
  // diagnostic/setup goal must not outrank the account goal shown in
  // the header/dashboard. A stored 0 means "no target set": passing it
  // through used to clamp the predictor target to Band 4.0 while Home
  // (which skipped 0 with ||) showed the survey/default goal.
  const targetCandidates: Array<[number | null | undefined, DerivedSkillBands['targetSource']]> = [
    [params.targetBand, 'profile'],
    [params.profileTargetBand, 'profile'],
    [diagnostic?.targetBand, 'diagnostic'],
    [params.surveyTargetBand, 'survey']
  ];
  const resolved = targetCandidates.find(
    ([v]) => typeof v === 'number' && Number.isFinite(v) && v > 0
  );
  const resolvedTarget = resolved?.[0];
  const predictor = computeDashboardScorePredictor({
    examHistory,
    diagnostic,
    targetBand: resolvedTarget,
    // Seeded sample mistakes are not the learner's errors; they must not
    // inflate the predictor's per-skill weakness counts.
    mistakes: (params.mistakes ?? []).filter((m) => m && !isSampleMistake(m))
  });
  const agg = aggregateExamHistory(examHistory);
  const normDiagnostic = normalizeCompletedDiagnosticScores(diagnostic);

  const skillBands = {} as Record<DiagnosticSkill, number | null>;
  for (const skill of SKILL_KEYS) {
    const entry = predictor.orderedSkills.find((s) => s.skill === skill);
    const raw = entry
      ? entry.estimatedBand
      : agg.skills[skill].latest ?? normDiagnostic?.scores[skill] ?? null;
    // Display contract (reaudit 6.1): a 0.0 skill band is shown as
    // "Not assessed" on every surface this feeds (Home, Progress,
    // Barnaby grounding) — never "Listening 0.0 · Latest evaluated"
    // beside other skills' "Not assessed". The stored record and the
    // aggregation layer keep the measured value untouched; only this
    // shared display derivation maps 0.0 to null.
    skillBands[skill] = raw !== null && raw > 0 ? raw : null;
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
        // Same 0.0 display contract as skillBands above.
        listening: agg.skills.listening.best || null,
        reading: agg.skills.reading.best || null,
        writing: agg.skills.writing.best || null,
        speaking: agg.skills.speaking.best || null
      },
      evaluatedSkillCount: agg.evaluatedAnySkillCount
    },
    targetBand: predictor.targetBand,
    targetIsDefault: resolved === undefined,
    targetSource: resolved?.[1] ?? 'default'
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
  return mistakes.filter((m) => m && !isSampleMistake(m) && !m.mastered && (m.nextReviewAt ?? 0) <= now);
}

export function deriveVaultCounts(
  mistakes: readonly MistakeItem[] | null | undefined,
  now: number = Date.now()
): DerivedVaultCounts {
  const list = (Array.isArray(mistakes) ? mistakes.filter(Boolean) : []).filter((m) => !isSampleMistake(m));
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
 * (signed-in profile first, then diagnostic/survey), never a per-page phase constant.
 */
export function deriveDailyMinutes(params: {
  diagnosticDailyMinutes?: number | null;
  profileDailyMinutes?: number | null;
  surveyDailyMinutes?: number | null;
}): number {
  for (const v of [
    params.profileDailyMinutes,
    params.diagnosticDailyMinutes,
    params.surveyDailyMinutes
  ]) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return Math.round(v);
  }
  return DEFAULT_DAILY_MINUTES;
}

/** Seeded/demo mistakes are samples: never counted as the learner's own. */
export function isSampleMistake(m: unknown): boolean {
  const x = m as { isSample?: unknown; sample?: unknown; sourceContext?: unknown; id?: unknown } | null;
  if (!x || typeof x !== 'object') return false;
  return x.isSample === true || x.sample === true ||
    (typeof x.sourceContext === 'string' && /sample|seeded demo/i.test(x.sourceContext)) ||
    (typeof x.id === 'string' && x.id.startsWith('sample_'));
}

/**
 * THE plan percentage, one formula everywhere: capped done / total across
 * the plan's parts, so 100% is always reachable by finishing the parts.
 * (The old today formula weighted an optional exam bonus, capping a
 * finished day at 80%.) Label always names the scope next to the number.
 */
export function derivePlanPercent(parts: Array<{ done: number; total: number }>): number {
  let done = 0; let total = 0;
  for (const part of parts) {
    const tot = Math.max(0, part.total || 0);
    total += tot;
    done += Math.min(tot, Math.max(0, part.done || 0));
  }
  return total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
}
export const TODAY_PLAN_PERCENT_LABEL = "of today's plan done";
export const PLAN_DAYS_PERCENT_LABEL = 'of plan days done';
/** Roadmap scope: tasks/milestones on the multi-day roadmap, not today. */
export const ROADMAP_TASKS_PERCENT_LABEL = 'of roadmap tasks done';
export const ROADMAP_MILESTONES_PERCENT_LABEL = 'of roadmap milestones done';
/** Overall scope: the whole study plan, not today and not the roadmap track. */
export const OVERALL_PLAN_PERCENT_LABEL = 'of overall plan days done';
export const SPRINT_PLAN_PERCENT_LABEL = 'of 14-day sprint plan days done';

/** Vocab mastered = union of deck-mastered and Daily-Sprint-mastered ids. */
export function deriveVocabMastered(deckIds: readonly string[] = [], dailyIds: readonly string[] = []) {
  const deck = new Set(deckIds.filter(Boolean));
  const daily = new Set(dailyIds.filter(Boolean));
  const union = new Set([...deck, ...daily]);
  return {
    total: union.size,
    deck: deck.size,
    daily: daily.size,
    label: `${union.size} vocab mastered (deck + Daily Sprint)`,
    deckLabel: `${deck.size} mastered in the vocab deck`,
    dailyLabel: `${daily.size} mastered in Daily Sprint`,
  };
}

/** Due counts have scopes; the label must say which queue is meant. */
export const DUE_LABELS = {
  vault: (n: number) => `${n} Mistake Vault ${n === 1 ? 'card' : 'cards'} due now`,
  dailyReview: (n: number) => `${n} Daily Sprint review ${n === 1 ? 'card' : 'cards'} due today`,
  spelling: (n: number) => `${n} spelling ${n === 1 ? 'word' : 'words'} due in this list`,
} as const;

/** Target resolution with provenance; default 7.5 is never presented as chosen. */
export function resolveTargetBand(params: {
  diagnostic?: number | null; profile?: number | null; survey?: number | null;
}): { band: number; isDefault: boolean; sourceLabel: string } {
  for (const [v, label] of [[params.profile, 'from your profile'], [params.diagnostic, 'from your diagnostic'], [params.survey, 'from your signup survey']] as const) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return { band: v, isDefault: false, sourceLabel: label };
  }
  return { band: DEFAULT_TARGET_BAND, isDefault: true, sourceLabel: 'default — set yours in Profile' };
}

export type ExamTrack = 'Academic' | 'General Training';

/**
 * THE track precedence: signed-in profile -> explicit selection ->
 * diagnostic -> survey/planner -> saved exam setup -> Academic default.
 * Explicit selection writes through to the profile (saveExamSetup), so
 * a stale localStorage/setup track can never outrank the account track
 * shown on Profile/dashboard (Gemini 7.3: GT Practice vs Academic home).
 */
export function deriveExamTrack(params: {
  selected?: string | null;
  profileFormat?: string | null;
  diagnosticFormat?: string | null;
  surveyTrack?: string | null;
  setupMode?: string | null;
}): ExamTrack {
  for (const v of [params.profileFormat, params.selected, params.diagnosticFormat, params.surveyTrack, params.setupMode]) {
    if (v === 'Academic' || v === 'General Training') return v;
  }
  return 'Academic';
}

/**
 * Weakest ASSESSED skill only. Null when nothing is assessed — callers
 * must show "Not assessed yet" / diagnostic CTA, never invent Writing/
 * Speaking/Reading as a default weakest. A self-reported survey focus
 * is a preference, not evidence, and is deliberately not accepted here.
 */
export function deriveWeakestSkill(
  skillBands: Partial<Record<DiagnosticSkill, number | null | undefined>>
): { skill: DiagnosticSkill; band: number } | null {
  let best: { skill: DiagnosticSkill; band: number } | null = null;
  for (const skill of SKILL_KEYS) {
    const band = skillBands[skill];
    if (typeof band === 'number' && Number.isFinite(band) && band > 0) {
      if (!best || band < best.band) best = { skill, band };
    }
  }
  return best;
}
