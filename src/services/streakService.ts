/**
 * BandSprint Streak, Study Minutes, XP & Streak Rescue Service — atomic local persistence.
 *
 * Persists streak, Weekly XP, Today's Goal minutes, completed daily tasks,
 * earned Streak Freezes, and guilt-free Streak Rescue quests atomically in localStorage.
 */

export type ActivitySource =
  | 'mission'
  | 'mission_bonus'
  | 'challenge'
  | 'diagnostic'
  | 'mock'
  | 'practice'
  | 'vocab'
  | 'practice_hint_recovery'
  | 'spoken_warmup'
  | 'streak_rescue';

export interface StreakState {
  /** Lifetime XP earned from real activities. */
  totalXp: number;
  /** Consecutive active days, ending today (or yesterday if today is not active yet). */
  currentStreak: number;
  /** Best consecutive run ever. */
  longestStreak: number;
  /** Local YYYY-MM-DD of the most recent active day, or null. */
  lastActiveDate: string | null;
  /** XP earned per day, keyed by local YYYY-MM-DD. */
  xpByDate: Record<string, number>;
  /** Study minutes earned per day, keyed by local YYYY-MM-DD. */
  minutesByDate: Record<string, number>;
  /** Completed daily mission IDs per day, keyed by local YYYY-MM-DD. */
  completedMissionsByDate: Record<string, string[]>;
  /** Idempotency keys currently awarded, keyed by local YYYY-MM-DD. */
  awarded: Record<string, string[]>;
  /** Earned Streak Freezes (unlocked at 300+ Weekly XP, max 2 held). */
  streakFreezesAvailable?: number;
  /** Week identifier (YYYY-Www) when a weekly XP freeze was last granted. */
  lastFreezeEarnedWeekKey?: string | null;
  /**
   * Highest streak milestone (7 or 14 days) whose milestone freeze has
   * actually been granted. Lifetime idempotency key: a milestone is
   * granted once ever, even if the streak later breaks and re-crosses
   * it. Absent/0 on legacy records.
   */
  lastFreezeMilestoneGranted?: number;
  /** Epoch ms of the last local write; sync conflict key for scalars. */
  updatedAt?: number;
  /**
   * Sprint Battle personal bests by pool, carried on the streak sync
   * payload. The battle UI keeps its own user-scoped key; the sync
   * layer bridges the two (max per pool, never lowered).
   */
  battleBest?: Record<string, number>;
  /** Prior streak length eligible for a 48-hour guilt-free Streak Repair Quest. */
  brokenStreakToRescue?: number;
  /** Date key when the streak was detected as broken. */
  brokenStreakDate?: string | null;
}

export interface StreakRescueStatus {
  status: 'healthy' | 'at_risk' | 'rescue_available';
  currentStreak: number;
  brokenStreakToRescue: number;
  freezesAvailable: number;
  weeklyXp: number;
  weeklyXpToNextFreeze: number;
  activeToday: boolean;
}

const STORAGE_KEY = 'bandsprint_streak_v1';

/** Weekly XP goal: 3 missions/day (10 XP each) + all-3 bonus (20 XP) + daily sprint (25 XP) = 75 XP/day, 525/week. */
export const WEEKLY_XP_GOAL = 500;
export const WEEKLY_XP_FREEZE_THRESHOLD = 300;
export const MAX_STREAK_FREEZES = 2;
/** Streak lengths that earn a freeze (once each, lifetime). */
export const STREAK_FREEZE_MILESTONES = [7, 14] as const;

export const XP_PER_MISSION = 10;
export const XP_ALL_MISSIONS_BONUS = 20;
export const XP_DAILY_CHALLENGE = 25;
export const XP_DIAGNOSTIC = 50;
export const XP_MOCK = 100;
/** Single-skill evaluated practice / partial mock completion. */
export const XP_PRACTICE = 25;
/** Per newly mastered vocab/idiom item (once ever per item). */
export const XP_VOCAB_WORD = 2;
export const XP_HINT_RECOVERY = 15;
export const XP_SPOKEN_WARMUP = 15;
export const XP_STREAK_RESCUE = 20;

const EMPTY_STATE: StreakState = {
  totalXp: 0,
  currentStreak: 0,
  longestStreak: 0,
  lastActiveDate: null,
  xpByDate: {},
  minutesByDate: {},
  completedMissionsByDate: {},
  awarded: {},
  streakFreezesAvailable: 0,
  lastFreezeEarnedWeekKey: null,
  lastFreezeMilestoneGranted: 0,
  updatedAt: 0,
  brokenStreakToRescue: 0,
  brokenStreakDate: null,
};

