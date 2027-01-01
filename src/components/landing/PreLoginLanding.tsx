import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { soundManager } from '../../utils/audioEffects';
import { loadExamSetup, saveExamSetup } from '../../services/examSetupService';
import { loadOnboardingSurvey, saveOnboardingSurvey, computeExamDateFromTimeline } from '../../services/onboardingSurveyStore';
import { EASE_EDITORIAL } from '../common/MotionPrimitives';
import {
  COACHING_COMPARISON_ROWS,
  evaluateWritingParagraphLive,
  FAQ_ITEMS,
  LISTENING_SAMPLE_TURNS,
  SAMPLE_BAND6_DRAFT,
  SAMPLE_BAND8_DRAFT,
  SPEAKING_SAMPLE_PARTS,
  type PreviewTabId
} from './landingData';
import { LandingHeader } from './LandingHeader';
import { LandingInteractiveSandbox } from './LandingInteractiveSandbox';
import { LandingFooter } from './LandingFooter';
import { PWAInstallButton } from '../common/PWAInstallButton';
import {
  FULL_MOCK_SET_COUNT,
  MODEL_ANSWER_COUNT,
  MODEL_ANSWER_FULL_LENGTH_COUNT,
  ACADEMIC_COLLOCATION_COUNT,
  GRAMMAR_RULE_COUNT,
  IDIOM_LAB_COUNT,
  VOCAB_CEFR_RANGE_LABEL,
  IDIOM_CEFR_RANGE_LABEL
} from '../../data/contentCounts';
import { VOCAB_ITEM_COUNT, SPELLING_TRAP_COUNT } from '../../utils/contentCounts';
import { useLandingCounts } from './landingStats';
import {
  DEFAULT_PLANNER_STATE,
  hydratePlannerState,
  persistPlannerState,
  plannerStateFromSearch
} from '../../router/plannerState';
import { allocateMinutes, estimateWeeksForBandGap, STUDY_DAYS_PER_WEEK, SURVEY_DAILY_MINUTES, type SurveyDailyMinutes } from '../../data/studyPlanNumbers';

let loadedAudioService: typeof import('../../services/audioService')['audioService'] | null = null;
async function getAudioService() {
  if (!loadedAudioService) {
    const mod = await import('../../services/audioService');
    loadedAudioService = mod.audioService;
  }
  return loadedAudioService;
}

export interface PreLoginLandingProps {
  onOpenGoogleAuth: (mode?: 'signin' | 'register', targetRoute?: string) => void;
  onStartOnboardingSurvey?: (targetRoute?: string) => void;
  onPreviewExamRoom: () => void;
  onShowToast?: (msg: string) => void;
  onOpenLegal?: (tab: 'terms' | 'privacy') => void;
  onOpenContact?: () => void;
}

