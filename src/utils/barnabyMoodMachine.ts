import type {
  BarnabyAnimationState,
  BarnabyExpression,
  BarnabyFelineBehavior,
  BarnabyMoodState,
} from '../types/barnaby';
import {
  sanitizeDailySprintProgress,
  type DailySprintProgressState
} from './dailySprintProgressStore';

/** Exact 5-minute user inactivity threshold before Barnaby enters the 'encouraging' mood. */
export const BARNABY_INACTIVITY_ENCOURAGE_MS = 5 * 60 * 1000;

/** Duration Barnaby remains visible on screen without interaction before smoothly disappearing. */
export const BARNABY_AUTO_DISAPPEAR_MS = 25 * 1000;

/** Dwell time after an encouraging or celebratory appearance before smoothly fading out again. */
export const BARNABY_MOOD_APPEAR_DWELL_MS = 18 * 1000;

/** Quiet idle threshold before Barnaby enters the playful 'bored' state. */
export const BARNABY_BORED_IDLE_MS = 45 * 1000;

/** Streak milestone threshold that triggers Barnaby's celebratory dashboard excitement. */
export const BARNABY_STREAK_CELEBRATION_DAYS = 7;

export type BarnabyBehaviorMood =
  | 'happy'
  | 'proud'
  | 'encouraging'
  | 'bored'
  | 'focused'
  | 'curious'
  | 'auto_hidden';

export interface BarnabyMoodMachineInput {
  /** True when today's daily goal (missions, sprint target, or mastery exam) is met or celebrating */
  dailyGoalMet: boolean;
  /** True during an active celebratory trigger (daily goal just completed, milestone, streak) */
  isCelebrating: boolean;
  /** Milliseconds since the last meaningful user input (pointer/key/scroll/navigation) */
  userInactiveMs: number;
  /** Milliseconds since Barnaby was last shown or directly interacted with */
  companionIdleMs: number;
  /** True while user is hovering, dragging, speaking with, or viewing Barnaby's drawer */
  isUserEngagedWithBarnaby: boolean;
  /** True when Barnaby is actively analyzing or the user is on a focused drill */
  isAnalyzingOrFocused: boolean;
  /** True when user manually docked/minimized Barnaby */
  isManuallyMinimized: boolean;
  /** True when user explicitly woke Barnaby or an encouraging nudge just triggered */
  encouragementWindowActive: boolean;
  /** Consecutive active study streak days */
  currentStreak?: number;
  /** Recent band change (latest minus previous sitting, e.g. +0.5 or -0.5) */
  recentBandDelta?: number | null;
  /** Days since last recorded study session */
  daysInactive?: number;
  /** True when the candidate has repeated unresolved mistakes in the vault */
  hasRepeatedMistakes?: boolean;
  /** True when user has been idle long enough to trigger the gentle 'bored' state */
  isSessionBored?: boolean;
  /** True when the candidate is currently viewing the main dashboard */
  isViewingDashboard?: boolean;
}

export interface BarnabyMoodResolution {
  mood: BarnabyBehaviorMood;
  /** Triggers joyful celebratory spinning animation */
  shouldSpin: boolean;
  /** True when viewing the dashboard on a 7+ day study streak */
  isSevenDayStreakCelebration: boolean;
  /** Triggers warm rhythmic encouraging idle animation */
  shouldEncourageIdle: boolean;
  /** Triggers proud strut / trophy highlight */
  shouldShowProud: boolean;
  /** Triggers subtle bored sigh animation */
  shouldShowBored: boolean;
  /** Whether the floating companion should be rendered on screen or softly disappeared */
  isVisible: boolean;
  expression: BarnabyExpression;
  moodState: BarnabyMoodState;
  animationState: BarnabyAnimationState;
  felineBehavior: BarnabyFelineBehavior;
  statusLabel: string;
}

export const BARNABY_ENCOURAGING_PROMPTS: readonly string[] = [
  '5 minutes quiet—ready for one quick 60-second Band 8 warm-up?',
  'Small steady sprints beat cramming. Want a 3-question recall check?',
  'Still here if you need a nudge—let’s clear one Mistake Vault card together.',
  'Short pause logged. Tap me whenever you want to resume your Band 8.0 path.',
];

export interface DailyGoalProgressEvaluation {
  isDailyGoalMet: boolean;
  completionPct: number;
  metSummary: string;
}

