import React, { useState } from 'react';
import { Target, Printer } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { soundManager } from '../../utils/audioEffects';
import { UserProfile } from '../../types';
import { loadDiagnosticResult } from '../../services/diagnosticResultStore';
import { loadOnboardingSurvey } from '../../services/onboardingSurveyStore';
import { useExamDate } from '../../services/examDateStore';
import { PrintablePracticeReportModal } from '../reports/PrintablePracticeReportModal';
import { aggregateExamHistory, validateOptionalHalfBand } from '../../utils/historyAggregation';
import { normalizeCompletedDiagnosticScores } from '../../utils/scorePredictor';
import {
  DAILY_SPRINT_SYNCED_EVENT,
  loadDailySprintProgress
} from '../../utils/dailySprintProgressStore';
import { deriveJourney } from '../../utils/creativeBundle';
import {
  deriveCreativeBandEvidence,
  deriveCreativeDailyCounts
} from '../../utils/creativeIntegration';
import { sanitizeCandidateName } from '../../utils/nameSanitizer';
import { BandJourneyMap } from '../creative/BandJourneyMap';
import { ShareProgressCard } from '../creative/ShareProgressCard';
import {
  AnimatedNumber,
  SPRING_SNAPPY,
  EASE_EDITORIAL
} from '../common/MotionPrimitives';
import { StreakCounterBadge } from '../common/StreakCounterBadge';
import { getStreakState } from '../../services/streakService';
import {
  deriveReadiness,
  deriveSkillBands,
  deriveActivitySummary,
  deriveDailyMinutes,
  deriveExamTrack
} from '../../utils/studentNumbers';

// Embedded performance & quick-tool widgets
import { AIBandScorecard } from '../home/AIBandScorecard';
import { AISpeakingPartnerCard } from '../home/AISpeakingPartnerCard';
import { AIWritingQuickEvaluator } from '../home/AIWritingQuickEvaluator';
import { SkillMasteryMatrix } from '../home/SkillMasteryMatrix';
import { MistakeVaultWidget } from '../home/MistakeVaultWidget';
import { ExamPacingStrategyCard } from '../home/ExamPacingStrategyCard';
import { AcademicCollocationFinder } from '../home/AcademicCollocationFinder';
import { PracticeHeatmap } from '../home/PracticeHeatmap';
import { AITutorWidget } from '../home/AITutorWidget';
// Wave 10-3 bundle: recharts (~450 KB) loads only when the readiness tab
// actually renders a chart, not with the whole Progress hub chunk.
const DailyBandTrendChart = React.lazy(() =>
  import('../progress/DailyBandTrendChart').then((m) => ({ default: m.DailyBandTrendChart }))
);
const ExamReadinessCurveCard = React.lazy(() =>
  import('../progress/ExamReadinessCurveCard').then((m) => ({ default: m.ExamReadinessCurveCard }))
);
const ChartLoadingFallback = () => (
  <div
    role="status"
    aria-label="Loading chart"
    className="h-48 rounded-2xl border border-[#D3DDDA] dark:border-slate-800 bg-white/60 dark:bg-slate-900/60 animate-pulse"
  />
);
import { BarnabyBadgesModule } from '../progress/BarnabyBadgesModule';
import { AutoCapturedVocabPanel } from '../vocab/AutoCapturedVocabPanel';
import { GuidedStudyRoadmapPanel } from '../progress/GuidedStudyRoadmapPanel';

interface ProgressPageProps {
  onNavigate: (path: string) => void;
  onShowToast: (msg: string) => void;
  onOpenBandModal: () => void;
  onOpenVault?: () => void;
  user?: UserProfile | null;
  mistakeCount?: number;
  initialTab?: ProgressTab;
}

type ProgressTab = 'readiness' | 'skills' | 'badges' | 'tools';

