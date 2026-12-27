import React, { useMemo } from 'react';
import { Calendar, Compass, ArrowUpRight } from 'lucide-react';
import {
  calculateDaysUntilExam,
  formatExamDateLabel,
} from '../../services/examDateStore';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';

export interface ExamRunwayPoint {
  label: string;
  projectedBand: number;
  /** Honest uncertainty band around the scenario line. */
  projectedLow: number;
  projectedHigh: number;
  targetBand: number;
}

export interface ExamRunwayPlan {
  daysUntilExam: number | null;
  phaseName: 'Foundation Build' | 'Consolidation' | 'Peak Mock Taper' | 'Final 7-Day Sharpening';
  mockRatioPct: number;
  skillDrillRatioPct: number;
  weeklyFullMocks: number;
  dailyFocusMinutes: number;
  suggestedLoadMinutes: number;
  strategyNote: string;
  trajectoryPoints: ExamRunwayPoint[];
}

export function computeExamRunwayPlan(params: {
  examDate?: string | null;
  currentBand: number | null;
  targetBand: number;
  streakDays: number;
  /** Learner's own stored daily target (studentNumbers.deriveDailyMinutes). */
  dailyMinutes?: number;
}): ExamRunwayPlan {
  const target = Math.max(5.5, Math.min(9.0, params.targetBand || 7.5));
  // No baseline, no trajectory: never invent a starting band.
  const baseline = params.currentBand;

  const daysUntil = calculateDaysUntilExam(params.examDate ?? null);

  let phaseName: ExamRunwayPlan['phaseName'] = 'Foundation Build';
  let mockRatioPct = 25;
  let skillDrillRatioPct = 75;
  let weeklyFullMocks = 1;
  let suggestedLoadMinutes = 45;
  let strategyNote =
    'Prioritize targeted Mistake Vault repair, C1 collocations, and single-section accuracy before scaling mock volume.';

  if (daysUntil !== null && daysUntil <= 7) {
    phaseName = 'Final 7-Day Sharpening';
    mockRatioPct = 60;
    skillDrillRatioPct = 40;
    weeklyFullMocks = 2;
    suggestedLoadMinutes = 60;
    strategyNote =
      'Switch to strict CD-IELTS timed conditions, review your top 2 recurring Vault traps, and avoid cramming brand-new vocab lists.';
  } else if (daysUntil !== null && daysUntil <= 14) {
    phaseName = 'Peak Mock Taper';
    mockRatioPct = 55;
    skillDrillRatioPct = 45;
    weeklyFullMocks = 3;
    suggestedLoadMinutes = 75;
    strategyNote =
      'Peak exam-stamina phase: run 3 full timed sittings per week and audit every Reading/Listening miss by distractor root cause.';
  } else if (daysUntil !== null && daysUntil <= 30) {
    phaseName = 'Consolidation';
    mockRatioPct = 40;
    skillDrillRatioPct = 60;
    weeklyFullMocks = 2;
    suggestedLoadMinutes = 60;
    strategyNote =
      'Balance 2 timed mock sittings per week with high-frequency grammar, Writing Task 2 structure, and Part 2/3 speaking stress drills.';
  }

  const horizonDays = daysUntil !== null ? Math.max(7, Math.min(60, daysUntil)) : 30;
  const steps = 6;
  const trajectoryPoints: ExamRunwayPoint[] = [];
  if (baseline !== null) {
    const gap = Math.max(0, target - baseline);
    // Scenario, not a promise: gain is capped by a defensible rate
    // (<=0.5 band per 30 days at full adherence, scaled by daily minutes
    // and recent consistency) instead of closing 100% of the gap by
    // construction. The endpoint can therefore fall short of target.
    const dailyMinutes =
      typeof params.dailyMinutes === 'number' && params.dailyMinutes > 0
        ? params.dailyMinutes
        : suggestedLoadMinutes;
    const adherence =
      Math.min(1, dailyMinutes / 60) *
      (params.streakDays >= 7 ? 1.0 : params.streakDays >= 3 ? 0.85 : 0.7);
    const maxGain = Math.min(gap, (0.5 / 30) * horizonDays * adherence);
    for (let i = 0; i <= steps; i++) {
      const progressRatio = i / steps;
      const eased = 1 - Math.pow(1 - progressRatio, 1.45);
      const projected = Math.min(9.0, Number((baseline + maxGain * eased).toFixed(2)));
      const spread = 0.25 * progressRatio;
      const dayOffset = Math.round(horizonDays * progressRatio);
      const label =
        i === 0 ? 'Today' : i === steps ? (daysUntil !== null ? 'Exam Day' : `Day ${horizonDays}`) : `D+${dayOffset}`;
      trajectoryPoints.push({
        label,
        projectedBand: projected,
        projectedLow: Number(Math.max(baseline, projected - spread).toFixed(2)),
        projectedHigh: Number(Math.min(9.0, projected + spread).toFixed(2)),
        targetBand: target
      });
    }
  }

  return {
    daysUntilExam: daysUntil,
    phaseName,
    mockRatioPct,
    skillDrillRatioPct,
    weeklyFullMocks,
    dailyFocusMinutes:
      typeof params.dailyMinutes === 'number' && params.dailyMinutes > 0
        ? Math.round(params.dailyMinutes)
        : suggestedLoadMinutes,
    suggestedLoadMinutes,
    strategyNote,
    trajectoryPoints
  };
}

