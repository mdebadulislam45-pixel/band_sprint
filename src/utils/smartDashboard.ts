/**
 * Smart dashboard + adaptive Barnaby logic (Parts A & E).
 *
 * Pure derivations over numbers the app already stores — weakest skill
 * (studentNumbers/scorePredictor), due reviews (Mistake Vault + Daily
 * Sprint queues), streak/activity (streakService via studentNumbers)
 * and the exam countdown (examDateStore). Nothing here invents a
 * number: an unknown weakest skill, an unset exam date or a missing
 * baseline stays null and the UI says so instead of showing a guess.
 *
 * Priority order for the next best action (first match wins):
 *   1. Resume an in-progress session (never lose started work)
 *   2. Clear due reviews (spaced repetition decays fastest)
 *   3. No baseline yet -> diagnostic (everything else is guessing)
 *   4. Weakest skill drill (urgency rises inside 14 days to exam)
 *   5. Streak at risk (active streak, nothing logged today)
 *   6. Daily goal not met yet
 *   7. Maintain: full mock inside 30 days, else study plan
 * The remaining signals are returned as secondary actions so streak /
 * countdown / weakest are always visible even when not primary.
 */

export type SmartSkill = 'listening' | 'reading' | 'writing' | 'speaking';

export const SKILL_LABEL: Record<SmartSkill, string> = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking'
};

export const SKILL_ROUTE: Record<SmartSkill, string> = {
  listening: '/practice/listening',
  reading: '/practice/reading',
  writing: '/practice/writing',
  speaking: '/practice/speaking'
};

export interface SmartDashboardInput {
  /** True only when a diagnostic or completed full mock backs the bands. */
  hasBaseline: boolean;
  weakestSkill: SmartSkill | null;
  /** Band for the weakest skill, null when not assessed. */
  weakestBand: number | null;
  /** Mistake Vault cards due now (studentNumbers.deriveVaultCounts). */
  dueVaultCount: number;
  /** Daily Sprint review cards due today (smartSprintBrief). */
  dueDailyReviewCount: number;
  streakDays: number;
  activeToday: boolean;
  todayMinutes: number;
  dailyGoalMinutes: number;
  /** Null when no exam date is set; negative when it has passed. */
  examDaysRemaining: number | null;
  examDateLabel: string | null;
  activeSession: { title: string; route: string } | null;
}

export type NextActionKind =
  | 'resume'
  | 'due-reviews'
  | 'diagnostic'
  | 'weakest-skill'
  | 'streak'
  | 'daily-goal'
  | 'maintain';

export interface NextBestAction {
  kind: NextActionKind;
  label: string;
  /** Why this, in plain words, citing only real stored numbers. */
  reason: string;
  route: string;
}

export type ExamUrgency = 'unset' | 'passed' | 'imminent' | 'soon' | 'planned';

export function examUrgency(daysRemaining: number | null): ExamUrgency {
  if (daysRemaining === null || !Number.isFinite(daysRemaining)) return 'unset';
  if (daysRemaining < 0) return 'passed';
  if (daysRemaining <= 7) return 'imminent';
  if (daysRemaining <= 30) return 'soon';
  return 'planned';
}

function safeCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function totalDueReviews(input: SmartDashboardInput): number {
  return safeCount(input.dueVaultCount) + safeCount(input.dueDailyReviewCount);
}

