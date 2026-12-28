/**
 * Cross-device Daily Sprint Hub & Spaced-Repetition Review Queue store.
 * Kept lightweight (no Firebase imports) so pre-login chunks remain fast.
 */

import { getUserScopedKey } from './userStorage';

export type SprintQuotaTier = 'standard' | 'light';

/** THE daily counts. Pools, progress totals and every label derive
 * from here — previously totals (86/44) and labels (20/10/10/40,
 * "30-50 range") were hard-coded separately and disagreed (grammar
 * omitted from labels, spelling shown as a range). */
export const DAILY_QUOTA_COUNTS: Record<SprintQuotaTier, {
  vocabulary: number; idioms: number; phrases: number; spelling: number; grammar: number; total: number;
}> = {
  standard: { vocabulary: 20, idioms: 10, phrases: 10, spelling: 40, grammar: 6, total: 86 },
  light: { vocabulary: 10, idioms: 5, phrases: 5, spelling: 20, grammar: 4, total: 44 }
};
export function dailyQuotaLabel(tier: SprintQuotaTier): string {
  const c = DAILY_QUOTA_COUNTS[tier];
  return `${c.vocabulary}/${c.idioms}/${c.phrases}/${c.spelling}/${c.grammar}`;
}

/** Permanent mastered-vocab union cap — one value for load, rollover and merge.
 *  The old 50/500/50 split silently dropped mastered ids on reload/merge. */
export const MAX_DAILY_MASTERED_VOCAB_IDS = 1000;

export interface ReviewScheduleEntry {
  missCount: number;
  repetition: number;
  nextReviewDate: string; // YYYY-MM-DD
  lastMissedAt: string;   // ISO timestamp
}

export interface DailyMasteryExamCompactSummary {
  dateKey: string;
  completedAt: string;
  totalCorrect: number;
  totalQuestions: number;
  scorePct: number;
  estimatedBand: number;
}

export interface DailySprintProgressState {
  dateKey: string;
  quotaTier: SprintQuotaTier;
  pomodoroBlocksCompleted: number;
  pomodoroFocusMinutesLogged: number;
  /** Permanent mastered-vocab union across all days. Never a "today" count. */
  masteredVocabIds: string[];
  /** Vocab mastered on masteredTodayDateKey only (subset of masteredVocabIds).
   *  This — not the permanent union — is what "mastered today" counts read. */
  masteredTodayIds: string[];
  /** Local YYYY-MM-DD masteredTodayIds belong to; stale date => empty today set. */
  masteredTodayDateKey: string;
  masteredIdiomIds: string[];
  masteredPhraseIds: string[];
  masteredSpellingIds: string[];
  masteredGrammarIds: string[];
  reviewQueueIds: string[];
  reviewSchedule: Record<string, ReviewScheduleEntry>;
  lastExamSummary: DailyMasteryExamCompactSummary | null;
}

const getSprintKey = () => getUserScopedKey('bandsprint_bangla_pomodoro_sprint_v1');
export const DAILY_SPRINT_SAVED_EVENT = 'bandsprint_daily_sprint_saved';
export const DAILY_SPRINT_SYNCED_EVENT = 'bandsprint_daily_sprint_synced';

/** Local YYYY-MM-DD — the sprint day belongs to the learner's timezone
 *  (Asia/Dhaka), not UTC, so it rolls over at local midnight. */
export function getTodayDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Pre-migration keys were UTC dates; a stored key equal to today's UTC
 *  date is the same sitting day and must not roll over / be discarded. */
export function legacyUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function isTodayDateKey(dateKey: string | null | undefined): boolean {
  return dateKey === getTodayDateKey() || dateKey === legacyUtcDateKey();
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const base = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(base.getTime())) {
    return getTodayDateKey();
  }
  base.setDate(base.getDate() + days);
  return getTodayDateKey(base);
}

function sanitizeIdArray(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim().slice(0, 64);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
        if (out.length >= maxLen) break;
      }
    }
  }
  return out;
}

