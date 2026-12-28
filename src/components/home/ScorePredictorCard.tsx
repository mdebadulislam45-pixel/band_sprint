import React from 'react';
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  Compass,
  Headphones,
  Info,
  Mic,
  PenTool,
  TrendingUp
} from 'lucide-react';
import { DiagnosticSkill } from '../../services/diagnosticResultStore';
import { ScorePredictorResult } from '../../utils/scorePredictor';
import { audioManager } from '../../services/AudioManager';
import { SKILL_TREND_COLORS } from '../../utils/dashboardBlueprint';
import type { CanonicalNextAction } from '../../utils/smartSprintBrief';

interface ScorePredictorCardProps {
  predictor: ScorePredictorResult;
  onNavigate: (path: string) => void;
  /** Canonical first move — the predictor never pushes the diagnostic
   *  (or a weakest drill) ahead of resuming an unfinished attempt. */
  nextAction?: CanonicalNextAction;
}

const SKILL_ICONS: Record<DiagnosticSkill, typeof Headphones> = {
  listening: Headphones,
  reading: BookOpen,
  writing: PenTool,
  speaking: Mic
};

export const ScorePredictorCard: React.FC<ScorePredictorCardProps> = ({
  predictor,
  onNavigate,
  nextAction
}) => {
  const firstMove =
    nextAction && nextAction.kind !== 'diagnostic' ? nextAction : null;
  if (predictor.status === 'awaiting_baseline') {
    return (
      <section
        data-testid="dashboard-score-predictor"
        className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
              <TrendingUp className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>IELTS Score Predictor</span>
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              See your 4-skill estimated band &amp; weakest-skill drill
            </h2>
            <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
              {firstMove
                ? firstMove.predictorHeadline
                : 'Complete the ~10-minute diagnostic (estimate) or a full mock test to see your estimated overall band, estimated individual skill bands, and direct next-drill guidance.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {firstMove ? (
              <button
                type="button"
                data-testid="score-predictor-first-move-btn"
                onClick={() => {
                  audioManager.playUiClick('check');
                  onNavigate(firstMove.route);
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition"
              >
                <Compass className="w-4 h-4 text-[#F4A62A]" />
                <span>{firstMove.label}</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#F4A62A]" />
              </button>
            ) : (
              <button
                type="button"
                data-testid="score-predictor-start-diagnostic-btn"
                onClick={() => {
                  audioManager.playUiClick('check');
                  onNavigate('/learn/diagnostic');
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition"
              >
                <Compass className="w-4 h-4 text-[#F4A62A]" />
                <span>Start Diagnostic (~10 min est.)</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#F4A62A]" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                audioManager.playUiClick('soft');
                onNavigate('/practice/mock-tests');
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] font-semibold text-xs inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition"
            >
              <ClipboardCheck className="w-4 h-4 text-[#0F4C45] dark:text-[#6EE7B7]" />
              <span>Full Mock Tests</span>
            </button>
          </div>
        </div>

        <p
          data-testid="score-predictor-disclaimer"
          className="text-[11px] text-[#566664] dark:text-slate-400 flex items-center gap-1.5 pt-2 border-t border-[#EEF3F1] dark:border-[#1F8A70]/25"
        >
          <Info className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#6EE7B7] shrink-0" />
          <span>{predictor.disclaimer}</span>
        </p>
      </section>
    );
  }

  const weakest = predictor.weakestSkill;
  const overall = predictor.overallEstimate;
  const gap = predictor.gapToTarget;
  const onTarget = gap !== null && gap <= 0;

  return (
    <section
      data-testid="dashboard-score-predictor"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-6 space-y-5"
    >
      {/* Header + Overall Predicted Band */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#566664] dark:text-slate-400">
            <span className="font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>Score Predictor</span>
            </span>
            <span aria-hidden="true">·</span>
            <span data-testid="score-predictor-basis">{predictor.basisLabel}</span>
          </div>

          <h2 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            Estimated Band Readiness &amp; Weakest-Skill Focus
          </h2>

          <p
            data-testid="score-predictor-disclaimer"
            className="text-[11px] text-[#566664] dark:text-slate-400 flex items-center gap-1.5"
          >
            <Info className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#6EE7B7] shrink-0" />
            <span>{predictor.disclaimer}</span>
          </p>
        </div>

        {/* Overall Estimated Band Metric */}
        <div className="flex items-baseline sm:items-end sm:flex-col justify-between gap-2 shrink-0 sm:text-right">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400">
            Overall Estimate
          </div>
          <div className="flex items-baseline gap-2.5">
            <span
              data-testid="score-predictor-overall"
              className="font-mono text-3xl sm:text-4xl font-bold text-[#0F4C45] dark:text-[#6EE7B7] tabular-nums leading-none"
            >
              {overall !== null ? overall.toFixed(1) : '—'}
            </span>
            <span className="text-xs font-mono text-[#566664] dark:text-slate-400 tabular-nums">
              / {predictor.targetBand.toFixed(1)} goal
            </span>
          </div>
          <div className="text-[11px] font-mono font-semibold tabular-nums text-[#9B6314] dark:text-[#F4A62A]">
            {overall === null
              ? 'Assess all 4 skills for an overall estimate'
              : onTarget
                ? 'At target band'
                : `${(gap ?? 0).toFixed(1)} band below target`}
          </div>
        </div>
      </div>

      {firstMove && (firstMove.kind === 'resume' || firstMove.kind === 'due-reviews') && (
        <div
          data-testid="score-predictor-first-move"
          className="rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#0F4C45]/40 dark:border-[#1F8A70]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-xs text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed min-w-0">
            {firstMove.predictorHeadline}
          </p>
          <button
            type="button"
            data-testid="score-predictor-first-move-btn"
            onClick={() => {
              audioManager.playUiClick('check');
              onNavigate(firstMove.route);
            }}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            <span>{firstMove.label}</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#F4A62A]" />
          </button>
        </div>
      )}

      {/* Priority #1 Block: Weakest Skill First + Direct Next Recommended Drill */}
      {weakest && (
        <div
          data-testid="score-predictor-weakest-priority"
          className="rounded-xl bg-[#FEF6E8]/75 dark:bg-[#F4A62A]/10 border border-[#F4A62A]/55 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="font-bold uppercase tracking-wider text-[#9B6314] dark:text-[#F4A62A]">
                Weakest Skill First · Priority #1
              </span>
              <span aria-hidden="true" className="text-[#9B6314]/50 dark:text-[#F4A62A]/50">
                ·
              </span>
              <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1] tabular-nums">
                {weakest.label} Est. {weakest.estimatedBand.toFixed(1)}
              </span>
              {weakest.gapToTarget > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#9B6314]/50 dark:text-[#F4A62A]/50">
                    ·
                  </span>
                  <span className="text-[#9B6314] dark:text-[#F4A62A] tabular-nums">
                    -{weakest.gapToTarget.toFixed(1)} to target
                  </span>
                </>
              )}
            </div>

            <div className="font-display text-sm sm:text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              Next Recommended Drill: {weakest.nextDrill.label}
            </div>

            <p className="text-xs text-[#566664] dark:text-slate-300 leading-relaxed">
              {weakest.nextDrill.focusReason}
            </p>
          </div>

          <button
            type="button"
            data-testid="score-predictor-weakest-drill-btn"
            onClick={() => {
              audioManager.playUiClick('check');
              onNavigate(weakest.nextDrill.route);
            }}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            <span>{`Start ${weakest.label} Drill`}</span>
            <span className="font-mono text-[11px] text-[#F4A62A] tabular-nums">
              {weakest.nextDrill.durationLabel}
            </span>
            <ArrowRight className="w-4 h-4 text-[#F4A62A]" />
          </button>
        </div>
      )}

      {/* 4-Skill Estimated Bands Ordered Weakest First */}
      <div
        data-testid="score-predictor-skills-list"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {predictor.orderedSkills.map((item, idx) => {
          const Icon = SKILL_ICONS[item.skill];
          const pct = Math.min(100, Math.round((item.estimatedBand / predictor.targetBand) * 100));
          return (
            <button
              key={item.skill}
              type="button"
              data-testid={`score-predictor-skill-${item.skill}`}
              data-order-index={idx}
              onClick={() => {
                audioManager.playUiClick('soft');
                onNavigate(item.nextDrill.route);
              }}
              className={`p-3.5 rounded-xl border text-left flex flex-col justify-between gap-3 cursor-pointer transition group ${
                item.isWeakest
                  ? 'bg-[#FEF6E8]/45 dark:bg-[#F4A62A]/10 border-[#F4A62A]/55 hover:border-[#F4A62A]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45] dark:hover:border-[#1F8A70]'
              }`}
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-8 h-8 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center shrink-0"
                    style={{ color: SKILL_TREND_COLORS[item.skill] }}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1] truncate">
                      {item.label}
                    </div>
                    <div className="text-[10px] font-mono text-[#566664] dark:text-slate-400 truncate">
                      {item.isWeakest ? 'Weakest · #1 Focus' : item.sourceLabel}
                    </div>
                  </div>
                </div>

                <div className="font-mono text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1] tabular-nums shrink-0 leading-none">
                  {item.estimatedBand.toFixed(1)}
                </div>
              </div>

              <div className="space-y-1.5 w-full">
                <div className="w-full h-1.5 rounded-full bg-[#D3DDDA]/70 dark:bg-[#11201E] overflow-hidden">
                  <div
                    data-testid={`score-predictor-bar-${item.skill}`}
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: SKILL_TREND_COLORS[item.skill],
                      opacity: item.isWeakest ? 1 : 0.85
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-mono text-[#566664] dark:text-slate-400 tabular-nums">
                    Goal {predictor.targetBand.toFixed(1)}
                  </span>
                  <span className="font-semibold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1 group-hover:translate-x-0.5 transition">
                    <span>Next drill</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
