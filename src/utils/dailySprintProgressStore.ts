/**
 * Cross-device Daily Sprint Hub & Spaced-Repetition Review Queue store.
 * Kept lightweight (no Firebase imports) so pre-login chunks remain fast.
 */

import { getUserScopedKey } from './userStorage';
import {
  anchoredRotationPosition,
  dayNumberFromDateKey,
  getDhakaDateKey,
  RotationAnchor
} from './dailySprintRotation';

export type SprintQuotaTier = 'standard' | 'light';

/** THE daily counts. Pools, progress totals and every label derive
 * from here — previously totals (86/44) and labels (20/10/10/40,
 * "30-50 range") were hard-coded separately and disagreed (grammar
 * omitted from labels, spelling shown as a range). */
export const DAILY_QUOTA_COUNTS: Record<SprintQuotaTier, {
  vocabulary: number; idioms: number; phrases: number; spelling: number; grammar: number; synonyms: number; sentenceStructures: number; total: number;
}> = {
  standard: { vocabulary: 20, idioms: 10, phrases: 10, spelling: 40, grammar: 6, synonyms: 10, sentenceStructures: 10, total: 106 },
  light: { vocabulary: 10, idioms: 5, phrases: 5, spelling: 20, grammar: 4, synonyms: 10, sentenceStructures: 10, total: 64 }
};
export const SYNONYM_DAILY_COUNT_CHOICES = [5, 10, 15, 20, 30] as const;
export type SynonymDailyCount = (typeof SYNONYM_DAILY_COUNT_CHOICES)[number];
export const DEFAULT_SYNONYM_DAILY_COUNT: SynonymDailyCount = 10;
/** Synonym bank size (asserted against SYNONYM_GROUP_COUNT in tests);
 *  kept here so this lightweight store never imports the bank itself. */
export const DAILY_SYNONYM_POOL_SIZE = 620;

export function sanitizeSynonymDailyCount(raw: unknown): SynonymDailyCount {
  return (SYNONYM_DAILY_COUNT_CHOICES as readonly number[]).includes(raw as number)
    ? (raw as SynonymDailyCount)
    : DEFAULT_SYNONYM_DAILY_COUNT;
}

export const SENTENCE_STRUCTURE_DAILY_COUNT_CHOICES = [5, 10, 15, 20, 30] as const;
export type SentenceStructureDailyCount = (typeof SENTENCE_STRUCTURE_DAILY_COUNT_CHOICES)[number];
export const DEFAULT_SENTENCE_STRUCTURE_DAILY_COUNT: SentenceStructureDailyCount = 10;
/** Sentence-structure bank size (asserted against SENTENCE_STRUCTURE_COUNT
 *  in tests); kept here so this lightweight store never imports the bank. */
export const DAILY_SENTENCE_STRUCTURE_POOL_SIZE = 440;

export function sanitizeSentenceStructureDailyCount(raw: unknown): SentenceStructureDailyCount {
  return (SENTENCE_STRUCTURE_DAILY_COUNT_CHOICES as readonly number[]).includes(raw as number)
    ? (raw as SentenceStructureDailyCount)
    : DEFAULT_SENTENCE_STRUCTURE_DAILY_COUNT;
}

/** Quota for a tier with the learner's chosen synonym + sentence-structure
 *  counts. The base totals above embed the default 10s; totals move with
 *  either choice. */
export function dailyQuotaCounts(
  tier: SprintQuotaTier,
  synonymDailyCount: unknown = DEFAULT_SYNONYM_DAILY_COUNT,
  sentenceStructureDailyCount: unknown = DEFAULT_SENTENCE_STRUCTURE_DAILY_COUNT
) {
  const base = DAILY_QUOTA_COUNTS[tier];
  const synonyms = sanitizeSynonymDailyCount(synonymDailyCount);
  const sentenceStructures = sanitizeSentenceStructureDailyCount(sentenceStructureDailyCount);
  return {
    ...base,
    synonyms,
    sentenceStructures,
    total: base.total - base.synonyms - base.sentenceStructures + synonyms + sentenceStructures
  };
}

