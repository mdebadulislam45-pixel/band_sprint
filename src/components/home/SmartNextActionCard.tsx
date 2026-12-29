import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarClock, Flame, Layers, Target, X } from 'lucide-react';
import {
  deriveSecondarySignals,
  type SmartDashboardInput
} from '../../utils/smartDashboard';
import {
  deriveCanonicalNextAction,
  type CanonicalNextAction
} from '../../utils/smartSprintBrief';
import { audioManager } from '../../services/AudioManager';
import { CardHeader, EmptyState, SectionCard, SkeletonBlock } from '../common/DesignPrimitives';
import { UiSoundToggle } from '../common/UiSoundToggle';
import { GlowSpotlight, Magnetic } from '../common/PremiumEffects';
import {
  SPRINT_BUDGETS,
  type SprintBudgetMinutes
} from '../../utils/dashboardBlueprint';

// Barnaby's rig is heavy; lazy-load it so the dashboard chunk stays
// light. The skeleton circle keeps the layout from jumping (Part C).
const BarnabyAvatar = lazy(() =>
  import('../common/BarnabyAvatar').then((m) => ({ default: m.BarnabyAvatar }))
);

const TIP_DISMISSED_KEY = 'bandsprint_barnaby_tip_dismissed_v1';

function todayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const SIGNAL_ICONS = {
  weakest: Target,
  due: Layers,
  streak: Flame,
  exam: CalendarClock
} as const;

interface SmartNextActionCardProps {
  input: SmartDashboardInput;
  /** Canonical first move from Home (smartSprintBrief) — hero, Barnaby,
   *  predictor and Daily Sprint render this same object. */
  nextAction?: CanonicalNextAction;
  onNavigate: (path: string) => void;
  onOpenBandModal: () => void;
  /** Shared daily-goal budget — same state as the sprint plan below. */
  budget?: SprintBudgetMinutes;
  budgetOptions?: SprintBudgetMinutes[];
  onBudgetChange?: (budget: SprintBudgetMinutes) => void;
}

/**
 * Smart dashboard card (Part A) + adaptive Barnaby tip (Part E).
 * Every number comes from the caller's real derivations; unknown
 * values render as honest empty states, never invented figures.
 * Barnaby (purple fox/cat, identity unchanged) adapts his tip to the
 * weakest skill, due reviews, streak and time of day; the tip is
 * dismissible for the day and never renders during an exam.
 */
