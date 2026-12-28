import React from 'react';
import { Gauge } from 'lucide-react';
import { SmartSprintIntelligenceReport } from '../../utils/adaptiveLearningPath';

export interface DailyProgressSummary {
  /** Recorded completion so far today — never a forecast. */
  currentCompletionPct: number;
  completedTargets: number;
  totalTargets: number;
  remainingTargets: number;
}

export function computeDailyProgressSummary(
  intelligence: SmartSprintIntelligenceReport
): DailyProgressSummary {
  return {
    currentCompletionPct: Math.max(
      0,
      Math.min(100, Math.round(intelligence.todayCompletionPct))
    ),
    completedTargets: Math.max(0, intelligence.completedTargetsToday),
    totalTargets: Math.max(0, intelligence.totalTargetsToday),
    remainingTargets: Math.max(0, intelligence.adjustedRemainingTargets)
  };
}

interface SprintVelocityGaugeProps {
  intelligence: SmartSprintIntelligenceReport;
}

/**
 * Semi-circular gauge of today's recorded Daily Sprint completion.
 * It shows only what has actually been done — no predicted
 * end-of-day percentage, no pace verdict.
 */
export const SprintVelocityGauge: React.FC<SprintVelocityGaugeProps> = ({ intelligence }) => {
  const summary = computeDailyProgressSummary(intelligence);

  const radius = 84;
  const cx = 112;
  const cy = 104;
  const arcLength = Math.PI * radius;
  const currentDashOffset = arcLength * (1 - summary.currentCompletionPct / 100);

  return (
    <div
      data-testid="sprint-velocity-gauge"
      className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25 flex flex-col justify-between gap-3"
    >
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#566664] dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
          <Gauge className="w-3.5 h-3.5 text-[#F4A62A]" />
          <span>Today Done So Far</span>
        </span>
        <span className="font-semibold">Recorded, not forecast</span>
      </div>

      <div className="flex flex-col items-center">
        <svg
          viewBox="0 0 224 122"
          className="w-full max-w-[224px] h-auto overflow-visible"
          role="img"
          aria-label={`${summary.currentCompletionPct} percent of today's plan done so far at ${intelligence.difficultyLabel} difficulty`}
        >
          <path
            d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
            fill="none"
            stroke="currentColor"
            className="text-[#DDE6E3] dark:text-[#162B28]"
            strokeWidth="14"
            strokeLinecap="round"
          />
          <path
            d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
            fill="none"
            stroke="#0F4C45"
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={arcLength}
            strokeDashoffset={currentDashOffset}
            className="transition-all duration-500"
          />
          <text x={cx - radius} y={cy + 16} textAnchor="middle" className="fill-slate-400 text-[9px] font-mono">
            0%
          </text>
          <text x={cx} y={cy - radius - 8} textAnchor="middle" className="fill-slate-400 text-[9px] font-mono">
            50%
          </text>
          <text x={cx + radius} y={cy + 16} textAnchor="middle" className="fill-slate-400 text-[9px] font-mono">
            100%
          </text>
          <text
            x={cx}
            y={cy - 22}
            textAnchor="middle"
            className="fill-[#0E1F1E] dark:fill-white font-mono text-[26px] font-bold"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {summary.currentCompletionPct}%
          </text>
          <text
            x={cx}
            y={cy - 7}
            textAnchor="middle"
            className="fill-[#566664] dark:fill-slate-400 text-[10px] font-medium"
          >
            Done so far today
          </text>
        </svg>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#D3DDDA]/70 dark:border-[#1F8A70]/20 text-center">
        <div>
          <div className="text-[10px] text-[#566664] dark:text-slate-400">Targets done</div>
          <div className="font-mono text-xs font-bold text-[#0E1F1E] dark:text-white tabular-nums">
            {summary.completedTargets}/{summary.totalTargets}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[#566664] dark:text-slate-400">Difficulty</div>
          <div className="font-mono text-xs font-bold text-[#0F4C45] dark:text-[#6EE7B7] capitalize">
            {intelligence.activeDifficulty}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-[#566664] dark:text-slate-400">Remaining</div>
          <div className="font-mono text-xs font-bold text-[#0E1F1E] dark:text-white tabular-nums">
            {summary.remainingTargets === 0 ? 'Done' : summary.remainingTargets}
          </div>
        </div>
      </div>
    </div>
  );
};