export function dailyQuotaLabel(
  tier: SprintQuotaTier,
  synonymDailyCount: unknown = DEFAULT_SYNONYM_DAILY_COUNT,
  sentenceStructureDailyCount: unknown = DEFAULT_SENTENCE_STRUCTURE_DAILY_COUNT
): string {
  const c = dailyQuotaCounts(tier, synonymDailyCount, sentenceStructureDailyCount);
  return `${c.vocabulary}/${c.idioms}/${c.phrases}/${c.spelling}/${c.grammar}/${c.synonyms}/${c.sentenceStructures}`;
}

/** Legacy fixed-10/day stream position at the start of a Dhaka date. */
export function legacySynonymRotationAnchor(dateKey: string = getDhakaDateKey()): RotationAnchor {
  const cycleDays = DAILY_SYNONYM_POOL_SIZE / DEFAULT_SYNONYM_DAILY_COUNT;
  const dayNumber = dayNumberFromDateKey(dateKey);
  const cycle = Math.floor(dayNumber / cycleDays);
  return { dateKey, offset: (dayNumber - cycle * cycleDays) * DEFAULT_SYNONYM_DAILY_COUNT, cycle, legacyCycle: cycle };
}

/** Deterministic default sentence-structure stream position at the start
 *  of a Dhaka date (440 patterns / 10 a day = a 44-day cycle), so every
 *  device derives the same starting set before any count change syncs. */
