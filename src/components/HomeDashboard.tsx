import React, { useEffect, useMemo, useState } from 'react';
import {
  Target,
  Calendar,
  ArrowRight,
  RotateCcw,
  Award,
  Zap,
  Flame
} from 'lucide-react';
import { UserProfile } from '../types';
import { audioManager } from '../services/AudioManager';
import { sanitizeCandidateName } from '../utils/nameSanitizer';
import { loadDiagnosticResult } from '../services/diagnosticResultStore';
import { useExamDate } from '../services/examDateStore';
import { loadOnboardingSurvey } from '../services/onboardingSurveyStore';
import { HomeExtendedBlocks } from './home/HomeExtendedBlocks';
import { AnimatedNumber, FadeInSection, StaggerGroup, StaggerItem } from './common/MotionPrimitives';
import { SegmentedProgress } from './common/ReelEffects2';
import { AuroraBackdrop, Magnetic } from './common/PremiumEffects';
import { VaultFlashQuizModal } from './daily/VaultFlashQuizModal';
import { aggregateExamHistory, validateOptionalHalfBand } from '../utils/historyAggregation';
import { normalizeCompletedDiagnosticScores } from '../utils/scorePredictor';
import { deriveActivitySummary, deriveDailyMinutes, deriveExamTrack, deriveSkillBands, deriveVaultCounts } from '../utils/studentNumbers';
import { getStreakState } from '../services/streakService';
import { SmartNextActionCard } from './home/SmartNextActionCard';
import type { SmartDashboardInput, SmartSkill } from '../utils/smartDashboard';
import { getMistakes } from '../utils/vaultStorage';
import {
  DAILY_SPRINT_SYNCED_EVENT,
  loadDailySprintProgress
} from '../utils/dailySprintProgressStore';
import { computeSmartSprintBrief } from '../utils/smartSprintBrief';
import { ScorePredictorCard } from './home/ScorePredictorCard';
import { FeatureFinder } from './home/FeatureFinder';
import {
  loadSprintBudget,
  SPRINT_BUDGET_STORAGE_KEY,
  saveSprintBudget,
  SkillReadinessBar,
  SprintBudgetSelector
} from './home/DashboardBlueprintCards';
import { sprintBudgetOptions, type SprintBudgetMinutes } from '../utils/dashboardBlueprint';
import { deriveJourney, deriveTodayPlan } from '../utils/creativeBundle';
import {
  deriveCreativeBandEvidence,
  deriveCreativeDailyCounts,
  deriveCreativeWeakSkill,
  mistakesReviewedToday,
  openMistakeCount,
  weakSkillPractisedToday
} from '../utils/creativeIntegration';
import { BandJourneyMap } from './creative/BandJourneyMap';
import { TodaysPlan } from './creative/TodaysPlan';
import {
  applySavedPracticeResume,
  collectSavedPracticeSessions,
  SAVED_PRACTICE_DRAFT_EVENTS,
  type SavedPracticeSession
} from '../utils/savedPracticeSessions';

interface HomeDashboardProps {
  user?: UserProfile | null;
  onNavigate: (path: string) => void;
  onShowToast: (msg: string) => void;
  onOpenBandModal: () => void;
  examMode?: 'Academic' | 'General Training';
}

