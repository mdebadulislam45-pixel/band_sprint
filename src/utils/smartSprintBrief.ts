/**
 * Smart Sprint brief (weakest skill, recommended tab/preset, coach headline).
 * Split out of smartSprintEngine so Home/Study Plan can use it without
 * pulling the Daily Sprint content pools (incl. the ~2,000-item expanded
 * lexical pool) into their chunks.
 */
import { loadDiagnosticResult, DiagnosticSkill } from '../services/diagnosticResultStore';
import { loadOnboardingSurvey, WEAK_SKILL_META } from '../services/onboardingSurveyStore';
import { getMistakes } from './vaultStorage';
import { aggregateExamHistory } from './historyAggregation';
import {
  deriveActivitySummary,
  deriveDailyMinutes,
  derivePlanPercent,
  deriveVaultCounts,
  DUE_LABELS
} from './studentNumbers';
import { getStreakState } from '../services/streakService';
import {
  deriveNextBestAction,
  type NextBestAction,
  type SmartDashboardInput
} from './smartDashboard';
import {
  applySavedPracticeResume,
  collectSavedPracticeSessions
} from './savedPracticeSessions';
import {
  DailySprintProgressState,
  getTodayDateKey,
  isReviewItemDueToday,
  DAILY_QUOTA_COUNTS
} from './dailySprintProgressStore';
import { UserProfile } from '../types';

export type SmartSprintTabId = 'vocabulary' | 'idioms' | 'phrases' | 'spelling' | 'grammar';

/**
 * THE canonical next-best-action. Dashboard hero, Up Next, Barnaby's
 * tip, the Score Predictor CTA and the Daily Sprint header all render
 * this one derivation, so they can never push different first moves
 * (previously Up Next said "resume Set 16" while Barnaby/predictor
 * pushed the diagnostic and Daily Sprint pushed a spelling sprint).
 * Priority lives in smartDashboard.deriveNextBestAction: an
 * unfinished attempt (resume) always wins, then due reviews, then
 * the diagnostic when there is no baseline.
 */
export interface CanonicalNextAction extends NextBestAction {
  /** Barnaby tip headline — same recommendation, Barnaby's voice. */
  barnabyHeadline: string;
  barnabyBody: string;
  /** Daily Sprint header line — sprint focus is explicitly second. */
  dailySprintHeadline: string;
  /** Score Predictor line — diagnostic never outranks a resume. */
  predictorHeadline: string;
}

export function deriveCanonicalNextAction(
  input: SmartDashboardInput,
  opts: { sprintTabLabel?: string | null } = {}
): CanonicalNextAction {
  const action = deriveNextBestAction(input);
  const tab = opts.sprintTabLabel
    ? `${opts.sprintTabLabel.charAt(0).toUpperCase()}${opts.sprintTabLabel.slice(1)}`
    : null;
  const sprintAfter = tab ? `then today's ${tab} sprint` : `then today's Daily Sprint`;
  switch (action.kind) {
    case 'resume':
      return {
        ...action,
        barnabyHeadline: `First move: ${action.label}`,
        barnabyBody: `${action.reason} The diagnostic and sprint drills wait until this is finished.`,
        dailySprintHeadline: `First: ${action.label} — ${sprintAfter}.`,
        predictorHeadline: `First move: ${action.label}. A diagnostic can wait until this attempt is finished.`
      };
    case 'due-reviews':
      return {
        ...action,
        barnabyHeadline: `First move: ${action.label}`,
        barnabyBody: action.reason,
        dailySprintHeadline: `First: ${action.label} — ${sprintAfter}.`,
        predictorHeadline: `First move: ${action.label}. ${action.reason}`
      };
    case 'diagnostic':
      return {
        ...action,
        barnabyHeadline: `First move: ${action.label}`,
        barnabyBody: `${action.reason} Then every drill can target your real weakest skill.`,
        dailySprintHeadline: `First: ${action.label} — ${sprintAfter}.`,
        predictorHeadline: `First move: ${action.label}. ${action.reason}`
      };
    default:
      return {
        ...action,
        barnabyHeadline: `First move: ${action.label}`,
        barnabyBody: action.reason,
        dailySprintHeadline:
          action.route === '/learn/daily-sprint'
            ? `First: ${action.label}. ${action.reason}`
            : `First: ${action.label} — ${sprintAfter}.`,
        predictorHeadline: `First move: ${action.label}. ${action.reason}`
      };
  }
}