export function deriveNextBestAction(input: SmartDashboardInput): NextBestAction {
  const due = totalDueReviews(input);
  const urgency = examUrgency(input.examDaysRemaining);

  if (input.activeSession?.title && input.activeSession?.route) {
    return {
      kind: 'resume',
      label: `Resume ${input.activeSession.title}`,
      reason: 'You left this session unfinished — finishing it beats starting something new.',
      route: input.activeSession.route
    };
  }

  if (due > 0) {
    const parts: string[] = [];
    if (safeCount(input.dueDailyReviewCount) > 0) {
      parts.push(`${safeCount(input.dueDailyReviewCount)} Daily Sprint review ${input.dueDailyReviewCount === 1 ? 'card' : 'cards'} due today`);
    }
    if (safeCount(input.dueVaultCount) > 0) {
      parts.push(`${safeCount(input.dueVaultCount)} Mistake Vault ${input.dueVaultCount === 1 ? 'card' : 'cards'} due now`);
    }
    return {
      kind: 'due-reviews',
      label: `Clear ${due} due ${due === 1 ? 'review' : 'reviews'}`,
      reason: `${parts.join(' · ')}. Due reviews fade fastest, so they go first.`,
      route: safeCount(input.dueDailyReviewCount) > 0 ? '/learn/daily-sprint' : '/progress/mistakes'
    };
  }

  if (!input.hasBaseline) {
    return {
      kind: 'diagnostic',
      label: 'Start the 10-minute diagnostic',
      reason: 'No diagnostic or full mock yet, so there is no measured band to plan from.',
      route: '/learn/diagnostic'
    };
  }

  if (input.weakestSkill) {
    const label = SKILL_LABEL[input.weakestSkill];
    const bandText = input.weakestBand !== null && input.weakestBand > 0
      ? ` at Band ${input.weakestBand.toFixed(1)}`
      : '';
    const examText = urgency === 'imminent' || urgency === 'soon'
      ? ` With ${input.examDaysRemaining} ${input.examDaysRemaining === 1 ? 'day' : 'days'} to your exam, this is where marks move most.`
      : '';
    return {
      kind: 'weakest-skill',
      label: `Practise ${label} — your weakest skill`,
      reason: `${label} is your lowest measured skill${bandText}.${examText}`,
      route: SKILL_ROUTE[input.weakestSkill]
    };
  }

  if (safeCount(input.streakDays) > 0 && !input.activeToday) {
    return {
      kind: 'streak',
      label: `Keep your ${safeCount(input.streakDays)}-day streak alive`,
      reason: 'Nothing logged today yet — one short sprint keeps the streak going.',
      route: '/learn/daily-sprint'
    };
  }

  if (input.dailyGoalMinutes > 0 && input.todayMinutes < input.dailyGoalMinutes) {
    const left = Math.ceil(input.dailyGoalMinutes - Math.max(0, input.todayMinutes));
    return {
      kind: 'daily-goal',
      label: 'Finish today’s study goal',
      reason: `${Math.max(0, Math.round(input.todayMinutes))} of ${Math.round(input.dailyGoalMinutes)} minutes logged today — ${left} to go.`,
      route: '/learn/daily-sprint'
    };
  }

  if (urgency === 'imminent' || urgency === 'soon') {
    return {
      kind: 'maintain',
      label: 'Run a timed mock test',
      reason: `${input.examDaysRemaining} ${input.examDaysRemaining === 1 ? 'day' : 'days'} to your exam — timed conditions are the best rehearsal now.`,
      route: '/practice/mock-tests'
    };
  }

  return {
    kind: 'maintain',
    label: 'Open your study plan',
    reason: 'Reviews are clear and today’s goal is met — follow the plan for what is next.',
    route: '/learn/study-plan'
  };
}

export interface SecondarySignal {
  id: 'weakest' | 'due' | 'streak' | 'exam';
  label: string;
  value: string;
  detail: string;
  route: string | null;
}

/** The four signals behind the recommendation, honest when unknown. */
export function deriveSecondarySignals(input: SmartDashboardInput): SecondarySignal[] {
  const due = totalDueReviews(input);
  const urgency = examUrgency(input.examDaysRemaining);
  return [
    {
      id: 'weakest',
      label: 'Weakest skill',
      value: input.weakestSkill ? SKILL_LABEL[input.weakestSkill] : 'Not assessed',
      detail: input.weakestSkill
        ? input.weakestBand !== null && input.weakestBand > 0
          ? `Band ${input.weakestBand.toFixed(1)} measured`
          : 'From your survey — take the diagnostic to measure it'
        : 'Take the diagnostic to measure all four skills',
      route: input.weakestSkill ? SKILL_ROUTE[input.weakestSkill] : '/learn/diagnostic'
    },
    {
      id: 'due',
      label: 'Reviews due',
      value: due > 0 ? String(due) : 'None due',
      detail: due > 0
        ? `${safeCount(input.dueDailyReviewCount)} Daily Sprint · ${safeCount(input.dueVaultCount)} Mistake Vault`
        : 'Both review queues are clear',
      route: due > 0
        ? safeCount(input.dueDailyReviewCount) > 0 ? '/learn/daily-sprint' : '/progress/mistakes'
        : null
    },
    {
      id: 'streak',
      label: 'Study streak',
      value: safeCount(input.streakDays) > 0
        ? `${safeCount(input.streakDays)} ${input.streakDays === 1 ? 'day' : 'days'}`
        : 'No streak yet',
      detail: input.activeToday
        ? 'Studied today — streak safe'
        : safeCount(input.streakDays) > 0
          ? 'Nothing logged today yet'
          : 'Study today to start one',
      route: '/learn/daily-sprint'
    },
    {
      id: 'exam',
      label: 'Exam countdown',
      value: urgency === 'unset'
        ? 'Not set'
        : urgency === 'passed'
          ? 'Date passed'
          : `${input.examDaysRemaining} ${input.examDaysRemaining === 1 ? 'day' : 'days'}`,
      detail: urgency === 'unset'
        ? 'Set your exam date to plan backwards'
        : input.examDateLabel || 'Exam date saved',
      route: null
    }
  ];
}

export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'late-night';

export function timeOfDayBucket(hour: number): TimeOfDay {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 23) return 'evening';
  return 'late-night';
}