export const HomeDashboard: React.FC<HomeDashboardProps> = React.memo(({
  user,
  onNavigate,
  onShowToast,
  onOpenBandModal,
  examMode
}) => {
  const sanitizedFirstName = user ? sanitizeCandidateName(user.name, user.email) : 'Candidate';
  const [diagnostic, setDiagnostic] = useState(() => loadDiagnosticResult());
  const [survey, setSurvey] = useState(() => loadOnboardingSurvey());
  const [sprintProgress, setSprintProgress] = useState(() => loadDailySprintProgress());
  const [vaultVersion, setVaultVersion] = useState<number>(0);
  // Saved drafts on this device — the same collector Practice uses,
  // so dashboard resume/skill cards cannot disagree with Practice.
  const [savedSessions, setSavedSessions] = useState<SavedPracticeSession[]>(() =>
    collectSavedPracticeSessions(undefined, user?.id)
  );
  const [isVaultQuizOpen, setIsVaultQuizOpen] = useState(false);
  // One shared budget anchored to the daily goal: Up Next, the sprint
  // plan and the study-goal ring all show the same minutes by default.
  // THE daily goal for the whole dashboard (goal ring, sprint budget,
  // Weekly Momentum): one derivation, recomputed every render so a
  // late-hydrating profile/diagnostic can never leave one card on the
  // 30-min default while another shows the stored 60.
  const dailyGoalMinutes = deriveDailyMinutes({
    profileDailyMinutes: user?.progress?.dailyMinutes,
    diagnosticDailyMinutes: diagnostic?.dailyMinutes,
    surveyDailyMinutes: survey?.dailyMinutes
  });
  const [sprintBudget, setSprintBudget] = useState<SprintBudgetMinutes>(() =>
    loadSprintBudget(dailyGoalMinutes)
  );
  const [budgetExplicitlyChosen, setBudgetExplicitlyChosen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SPRINT_BUDGET_STORAGE_KEY) !== null;
    } catch {
      return false;
    }
  });
  // Until the learner picks a budget themselves, it follows the goal.
  useEffect(() => {
    if (!budgetExplicitlyChosen) setSprintBudget(dailyGoalMinutes);
  }, [dailyGoalMinutes, budgetExplicitlyChosen]);
  const handleSprintBudgetChange = (next: SprintBudgetMinutes) => {
    setSprintBudget(next);
    setBudgetExplicitlyChosen(true);
    saveSprintBudget(next);
  };

  const smartBrief = useMemo(
    () => computeSmartSprintBrief(user, sprintProgress),
    [sprintProgress, user, vaultVersion]
  );


  useEffect(() => {
    const refresh = () => {
      setDiagnostic(loadDiagnosticResult());
      setSurvey(loadOnboardingSurvey());
      setSprintProgress(loadDailySprintProgress());
      setSavedSessions(collectSavedPracticeSessions(undefined, user?.id));
      setVaultVersion((v) => v + 1);
    };
    window.addEventListener('bandsprint_cloud_sync_updated', refresh);
    window.addEventListener('bandsprint_diagnostic_saved', refresh);
    window.addEventListener('bandsprint_onboarding_survey_saved', refresh);
    window.addEventListener('bandsprint_streak_updated', refresh);
    window.addEventListener('bandsprint_tasks_updated', refresh);
    window.addEventListener('user_progress_updated', refresh);
    window.addEventListener('user_auth_updated', refresh);
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, refresh);
    window.addEventListener('vault_updated', refresh);
    for (const evt of SAVED_PRACTICE_DRAFT_EVENTS) window.addEventListener(evt, refresh);
    return () => {
      window.removeEventListener('bandsprint_cloud_sync_updated', refresh);
      window.removeEventListener('bandsprint_diagnostic_saved', refresh);
      window.removeEventListener('bandsprint_onboarding_survey_saved', refresh);
      window.removeEventListener('bandsprint_streak_updated', refresh);
      window.removeEventListener('bandsprint_tasks_updated', refresh);
      window.removeEventListener('user_progress_updated', refresh);
      window.removeEventListener('user_auth_updated', refresh);
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, refresh);
        window.removeEventListener('vault_updated', refresh);
        for (const evt of SAVED_PRACTICE_DRAFT_EVENTS) window.removeEventListener(evt, refresh);
      };
  }, [user?.id]);

  const examDateSnapshot = useExamDate(user);
  const profileActiveSession = user?.progress?.activeSession;
  const topSavedSession = savedSessions[0] || null;
  const resumeSavedSession = (session: SavedPracticeSession) => {
    audioManager.playUiClick('check');
    onNavigate(applySavedPracticeResume(session));
  };
  const intendedFormat = deriveExamTrack({ selected: examMode, profileFormat: user?.progress?.intendedFormat, diagnosticFormat: diagnostic?.examType, surveyTrack: survey?.examTrack });
  const budgetOptions = sprintBudgetOptions(dailyGoalMinutes);
  const daysRemaining = examDateSnapshot.daysRemaining;

  const normalizedDiagnostic = useMemo(
    () => normalizeCompletedDiagnosticScores(diagnostic),
    [diagnostic]
  );

  // One derivation for band/target (studentNumbers) — the same numbers
  // Progress, Analytics and Barnaby show, samples excluded.
  const derivedBands = useMemo(() => {
    let mistakes = [] as ReturnType<typeof getMistakes>;
    try {
      mistakes = getMistakes();
    } catch {
      mistakes = [];
    }
    return deriveSkillBands({
      examHistory: user?.progress?.examHistory || [],
      diagnostic,
      profileTargetBand: user?.progress?.targetBand,
      surveyTargetBand: survey?.targetBand,
      mistakes
    });
  }, [user?.progress?.examHistory, user?.progress?.targetBand, diagnostic, survey, vaultVersion]);
  const scorePredictor = derivedBands.predictor;
  const targetBand = derivedBands.targetBand;
  const targetSourceLabel =
    derivedBands.targetSource === 'diagnostic'
      ? 'Diagnostic goal'
      : derivedBands.targetSource === 'profile'
        ? 'Profile goal'
        : derivedBands.targetSource === 'survey'
          ? 'Survey goal'
          : 'Default goal';

  // Compute current band estimate from Score Predictor (diagnostic + full mocks) or survey self-estimate
  const currentBandEstimate = useMemo(() => {
    if (scorePredictor.status === 'ready' && scorePredictor.overallEstimate !== null) {
      const agg = aggregateExamHistory(user?.progress?.examHistory || []);
      const mockIsLatest =
        scorePredictor.hasFullMock &&
        (!normalizedDiagnostic ||
          (agg.overall.latestTimestamp ?? 0) >= normalizedDiagnostic.createdAt);
      return {
        value: scorePredictor.overallEstimate,
        source: mockIsLatest ? 'Latest full mock' : 'Diagnostic est.'
      };
    }
    const selfEst =
      validateOptionalHalfBand(user?.progress?.currentBandEstimate, 1.0) ??
      validateOptionalHalfBand(survey?.currentBand, 1.0);
    if (selfEst !== null) {
      return { value: selfEst, source: 'Survey est.' };
    }
    return null;
  }, [
    scorePredictor,
    normalizedDiagnostic,
    user?.progress?.examHistory,
    user?.progress?.currentBandEstimate,
    survey
  ]);

  // Smart dashboard input (Part A): only real derivations — weakest
  // skill/band from studentNumbers, due counts from the vault + Daily
  // Sprint queues, streak/activity from the streak store, countdown
  // from examDateStore. Unknowns stay null; nothing is fabricated.
  const smartInput = useMemo<SmartDashboardInput>(() => {
    let mistakes = [] as ReturnType<typeof getMistakes>;
    try {
      mistakes = getMistakes();
    } catch {
      mistakes = [];
    }
    const activity = deriveActivitySummary({
      streakState: getStreakState(),
      examHistory: user?.progress?.examHistory || []
    });
    const predictorWeakest = scorePredictor.weakestSkill;
    // Measured weakest only. A survey/diagnostic focus preference is
    // not a measurement; without a baseline the plan must say
    // Not assessed / diagnostic, never "weakest measured skill".
    return {
      hasBaseline: derivedBands.hasBaseline,
      weakestSkill: derivedBands.hasBaseline
        ? ((predictorWeakest?.skill as SmartSkill | undefined) || null)
        : null,
      weakestBand: predictorWeakest && predictorWeakest.estimatedBand > 0
        ? predictorWeakest.estimatedBand
        : null,
      dueVaultCount: deriveVaultCounts(mistakes).due,
      dueDailyReviewCount: smartBrief.dueReviewCount,
      streakDays: activity.streakDays,
      activeToday: activity.activeToday,
      todayMinutes: activity.todayMinutes,
      dailyGoalMinutes: dailyGoalMinutes,
      // examDateStore returns null days for a passed date; -1 keeps
      // "passed" distinct from "not set" in the smart derivations.
      examDaysRemaining: examDateSnapshot.examDate
        ? examDateSnapshot.daysRemaining ?? -1
        : null,
      examDateLabel: examDateSnapshot.examDate ? examDateSnapshot.formattedDate : null,
      activeSession: profileActiveSession?.title && profileActiveSession?.module
        ? { title: profileActiveSession.title, route: profileActiveSession.module }
        : topSavedSession
          ? {
              title: `${topSavedSession.skillLabel} ${topSavedSession.title}`,
              route: applySavedPracticeResume(topSavedSession, null)
            }
          : null
    };
  }, [
    derivedBands.hasBaseline,
    scorePredictor,
    diagnostic,
    smartBrief.dueReviewCount,
    dailyGoalMinutes,
    examDateSnapshot,
    profileActiveSession,
    topSavedSession,
    user?.progress?.examHistory,
    vaultVersion
  ]);

  const weakestLabel = useMemo(() => {
    if (!derivedBands.hasBaseline) return null;
    return scorePredictor.weakestSkill?.label || null;
  }, [derivedBands.hasBaseline, scorePredictor]);


  // Creative Bundle 1: journey + today's plan from the same real
  // derivations as every other card — evidence labelled honestly
  // (mock-proven only from a completed full mock overall).
  const creative = useMemo(() => {
    let mistakes = [] as ReturnType<typeof getMistakes>;
    try {
      mistakes = getMistakes();
    } catch {
      mistakes = [];
    }
    const examHistory = user?.progress?.examHistory || [];
    const band = deriveCreativeBandEvidence({
      examHistory,
      diagnosticCreatedAt: normalizedDiagnostic?.createdAt ?? null,
      currentBandEstimate: currentBandEstimate?.value ?? null
    });
    const { dailyDone, dailyTotal } = deriveCreativeDailyCounts(
      sprintProgress,
      dailyGoalMinutes
    );
    const weakSkill = deriveCreativeWeakSkill(derivedBands);
    return {
      journey: deriveJourney({
        currentBand: band.currentBand,
        targetBand,
        evidence: band.evidence,
        skillBands: derivedBands.skillBands,
        dailyDone,
        dailyTotal
      }),
      planSteps: deriveTodayPlan({
        dailyDone,
        dailyTotal,
        weakSkill,
        weakSkillPractisedToday: weakSkillPractisedToday(examHistory, weakSkill),
        openMistakes: openMistakeCount(mistakes),
        mistakesReviewedToday: mistakesReviewedToday(mistakes),
        mockDoneToday: band.mockDoneToday,
        hasMockEvidence: band.hasMockEvidence
      })
    };
  }, [
    user?.progress?.examHistory,
    normalizedDiagnostic,
    currentBandEstimate,
    sprintProgress,
    dailyGoalMinutes,
    derivedBands,
    targetBand,
    vaultVersion
  ]);

  // ONE canonical first move (smartSprintBrief.nextAction): the hero,
  // Up Next, Barnaby's tip, the predictor and the Daily Sprint header
  // all render this same derivation — resume beats diagnostic/sprint.
  const canonicalAction = smartBrief.nextAction;
  const primaryHeroAction = useMemo(() => ({
    label: canonicalAction.label,
    hint: canonicalAction.reason,
    path: canonicalAction.route,
    isResume: canonicalAction.kind === 'resume',
    savedSession:
      canonicalAction.kind === 'resume' && !profileActiveSession
        ? topSavedSession
        : null
  }), [canonicalAction, profileActiveSession, topSavedSession]);

  return (
    <div className="w-full min-w-0 space-y-6 pb-24 md:pb-16 animate-fade-in">
      {/* =====================================================================
          1. EDITORIAL HEADER — flat solid block, hairline rules,
             left-aligned type, tabular figures. No gradient, glow,
             glass, parallax or sparkle decoration.
      ===================================================================== */}
      <section
        data-testid="daily-command-center-hero"
        data-barnaby-avoid="true"
        className="relative overflow-hidden rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-ivory border border-[#0B3A35] p-3 sm:p-8 text-left"
      >
        <AuroraBackdrop />
        <div className="relative flex flex-col lg:flex-row lg:items-start justify-between gap-2.5 sm:gap-6">
          {/* Left: Greeting + Next Best Action */}
          <div className="space-y-1.5 sm:space-y-3 max-w-2xl min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-white/15 pb-1.5 sm:pb-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#EEF3F1]/80">
                {`${intendedFormat} Track · Today’s plan`}
              </p>
              <p className="text-[11px] font-medium text-[#EEF3F1]/80 tabular-nums">
                {`${smartBrief.todayReadinessPct}% of today done`}
              </p>
            </div>
            <h1 className="font-display text-xl sm:text-3xl font-bold tracking-tight text-white break-words">
              {`Welcome back, ${sanitizedFirstName}`}
            </h1>
            <p className="text-xs sm:text-sm text-[#EEF3F1]/85 leading-snug sm:leading-relaxed max-w-xl">
              {primaryHeroAction.hint}
            </p>

            <div className="pt-1 flex flex-wrap items-center gap-3">
              <Magnetic>
              <button
                type="button"
                onClick={() => {
                  if (primaryHeroAction.savedSession) {
                    resumeSavedSession(primaryHeroAction.savedSession);
                    return;
                  }
                  audioManager.playUiClick('check');
                  onNavigate(primaryHeroAction.path);
                }}
                className="min-h-[44px] max-w-full px-4 sm:px-5 py-2 sm:py-2.5 rounded-md bg-[#F4A62A] hover:bg-[#d98f1d] active:bg-[#c47f16] text-[#0E1F1E] font-bold text-sm text-left transition-colors flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                {primaryHeroAction.isResume ? (
                  <RotateCcw className="w-4 h-4 shrink-0" />
                ) : (
                  <ArrowRight className="w-4 h-4 shrink-0" />
                )}
                <span className="min-w-0 break-words">{primaryHeroAction.label}</span>
              </button>
              </Magnetic>
            </div>
            {/* Segmented progress: today's plan, flat segments. */}
            <SegmentedProgress
              value={smartBrief.todayReadinessPct}
              max={100}
              segments={10}
              label={`${smartBrief.todayReadinessPct}% of today's plan done`}
              className="max-w-md pt-1"
            />
          </div>

          {/* Right: Clean Tabular Band & Countdown Metrics */}
          <StaggerGroup className="grid grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-2 sm:gap-2.5 w-full min-w-0 lg:w-auto lg:shrink-0" stagger={0.06}>
            <StaggerItem className="min-w-0 h-full">
              <button
                type="button"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onNavigate(diagnostic ? '/progress' : '/learn/diagnostic');
                }}
                className="h-full w-full min-w-0 max-w-full px-2 sm:px-3.5 py-1.5 sm:py-3.5 rounded-md bg-transparent hover:bg-[#0B3A35] border border-white/15 hover:border-white/35 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4A62A] cursor-pointer min-h-[44px]"
                title="View Band Progress"
              >
                <div className="flex items-start gap-1 text-[11px] leading-tight text-[#EEF3F1]/90 font-medium min-w-0">
                  <Award className="w-3.5 h-3.5 text-[#F4A62A] shrink-0" />
                  <span className="min-w-0 break-words">Current Est.</span>
                </div>
                <div className="bs-numeric text-base sm:text-lg font-bold text-white font-mono tabular-nums mt-0.5">
                  {currentBandEstimate ? <AnimatedNumber value={currentBandEstimate.value} decimals={1} /> : '—'}
                </div>
                <div className="text-[10px] leading-tight text-[#EEF3F1]/85 break-words">
                  {currentBandEstimate ? currentBandEstimate.source : 'Not assessed'}
                </div>
              </button>
            </StaggerItem>

            <StaggerItem className="min-w-0 h-full">
              <button
                type="button"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onOpenBandModal();
                }}
                className="h-full w-full min-w-0 max-w-full px-2 sm:px-3.5 py-1.5 sm:py-3.5 rounded-md bg-transparent hover:bg-[#0B3A35] border border-white/15 hover:border-white/35 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4A62A] cursor-pointer min-h-[44px]"
                title="Click to edit Target Band"
              >
                <div className="flex items-start gap-1 text-[11px] leading-tight text-[#EEF3F1]/90 font-medium min-w-0">
                  <Target className="w-3.5 h-3.5 text-[#F4A62A] shrink-0" />
                  <span className="min-w-0 break-words">Target Band</span>
                </div>
                <div className="bs-numeric text-base sm:text-lg font-bold text-white font-mono tabular-nums mt-0.5">
                  <AnimatedNumber value={targetBand} decimals={1} />
                </div>
                <div className="text-[10px] leading-tight text-[#EEF3F1]/85 break-words">{targetSourceLabel} · tap to set</div>
              </button>
            </StaggerItem>

            <StaggerItem className="min-w-0 h-full">
              <button
                type="button"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onNavigate('/profile/details');
                }}
                className="h-full w-full min-w-0 max-w-full px-2 sm:px-3.5 py-1.5 sm:py-3.5 rounded-md bg-transparent hover:bg-[#0B3A35] border border-white/15 hover:border-white/35 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4A62A] cursor-pointer min-h-[44px]"
                title="Click to edit Exam Date"
              >
                <div className="flex items-start gap-1 text-[11px] leading-tight text-[#EEF3F1]/90 font-medium min-w-0">
                  <Calendar className="w-3.5 h-3.5 text-[#F4A62A] shrink-0" />
                  <span className="min-w-0 break-words">Exam Day</span>
                </div>
                {examDateSnapshot.examDate && examDateSnapshot.daysRemaining !== null ? (
                  <>
                    <div className="bs-numeric text-base sm:text-lg font-bold text-[#F4A62A] font-mono tabular-nums mt-0.5">
                      <AnimatedNumber value={examDateSnapshot.daysRemaining} decimals={0} suffix="d" />
                    </div>
                    <div className="text-[10px] leading-tight text-[#EEF3F1]/85 break-words">
                      {examDateSnapshot.formattedDate}
                    </div>
                  </>
                ) : examDateSnapshot.examDate ? (
                  <>
                    <div className="text-sm sm:text-base font-bold text-[#F4A62A] font-mono mt-0.5">
                      Passed
                    </div>
                    <div className="text-[10px] leading-tight text-[#EEF3F1]/85 break-words">
                      {examDateSnapshot.formattedDate}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-sm sm:text-base font-bold text-[#F4A62A] mt-0.5 leading-tight break-words">
                      Not scheduled
                    </div>
                    <div className="text-[10px] leading-tight text-[#EEF3F1]/85 break-words">Tap to set</div>
                  </>
                )}
              </button>
            </StaggerItem>
          </StaggerGroup>
        </div>
      </section>

      {/* =====================================================================
          1.75 SCORE PREDICTOR (Diagnostic + Full Mock Estimates, Weakest Skill First)
      ===================================================================== */}
      {/* Creative Bundle 1: Band Journey Map + Today's Plan */}
      <FadeInSection immediate delay={0.03} y={8}>
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start min-w-0">
          <BandJourneyMap
            journey={creative.journey}
            diagnosticHref="/learn/diagnostic"
            onNavigate={onNavigate}
            className="lg:col-span-3 min-w-0"
          />
          <TodaysPlan
            steps={creative.planSteps}
            onNavigate={onNavigate}
            className="lg:col-span-2 min-w-0"
          />
        </div>
      </FadeInSection>

      <FadeInSection immediate delay={0.04} y={8}>
        <SmartNextActionCard
          input={smartInput}
          nextAction={canonicalAction}
          onNavigate={(path) => {
            // Resume action: restore the exact paper/set selection
            // before opening the room, not just the route.
            if (topSavedSession && !profileActiveSession && path === smartInput.activeSession?.route) {
              resumeSavedSession(topSavedSession);
              return;
            }
            onNavigate(path);
          }}
          onOpenBandModal={onOpenBandModal}
          budget={sprintBudget}
          budgetOptions={budgetOptions}
          onBudgetChange={handleSprintBudgetChange}
        />
      </FadeInSection>

      <FadeInSection immediate delay={0.06} y={8}>
        <ScorePredictorCard predictor={scorePredictor} onNavigate={onNavigate} nextAction={canonicalAction} />
      </FadeInSection>

      {savedSessions.length > 0 && (
        <FadeInSection immediate delay={0.065} y={8}>
          <section data-testid="dashboard-resume-strip" className="space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 min-w-0">
              <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
                Pick Up Where You Left Off
              </h2>
              <span className="text-xs font-medium text-[#3E4F4C] dark:text-slate-200">
                Auto-saved drafts on this device
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {savedSessions.slice(0, 3).map((session) => (
                <button
                  key={session.key}
                  type="button"
                  data-testid="dashboard-resume-card"
                  onClick={() => resumeSavedSession(session)}
                  className="p-4 text-left flex items-center justify-between gap-3 rounded-lg bg-white dark:bg-[#11201E] border border-[#A9C2BB] dark:border-[#1F8A70]/60 hover:border-[#0F4C45] dark:hover:border-[#F4A62A]/75 transition-colors cursor-pointer min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]"
                >
                  <span className="min-w-0 space-y-1">
                    <span className="block text-[11px] font-mono text-[#0F4C45] dark:text-[#F4A62A] font-semibold tabular-nums">
                      {session.skillLabel} · {session.progressLabel}
                    </span>
                    <span className="block text-sm font-bold text-[#0E1F1E] dark:text-white truncate">
                      Resume {session.title}
                    </span>
                  </span>
                  <RotateCcw className="w-4 h-4 shrink-0 text-[#0F4C45] dark:text-[#F4A62A]" />
                </button>
              ))}
            </div>
          </section>
        </FadeInSection>
      )}

      <FadeInSection immediate delay={0.07} y={8}>
        <SkillReadinessBar
          skillBands={derivedBands.skillBands}
          targetBand={targetBand}
          targetIsDefault={derivedBands.targetIsDefault}
          onNavigate={onNavigate}
        />
      </FadeInSection>

      <FadeInSection immediate delay={0.075} y={8}>
        <FeatureFinder userId={user?.id} onNavigate={onNavigate} />
      </FadeInSection>

      {/* =====================================================================
          2. MAIN 12-COLUMN WORKSPACE (Compact Daily Sprint Launcher + 4-Skill Matrix + Right Sidebar)
      ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 8 Columns: Executive Daily Sprint Launcher Card + Unified 4-Skill Matrix */}
        <FadeInSection immediate delay={0.08} y={10} className="lg:col-span-8 space-y-6">
          <section
            data-testid="home-daily-sprint-launcher"
            className="rounded-lg bg-white dark:bg-[#11201E] border border-[#A9C2BB] dark:border-[#1F8A70]/60 p-4 sm:p-5 flex flex-col gap-4"
          >
            <div className="flex items-start gap-4 min-w-0 w-full">
              {/* Homescreen App Icon Shortcut for Daily Sprint */}
              <button
                type="button"
                data-testid="homescreen-daily-sprint-icon"
                onClick={() => {
                  audioManager.playUiClick('check');
                  onNavigate('/learn/daily-sprint');
                }}
                className="group flex flex-col items-center gap-1 shrink-0 cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] focus-visible:ring-offset-2"
                title="Tap to practise Daily IELTS Sprint"
                aria-label="Daily Sprint shortcut"
              >
                <div className="relative w-14 h-14 rounded-lg overflow-hidden border border-[#1F8A70]/40 bg-[#0F4C45]">
                  <img
                    src="/daily-sprint-icon.svg"
                    alt="Daily IELTS Sprint"
                    className="w-full h-full object-cover"
                  />
                </div>
                <span className="text-[10px] font-bold tracking-tight text-[#0F4C45] dark:text-[#6EE7B7]">
                  Daily Sprint
                </span>
              </button>

              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-[11px] font-mono text-[#566664] dark:text-slate-400">
                  <span className="font-bold uppercase tracking-wide text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1">
                    <Flame className="w-3 h-3 text-[#F4A62A]" />
                    <span>Pomodoro timer</span>
                  </span>
                  <span className="tabular-nums whitespace-nowrap">
                    {sprintProgress.pomodoroBlocksCompleted} blocks · {sprintProgress.pomodoroFocusMinutesLogged}m today
                  </span>
                  <span className="tabular-nums font-semibold text-[#0F4C45] dark:text-[#6EE7B7]">
                    {smartBrief.todayReadinessPct}% of today's plan done (items + focus goal)
                  </span>
                  {smartBrief.dueReviewCount > 0 && (
                    <span className="font-semibold text-[#9B6314] dark:text-[#F4A62A]">
                      {smartBrief.dueReviewCount} Daily Sprint review {smartBrief.dueReviewCount === 1 ? 'card' : 'cards'} due today
                    </span>
                  )}
                </div>
                <h2 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  Daily IELTS Sprint
                </h2>
                <p className="text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7]">
                  4 daily ring tasks fed by 5 Bangla quota pools
                </p>
                <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
                  {smartBrief.coachHeadline}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full sm:justify-end">
              <button
                type="button"
                data-testid="open-vault-flash-quiz-btn"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  setIsVaultQuizOpen(true);
                }}
                className="flex-1 sm:flex-none justify-center min-h-[44px] px-3.5 py-2.5 rounded-md bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] text-[#0F4C45] dark:text-[#6EE7B7] font-bold text-xs sm:text-sm transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-4 h-4 text-[#F4A62A]" />
                <span>Mistake Flash Quiz</span>
              </button>

              <button
                type="button"
                data-testid="open-daily-sprint-page-btn"
                onClick={() => {
                  audioManager.playUiClick('check');
                  onNavigate('/learn/daily-sprint');
                }}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2.5 rounded-md bg-[#0F4C45] text-white font-bold text-xs sm:text-sm transition inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open Daily Sprint</span>
                <ArrowRight className="w-4 h-4 text-[#F4A62A]" />
              </button>
            </div>
          </section>

          <SprintBudgetSelector
            dueVaultCount={smartInput.dueVaultCount}
            dueDailyReviewCount={smartInput.dueDailyReviewCount}
            weakestSkill={smartInput.weakestSkill}
            weakestLabel={weakestLabel}
            recommendedTabLabel={smartBrief.recommendedTab}
            nextAction={canonicalAction}
            hasBaseline={derivedBands.hasBaseline}
            budget={sprintBudget}
            budgetOptions={budgetOptions}
            onBudgetChange={handleSprintBudgetChange}
            onNavigate={onNavigate}
          />

          <HomeExtendedBlocks
            section="skills"
            user={user}
            diagnostic={diagnostic}
            targetBand={targetBand}
            dailyGoalMinutes={dailyGoalMinutes}
            onNavigate={onNavigate}
            onShowToast={onShowToast}
          />
        </FadeInSection>

        {/* Right 4 Columns: Weekly Momentum + Mistake Vault + Word of Day */}
        <FadeInSection immediate delay={0.14} y={10} className="lg:col-span-4 space-y-6">
          <HomeExtendedBlocks
            section="sidebar"
            user={user}
            diagnostic={diagnostic}
            targetBand={targetBand}
            dailyGoalMinutes={dailyGoalMinutes}
            onNavigate={onNavigate}
            onShowToast={onShowToast}
          />
        </FadeInSection>
      </div>

      <VaultFlashQuizModal
        isOpen={isVaultQuizOpen}
        onClose={() => setIsVaultQuizOpen(false)}
        onShowToast={onShowToast}
      />
    </div>
  );
});
