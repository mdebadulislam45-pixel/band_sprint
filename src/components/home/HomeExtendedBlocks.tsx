import React, { Suspense, lazy, useMemo, useState, useEffect } from 'react';
import {
  Headphones,
  BookOpen,
  PenTool,
  Mic,
  AlertCircle,
  Volume2,
  ArrowRight,
  CheckCircle2
} from 'lucide-react';
import { StreakCounterBadge } from '../common/StreakCounterBadge';
import { UserProfile, VocabCard } from '../../types';
import { DiagnosticResult, DiagnosticSkill } from '../../services/diagnosticResultStore';
import { getMistakes } from '../../utils/vaultStorage';
import { deriveVaultCounts } from '../../utils/studentNumbers';
import { speakBritish } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';
import {
  getStreakState,
  getTodayMinutes,
  getWeeklyXp,
  localDateKey,
  WEEKLY_XP_GOAL,
  type StreakState
} from '../../services/streakService';
import { aggregateExamHistory } from '../../utils/historyAggregation';
import { deriveActivitySummary, deriveDailyMinutes, deriveSkillBands } from '../../utils/studentNumbers';
import { normalizeCompletedDiagnosticScores } from '../../utils/scorePredictor';
import { loadOnboardingSurvey } from '../../services/onboardingSurveyStore';
import {
  buildMomentumDays,
  buildMomentumSparkline,
  deriveWeeklyMomentum,
  groupDueMistakesByTrap,
  SKILL_TREND_COLORS
} from '../../utils/dashboardBlueprint';
import { OfflinePacksCard } from './DashboardBlueprintCards';
import {
  DAILY_SPRINT_SYNCED_EVENT,
  loadDailySprintProgress
} from '../../utils/dailySprintProgressStore';
import {
  applySavedPracticeResume,
  collectSavedPracticeSessions,
  latestSavedSessionBySkill,
  SAVED_PRACTICE_DRAFT_EVENTS,
  type SavedPracticeSession
} from '../../utils/savedPracticeSessions';

// Printable snapshot loads on demand — it pulls the spelling bank.
const PrintablePracticeReportModal = lazy(() =>
  import('../reports/PrintablePracticeReportModal').then((m) => ({
    default: m.PrintablePracticeReportModal
  }))
);

interface HomeExtendedBlocksProps {
  section?: 'all' | 'skills' | 'sidebar';
  user?: UserProfile | null;
  diagnostic?: DiagnosticResult | null;
  targetBand?: number;
  /** Canonical daily goal from HomeDashboard — never re-derived here. */
  dailyGoalMinutes?: number;
  onNavigate: (path: string) => void;
  onShowToast: (msg: string) => void;
}