export interface BarnabyTip {
  /** Stable id — dismissal is scoped to this id + the local date. */
  id: string;
  headline: string;
  body: string;
  actionLabel: string | null;
  route: string | null;
  /** BarnabyAvatar state name; identity (purple fox/cat) never changes. */
  avatarState: 'teaching' | 'encouraging' | 'celebrating' | 'greeting' | 'sleeping';
}

/**
 * One adaptive tip from Barnaby. Same priority spirit as the next best
 * action, then time-of-day. Pure: pass the local hour in.
 */
export function deriveBarnabyTip(input: SmartDashboardInput, hour: number): BarnabyTip {
  const due = totalDueReviews(input);
  const urgency = examUrgency(input.examDaysRemaining);
  const bucket = timeOfDayBucket(hour);

  if (due > 0) {
    return {
      id: 'due-reviews',
      headline: `${due} ${due === 1 ? 'review is' : 'reviews are'} waiting for you`,
      body: 'A few minutes now locks them in. I will keep count — you just answer honestly.',
      actionLabel: 'Review now',
      route: safeCount(input.dueDailyReviewCount) > 0 ? '/learn/daily-sprint' : '/progress/mistakes',
      avatarState: 'teaching'
    };
  }
  if (!input.hasBaseline) {
    return {
      id: 'diagnostic',
      headline: 'Let’s find your real starting band',
      body: 'Ten minutes across all four skills, then I can point every session at what matters.',
      actionLabel: 'Start diagnostic',
      route: '/learn/diagnostic',
      avatarState: 'greeting'
    };
  }
  if (urgency === 'imminent' && input.weakestSkill) {
    return {
      id: 'exam-imminent-weakest',
      headline: `${input.examDaysRemaining} ${input.examDaysRemaining === 1 ? 'day' : 'days'} to go — ${SKILL_LABEL[input.weakestSkill]} first`,
      body: 'Short, timed practice on your weakest skill beats long untimed sessions this week.',
      actionLabel: `Practise ${SKILL_LABEL[input.weakestSkill]}`,
      route: SKILL_ROUTE[input.weakestSkill],
      avatarState: 'encouraging'
    };
  }
  if (safeCount(input.streakDays) >= 3 && !input.activeToday) {
    return {
      id: 'streak-risk',
      headline: `Your ${safeCount(input.streakDays)}-day streak needs today`,
      body: 'Even a five-minute sprint counts. Future you says thanks.',
      actionLabel: 'Quick sprint',
      route: '/learn/daily-sprint',
      avatarState: 'encouraging'
    };
  }
  if (input.weakestSkill) {
    const bandText = input.weakestBand !== null && input.weakestBand > 0
      ? ` (Band ${input.weakestBand.toFixed(1)})`
      : '';
    return {
      id: `weakest-${input.weakestSkill}`,
      headline: `${SKILL_LABEL[input.weakestSkill]} is where your next half-band hides`,
      body: `It is your lowest measured skill${bandText}. One focused drill today moves it most.`,
      actionLabel: `Practise ${SKILL_LABEL[input.weakestSkill]}`,
      route: SKILL_ROUTE[input.weakestSkill],
      avatarState: 'teaching'
    };
  }
  if (input.activeToday && input.dailyGoalMinutes > 0 && input.todayMinutes >= input.dailyGoalMinutes) {
    return {
      id: 'goal-met',
      headline: 'Today’s goal is done — nicely paced',
      body: 'Reviews are clear too. Rest, or peek at tomorrow’s plan if you are curious.',
      actionLabel: 'See study plan',
      route: '/learn/study-plan',
      avatarState: 'celebrating'
    };
  }
  switch (bucket) {
    case 'morning':
      return {
        id: 'morning',
        headline: 'Morning! Fresh brain, best retention',
        body: 'A short sprint now is worth more than a long one when you are tired.',
        actionLabel: 'Start a sprint',
        route: '/learn/daily-sprint',
        avatarState: 'greeting'
      };
    case 'afternoon':
      return {
        id: 'afternoon',
        headline: 'Afternoon dip? Keep it light',
        body: 'Vocabulary or a quick review round keeps momentum without draining you.',
        actionLabel: 'Light sprint',
        route: '/learn/daily-sprint',
        avatarState: 'encouraging'
      };
    case 'evening':
      return {
        id: 'evening',
        headline: 'Evening review settles the day’s learning',
        body: 'Ten calm minutes now and sleep does the memorising for you.',
        actionLabel: 'Evening sprint',
        route: '/learn/daily-sprint',
        avatarState: 'teaching'
      };
    default:
      return {
        id: 'late-night',
        headline: 'It is late — sleep is study too',
        body: 'Your streak and reviews will still be here tomorrow. Rest well.',
        actionLabel: null,
        route: null,
        avatarState: 'sleeping'
      };
  }
}