function sanitizeReviewSchedule(
  raw: unknown,
  allowedIds?: Set<string>
): Record<string, ReviewScheduleEntry> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, ReviewScheduleEntry> = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  for (const [key, val] of entries) {
    if (Object.keys(out).length >= 60) break;
    const cleanKey = String(key).trim().slice(0, 64);
    if (!cleanKey) continue;
    if (allowedIds && !allowedIds.has(cleanKey)) continue;
    if (!val || typeof val !== 'object') continue;
    const v = val as Partial<ReviewScheduleEntry>;
    const missCount =
      typeof v.missCount === 'number' && Number.isFinite(v.missCount) && v.missCount >= 1
        ? Math.min(100, Math.floor(v.missCount))
        : 1;
    const repetition =
      typeof v.repetition === 'number' && Number.isFinite(v.repetition) && v.repetition >= 0
        ? Math.min(20, Math.floor(v.repetition))
        : 0;
    const nextReviewDate =
      typeof v.nextReviewDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.nextReviewDate)
        ? v.nextReviewDate
        : getTodayDateKey();
    const lastMissedAt =
      typeof v.lastMissedAt === 'string' && v.lastMissedAt.length <= 64
        ? v.lastMissedAt
        : new Date().toISOString();
    out[cleanKey] = { missCount, repetition, nextReviewDate, lastMissedAt };
  }
  return out;
}

function sanitizeLastExamSummary(raw: unknown): DailyMasteryExamCompactSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DailyMasteryExamCompactSummary>;
  const dateKey =
    typeof r.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dateKey)
      ? r.dateKey
      : typeof r.completedAt === 'string' && !Number.isNaN(Date.parse(r.completedAt))
      ? getTodayDateKey(new Date(r.completedAt))
      : getTodayDateKey();
  const totalQuestions =
    typeof r.totalQuestions === 'number' && Number.isFinite(r.totalQuestions) && r.totalQuestions > 0
      ? Math.min(100, Math.floor(r.totalQuestions))
      : 16;
  const totalCorrect =
    typeof r.totalCorrect === 'number' && Number.isFinite(r.totalCorrect) && r.totalCorrect >= 0
      ? Math.min(totalQuestions, Math.floor(r.totalCorrect))
      : 0;
  const scorePct =
    typeof r.scorePct === 'number' && Number.isFinite(r.scorePct)
      ? Math.min(100, Math.max(0, Math.round(r.scorePct)))
      : Math.round((totalCorrect / totalQuestions) * 100);
  const estimatedBand =
    typeof r.estimatedBand === 'number' && Number.isFinite(r.estimatedBand)
      ? Math.min(9.0, Math.max(4.0, Math.round(r.estimatedBand * 2) / 2))
      : 6.5;
  const completedAt =
    typeof r.completedAt === 'string' && r.completedAt.length <= 64
      ? r.completedAt
      : new Date().toISOString();

  return {
    dateKey,
    completedAt,
    totalCorrect,
    totalQuestions,
    scorePct,
    estimatedBand
  };
}

export function createDefaultDailySprintProgress(
  quotaTier: SprintQuotaTier = 'standard'
): DailySprintProgressState {
  return {
    dateKey: getTodayDateKey(),
    quotaTier,
    pomodoroBlocksCompleted: 0,
    pomodoroFocusMinutesLogged: 0,
    masteredVocabIds: [],
    masteredTodayIds: [],
    masteredTodayDateKey: getTodayDateKey(),
    masteredIdiomIds: [],
    masteredPhraseIds: [],
    masteredSpellingIds: [],
    masteredGrammarIds: [],
    reviewQueueIds: [],
    reviewSchedule: {},
    lastExamSummary: null
  };
}