export const PreLoginLanding: React.FC<PreLoginLandingProps> = ({
  onOpenGoogleAuth,
  onStartOnboardingSurvey,
  onPreviewExamRoom,
  onShowToast,
  onOpenLegal,
  onOpenContact
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Library counts come from GET /api/public/stats (exact shipped-bank
  // lengths). Until/unless it answers, the shared static counts —
  // test-asserted equal to the real banks — are shown and labelled
  // as shipped-library counts under the table, never passed off as live.
  const { counts: liveCounts, source: countsSource } = useLandingCounts();
  const mockSetCount = liveCounts?.fullMockSets ?? FULL_MOCK_SET_COUNT;
  const vocabItemCount = liveCounts?.vocabularyItems ?? VOCAB_ITEM_COUNT;
  const idiomCount = liveCounts?.idioms ?? IDIOM_LAB_COUNT;
  const collocationCount = liveCounts?.academicCollocations ?? ACADEMIC_COLLOCATION_COUNT;
  const spellingCount = liveCounts?.spellingEntries ?? SPELLING_TRAP_COUNT;
  const grammarRuleCount = liveCounts?.grammarRules ?? GRAMMAR_RULE_COUNT;

  // Interactive Hero Band-Gap Planner state. Hydrated from the query
  // (Edit-plan return / shared link) or sessionStorage (same-tab trip
  // to /login and back), so the exact choices survive to the auth card
  // instead of resetting to defaults.
  const [hydratedPlan] = useState(() =>
    hydratePlannerState(typeof window !== 'undefined' ? window.location.search : null)
  );
  const initialPlan = hydratedPlan || DEFAULT_PLANNER_STATE;
  const [plannerTrack, setPlannerTrack] = useState<'Academic' | 'General Training'>(initialPlan.track);
  const [currentBand, setCurrentBand] = useState<number>(initialPlan.currentBand);
  const [targetBand, setTargetBand] = useState<number>(initialPlan.targetBand);
  const [dailyMinutes, setDailyMinutes] = useState<SurveyDailyMinutes>(initialPlan.dailyMinutes);

  // Persist planner changes for the auth card / login redirect. The
  // untouched default plan is NOT persisted: showing a plan on the
  // auth card that the student never chose would be a false claim.
  const plannerTouchedRef = React.useRef(Boolean(hydratedPlan));
  useEffect(() => {
    if (!plannerTouchedRef.current) {
      plannerTouchedRef.current = true;
      return;
    }
    persistPlannerState({
      track: plannerTrack,
      currentBand,
      targetBand: Math.max(currentBand + 0.5, targetBand),
      dailyMinutes
    });
  }, [plannerTrack, currentBand, targetBand, dailyMinutes]);

  // Edit-plan return (?track=…&current=…): bring the planner into view.
  useEffect(() => {
    if (plannerStateFromSearch(window.location.search)) {
      document.getElementById('planner')?.scrollIntoView({ block: 'center' });
    }
    // Mount only: the query is the return signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Interactive 4-Skill Sandbox state
  const [activePreviewTab, setActivePreviewTab] = useState<PreviewTabId>('writing');
  const [selectedListeningAnswer, setSelectedListeningAnswer] = useState<string | null>(null);
  const [isPlayingSampleAudio, setIsPlayingSampleAudio] = useState(false);
  const [selectedReadingAnswer, setSelectedReadingAnswer] = useState<'TRUE' | 'FALSE' | 'NOT GIVEN' | null>(null);
  const [showReadingEvidence, setShowReadingEvidence] = useState(false);
  const [writingDraftMode, setWritingDraftMode] = useState<'band6' | 'band8' | 'custom'>('band6');
  const [customParagraph, setCustomParagraph] = useState<string>('');
  const [selectedSpeakingPartIndex, setSelectedSpeakingPartIndex] = useState<number>(0);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Calculated study plan blueprint for the hero planner
  const studyBlueprint = useMemo(() => {
    const effectiveTarget = Math.max(currentBand + 0.5, targetBand);
    const bandGap = Math.max(0.5, Number((effectiveTarget - currentBand).toFixed(1)));
    // Shared rough assumption (studyPlanNumbers) — same figure the
    // generated study plan uses, labelled an estimate, never capped.
    const weeklyHours = (dailyMinutes * STUDY_DAYS_PER_WEEK) / 60;
    const estimatedWeeks = estimateWeeksForBandGap(bandGap, dailyMinutes);

    const splitDef =
      plannerTrack === 'Academic'
        ? [
            { skill: 'Writing (Task 1 & 2)', pct: 32 },
            { skill: 'Reading (Academic)', pct: 26 },
            { skill: 'Speaking (Parts 1–3)', pct: 22 },
            { skill: 'Listening (Sections 1–4)', pct: 20 }
          ]
        : [
            { skill: 'Writing (Letters & Essays)', pct: 30 },
            { skill: 'Speaking (Parts 1–3)', pct: 28 },
            { skill: 'Listening (Sections 1–4)', pct: 22 },
            { skill: 'Reading (General)', pct: 20 }
          ];
    const splitMins = allocateMinutes(dailyMinutes, splitDef.map((r) => r.pct));
    const skillSplit = splitDef.map((r, i) => ({ ...r, mins: splitMins[i] }));

    return {
      effectiveTarget,
      bandGap,
      estimatedWeeks,
      weeklyHours: Number(weeklyHours.toFixed(1)),
      skillSplit
    };
  }, [currentBand, targetBand, dailyMinutes, plannerTrack]);

  // Live Writing paragraph evaluation
  const activeWritingText =
    writingDraftMode === 'band6'
      ? SAMPLE_BAND6_DRAFT
      : writingDraftMode === 'band8'
      ? SAMPLE_BAND8_DRAFT
      : customParagraph;

  const liveWritingEval = useMemo(
    () => evaluateWritingParagraphLive(activeWritingText),
    [activeWritingText]
  );

  const stopSampleAudio = useCallback(() => {
    try {
      loadedAudioService?.stopOwner('practice');
    } catch {
      // Ignore audio stop errors
    }
    setIsPlayingSampleAudio(false);
  }, []);

  useEffect(() => {
    return () => {
      stopSampleAudio();
    };
  }, [stopSampleAudio]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const handlePlayListeningSample = async () => {
    soundManager.playBeep(560, 0.03);
    if (isPlayingSampleAudio) {
      stopSampleAudio();
      return;
    }
    setIsPlayingSampleAudio(true);
    try {
      const svc = await getAudioService();
      const dialogueTurns = LISTENING_SAMPLE_TURNS.map((t) => ({
        speakerId: t.speaker === 'Applicant' ? 'speaker_01' : 'speaker_05',
        speakerName: t.speaker,
        gender: (t.speaker === 'Applicant' ? 'male' : 'female') as 'male' | 'female',
        text: t.line,
        pauseAfterMs: 320,
        deliveryProfile: 'natural_conversation' as const
      }));
      await svc.playDialogueSequentially(dialogueTurns, {
        owner: 'practice',
        accent: 'British Received Pronunciation (en-GB)',
        deliveryProfile: 'natural_conversation'
      });
    } catch {
      onShowToast?.('Audio preview requires browser speech synthesis support.');
    } finally {
      setIsPlayingSampleAudio(false);
    }
  };

  const handlePlaySpeakingPrompt = async () => {
    soundManager.playBeep(560, 0.03);
    if (isPlayingSampleAudio) {
      stopSampleAudio();
      return;
    }
    setIsPlayingSampleAudio(true);
    try {
      const currentPart = SPEAKING_SAMPLE_PARTS[selectedSpeakingPartIndex];
      const speakerId = selectedSpeakingPartIndex === 1 ? 'speaker_05' : 'speaker_01';
      const svc = await getAudioService();
      await svc.speakText(currentPart.prompt, speakerId, { owner: 'practice' });
    } catch {
      onShowToast?.('Audio preview requires browser speech synthesis support.');
    } finally {
      setIsPlayingSampleAudio(false);
    }
  };

  const handleSignInClick = (targetRoute: string = '/') => {
    soundManager.playBeep(580, 0.04);
    setMobileMenuOpen(false);
    stopSampleAudio();
    onOpenGoogleAuth('signin', targetRoute);
  };

  const handleStartFreeClick = (targetRoute: string = '/') => {
    soundManager.playBeep(640, 0.04);
    setMobileMenuOpen(false);
    stopSampleAudio();
    if (onStartOnboardingSurvey) {
      onStartOnboardingSurvey(targetRoute);
    } else {
      onOpenGoogleAuth('register', targetRoute);
    }
  };

  const handleLockPlannerAndStart = () => {
    persistPlannerState({
      track: plannerTrack,
      currentBand,
      targetBand: studyBlueprint.effectiveTarget,
      dailyMinutes
    });
    try {
      const existing = loadExamSetup();
      saveExamSetup({
        ...existing,
        examMode: plannerTrack,
        targetBand: studyBlueprint.effectiveTarget
      });
      const existingSurvey = loadOnboardingSurvey();
      const mappedDaily: SurveyDailyMinutes = dailyMinutes;
      const timeline = existingSurvey?.examTimeline || '60_days';
      // No weakest skill is known yet: never invent 'speaking'. The planner
      // + exam setup above already carry track/target/minutes; the survey
      // (which requires a weakest skill) is only refreshed when one exists.
      if (existingSurvey?.weakestSkill) saveOnboardingSurvey({
        purpose: existingSurvey?.purpose || (plannerTrack === 'General Training' ? 'immigration_pr' : 'study_abroad'),
        examTrack: plannerTrack,
        currentBand,
        targetBand: studyBlueprint.effectiveTarget,
        weakestSkill: existingSurvey.weakestSkill,
        coachingPainPoint: existingSurvey?.coachingPainPoint || 'slow_feedback',
        examTimeline: timeline,
        examDate: existingSurvey?.examDate || computeExamDateFromTimeline(timeline),
        dailyMinutes: mappedDaily,
        completedAt: Date.now()
      });
    } catch {
      // Non-fatal in private mode
    }
    handleStartFreeClick('/learn/diagnostic');
  };

  const handleLegalClick = (tab: 'terms' | 'privacy') => {
    soundManager.playBeep(520, 0.03);
    if (onOpenLegal) {
      onOpenLegal(tab);
    } else {
      window.dispatchEvent(new CustomEvent('open_legal_modal', { detail: tab }));
    }
  };

  const handleContactClick = () => {
    soundManager.playBeep(520, 0.03);
    if (onOpenContact) {
      onOpenContact();
    } else {
      window.dispatchEvent(new CustomEvent('open_contact_modal'));
    }
  };

  const focusRing =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F7F9F8]';

  return (
    <div id="top" className="min-h-dvh bg-[#F7F9F8] text-[#0E1F1E] font-sans selection:bg-[#0F4C45] hover:bg-[#0B3833] selection:text-white overflow-x-hidden">
      <a
        href="#main-content"
        className={`sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-[#0F4C45] hover:bg-[#0B3833] focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-white ${focusRing}`}
      >
        Skip to main content
      </a>
      <LandingHeader
        focusRing={focusRing}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
        onCloseMobileMenu={() => setMobileMenuOpen(false)}
        onSignIn={handleSignInClick}
        onStartFree={handleStartFreeClick}
      />

      <main id="main-content" tabIndex={-1} className="outline-none">
        {/* =====================================================================
            2. HERO SECTION + INTERACTIVE BAND-GAP PLANNER
        ===================================================================== */}
        <section className="relative isolate max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-16 pb-10 sm:pb-24">
          <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-9 lg:gap-12 items-stretch">
            {/* Left Column: Value Proposition & Primary Actions */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, ease: EASE_EDITORIAL }}
              className="lg:col-span-7 flex flex-col justify-center space-y-4 sm:space-y-6"
            >
              <p className="text-xs sm:text-sm font-medium text-[#0F4C45]">
                IELTS Academic &amp; General Training · Computer-delivered practice · English with <span lang="bn">বাংলা</span> explanations
              </p>

              <h1
                className="font-display font-bold tracking-tight text-[#0E1F1E] leading-[1.08] max-w-2xl"
                style={{ fontSize: 'clamp(1.75rem, 4.4vw, 3.65rem)', textWrap: 'balance' }}
              >
                IELTS practice for Bangladeshi students, with the mistakes explained in <span lang="bn">বাংলা</span>.
              </h1>

              <p className="text-[#566664] text-[15px] sm:text-lg leading-relaxed max-w-xl">
                Most students here arrive after HSC, where English meant memorised paragraphs and grammar rules for the board exam — not timed Listening, or a Writing Task 2 marked on four criteria. BandSprint starts with a free diagnostic (about 10 minutes — an estimate; it is untimed) across Listening, Reading, Writing, and Speaking, then sets daily practice around your weakest skill. Whether you will sit the test in Dhaka or Chattogram, the format you practise here is the computer-delivered one.
              </p>

              {/* Primary & Secondary CTAs */}
              <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 max-w-xl">
                <button
                  type="button"
                  data-testid="landing-primary-cta"
                  onClick={() => handleStartFreeClick('/learn/diagnostic')}
                  className={`min-h-[52px] px-6 py-3.5 rounded-md bg-[#0F4C45] text-white font-semibold text-sm sm:text-base transition-colors flex items-center justify-center gap-2.5 whitespace-nowrap cursor-pointer ${focusRing}`}
                >
                  <span>Start free diagnostic</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <a
                  href="#practice"
                  className={`min-h-[52px] px-5 py-3.5 rounded-md bg-white hover:bg-[#EEF3F1] text-[#0E1F1E] font-semibold text-sm sm:text-base border border-[#D3DDDA] transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${focusRing}`}
                >
                  <span>Try the feedback demo</span>
                </a>
              </div>

              {/* Secondary install action — deliberately quieter than the
                  primary diagnostic CTA above (Phase B one-primary rule).
                  Hides itself when already running as the installed app. */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <PWAInstallButton variant="landing" />
                <span className="text-xs text-[#566664]">
                  Optional — add BandSprint to your home screen; pages and audio you have already opened can work offline.
                </span>
              </div>

              {/* Honest Free-Access Clarity */}
              <div className="space-y-2 pt-1">
                <p className="text-sm text-[#0E1F1E]">
                  <span className="font-semibold text-[#0F4C45]">Everything is free right now — no card needed:</span>{' '}
                  full mock tests, the ~10-minute diagnostic (estimate), and AI Speaking and Writing evaluations are included for every account. No bKash payment and no card are asked for, because nothing is being sold yet.
                </p>
              </div>

              {/* Contents, set as a ruled list like a book's first pages */}
              <nav aria-label="On this page" className="pt-5 border-t-2 border-[#0E1F1E]">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#566664]">Contents</p>
                <ol className="mt-2 divide-y divide-[#D3DDDA] text-sm">
                  {[
                    ['01', 'Band-gap planner', '#planner', 'Current band, target band, minutes a day'],
                    ['02', 'Feedback demo', '#practice', 'Try Writing, Listening, Reading and Speaking samples'],
                    ['03', 'How it works', '#how-it-works', 'Diagnostic, study plan, daily practice'],
                    ['04', 'Library', '#library', `${mockSetCount} full mock sets and the Learn library`],
                    ['05', 'BandSprint or a coaching centre', '#why-bandsprint', 'Fees, feedback waits, class size'],
                    ['06', 'Price', '#pricing', '৳0 for now; what is included'],
                    ['07', 'Questions', '#faq', 'Free access, formats, affiliation']
                  ].map(([num, title, href, note]) => (
                    <li key={num}>
                      <a href={href} className={`flex min-h-[44px] items-baseline gap-3 py-2 text-[#0E1F1E] hover:text-[#0F4C45] ${focusRing}`}>
                        <span className="font-mono text-xs text-[#566664] tabular-nums">{num}</span>
                        <span className="font-semibold">{title}</span>
                        <span aria-hidden="true" className="flex-1 border-b border-dotted border-[#B9C8C3] translate-y-[-3px]" />
                        <span className="hidden text-right text-xs text-[#566664] sm:block">{note}</span>
                      </a>
                    </li>
                  ))}
                </ol>
                <p className="mt-4 text-xs leading-relaxed text-[#566664]">
                  Writing and Speaking feedback follows the four IELTS criteria (Task Response, Coherence &amp; Cohesion, Lexical Resource, Grammatical Range &amp; Accuracy). Explanations are in English and <span lang="bn">বাংলা</span> — including the errors Bangla speakers make most, such as missing <em>a</em>/<em>the</em> (Bangla has no articles) and prepositions chosen by translation, like “discuss about”.
                </p>
              </nav>
            </motion.div>

            {/* Right Column: Interactive Live Band-Gap Study Planner */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.46, delay: 0.1, ease: EASE_EDITORIAL }}
              className="lg:col-span-5 flex relative z-10"
            >
              <div id="planner" className="w-full bg-white border border-[#C7D8D2] border-t-4 border-t-[#0F4C45] p-5 sm:p-6 flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-[#EEF3F1] pb-4">
                    <div>
                      <p className="text-xs font-medium text-[#566664]">01 — Band-gap planner · Example preview</p>
                      <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] mt-0.5">
                        Work out the weeks to Band {studyBlueprint.effectiveTarget.toFixed(1)}
                      </h2>
                      <p className="text-[11px] text-[#566664] mt-1">
                        Example only — change the choices below to preview your own plan.
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#0F4C45] tabular-nums whitespace-nowrap pt-1">
                      +{studyBlueprint.bandGap.toFixed(1)} gap
                    </span>
                  </div>

                  {/* Track Segmented Selector */}
                  <div className="space-y-1.5">
                    <span id="planner-track-label" className="block text-xs font-semibold text-[#566664]">Test Track</span>
                    <div role="group" aria-labelledby="planner-track-label" className="grid grid-cols-2 gap-1 p-1 rounded-md bg-[#EEF3F1]">
                      {(['Academic', 'General Training'] as const).map((track) => (
                        <button
                          key={track}
                          type="button"
                          aria-pressed={plannerTrack === track}
                          onClick={() => {
                            soundManager.playBeep(520, 0.02);
                            setPlannerTrack(track);
                          }}
                          className={`min-h-[44px] min-w-0 px-2 sm:px-3 py-1.5 rounded-sm text-xs font-semibold leading-tight break-words transition-colors cursor-pointer ${focusRing} ${
                            plannerTrack === track
                              ? 'bg-white text-[#0E1F1E] shadow-2xs'
                              : 'text-[#566664] hover:text-[#0E1F1E]'
                          }`}
                        >
                          {track}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Current vs Target Band Controls */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label htmlFor="planner-current" className="block text-xs font-semibold text-[#566664]">
                        Current Band
                      </label>
                      <select
                        id="planner-current"
                        value={currentBand}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          setCurrentBand(next);
                          if (targetBand <= next) {
                            setTargetBand(Math.min(9.0, next + 0.5));
                          }
                        }}
                        className={`w-full min-h-[44px] px-3 rounded-md border border-[#D3DDDA] bg-[#F7F9F8] text-sm font-mono font-semibold text-[#0E1F1E] tabular-nums cursor-pointer ${focusRing}`}
                      >
                        {[5.0, 5.5, 6.0, 6.5, 7.0, 7.5].map((b) => (
                          <option key={b} value={b}>
                            Band {b.toFixed(1)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="planner-target" className="block text-xs font-semibold text-[#566664]">
                        Target Band
                      </label>
                      <select
                        id="planner-target"
                        value={studyBlueprint.effectiveTarget}
                        onChange={(e) => setTargetBand(Number(e.target.value))}
                        className={`w-full min-h-[44px] px-3 rounded-md border border-[#D3DDDA] bg-[#F7F9F8] text-sm font-mono font-semibold text-[#0F4C45] tabular-nums cursor-pointer ${focusRing}`}
                      >
                        {[6.5, 7.0, 7.5, 8.0, 8.5, 9.0]
                          .filter((b) => b > currentBand)
                          .map((b) => (
                            <option key={b} value={b}>
                              Band {b.toFixed(1)}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  {/* Daily Time Selector */}
                  <div className="space-y-1.5">
                    <span id="planner-daily-label" className="block text-xs font-semibold text-[#566664]">Daily Study Time</span>
                    <div role="group" aria-labelledby="planner-daily-label" className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-1.5 p-1 rounded-md bg-[#EEF3F1]">
                      {SURVEY_DAILY_MINUTES.map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          aria-pressed={dailyMinutes === mins}
                          onClick={() => {
                            soundManager.playBeep(520, 0.02);
                            setDailyMinutes(mins);
                          }}
                          className={`min-h-[44px] min-w-0 px-1.5 sm:px-2 py-1.5 rounded-sm text-xs font-semibold font-mono tabular-nums leading-tight break-words transition-colors cursor-pointer ${focusRing} ${
                            dailyMinutes === mins
                              ? 'bg-white text-[#0E1F1E] shadow-2xs'
                              : 'text-[#566664] hover:text-[#0E1F1E]'
                          }`}
                        >
                          {mins} min/day
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Live Calculated Study Estimate */}
                  <div className="pt-3 border-t border-[#EEF3F1] space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-[#566664]">Estimated prep pace</span>
                      <span className="font-mono text-sm font-bold text-[#0E1F1E] tabular-nums">
                        ~{studyBlueprint.estimatedWeeks} weeks · {studyBlueprint.weeklyHours} hrs/wk
                      </span>
                    </div>

                    <div className="space-y-2">
                      {studyBlueprint.skillSplit.map((row) => (
                        <div key={row.skill} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#0E1F1E] font-medium">{row.skill}</span>
                            <span className="font-mono text-[#566664] tabular-nums">{row.mins} min/day</span>
                          </div>
                          <div className="w-full h-1.5 bg-[#EEF3F1] overflow-hidden">
                            <div
                              className="h-full bg-[#0F4C45] transition-all duration-300"
                              style={{ width: `${row.pct}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleLockPlannerAndStart}
                    className={`min-h-[46px] w-full px-4 py-2.5 rounded-md bg-[#0F4C45] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${focusRing}`}
                  >
                    <span>Start free diagnostic with this plan</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                  <p className="text-[11px] text-[#566664] text-center">
                    Rough planning estimate only (assumes 6 study days a week) · Exact allocation adapts after your 4-skill diagnostic.
                  </p>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        <LandingInteractiveSandbox
          focusRing={focusRing}
          activePreviewTab={activePreviewTab}
          onSelectTab={setActivePreviewTab}
          onStopAudio={stopSampleAudio}
          onPreviewExamRoom={onPreviewExamRoom}
          onStartFree={handleStartFreeClick}
          writingDraftMode={writingDraftMode}
          onChangeWritingDraftMode={setWritingDraftMode}
          customParagraph={customParagraph}
          onChangeCustomParagraph={setCustomParagraph}
          activeWritingText={activeWritingText}
          liveWritingEval={liveWritingEval}
          isPlayingSampleAudio={isPlayingSampleAudio}
          onPlayListeningSample={handlePlayListeningSample}
          selectedListeningAnswer={selectedListeningAnswer}
          onSelectListeningAnswer={setSelectedListeningAnswer}
          showReadingEvidence={showReadingEvidence}
          onToggleReadingEvidence={() => setShowReadingEvidence((prev) => !prev)}
          selectedReadingAnswer={selectedReadingAnswer}
          onSelectReadingAnswer={setSelectedReadingAnswer}
          selectedSpeakingPartIndex={selectedSpeakingPartIndex}
          onSelectSpeakingPartIndex={setSelectedSpeakingPartIndex}
          onPlaySpeakingPrompt={handlePlaySpeakingPrompt}
        />

        {/* =====================================================================
            3. HOW IT WORKS — NUMBERED, RULED, PLAIN TEXT
        ===================================================================== */}
        <section id="how-it-works" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-[#F7F9F8]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0F4C45]">03 — How it works</p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
                Diagnostic, study plan, daily practice
              </h2>
              <p className="text-sm sm:text-base text-[#566664] leading-relaxed">
                Many students prepare from random YouTube playlists and model answers copied by hand, without knowing their starting band. The order here is fixed: measure first, then spend your daily minutes on the skill that is holding the score down.
              </p>
            </div>

            <ol className="mt-10 border-t-2 border-[#0E1F1E]">
              {[
                {
                  title: 'Take the diagnostic (~10 min, estimate)',
                  description:
                    'A short test across Listening, Reading, Writing, and Speaking. It gives a starting band estimate and names your weakest skill, so the plan that follows is based on your answers rather than a guess.'
                },
                {
                  title: 'Follow the study plan',
                  description:
                    'Your daily minutes are divided between the four skills according to your target band, your test date, and that weakest skill. The checklist for each day is short enough to finish on a phone, on the bus or between classes.'
                },
                {
                  title: 'Practise, then read the corrections',
                  description:
                    `Sit ${mockSetCount} full original mock tests under timed conditions. Writing and Speaking answers get a breakdown against the four IELTS criteria, and every logged error is kept in the Mistake Vault for review.`
                }
              ].map((step, idx) => (
                <li key={step.title} className="grid grid-cols-1 gap-2 border-b border-[#D3DDDA] py-6 sm:grid-cols-12 sm:gap-6">
                  <span className="font-mono text-sm text-[#566664] tabular-nums sm:col-span-1">{String(idx + 1).padStart(2, '0')}</span>
                  <h3 className="font-display text-lg font-bold text-[#0E1F1E] sm:col-span-4">{step.title}</h3>
                  <p className="text-sm leading-relaxed text-[#566664] sm:col-span-7">{step.description}</p>
                </li>
              ))}
            </ol>

            <div className="mt-12 grid grid-cols-1 gap-10 border-t border-[#D3DDDA] pt-10 lg:grid-cols-2">
              <div className="space-y-4">
                <h3 className="font-display text-lg font-bold text-[#0E1F1E]">What a correction looks like</h3>
                <p className="text-sm leading-relaxed text-[#566664]">
                  Every correction shows exactly what to fix next. Two illustrative sample drafts on the same topic, side by side:
                </p>
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <div className="border-t-2 border-[#B9C8C3] pt-3">
                    <p className="font-mono text-xs text-[#566664]">Sample draft · Band 6.0</p>
                    <p className="mt-2 text-sm leading-relaxed text-[#0E1F1E]">“Firstly, free buses will reduce traffic jams. Secondly, it is good for the environment.”</p>
                    <p className="mt-2 text-xs leading-relaxed text-[#566664]">Mechanical linkers (Firstly, Secondly), everyday verbs, no article control to check yet.</p>
                  </div>
                  <div className="border-t-2 border-[#0F4C45] pt-3">
                    <p className="font-mono text-xs text-[#0F4C45]">Revised sample · Band 8.0</p>
                    <p className="mt-2 text-sm leading-relaxed text-[#0E1F1E]">“Removing fares would draw commuters out of private cars, thereby easing congestion and cutting emissions.”</p>
                    <p className="mt-2 text-xs leading-relaxed text-[#566664]">Causal subordination (thereby) instead of enumeration; precise collocations.</p>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-[#566664]">
                  Illustrative example only — a sample Band 6.0 draft beside a revised Band 8.0 sample, not a promised or typical score improvement.
                </p>
              </div>
              <div className="space-y-4">
                <h3 className="font-display text-lg font-bold text-[#0E1F1E]">A vocabulary entry, as printed</h3>
                <div className="border-t-2 border-[#0E1F1E] pt-3">
                  <p className="font-display text-2xl font-bold text-[#0E1F1E]">substantial <span className="text-sm font-normal italic text-[#566664]">adjective · B2</span></p>
                  <p className="mt-2 text-sm leading-relaxed text-[#0E1F1E]">Large in amount or importance — <span lang="bn">উল্লেখযোগ্য</span>।</p>
                  <p className="mt-1 text-sm leading-relaxed text-[#566664]">“A substantial increase in costs.” In Task 2, prefer it to “very big” when describing a change in data or spending.</p>
                </div>
                <p className="text-sm leading-relaxed text-[#566664]">
                  Entries give the <span lang="bn">বাংলা</span> meaning and a usage note, because knowing the translation is not the same as knowing where the word fits. The same applies to articles and prepositions: <span lang="bn">বাংলা</span> explanations point out where a direct translation from Bangla produces “discuss about” or a missing <em>the</em>, and what to write instead.
                </p>
              </div>
            </div>
          </div>
        </section>
        {/* =====================================================================
            4. LIBRARY — RULED TABLE, DERIVED COUNTS
        ===================================================================== */}
        <section id="library" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0F4C45]">04 — Library</p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
                What is in the library
              </h2>
              <p className="text-sm sm:text-base text-[#566664] leading-relaxed">
                Read the method before you sit a timed test. Everything below is included with every account while BandSprint is free.
              </p>
            </div>

            <div className="mt-10 border-t-2 border-[#0E1F1E]">
              {[
                {
                  name: 'Vocabulary',
                  count: `${vocabItemCount.toLocaleString('en-US')} items · ${VOCAB_CEFR_RANGE_LABEL}`,
                  note: 'Academic words with বাংলা meanings and example sentences, so you learn where a word fits, not only its translation.'
                },
                {
                  name: 'Idioms',
                  count: `${idiomCount.toLocaleString('en-US')} idioms · ${IDIOM_CEFR_RANGE_LABEL}`,
                  note: 'Speaking idioms, with a warning where one would sound wrong in a formal Writing Task 2 essay.'
                },
                {
                  name: 'Academic collocations',
                  count: `${collocationCount.toLocaleString('en-US')} collocations`,
                  note: 'Verb, adjective and noun pairings organised by common IELTS themes, for Task 2 and Speaking Part 3.'
                },
                {
                  name: 'Spelling',
                  count: `${spellingCount.toLocaleString('en-US')} entries`,
                  note: 'British spellings, including words that are commonly written as they sound.'
                },
                {
                  name: 'Grammar',
                  count: `${grammarRuleCount} rules`,
                  note: 'Structures that decide Grammatical Range & Accuracy: articles, prepositions, conditionals, relative clauses, agreement and punctuation, each with examples and short drills.'
                },
                {
                  name: 'Bangla IELTS guide',
                  count: 'English + বাংলা',
                  note: 'Question formats, Reading and Listening distractors, and the scoring rules, explained in both languages.'
                },
                {
                  name: 'Beginner 101 and band descriptors',
                  count: 'Band 5 to Band 9',
                  note: 'Test timing, computer-delivered navigation, and what each band actually requires, in plain language — written for first-time candidates.'
                }
              ].map((row) => (
                <div key={row.name} className="grid grid-cols-1 gap-1 border-b border-[#D3DDDA] py-5 sm:grid-cols-12 sm:gap-6">
                  <h3 className="font-display text-base font-bold text-[#0E1F1E] sm:col-span-3">{row.name}</h3>
                  <p className="font-mono text-sm text-[#0F4C45] tabular-nums sm:col-span-3">{row.count}</p>
                  <p className="text-sm leading-relaxed text-[#566664] sm:col-span-6">{row.note}</p>
                </div>
              ))}
            </div>
            <p data-testid="landing-counts-source" className="mt-4 text-xs text-[#566664]">
              {countsSource === 'live'
                ? 'Exact counts from the shipped content library, served live. Categories can overlap, so don’t add the counts together.'
                : 'Exact counts from the shipped content library. Categories can overlap, so don’t add the counts together.'}
            </p>
          </div>
        </section>
        {/* =====================================================================
            5. BANDSPRINT OR A COACHING CENTRE
        ===================================================================== */}
        <section id="why-bandsprint" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-[#F7F9F8]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0F4C45]">
                  05 — BandSprint or a coaching centre
                </p>
                <p className="text-sm sm:text-base text-[#566664] leading-relaxed">
                  A centre means a fixed batch time, a fee paid in advance, and a bus ride across Dhaka or Chattogram traffic. That suits some students. The table below is the honest comparison for the rest.
                </p>
                <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
                  A coaching centre, or practice at home?
                </h2>
              </div>
            </div>

            <div className="bg-white border border-[#D3DDDA] border-t-2 border-t-[#0E1F1E]">
              <div className="grid grid-cols-1 md:grid-cols-12 bg-[#EEF3F1] px-5 py-3.5 text-xs font-bold text-[#0E1F1E] border-b border-[#D3DDDA]">
                <div className="md:col-span-3"></div>
                <div className="hidden md:block md:col-span-4 text-[#566664]">Coaching centre</div>
                <div className="hidden md:block md:col-span-5 text-[#0F4C45]">BandSprint</div>
              </div>

              <div className="divide-y divide-[#EEF3F1]">
                {COACHING_COMPARISON_ROWS.map((row) => (
                  <div
                    key={row.factor}
                    className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 px-5 py-4 text-sm items-start"
                  >
                    <div className="md:col-span-3 font-bold text-[#0E1F1E]">{row.factor}</div>
                    <div className="md:col-span-4 text-xs sm:text-sm text-[#566664] leading-relaxed">
                      <span className="md:hidden font-semibold text-[#0E1F1E]">Coaching centre: </span>
                      {row.coaching}
                    </div>
                    <div className="md:col-span-5 text-xs sm:text-sm text-[#0E1F1E] leading-relaxed">
                      <span className="md:hidden font-semibold text-[#0F4C45]">BandSprint: </span>
                      {row.bandsprint}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================================
            6. PRICE — FREE FOR NOW, PLAIN LIST
        ===================================================================== */}
        <section id="pricing" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0F4C45]">06 — Price</p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
                Everything is free right now
              </h2>
              <p className="text-sm sm:text-base text-[#566664] leading-relaxed">
                No tiers and no payment: every account gets the same features. Paid plans may come later — if they do, pricing will be announced here before anything is charged.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-10 border-t-2 border-[#0E1F1E] pt-8 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-4">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#566664]">Free — no card needed</p>
                <p className="flex items-baseline gap-2">
                  <span lang="bn" className="font-mono text-4xl font-bold text-[#0E1F1E] tabular-nums">৳0</span>
                  <span className="text-sm text-[#566664]">BDT · no bKash, no card</span>
                </p>
                <p className="text-sm leading-relaxed text-[#566664]">
                  Students in Bangladesh usually pay for courses by bKash. Here there is nothing to pay, so no payment method is asked for at sign-up.
                </p>
                <button
                  type="button"
                  onClick={() => handleStartFreeClick('/learn/diagnostic')}
                  className={`min-h-[48px] w-full rounded-md bg-[#0F4C45] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#0B3833] cursor-pointer sm:w-auto ${focusRing}`}
                >
                  Start free diagnostic
                </button>
              </div>
              <ol className="border-t border-[#D3DDDA] lg:col-span-8 lg:border-t-0">
                {[
                  '~10-minute (estimated) 4-skill diagnostic and a study plan based on it',
                  'Full original mock tests (Listening, Reading, Writing, Speaking)',
                  'The full Learn library (Vocabulary, Grammar, Idioms, বাংলা guide)',
                  'AI Speaking evaluations with a British-voice examiner',
                  'AI Writing evaluations with a criterion-by-criterion breakdown',
                  `${MODEL_ANSWER_COUNT} annotated Band 9-target model answers (${MODEL_ANSWER_FULL_LENGTH_COUNT} full-length, the rest shortened)`,
                  'Mistake Vault: your logged errors, kept for spaced review',
                  'Timed exam simulations and diagnostic reports'
                ].map((feat, idx) => (
                  <li key={feat} className="flex items-baseline gap-4 border-b border-[#D3DDDA] py-3 text-sm text-[#0E1F1E]">
                    <span className="font-mono text-xs text-[#566664] tabular-nums">{String(idx + 1).padStart(2, '0')}</span>
                    <span>{feat}</span>
                  </li>
                ))}
              </ol>
            </div>

            <p className="mt-10 border-t border-[#D3DDDA] pt-5 text-xs leading-relaxed text-[#566664]">
              <strong className="text-[#0E1F1E]">Practice simulation notice:</strong> All mocks on BandSprint are original IELTS-style practice simulations — not the official IELTS test. BandSprint is not affiliated with Cambridge, British Council, or IDP. You book the real test yourself, at a centre in Dhaka, Chattogram or elsewhere; band scores and AI evaluations here are practice estimates for self-study.
            </p>
          </div>
        </section>
        {/* =====================================================================
            7. ACCESSIBLE FAQ ACCORDION
        ===================================================================== */}
        <section id="faq" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-white">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0F4C45]">07 — Questions</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0E1F1E] tracking-tight">
                Questions students ask
              </h2>
            </div>

            <div className="divide-y divide-[#D3DDDA] border-t border-b border-[#D3DDDA]">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={item.question}>
                    <button
                      type="button"
                      id={`faq-button-${idx}`}
                      aria-expanded={isOpen}
                      aria-controls={`faq-panel-${idx}`}
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className={`w-full min-h-[56px] py-4 text-left flex items-center justify-between gap-4 text-sm sm:text-base font-semibold text-[#0E1F1E] hover:text-[#0F4C45] transition-colors cursor-pointer ${focusRing}`}
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#566664] shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#0F4C45]' : ''
                        }`}
                      />
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          id={`faq-panel-${idx}`}
                          role="region"
                          aria-labelledby={`faq-button-${idx}`}
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.24, ease: EASE_EDITORIAL }}
                          className="overflow-hidden"
                        >
                          <div className="pb-5 pr-8 text-sm text-[#566664] leading-relaxed">
                            {item.answer}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <LandingFooter
        focusRing={focusRing}
        onStartFree={handleStartFreeClick}
        onSignIn={handleSignInClick}
        onLegalClick={handleLegalClick}
        onContactClick={handleContactClick}
      />
    </div>
  );
};