export const HomeExtendedBlocks: React.FC<HomeExtendedBlocksProps> = ({
  section = 'all',
  user,
  diagnostic = null,
  targetBand = 7.5,
  dailyGoalMinutes: dailyGoalMinutesProp,
  onNavigate,
  onShowToast
}) => {
  const examHistory = user?.progress?.examHistory || [];

  // Real persisted streak & XP (syncs immediately when missions or blitz complete)
  const [streakState, setStreakState] = useState<StreakState>(() => getStreakState());
  const [pomodoroMinutesToday, setPomodoroMinutesToday] = useState<number>(
    () => loadDailySprintProgress().pomodoroFocusMinutesLogged
  );
  // Saved drafts (same collector as dashboard resume strip + Practice):
  // a skill with a saved draft is an attempt in progress, never
  // "No attempts yet", even before any band is scored.
  const [savedSessions, setSavedSessions] = useState<SavedPracticeSession[]>(() =>
    collectSavedPracticeSessions(undefined, user?.id)
  );
  const [mistakeCount, setMistakeCount] = useState<number>(() => {
    try {
      return deriveVaultCounts(getMistakes()).unmastered;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    const refreshStreak = () => {
      setSavedSessions(collectSavedPracticeSessions(undefined, user?.id));
      setStreakState(getStreakState());
      setPomodoroMinutesToday(loadDailySprintProgress().pomodoroFocusMinutesLogged);
      try {
        setMistakeCount(deriveVaultCounts(getMistakes()).unmastered);
      } catch {
        // ignore storage errors
      }
    };
    window.addEventListener('bandsprint_streak_updated', refreshStreak);
    window.addEventListener('bandsprint_tasks_updated', refreshStreak);
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, refreshStreak);
    window.addEventListener('bandsprint_cloud_sync_updated', refreshStreak);
    window.addEventListener('vault_updated', refreshStreak);
    window.addEventListener('storage', refreshStreak);
    for (const evt of SAVED_PRACTICE_DRAFT_EVENTS) window.addEventListener(evt, refreshStreak);
    return () => {
      window.removeEventListener('bandsprint_streak_updated', refreshStreak);
      window.removeEventListener('bandsprint_tasks_updated', refreshStreak);
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, refreshStreak);
      window.removeEventListener('bandsprint_cloud_sync_updated', refreshStreak);
      window.removeEventListener('vault_updated', refreshStreak);
      window.removeEventListener('storage', refreshStreak);
      for (const evt of SAVED_PRACTICE_DRAFT_EVENTS) window.removeEventListener(evt, refreshStreak);
    };
  }, [user?.id]);

  // One activity record: streak, weekly XP and weekly dots share the
  // same last-7-days window and the same evidenced active dates.
  const activity = useMemo(
    () => deriveActivitySummary({ streakState, examHistory }),
    [streakState, examHistory]
  );
  const streakDays = activity.streakDays;
  const weeklyXp = activity.weeklyXp;
  const weeklyXpPercent = Math.min(100, Math.round((weeklyXp / WEEKLY_XP_GOAL) * 100));
  const weekDays = activity.last7Days.map((d) => ({
    dayName: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][
      new Date(`${d.dateKey}T12:00:00`).getDay()
    ],
    studied: d.active,
    isToday: d.dateKey === localDateKey()
  }));

  const momentumDays = useMemo(
    () =>
      buildMomentumDays({
        xpByDate: streakState.xpByDate,
        minutesByDate: streakState.minutesByDate,
        completedMissionsByDate: streakState.completedMissionsByDate,
        activeDateKeys: activity.activeDateKeys,
        todayKey: localDateKey(),
        count: 14
      }),
    [streakState, activity.activeDateKeys]
  );
  const weeklyMomentum = useMemo(
    () => deriveWeeklyMomentum(momentumDays),
    [momentumDays]
  );
  const momentumSparkline = useMemo(
    () => buildMomentumSparkline(momentumDays),
    [momentumDays]
  );
  // SM-2 due cards grouped by trap, surfaced on the dashboard (the
  // full grouped/filterable list lives in the Mistake Vault).
  const dueTrapGroups = useMemo(() => {
    void mistakeCount; // refreshes on vault_updated
    try {
      return groupDueMistakesByTrap(getMistakes());
    } catch {
      return [];
    }
  }, [mistakeCount]);
  const [isSnapshotOpen, setIsSnapshotOpen] = useState(false);

  const normalizedDiagnostic = useMemo(
    () => normalizeCompletedDiagnosticScores(diagnostic),
    [diagnostic]
  );

  // Same predictor Home/Progress use (studentNumbers), incl. the
  // learner's real mistakes for weakness ordering, samples excluded.
  const predictor = useMemo(
    () =>
      deriveSkillBands({
        examHistory,
        diagnostic,
        targetBand,
        mistakes: (() => {
          try {
            return getMistakes();
          } catch {
            return [];
          }
        })()
      }).predictor,
    // mistakeCount changes on vault_updated, refreshing the mistake input.
    [examHistory, diagnostic, targetBand, mistakeCount]
  );

  // Unified Skill Band Estimates (predictor/latest evaluated history -> normalized diagnostic -> awaiting baseline)
  const skillCards = useMemo(() => {
    const agg = aggregateExamHistory(examHistory);

    const resolveSkill = (
      skill: DiagnosticSkill
    ): { band: number | null; source: string; isWeakest: boolean; route: string } => {
      const predEntry = predictor.orderedSkills.find((entry) => entry.skill === skill);
      // 0.0 displays as Not assessed (reaudit 6.1), same as every other
      // surface: fall through to the not-assessed card below.
      if (predEntry && predEntry.estimatedBand > 0) {
        return {
          band: predEntry.estimatedBand,
          source: predEntry.isWeakest ? 'Weakest · #1 Focus' : predEntry.sourceLabel,
          isWeakest: predEntry.isWeakest,
          route: predEntry.nextDrill.route
        };
      }
      const historyLatest = agg.skills[skill].latest;
      if (historyLatest !== null && historyLatest > 0) {
        return {
          band: historyLatest,
          source: 'Latest evaluated',
          isWeakest: false,
          route: `/practice/${skill}`
        };
      }
      if (normalizedDiagnostic && (normalizedDiagnostic.scores[skill] ?? 0) > 0) {
        return {
          band: normalizedDiagnostic.scores[skill],
          source: 'Diagnostic baseline',
          isWeakest: normalizedDiagnostic.weakest === skill,
          route: `/practice/${skill}`
        };
      }
      return {
        band: null,
        source: 'Not assessed',
        isWeakest: false,
        route: `/practice/${skill}`
      };
    };

    const savedBySkill = latestSavedSessionBySkill(savedSessions);
    const listening = resolveSkill('listening');
    const reading = resolveSkill('reading');
    const writing = resolveSkill('writing');
    const speaking = resolveSkill('speaking');

    const items: Array<{
      id: DiagnosticSkill;
      name: string;
      icon: typeof Headphones;
      path: string;
      desc: string;
      band: number | null;
      source: string;
      isWeakest: boolean;
      savedDraft: SavedPracticeSession | null;
      evaluatedAttempts: number;
    }> = [
      {
        id: 'listening',
        name: 'Listening',
        icon: Headphones,
        path: listening.route,
        desc: '4-section audio & map drills',
        band: listening.band,
        source: listening.source,
        isWeakest: listening.isWeakest,
        savedDraft: savedBySkill.listening || null,
        evaluatedAttempts: agg.skills.listening.sampleCount
      },
      {
        id: 'reading',
        name: 'Reading',
        icon: BookOpen,
        path: reading.route,
        desc: 'Split-screen passages & True/False/Not Given',
        band: reading.band,
        source: reading.source,
        isWeakest: reading.isWeakest,
        savedDraft: savedBySkill.reading || null,
        evaluatedAttempts: agg.skills.reading.sampleCount
      },
      {
        id: 'writing',
        name: 'Writing',
        icon: PenTool,
        path: writing.route,
        desc: 'Task 1 & 2 AI rubric feedback',
        band: writing.band,
        source: writing.source,
        isWeakest: writing.isWeakest,
        savedDraft: savedBySkill.writing || null,
        evaluatedAttempts: agg.skills.writing.sampleCount
      },
      {
        id: 'speaking',
        name: 'Speaking',
        icon: Mic,
        path: speaking.route,
        desc: 'Voice examiner (studio when available, device fallback labelled) & Parts 1–3',
        band: speaking.band,
        source: speaking.source,
        isWeakest: speaking.isWeakest,
        savedDraft: savedBySkill.speaking || null,
        evaluatedAttempts: agg.skills.speaking.sampleCount
      }
    ];

    if (predictor.status === 'ready') {
      const orderMap = new Map<DiagnosticSkill, number>(
        predictor.orderedSkills.map((entry, idx) => [entry.skill, idx])
      );
      items.sort((a, b) => (orderMap.get(a.id) ?? 99) - (orderMap.get(b.id) ?? 99));
    }

    return items;
  }, [examHistory, normalizedDiagnostic, predictor, savedSessions]);

  // Today's study minutes (atomically synced from Today's Study Tasks + Pomodoro Sprint + completed exams)
  const dailyGoalMinutes =
    typeof dailyGoalMinutesProp === 'number' && dailyGoalMinutesProp > 0
      ? Math.round(dailyGoalMinutesProp)
      : deriveDailyMinutes({ diagnosticDailyMinutes: diagnostic?.dailyMinutes, profileDailyMinutes: user?.progress?.dailyMinutes, surveyDailyMinutes: loadOnboardingSurvey()?.dailyMinutes });
  // Explicitly logged minutes only: no invented 15 min per exam record.
  const todayMinutesStudied = activity.todayMinutes + pomodoroMinutesToday;

  const goalPercent = Math.min(100, Math.round((todayMinutesStudied / dailyGoalMinutes) * 100));

  // Word of the Day (lazy loaded so Home bundle stays lean)
  const [wordOfTheDay, setWordOfTheDay] = useState<{
    word: string;
    meaning: string;
    bangla?: string;
    partOfSpeech: string;
  }>({
    word: 'Eloquent',
    meaning: 'Fluent or persuasive in speaking or writing.',
    bangla: 'বাকপটু / প্রাঞ্জলভাবে কথা বলা বা লেখায় দক্ষ',
    partOfSpeech: 'adjective'
  });

  useEffect(() => {
    let active = true;
    import('../../data/masterVocabDatabase')
      .then((mod) => {
        if (!active || !mod.MASTER_VOCAB_DATABASE?.length) return;
        const dayOfYear = Math.floor(Date.now() / (1000 * 60 * 60 * 24));
        const item: VocabCard = mod.MASTER_VOCAB_DATABASE[dayOfYear % mod.MASTER_VOCAB_DATABASE.length];
        setWordOfTheDay({
          word: item.item || 'Eloquent',
          meaning: item.definition || 'Advanced academic vocabulary item.',
          bangla: item.banglaMeaning || undefined,
          partOfSpeech: item.partOfSpeech || 'academic'
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const renderSkillsSection = () => (
    <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            Four-Skill Practice &amp; Band Estimates
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400 mt-0.5">
            Click any skill to practise. Practice estimates update as you complete drills and mock tests.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            soundManager.playBeep(500, 0.04);
            onNavigate('/progress');
          }}
          className="text-xs font-semibold text-[#0F4C45] dark:text-[#1F8A70] hover:underline whitespace-nowrap cursor-pointer self-start sm:self-auto"
        >
          Full analytics →
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {skillCards.map((skill) => {
          const Icon = skill.icon;
          const isPriority = skill.isWeakest || normalizedDiagnostic?.weakest === skill.id;
          const progressPct =
            skill.band !== null ? Math.min(100, Math.round((skill.band / targetBand) * 100)) : 0;

          return (
            <button
              key={skill.id}
              type="button"
              onClick={() => {
                soundManager.playBeep(480, 0.04);
                // Unscored saved draft: resume that exact draft
                // instead of the generic skill landing.
                if (skill.band === null && skill.savedDraft) {
                  onNavigate(applySavedPracticeResume(skill.savedDraft));
                  return;
                }
                onNavigate(skill.path);
              }}
              className={`p-4 rounded-xl border text-left transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] transform-gpu hover:-translate-y-1 hover:scale-[1.015] flex flex-col justify-between gap-3.5 cursor-pointer group ${
                isPriority
                  ? 'bg-[#FEF6E8]/60 dark:bg-[#F4A62A]/10 border-[#F4A62A]/60 hover:border-[#F4A62A] shadow-2xs hover:shadow-[0_16px_32px_-10px_rgba(244,166,42,0.25)]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45] dark:hover:border-[#1F8A70] shadow-2xs hover:shadow-[0_16px_32px_-10px_rgba(15,76,69,0.18)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3 w-full">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#1F8A70] shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                      <h3 className="font-display font-bold text-sm text-[#0E1F1E] dark:text-[#EEF3F1]">
                        {skill.name}
                      </h3>
                      {isPriority && (
                        <span className="text-[11px] font-semibold text-[#9B6314] dark:text-[#F4A62A]">
                          · Priority
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#566664] dark:text-slate-400 leading-snug">
                      {skill.desc}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="font-mono text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1] tabular-nums leading-none">
                    {skill.band !== null ? skill.band.toFixed(1) : '—'}
                  </div>
                  <div className="max-w-[76px] text-[10px] text-[#566664] dark:text-slate-400 mt-1 break-words sm:max-w-none">
                    {skill.band === null && skill.savedDraft ? 'Draft saved' : skill.source}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 w-full">
                <div className="w-full h-1.5 rounded-full bg-[#D3DDDA]/70 dark:bg-[#11201E] overflow-hidden">
                  <div
                    data-testid={`skill-card-bar-${skill.id}`}
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progressPct}%`,
                      backgroundColor: SKILL_TREND_COLORS[skill.id],
                      opacity: isPriority ? 1 : 0.85
                    }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#566664] dark:text-slate-400">
                  <span className="min-w-0 break-words font-mono tabular-nums">
                    {skill.band !== null
                      ? `Goal: ${targetBand.toFixed(1)}`
                      : skill.savedDraft
                        ? `Saved draft · ${skill.savedDraft.title} · ${skill.savedDraft.progressLabel} — not scored yet`
                        : skill.evaluatedAttempts > 0
                          ? 'Attempt saved — not scored yet'
                          : 'No attempts yet'}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#0F4C45] dark:text-[#1F8A70] group-hover:translate-x-0.5 transition">
                    <span>{skill.band === null && skill.savedDraft ? 'Resume' : 'Practise'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );

  const renderSidebarSection = () => (
    <>
      {/* WEEKLY MOMENTUM: STREAK, TODAY'S GOAL & WEEKLY XP (single momentum widget) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            Weekly Momentum
          </h2>
          <StreakCounterBadge
            streakDays={streakDays}
            variant="inline"
            unit="d streak"
            testId="weekly-momentum-streak-counter"
          />
        </div>

        {/* 7-Day Activity Strip */}
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 min-w-0">
          {weekDays.map((d) => (
            <div
              key={d.dayName}
              className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl border transition ${
                d.studied
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : d.isToday
                  ? 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#0F4C45]/50 dark:border-[#1F8A70]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-400 border-[#EEF3F1] dark:border-[#1F8A70]/15'
              }`}
            >
              <span className="text-[10px] font-medium">{d.dayName}</span>
              <div className="mt-1">
                {d.studied ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                ) : (
                  <span className="block w-1.5 h-1.5 rounded-full bg-[#D3DDDA] dark:bg-slate-700 my-1" />
                )}
              </div>
            </div>
          ))}
        </div>

        <p
          data-testid="weekly-momentum-headline"
          className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed tabular-nums"
        >
          {weeklyMomentum.headline}
        </p>

        {/* Logged-minutes sparkline: one dot per real day, no forecast */}
        <div data-testid="weekly-momentum-sparkline" className="space-y-1">
          <svg
            viewBox="0 0 140 36"
            className="w-full h-9"
            role="img"
            aria-label={
              momentumSparkline.hasData
                ? `Logged study minutes, last 7 days: ${momentumSparkline.dots
                    .map((d) => `${d.dateKey} ${d.minutes} minutes`)
                    .join(', ')}`
                : 'No study minutes logged in the last 7 days'
            }
          >
            <polyline
              points={momentumSparkline.points}
              fill="none"
              stroke="#1F8A70"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {momentumSparkline.dots.map((dot) => (
              <circle
                key={dot.dateKey}
                cx={dot.x}
                cy={dot.y}
                r="2.5"
                fill={dot.active ? '#F4A62A' : '#D3DDDA'}
              >
                <title>{`${dot.dateKey}: ${dot.minutes} logged minutes`}</title>
              </circle>
            ))}
          </svg>
          <p className="text-[11px] text-[#566664] dark:text-slate-400 tabular-nums">
            {momentumSparkline.hasData
              ? `Logged minutes per day, last 7 days (peak ${momentumSparkline.maxMinutes} min). Recorded activity only — no forecast.`
              : 'No logged minutes in the last 7 days yet — the line stays flat until you study.'}
          </p>
          <button
            type="button"
            data-testid="open-printable-snapshot-btn"
            onClick={() => {
              soundManager.playBeep(520, 0.04);
              setIsSnapshotOpen(true);
            }}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] hover:bg-[#EEF3F1] dark:hover:bg-[#1F8A70]/20 border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-[#EEF3F1] font-semibold text-xs transition cursor-pointer"
          >
            Printable snapshot (weekly report)
          </button>
          {isSnapshotOpen && (
            <Suspense fallback={null}>
              <PrintablePracticeReportModal
                isOpen={isSnapshotOpen}
                onClose={() => setIsSnapshotOpen(false)}
                user={user}
                onShowToast={onShowToast}
              />
            </Suspense>
          )}
        </div>

        {/* Today's Study Goal & Weekly XP Progress Bars */}
        <div className="pt-3 border-t border-[#EEF3F1] dark:border-[#1F8A70]/25 space-y-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs">
              <span className="font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">Today’s study goal</span>
              <span
                data-testid="today-goal-minutes"
                className="font-mono font-semibold text-[#0F4C45] dark:text-[#1F8A70] tabular-nums whitespace-nowrap"
              >
                {todayMinutesStudied} / {dailyGoalMinutes} min · {goalPercent}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#EEF3F1] dark:bg-[#0B1514] overflow-hidden">
              <div
                className="h-full bg-[#1F8A70] rounded-full transition-all duration-300"
                style={{ width: `${goalPercent}%` }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] text-[#566664] dark:text-slate-400 font-mono tabular-nums">
              <span data-testid="weekly-xp-counter">
                Weekly XP: {weeklyXp} / {WEEKLY_XP_GOAL}
              </span>
              <span>{weeklyXpPercent}% of weekly XP goal</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#EEF3F1] dark:bg-[#0B1514] overflow-hidden">
              <div
                className="h-full bg-[#F59E0B] rounded-full transition-all duration-300"
                style={{ width: `${weeklyXpPercent}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* MISTAKE VAULT SUMMARY */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#F4A62A]" />
            <h3 className="font-display text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              Mistake Vault
            </h3>
          </div>
          <span className="font-mono text-xs font-bold text-[#0F4C45] dark:text-[#1F8A70] tabular-nums">
            {mistakeCount} pending
          </span>
        </div>
        <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
          {mistakeCount > 0
            ? `You have ${mistakeCount} missed ${mistakeCount === 1 ? 'item' : 'items'} queued for review.`
            : 'No unresolved mistakes logged yet. Missed drill questions are saved here automatically.'}
        </p>
        {dueTrapGroups.length > 0 && (
          <div data-testid="dashboard-due-by-trap" className="space-y-2">
            <p className="text-[11px] font-semibold text-[#566664] dark:text-slate-400">
              Due now, grouped by trap:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {dueTrapGroups.slice(0, 4).map((group) => (
                <button
                  key={group.trapId}
                  type="button"
                  data-testid={`dashboard-due-trap-${group.trapId}`}
                  onClick={() => {
                    soundManager.playBeep(520, 0.04);
                    onNavigate('/progress/mistakes');
                  }}
                  className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-[#FEF6E8] dark:bg-[#F4A62A]/10 border border-[#F4A62A]/50 text-[11px] font-semibold text-[#66410B] dark:text-[#FDE68A] cursor-pointer tabular-nums"
                  title={group.fixRule}
                >
                  {group.shortLabel}: {group.count} ({group.sharePct}%)
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#566664] dark:text-slate-400 leading-relaxed">
              Biggest trap first — {dueTrapGroups[0].label}. Fix: {dueTrapGroups[0].fixRule}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            soundManager.playBeep(520, 0.04);
            onNavigate('/progress/mistakes');
          }}
          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] hover:bg-[#EEF3F1] dark:hover:bg-[#1F8A70]/20 border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-[#EEF3F1] font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span>Open Mistake Vault</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </section>

      <OfflinePacksCard todayVocab={wordOfTheDay} onShowToast={onShowToast} />

      {/* WORD OF THE DAY (device-voice pronunciation & বাংলা) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#566664] dark:text-slate-400">
          <span className="font-semibold text-[#0F4C45] dark:text-[#1F8A70]">Word of the Day</span>
          <span>{wordOfTheDay.partOfSpeech}</span>
        </div>

        <div className="space-y-1">
          <h3 className="font-display text-xl font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            {wordOfTheDay.word}
          </h3>
          <p className="text-xs text-[#566664] dark:text-slate-300 leading-relaxed">
            {wordOfTheDay.meaning}
          </p>
          {wordOfTheDay.bangla && (
            <p lang="bn" className="text-xs font-medium text-[#0F4C45] dark:text-[#1F8A70] leading-relaxed">
              {wordOfTheDay.bangla}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              soundManager.playBeep(600, 0.04);
              speakBritish(wordOfTheDay.word);
              onShowToast(`Pronouncing "${wordOfTheDay.word}"`);
            }}
            className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Listen</span>
          </button>
          <button
            type="button"
            onClick={() => {
              soundManager.playBeep(480, 0.04);
              onNavigate('/learn/vocabulary');
            }}
            className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] hover:bg-[#EEF3F1] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-[#EEF3F1] font-semibold text-xs transition flex items-center justify-center gap-1 cursor-pointer"
          >
            <span>Vocab Deck</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>
    </>
  );

  if (section === 'skills') {
    return renderSkillsSection();
  }
  if (section === 'sidebar') {
    return <div className="space-y-6">{renderSidebarSection()}</div>;
  }

  return (
    <div className="space-y-6">
      {renderSkillsSection()}
      {renderSidebarSection()}
    </div>
  );
};
