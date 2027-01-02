import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Brain,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Eye,
  Flame,
  ListChecks,
  Mic,
  RefreshCw,
  RotateCcw,
  Snowflake,
  Sparkles,
  Volume2
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { DailyMasteryExamQuestion } from '../../data/dailyBanglaSprintData';
// Tab/overlay panels load only when their tab (or the overlay) opens:
// statically importing all four made the Daily Sprint route download
// every workspace before first paint.
const PomodoroDailySprintHub = lazy(() => import('../daily/PomodoroDailySprintHub').then(m => ({ default: m.PomodoroDailySprintHub })));
const MistakeRescueSession = lazy(() => import('../daily/MistakeRescueSession').then(m => ({ default: m.MistakeRescueSession })));
const SpeakingShadowingDrill = lazy(() => import('../daily/SpeakingShadowingDrill').then(m => ({ default: m.SpeakingShadowingDrill })));
const SmartSprintIntelligenceOverlay = lazy(() => import('../daily/SmartSprintIntelligenceOverlay').then(m => ({ default: m.SmartSprintIntelligenceOverlay })));
const SprintBattle = lazy(() => import('../creative/SprintBattle').then(m => ({ default: m.SprintBattle })));
import { DailySprintMissionHub } from '../home/DailySprintMissionHub';
import { buildMistakeRescueQueue, MISTAKE_RESCUE_SYNCED_EVENT } from '../../utils/mistakeRescueQueue';
import { audioShell as audioManager } from '../../services/audioShell';
import {
  completeReviewQueueItem,
  DailySprintProgressState,
  DAILY_SPRINT_SYNCED_EVENT,
  isReviewItemDueToday,
  loadDailySprintProgress,
  sentenceStructureRotationAnchorOf,
  synonymRotationAnchorOf,
  syncUnresolvedVaultToDailySprint
} from '../../utils/dailySprintProgressStore';
import {
  computeSmartSprintBrief,
  getRotatedDailySprintPools,
  resolveSmartExamQuestionById
} from '../../utils/smartSprintEngine';
import {
  ADAPTIVE_DIFFICULTY_UPDATED_EVENT,
  computeSmartSprintIntelligence,
  DifficultyModePreference,
  loadDifficultyPreference
} from '../../utils/adaptiveLearningPath';
import {
  getStreakState,
  maybeGrantStreakMilestoneFreeze
} from '../../services/streakService';
import { deriveStreakRamp } from '../../utils/creativeBundle';
import { deriveActivitySummary } from '../../utils/studentNumbers';
import { getDhakaDateKey } from '../../utils/dailySprintRotation';
// Speech helpers load on the tap that speaks (they pull the audio
// engine); call sites below are unchanged.
const speakEnglishTerm = (text: string, rate?: number): void => {
  void import('../../utils/banglaSpeech').then(m => m.speakEnglishTerm(text, rate)).catch(() => {});
};
const speakBanglaCue = (banglaText: string, englishFallback?: string): void => {
  void import('../../utils/banglaSpeech').then(m => m.speakBanglaCue(banglaText, englishFallback)).catch(() => {});
};
import { getMistakes, recordSM2Review } from '../../utils/vaultStorage';
import {
  formatDaysSummary,
  formatNextReminderLabel,
  formatTime12Hour,
  loadStreakReminderSettings,
  requestStreakNotificationPermission,
  saveStreakReminderSettings,
  sendTestStreakReminderNotification,
  STREAK_REMINDER_UPDATED_EVENT,
  StreakReminderSettings
} from '../../utils/streakReminderService';
const DailyReminderSettingsPanel = lazy(() => import('../reminders/DailyReminderSettingsPanel').then(m => ({ default: m.DailyReminderSettingsPanel })));
import { SPRING_SNAPPY, EASE_EDITORIAL } from '../common/MotionPrimitives';
import { UserProfile } from '../../types';

interface DailySprintPageProps {
  user?: UserProfile | null;
  onNavigate: (path: string) => void;
  onShowToast: (msg: string) => void;
}

type StudioWorkspaceTab = 'focus' | 'review' | 'missions' | 'speaking';

