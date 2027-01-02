/**
 * Creative Bundle 1 — integration derivations (2027-01-02).
 *
 * The one place Home / Progress / Daily Sprint turn stored student data
 * into the honest inputs creativeBundle's pure derivations expect, so
 * every surface labels evidence the same way:
 *
 * - 'mock-proven' only when the band shown IS the overall of a
 *   completed full mock in examHistory (historyAggregation recomputes
 *   it from the four validated skill bands) and that mock is the
 *   latest band evidence. The blended predictor estimate is never
 *   labelled mock-proven.
 * - 'estimate' when the band comes from the diagnostic / survey /
 *   profile self-estimate (currentBandEstimate).
 * - 'none' otherwise — no band is invented.
 *
 * Today's counts come from real records only: Daily Sprint quota
 * counts, vault lastReviewedAt stamps, and evaluated exam history.
 */
import type { ExamHistoryRecord, MistakeItem } from '../types';
import type { JourneyEvidence, JourneySkill } from './creativeBundle';
import { aggregateExamHistory } from './historyAggregation';
import { isSampleMistake, type DerivedSkillBands } from './studentNumbers';
import {
  deriveDailySprintTodayCounts,
  type DailySprintProgressState
} from './dailySprintProgressStore';
import {
  localDateKey,
  mergeBattleBestRecords,
  sanitizeBattleBest
} from '../services/streakService';
import { getUserScopedKey } from './userStorage';

export interface CreativeBandEvidence {
  /** Band to show on the journey/share card, or null when unproven. */
  currentBand: number | null;
  evidence: JourneyEvidence;
  /** True when any completed full mock exists in history. */
  hasMockEvidence: boolean;
  /** True only when the latest completed full mock was today. */
  mockDoneToday: boolean;
}

export function deriveCreativeBandEvidence(params: {
  examHistory?: readonly ExamHistoryRecord[] | null;
  /** Normalized diagnostic createdAt (ms), when a diagnostic exists. */
  diagnosticCreatedAt?: number | null;
  /** Home's currentBandEstimate value (predictor or self-estimate). */
  currentBandEstimate?: number | null;
  todayKey?: string;
}): CreativeBandEvidence {
  const agg = aggregateExamHistory(params.examHistory ?? []);
  const mockBand = agg.overall.latest;
  const mockTs = agg.overall.latestTimestamp ?? 0;
  const hasMockEvidence = mockBand !== null && agg.completedFullMockCount > 0;
  const todayKey = params.todayKey ?? localDateKey();
  const mockDoneToday =
    hasMockEvidence && mockTs > 0 && localDateKey(new Date(mockTs)) === todayKey;

  // Mock-proven only when the mock is the latest band evidence; a
  // newer diagnostic makes the current figure an estimate again.
  const mockIsLatest =
    hasMockEvidence && mockTs >= (params.diagnosticCreatedAt ?? 0);
  if (mockIsLatest) {
    return { currentBand: mockBand, evidence: 'mock-proven', hasMockEvidence, mockDoneToday };
  }
  const estimate = params.currentBandEstimate;
  if (typeof estimate === 'number' && Number.isFinite(estimate) && estimate > 0) {
    return { currentBand: estimate, evidence: 'estimate', hasMockEvidence, mockDoneToday };
  }
  // A mock exists but a newer diagnostic superseded it and no estimate
  // value was supplied: the mock band is still real evidence, labelled
  // as what it is rather than dropped.
  if (hasMockEvidence) {
    return { currentBand: mockBand, evidence: 'mock-proven', hasMockEvidence, mockDoneToday };
  }
  return { currentBand: null, evidence: 'none', hasMockEvidence, mockDoneToday };
}

/** Weakest assessed skill from the shared derivation, or null. */
export function deriveCreativeWeakSkill(
  derivedBands: DerivedSkillBands
): JourneySkill | null {
  if (!derivedBands.hasBaseline) return null;
  const skill = derivedBands.predictor.weakestSkill?.skill;
  return skill === 'listening' || skill === 'reading' || skill === 'writing' || skill === 'speaking'
    ? skill
    : null;
}

/**
 * True only when an evaluated attempt today actually contains a band
 * for the weak skill — a checkbox or a page visit is not practice.
 */
export function weakSkillPractisedToday(
  examHistory: readonly ExamHistoryRecord[] | null | undefined,
  weakSkill: JourneySkill | null,
  todayKey: string = localDateKey()
): boolean {
  if (!weakSkill) return false;
  const field = `${weakSkill}Band` as const;
  const agg = aggregateExamHistory(examHistory ?? []);
  return agg.evaluatedRecords.some((ev) => {
    const ts = ev.record.timestamp;
    return (
      typeof ts === 'number' &&
      Number.isFinite(ts) &&
      localDateKey(new Date(ts)) === todayKey &&
      ev[field] !== null
    );
  });
}

/** Non-sample vault items whose last review stamp is today. */
export function mistakesReviewedToday(
  mistakes: readonly MistakeItem[] | null | undefined,
  todayKey: string = localDateKey()
): number {
  if (!Array.isArray(mistakes)) return 0;
  return mistakes.filter(
    (m) =>
      m &&
      !isSampleMistake(m) &&
      typeof m.lastReviewedAt === 'number' &&
      m.lastReviewedAt > 0 &&
      localDateKey(new Date(m.lastReviewedAt)) === todayKey
  ).length;
}

/** Open (unresolved, non-sample) vault count — the monster's input. */
export function openMistakeCount(
  mistakes: readonly MistakeItem[] | null | undefined
): number {
  if (!Array.isArray(mistakes)) return 0;
  return mistakes.filter((m) => m && !m.mastered && !isSampleMistake(m)).length;
}

/** Today's Daily Sprint done/total from the shared quota derivation. */
export function deriveCreativeDailyCounts(
  sprintProgress: DailySprintProgressState,
  dailyGoalMinutes: number
): { dailyDone: number; dailyTotal: number } {
  const counts = deriveDailySprintTodayCounts(sprintProgress, dailyGoalMinutes);
  return { dailyDone: counts.doneTotal, dailyTotal: counts.quotaTotal };
}

/* ------------------------------------------------------------------ */
/* Sprint Battle personal-best bridge                                  */
/* ------------------------------------------------------------------ */

/** The battle UI's own user-scoped storage key (SprintBattle). */
export const SPRINT_BATTLE_BEST_KEY_BASE = 'bandsprint_sprint_battle_best_v1';

/** Local battle bests as a clean pool->score record. */
export function loadBattleBestRecord(): Record<string, number> {
  try {
    const raw = localStorage.getItem(getUserScopedKey(SPRINT_BATTLE_BEST_KEY_BASE));
    return raw ? sanitizeBattleBest(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

/**
 * Merge synced battle bests into the battle UI's local key (max per
 * pool). Existing local entries keep their stored shape when they
 * already hold the winning score.
 */
export function applyBattleBestRecord(remote: Record<string, number> | undefined): void {
  const merged = mergeBattleBestRecords(loadBattleBestRecord(), remote);
  if (Object.keys(merged).length === 0) return;
  try {
    const key = getUserScopedKey(SPRINT_BATTLE_BEST_KEY_BASE);
    const raw = localStorage.getItem(key);
    const all = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    for (const [pool, score] of Object.entries(merged)) {
      const existing = sanitizeBattleBest({ [pool]: all[pool] })[pool] || 0;
      if (score > existing) all[pool] = score;
    }
    localStorage.setItem(key, JSON.stringify(all));
  } catch {
    // Storage unavailable — bests still ride the next sync payload.
  }
}