export const ProgressPage: React.FC<ProgressPageProps> = ({
  onNavigate,
  onShowToast,
  onOpenBandModal,
  onOpenVault,
  user,
  mistakeCount = 0,
  initialTab = 'readiness'
}) => {
  const [activeTab, setActiveTab] = useState<ProgressTab>(initialTab);
  const [showPrintReport, setShowPrintReport] = useState(false);
  const [diagnostic, setDiagnostic] = useState(() => loadDiagnosticResult());
  const [sprintProgress, setSprintProgress] = useState(() => loadDailySprintProgress());
  const examDateSnapshot = useExamDate(user);

  React.useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  React.useEffect(() => {
    const syncSprint = () => {
      setDiagnostic(loadDiagnosticResult());
      setSprintProgress(loadDailySprintProgress());
    };
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, syncSprint);
    window.addEventListener('bandsprint_cloud_sync_updated', syncSprint);
    window.addEventListener('bandsprint_diagnostic_saved', syncSprint);
    window.addEventListener('bandsprint_streak_updated', syncSprint);
    return () => {
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, syncSprint);
      window.removeEventListener('bandsprint_cloud_sync_updated', syncSprint);
      window.removeEventListener('bandsprint_diagnostic_saved', syncSprint);
      window.removeEventListener('bandsprint_streak_updated', syncSprint);
    };
  }, []);

  // Same track derivation as Home: a GT learner whose track lives in
  // the diagnostic/survey (not the profile) must not see Academic here.
  const surveyForTrack = loadOnboardingSurvey();
  const examMode = deriveExamTrack({
    profileFormat: user?.progress?.intendedFormat,
    diagnosticFormat: diagnostic?.examType,
    surveyTrack: surveyForTrack?.examTrack
  });
  const examHistory = user?.progress?.examHistory || [];
  // One derivation for every student number — same as Dashboard/Practice.
  const streakDays = deriveActivitySummary({
    streakState: getStreakState(),
    examHistory
  }).streakDays;
  const agg = aggregateExamHistory(examHistory);

  const normDiagnostic = normalizeCompletedDiagnosticScores(diagnostic);
  // Same derivation as Home (diagnostic -> profile -> survey): Progress
  // previously ignored the survey, so a survey-only goal showed 7.5 here
  // and the survey band on Home.
  const survey = loadOnboardingSurvey();
  const derivedBands = deriveSkillBands({
    examHistory,
    diagnostic,
    profileTargetBand: user?.progress?.targetBand,
    surveyTargetBand: survey?.targetBand
  });
  const targetSourceLabel = derivedBands.targetIsDefault
    ? 'default — tap Update to set yours'
    : derivedBands.targetSource === 'diagnostic'
      ? 'from your diagnostic'
      : derivedBands.targetSource === 'survey'
        ? 'from your signup survey'
        : 'from your profile';
  const targetBand = derivedBands.targetBand;
  const overallBand = derivedBands.overallBand;
  const overallSourceLabel =
    agg.overall.latest !== null &&
    (!normDiagnostic || (agg.overall.latestTimestamp ?? 0) >= normDiagnostic.createdAt)
      ? 'Full Mock Band'
      : normDiagnostic !== null
      ? 'Diagnostic estimate — not an evaluated score'
      : 'Overall Band';

  const skillBands = derivedBands.skillBands;

  const readiness = deriveReadiness({
    overallBand,
    targetBand,
    hasBaseline: derivedBands.hasBaseline,
    basisLabel: derivedBands.basisLabel
  });
  const overallPercentage = readiness.pct ?? 0;

  // Creative Bundle 1: full journey + share card, evidence labelled
  // the same way as Home (mock-proven only from a completed full
  // mock overall; diagnostic/survey figures stay estimates).
  const creativeBand = deriveCreativeBandEvidence({
    examHistory,
    diagnosticCreatedAt: normDiagnostic?.createdAt ?? null,
    currentBandEstimate:
      overallBand ??
      validateOptionalHalfBand(user?.progress?.currentBandEstimate, 1.0) ??
      validateOptionalHalfBand(survey?.currentBand, 1.0)
  });
  const creativeDaily = deriveCreativeDailyCounts(
    sprintProgress,
    deriveDailyMinutes({
      diagnosticDailyMinutes: diagnostic?.dailyMinutes,
      profileDailyMinutes: user?.progress?.dailyMinutes,
      surveyDailyMinutes: survey?.dailyMinutes
    })
  );
  const creativeJourney = deriveJourney({
    currentBand: creativeBand.currentBand,
    targetBand,
    evidence: creativeBand.evidence,
    skillBands,
    dailyDone: creativeDaily.dailyDone,
    dailyTotal: creativeDaily.dailyTotal
  });

  const tabs: Array<{ id: ProgressTab; label: string }> = [
    { id: 'readiness', label: 'Band & Readiness' },
    { id: 'skills', label: 'Skills & Activity' },
    { id: 'badges', label: 'Badges & Rewards' },
    { id: 'tools', label: 'Quick AI & Drills' }
  ];

  return (
    <div className="w-full min-w-0 space-y-6 animate-fade-in pb-16">
      {/* Unified BandSprint Pine Header */}
      <section className="rounded-2xl bg-[#0F4C45] text-white p-4 sm:p-7 border border-[#0B3833] space-y-5 overflow-visible min-w-0">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl flex-1 min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
              Progress · {examMode}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {derivedBands.targetIsDefault
                ? 'Set your target band to track your gap'
                : `Track your gap to Band ${targetBand.toFixed(1)}`}
            </h1>
            <p className="text-xs sm:text-sm text-[#EEF3F1]/80 leading-relaxed">
              Review score trends, revisit mistakes you logged (shown again just before you would forget them), and keep daily momentum steady.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 min-w-0 w-full xl:w-auto">
            <button
              type="button"
              onClick={() => {
                soundManager.playBeep(620, 0.035);
                setShowPrintReport(true);
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#D0891F] text-[#0E1F1E] font-bold text-xs transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>Export Practice Report (PDF)</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/progress/community')}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Target className="w-4 h-4 text-[#F4A62A]" />
              <span>Report, Friends &amp; Sharing</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundManager.playBeep(600, 0.035);
                onOpenBandModal();
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Target className="w-4 h-4 text-[#F4A62A]" />
              <span>Update Target Band</span>
            </button>
          </div>
        </div>

        {/* Clean Tabular Summary Strip */}
        <div className="pt-4 border-t border-white/15 grid grid-cols-2 md:grid-cols-5 gap-3 [&>*]:min-w-0 [&>*]:break-words text-xs">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              Target Band
            </div>
            <div className="font-mono font-bold text-base text-[#F4A62A] tabular-nums">
              <AnimatedNumber value={targetBand} decimals={1} />
            </div>
            <div className="text-[10px] text-[#EEF3F1]/65">{targetSourceLabel}</div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              {overallSourceLabel}
            </div>
            <div className="font-mono font-bold text-base text-white tabular-nums">
              {overallBand !== null ? <AnimatedNumber value={overallBand} decimals={1} /> : 'Not assessed'}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              Exam Countdown
            </div>
            <div className="font-semibold text-sm sm:text-base text-white tabular-nums">
              {examDateSnapshot.statusLabel}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              Mistake Vault
            </div>
            <div className="font-mono font-bold text-base text-white tabular-nums">
              <AnimatedNumber value={mistakeCount} decimals={0} /> {mistakeCount === 1 ? 'item' : 'items'}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              Current Streak
            </div>
            <StreakCounterBadge
              streakDays={streakDays}
              variant="light-text"
              unit={streakDays === 1 ? 'day' : 'days'}
              showFlame={false}
              testId="progress-page-streak-counter"
            />
          </div>
        </div>
      </section>

      {/* Creative Bundle 1: Band Journey Map + Share Progress Card */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start min-w-0">
        <BandJourneyMap
          journey={creativeJourney}
          diagnosticHref="/learn/diagnostic"
          onNavigate={onNavigate}
          className="lg:col-span-3 min-w-0"
        />
        <ShareProgressCard
          data={{
            name: user ? sanitizeCandidateName(user.name, user.email) : undefined,
            streak: streakDays,
            currentBand: creativeBand.currentBand,
            evidence: creativeBand.evidence,
            targetBand,
            dailyDone: creativeDaily.dailyDone,
            dailyTotal: creativeDaily.dailyTotal,
            lang: 'en'
          }}
          className="lg:col-span-2 min-w-0"
        />
      </div>

      {/* Tabbed detail views */}
      <section className="space-y-5 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D3DDDA] dark:border-[#1F8A70]/25 pb-3">
          <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
            Your progress in detail
          </h2>
          <div className="inline-flex max-w-full overflow-x-auto snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-1 border border-[#D3DDDA] dark:border-[#1F8A70]/25">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    soundManager.playBeep(560, 0.03);
                    setActiveTab(tab.id);
                  }}
                  className={`relative shrink-0 snap-start min-h-[44px] px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'text-white'
                      : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="progress-workspace-tab-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-lg bg-[#0F4C45]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: EASE_EDITORIAL }}
          >

        {activeTab === 'readiness' && (
          <div className="space-y-5 animate-fade-in">
            <React.Suspense fallback={<ChartLoadingFallback />}>
              <DailyBandTrendChart
                examHistory={examHistory}
                diagnostic={diagnostic}
                targetBand={targetBand}
                onNavigate={onNavigate}
              />
            </React.Suspense>

            <React.Suspense fallback={<ChartLoadingFallback />}>
            <ExamReadinessCurveCard
              examDate={examDateSnapshot.examDate}
              currentBand={overallBand}
              targetBand={targetBand}
              streakDays={streakDays}
              dailyMinutes={deriveDailyMinutes({
                diagnosticDailyMinutes: diagnostic?.dailyMinutes,
                profileDailyMinutes: user?.progress?.dailyMinutes,
                surveyDailyMinutes: survey?.dailyMinutes
              })}
              onNavigate={onNavigate}
              onOpenBandModal={onOpenBandModal}
            />
            </React.Suspense>

            <GuidedStudyRoadmapPanel
              currentBand={overallBand}
              targetBand={targetBand}
              daysUntilExam={examDateSnapshot.daysRemaining}
              onNavigate={onNavigate}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AIBandScorecard
                estimatedBand={overallBand}
                targetBand={targetBand}
                overallPercentage={overallPercentage}
                skillBands={skillBands}
                onNavigate={onNavigate}
                onOpenBandModal={onOpenBandModal}
              />
              <MistakeVaultWidget
                onNavigate={onNavigate}
                onOpenVault={onOpenVault || (() => onNavigate('/progress/saved'))}
              />
            </div>

            <AutoCapturedVocabPanel onShowToast={onShowToast} />
          </div>
        )}

        {activeTab === 'skills' && (
          <div className="space-y-5 animate-fade-in">
            <SkillMasteryMatrix onNavigate={onNavigate} examMode={examMode} />
            <PracticeHeatmap
              user={user}
              examHistory={examHistory}
              streakDays={streakDays}
              onNavigate={onNavigate}
              onShowToast={onShowToast}
            />
            <ExamPacingStrategyCard
              onNavigate={onNavigate}
              onShowToast={onShowToast}
              examMode={examMode}
            />
          </div>
        )}

        {activeTab === 'badges' && (
          <BarnabyBadgesModule
            user={user}
            mistakeCount={mistakeCount}
            onNavigate={onNavigate}
            onShowToast={onShowToast}
          />
        )}

        {activeTab === 'tools' && (
          <div className="space-y-5 animate-fade-in">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AISpeakingPartnerCard
                onNavigate={onNavigate}
                onShowToast={onShowToast}
              />
              <AIWritingQuickEvaluator
                onNavigate={onNavigate}
                onShowToast={onShowToast}
              />
            </div>

            <AcademicCollocationFinder
              onNavigate={onNavigate}
              onShowToast={onShowToast}
            />

            <AITutorWidget
              userName={user?.name || 'Candidate'}
              onNavigateToAITools={() => onNavigate('/practice/ai-tools')}
              onShowToast={onShowToast}
            />
          </div>
        )}
          </motion.div>
        </AnimatePresence>
      </section>

      <PrintablePracticeReportModal
        isOpen={showPrintReport}
        onClose={() => setShowPrintReport(false)}
        user={user}
        onShowToast={onShowToast}
      />
    </div>
  );
};