export const SmartNextActionCard: React.FC<SmartNextActionCardProps> = ({
  input,
  nextAction,
  onNavigate,
  onOpenBandModal,
  budget,
  budgetOptions,
  onBudgetChange
}) => {
  // Freshness tick: a dashboard left open must never show a stale
  // Barnaby chip (wrong time-of-day tip, yesterday's dismissal, old
  // due counts). Re-derive every 5 minutes and whenever the tab
  // regains focus/visibility.
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const refresh = () => setNowTick(Date.now());
    const interval = setInterval(refresh, 5 * 60 * 1000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const action = useMemo(
    () => nextAction ?? deriveCanonicalNextAction(input),
    [input, nextAction, nowTick]
  );
  const signals = useMemo(() => deriveSecondarySignals(input), [input, nowTick]);
  // Barnaby's tip IS the canonical action — never a competing first move
  // (it previously pushed due reviews / the diagnostic over a resume).
  const tip = useMemo(
    () => ({
      id: `canonical-${action.kind}`,
      headline: action.barnabyHeadline,
      body: action.barnabyBody,
      actionLabel: action.label,
      route: action.route as string | null,
      avatarState: (action.kind === 'maintain' ? 'celebrating' : 'teaching') as
        | 'teaching'
        | 'celebrating'
    }),
    [action]
  );
  const tipUpdatedLabel = new Date(nowTick).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  });

  const [examActive, setExamActive] = useState<boolean>(
    () => typeof window !== 'undefined' &&
      Boolean((window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__)
  );
  useEffect(() => {
    const onHide = () => setExamActive(true);
    const onShow = () => setExamActive(false);
    window.addEventListener('barnaby-float-hide', onHide);
    window.addEventListener('barnaby-float-show', onShow);
    return () => {
      window.removeEventListener('barnaby-float-hide', onHide);
      window.removeEventListener('barnaby-float-show', onShow);
    };
  }, []);

  const dismissId = `${todayKey(new Date(nowTick))}:${tip.id}`;
  const [dismissedId, setDismissedId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(TIP_DISMISSED_KEY);
    } catch {
      return null;
    }
  });
  const tipDismissed = dismissedId === dismissId;

  const dismissTip = () => {
    setDismissedId(dismissId);
    try {
      localStorage.setItem(TIP_DISMISSED_KEY, dismissId);
    } catch {}
  };
  const restoreTip = () => {
    setDismissedId(null);
    try {
      localStorage.removeItem(TIP_DISMISSED_KEY);
    } catch {}
  };

  // Pace follows the learner's own daily goal: a 60-minute learner
  // must not see a fixed 25-minute "maintain" estimate beside a
  // 60-minute plan (and a 15-minute learner must not see 25 either).
  const dailyGoal = input.dailyGoalMinutes > 0 ? input.dailyGoalMinutes : 25;
  const estMinutes =
    action.kind === 'diagnostic'
      ? 10
      : action.kind === 'due-reviews'
        ? Math.min(
            Math.max(25, dailyGoal),
            Math.max(5, input.dueVaultCount * 2 + input.dueDailyReviewCount)
          )
        : action.kind === 'maintain'
          ? dailyGoal
          : 15;

  const go = (route: string) => {
    audioManager.playUiClick('check');
    onNavigate(route);
  };

  return (
    <GlowSpotlight className="bs-hover-lift rounded-2xl">
    <SectionCard testId="smart-next-action-card" labelledBy="smart-next-action-title" className="space-y-4" barnabyAvoid>
      <div data-testid="up-next-hero" className="contents">
      <CardHeader
        eyebrow={`Up next · about ${estMinutes} min · your next best move`}
        title={action.label}
        titleId="smart-next-action-title"
        subtitle={action.reason}
        action={<UiSoundToggle className="w-full justify-between sm:w-auto sm:justify-start" />}
      />
      </div>

      {budget !== undefined && onBudgetChange && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-testid="up-next-budget">
          <span className="text-xs font-semibold text-[#566664] dark:text-slate-400">
            Time you have:
          </span>
          <div
            className="grid w-full grid-cols-3 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 overflow-hidden sm:inline-flex sm:w-auto sm:max-w-full"
            role="group"
            aria-label="Up next time budget in minutes"
          >
            {(budgetOptions && budgetOptions.length ? budgetOptions : SPRINT_BUDGETS).map((minutes) => (
              <button
                key={minutes}
                type="button"
                data-testid={`up-next-budget-${minutes}`}
                aria-pressed={budget === minutes}
                onClick={() => onBudgetChange(minutes)}
                className={`min-h-[44px] min-w-0 px-2 py-2 text-xs font-bold tabular-nums whitespace-nowrap cursor-pointer transition sm:px-3.5 ${
                  budget === minutes
                    ? 'bg-[#0F4C45] text-white'
                    : 'bg-white dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 hover:bg-[#EEF3F1] dark:hover:bg-[#17302C]'
                }`}
              >
                {minutes} min
              </button>
            ))}
          </div>
          <span className="min-w-0 text-[11px] leading-relaxed text-[#566664] dark:text-slate-400 sm:flex-1 sm:min-w-[220px]" data-testid="up-next-budget-fit">
            {estMinutes <= budget
              ? `Fits your ${budget}-minute budget (estimate). The plan below uses the same budget.`
              : `Longer than your ${budget}-minute budget — start it, or use the first item of the ${budget}-minute plan below.`}
          </span>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Magnetic className="w-full sm:w-auto">
          <button
            type="button"
            data-testid="smart-next-action-btn"
            onClick={() => go(action.route)}
            className="btn-primary bs-liquid-btn cursor-pointer min-h-[46px] w-full sm:w-auto"
          >
            <span>{action.label}</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </button>
        </Magnetic>
        {!input.hasBaseline && (
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Bands stay “Not assessed” until you measure them — no guessed numbers.
          </p>
        )}
      </div>

      {/* The four signals behind the recommendation */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        {signals.map((signal) => {
          const Icon = SIGNAL_ICONS[signal.id];
          const isExamUnset = signal.id === 'exam' && input.examDaysRemaining === null;
          const clickable = Boolean(signal.route) || isExamUnset;
          const body = (
            <>
              <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-[#566664] dark:text-slate-400">
                <Icon className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#6EE7B7] shrink-0" aria-hidden="true" />
                {signal.label}
              </span>
              <span className="block break-words text-base sm:text-lg font-bold font-mono tabular-nums text-[#0E1F1E] dark:text-[#EEF3F1] mt-0.5">
                {signal.value}
              </span>
              <span className="block break-words text-[11px] leading-tight text-[#566664] dark:text-slate-400 mt-0.5">
                {signal.detail}
                {isExamUnset ? ' · tap to set' : ''}
              </span>
            </>
          );
          const classes = 'bs-stat-tile text-left w-full min-w-0';
          return clickable ? (
            <button
              key={signal.id}
              type="button"
              data-testid={`smart-signal-${signal.id}`}
              onClick={() => (isExamUnset ? onOpenBandModal() : go(signal.route as string))}
              className={`${classes} cursor-pointer`}
            >
              {body}
            </button>
          ) : (
            <div key={signal.id} data-testid={`smart-signal-${signal.id}`} className={classes}>
              {body}
            </div>
          );
        })}
      </div>

      {/* Adaptive Barnaby tip — hidden in exams, dismissible for the day */}
      {!examActive && !tipDismissed && (
        <div
          data-testid="barnaby-adaptive-tip"
          className="flex items-start gap-2.5 sm:gap-3 rounded-xl bg-[#F3EEFA] dark:bg-[#1D1830] border border-[#C9B8EC]/60 dark:border-[#7C5CBF]/40 px-3.5 py-3"
        >
          <div className="shrink-0 w-11 h-11 sm:w-14 sm:h-14" aria-hidden="true">
            <Suspense fallback={<SkeletonBlock className="w-11 h-11 sm:w-14 sm:h-14 rounded-full" />}>
              <BarnabyAvatar state={tip.avatarState} size="sm" framed="circle" />
            </Suspense>
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#5B3FA8] dark:text-[#C9B8EC] flex flex-wrap items-center gap-2">
              <span>Barnaby says</span>
              <span
                data-testid="barnaby-tip-freshness-chip"
                className="normal-case tracking-normal font-semibold text-[10px] px-1.5 py-0.5 rounded-full bg-white/70 dark:bg-white/10 text-[#5B3FA8] dark:text-[#C9B8EC] tabular-nums"
                title="Barnaby re-checks your due reviews, streak and time of day every 5 minutes"
              >
                updated {tipUpdatedLabel}
              </span>
            </p>
            <p className="text-sm font-bold text-[#2A1E4F] dark:text-[#EDE7FB] leading-snug">
              {tip.headline}
            </p>
            <p className="text-xs text-[#4A3D75] dark:text-[#C9B8EC] leading-relaxed">{tip.body}</p>
            {tip.actionLabel && tip.route && (
              <button
                type="button"
                data-testid="barnaby-tip-action"
                onClick={() => go(tip.route as string)}
                className="mt-1 inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg bg-[#5B3FA8] hover:bg-[#4A338A] text-white text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4A62A]"
              >
                {tip.actionLabel}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label="Dismiss Barnaby’s tip for today"
            data-testid="barnaby-tip-dismiss"
            onClick={dismissTip}
            className="shrink-0 w-11 h-11 -m-1 flex items-center justify-center rounded-lg text-[#5B3FA8] dark:text-[#C9B8EC] hover:bg-white/60 dark:hover:bg-white/10 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FA8]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
      {!examActive && tipDismissed && (
        <p className="text-[11px] text-[#566664] dark:text-slate-400">
          Barnaby’s tip dismissed for today.{' '}
          <button
            type="button"
            onClick={restoreTip}
            className="font-semibold underline underline-offset-2 cursor-pointer min-h-[44px] px-1"
          >
            Show it again
          </button>
        </p>
      )}

      {!input.hasBaseline && totalSignalsEmpty(input) && (
        <EmptyState
          title="Nothing measured yet — and that is fine"
          body="Your dashboard fills in from real practice: diagnostic bands, due reviews, streak and exam countdown. Nothing here is estimated before you start."
          actionLabel="Start the diagnostic"
          onAction={() => go('/learn/diagnostic')}
        />
      )}
    </SectionCard>
    </GlowSpotlight>
  );
};

function totalSignalsEmpty(input: SmartDashboardInput): boolean {
  return (
    input.dueVaultCount === 0 &&
    input.dueDailyReviewCount === 0 &&
    input.streakDays === 0 &&
    input.examDaysRemaining === null &&
    !input.activeSession
  );
}