/** Local YYYY-MM-DD (local time, not UTC — a streak belongs to the user's day). */
export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftDateKey(baseKey: string, deltaDays: number): string {
  const d = new Date(`${baseKey}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return localDateKey(d);
}

function yesterdayKey(today: string): string {
  return shiftDateKey(today, -1);
}

function daysBetweenKeys(earlierKey: string, laterKey: string): number {
  const a = new Date(`${earlierKey}T12:00:00`).getTime();
  const b = new Date(`${laterKey}T12:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round((b - a) / 86_400_000);
}

function currentIsoWeekKey(date: Date = new Date()): string {
  const d = new Date(date.getTime());
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  const weekNo =
    1 +
    Math.round(
      ((d.getTime() - week1.getTime()) / 86_400_000 - 3 + ((week1.getDay() + 6) % 7)) / 7
    );
  return `${d.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export interface StreakUpdateEventDetail {
  currentStreak?: number;
  streakIncremented?: boolean;
  celebratedUpdate?: boolean;
  /** True when the write came from cloud hydration — sync must not re-push it. */
  fromCloud?: boolean;
  /** Milestone (7/14) whose freeze was just granted, when applicable. */
  freezeMilestoneGranted?: number;
}

function broadcastSyncEvents(detail?: StreakUpdateEventDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('bandsprint_streak_updated', { detail }));
  window.dispatchEvent(new CustomEvent('bandsprint_tasks_updated'));
}

function pruneOldDates(state: StreakState, today: string): void {
  // Keep ~13 months: this record is badge/streak evidence, not scratch data.
  const cutoffKey = shiftDateKey(today, -400);
  for (const key of Object.keys(state.xpByDate)) {
    if (key < cutoffKey) delete state.xpByDate[key];
  }
  for (const key of Object.keys(state.minutesByDate)) {
    if (key < cutoffKey) delete state.minutesByDate[key];
  }
  for (const key of Object.keys(state.completedMissionsByDate)) {
    if (key < cutoffKey) delete state.completedMissionsByDate[key];
  }
  for (const key of Object.keys(state.awarded)) {
    if (key < cutoffKey) delete state.awarded[key];
  }
}

export function getStreakState(): StreakState {
  if (typeof localStorage === 'undefined') {
    return {
      ...EMPTY_STATE,
      xpByDate: {},
      minutesByDate: {},
      completedMissionsByDate: {},
      awarded: {},
    };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...EMPTY_STATE,
        xpByDate: {},
        minutesByDate: {},
        completedMissionsByDate: {},
        awarded: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<StreakState>;
    return {
      totalXp: typeof parsed.totalXp === 'number' ? Math.max(0, parsed.totalXp) : 0,
      currentStreak: typeof parsed.currentStreak === 'number' ? Math.max(0, parsed.currentStreak) : 0,
      longestStreak: typeof parsed.longestStreak === 'number' ? Math.max(0, parsed.longestStreak) : 0,
      lastActiveDate: typeof parsed.lastActiveDate === 'string' ? parsed.lastActiveDate : null,
      xpByDate: parsed.xpByDate && typeof parsed.xpByDate === 'object' ? parsed.xpByDate : {},
      minutesByDate:
        parsed.minutesByDate && typeof parsed.minutesByDate === 'object' ? parsed.minutesByDate : {},
      completedMissionsByDate:
        parsed.completedMissionsByDate && typeof parsed.completedMissionsByDate === 'object'
          ? parsed.completedMissionsByDate
          : {},
      awarded: parsed.awarded && typeof parsed.awarded === 'object' ? parsed.awarded : {},
      streakFreezesAvailable:
        typeof parsed.streakFreezesAvailable === 'number'
          ? Math.max(0, Math.min(MAX_STREAK_FREEZES, Math.floor(parsed.streakFreezesAvailable)))
          : 0,
      lastFreezeEarnedWeekKey:
        typeof parsed.lastFreezeEarnedWeekKey === 'string' ? parsed.lastFreezeEarnedWeekKey : null,
      lastFreezeMilestoneGranted:
        typeof parsed.lastFreezeMilestoneGranted === 'number'
          ? Math.max(0, Math.min(14, Math.floor(parsed.lastFreezeMilestoneGranted)))
          : 0,
      updatedAt:
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? Math.max(0, Math.floor(parsed.updatedAt))
          : 0,
      brokenStreakToRescue:
        typeof parsed.brokenStreakToRescue === 'number' ? Math.max(0, Math.floor(parsed.brokenStreakToRescue)) : 0,
      brokenStreakDate: typeof parsed.brokenStreakDate === 'string' ? parsed.brokenStreakDate : null,
      battleBest: sanitizeBattleBest(parsed.battleBest),
    };
  } catch {
    return {
      ...EMPTY_STATE,
      xpByDate: {},
      minutesByDate: {},
      completedMissionsByDate: {},
      awarded: {},
    };
  }
}

function saveStreakState(state: StreakState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...state, updatedAt: Math.max(Date.now(), state.updatedAt || 0) })
    );
  } catch {
    // storage unavailable
  }
}

/** XP earned in the last 7 days (including today). Used for the weekly goal bar. */
export function getWeeklyXp(state: StreakState = getStreakState()): number {
  const today = localDateKey();
  let total = 0;
  for (let i = 0; i < 7; i++) {
    total += state.xpByDate[shiftDateKey(today, -i)] || 0;
  }
  return total;
}

/** Study minutes logged today — measured/elapsed time only, never per-activity constants. */
export function getTodayMinutes(state: StreakState = getStreakState()): number {
  const today = localDateKey();
  // Explicitly logged minutes only — never fabricate minutes from XP.
  return Math.max(0, Math.round(state.minutesByDate?.[today] || 0));
}

/** Completed daily mission IDs for today (local date key). */
export function getCompletedMissionsToday(state: StreakState = getStreakState()): string[] {
  const today = localDateKey();
  const stored = state.completedMissionsByDate?.[today];
  if (Array.isArray(stored)) return stored;
  if (typeof localStorage !== 'undefined') {
    try {
      const legacyKey = `ielts_sprint_missions_${today}`;
      const legacyRaw = localStorage.getItem(legacyKey);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      // ignore
    }
  }
  return [];
}

/**
 * Evaluates whether the candidate's streak is healthy, at risk today, or eligible
 * for Barnaby's guilt-free Streak Repair Quest / Streak Freeze.
 */
export function getStreakRescueStatus(
  state: StreakState = getStreakState(),
  today: string = localDateKey()
): StreakRescueStatus {
  const weeklyXp = getWeeklyXp(state);
  const freezesAvailable = state.streakFreezesAvailable || 0;
  const weeklyXpToNextFreeze = Math.max(0, WEEKLY_XP_FREEZE_THRESHOLD - weeklyXp);
  const activeToday = state.lastActiveDate === today && (state.xpByDate[today] || 0) > 0;

  // Check if a recent streak (>= 2 days) just lapsed by 2-3 days and is eligible for rescue
  if (state.lastActiveDate && state.lastActiveDate !== today) {
    const gapDays = daysBetweenKeys(state.lastActiveDate, today);
    if (gapDays >= 2 && gapDays <= 3 && state.currentStreak >= 2) {
      return {
        status: 'rescue_available',
        currentStreak: 0,
        brokenStreakToRescue: state.currentStreak,
        freezesAvailable,
        weeklyXp,
        weeklyXpToNextFreeze,
        activeToday: false,
      };
    }
    if (gapDays === 1 && state.currentStreak >= 1) {
      return {
        status: 'at_risk',
        currentStreak: state.currentStreak,
        brokenStreakToRescue: 0,
        freezesAvailable,
        weeklyXp,
        weeklyXpToNextFreeze,
        activeToday: false,
      };
    }
  }

  // Also check if a broken streak was explicitly captured in state within 48h
  if (
    (state.brokenStreakToRescue || 0) >= 2 &&
    state.brokenStreakDate &&
    daysBetweenKeys(state.brokenStreakDate, today) <= 2
  ) {
    return {
      status: 'rescue_available',
      currentStreak: state.currentStreak,
      brokenStreakToRescue: state.brokenStreakToRescue || 0,
      freezesAvailable,
      weeklyXp,
      weeklyXpToNextFreeze,
      activeToday,
    };
  }

  return {
    status: 'healthy',
    currentStreak: state.currentStreak,
    brokenStreakToRescue: 0,
    freezesAvailable,
    weeklyXp,
    weeklyXpToNextFreeze,
    activeToday,
  };
}

function maybeGrantWeeklyFreeze(next: StreakState): void {
  const weekKey = currentIsoWeekKey();
  const weeklyXp = getWeeklyXp(next);
  const freezes = next.streakFreezesAvailable || 0;
  if (
    weeklyXp >= WEEKLY_XP_FREEZE_THRESHOLD &&
    freezes < MAX_STREAK_FREEZES &&
    next.lastFreezeEarnedWeekKey !== weekKey
  ) {
    next.streakFreezesAvailable = freezes + 1;
    next.lastFreezeEarnedWeekKey = weekKey;
  }
}

/**
 * Milestone freeze earning (Creative Bundle 1): crossing a 7- or
 * 14-day streak grants a freeze, held freezes capped at
 * MAX_STREAK_FREEZES. Idempotent for life via
 * lastFreezeMilestoneGranted — re-crossing after a break never
 * re-grants, and a grant never removes a freeze. When already at the
 * cap the milestone stays unmarked (same banking behaviour as the
 * weekly-XP freeze, whose week key is only stamped on an actual
 * grant), so the earned freeze lands once a held freeze is used.
 * Mutates `next`; returns the highest milestone granted, or null.
 */
function applyMilestoneFreezeGrant(next: StreakState): number | null {
  let granted: number | null = null;
  for (const milestone of STREAK_FREEZE_MILESTONES) {
    if (next.currentStreak < milestone) break;
    if ((next.lastFreezeMilestoneGranted || 0) >= milestone) continue;
    if ((next.streakFreezesAvailable || 0) >= MAX_STREAK_FREEZES) break;
    next.streakFreezesAvailable = (next.streakFreezesAvailable || 0) + 1;
    next.lastFreezeMilestoneGranted = milestone;
    granted = milestone;
  }
  return granted;
}

/**
 * Grant any milestone freeze the stored streak has already earned
 * (e.g. a streak restored from sync, or earned before this feature
 * existed). Safe to call on every surface mount: once granted, the
 * milestone marker makes later calls no-ops.
 */
export function maybeGrantStreakMilestoneFreeze(): {
  granted: boolean;
  milestone: number | null;
  state: StreakState;
} {
  const state = getStreakState();
  const next: StreakState = { ...state };
  const milestone = applyMilestoneFreezeGrant(next);
  if (milestone === null) return { granted: false, milestone: null, state };
  saveStreakState(next);
  broadcastSyncEvents({
    currentStreak: next.currentStreak,
    celebratedUpdate: true,
    freezeMilestoneGranted: milestone,
  });
  return { granted: true, milestone, state: getStreakState() };
}

/**
 * Consumes 1 earned Streak Freeze to protect or restore a missed day without losing streak momentum.
 */
export function applyStreakFreeze(): { applied: boolean; state: StreakState } {
  const state = getStreakState();
  const today = localDateKey();
  const freezes = state.streakFreezesAvailable || 0;
  if (freezes <= 0) return { applied: false, state };

  const rescue = getStreakRescueStatus(state, today);
  // No invented floor: a freeze protects/restores a real streak, it never
  // creates a 1-day streak out of 0.
  const restoredCount =
    rescue.status === 'rescue_available'
      ? Math.max(state.currentStreak, rescue.brokenStreakToRescue)
      : state.currentStreak;
  if (restoredCount <= 0) return { applied: false, state };

  const next: StreakState = {
    ...state,
    currentStreak: restoredCount,
    longestStreak: Math.max(state.longestStreak, restoredCount),
    lastActiveDate: today,
    streakFreezesAvailable: freezes - 1,
    brokenStreakToRescue: 0,
    brokenStreakDate: null,
  };

  saveStreakState(next);
  broadcastSyncEvents({
    currentStreak: next.currentStreak,
    streakIncremented: next.currentStreak > state.currentStreak,
    celebratedUpdate: true,
  });
  return { applied: true, state: next };
}

/**
 * Completes Barnaby's guilt-free Streak Repair Quest, healing a recently lapsed streak (+20 XP).
 */
export function completeStreakRescueQuest(): { rescued: boolean; restoredStreak: number; state: StreakState } {
  const state = getStreakState();
  const today = localDateKey();
  const rescue = getStreakRescueStatus(state, today);
  if (rescue.status !== 'rescue_available' || rescue.brokenStreakToRescue < 2) {
    return { rescued: false, restoredStreak: state.currentStreak, state };
  }

  const healedStreak = rescue.brokenStreakToRescue + 1;
  const next: StreakState = {
    ...state,
    xpByDate: { ...state.xpByDate },
    minutesByDate: { ...state.minutesByDate },
    completedMissionsByDate: { ...state.completedMissionsByDate },
    awarded: { ...state.awarded },
    currentStreak: healedStreak,
    longestStreak: Math.max(state.longestStreak, healedStreak),
    lastActiveDate: today,
    totalXp: state.totalXp + XP_STREAK_RESCUE,
    brokenStreakToRescue: 0,
    brokenStreakDate: null,
  };
  next.xpByDate[today] = (next.xpByDate[today] || 0) + XP_STREAK_RESCUE;
  next.awarded[today] = Array.from(new Set([...(next.awarded[today] || []), 'streak_rescue']));

  maybeGrantWeeklyFreeze(next);
  applyMilestoneFreezeGrant(next);
  pruneOldDates(next, today);
  saveStreakState(next);
  broadcastSyncEvents({
    currentStreak: next.currentStreak,
    streakIncremented: true,
    celebratedUpdate: true,
  });
  return { rescued: true, restoredStreak: healedStreak, state: next };
}

/**
 * Record a real completed activity with optional study minutes.
 */
export function recordActivity(
  source: ActivitySource,
  xp: number,
  idempotencyKey?: string,
  minutes: number = 0,
  options?: { onceEver?: boolean }
): StreakState {
  const state = getStreakState();
  const today = localDateKey();

  if (idempotencyKey) {
    // Daily keys (challenge, missions) repeat per day; completion keys are
    // once-ever so a retry/re-render on a later day cannot double-count.
    const alreadyAwarded = options?.onceEver
      ? Object.values(state.awarded).some((keys) => Array.isArray(keys) && keys.includes(idempotencyKey))
      : (state.awarded[today] || []).includes(idempotencyKey);
    if (alreadyAwarded) {
      return state;
    }
  }

  const next: StreakState = {
    ...state,
    xpByDate: { ...state.xpByDate },
    minutesByDate: { ...state.minutesByDate },
    completedMissionsByDate: { ...state.completedMissionsByDate },
    awarded: { ...state.awarded },
  };

  if (state.lastActiveDate === today) {
    // already active today
  } else if (state.lastActiveDate === yesterdayKey(today)) {
    next.currentStreak = state.currentStreak + 1;
  } else {
    // Capture recently lapsed streak (2-3 days gap) for guilt-free Barnaby Streak Repair Quest
    if (
      state.lastActiveDate &&
      state.currentStreak >= 2 &&
      daysBetweenKeys(state.lastActiveDate, today) <= 3
    ) {
      next.brokenStreakToRescue = state.currentStreak;
      next.brokenStreakDate = today;
    }
    next.currentStreak = 1;
  }
  next.longestStreak = Math.max(state.longestStreak, next.currentStreak);
  next.lastActiveDate = today;

  next.totalXp = Math.max(0, state.totalXp + xp);
  next.xpByDate[today] = Math.max(0, (state.xpByDate[today] || 0) + xp);
  if (minutes > 0) {
    next.minutesByDate[today] = Math.max(0, (state.minutesByDate[today] || 0) + minutes);
  }

  if (idempotencyKey) {
    next.awarded[today] = [...(state.awarded[today] || []), idempotencyKey];
  }

  maybeGrantWeeklyFreeze(next);
  applyMilestoneFreezeGrant(next);
  pruneOldDates(next, today);
  saveStreakState(next);
  const streakIncremented = next.currentStreak > state.currentStreak;
  const activatedToday = state.lastActiveDate !== today;
  broadcastSyncEvents({
    currentStreak: next.currentStreak,
    streakIncremented,
    celebratedUpdate: streakIncremented || activatedToday,
  });
  return next;
}

/**
 * Atomically checks or unchecks a Today's Study Task, keeping completed IDs,
 * Weekly XP, and all-missions bonus strictly in sync. Crediting no study
 * minutes: a checkbox is not a timer (minutesDelta is always 0).
 */
export function toggleMissionProgress(
  missionId: string,
  missionMinutes: number,
  allMissionIds: string[]
): {
  state: StreakState;
  completedIds: string[];
  isNowCompleted: boolean;
  allCompletedNow: boolean;
  xpDelta: number;
  minutesDelta: number;
} {
  const state = getStreakState();
  const today = localDateKey();
  const currentCompleted = getCompletedMissionsToday(state);
  const wasCompleted = currentCompleted.includes(missionId);

  const next: StreakState = {
    ...state,
    xpByDate: { ...state.xpByDate },
    minutesByDate: { ...state.minutesByDate },
    completedMissionsByDate: { ...state.completedMissionsByDate },
    awarded: { ...state.awarded },
  };

  // A checkbox tick measures no study time: minutesDelta stays 0 either way.
  // missionMinutes is the planned duration label only, never credited.
  void missionMinutes;
  const awardedToday = new Set<string>(next.awarded[today] || []);
  const missionKey = `mission:${missionId}`;
  const bonusKey = 'mission_bonus';

  let xpDelta = 0;
  let minutesDelta = 0;
  let nextCompleted: string[];

  if (wasCompleted) {
    nextCompleted = currentCompleted.filter((id) => id !== missionId);
    if (awardedToday.has(missionKey)) {
      awardedToday.delete(missionKey);
      xpDelta -= XP_PER_MISSION;
    }
    if (awardedToday.has(bonusKey)) {
      awardedToday.delete(bonusKey);
      xpDelta -= XP_ALL_MISSIONS_BONUS;
    }
  } else {
    nextCompleted = Array.from(new Set([...currentCompleted, missionId]));

    if (!awardedToday.has(missionKey)) {
      awardedToday.add(missionKey);
      xpDelta += XP_PER_MISSION;
    }

    const allDoneNow =
      allMissionIds.length > 0 && allMissionIds.every((id) => nextCompleted.includes(id));
    if (allDoneNow && !awardedToday.has(bonusKey)) {
      awardedToday.add(bonusKey);
      xpDelta += XP_ALL_MISSIONS_BONUS;
    }

    if (state.lastActiveDate === today) {
      // already active today
    } else if (state.lastActiveDate === yesterdayKey(today)) {
      next.currentStreak = state.currentStreak + 1;
    } else {
      if (
        state.lastActiveDate &&
        state.currentStreak >= 2 &&
        daysBetweenKeys(state.lastActiveDate, today) <= 3
      ) {
        next.brokenStreakToRescue = state.currentStreak;
        next.brokenStreakDate = today;
      }
      next.currentStreak = 1;
    }
    next.longestStreak = Math.max(state.longestStreak, next.currentStreak);
    next.lastActiveDate = today;
  }

  next.totalXp = Math.max(0, state.totalXp + xpDelta);
  next.xpByDate[today] = Math.max(0, (state.xpByDate[today] || 0) + xpDelta);
  next.minutesByDate[today] = Math.max(0, (state.minutesByDate[today] || 0) + minutesDelta);
  next.completedMissionsByDate[today] = nextCompleted;
  next.awarded[today] = Array.from(awardedToday);

  maybeGrantWeeklyFreeze(next);
  applyMilestoneFreezeGrant(next);
  pruneOldDates(next, today);
  saveStreakState(next);

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(`ielts_sprint_missions_${today}`, JSON.stringify(nextCompleted));
    } catch {
      // ignore
    }
  }

  const allCompletedNow =
    !wasCompleted &&
    allMissionIds.length > 0 &&
    allMissionIds.every((id) => nextCompleted.includes(id));

  const streakIncremented = !wasCompleted && next.currentStreak > state.currentStreak;
  const activatedToday = !wasCompleted && state.lastActiveDate !== today;

  broadcastSyncEvents({
    currentStreak: next.currentStreak,
    streakIncremented,
    celebratedUpdate: streakIncremented || activatedToday || allCompletedNow,
  });

  return {
    state: next,
    completedIds: nextCompleted,
    isNowCompleted: !wasCompleted,
    allCompletedNow,
    xpDelta,
    minutesDelta,
  };
}

export function recordMissionComplete(missionId: string, minutes: number = 0): StreakState {
  return recordActivity('mission', XP_PER_MISSION, `mission:${missionId}`, minutes);
}

export function recordAllMissionsBonus(): StreakState {
  return recordActivity('mission_bonus', XP_ALL_MISSIONS_BONUS, 'mission_bonus', 0);
}

export function recordDailyChallengeComplete(): StreakState {
  return recordActivity('challenge', XP_DAILY_CHALLENGE, 'challenge', 0);
}

export function recordHintRecoveryXp(questionKey: string): StreakState {
  const cleanKey = questionKey.trim() || 'practice_q';
  return recordActivity('practice_hint_recovery', XP_HINT_RECOVERY, `hint_recovery:${cleanKey}`, 0);
}

export function recordSpokenWarmupComplete(): StreakState {
  return recordActivity('spoken_warmup', XP_SPOKEN_WARMUP, 'spoken_warmup_daily', 0);
}

export interface CompletionActivityInput {
  source: Extract<ActivitySource, 'mock' | 'practice' | 'diagnostic' | 'vocab'>;
  /** Stable id of the completed attempt/item — the idempotency key. */
  completionId: string;
  xp: number;
  /** Actual elapsed seconds, when the flow measured it. Unknown = 0 minutes. */
  elapsedSeconds?: number | null;
  /** Items/questions actually attempted. No evidence = no XP, no minutes. */
  attemptedCount?: number | null;
}

/**
 * The one writer for mock/diagnostic/vocab/practice completions into the
 * single activity record deriveActivitySummary reads. Honest by construction:
 * minutes come only from measured elapsed time (never invented per-source
 * constants), XP requires attempted evidence, and the source-labelled
 * completion id is awarded once ever, so re-renders, retries and cloud
 * restores cannot double-count. Writes only the owner-contained streak key
 * (bandsprint_streak_v1, D-1 stash list) — no new unscoped storage.
 */
export function recordCompletionActivity(
  input: CompletionActivityInput
): { recorded: boolean; state: StreakState } {
  const state = getStreakState();
  const completionId = typeof input.completionId === 'string' ? input.completionId.trim() : '';
  const attempted =
    typeof input.attemptedCount === 'number' && Number.isFinite(input.attemptedCount)
      ? Math.floor(input.attemptedCount)
      : 0;
  const elapsed =
    typeof input.elapsedSeconds === 'number' && Number.isFinite(input.elapsedSeconds)
      ? Math.floor(input.elapsedSeconds)
      : 0;
  if (!completionId || !(input.xp > 0) || (attempted <= 0 && elapsed <= 0)) {
    return { recorded: false, state };
  }
  const key = `${input.source}:${completionId}`;
  const already = Object.values(state.awarded).some(
    (keys) => Array.isArray(keys) && keys.includes(key)
  );
  if (already) return { recorded: false, state };
  const minutes = elapsed > 0 ? Math.min(240, Math.floor(elapsed / 60)) : 0;
  const next = recordActivity(input.source, Math.floor(input.xp), key, minutes, {
    onceEver: true
  });
  return { recorded: true, state: next };
}

/* ------------------------------------------------------------------ */
/* Cross-device sync (studyState kind 'streakState')                   */
/* ------------------------------------------------------------------ */

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** ~13 months of daily records, matching pruneOldDates. */
const MAX_STREAK_DATE_KEYS = 400;

function sanitizeNumberByDate(raw: unknown, maxValue: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  const keys = Object.keys(raw as Record<string, unknown>)
    .filter((k) => DATE_KEY_RE.test(k))
    .sort()
    .slice(-MAX_STREAK_DATE_KEYS);
  for (const key of keys) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[key] = Math.min(maxValue, Math.floor(v));
    }
  }
  return out;
}

function sanitizeStringListByDate(
  raw: unknown,
  maxItemsPerDate: number
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!raw || typeof raw !== 'object') return out;
  const keys = Object.keys(raw as Record<string, unknown>)
    .filter((k) => DATE_KEY_RE.test(k))
    .sort()
    .slice(-MAX_STREAK_DATE_KEYS);
  for (const key of keys) {
    const v = (raw as Record<string, unknown>)[key];
    if (!Array.isArray(v)) continue;
    const clean = Array.from(
      new Set(
        v
          .filter((x): x is string => typeof x === 'string' && x.length > 0)
          .map((x) => x.slice(0, 128))
      )
    ).slice(0, maxItemsPerDate);
    if (clean.length > 0) out[key] = clean;
  }
  return out;
}

function boundedCount(raw: unknown, max: number): number {
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(0, Math.min(max, Math.floor(raw)))
    : 0;
}

/** Bounded, shape-safe streak state from any stored/cloud payload. */
export function sanitizeStreakState(raw: unknown): StreakState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    totalXp: boundedCount(r.totalXp, 10_000_000),
    currentStreak: boundedCount(r.currentStreak, 36500),
    longestStreak: boundedCount(r.longestStreak, 36500),
    lastActiveDate:
      typeof r.lastActiveDate === 'string' && DATE_KEY_RE.test(r.lastActiveDate)
        ? r.lastActiveDate
        : null,
    xpByDate: sanitizeNumberByDate(r.xpByDate, 100_000),
    minutesByDate: sanitizeNumberByDate(r.minutesByDate, 100_000),
    completedMissionsByDate: sanitizeStringListByDate(r.completedMissionsByDate, 50),
    awarded: sanitizeStringListByDate(r.awarded, 500),
    streakFreezesAvailable: boundedCount(r.streakFreezesAvailable, MAX_STREAK_FREEZES),
    lastFreezeEarnedWeekKey:
      typeof r.lastFreezeEarnedWeekKey === 'string'
        ? r.lastFreezeEarnedWeekKey.slice(0, 16)
        : null,
    lastFreezeMilestoneGranted: boundedCount(r.lastFreezeMilestoneGranted, 14),
    brokenStreakToRescue: boundedCount(r.brokenStreakToRescue, 36500),
    brokenStreakDate:
      typeof r.brokenStreakDate === 'string' && DATE_KEY_RE.test(r.brokenStreakDate)
        ? r.brokenStreakDate
        : null,
    updatedAt: boundedCount(r.updatedAt, Number.MAX_SAFE_INTEGER),
    battleBest: sanitizeBattleBest(r.battleBest),
  };
}

const BATTLE_POOLS = ['synonyms', 'sentences', 'spelling'] as const;

/** Personal bests: known pools only, bounded, positive entries only. */
export function sanitizeBattleBest(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const pool of BATTLE_POOLS) {
    const v = (raw as Record<string, unknown>)[pool];
    // Tolerate a {score} wrapper from older battle writes.
    const score =
      typeof v === 'number'
        ? v
        : v && typeof v === 'object' && typeof (v as { score?: unknown }).score === 'number'
          ? ((v as { score: number }).score)
          : 0;
    const clean = boundedCount(score, 100_000);
    if (clean > 0) out[pool] = clean;
  }
  return out;
}

/** Max per pool — a personal best never goes down. */
export function mergeBattleBestRecords(
  a: Record<string, number> | undefined,
  b: Record<string, number> | undefined
): Record<string, number> {
  const out = sanitizeBattleBest(a);
  for (const [pool, score] of Object.entries(sanitizeBattleBest(b))) {
    out[pool] = Math.max(out[pool] || 0, score);
  }
  return out;
}

/**
 * Merge two devices' streak states without losing or resurrecting
 * anything:
 * - per-date XP/minutes take the max, missions/awarded union, so a
 *   stale device can add records but never rewind them;
 * - totalXp/longestStreak/lastFreezeMilestoneGranted take the max
 *   (milestone marker only ever moves forward — no double grant);
 * - currentStreak follows the latest lastActiveDate (tie: max);
 * - freezes held, weekly-freeze week and rescue fields come from the
 *   newest write (updatedAt), so a freeze consumed on one device is
 *   not resurrected by a stale device's higher count.
 */
export function mergeStreakStates(aRaw: unknown, bRaw: unknown): StreakState {
  const a = sanitizeStreakState(aRaw);
  const b = sanitizeStreakState(bRaw);
  const mergeNumbers = (
    x: Record<string, number>,
    y: Record<string, number>
  ): Record<string, number> => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y)) out[k] = Math.max(out[k] || 0, v);
    return sanitizeNumberByDate(out, 100_000);
  };
  const mergeLists = (
    x: Record<string, string[]>,
    y: Record<string, string[]>,
    cap: number
  ): Record<string, string[]> => {
    const out: Record<string, string[]> = { ...x };
    for (const [k, v] of Object.entries(y)) {
      out[k] = Array.from(new Set([...(out[k] || []), ...v]));
    }
    return sanitizeStringListByDate(out, cap);
  };
  const newest = (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a;
  const lastActiveDate =
    [a.lastActiveDate, b.lastActiveDate].filter(Boolean).sort().pop() ?? null;
  const currentStreak =
    a.lastActiveDate === b.lastActiveDate
      ? Math.max(a.currentStreak, b.currentStreak)
      : lastActiveDate === a.lastActiveDate
        ? a.currentStreak
        : b.currentStreak;
  return {
    totalXp: Math.max(a.totalXp, b.totalXp),
    currentStreak,
    longestStreak: Math.max(a.longestStreak, b.longestStreak, currentStreak),
    lastActiveDate,
    xpByDate: mergeNumbers(a.xpByDate, b.xpByDate),
    minutesByDate: mergeNumbers(a.minutesByDate, b.minutesByDate),
    completedMissionsByDate: mergeLists(
      a.completedMissionsByDate,
      b.completedMissionsByDate,
      50
    ),
    awarded: mergeLists(a.awarded, b.awarded, 500),
    streakFreezesAvailable: newest.streakFreezesAvailable || 0,
    lastFreezeEarnedWeekKey: newest.lastFreezeEarnedWeekKey ?? null,
    lastFreezeMilestoneGranted: Math.max(
      a.lastFreezeMilestoneGranted || 0,
      b.lastFreezeMilestoneGranted || 0
    ),
    brokenStreakToRescue: newest.brokenStreakToRescue || 0,
    brokenStreakDate: newest.brokenStreakDate ?? null,
    updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0),
    battleBest: mergeBattleBestRecords(a.battleBest, b.battleBest),
  };
}

/**
 * Persist a cloud-merged streak state locally. Broadcasts with
 * fromCloud so the sync listener does not echo it straight back;
 * anti-entropy in firebaseSyncService handles pushing merged records
 * the cloud copy lacks.
 */
export function applyMergedStreakState(state: StreakState): StreakState {
  const clean = sanitizeStreakState(state);
  saveStreakState(clean);
  broadcastSyncEvents({ currentStreak: clean.currentStreak, fromCloud: true });
  return getStreakState();
}