export function sanitizeDailySprintProgress(raw: unknown): DailySprintProgressState {
  const todayKey = getTodayDateKey();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<DailySprintProgressState>;
  const quotaTier: SprintQuotaTier = r.quotaTier === 'light' ? 'light' : 'standard';
  const storedDateKey =
    typeof r.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dateKey)
      ? r.dateKey
      : todayKey;

  const reviewQueueIds = sanitizeIdArray(r.reviewQueueIds, 60);
  const reviewSchedule = sanitizeReviewSchedule(r.reviewSchedule, new Set(reviewQueueIds));
  // Ensure every queued ID has a valid schedule entry
  for (const id of reviewQueueIds) {
    if (!reviewSchedule[id]) {
      reviewSchedule[id] = {
        missCount: 1,
        repetition: 0,
        nextReviewDate: todayKey,
        lastMissedAt: new Date().toISOString()
      };
    }
  }

  const rawExam = sanitizeLastExamSummary(r.lastExamSummary);
  // Migration-safe: a summary stamped with the legacy UTC key for today is
  // still today's; re-key it to the local date.
  const examForToday =
    rawExam && isTodayDateKey(rawExam.dateKey) ? { ...rawExam, dateKey: todayKey } : null;

  const masteredVocabIds = sanitizeIdArray(r.masteredVocabIds, MAX_DAILY_MASTERED_VOCAB_IDS);
  // Today set is dated: only ids stamped with today's key count as mastered
  // today. Legacy records have no stamp, so their permanent union cannot be
  // attributed to today — honest zero, permanent ids are still preserved.
  // Intersect with the permanent union so today can never exceed permanent.
  const permanentSet = new Set(masteredVocabIds);
  const masteredTodayIds = isTodayDateKey(r.masteredTodayDateKey)
    ? sanitizeIdArray(r.masteredTodayIds, MAX_DAILY_MASTERED_VOCAB_IDS).filter((id) =>
        permanentSet.has(id)
      )
    : [];

  // Daily counters roll over automatically on a new date while preserving quotaTier & Spaced-Repetition queue.
  // A stored legacy UTC key for today is the same day — keep, don't roll over.
  if (!isTodayDateKey(storedDateKey)) {
    return {
      ...createDefaultDailySprintProgress(quotaTier),
      // Mastered vocab is permanent learning, not a daily counter —
      // preserving it stops mastered 8 -> 0 at day rollover.
      masteredVocabIds,
      masteredTodayIds,
      masteredTodayDateKey: todayKey,
      reviewQueueIds,
      reviewSchedule,
      lastExamSummary: examForToday
    };
  }

  return {
    dateKey: todayKey,
    quotaTier,
    pomodoroBlocksCompleted:
      typeof r.pomodoroBlocksCompleted === 'number' &&
      Number.isFinite(r.pomodoroBlocksCompleted) &&
      r.pomodoroBlocksCompleted >= 0
        ? Math.min(500, Math.floor(r.pomodoroBlocksCompleted))
        : 0,
    pomodoroFocusMinutesLogged:
      typeof r.pomodoroFocusMinutesLogged === 'number' &&
      Number.isFinite(r.pomodoroFocusMinutesLogged) &&
      r.pomodoroFocusMinutesLogged >= 0
        ? Math.min(5000, Math.floor(r.pomodoroFocusMinutesLogged))
        : 0,
    masteredVocabIds,
    masteredTodayIds,
    masteredTodayDateKey: todayKey,
    masteredIdiomIds: sanitizeIdArray(r.masteredIdiomIds, 50),
    masteredPhraseIds: sanitizeIdArray(r.masteredPhraseIds, 50),
    masteredSpellingIds: sanitizeIdArray(r.masteredSpellingIds, 100),
    masteredGrammarIds: sanitizeIdArray(r.masteredGrammarIds, 50),
    reviewQueueIds,
    reviewSchedule,
    lastExamSummary: examForToday
  };
}

export function loadDailySprintProgress(): DailySprintProgressState {
  if (typeof localStorage === 'undefined') return createDefaultDailySprintProgress();
  try {
    const raw = localStorage.getItem(getSprintKey());
    if (!raw) return createDefaultDailySprintProgress();
    return sanitizeDailySprintProgress(JSON.parse(raw));
  } catch {
    return createDefaultDailySprintProgress();
  }
}

export function saveDailySprintProgress(
  state: DailySprintProgressState,
  options?: { skipCloud?: boolean }
): DailySprintProgressState {
  const clean = sanitizeDailySprintProgress(state);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(getSprintKey(), JSON.stringify(clean));
    } catch {
      // Storage full / private mode
    }
  }
  if (typeof window !== 'undefined') {
    if (!options?.skipCloud) {
      window.dispatchEvent(new CustomEvent(DAILY_SPRINT_SAVED_EVENT, { detail: clean }));
    }
    window.dispatchEvent(new CustomEvent(DAILY_SPRINT_SYNCED_EVENT, { detail: clean }));
  }
  return clean;
}