interface ExamReadinessCurveCardProps {
  examDate?: string | null;
  currentBand: number | null;
  targetBand: number;
  streakDays: number;
  dailyMinutes?: number;
  onNavigate: (path: string) => void;
  onOpenBandModal: () => void;
}

export const ExamReadinessCurveCard: React.FC<ExamReadinessCurveCardProps> = ({
  examDate,
  currentBand,
  targetBand,
  streakDays,
  dailyMinutes,
  onNavigate,
  onOpenBandModal
}) => {
  const plan = useMemo(
    () =>
      computeExamRunwayPlan({
        examDate,
        currentBand,
        targetBand,
        streakDays,
        dailyMinutes
      }),
    [examDate, currentBand, targetBand, streakDays, dailyMinutes]
  );

  const formattedExamDate = formatExamDateLabel(examDate ?? null);

  // No baseline, no forecast (Phase A1): never invent a starting band.
  if (currentBand === null) {
    return (
      <section
        data-testid="exam-readiness-curve-card"
        className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#566664] dark:text-slate-400">
          <span className="font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1">
            <Compass className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Exam readiness scenario</span>
          </span>
        </div>
        <h3 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
          Complete a diagnostic or full mock to see your readiness
        </h3>
        <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed max-w-2xl">
          Your exam-day forecast appears here once a ~10-minute diagnostic (estimate) or a full mock
          establishes your current band — we never guess a starting score.
          {plan.daysUntilExam !== null
            ? ` Exam date: ${formattedExamDate} (${plan.daysUntilExam}d left).`
            : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onNavigate('/practice/mock-tests')}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            <span>Take the diagnostic or a full mock</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenBandModal}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            <Calendar className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>{plan.daysUntilExam !== null ? 'Update Exam Date' : 'Set Exam Date'}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      data-testid="exam-readiness-curve-card"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#566664] dark:text-slate-400">
            <span className="font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1">
              <Compass className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>Exam readiness scenario</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#0E1F1E] dark:text-white">{plan.phaseName}</span>
          </div>
          <h3 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            {plan.daysUntilExam !== null
              ? `${formattedExamDate} (${plan.daysUntilExam}d left) — auto-calibrated study split`
              : examDate
              ? `${formattedExamDate} (Passed) — 30-day default forecast`
              : 'Exam Date: Not scheduled — 30-day default forecast'}
          </h3>
          <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed max-w-2xl">
            {plan.strategyNote}
          </p>
          <p className="text-[11px] text-[#566664] dark:text-slate-400">
            Forecast basis: current Band {currentBand.toFixed(1)} → target Band{' '}
            {targetBand.toFixed(1)}
            {plan.daysUntilExam !== null ? ` over ${plan.daysUntilExam} days` : ' over 30 days'}.
            Scenario at a capped gain rate (≤0.5 band per 30 days at full adherence) — not a prediction or a guaranteed result.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenBandModal}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition"
        >
          <Calendar className="w-3.5 h-3.5 text-[#F4A62A]" />
          <span>{plan.daysUntilExam !== null ? 'Update Exam Date' : 'Set Exam Date'}</span>
        </button>
      </div>

      {/* Auto-Recalibrated Study Ratio Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25 text-xs">
        <div>
          <div className="text-[10px] font-mono uppercase text-[#566664] dark:text-slate-400">
            Mock vs. Drill Split
          </div>
          <div className="font-mono text-sm font-bold text-[#0E1F1E] dark:text-white tabular-nums mt-0.5">
            {plan.mockRatioPct}% mocks / {plan.skillDrillRatioPct}% drills
          </div>
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase text-[#566664] dark:text-slate-400">
            Weekly Full Mocks
          </div>
          <div className="font-mono text-sm font-bold text-[#0F4C45] dark:text-[#6EE7B7] tabular-nums mt-0.5">
            {plan.weeklyFullMocks} / week
          </div>
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase text-[#566664] dark:text-slate-400">
            Your Daily Target
          </div>
          <div className="font-mono text-sm font-bold text-[#0E1F1E] dark:text-white tabular-nums mt-0.5">
            {plan.dailyFocusMinutes} min/day
          </div>
          {plan.suggestedLoadMinutes !== plan.dailyFocusMinutes && (
            <div className="text-[10px] text-[#566664] dark:text-slate-400 mt-0.5">
              {plan.phaseName} phase suggestion: {plan.suggestedLoadMinutes} min/day (your target stays {plan.dailyFocusMinutes})
            </div>
          )}
        </div>
        <div>
          <div className="text-[10px] font-mono uppercase text-[#566664] dark:text-slate-400">
            Exam-Day Forecast
          </div>
          <div className="font-mono text-sm font-bold text-[#9A630B] dark:text-[#F4A62A] tabular-nums mt-0.5">
            Band {plan.trajectoryPoints[plan.trajectoryPoints.length - 1]?.projectedLow.toFixed(1)}–{plan.trajectoryPoints[plan.trajectoryPoints.length - 1]?.projectedHigh.toFixed(1)}
          </div>
        </div>
      </div>

      {/* Recharts Readiness Curve */}
      <div className="w-full h-44 pt-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={plan.trajectoryPoints} margin={{ top: 8, right: 10, left: -24, bottom: 0 }}>
            <defs>
              <linearGradient id="examRunwayFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#0F4C45" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#0F4C45" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.2} />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
            <YAxis domain={[4.5, 9]} ticks={[5, 6, 7, 8, 9]} tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
            <Tooltip
                  wrapperStyle={{ pointerEvents: 'none' }}
                  isAnimationActive={false}
              contentStyle={{
                backgroundColor: '#0E1F1E',
                borderColor: '#1F8A70',
                borderRadius: '10px',
                fontSize: '12px',
                color: '#EEF3F1'
              }}
              formatter={(v: unknown) => [`Band ${Number(v).toFixed(1)}`, 'Projected Band']}
            />
            <ReferenceLine y={targetBand} stroke="#F4A62A" strokeDasharray="5 4" />
            <Area
              type="monotone"
              dataKey="projectedBand"
              stroke="#0F4C45"
              strokeWidth={2.5}
              fill="url(#examRunwayFill)"
              dot={{ r: 3.5, fill: '#0F4C45', strokeWidth: 0 }}
              activeDot={{ r: 5, fill: '#F4A62A' }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
        <span className="text-[#566664] dark:text-slate-400">
          Dashed gold line marks your target <strong className="text-[#0E1F1E] dark:text-white">Band {targetBand.toFixed(1)}</strong>.
        </span>
        <button
          type="button"
          onClick={() => onNavigate('/practice/mock-tests')}
          className="font-bold text-[#0F4C45] dark:text-[#6EE7B7] hover:underline inline-flex items-center gap-1 cursor-pointer"
        >
          <span>Launch Timed Mock Sitting</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </section>
  );
};