export function legacySentenceStructureRotationAnchor(dateKey: string = getDhakaDateKey()): RotationAnchor {
  const cycleDays = DAILY_SENTENCE_STRUCTURE_POOL_SIZE / DEFAULT_SENTENCE_STRUCTURE_DAILY_COUNT;
  const dayNumber = dayNumberFromDateKey(dateKey);
  const cycle = Math.floor(dayNumber / cycleDays);
  return {
    dateKey,
    offset: (dayNumber - cycle * cycleDays) * DEFAULT_SENTENCE_STRUCTURE_DAILY_COUNT,
    cycle,
    legacyCycle: cycle
  };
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

/** One logged Pomodoro focus session. Sessions carry ids so cross-device
 *  merge can UNION them; bare counters merged with Math.max undercount
 *  whenever two devices each logged focus the other had not seen. */
export interface PomodoroSessionRecord {
  id: string;
  /** Local YYYY-MM-DD the focus was logged. */
  dateKey: string;
  minutes: number;
  /** True only when the session earned a full block (>=90% of preset). */
  earnedBlock: boolean;
  completedAt: number;
}

export interface DailySprintProgressState {
  dateKey: string;
  quotaTier: SprintQuotaTier;
  pomodoroBlocksCompleted: number;
  pomodoroFocusMinutesLogged: number;
  /** Today's Pomodoro sessions (union-merged by id). Absent on legacy
   *  records, whose counters merge as a shared baseline (see merge). */
  pomodoroSessions?: PomodoroSessionRecord[];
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
  /** Today's mastered synonym-group ids (chosen daily quota). */
  masteredSynonymIds: string[];
  /** Learner-chosen synonym groups per day (5/10/15/20/30, default 10). */
  synonymDailyCount: SynonymDailyCount;
  /** When the count was last changed (ms); newest wins on sync merge. */
  synonymDailyCountUpdatedAt: number;
  /** Anchored synonym stream position; see dailySprintRotation. */
  synonymRotationAnchorDateKey: string;
  synonymRotationAnchorOffset: number;
  synonymRotationAnchorCycle: number;
  synonymRotationLegacyCycle: number;
  /** Today's practised sentence-structure pattern ids (chosen daily quota). */
  masteredSentenceStructureIds: string[];
  /** Learner-chosen sentence structures per day (5/10/15/20/30, default 10). */
  sentenceStructureDailyCount: SentenceStructureDailyCount;
  /** When the count was last changed (ms); newest wins on sync merge. */
  sentenceStructureDailyCountUpdatedAt: number;
  /** Anchored sentence-structure stream position; see dailySprintRotation. */
  sentenceStructureRotationAnchorDateKey: string;
  sentenceStructureRotationAnchorOffset: number;
  sentenceStructureRotationAnchorCycle: number;
  sentenceStructureRotationLegacyCycle: number;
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
  // No artificial floor and no invented default: a stored low estimate
  // stays low, and a summary without a finite band is not evidence of a
  // band at all, so it is dropped rather than shown as Band 6.5.
  if (typeof r.estimatedBand !== 'number' || !Number.isFinite(r.estimatedBand)) {
    return null;
  }
  const estimatedBand = Math.min(9.0, Math.max(0, Math.round(r.estimatedBand * 2) / 2));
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

export const MAX_POMODORO_SESSIONS_PER_DAY = 200;

function sanitizePomodoroSessions(raw: unknown): PomodoroSessionRecord[] {
  if (!Array.isArray(raw)) return [];
  const todayKey = getTodayDateKey();
  const byId = new Map<string, PomodoroSessionRecord>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<PomodoroSessionRecord>;
    const id = typeof s.id === 'string' ? s.id.trim().slice(0, 96) : '';
    if (!id) continue;
    // Sessions belong to their logged day; a stale day's sessions must
    // never inflate today's counters after rollover.
    const dateKey =
      typeof s.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.dateKey) ? s.dateKey : '';
    if (!isTodayDateKey(dateKey)) continue;
    const minutes =
      typeof s.minutes === 'number' && Number.isFinite(s.minutes)
        ? Math.min(600, Math.max(0, Math.floor(s.minutes)))
        : 0;
    const completedAt =
      typeof s.completedAt === 'number' && Number.isFinite(s.completedAt) && s.completedAt > 0
        ? Math.floor(s.completedAt)
        : 0;
    const record: PomodoroSessionRecord = {
      id,
      dateKey: todayKey,
      minutes,
      earnedBlock: s.earnedBlock === true,
      completedAt
    };
    const existing = byId.get(id);
    // Same session seen twice: keep the fuller record, never double-count.
    if (!existing || record.minutes > existing.minutes || record.completedAt > existing.completedAt) {
      byId.set(id, record);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => a.completedAt - b.completedAt)
    .slice(-MAX_POMODORO_SESSIONS_PER_DAY);
}

/**
 * Counters for a state = legacy baseline + its own sessions. The baseline
 * is whatever the counter holds beyond the sessions we can identify
 * (pre-session records, or sessions pruned by the cap).
 */
function pomodoroBaseline(state: DailySprintProgressState): { blocks: number; minutes: number } {
  const sessions = state.pomodoroSessions ?? [];
  const sessionBlocks = sessions.filter((s) => s.earnedBlock).length;
  const sessionMinutes = sessions.reduce((sum, s) => sum + s.minutes, 0);
  return {
    blocks: Math.max(0, state.pomodoroBlocksCompleted - sessionBlocks),
    minutes: Math.max(0, state.pomodoroFocusMinutesLogged - sessionMinutes)
  };
}

export function createDefaultDailySprintProgress(
  quotaTier: SprintQuotaTier = 'standard'
): DailySprintProgressState {
  const anchor = legacySynonymRotationAnchor();
  const sentenceAnchor = legacySentenceStructureRotationAnchor();
  return {
    dateKey: getTodayDateKey(),
    quotaTier,
    pomodoroBlocksCompleted: 0,
    pomodoroFocusMinutesLogged: 0,
    pomodoroSessions: [],
    masteredVocabIds: [],
    masteredTodayIds: [],
    masteredTodayDateKey: getTodayDateKey(),
    masteredIdiomIds: [],
    masteredPhraseIds: [],
    masteredSpellingIds: [],
    masteredGrammarIds: [],
    masteredSynonymIds: [],
    synonymDailyCount: DEFAULT_SYNONYM_DAILY_COUNT,
    synonymDailyCountUpdatedAt: 0,
    synonymRotationAnchorDateKey: anchor.dateKey,
    synonymRotationAnchorOffset: anchor.offset,
    synonymRotationAnchorCycle: anchor.cycle,
    synonymRotationLegacyCycle: anchor.legacyCycle,
    masteredSentenceStructureIds: [],
    sentenceStructureDailyCount: DEFAULT_SENTENCE_STRUCTURE_DAILY_COUNT,
    sentenceStructureDailyCountUpdatedAt: 0,
    sentenceStructureRotationAnchorDateKey: sentenceAnchor.dateKey,
    sentenceStructureRotationAnchorOffset: sentenceAnchor.offset,
    sentenceStructureRotationAnchorCycle: sentenceAnchor.cycle,
    sentenceStructureRotationLegacyCycle: sentenceAnchor.legacyCycle,
    reviewQueueIds: [],
    reviewSchedule: {},
    lastExamSummary: null
  };
}

function sanitizeSynonymPreference(r: Partial<DailySprintProgressState>) {
  const legacy = legacySynonymRotationAnchor();
  const intOr = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.trunc(v))) : fallback;
  const anchorDateKey =
    typeof r.synonymRotationAnchorDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.synonymRotationAnchorDateKey)
      ? r.synonymRotationAnchorDateKey
      : legacy.dateKey;
  const hasAnchor = anchorDateKey === r.synonymRotationAnchorDateKey;
  return {
    synonymDailyCount: sanitizeSynonymDailyCount(r.synonymDailyCount),
    synonymDailyCountUpdatedAt: intOr(r.synonymDailyCountUpdatedAt, 0, 0, Number.MAX_SAFE_INTEGER),
    synonymRotationAnchorDateKey: anchorDateKey,
    synonymRotationAnchorOffset: hasAnchor ? intOr(r.synonymRotationAnchorOffset, legacy.offset, 0, DAILY_SYNONYM_POOL_SIZE - 1) : legacy.offset,
    synonymRotationAnchorCycle: hasAnchor ? intOr(r.synonymRotationAnchorCycle, legacy.cycle, -100000, 100000) : legacy.cycle,
    synonymRotationLegacyCycle: hasAnchor ? intOr(r.synonymRotationLegacyCycle, legacy.legacyCycle, -100000, 100000) : legacy.legacyCycle
  };
}