export function mergeDailySprintProgress(
  localRaw: DailySprintProgressState,
  remoteRaw: unknown
): DailySprintProgressState {
  const local = sanitizeDailySprintProgress(localRaw);
  const remote = sanitizeDailySprintProgress(remoteRaw);

  const unionIds = (a: string[], b: string[], maxLen: number) =>
    Array.from(new Set([...a, ...b])).slice(0, maxLen);

  // Merge spaced-repetition review queue & schedule across devices
  const mergedQueueIds = unionIds(remote.reviewQueueIds, local.reviewQueueIds, 60);
  const mergedSchedule: Record<string, ReviewScheduleEntry> = {};
  for (const id of mergedQueueIds) {
    const l = local.reviewSchedule[id];
    const r = remote.reviewSchedule[id];
    if (l && r) {
      const lTime = Date.parse(l.lastMissedAt) || 0;
      const rTime = Date.parse(r.lastMissedAt) || 0;
      const newer = lTime >= rTime ? l : r;
      mergedSchedule[id] = {
        missCount: Math.max(l.missCount, r.missCount),
        repetition: newer.repetition,
        nextReviewDate: newer.nextReviewDate,
        lastMissedAt: newer.lastMissedAt
      };
    } else if (l) {
      mergedSchedule[id] = l;
    } else if (r) {
      mergedSchedule[id] = r;
    }
  }

  let mergedExam = local.lastExamSummary;
  if (remote.lastExamSummary) {
    if (!mergedExam) {
      mergedExam = remote.lastExamSummary;
    } else {
      const localTs = Date.parse(mergedExam.completedAt) || 0;
      const remoteTs = Date.parse(remote.lastExamSummary.completedAt) || 0;
      if (remoteTs > localTs) {
        mergedExam = remote.lastExamSummary;
      }
    }
  }

  return sanitizeDailySprintProgress({
    dateKey: getTodayDateKey(),
    quotaTier: local.quotaTier === 'light' || remote.quotaTier === 'light'
      ? (local.pomodoroBlocksCompleted >= remote.pomodoroBlocksCompleted ? local.quotaTier : remote.quotaTier)
      : 'standard',
    pomodoroBlocksCompleted: Math.max(local.pomodoroBlocksCompleted, remote.pomodoroBlocksCompleted),
    pomodoroFocusMinutesLogged: Math.max(
      local.pomodoroFocusMinutesLogged,
      remote.pomodoroFocusMinutesLogged
    ),
    masteredVocabIds: unionIds(remote.masteredVocabIds, local.masteredVocabIds, MAX_DAILY_MASTERED_VOCAB_IDS),
    // Both sides were sanitized to today above, so unioning cannot resurrect
    // a previous day's mastered ids into today's count.
    masteredTodayIds: unionIds(remote.masteredTodayIds, local.masteredTodayIds, MAX_DAILY_MASTERED_VOCAB_IDS),
    masteredTodayDateKey: getTodayDateKey(),
    masteredIdiomIds: unionIds(remote.masteredIdiomIds, local.masteredIdiomIds, 50),
    masteredPhraseIds: unionIds(remote.masteredPhraseIds, local.masteredPhraseIds, 50),
    masteredSpellingIds: unionIds(remote.masteredSpellingIds, local.masteredSpellingIds, 100),
    masteredGrammarIds: unionIds(remote.masteredGrammarIds, local.masteredGrammarIds, 50),
    reviewQueueIds: mergedQueueIds,
    reviewSchedule: mergedSchedule,
    lastExamSummary: mergedExam
  });
}

/**
 * Toggles one vocab item's mastered state, keeping the permanent union and
 * the dated today set in sync: mastering adds to both (stamped today),
 * un-mastering removes from both.
 */
export function toggleMasteredVocab(
  state: DailySprintProgressState,
  id: string
): DailySprintProgressState {
  const clean = sanitizeDailySprintProgress(state);
  const exists = clean.masteredVocabIds.includes(id);
  return {
    ...clean,
    masteredVocabIds: exists
      ? clean.masteredVocabIds.filter((x) => x !== id)
      : [...clean.masteredVocabIds, id],
    masteredTodayIds: exists
      ? clean.masteredTodayIds.filter((x) => x !== id)
      : Array.from(new Set([...clean.masteredTodayIds, id])),
    masteredTodayDateKey: getTodayDateKey()
  };
}