/**
 * Evaluates whether the candidate has met today's study goal across
 * daily missions, Daily Sprint quotas, Pomodoro focus blocks, or Mastery Exam.
 */
export function evaluateDailyGoalProgress(
  sprintRaw: DailySprintProgressState,
  completedMissionsToday: number
): DailyGoalProgressEvaluation {
  const sprint = sanitizeDailySprintProgress(sprintRaw);
  const isStandard = sprint.quotaTier === 'standard';
  const vocabTarget = isStandard ? 20 : 10;
  const grammarTarget = isStandard ? 6 : 4;
  const phraseIdiomTarget = isStandard ? 20 : 10;
  const spellingTarget = isStandard ? 40 : 20;

  const vocabRatio = Math.min(1, (sprint.masteredTodayIds ?? []).length / vocabTarget);
  const grammarRatio = Math.min(1, sprint.masteredGrammarIds.length / grammarTarget);
  const phraseRatio = Math.min(
    1,
    (sprint.masteredIdiomIds.length + sprint.masteredPhraseIds.length) / phraseIdiomTarget
  );
  const spellingRatio = Math.min(1, sprint.masteredSpellingIds.length / spellingTarget);

  const hasMasteryExamToday = Boolean(
    sprint.lastExamSummary && sprint.lastExamSummary.dateKey === sprint.dateKey
  );
  const sprintCompletionPct = Math.round(
    ((vocabRatio + grammarRatio + phraseRatio + spellingRatio) / 4) * 100
  );
  // No compensation: missions or the mastery exam do not turn an
  // untouched sprint quota into 100% sprint completion.
  const completionPct = sprintCompletionPct;

  const isDailyGoalMet =
    completedMissionsToday >= 3 ||
    sprintCompletionPct >= 100 ||
    hasMasteryExamToday ||
    sprint.pomodoroBlocksCompleted >= 2;

  const metSummary = hasMasteryExamToday
    ? `Daily Mastery Exam completed (${sprint.lastExamSummary?.scorePct ?? 100}%)`
    : completedMissionsToday >= 3
    ? 'All 3 daily missions completed'
    : sprintCompletionPct >= 100
    ? 'Full Daily Sprint quota reached'
    : sprint.pomodoroBlocksCompleted >= 2
    ? `${sprint.pomodoroBlocksCompleted} Pomodoro sprint blocks completed`
    : `${completionPct}% of today’s goal complete`;

  return { isDailyGoalMet, completionPct, metSummary };
}

/**
 * Deterministic finite state machine for Barnaby's mood-based behavior:
 * 1. 'happy'       -> Active celebration burst (triggers celebratory hop/stars).
 * 2. 'encouraging' -> Triggered after 5+ min inactivity, returning after 2+ days off,
 *                     a recent score dip, or an active encouragement window.
 * 3. 'focused'     -> Active during live AI analysis or selection lookup.
 * 4. 'proud'       -> Triggered when today's goal is met, a 3+ day streak is active,
 *                     or a verified +0.5 band jump is recorded.
 * 5. 'bored'       -> Triggered during quiet mid-session stalls before deep sleep.
 * 6. 'curious'     -> Calm attentive default while visible.
 */