export function synonymRotationAnchorOf(state: DailySprintProgressState): RotationAnchor {
  const clean = sanitizeDailySprintProgress(state);
  return {
    dateKey: clean.synonymRotationAnchorDateKey,
    offset: clean.synonymRotationAnchorOffset,
    cycle: clean.synonymRotationAnchorCycle,
    legacyCycle: clean.synonymRotationLegacyCycle
  };
}

/**
 * Changes the daily synonym count. The anchor is re-based to the start
 * of today under the old count, so today's set resizes from the same
 * first item and the stream continues without repeats or skips.
 * Mastered ids are never dropped: if the new count is below what was
 * already practised today, today-counts cap at the new count and the
 * surplus ids simply stop counting (they count again if expanded).
 */
export function setSynonymDailyCount(
  state: DailySprintProgressState,
  count: unknown,
  now: number = Date.now()
): DailySprintProgressState {
  const clean = sanitizeDailySprintProgress(state);
  const next = sanitizeSynonymDailyCount(count);
  if (next === clean.synonymDailyCount) return clean;
  const todayKey = getDhakaDateKey();
  const start = anchoredRotationPosition(
    DAILY_SYNONYM_POOL_SIZE,
    clean.synonymDailyCount,
    synonymRotationAnchorOf(clean),
    todayKey
  );
  return {
    ...clean,
    synonymDailyCount: next,
    synonymDailyCountUpdatedAt: Math.max(now, clean.synonymDailyCountUpdatedAt + 1),
    synonymRotationAnchorDateKey: todayKey,
    synonymRotationAnchorOffset: start.offset,
    synonymRotationAnchorCycle: start.cycle
  };
}