export interface SmartSprintBrief {
  dateKey: string;
  weakestSkill: DiagnosticSkill | null;
  weakestLabel: string;
  recommendedPreset: '15_5' | '25_5' | '50_10';
  recommendedPresetReason: string;
  recommendedTab: SmartSprintTabId;
  recommendedTabReason: string;
  coachHeadline: string;
  /** Canonical first move — shared by hero/Up Next/Barnaby/predictor/Daily Sprint. */
  nextAction: CanonicalNextAction;
  dueReviewCount: number;
  vaultMistakeCount: number;
  dailyGoalMinutes: number;
  todayReadinessPct: number;
}


export function computeSmartSprintBrief(
  user: UserProfile | null | undefined,
  sprintState: DailySprintProgressState
): SmartSprintBrief {
  const diagnostic = loadDiagnosticResult();
  const survey = loadOnboardingSurvey();
  const agg = aggregateExamHistory(user?.progress?.examHistory || []);
  const dateKey = getTodayDateKey();

  // Weakest ASSESSED skill only (exam history / diagnostic scores).
  // Unassessed = null: no invented Writing default, and a survey
  // self-report is a preference, not evidence of weakness.
  const skillPairs: Array<[DiagnosticSkill, number | null]> = [
    ['listening', agg.skills.listening.latest ?? diagnostic?.scores?.listening ?? null],
    ['reading', agg.skills.reading.latest ?? diagnostic?.scores?.reading ?? null],
    ['writing', agg.skills.writing.latest ?? diagnostic?.scores?.writing ?? null],
    ['speaking', agg.skills.speaking.latest ?? diagnostic?.scores?.speaking ?? null]
  ];
  const scored = skillPairs.filter((pair): pair is [DiagnosticSkill, number] => pair[1] !== null);
  let weakestSkill: DiagnosticSkill | null = null;
  if (scored.length > 0) {
    scored.sort((a, b) => a[1] - b[1]);
    weakestSkill = scored[0][0];
  }

  const weakestLabel = weakestSkill ? WEAK_SKILL_META[weakestSkill]?.label || weakestSkill : 'Not assessed yet';

  let vaultMistakeCount = 0;
  let dueVaultCount = 0;
  let topVaultModule: string | null = null;
  try {
    const allMistakes = getMistakes();
    dueVaultCount = deriveVaultCounts(allMistakes).due;
    const unresolved = allMistakes.filter((m) => !m.mastered);
    vaultMistakeCount = unresolved.length;
    if (unresolved.length > 0) {
      const counts: Record<string, number> = {};
      unresolved.forEach((m) => {
        counts[m.module] = (counts[m.module] || 0) + 1;
      });
      topVaultModule = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    }
  } catch {}

  const dueReviewCount = sprintState.reviewQueueIds.filter((id) =>
    isReviewItemDueToday(sprintState.reviewSchedule[id])
  ).length;

  const dailyGoalMinutes = deriveDailyMinutes({
    diagnosticDailyMinutes: diagnostic?.dailyMinutes,
    profileDailyMinutes: user?.progress?.dailyMinutes,
    surveyDailyMinutes: survey?.dailyMinutes
  });

  // Smart Pomodoro Preset recommendation
  let recommendedPreset: SmartSprintBrief['recommendedPreset'] = '25_5';
  let recommendedPresetReason = '25/5 classic focus rhythm matches balanced IELTS retention.';
  if (dailyGoalMinutes <= 25 || dueReviewCount >= 5) {
    recommendedPreset = '15_5';
    recommendedPresetReason =
      dueReviewCount >= 5
        ? `${DUE_LABELS.dailyReview(dueReviewCount)} — a sharp 15m warm-up clears backlog fast.`
        : `Matches your ${dailyGoalMinutes}m/day pace without fatigue.`;
  } else if (dailyGoalMinutes >= 60) {
    recommendedPreset = '50_10';
    recommendedPresetReason = `Deep 50m block aligned to your ${dailyGoalMinutes}m/day Band target.`;
  }

  // Smart Tab Priority based on Weakest Skill + Top Mistake Vault Pattern
  let recommendedTab: SmartSprintTabId = 'vocabulary';
  let recommendedTabReason = 'Boost Lexical Resource across Writing & Speaking.';
  if (weakestSkill === 'writing' || topVaultModule === 'writing') {
    recommendedTab = 'grammar';
    recommendedTabReason = 'Writing priority: lock in Band 8+ grammar & cohesion fixes first.';
  } else if (weakestSkill === 'listening' || topVaultModule === 'listening') {
    recommendedTab = 'spelling';
    recommendedTabReason = 'Listening priority: eliminate double-letter & silent-letter spelling losses.';
  } else if (weakestSkill === 'speaking' || topVaultModule === 'speaking') {
    recommendedTab = 'idioms';
    recommendedTabReason = 'Speaking priority: practise natural Part 2 & 3 idioms with audio.';
  } else if (weakestSkill === 'reading' || topVaultModule === 'reading') {
    recommendedTab = 'vocabulary';
    recommendedTabReason = 'Reading priority: master C1 academic synonyms for TFNG & paraphrasing.';
  }

  // Canonical first move (see deriveCanonicalNextAction): resume an
  // unfinished attempt beats due reviews, the diagnostic and any
  // sprint tab. The sprint tab is only ever the follow-up, never a
  // competing "first" — that conflict is what this replaces.
  const profileActive = user?.progress?.activeSession;
  const topSaved = (() => {
    try {
      return collectSavedPracticeSessions(undefined, user?.id)[0] || null;
    } catch {
      return null;
    }
  })();
  const activity = (() => {
    try {
      return deriveActivitySummary({
        streakState: getStreakState(),
        examHistory: user?.progress?.examHistory || []
      });
    } catch {
      return { streakDays: 0, activeToday: false, todayMinutes: 0 };
    }
  })();
  const weakestBand = weakestSkill
    ? skillPairs.find(([skill]) => skill === weakestSkill)?.[1] ?? null
    : null;
  const nextAction = deriveCanonicalNextAction(
    {
      hasBaseline: Boolean(diagnostic) || agg.completedFullMockCount > 0,
      weakestSkill: weakestSkill || diagnostic?.weakest || null,
      weakestBand,
      dueVaultCount,
      dueDailyReviewCount: dueReviewCount,
      streakDays: activity.streakDays,
      activeToday: activity.activeToday,
      todayMinutes: activity.todayMinutes,
      dailyGoalMinutes,
      examDaysRemaining: null,
      examDateLabel: null,
      activeSession:
        profileActive?.title && profileActive?.module
          ? { title: profileActive.title, route: profileActive.module }
          : topSaved
            ? {
                title: `${topSaved.skillLabel} ${topSaved.title}`,
                route: applySavedPracticeResume(topSaved, null)
              }
            : null
    },
    { sprintTabLabel: recommendedTab }
  );

  const coachHeadline =
    nextAction.kind === 'resume'
      ? nextAction.dailySprintHeadline
      : `${nextAction.dailySprintHeadline} ${recommendedTabReason}`;

  // Compute today's smart readiness percentage (Pomodoro + Targets + Clear SR Queue)
  const quotaTargetCount = DAILY_QUOTA_COUNTS[sprintState.quotaTier].total;
  const doneCount =
    (sprintState.masteredTodayIds ?? []).length +
    sprintState.masteredIdiomIds.length +
    sprintState.masteredPhraseIds.length +
    sprintState.masteredSpellingIds.length +
    sprintState.masteredGrammarIds.length;
  // One plan-% formula (studentNumbers.derivePlanPercent): finishing the
  // day's items and focus goal reaches 100 — no optional-exam cap at 80.
  const todayReadinessPct = derivePlanPercent([
    { done: doneCount, total: quotaTargetCount },
    { done: sprintState.pomodoroFocusMinutesLogged, total: Math.max(15, dailyGoalMinutes) }
  ]);

  return {
    dateKey,
    weakestSkill,
    weakestLabel,
    recommendedPreset,
    recommendedPresetReason,
    recommendedTab,
    recommendedTabReason,
    coachHeadline,
    nextAction,
    dueReviewCount,
    vaultMistakeCount,
    dailyGoalMinutes,
    todayReadinessPct
  };
}
