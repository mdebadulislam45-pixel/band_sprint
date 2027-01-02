import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { REWARD_AMBER, type TodayPlanStep } from '../../utils/creativeBundle';
import { CARD_CLASS } from './shared';

export type { TodayPlanStep };

export interface TodaysPlanProps {
  /** The 4 steps from deriveTodayPlan. */
  steps: TodayPlanStep[];
  onNavigate?: (href: string) => void;
  title?: string;
  className?: string;
}

/**
 * Today's Plan — 4 checkpoint rows with deep links. Done checks are
 * amber (reward-only); everything else stays pine/slate.
 */
export const TodaysPlan: React.FC<TodaysPlanProps> = ({ steps, onNavigate, title, className }) => {
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section className={`${CARD_CLASS} ${className ?? ''}`} aria-label={title ?? "Today's plan"}>
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
          {title ?? "Today's plan"}
        </h3>
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
          {doneCount}/{steps.length} done
        </span>
      </div>

      <ol className="space-y-2">
        {steps.map((step, i) => {
          const inner = (
            <>
              <span
                aria-hidden="true"
                className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center border-2 text-xs font-black tabular-nums ${
                  step.done ? '' : 'border-slate-300 dark:border-slate-600'
                }`}
                style={
                  step.done
                    ? { backgroundColor: REWARD_AMBER, borderColor: REWARD_AMBER, color: '#3A2703' }
                    : undefined
                }
              >
                {step.done ? (
                  <Check className="w-4 h-4" strokeWidth={3} />
                ) : (
                  <span className="text-[#0F4C45] dark:text-emerald-300">{i + 1}</span>
                )}
              </span>
              <span className="flex-1 min-w-0">
                <span
                  className={`block text-sm font-semibold leading-snug ${
                    step.done
                      ? 'text-slate-400 dark:text-slate-500 line-through decoration-2'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {step.label}
                </span>
                <span lang="bn" className="block text-xs text-slate-500 dark:text-slate-400 leading-snug">
                  {step.bangla}
                </span>
                {step.detail && (
                  <span className="block text-xs text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                    {step.detail}
                  </span>
                )}
              </span>
              <ChevronRight
                aria-hidden="true"
                className="shrink-0 w-4 h-4 text-slate-400 dark:text-slate-500"
              />
            </>
          );
          const rowClass =
            'flex items-center gap-3 w-full min-h-[44px] rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-3 py-2.5 text-left transition-colors hover:border-[#0F4C45]/40 dark:hover:border-emerald-500/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-emerald-400';
          const aria = `${step.label}${step.done ? ' (done)' : ''}`;
          return (
            <li key={step.id}>
              {onNavigate ? (
                <button type="button" className={rowClass} aria-label={aria} onClick={() => onNavigate(step.href)}>
                  {inner}
                </button>
              ) : (
                <a href={step.href} className={rowClass} aria-label={aria}>
                  {inner}
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};

export default TodaysPlan;