function sanitizeSentenceStructurePreference(r: Partial<DailySprintProgressState>) {
  const legacy = legacySentenceStructureRotationAnchor();
  const intOr = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.trunc(v))) : fallback;
  const anchorDateKey =
    typeof r.sentenceStructureRotationAnchorDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.sentenceStructureRotationAnchorDateKey)
      ? r.sentenceStructureRotationAnchorDateKey
      : legacy.dateKey;
  const hasAnchor = anchorDateKey === r.sentenceStructureRotationAnchorDateKey;
  return {
    sentenceStructureDailyCount: sanitizeSentenceStructureDailyCount(r.sentenceStructureDailyCount),
    sentenceStructureDailyCountUpdatedAt: intOr(r.sentenceStructureDailyCountUpdatedAt, 0, 0, Number.MAX_SAFE_INTEGER),
    sentenceStructureRotationAnchorDateKey: anchorDateKey,
    sentenceStructureRotationAnchorOffset: hasAnchor ? intOr(r.sentenceStructureRotationAnchorOffset, legacy.offset, 0, DAILY_SENTENCE_STRUCTURE_POOL_SIZE - 1) : legacy.offset,
    sentenceStructureRotationAnchorCycle: hasAnchor ? intOr(r.sentenceStructureRotationAnchorCycle, legacy.cycle, -100000, 100000) : legacy.cycle,
    sentenceStructureRotationLegacyCycle: hasAnchor ? intOr(r.sentenceStructureRotationLegacyCycle, legacy.legacyCycle, -100000, 100000) : legacy.legacyCycle
  };
}

export function sentenceStructureRotationAnchorOf(state: DailySprintProgressState): RotationAnchor {
  const clean = sanitizeDailySprintProgress(state);
  return {
    dateKey: clean.sentenceStructureRotationAnchorDateKey,
    offset: clean.sentenceStructureRotationAnchorOffset,
    cycle: clean.sentenceStructureRotationAnchorCycle,
    legacyCycle: clean.sentenceStructureRotationLegacyCycle
  };
}

/**
 * Changes the daily sentence-structure count, mirroring synonyms: the
 * anchor re-bases to the start of today under the old count, so today's
 * set resizes from the same first pattern (expand adds the next unseen
 * patterns; shrink keeps a prefix) with no repeats or skips. Practised
 * ids are never dropped; today-counts cap at the new count.
 */
export function setSentenceStructureDailyCount(
  state: DailySprintProgressState,
  count: unknown,
  now: number = Date.now()
): DailySprintProgressState {
  const clean = sanitizeDailySprintProgress(state);
  const next = sanitizeSentenceStructureDailyCount(count);
  if (next === clean.sentenceStructureDailyCount) return clean;
  const todayKey = getDhakaDateKey();
  const start = anchoredRotationPosition(
    DAILY_SENTENCE_STRUCTURE_POOL_SIZE,
    clean.sentenceStructureDailyCount,
    sentenceStructureRotationAnchorOf(clean),
    todayKey
  );
  return {
    ...clean,
    sentenceStructureDailyCount: next,
    sentenceStructureDailyCountUpdatedAt: Math.max(now, clean.sentenceStructureDailyCountUpdatedAt + 1),
    sentenceStructureRotationAnchorDateKey: todayKey,
    sentenceStructureRotationAnchorOffset: start.offset,
    sentenceStructureRotationAnchorCycle: start.cycle
  };
}