export function resolveBarnabyMoodMachine(
  input: BarnabyMoodMachineInput
): BarnabyMoodResolution {
  if (input.isManuallyMinimized) {
    return {
      mood: 'auto_hidden',
      shouldSpin: false,
      isSevenDayStreakCelebration: false,
      shouldEncourageIdle: false,
      shouldShowProud: false,
      shouldShowBored: false,
      isVisible: false,
      expression: 'relaxed',
      moodState: 'neutral',
      animationState: 'idle',
      felineBehavior: 'idle',
      statusLabel: 'Docked',
    };
  }

  const isSevenDayStreakCelebration = Boolean(
    input.isViewingDashboard && (input.currentStreak ?? 0) >= BARNABY_STREAK_CELEBRATION_DAYS
  );

  // 1. Active celebration burst
  if (input.isCelebrating) {
    return {
      mood: 'happy',
      shouldSpin: true,
      isSevenDayStreakCelebration,
      shouldEncourageIdle: false,
      shouldShowProud: false,
      shouldShowBored: false,
      isVisible: true,
      expression: 'celebrating',
      moodState: 'celebratory',
      animationState: 'celebratory',
      felineBehavior: 'energetic',
      statusLabel: isSevenDayStreakCelebration
        ? `${input.currentStreak}d Streak`
        : 'Goal Reached',
    };
  }

  // 2. Focused coaching state while analyzing or researching
  if (input.isAnalyzingOrFocused) {
    return {
      mood: 'focused',
      shouldSpin: false,
      isSevenDayStreakCelebration: false,
      shouldEncourageIdle: false,
      shouldShowProud: false,
      shouldShowBored: false,
      isVisible: true,
      expression: 'analytical',
      moodState: 'focused',
      animationState: 'focused',
      felineBehavior: 'thinking',
      statusLabel: 'Focused',
    };
  }

  // 3. Dedicated 7-day streak celebratory excitement when viewing the dashboard
  if (isSevenDayStreakCelebration) {
    return {
      mood: 'happy',
      shouldSpin: false,
      isSevenDayStreakCelebration: true,
      shouldEncourageIdle: false,
      shouldShowProud: false,
      shouldShowBored: false,
      isVisible: true,
      expression: 'celebrating',
      moodState: 'celebratory',
      animationState: 'celebratory',
      felineBehavior: 'energetic',
      statusLabel: `${input.currentStreak}d Streak`,
    };
  }

  // 4. Encouraging state: 5+ min quiet window, multi-day absence, score dip, or repeated mistakes
  const isInactiveOverFiveMin = input.userInactiveMs >= BARNABY_INACTIVITY_ENCOURAGE_MS;
  const needsWarmEncouragement =
    (isInactiveOverFiveMin && (input.encouragementWindowActive || input.isUserEngagedWithBarnaby)) ||
    input.encouragementWindowActive ||
    (typeof input.recentBandDelta === 'number' && input.recentBandDelta < 0) ||
    (typeof input.daysInactive === 'number' && input.daysInactive >= 2 && !input.dailyGoalMet) ||
    Boolean(input.hasRepeatedMistakes && !input.dailyGoalMet);

  if (needsWarmEncouragement) {
    return {
      mood: 'encouraging',
      shouldSpin: false,
      isSevenDayStreakCelebration: false,
      shouldEncourageIdle: true,
      shouldShowProud: false,
      shouldShowBored: false,
      isVisible: true,
      expression: 'encouraging',
      moodState: 'encouraging',
      animationState: 'encouraging',
      felineBehavior: 'encouraging',
      statusLabel: 'Encouraging',
    };
  }

  // 5. Proud state: daily goal achieved, 3+ day streak momentum, or verified band gain
  const hasStreakPride = (input.currentStreak ?? 0) >= 3;
  const hasBandGainPride = typeof input.recentBandDelta === 'number' && input.recentBandDelta >= 0.5;
  if (input.dailyGoalMet || hasStreakPride || hasBandGainPride) {
    return {
      mood: 'proud',
      shouldSpin: false,
      isSevenDayStreakCelebration: false,
      shouldEncourageIdle: false,
      shouldShowProud: true,
      shouldShowBored: false,
      isVisible: true,
      expression: 'proud',
      moodState: 'proud',
      animationState: 'proud',
      felineBehavior: 'proud',
      statusLabel: hasBandGainPride
        ? 'Band Up'
        : hasStreakPride
        ? `${input.currentStreak}d Streak`
        : 'Proud',
    };
  }

  // 6. Bored state: quiet mid-session stall before deep sleep
  if (input.isSessionBored && !input.isUserEngagedWithBarnaby) {
    return {
      mood: 'bored',
      shouldSpin: false,
      isSevenDayStreakCelebration: false,
      shouldEncourageIdle: false,
      shouldShowProud: false,
      shouldShowBored: true,
      isVisible: true,
      expression: 'sleepy',
      moodState: 'bored',
      animationState: 'bored',
      felineBehavior: 'bored',
      statusLabel: 'Bored',
    };
  }

  // 7. Default attentive friendly state
  return {
    mood: 'curious',
    shouldSpin: false,
    isSevenDayStreakCelebration: false,
    shouldEncourageIdle: false,
    shouldShowProud: false,
    shouldShowBored: false,
    isVisible: true,
    expression: 'curious',
    moodState: 'curious',
    animationState: 'idle',
    felineBehavior: 'idle',
    statusLabel: 'Attentive',
  };
}