export const DailySprintPage: React.FC<DailySprintPageProps> = ({
  user,
  onNavigate,
  onShowToast
}) => {
  const [sprintState, setSprintState] = useState<DailySprintProgressState>(() =>
    loadDailySprintProgress()
  );
  const [cycleOffset, setCycleOffset] = useState<number>(0);
  const [activeStudioTab, setActiveStudioTab] = useState<StudioWorkspaceTab>(() => {
    try {
      const pending = sessionStorage.getItem('bandsprint_daily_sprint_tab');
      if (pending) {
        sessionStorage.removeItem('bandsprint_daily_sprint_tab');
        if (pending === 'focus' || pending === 'review' || pending === 'missions' || pending === 'speaking') {
          return pending;
        }
      }
      const param = new URLSearchParams(window.location.search).get('tab');
      if (param === 'focus' || param === 'review' || param === 'missions' || param === 'speaking') {
        return param;
      }
    } catch {}
    return 'focus';
  });
  const [revealedQueueIds, setRevealedQueueIds] = useState<Record<string, boolean>>({});
  const [showAllQueued, setShowAllQueued] = useState<boolean>(false);
  const [activeSpeakingIdx, setActiveSpeakingIdx] = useState<number>(0);
  const [reminderSettings, setReminderSettings] = useState<StreakReminderSettings>(() =>
    loadStreakReminderSettings()
  );
  const [showReminderDrawer, setShowReminderDrawer] = useState<boolean>(false);
  const [difficultyPref, setDifficultyPref] = useState<DifficultyModePreference>(() =>
    loadDifficultyPreference()
  );
  const [streakState, setStreakState] = useState(() => getStreakState());
  const [vaultVersion, setVaultVersion] = useState<number>(0);
  const [isIntelligenceOpen, setIsIntelligenceOpen] = useState<boolean>(false);
  const [intelligenceEverOpened, setIntelligenceEverOpened] = useState<boolean>(false);
  useEffect(() => {
    if (isIntelligenceOpen) setIntelligenceEverOpened(true);
  }, [isIntelligenceOpen]);

  useEffect(() => {
    // Creative Bundle 1: grant any 7/14-day milestone freeze already
    // earned (idempotent in streakService; no-op once granted).
    const grant = maybeGrantStreakMilestoneFreeze();
    if (grant.granted) {
      setStreakState(grant.state);
      onShowToast(
        `Streak freeze earned — your ${grant.milestone}-day streak milestone covers a rest day.`
      );
    }
    // Hydrate any unresolved Mistake Vault entries into the Smart Review Queue on load
    const synced = syncUnresolvedVaultToDailySprint(getMistakes());
    setSprintState(synced);

    const syncState = () => {
      setSprintState(loadDailySprintProgress());
      setStreakState(getStreakState());
      setDifficultyPref(loadDifficultyPreference());
      setReminderSettings(loadStreakReminderSettings());
      setVaultVersion((v) => v + 1);
    };
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, syncState);
    window.addEventListener(MISTAKE_RESCUE_SYNCED_EVENT, syncState);
    window.addEventListener('vault_updated', syncState);
    window.addEventListener('bandsprint_cloud_sync_updated', syncState);
    window.addEventListener('bandsprint_mastery_exam_completed', syncState);
    window.addEventListener('bandsprint_streak_updated', syncState);
    window.addEventListener(ADAPTIVE_DIFFICULTY_UPDATED_EVENT, syncState);
    window.addEventListener(STREAK_REMINDER_UPDATED_EVENT, syncState);
    return () => {
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, syncState);
      window.removeEventListener(MISTAKE_RESCUE_SYNCED_EVENT, syncState);
      window.removeEventListener('vault_updated', syncState);
      window.removeEventListener('bandsprint_cloud_sync_updated', syncState);
      window.removeEventListener('bandsprint_mastery_exam_completed', syncState);
      window.removeEventListener('bandsprint_streak_updated', syncState);
      window.removeEventListener(ADAPTIVE_DIFFICULTY_UPDATED_EVENT, syncState);
      window.removeEventListener(STREAK_REMINDER_UPDATED_EVENT, syncState);
    };
  }, []);

  const isCloudSignedIn = Boolean(user && user.id && user.id !== 'default_candidate');

  const smartBrief = useMemo(
    () => computeSmartSprintBrief(user, sprintState),
    [sprintState, user, vaultVersion]
  );

  const sprintIntelligence = useMemo(
    () =>
      computeSmartSprintIntelligence(sprintState, {
        user,
        streakState,
        difficultyPreference: difficultyPref
      }),
    [difficultyPref, sprintState, streakState, user, vaultVersion]
  );

  const pools = useMemo(
    () =>
      getRotatedDailySprintPools(sprintState.quotaTier, getDhakaDateKey(), cycleOffset, {
        difficultyTier: sprintIntelligence.activeDifficulty,
        reviewSchedule: sprintState.reviewSchedule,
        userId: user?.id ?? null,
        synonymDailyCount: sprintState.synonymDailyCount,
        synonymRotationAnchor: synonymRotationAnchorOf(sprintState),
        sentenceStructureDailyCount: sprintState.sentenceStructureDailyCount,
        sentenceStructureRotationAnchor: sentenceStructureRotationAnchorOf(sprintState)
      }),
    [cycleOffset, sprintIntelligence.activeDifficulty, sprintState, user?.id, vaultVersion]
  );

  const quotaCounts = useMemo(() => {
    const done =
      pools.vocabulary.filter((v) => sprintState.masteredVocabIds.includes(v.id)).length +
      pools.idioms.filter((i) => sprintState.masteredIdiomIds.includes(i.id)).length +
      pools.phrases.filter((p) => sprintState.masteredPhraseIds.includes(p.id)).length +
      pools.spelling.filter((s) => sprintState.masteredSpellingIds.includes(s.id)).length +
      pools.grammar.filter((g) => sprintState.masteredGrammarIds.includes(g.id)).length +
      (pools.synonyms ?? []).filter((g) => (sprintState.masteredSynonymIds ?? []).includes(g.id)).length +
      (pools.sentenceStructures ?? []).filter((g) => (sprintState.masteredSentenceStructureIds ?? []).includes(g.id)).length;

    const total =
      pools.vocabulary.length +
      pools.idioms.length +
      pools.phrases.length +
      pools.spelling.length +
      pools.grammar.length +
      (pools.synonyms ?? []).length +
      (pools.sentenceStructures ?? []).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { done, total, pct };
  }, [pools, sprintState]);

  const queuedQuestions = useMemo(() => {
    return sprintState.reviewQueueIds
      .map((id) => ({
        question: resolveSmartExamQuestionById(id),
        schedule: sprintState.reviewSchedule[id]
      }))
      .filter(
        (
          entry
        ): entry is {
          question: DailyMasteryExamQuestion;
          schedule: DailySprintProgressState['reviewSchedule'][string] | undefined;
        } => Boolean(entry.question)
      );
  }, [sprintState.reviewQueueIds, sprintState.reviewSchedule]);

  const dueQueueItems = useMemo(
    () => queuedQuestions.filter((item) => isReviewItemDueToday(item.schedule)),
    [queuedQuestions]
  );

  const visibleQueueItems = showAllQueued ? queuedQuestions : dueQueueItems;
  const activeSpeakingCard =
    pools.speakingCards[activeSpeakingIdx % Math.max(1, pools.speakingCards.length)] ||
    pools.speakingCards[0];

  const handleReviewAction = (
    q: DailyMasteryExamQuestion,
    recalled: boolean,
    graduateNow = false
  ) => {
    audioManager.playUiClick(recalled ? 'check' : 'soft');
    const next = completeReviewQueueItem(q.id, recalled, graduateNow);
    if (q.id.startsWith('vault_')) {
      recordSM2Review(q.id.slice(6), recalled ? (graduateNow ? 5 : 4) : 1);
    }
    setSprintState(next);
    setRevealedQueueIds((prev) => {
      const copy = { ...prev };
      delete copy[q.id];
      return copy;
    });
    if (recalled && (graduateNow || !next.reviewQueueIds.includes(q.id))) {
      onShowToast(`"${q.targetTerm}" mastered and graduated from your review queue!`);
    } else if (recalled) {
      onShowToast(`"${q.targetTerm}" scheduled for spaced review in 2 days.`);
    } else {
      onShowToast(`"${q.targetTerm}" kept in today's due warm-up queue.`);
    }
  };

  const handleToggleStreakReminder = async () => {
    audioManager.playUiClick('toggle');
    const nextEnabled = !reminderSettings.enabled;
    if (nextEnabled) {
      const perm = await requestStreakNotificationPermission();
      const saved = saveStreakReminderSettings({
        ...reminderSettings,
        enabled: true,
        snoozeUntil: null
      });
      setReminderSettings(saved);
      onShowToast(
        perm === 'granted'
          ? `Recurring daily reminder active at ${formatTime12Hour(saved.reminderTime)} (${formatDaysSummary(saved.daysOfWeek)}).`
          : `In-app streak reminder saved for ${formatTime12Hour(saved.reminderTime)} (browser alerts ${perm}).`
      );
    } else {
      const saved = saveStreakReminderSettings({
        ...reminderSettings,
        enabled: false,
        snoozeUntil: null
      });
      setReminderSettings(saved);
      onShowToast('Daily streak reminder paused.');
    }
  };

  const handleReminderTimeChange = (nextTime: string) => {
    const saved = saveStreakReminderSettings({
      ...reminderSettings,
      reminderTime: nextTime,
      lastTriggeredDate: '',
      snoozeUntil: null
    });
    setReminderSettings(saved);
  };

  const handleQuickTestReminder = async () => {
    audioManager.playUiClick('check');
    const res = await sendTestStreakReminderNotification({
      targetBand: user?.progress?.targetBand,
      onNavigate
    });
    onShowToast(
      res.browserDelivered
        ? 'Test browser notification sent!'
        : `Preview alert: "${res.payload.title}" — ${res.payload.body}`
    );
  };

  const rescueQueueDueCount = useMemo(() => {
    void vaultVersion;
    return buildMistakeRescueQueue().dueItems.length;
  }, [vaultVersion]);


  const studioTabs: Array<{
    id: StudioWorkspaceTab;
    label: string;
    shortLabel: string;
    meta?: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'focus',
      label: 'Focus & 5 Targets',
      shortLabel: 'Focus',
      meta: `${quotaCounts.pct}%`,
      icon: Flame
    },
    {
      id: 'review',
      label: 'Review queues',
      shortLabel: 'Review',
      // Separate scopes, never summed: SR = missed Mastery Exam items,
      // Rescue = spelling traps + due vault fixes. They overlap by design.
      meta: `SR ${dueQueueItems.length} due · Rescue ${rescueQueueDueCount} due`,
      icon: RefreshCw
    },
    {
      id: 'missions',
      label: 'Daily Missions',
      shortLabel: 'Missions',
      meta: smartBrief.weakestLabel,
      icon: ListChecks
    },
    {
      id: 'speaking',
      label: 'Speaking & Bangla Coach',
      shortLabel: 'Speaking',
      icon: Mic
    }
  ];

  // Creative Bundle 1: streak flame + freezes + first-10-days ramp.
  // Streak days use the shared evidenced-activity derivation (same
  // number Home/Progress show), freezes from the streak store.
  const streakDays = deriveActivitySummary({
    streakState,
    examHistory: user?.progress?.examHistory || []
  }).streakDays;
  const streakRamp = deriveStreakRamp(
    streakDays,
    streakState.streakFreezesAvailable || 0
  );

  return (
    <div
      data-testid="daily-sprint-dedicated-page"
      className="w-full min-h-[calc(100dvh-7rem)] space-y-6 pb-24 md:pb-16 animate-fade-in"
    >
      {/* =====================================================================
          1. SMART DAILY SPRINT STUDIO HEADER
      ===================================================================== */}
      <section className="rounded-2xl bg-[#0F4C45] text-white border border-[#1F8A70]/40 p-3.5 sm:p-7 space-y-3.5 sm:space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#EEF3F1]/85">
              <button
                type="button"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onNavigate('/');
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-[#EEF3F1] transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Home</span>
              </button>

              <span className="font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
                Smart Daily Sprint Studio
              </span>

              <span aria-hidden="true" className="text-white/30">·</span>

              <span
                data-testid="daily-sprint-cloud-status"
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#EEF3F1]/85"
              >
                {isCloudSignedIn ? (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Cloud Sync Active</span>
                  </>
                ) : (
                  <>
                    <CloudOff className="w-3.5 h-3.5 text-[#F4A62A]" />
                    <span>Saved Locally</span>
                  </>
                )}
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Pomodoro &amp; Adaptive IELTS Sprint
            </h1>
            <p
              data-testid="smart-sprint-coach-headline"
              className="text-xs sm:text-sm text-[#EEF3F1]/90 leading-relaxed"
            >
              {smartBrief.coachHeadline}
            </p>
          </div>

          {/* Clean Tabular KPI Readout */}
          <div className="grid w-full grid-cols-2 gap-2 min-w-0 [&>*]:min-w-0 sm:grid-cols-3 sm:gap-2.5 lg:w-auto lg:min-w-[420px]">
            <div className="rounded-xl border border-white/10 bg-[#0B3833] px-3 py-3 sm:px-3.5">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#EEF3F1]/80">
                <Clock className="w-3.5 h-3.5 shrink-0 text-[#F4A62A]" />
                <span>Focus today</span>
              </div>
              <div className="mt-0.5 text-xl font-bold tabular-nums text-white">
                {sprintState.pomodoroFocusMinutesLogged}m
              </div>
              <div className="text-[11px] tabular-nums text-[#EEF3F1]/70">
                {sprintState.pomodoroBlocksCompleted} blocks
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0B3833] px-3 py-3 sm:px-3.5">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#EEF3F1]/80">
                <Flame className="w-3.5 h-3.5 shrink-0 text-[#F4A62A]" />
                <span>5 targets</span>
              </div>
              <div className="mt-0.5 text-xl font-bold tabular-nums text-[#F4A62A]">
                {quotaCounts.pct}%
              </div>
              <div className="text-[11px] tabular-nums text-[#EEF3F1]/70">
                {quotaCounts.done}/{quotaCounts.total} done
              </div>
            </div>

            <div className="col-span-2 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0B3833] px-3 py-3 sm:col-span-1 sm:block sm:px-3.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-[#EEF3F1]/80">
                  <Brain className="w-3.5 h-3.5 shrink-0 text-[#F4A62A]" />
                  <span>SR queue</span>
                </div>
                <div className="text-[11px] leading-snug text-[#EEF3F1]/70">
                  missed exam items · {queuedQuestions.length} queued
                </div>
              </div>
              <div className="shrink-0 text-xl font-bold tabular-nums text-white sm:mt-0.5">
                {dueQueueItems.length}
                <span className="ml-1 text-[11px] font-semibold text-[#EEF3F1]/70 sm:hidden">due</span>
              </div>
            </div>
          </div>
        </div>

        {/* Clean Single-Row Daily Streak Reminder Control */}
        <div className="flex flex-col gap-3 border-t border-white/10 pt-3 text-xs lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-2 text-[#EEF3F1]/85 sm:items-center">
            {reminderSettings.enabled ? (
              <Bell className="mt-0.5 w-4 h-4 text-[#F4A62A] shrink-0 sm:mt-0" />
            ) : (
              <BellOff className="mt-0.5 w-4 h-4 text-white/60 shrink-0 sm:mt-0" />
            )}
            <div className="min-w-0 leading-snug">
              <span className="font-semibold">Daily Streak Reminder</span>
              <span className="block tabular-nums text-[#EEF3F1]/80 sm:ml-2 sm:inline">
                {reminderSettings.enabled
                  ? `${formatDaysSummary(reminderSettings.daysOfWeek)} · ${formatNextReminderLabel(reminderSettings)}`
                  : 'Protect your IELTS streak with a recurring daily alert'}
              </span>
            </div>
          </div>

          <div className="grid w-full min-w-0 grid-cols-2 gap-2 [&>*]:min-w-0 lg:flex lg:w-auto lg:shrink-0 lg:flex-wrap lg:items-center lg:justify-end">
            <button
              type="button"
              data-testid="daily-sprint-intelligence-trigger"
              onClick={() => {
                audioManager.playUiClick('soft');
                setIsIntelligenceOpen(true);
              }}
              className="col-span-2 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-white/15 px-3 py-2 text-center text-xs font-bold leading-snug text-white transition hover:bg-white/25 cursor-pointer lg:col-span-1"
            >
              <Brain className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>
                Pace index {sprintIntelligence.velocityScore} (est.) · {sprintIntelligence.difficultyLabel}
              </span>
            </button>
            <input
              type="time"
              value={reminderSettings.reminderTime}
              onChange={(e) => handleReminderTimeChange(e.target.value)}
              aria-label="Daily reminder time"
              className="min-h-[44px] w-full px-2.5 py-2 rounded-lg bg-[#0B3833] border border-white/15 text-xs font-mono text-white focus:outline-none focus:ring-2 focus:ring-[#F4A62A] lg:w-auto"
            />
            <button
              type="button"
              data-testid="daily-streak-reminder-toggle"
              onClick={handleToggleStreakReminder}
              className={`min-h-[44px] w-full px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer lg:w-auto ${
                reminderSettings.enabled
                  ? 'bg-[#F4A62A] text-[#0E1F1E] hover:bg-[#d98f1d]'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {reminderSettings.enabled ? 'Reminder On' : 'Enable Reminder'}
            </button>
            <button
              type="button"
              onClick={() => setShowReminderDrawer((v) => !v)}
              className="min-h-[44px] w-full px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition cursor-pointer lg:w-auto"
            >
              {showReminderDrawer ? 'Hide Schedule' : 'Schedule'}
            </button>
            <button
              type="button"
              onClick={handleQuickTestReminder}
              className="min-h-[44px] w-full px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#F4A62A] text-xs font-semibold transition cursor-pointer lg:w-auto"
            >
              Test
            </button>
          </div>
        </div>
      </section>

      {/* Creative Bundle 1: streak ramp + Sprint Battle */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start min-w-0">
        <section
          data-testid="daily-streak-ramp"
          aria-label="Your streak"
          className="lg:col-span-2 min-w-0 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-[#FEF6E8] dark:bg-[#F4A62A]/15 shrink-0">
              <Flame className="w-6 h-6 text-[#F4A62A]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-xl font-bold tabular-nums text-[#0E1F1E] dark:text-white leading-tight">
                {streakDays}-day streak
              </div>
              <div className="text-xs text-[#566664] dark:text-slate-400">
                {streakRamp.phase === 'first-10'
                  ? `First 10 days · day ${streakRamp.dayInRamp} of 10`
                  : streakRamp.phase === 'building'
                    ? 'Habit building'
                    : 'Established routine'}
              </div>
            </div>
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 px-2.5 py-1 text-xs font-bold tabular-nums text-[#0F4C45] dark:text-[#6EE7B7] shrink-0">
              <Snowflake className="w-3.5 h-3.5" aria-hidden="true" />
              {streakRamp.freezes} freeze{streakRamp.freezes === 1 ? '' : 's'}
            </span>
          </div>
          {streakRamp.phase === 'first-10' && (
            <div
              className="flex gap-1"
              role="progressbar"
              aria-valuenow={streakRamp.dayInRamp ?? 0}
              aria-valuemin={0}
              aria-valuemax={10}
              aria-label={`Day ${streakRamp.dayInRamp} of your first 10`}
            >
              {Array.from({ length: 10 }, (_, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className={`h-1.5 flex-1 rounded-full ${
                    i < (streakRamp.dayInRamp ?? 0)
                      ? 'bg-[#F4A62A]'
                      : 'bg-[#D3DDDA] dark:bg-slate-700'
                  }`}
                />
              ))}
            </div>
          )}
          <p className="text-sm text-[#0E1F1E] dark:text-slate-200 leading-snug">
            {streakRamp.message}
          </p>
          <p lang="bn" className="text-xs text-[#566664] dark:text-slate-400 leading-snug">
            {streakRamp.bangla}
          </p>
          <p className="text-xs text-[#566664] dark:text-slate-400 leading-snug">
            {streakRamp.freezeHint}
          </p>
        </section>

        <div className="lg:col-span-3 min-w-0">
          <Suspense
            fallback={
              <div
                className="min-h-[240px] rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] animate-pulse"
                aria-label="Loading Sprint Battle"
              />
            }
          >
            <SprintBattle />
          </Suspense>
        </div>
      </div>

      {showReminderDrawer && (
        <Suspense fallback={<div className="min-h-[240px] rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] animate-pulse" aria-label="Loading panel" />}>
        <DailyReminderSettingsPanel
          compact
          onShowToast={onShowToast}
          onNavigate={onNavigate}
          targetBand={user?.progress?.targetBand}
        />
        </Suspense>
      )}

      {/* =====================================================================
          2. CLEAN 4-TAB WORKSPACE SWITCHER (ZERO WALL-OF-CARDS CLUTTER)
      ===================================================================== */}
      <div
        role="tablist"
        aria-label="Daily Sprint Studio Sections"
        className="flex flex-nowrap items-stretch gap-1.5 p-1.5 rounded-2xl max-w-full overflow-x-auto overscroll-x-contain sm:overflow-visible sm:flex-wrap snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30"
      >
        {studioTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeStudioTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`studio-tab-${tab.id}`}
              onClick={() => {
                audioManager.playUiClick('tab');
                setActiveStudioTab(tab.id);
              }}
              className={`relative shrink-0 snap-start sm:flex-1 min-w-[104px] sm:min-w-[140px] min-h-[52px] sm:min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-center cursor-pointer ${
                isActive
                  ? 'text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="daily-sprint-studio-tab"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-xl bg-[#0F4C45]"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 flex flex-col items-center gap-0.5 whitespace-nowrap sm:flex-row sm:gap-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </span>
                {tab.meta && (
                  <span
                    className={`text-[10px] font-semibold tabular-nums ${
                      isActive ? 'text-[#FDE68A]' : 'text-[#566664] dark:text-slate-400'
                    }`}
                  >
                    ({tab.meta})
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          3. ACTIVE TAB WORKSPACE CONTENT
      ===================================================================== */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeStudioTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: EASE_EDITORIAL }}
        >
          {activeStudioTab === 'focus' && (
            <Suspense fallback={<div className="min-h-[240px] rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] animate-pulse" aria-label="Loading panel" />}>
            <PomodoroDailySprintHub
              user={user}
              pools={pools}
              smartBrief={smartBrief}
              cycleOffset={cycleOffset}
              onCycleOffsetChange={setCycleOffset}
              onNavigate={onNavigate}
              onShowToast={onShowToast}
            />
            </Suspense>
          )}

          {activeStudioTab === 'review' && (
            <div className="space-y-5">
              <Suspense fallback={<div className="min-h-[240px] rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] animate-pulse" aria-label="Loading panel" />}><MistakeRescueSession onShowToast={onShowToast} onNavigate={onNavigate} /></Suspense>
            <section
              data-testid="spaced-repetition-warmup-queue"
              className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-4 sm:p-6 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
                <div className="space-y-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#9B6314] dark:text-[#F4A62A] font-semibold">
                    Spaced-Repetition Active Recall (missed Mastery Exam items only) · {dueQueueItems.length} due today
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                    Missed-Item Smart Review Queue (<span lang="bn">মিস হওয়া প্রশ্নগুলোর রিভিশন</span>)
                  </h2>
                  <p className="text-xs text-[#566664] dark:text-slate-400">
                    Questions missed in your Mastery Exam stay queued until you recall them twice across sessions.
                  </p>
                </div>

                {queuedQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      audioManager.playUiClick('toggle');
                      setShowAllQueued((v) => !v);
                    }}
                    className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-semibold cursor-pointer shrink-0"
                  >
                    {showAllQueued
                      ? `Show Due Only (${dueQueueItems.length})`
                      : `Show All Queued (${queuedQuestions.length})`}
                  </button>
                )}
              </div>

              {visibleQueueItems.length === 0 ? (
                <div className="p-5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                      {queuedQuestions.length === 0
                        ? 'Zero missed items in your queue right now.'
                        : 'All caught up for today!'}
                    </div>
                    <p className="text-xs text-[#566664] dark:text-slate-400">
                      Run a Daily Mastery Exam inside Focus &amp; 5 Targets — any tricky misses surface here automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      audioManager.playUiClick('tab');
                      setActiveStudioTab('focus');
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    Go to Focus &amp; Targets
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {visibleQueueItems.map(({ question: q, schedule }) => {
                    const isRevealed = Boolean(revealedQueueIds[q.id]);
                    const isDue = isReviewItemDueToday(schedule);
                    return (
                      <div
                        key={q.id}
                        data-testid={`sr-queue-card-${q.id}`}
                        className="p-4 sm:p-5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="text-[11px] font-mono text-[#566664] dark:text-slate-400">
                              <span className="font-semibold text-[#0F4C45] dark:text-[#6EE7B7]">
                                {q.sectionLabel}
                              </span>
                              {' · '}
                              <span className={isDue ? 'text-[#9B6314] dark:text-[#F4A62A] font-semibold' : ''}>
                                {isDue ? 'Due Today' : `Next: ${schedule?.nextReviewDate}`}
                              </span>
                              {schedule ? ` · Rep ${schedule.repetition}/2` : ''}
                            </div>
                            <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                              {q.targetTerm}
                            </h3>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              audioManager.playUiClick('soft');
                              speakEnglishTerm(q.targetTerm);
                            }}
                            title="Hear British pronunciation"
                            className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#6EE7B7] cursor-pointer"
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                        </div>

                        <p className="text-xs text-[#384543] dark:text-slate-300 leading-relaxed">
                          {q.prompt}
                        </p>

                        {isRevealed && (
                          <div className="p-3.5 rounded-xl bg-white dark:bg-[#11201E] border border-[#1F8A70]/30 space-y-1.5 text-xs">
                            <div className="font-bold text-emerald-700 dark:text-emerald-300">
                              ✓ Answer: {q.options[q.correctIndex]}
                            </div>
                            <div className="font-semibold text-[#0F4C45] dark:text-[#6EE7B7]">
                              <span lang="bn">বাংলা অর্থ</span>: <span lang="bn">{q.banglaMeaning}</span>
                            </div>
                            <div lang="bn" className="text-[#384543] dark:text-slate-300">
                              {q.explanationBangla}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                audioManager.playUiClick('soft');
                                speakBanglaCue(q.explanationBangla, q.explanationEnglish);
                              }}
                              className="mt-1 inline-flex min-h-[44px] items-center gap-1 px-3 py-2 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#6EE7B7] text-[11px] font-bold cursor-pointer"
                            >
                              <Volume2 className="w-3 h-3" />
                              <span lang="bn">বাংলা ব্যাখ্যা শুনুন</span>
                            </button>
                          </div>
                        )}

                        <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                          <button
                            type="button"
                            onClick={() => {
                              audioManager.playUiClick('soft');
                              setRevealedQueueIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }));
                            }}
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] cursor-pointer sm:w-auto"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
                            <span>{isRevealed ? 'Hide Answer' : 'Reveal Answer & Bangla'}</span>
                          </button>

                          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleReviewAction(q, false)}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Still Tricky</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewAction(q, true)}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Got It</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
            </div>
          )}

          {activeStudioTab === 'missions' && (
            <DailySprintMissionHub
              userId={user?.id ?? null}
              weakestSkill={smartBrief.weakestSkill}
              onNavigate={onNavigate}
              onShowToast={onShowToast}
            />
          )}

          {activeStudioTab === 'speaking' && activeSpeakingCard && (
            <section
              data-testid="speaking-bangla-confidence-hub"
              className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-4 sm:p-6 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
                <div className="space-y-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] font-semibold">
                    British Model (EN-GB) · <span lang="bn">বাংলা কনফিডেন্স কোচিং</span> (BN-BD)
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                    Speaking Part 2 &amp; 3 Cue Card Coach
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    audioManager.playUiClick('soft');
                    onNavigate('/practice/speaking');
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
                  <span>Open AI Speaking</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {pools.speakingCards.map((card, idx) => {
                  const isActive = idx === activeSpeakingIdx % pools.speakingCards.length;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => {
                        audioManager.playUiClick('tab');
                        setActiveSpeakingIdx(idx);
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition border cursor-pointer ${
                        isActive
                          ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                          : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45]'
                      }`}
                    >
                      {card.partLabel}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-3">
                  <div className="text-[11px] font-mono uppercase tracking-wider font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
                    {activeSpeakingCard.partLabel}
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                    {activeSpeakingCard.topicTitle}
                  </h3>
                  <p className="text-xs text-[#384543] dark:text-slate-300 leading-relaxed">
                    {activeSpeakingCard.cuePrompt}
                  </p>
                  <ul className="space-y-1 text-xs text-[#566664] dark:text-slate-400 list-disc pl-4">
                    {activeSpeakingCard.bulletPoints.map((bp, i) => (
                      <li key={i}>{bp}</li>
                    ))}
                  </ul>
                  <div className="pt-2 border-t border-[#D3DDDA]/60 dark:border-[#1F8A70]/25 text-xs text-[#0F4C45] dark:text-[#6EE7B7]">
                    <strong className="text-[#0E1F1E] dark:text-white">Target C1 Phrases:</strong>{' '}
                    {activeSpeakingCard.targetPhrases.join(' · ')}
                  </div>
                </div>

                <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#1F8A70]/30 space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
                        Band 8.5 Sample Opener (EN-GB)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          audioManager.playUiClick('soft');
                          speakEnglishTerm(activeSpeakingCard.band8OpenerEnglish, 0.92);
                        }}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-3 py-2 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                        <span>Hear British Model</span>
                      </button>
                    </div>
                    <p className="p-3 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-xs italic text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed">
                      “{activeSpeakingCard.band8OpenerEnglish}”
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span lang="bn" className="text-xs font-bold text-[#92400E] dark:text-[#FDE68A]">
                        বাংলা কনফিডেন্স ও উচ্চারণ টিপস
                      </span>
                      <button
                        type="button"
                        data-testid="speaking-bangla-audio-btn"
                        onClick={() => {
                          audioManager.playUiClick('soft');
                          speakBanglaCue(
                            `${activeSpeakingCard.banglaConfidenceTip} ${activeSpeakingCard.banglaPronunciationFocus}`,
                            activeSpeakingCard.englishTipFallback
                          );
                        }}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-3 py-2 rounded-lg bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] text-[11px] font-bold cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span lang="bn">বাংলা অডিও টিপ শুনুন</span>
                      </button>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-[#11201E] border border-[#F4A62A]/40 text-xs space-y-1.5">
                      <p lang="bn" className="font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed">
                        {activeSpeakingCard.banglaConfidenceTip}
                      </p>
                      <p lang="bn" className="text-[#0F4C45] dark:text-[#6EE7B7] leading-relaxed">
                        {activeSpeakingCard.banglaPronunciationFocus}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <Suspense fallback={<div className="min-h-[240px] rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] animate-pulse" aria-label="Loading panel" />}>
              <SpeakingShadowingDrill
                card={activeSpeakingCard}
                onShowToast={onShowToast}
              />
              </Suspense>
            </section>
          )}
        </motion.div>
      </AnimatePresence>
      {intelligenceEverOpened && (
      <Suspense fallback={null}>
      <SmartSprintIntelligenceOverlay
        isOpen={isIntelligenceOpen}
        onClose={() => setIsIntelligenceOpen(false)}
        intelligence={sprintIntelligence}
        adaptivePath={pools.adaptivePath}
        topVocabItems={pools.vocabulary}
        topGrammarRules={pools.grammar}
        onDifficultyApplied={(pref) => setDifficultyPref(pref)}
        onShowToast={onShowToast}
      />
      </Suspense>
      )}
    </div>
  );
};