export function sanitizeDailySprintProgress(raw: unknown): DailySprintProgressState {
  const todayKey = getTodayDateKey();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<DailySprintProgressState>;
  const quotaTier: SprintQuotaTier = r.quotaTier === 'light' ? 'light' : 'standard';
  const synonymPreference = sanitizeSynonymPreference(r);
  const sentenceStructurePreference = sanitizeSentenceStructurePreference(r);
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
      ...synonymPreference,
      ...sentenceStructurePreference,
      reviewQueueIds,
      reviewSchedule,
      lastExamSummary: examForToday
    };
  }

  const pomodoroSessions = sanitizePomodoroSessions(r.pomodoroSessions);
  const sessionBlocks = pomodoroSessions.filter((s) => s.earnedBlock).length;
  const sessionMinutes = pomodoroSessions.reduce((sum, s) => sum + s.minutes, 0);
  return {
    dateKey: todayKey,
    quotaTier,
    // Identified sessions are evidence: counters can never read below
    // what today's own session records prove.
    pomodoroBlocksCompleted: Math.min(
      500,
      Math.max(
        sessionBlocks,
        typeof r.pomodoroBlocksCompleted === 'number' &&
          Number.isFinite(r.pomodoroBlocksCompleted) &&
          r.pomodoroBlocksCompleted >= 0
          ? Math.floor(r.pomodoroBlocksCompleted)
          : 0
      )
    ),
    pomodoroFocusMinutesLogged: Math.min(
      5000,
      Math.max(
        sessionMinutes,
        typeof r.pomodoroFocusMinutesLogged === 'number' &&
          Number.isFinite(r.pomodoroFocusMinutesLogged) &&
          r.pomodoroFocusMinutesLogged >= 0
          ? Math.floor(r.pomodoroFocusMinutesLogged)
          : 0
      )
    ),
    pomodoroSessions,
    masteredVocabIds,
    masteredTodayIds,
    masteredTodayDateKey: todayKey,
    masteredIdiomIds: sanitizeIdArray(r.masteredIdiomIds, 50),
    masteredPhraseIds: sanitizeIdArray(r.masteredPhraseIds, 50),
    masteredSpellingIds: sanitizeIdArray(r.masteredSpellingIds, 100),
    masteredGrammarIds: sanitizeIdArray(r.masteredGrammarIds, 50),
    masteredSynonymIds: sanitizeIdArray(r.masteredSynonymIds, 100),
    masteredSentenceStructureIds: sanitizeIdArray(r.masteredSentenceStructureIds, 100),
    ...synonymPreference,
    ...sentenceStructurePreference,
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

  // Pomodoro: UNION sessions by id so focus logged on either device
  // survives. Legacy counter excess (work logged before session ids
  // existed) is a shared baseline both devices may hold copies of, so
  // it merges by max — summing it would double-count the same work,
  // while max-ing the whole counters (the old merge) dropped every
  // session the other device had not yet seen.
  const pomodoroSessions = sanitizePomodoroSessions([
    ...(remote.pomodoroSessions ?? []),
    ...(local.pomodoroSessions ?? [])
  ]);
  const localBaseline = pomodoroBaseline(local);
  const remoteBaseline = pomodoroBaseline(remote);
  const mergedBlocks =
    Math.max(localBaseline.blocks, remoteBaseline.blocks) +
    pomodoroSessions.filter((s) => s.earnedBlock).length;
  const mergedMinutes =
    Math.max(localBaseline.minutes, remoteBaseline.minutes) +
    pomodoroSessions.reduce((sum, s) => sum + s.minutes, 0);

  return sanitizeDailySprintProgress({
    dateKey: getTodayDateKey(),
    quotaTier: local.quotaTier === 'light' || remote.quotaTier === 'light'
      ? (local.pomodoroBlocksCompleted >= remote.pomodoroBlocksCompleted ? local.quotaTier : remote.quotaTier)
      : 'standard',
    pomodoroBlocksCompleted: mergedBlocks,
    pomodoroFocusMinutesLogged: mergedMinutes,
    pomodoroSessions,
    masteredVocabIds: unionIds(remote.masteredVocabIds, local.masteredVocabIds, MAX_DAILY_MASTERED_VOCAB_IDS),
    // Both sides were sanitized to today above, so unioning cannot resurrect
    // a previous day's mastered ids into today's count.
    masteredTodayIds: unionIds(remote.masteredTodayIds, local.masteredTodayIds, MAX_DAILY_MASTERED_VOCAB_IDS),
    masteredTodayDateKey: getTodayDateKey(),
    masteredIdiomIds: unionIds(remote.masteredIdiomIds, local.masteredIdiomIds, 50),
    masteredPhraseIds: unionIds(remote.masteredPhraseIds, local.masteredPhraseIds, 50),
    masteredSpellingIds: unionIds(remote.masteredSpellingIds, local.masteredSpellingIds, 100),
    masteredGrammarIds: unionIds(remote.masteredGrammarIds, local.masteredGrammarIds, 50),
    masteredSynonymIds: unionIds(remote.masteredSynonymIds ?? [], local.masteredSynonymIds ?? [], 100),
    masteredSentenceStructureIds: unionIds(remote.masteredSentenceStructureIds ?? [], local.masteredSentenceStructureIds ?? [], 100),
    // Count + anchor move as one bundle; the newest change wins so a
    // stale device cannot resurrect an old count or stream position.
    ...(remote.synonymDailyCountUpdatedAt > local.synonymDailyCountUpdatedAt
      ? {
          synonymDailyCount: remote.synonymDailyCount,
          synonymDailyCountUpdatedAt: remote.synonymDailyCountUpdatedAt,
          synonymRotationAnchorDateKey: remote.synonymRotationAnchorDateKey,
          synonymRotationAnchorOffset: remote.synonymRotationAnchorOffset,
          synonymRotationAnchorCycle: remote.synonymRotationAnchorCycle,
          synonymRotationLegacyCycle: remote.synonymRotationLegacyCycle
        }
      : {
          synonymDailyCount: local.synonymDailyCount,
          synonymDailyCountUpdatedAt: local.synonymDailyCountUpdatedAt,
          synonymRotationAnchorDateKey: local.synonymRotationAnchorDateKey,
          synonymRotationAnchorOffset: local.synonymRotationAnchorOffset,
          synonymRotationAnchorCycle: local.synonymRotationAnchorCycle,
          synonymRotationLegacyCycle: local.synonymRotationLegacyCycle
        }),
    // Sentence-structure count + anchor likewise move as one bundle.
    ...(remote.sentenceStructureDailyCountUpdatedAt > local.sentenceStructureDailyCountUpdatedAt
      ? {
          sentenceStructureDailyCount: remote.sentenceStructureDailyCount,
          sentenceStructureDailyCountUpdatedAt: remote.sentenceStructureDailyCountUpdatedAt,
          sentenceStructureRotationAnchorDateKey: remote.sentenceStructureRotationAnchorDateKey,
          sentenceStructureRotationAnchorOffset: remote.sentenceStructureRotationAnchorOffset,
          sentenceStructureRotationAnchorCycle: remote.sentenceStructureRotationAnchorCycle,
          sentenceStructureRotationLegacyCycle: remote.sentenceStructureRotationLegacyCycle
        }
      : {
          sentenceStructureDailyCount: local.sentenceStructureDailyCount,
          sentenceStructureDailyCountUpdatedAt: local.sentenceStructureDailyCountUpdatedAt,
          sentenceStructureRotationAnchorDateKey: local.sentenceStructureRotationAnchorDateKey,
          sentenceStructureRotationAnchorOffset: local.sentenceStructureRotationAnchorOffset,
          sentenceStructureRotationAnchorCycle: local.sentenceStructureRotationAnchorCycle,
          sentenceStructureRotationLegacyCycle: local.sentenceStructureRotationLegacyCycle
        }),
    reviewQueueIds: mergedQueueIds,
    reviewSchedule: mergedSchedule,
    lastExamSummary: mergedExam
  });
}

