import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Compass,
} from 'lucide-react';
import {
  generateGuidedRoadmap,
  loadCompletedRoadmapTaskIds,
  ROADMAP_PROGRESS_EVENT,
  RoadmapTrackDays,
  toggleRoadmapTaskCompleted,
} from '../../data/studyRoadmapEngine';
import { ROADMAP_TASKS_PERCENT_LABEL } from '../../utils/studentNumbers';

interface GuidedStudyRoadmapPanelProps {
  currentBand: number | null;
  targetBand: number;
  daysUntilExam?: number | null;
  onNavigate?: (path: string) => void;
}

const TRACK_OPTIONS: RoadmapTrackDays[] = [7, 14, 30, 60];

export const GuidedStudyRoadmapPanel: React.FC<GuidedStudyRoadmapPanelProps> = ({
  currentBand,
  targetBand,
  daysUntilExam,
  onNavigate,
}) => {
  const [trackDays, setTrackDays] = useState<RoadmapTrackDays>(() => {
    if (daysUntilExam && daysUntilExam > 0) {
      if (daysUntilExam <= 10) return 7;
      if (daysUntilExam <= 21) return 14;
      if (daysUntilExam <= 45) return 30;
      return 60;
    }
    return 14;
  });
  const [activeDay, setActiveDay] = useState<number>(1);
  const [showAllDays, setShowAllDays] = useState(false);
  const [userPickedTrack, setUserPickedTrack] = useState(false);

  // Re-derive the default track when the exam countdown arrives/changes,
  // unless the learner manually chose a track.
  useEffect(() => {
    if (userPickedTrack || !daysUntilExam || daysUntilExam <= 0) return;
    setTrackDays(
      daysUntilExam <= 10 ? 7 : daysUntilExam <= 21 ? 14 : daysUntilExam <= 45 ? 30 : 60
    );
  }, [daysUntilExam, userPickedTrack]);
  const [completedIds, setCompletedIds] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => setCompletedIds(loadCompletedRoadmapTaskIds());
    sync();
    window.addEventListener(ROADMAP_PROGRESS_EVENT, sync);
    return () => window.removeEventListener(ROADMAP_PROGRESS_EVENT, sync);
  }, []);

  const plan = useMemo(
    () => generateGuidedRoadmap(trackDays, currentBand, targetBand),
    [trackDays, currentBand, targetBand]
  );

  const completedSet = useMemo(() => new Set(completedIds), [completedIds]);
  const dayPlan = plan.find((d) => d.dayNumber === activeDay) || plan[0];

  const totalTasks = plan.reduce((sum, d) => sum + d.tasks.length, 0);
  const doneInTrack = plan.reduce(
    (sum, d) => sum + d.tasks.filter((t) => completedSet.has(t.id)).length,
    0
  );
  const pct = totalTasks > 0 ? Math.round((doneInTrack / totalTasks) * 100) : 0;

  return (
    <section
      data-testid="guided-study-roadmap"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-4 sm:p-6 space-y-4"
    >
      {/* Header & Track Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" />
            <span>Your study roadmap</span>
          </div>
          <h3 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            {trackDays}-Day Path to Band {targetBand.toFixed(1)}
            {daysUntilExam !== null && daysUntilExam !== undefined && daysUntilExam > 0
              ? ` · ${daysUntilExam} days to exam`
              : ''}
          </h3>
        </div>

        <div className="flex items-center gap-1.5 max-w-full overflow-x-auto snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TRACK_OPTIONS.map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => {
                setUserPickedTrack(true);
                setTrackDays(days);
                setActiveDay(1);
                setShowAllDays(false);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg border text-xs font-mono font-bold cursor-pointer whitespace-nowrap shrink-0 transition ${
                trackDays === days
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/30'
              }`}
            >
              {days}d
            </button>
          ))}
        </div>
      </div>

      {/* Overall Track Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-mono text-[#566664] dark:text-slate-400 tabular-nums">
          <span>
            Roadmap progress: <strong className="text-[#0E1F1E] dark:text-white">{doneInTrack}/{totalTasks}</strong> roadmap tasks
          </span>
          <span className="font-bold text-[#0F4C45] dark:text-[#6EE7B7]">{pct}% {ROADMAP_TASKS_PERCENT_LABEL}</span>
        </div>
        <div className="w-full h-2 rounded-full bg-[#EEF3F1] dark:bg-[#0B1514] overflow-hidden">
          <div
            className="h-full bg-[#0F4C45] dark:bg-[#4DB6A4] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Day strip: current week by default, expand for the full track */}
      <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 max-w-full overflow-x-auto sm:overflow-visible snap-x pb-1 sm:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(showAllDays
          ? plan
          : plan.filter(
              (d) =>
                d.dayNumber >= Math.floor((dayPlan.dayNumber - 1) / 7) * 7 + 1 &&
                d.dayNumber <= Math.floor((dayPlan.dayNumber - 1) / 7) * 7 + 7
            )
        ).map((d) => {
          const allDone = d.tasks.every((t) => completedSet.has(t.id));
          const active = d.dayNumber === dayPlan.dayNumber;
          return (
            <button
              key={d.dayNumber}
              type="button"
              onClick={() => setActiveDay(d.dayNumber)}
              className={`snap-start min-w-[54px] min-h-[44px] px-2.5 py-1 rounded-lg border font-mono text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition tabular-nums ${
                active
                  ? 'bg-[#F4A62A] border-[#F4A62A] text-[#0E1F1E]'
                  : allDone
                  ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-400/60 text-emerald-800 dark:text-emerald-300'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25 text-[#566664] dark:text-slate-300'
              }`}
            >
              D{d.dayNumber}
            </button>
          );
        })}
        {plan.length > 7 && (
          <button
            type="button"
            onClick={() => setShowAllDays((v) => !v)}
            aria-expanded={showAllDays}
            className="min-h-[44px] px-3 py-1 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-bold text-[#0F4C45] dark:text-[#6EE7B7] cursor-pointer whitespace-nowrap"
          >
            {showAllDays
              ? 'Show current week'
              : `Show all ${plan.length} days`}
          </button>
        )}
      </div>

      {/* Active Day Checklist */}
      {dayPlan && (
        <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25 space-y-3">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#0E1F1E] dark:text-white">
              <Calendar className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
              <span>{dayPlan.title}</span>
            </div>
            <p className="text-xs text-[#566664] dark:text-slate-300">{dayPlan.strategyEn}</p>
            <p className="text-xs text-[#0F4C45] dark:text-[#6EE7B7] font-medium">
              {dayPlan.strategyBn}
            </p>
          </div>

          <div className="space-y-2">
            {dayPlan.tasks.map((task) => {
              const done = completedSet.has(task.id);
              return (
                <div
                  key={task.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25"
                >
                  <button
                    type="button"
                    onClick={() => setCompletedIds(toggleRoadmapTaskCompleted(task.id))}
                    className="flex items-start sm:items-center gap-2.5 text-left cursor-pointer min-w-0"
                  >
                    {done ? (
                      <CheckCircle2 className="w-4.5 h-4.5 text-[#0F4C45] dark:text-[#6EE7B7] shrink-0 mt-0.5 sm:mt-0" />
                    ) : (
                      <Circle className="w-4.5 h-4.5 text-[#566664]/60 shrink-0 mt-0.5 sm:mt-0" />
                    )}
                    <div className="min-w-0">
                      <div
                        className={`text-xs sm:text-sm font-semibold ${
                          done
                            ? 'line-through text-[#566664] dark:text-slate-500'
                            : 'text-[#0E1F1E] dark:text-[#EEF3F1]'
                        }`}
                      >
                        {task.label}
                      </div>
                      <div className="text-[11px] font-mono text-[#566664] dark:text-slate-400 inline-flex items-center gap-1.5">
                        <Clock className="w-3 h-3" />
                        <span>{task.durationMin} min</span>
                        <span aria-hidden="true">·</span>
                        <span>{task.skillTag}</span>
                      </div>
                    </div>
                  </button>

                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate(task.route)}
                      className="min-h-[44px] px-3 py-1 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/35 hover:border-[#0F4C45] text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
                    >
                      <span>Open</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