/** Marks vocab items mastered today (bulk): adds to permanent + today sets. */
export function markVocabMasteredToday(
  state: DailySprintProgressState,
  ids: string[]
): DailySprintProgressState {
  const clean = sanitizeDailySprintProgress(state);
  return {
    ...clean,
    masteredVocabIds: Array.from(new Set([...clean.masteredVocabIds, ...ids])),
    masteredTodayIds: Array.from(new Set([...clean.masteredTodayIds, ...ids])),
    masteredTodayDateKey: getTodayDateKey()
  };
}

/**
 * Updates the Spaced-Repetition Review Queue whenever a Mastery Exam finishes.
 * - Missed items enter (or reset inside) the review queue due immediately/tomorrow.
 * - Previously queued items answered accurately advance repetition (+1) and graduate at >= 2.
 */
export function recordMasteryExamOutcome(
  missedQuestionIds: string[],
  correctQuestionIds: string[],
  summary: DailyMasteryExamCompactSummary
): DailySprintProgressState {
  const current = loadDailySprintProgress();
  const todayKey = getTodayDateKey();
  const nowIso = new Date().toISOString();

  const nextSchedule: Record<string, ReviewScheduleEntry> = { ...current.reviewSchedule };
  const nextQueueSet = new Set<string>(current.reviewQueueIds);

  for (const qId of missedQuestionIds) {
    const existing = nextSchedule[qId];
    nextQueueSet.add(qId);
    nextSchedule[qId] = {
      missCount: (existing?.missCount || 0) + 1,
      repetition: 0,
      nextReviewDate: todayKey,
      lastMissedAt: nowIso
    };
  }

  for (const qId of correctQuestionIds) {
    if (!nextQueueSet.has(qId)) continue;
    const existing = nextSchedule[qId];
    const nextRep = (existing?.repetition || 0) + 1;
    if (nextRep >= 2) {
      nextQueueSet.delete(qId);
      delete nextSchedule[qId];
    } else {
      nextSchedule[qId] = {
        missCount: existing?.missCount || 1,
        repetition: nextRep,
        nextReviewDate: addDaysToDateKey(todayKey, 2),
        lastMissedAt: existing?.lastMissedAt || nowIso
      };
    }
  }

  return saveDailySprintProgress({
    ...current,
    reviewQueueIds: Array.from(nextQueueSet).slice(0, 60),
    reviewSchedule: nextSchedule,
    lastExamSummary: summary
  });
}

/**
 * Marks a single item in the Spaced-Repetition Missed-Item Warm-Up Queue as reviewed.
 * - recalledCorrectly=true: advances interval (+2d -> graduate out of queue on 2nd pass, or immediate remove if graduateNow=true)
 * - recalledCorrectly=false: keeps due today with repetition reset to 0
 */
export function completeReviewQueueItem(
  questionId: string,
  recalledCorrectly: boolean,
  graduateNow = false
): DailySprintProgressState {
  const current = loadDailySprintProgress();
  const todayKey = getTodayDateKey();
  const nextSchedule: Record<string, ReviewScheduleEntry> = { ...current.reviewSchedule };
  const nextQueueSet = new Set<string>(current.reviewQueueIds);
  const existing = nextSchedule[questionId];

  if (recalledCorrectly) {
    const nextRep = (existing?.repetition || 0) + 1;
    if (graduateNow || nextRep >= 2) {
      nextQueueSet.delete(questionId);
      delete nextSchedule[questionId];
    } else {
      nextQueueSet.add(questionId);
      nextSchedule[questionId] = {
        missCount: existing?.missCount || 1,
        repetition: nextRep,
        nextReviewDate: addDaysToDateKey(todayKey, 2),
        lastMissedAt: existing?.lastMissedAt || new Date().toISOString()
      };
    }
  } else {
    nextQueueSet.add(questionId);
    nextSchedule[questionId] = {
      missCount: (existing?.missCount || 0) + 1,
      repetition: 0,
      nextReviewDate: todayKey,
      lastMissedAt: new Date().toISOString()
    };
  }

  return saveDailySprintProgress({
    ...current,
    reviewQueueIds: Array.from(nextQueueSet).slice(0, 60),
    reviewSchedule: nextSchedule
  });
}