/**
 * Logs one Pomodoro focus session with a stable id and derives the
 * counters from baseline + sessions. Re-logging the same session id
 * (retry / double-fire) is a no-op, never a second block.
 */
export function recordPomodoroFocus(
  state: DailySprintProgressState,
  session: { minutes: number; earnedBlock: boolean; id?: string; completedAt?: number }
): DailySprintProgressState {
  const clean = sanitizeDailySprintProgress(state);
  const minutes = Math.min(600, Math.max(0, Math.floor(Number(session.minutes) || 0)));
  const id =
    typeof session.id === 'string' && session.id.trim()
      ? session.id.trim().slice(0, 96)
      : `pomo_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  if ((clean.pomodoroSessions ?? []).some((s) => s.id === id)) return clean;
  const baseline = pomodoroBaseline(clean);
  const pomodoroSessions = sanitizePomodoroSessions([
    ...(clean.pomodoroSessions ?? []),
    {
      id,
      dateKey: getTodayDateKey(),
      minutes,
      earnedBlock: session.earnedBlock === true,
      completedAt: session.completedAt ?? Date.now()
    }
  ]);
  return sanitizeDailySprintProgress({
    ...clean,
    pomodoroSessions,
    pomodoroBlocksCompleted:
      baseline.blocks + pomodoroSessions.filter((s) => s.earnedBlock).length,
    pomodoroFocusMinutesLogged:
      baseline.minutes + pomodoroSessions.reduce((sum, s) => sum + s.minutes, 0)
  });
}

export interface DailySprintTodayCounts {
  vocabulary: number;
  idioms: number;
  phrases: number;
  spelling: number;
  grammar: number;
  synonyms: number;
  sentenceStructures: number;
  /** Sum of the per-category counts, each capped at its own quota. */
  doneTotal: number;
  quotaTotal: number;
  focusMinutes: number;
  /** Plan parts for derivePlanPercent: one part per category + focus,
   *  so overdoing one category can never compensate for a missing one. */
  planParts: Array<{ done: number; total: number }>;
}

/**
 * THE today counts. Sanitizes first (a stale-date state reads as an
 * empty today, never as today's work; the permanent mastered-vocab
 * union is never a today count) and caps every category at its quota.
 */
export function deriveDailySprintTodayCounts(
  state: DailySprintProgressState,
  dailyGoalMinutes: number
): DailySprintTodayCounts {
  const clean = sanitizeDailySprintProgress(state);
  const quota = dailyQuotaCounts(clean.quotaTier, clean.synonymDailyCount, clean.sentenceStructureDailyCount);
  const capped = (ids: string[], total: number) => Math.min(total, new Set(ids).size);
  const counts = {
    vocabulary: capped(clean.masteredTodayIds, quota.vocabulary),
    idioms: capped(clean.masteredIdiomIds, quota.idioms),
    phrases: capped(clean.masteredPhraseIds, quota.phrases),
    spelling: capped(clean.masteredSpellingIds, quota.spelling),
    grammar: capped(clean.masteredGrammarIds, quota.grammar),
    synonyms: capped(clean.masteredSynonymIds ?? [], quota.synonyms),
    sentenceStructures: capped(clean.masteredSentenceStructureIds ?? [], quota.sentenceStructures)
  };
  const focusGoal = Math.max(15, Math.floor(Number(dailyGoalMinutes) || 0));
  return {
    ...counts,
    doneTotal:
      counts.vocabulary + counts.idioms + counts.phrases + counts.spelling + counts.grammar + counts.synonyms + counts.sentenceStructures,
    quotaTotal: quota.total,
    focusMinutes: clean.pomodoroFocusMinutesLogged,
    planParts: [
      { done: counts.vocabulary, total: quota.vocabulary },
      { done: counts.idioms, total: quota.idioms },
      { done: counts.phrases, total: quota.phrases },
      { done: counts.spelling, total: quota.spelling },
      { done: counts.grammar, total: quota.grammar },
      { done: counts.synonyms, total: quota.synonyms },
      { done: counts.sentenceStructures, total: quota.sentenceStructures },
      { done: clean.pomodoroFocusMinutesLogged, total: focusGoal }
    ]
  };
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

/** Toggles one synonym group's mastered-today state. */
export function toggleMasteredSynonym(
  state: DailySprintProgressState,
  id: string
): DailySprintProgressState {
  const clean = sanitizeDailySprintProgress(state);
  const ids = clean.masteredSynonymIds ?? [];
  return {
    ...clean,
    masteredSynonymIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
  };
}

/** Toggles one sentence-structure pattern's practised-today state. */
export function toggleMasteredSentenceStructure(
  state: DailySprintProgressState,
  id: string
): DailySprintProgressState {
  const clean = sanitizeDailySprintProgress(state);
  const ids = clean.masteredSentenceStructureIds ?? [];
  return {
    ...clean,
    masteredSentenceStructureIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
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

