import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  ChevronDown,
  XCircle
} from 'lucide-react';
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

  // Interactive Hero Band-Gap Planner state (IELTSly.ai + TestGlider style)
  const [plannerTrack, setPlannerTrack] = useState<'Academic' | 'General Training'>('Academic');
  const [currentBand, setCurrentBand] = useState<number>(6.0);
  const [targetBand, setTargetBand] = useState<number>(7.5);
  const [dailyMinutes, setDailyMinutes] = useState<30 | 60 | 90>(60);

  // Interactive 4-Skill Sandbox state
  const [activePreviewTab, setActivePreviewTab] = useState<PreviewTabId>('writing');
  const [selectedListeningAnswer, setSelectedListeningAnswer] = useState<string>('10:15 AM');
  const [isPlayingSampleAudio, setIsPlayingSampleAudio] = useState(false);
  const [selectedReadingAnswer, setSelectedReadingAnswer] = useState<'TRUE' | 'FALSE' | 'NOT GIVEN'>('FALSE');
  const [showReadingEvidence, setShowReadingEvidence] = useState(true);
  const [writingDraftMode, setWritingDraftMode] = useState<'band6' | 'band8' | 'custom'>('band8');
  const [customParagraph, setCustomParagraph] = useState<string>(SAMPLE_BAND8_DRAFT);
  const [selectedSpeakingPartIndex, setSelectedSpeakingPartIndex] = useState<number>(0);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Calculated study plan blueprint for the hero planner
  const studyBlueprint = useMemo(() => {
    const effectiveTarget = Math.max(currentBand + 0.5, targetBand);
    const bandGap = Math.max(0.5, Number((effectiveTarget - currentBand).toFixed(1)));
    // Practical study estimate: ~28 focused hours per +0.5 band step
    const totalHours = Math.round((bandGap / 0.5) * 28);
    const weeklyHours = (dailyMinutes * 6) / 60; // 6 study days/week
    const estimatedWeeks = Math.max(2, Math.min(24, Math.ceil(totalHours / weeklyHours)));

    const skillSplit =
      plannerTrack === 'Academic'
        ? [
            { skill: 'Writing (Task 1 & 2)', pct: 32, mins: Math.round(dailyMinutes * 0.32) },
            { skill: 'Reading (Academic)', pct: 26, mins: Math.round(dailyMinutes * 0.26) },
            { skill: 'Speaking (Parts 1–3)', pct: 22, mins: Math.round(dailyMinutes * 0.22) },
            { skill: 'Listening (Sections 1–4)', pct: 20, mins: Math.round(dailyMinutes * 0.2) }
          ]
        : [
            { skill: 'Writing (Letters & Essays)', pct: 30, mins: Math.round(dailyMinutes * 0.3) },
            { skill: 'Speaking (Parts 1–3)', pct: 28, mins: Math.round(dailyMinutes * 0.28) },
            { skill: 'Listening (Sections 1–4)', pct: 22, mins: Math.round(dailyMinutes * 0.22) },
            { skill: 'Reading (General)', pct: 20, mins: Math.round(dailyMinutes * 0.2) }
          ];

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
      loadedAudioService?.stop();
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
      await svc.speakText(currentPart.prompt, speakerId);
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
    try {
      const existing = loadExamSetup();
      saveExamSetup({
        ...existing,
        examMode: plannerTrack,
        targetBand: studyBlueprint.effectiveTarget
      });
      const existingSurvey = loadOnboardingSurvey();
      const mappedDaily: 15 | 30 | 45 | 60 = dailyMinutes <= 30 ? 30 : 60;
      const timeline = existingSurvey?.examTimeline || '60_days';
      saveOnboardingSurvey({
        purpose: existingSurvey?.purpose || (plannerTrack === 'General Training' ? 'immigration_pr' : 'study_abroad'),
        examTrack: plannerTrack,
        currentBand,
        targetBand: studyBlueprint.effectiveTarget,
        weakestSkill: existingSurvey?.weakestSkill || 'speaking',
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
    <div className="min-h-screen bg-[#F7F9F8] text-[#0E1F1E] font-sans selection:bg-[#0F4C45] selection:text-white overflow-x-hidden">
      <LandingHeader
        focusRing={focusRing}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
        onCloseMobileMenu={() => setMobileMenuOpen(false)}
        onSignIn={handleSignInClick}
        onStartFree={handleStartFreeClick}
      />

      <main id="top">
        {/* =====================================================================
            2. HERO SECTION + INTERACTIVE BAND-GAP PLANNER
        ===================================================================== */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-16 pb-16 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Column: Value Proposition & Primary Actions */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, ease: EASE_EDITORIAL }}
              className="lg:col-span-7 flex flex-col justify-center space-y-6"
            >
              <p className="text-xs sm:text-sm font-medium text-[#0F4C45]">
                Academic &amp; General Training · Computer-Delivered Practice · English &amp; বাংলা
              </p>

              <h1
                className="font-display font-bold tracking-tight text-[#0E1F1E] leading-[1.08] max-w-2xl"
                style={{ fontSize: 'clamp(2.25rem, 4.4vw, 3.65rem)', textWrap: 'balance' }}
              >
                Aim for Band 9. Know what to fix next.
              </h1>

              <p className="text-[#566664] text-base sm:text-lg leading-relaxed max-w-xl">
                Take a real 10-minute diagnostic across Listening, Reading, Writing, and Speaking. Get a study plan built around your weakest skill, then practise daily with rubric feedback and বাংলা trap explanations.
              </p>

              {/* Primary & Secondary CTAs */}
              <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 max-w-xl">
                <button
                  type="button"
                  onClick={() => handleStartFreeClick('/')}
                  className={`min-h-[52px] px-6 py-3.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-semibold text-sm sm:text-base transition-colors flex items-center justify-center gap-2.5 whitespace-nowrap cursor-pointer ${focusRing}`}
                >
                  <span>Create my free account</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <a
                  href="#practice"
                  className={`min-h-[52px] px-5 py-3.5 rounded-xl bg-white hover:bg-[#EEF3F1] text-[#0E1F1E] font-semibold text-sm sm:text-base border border-[#D3DDDA] transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${focusRing}`}
                >
                  <span>Try the feedback demo</span>
                </a>
              </div>

              {/* Honest Free-Tier Clarity */}
              <div className="space-y-2 pt-1">
                <p className="text-sm text-[#0E1F1E]">
                  <span className="font-semibold text-[#0F4C45]">Free — no card needed:</span>{' '}
                  5 full mock tests, 10-minute diagnostic, 2 AI Speaking + 1 AI Writing evaluation every day.
                </p>
                <p className="text-xs sm:text-sm text-[#566664]">
                  <button
                    type="button"
                    onClick={() => handleStartFreeClick('/learn/diagnostic')}
                    className={`font-semibold text-[#0F4C45] hover:underline underline-offset-4 cursor-pointer ${focusRing}`}
                  >
                    Take the free 10-minute diagnostic →
                  </button>{' '}
                  Start with your real baseline across all four skills instead of guessing what to study.
                </p>
              </div>

              {/* Clean Typographic Capability Summary (No pill chips, no nested boxes) */}
              <div className="pt-5 border-t border-[#D3DDDA] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs sm:text-sm text-[#566664]">
                <div>
                  <div className="font-semibold text-[#0E1F1E]">5 Full Mock Sets</div>
                  <div className="mt-0.5">40-question Listening &amp; timed Reading rooms</div>
                </div>
                <div>
                  <div className="font-semibold text-[#0E1F1E]">4-Criteria Rubrics</div>
                  <div className="mt-0.5">TA/TR, Coherence, Lexical &amp; Grammar feedback</div>
                </div>
                <div>
                  <div className="font-semibold text-[#0E1F1E]">English + বাংলা Clarity</div>
                  <div className="mt-0.5">Trap explanations &amp; B2–C2 vocabulary decks</div>
                </div>
              </div>
            </motion.div>

            {/* Right Column: Interactive Live Band-Gap Study Planner */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.46, delay: 0.1, ease: EASE_EDITORIAL }}
              className="lg:col-span-5 flex"
            >
              <div className="w-full rounded-2xl bg-white border border-[#D3DDDA] p-5 sm:p-6 flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-[#EEF3F1] pb-4">
                    <div>
                      <p className="text-xs font-medium text-[#566664]">Interactive Study Planner</p>
                      <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] mt-0.5">
                        Preview your path to Band {studyBlueprint.effectiveTarget.toFixed(1)}
                      </h2>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#0F4C45] tabular-nums whitespace-nowrap pt-1">
                      +{studyBlueprint.bandGap.toFixed(1)} gap
                    </span>
                  </div>

                  {/* Track Segmented Selector */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#566664]">Test Track</label>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF3F1]">
                      {(['Academic', 'General Training'] as const).map((track) => (
                        <button
                          key={track}
                          type="button"
                          onClick={() => {
                            soundManager.playBeep(520, 0.02);
                            setPlannerTrack(track);
                          }}
                          className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${focusRing} ${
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
                        className={`w-full min-h-[42px] px-3 rounded-xl border border-[#D3DDDA] bg-[#F7F9F8] text-sm font-mono font-semibold text-[#0E1F1E] tabular-nums cursor-pointer ${focusRing}`}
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
                        className={`w-full min-h-[42px] px-3 rounded-xl border border-[#D3DDDA] bg-[#F7F9F8] text-sm font-mono font-semibold text-[#0F4C45] tabular-nums cursor-pointer ${focusRing}`}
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
                    <label className="block text-xs font-semibold text-[#566664]">Daily Study Time</label>
                    <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#EEF3F1]">
                      {([30, 60, 90] as const).map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => {
                            soundManager.playBeep(520, 0.02);
                            setDailyMinutes(mins);
                          }}
                          className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold font-mono tabular-nums transition-colors whitespace-nowrap cursor-pointer ${focusRing} ${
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
                          <div className="w-full h-1.5 rounded-full bg-[#EEF3F1] overflow-hidden">
                            <div
                              className="h-full bg-[#0F4C45] rounded-full transition-all duration-300"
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
                    className={`min-h-[46px] w-full px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${focusRing}`}
                  >
                    <span>Lock in this plan with 10-min diagnostic</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                  <p className="text-[11px] text-[#566664] text-center">
                    Planning estimate only · Exact allocation adapts after your 4-skill diagnostic.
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
            4. HOW IT WORKS — EDITORIAL 3-STEP LOOP
        ===================================================================== */}
        <section id="how-it-works" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-[#F7F9F8]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-[#0F4C45]">One focused loop until exam day</p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
                Diagnostic → study plan → daily practice
              </h2>
              <p className="text-sm sm:text-base text-[#566664] leading-relaxed">
                Stop jumping between random YouTube playlists. Know your starting band first, then put your daily minutes where they move your score fastest.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  step: '01.',
                  title: 'Take the 10-minute diagnostic',
                  description:
                    'A real mini-test across Listening, Reading, Writing, and Speaking — not a personality quiz. Pinpoint your baseline band and weakest skill immediately.',
                  action: 'Start the diagnostic free',
                  onAction: () => handleStartFreeClick('/learn/diagnostic')
                },
                {
                  step: '02.',
                  title: 'Follow your personal study plan',
                  description:
                    'BandSprint allocates your daily study minutes around your target band, exam date, and weakest skill — with clear daily checklists you can finish on mobile or laptop.',
                  action: 'Build my study plan',
                  onAction: () => handleStartFreeClick('/learn/study-plan')
                },
                {
                  step: '03.',
                  title: 'Practise & fix mistakes with AI feedback',
                  description:
                    'Sit 5 full original mock tests, get 4-criteria Writing and Speaking evaluations every day, and review logged errors in your Mistake Vault.',
                  action: 'Try the feedback demo',
                  onAction: undefined
                }
              ].map((item) => (
                <div
                  key={item.step}
                  className="p-6 rounded-2xl bg-white border border-[#D3DDDA] flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    <span className="font-mono text-sm font-bold text-[#0F4C45] tabular-nums">
                      {item.step}
                    </span>
                    <h3 className="font-display text-lg font-bold text-[#0E1F1E]">{item.title}</h3>
                    <p className="text-sm text-[#566664] leading-relaxed">{item.description}</p>
                  </div>
                  {item.onAction ? (
                    <button
                      type="button"
                      onClick={item.onAction}
                      className={`inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F4C45] hover:underline underline-offset-4 self-start cursor-pointer ${focusRing}`}
                    >
                      <span>{item.action}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <a
                      href="#practice"
                      className={`inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F4C45] hover:underline underline-offset-4 self-start ${focusRing}`}
                    >
                      <span>{item.action}</span>
                      <ArrowRight className="w-4 h-4" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =====================================================================
            5. FREE LEARNING LIBRARY — ASYMMETRIC BENTO SHOWCASE
        ===================================================================== */}
        <section id="library" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-semibold text-[#0F4C45]">
                  Free learning library · Included with every account
                </p>
                <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
                  Learn the method before you sit the timer
                </h2>
              </div>
              <button
                type="button"
                onClick={() => handleStartFreeClick('/learn')}
                className={`min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap self-start md:self-auto cursor-pointer ${focusRing}`}
              >
                <span>Open the free library</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* Featured Wide Card 1 */}
              <div className="md:col-span-7 p-6 sm:p-7 rounded-2xl bg-[#0F4C45] text-white flex flex-col justify-between gap-5">
                <div className="space-y-2.5">
                  <p className="text-xs font-medium text-[#F4A62A]">
                    B1–C2 Lexicon · English &amp; বাংলা
                  </p>
                  <h3 className="font-display text-xl sm:text-2xl font-bold">
                    Vocabulary Decks, Idioms &amp; Spelling Lab
                  </h3>
                  <p className="text-sm text-[#EEF3F1]/85 leading-relaxed max-w-xl">
                    Over 1,000 academic words, B2–C2 speaking idioms with clear Writing usage warnings, and British pronunciation audio — paired with natural বাংলা meanings so you remember nuance, not just translations.
                  </p>
                </div>
                <div className="pt-3 border-t border-white/15 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#EEF3F1]/90 font-medium">
                  <span>B2–C2 Idioms Lab</span>
                  <span>Topic Collocations</span>
                  <span>Spelling Trap Drills</span>
                </div>
              </div>

              {/* Card 2 */}
              <div className="md:col-span-5 p-6 sm:p-7 rounded-2xl bg-[#F7F9F8] border border-[#D3DDDA] flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#0F4C45]">Writing &amp; Speaking Mechanics</p>
                  <h3 className="font-display text-xl font-bold text-[#0E1F1E]">Grammar Lab</h3>
                  <p className="text-sm text-[#566664] leading-relaxed">
                    Targeted structures that actually raise Grammatical Range &amp; Accuracy: inversion, relative clauses, conditionals, and article fixes for common South Asian error patterns.
                  </p>
                </div>
                <span className="text-xs font-medium text-[#566664]">
                  Examples · Band comparisons · Quick drills
                </span>
              </div>

              {/* Bottom 3 Clean Editorial Cards */}
              {[
                {
                  kicker: 'Task 2 & Part 3',
                  title: 'Collocations & Useful Phrases',
                  description:
                    'Natural academic verb-noun pairings and discourse frames organised by common IELTS themes.'
                },
                {
                  kicker: 'Bilingual Companion',
                  title: 'Bangla IELTS Guide',
                  description:
                    'Clear English and বাংলা walkthroughs of question formats, Reading/Listening distractors, and scoring rules.'
                },
                {
                  kicker: 'First-Time Candidates',
                  title: 'Beginner 101 & Band Descriptors',
                  description:
                    'Test timing rules, computer-delivered navigation tips, and plain-language explanations of Band 5 through Band 9.'
                }
              ].map((card) => (
                <div
                  key={card.title}
                  className="md:col-span-4 p-6 rounded-2xl bg-[#F7F9F8] border border-[#D3DDDA] space-y-2"
                >
                  <p className="text-xs font-medium text-[#0F4C45]">{card.kicker}</p>
                  <h3 className="font-display text-lg font-bold text-[#0E1F1E]">{card.title}</h3>
                  <p className="text-sm text-[#566664] leading-relaxed">{card.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =====================================================================
            5B. WHY CHOOSE BANDSPRINT OVER A TRADITIONAL COACHING CENTER
        ===================================================================== */}
        <section id="why-bandsprint" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-[#F7F9F8]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <p className="text-xs font-semibold text-[#0F4C45]">
                  Why candidates switch from offline coaching centers
                </p>
                <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
                  Everything a coaching center promises — without the ৳20,000 fee or 5-day wait
                </h2>
              </div>
              <button
                type="button"
                onClick={() => handleStartFreeClick('/')}
                className={`min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap self-start md:self-auto cursor-pointer ${focusRing}`}
              >
                <span>Build my personal study plan (60 sec)</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            <div className="rounded-2xl bg-white border border-[#D3DDDA] overflow-hidden">
              <div className="grid grid-cols-1 md:grid-cols-12 bg-[#EEF3F1] px-5 py-3.5 text-xs font-bold text-[#0E1F1E] border-b border-[#D3DDDA]">
                <div className="md:col-span-3">Comparison Factor</div>
                <div className="hidden md:block md:col-span-4 text-[#566664]">Traditional Coaching Center</div>
                <div className="hidden md:block md:col-span-5 text-[#0F4C45]">BandSprint AI Platform</div>
              </div>

              <div className="divide-y divide-[#EEF3F1]">
                {COACHING_COMPARISON_ROWS.map((row) => (
                  <div
                    key={row.factor}
                    className="grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-4 px-5 py-4 text-sm items-start"
                  >
                    <div className="md:col-span-3 font-bold text-[#0E1F1E]">{row.factor}</div>
                    <div className="md:col-span-4 text-xs sm:text-sm text-[#566664] flex items-start gap-2 leading-relaxed">
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      <span>{row.coaching}</span>
                    </div>
                    <div className="md:col-span-5 text-xs sm:text-sm text-[#0E1F1E] font-medium flex items-start gap-2 leading-relaxed">
                      <CheckCircle2 className="w-4 h-4 text-[#0F4C45] shrink-0 mt-0.5" />
                      <span>{row.bandsprint}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================================
            6. TRANSPARENT PLANS & INDEPENDENT NOTICE
        ===================================================================== */}
        <section id="pricing" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-[#0F4C45]">Transparent access</p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
                Start free — upgrade only for high-volume AI evaluations
              </h2>
              <p className="text-sm sm:text-base text-[#566664] leading-relaxed">
                Every account begins on Candidate Free with no card required.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Plan 1: Candidate Free */}
              <div className="p-6 sm:p-7 rounded-2xl bg-white border border-[#D3DDDA] flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-medium text-[#566664]">For self-paced preparation</p>
                    <h3 className="font-display text-xl font-bold text-[#0E1F1E] mt-1">Candidate Free</h3>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-bold text-[#0E1F1E] tabular-nums">৳0</span>
                    <span className="text-xs text-[#566664]">BDT · No card required</span>
                  </div>
                  <ul className="space-y-2.5 pt-3 border-t border-[#EEF3F1] text-sm text-[#0E1F1E]">
                    {[
                      '10-minute 4-skill diagnostic & personal study plan',
                      '5 full original mock tests (Listening & Reading)',
                      'Full Learn Hub (Vocabulary, Grammar, Idioms, বাংলা Guide)',
                      '2 AI Speaking evaluations per day',
                      '1 AI Writing evaluation per day'
                    ].map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-[#0F4C45] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartFreeClick('/')}
                  className={`relative z-10 min-h-[48px] w-full rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-semibold transition-colors cursor-pointer ${focusRing}`}
                >
                  Create my free account
                </button>
              </div>

              {/* Plan 2: Sprint Premium */}
              <div className="p-6 sm:p-7 rounded-2xl bg-[#0F4C45] text-white border border-[#0F4C45] flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-medium text-[#F4A62A]">For active daily practice</p>
                    <h3 className="font-display text-xl font-bold text-white mt-1">Sprint Premium</h3>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-bold text-white tabular-nums">৳150</span>
                    <span className="text-xs text-[#EEF3F1]/80">BDT / month · or ৳1,500 / year</span>
                  </div>
                  <ul className="space-y-2.5 pt-3 border-t border-white/15 text-sm text-[#EEF3F1]">
                    {[
                      'Everything in Candidate Free',
                      'Interactive 1-on-1 British Voice Examiner sessions',
                      'Up to 100 Speaking & 50 Writing evaluations per day',
                      'Task 1 & Task 2 deep rubric breakdowns',
                      'Band 9 model essay & speaking reference library'
                    ].map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-[#F4A62A] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartFreeClick('/')}
                  className={`min-h-[48px] w-full rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] text-sm font-bold transition-colors cursor-pointer ${focusRing}`}
                >
                  Start free, upgrade anytime
                </button>
              </div>

              {/* Plan 3: Sprint Master */}
              <div className="p-6 sm:p-7 rounded-2xl bg-white border border-[#D3DDDA] flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-medium text-[#566664]">For intensive exam sprint</p>
                    <h3 className="font-display text-xl font-bold text-[#0E1F1E] mt-1">Sprint Master</h3>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-bold text-[#0E1F1E] tabular-nums">৳300</span>
                    <span className="text-xs text-[#566664]">BDT / month · or ৳3,000 / year</span>
                  </div>
                  <ul className="space-y-2.5 pt-3 border-t border-[#EEF3F1] text-sm text-[#0E1F1E]">
                    {[
                      'Everything in Sprint Premium',
                      'Unlimited daily Speaking & Writing AI evaluations',
                      'Full timed exam simulations & diagnostic reports',
                      'Spaced-repetition Mistake Vault insights',
                      'Printable practice completion summaries'
                    ].map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-[#0F4C45] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartFreeClick('/')}
                  className={`min-h-[48px] w-full rounded-xl bg-[#EEF3F1] hover:bg-[#D3DDDA] text-[#0E1F1E] text-sm font-semibold transition-colors cursor-pointer ${focusRing}`}
                >
                  Create free account first
                </button>
              </div>
            </div>

            {/* Independent Non-Affiliation Disclaimer */}
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#D3DDDA] flex items-start gap-3 text-xs text-[#566664] leading-relaxed">
              <ShieldCheck className="w-5 h-5 text-[#0F4C45] shrink-0 mt-0.5" />
              <p>
                <strong className="text-[#0E1F1E]">Practice simulation notice:</strong> All mocks on BandSprint are original Cambridge-style practice simulations — not the official IELTS test. BandSprint is not affiliated with Cambridge, British Council, or IDP. Band scores and AI evaluations are practice estimates for self-study.
              </p>
            </div>
          </div>
        </section>

        {/* =====================================================================
            7. ACCESSIBLE FAQ ACCORDION
        ===================================================================== */}
        <section id="faq" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-white">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#0F4C45]">Common questions</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0E1F1E] tracking-tight">
                Frequently asked questions
              </h2>
            </div>

            <div className="divide-y divide-[#D3DDDA] border-t border-b border-[#D3DDDA]">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={item.question}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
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