export function isReviewItemDueToday(entry?: ReviewScheduleEntry): boolean {
  if (!entry) return true;
  return entry.nextReviewDate <= getTodayDateKey();
}

export const VAULT_QUEUE_PREFIX = 'vault_';

export function toVaultQueueId(mistakeId: string): string {
  return `${VAULT_QUEUE_PREFIX}${mistakeId}`.slice(0, 64);
}

export function isVaultQueueId(questionId: string): boolean {
  return questionId.startsWith(VAULT_QUEUE_PREFIX);
}

/**
 * Enqueues one or more Mistake Vault entries into the Daily Sprint Spaced-Repetition Queue.
 */
export function pushManyMistakesToDailySprint(mistakeIds: string[]): DailySprintProgressState {
  const cleanIds = mistakeIds
    .map((id) => (typeof id === 'string' ? id.trim() : ''))
    .filter(Boolean)
    .map(toVaultQueueId);

  if (cleanIds.length === 0) return loadDailySprintProgress();

  const current = loadDailySprintProgress();
  const todayKey = getTodayDateKey();
  const nowIso = new Date().toISOString();
  const nextSchedule: Record<string, ReviewScheduleEntry> = { ...current.reviewSchedule };
  const nextQueueSet = new Set<string>(current.reviewQueueIds);

  for (const qId of cleanIds) {
    const existing = nextSchedule[qId];
    nextQueueSet.add(qId);
    nextSchedule[qId] = {
      missCount: existing ? existing.missCount : 1,
      repetition: existing ? Math.min(existing.repetition, 1) : 0,
      nextReviewDate: todayKey,
      lastMissedAt: nowIso
    };
  }

  return saveDailySprintProgress({
    ...current,
    reviewQueueIds: Array.from(nextQueueSet).slice(0, 60),
    reviewSchedule: nextSchedule
  });
}

export function pushMistakeToDailySprint(mistakeId: string): DailySprintProgressState {
  return pushManyMistakesToDailySprint([mistakeId]);
}

export function removeVaultMistakeFromDailySprint(mistakeId: string): DailySprintProgressState {
  const qId = toVaultQueueId(mistakeId);
  const current = loadDailySprintProgress();
  if (!current.reviewQueueIds.includes(qId) && !current.reviewSchedule[qId]) {
    return current;
  }
  const nextQueue = current.reviewQueueIds.filter((id) => id !== qId);
  const nextSchedule = { ...current.reviewSchedule };
  delete nextSchedule[qId];
  return saveDailySprintProgress({
    ...current,
    reviewQueueIds: nextQueue,
    reviewSchedule: nextSchedule
  });
}

export function syncUnresolvedVaultToDailySprint(
  mistakes: Array<{ id: string; mastered: boolean; repetition?: number }>
): DailySprintProgressState {
  const current = loadDailySprintProgress();
  const todayKey = getTodayDateKey();
  const nowIso = new Date().toISOString();

  const unresolvedIds = new Set(
    mistakes.filter((m) => !m.mastered).map((m) => toVaultQueueId(m.id))
  );
  const masteredIds = new Set(
    mistakes.filter((m) => m.mastered).map((m) => toVaultQueueId(m.id))
  );

  let changed = false;
  const nextQueueSet = new Set<string>();
  const nextSchedule: Record<string, ReviewScheduleEntry> = {};

  for (const id of current.reviewQueueIds) {
    if (isVaultQueueId(id) && (masteredIds.has(id) || !unresolvedIds.has(id))) {
      changed = true;
      continue;
    }
    nextQueueSet.add(id);
    if (current.reviewSchedule[id]) {
      nextSchedule[id] = current.reviewSchedule[id];
    }
  }

  for (const qId of unresolvedIds) {
    if (!nextQueueSet.has(qId) && nextQueueSet.size < 60) {
      changed = true;
      nextQueueSet.add(qId);
      nextSchedule[qId] = {
        missCount: 1,
        repetition: 0,
        nextReviewDate: todayKey,
        lastMissedAt: nowIso
      };
    }
  }

  if (!changed) return current;

  return saveDailySprintProgress({
    ...current,
    reviewQueueIds: Array.from(nextQueueSet).slice(0, 60),
    reviewSchedule: nextSchedule
  });
}

