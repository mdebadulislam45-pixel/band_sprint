import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import {
  Play,
  Clock,
  Headphones,
  BookOpen,
  PenTool,
  Mic,
  Award,
  ArrowRight,
  Sliders,
  History,
  Sparkles,
  Cloud,
  Volume2,
  CheckCircle2,
  FileText,
  Download
} from 'lucide-react';
import { UserProfile, ExamHistoryRecord } from '../../types';
import { soundManager } from '../../utils/audioEffects';
import {
  summarizeExamHistoryCounts,
  describeExamHistoryDisplay
} from '../../utils/userStorage';
import { sanitizeCandidateName } from '../../utils/nameSanitizer';
import { aggregateExamHistory, validateOptionalHalfBand } from '../../utils/historyAggregation';
import { exportScorecardPdf } from '../../utils/pdfExport';
import { MOCK_EXAM_SETS } from '../../data/mockExams';
import { loadExamSetup, saveExamSetup } from '../../services/examSetupService';
import { PageLoader } from '../common/LoadingStates';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';
import { BringYourOwnBookSheet } from '../practice/BringYourOwnBookSheet';
import { TypeWiseDrillHub } from '../practice/TypeWiseDrillHub';
import { ClickableTranscriptTrapReview } from '../practice/ClickableTranscriptTrapReview';
import { SmartTestLibrarySelector } from '../practice/SmartTestLibrarySelector';
import type { PaperEdition, PaperSkill } from '../../data/practicePapers10to21';
import { loadLastPaperSelection } from '../../utils/smartTestProgress';
import { resolveTrackDefaultSetId } from '../../utils/trackDefaultSet';
import { TestPaperLibrary } from '../practice/TestPaperLibrary';
import {
  libraryPracticePath,
  resumeDeadlineFromSession,
  resumeTargetFromSession,
} from '../../lib/testPaperLibrary';
import { CD_EXAM_SESSION_STORAGE_BASE_KEY, CD_SPEAKING_STAGE_SEC } from '../../lib/cdExamSession';
import { getListeningTimingForSetId } from '../../utils/listeningModeContent';
import { getUserScopedKey } from '../../utils/userStorage';

import {
  VerifiedQuestionSet,
  fetchSharedVerifiedQuestions,
  markQuestionCompleted
} from '../../services/verifiedQuestionBankService';

const CDIELTSExamMode = lazy(() =>
  import('../cdielts/CDIELTSExamMode').then((m) => ({ default: m.CDIELTSExamMode }))
);
const CDIELTSSpeakingSuite = lazy(() =>
  import('../cdielts/CDIELTSSpeakingSuite').then((m) => ({ default: m.CDIELTSSpeakingSuite }))
);
const VerifiedDrillPlayer = lazy(() =>
  import('../questions/VerifiedDrillPlayer').then((m) => ({ default: m.VerifiedDrillPlayer }))
);
const PracticePapers10to21Runner = lazy(() =>
  import('../practice/PracticePapers10to21Runner').then((m) => ({
    default: m.PracticePapers10to21Runner,
  }))
);

export type CDMockModule = 'full_mock' | 'listening' | 'reading' | 'writing' | 'speaking';

interface ActiveExamSession {
  mode: CDMockModule;
  setId: string;
  launchKey: number;
}

interface MockTestPageProps {
  user: UserProfile;
  onNavigate: (page: string) => void;
  onShowToast: (msg: string) => void;
  onOpenBandModal: () => void;
}

const PENDING_LAUNCH_STORAGE_KEY = 'bandsprint_pending_cd_launch';

export const MockTestPage: React.FC<MockTestPageProps> = ({
  user,
  onNavigate,
  onShowToast,
  onOpenBandModal
}) => {
  const history: ExamHistoryRecord[] = user.progress.examHistory || [];
  const historySummary = summarizeExamHistoryCounts(history);
  const historyAgg = aggregateExamHistory(history);

  const [selectedSetId, setSelectedSetId] = useState<string>(() => {
    const setup = loadExamSetup();
    // Track-correct default (Phase A2): a saved setup pointing at the wrong
    // module must not preselect it for this account.
    return resolveTrackDefaultSetId(MOCK_EXAM_SETS, {
      savedSetId: setup.mockSetId,
      track: user.progress.intendedFormat
    });
  });

  const [activeExamSession, setActiveExamSession] = useState<ActiveExamSession | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<
    'mocks' | 'library' | 'byob' | 'typewise' | 'transcript'
  >('mocks');
  const [librarySkill, setLibrarySkill] = useState<PaperSkill>(
    () => loadLastPaperSelection()?.skill || 'listening'
  );
  const [libraryEdition, setLibraryEdition] = useState<PaperEdition>(
    () => loadLastPaperSelection()?.edition || user.progress.intendedFormat || 'Academic'
  );
  const [libraryVolume, setLibraryVolume] = useState<number>(
    () => loadLastPaperSelection()?.volume || 21
  );
  const [libraryTestNumber, setLibraryTestNumber] = useState<1 | 2 | 3 | 4>(
    () => loadLastPaperSelection()?.testNumber || 1
  );
  const [libraryFullLength, setLibraryFullLength] = useState<boolean>(
    () => loadLastPaperSelection()?.fullLength || false
  );
  const [selectedLibraryPaper, setSelectedLibraryPaper] = useState<{
    volume: number;
    edition: PaperEdition;
    testNumber: 1 | 2 | 3 | 4;
    skill: PaperSkill;
    fullLength: boolean;
  } | null>(null);
  const [publicImportedDrills, setPublicImportedDrills] = useState<VerifiedQuestionSet[]>([]);
  const [isLoadingPublicDrills, setIsLoadingPublicDrills] = useState<boolean>(true);
  const [activePublicDrill, setActivePublicDrill] = useState<VerifiedQuestionSet | null>(null);
  const { overlayClassName } = useFullScreenSection(
    Boolean(activeExamSession || activePublicDrill || selectedLibraryPaper)
  );

  // Hide Barnaby + app header the moment a CD exam session starts —
  // not only once the lazy exam chunk mounts and signals itself, which
  // left companion/header chrome over the loading exam room.
  useEffect(() => {
    if (!activeExamSession) return;
    (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = true;
    window.dispatchEvent(new Event('barnaby-float-hide'));
    return () => {
      (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = false;
      window.dispatchEvent(new Event('barnaby-float-show'));
    };
  }, [activeExamSession]);

  // Same clearance for the Smart Library listening runner overlay: it
  // opens inside /practice/mock-tests (not a listening route), so the
  // route gate in App cannot see it — signal the hide explicitly or
  // floating Barnaby covers the player/captions/answers.
  const listeningLibraryOpen = selectedLibraryPaper?.skill === 'listening';
  useEffect(() => {
    if (!listeningLibraryOpen) return;
    (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = true;
    window.dispatchEvent(new Event('barnaby-float-hide'));
    return () => {
      if (!activeExamSession) {
        (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = false;
        window.dispatchEvent(new Event('barnaby-float-show'));
      }
    };
  }, [listeningLibraryOpen, activeExamSession]);

  useEffect(() => {
    let mounted = true;
    setIsLoadingPublicDrills(true);
    fetchSharedVerifiedQuestions()
      .then((all) => {
        if (!mounted) return;
        setPublicImportedDrills(all.filter((d) => d.sourceType === 'public-pdf-import'));
      })
      .finally(() => {
        if (mounted) setIsLoadingPublicDrills(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const selectedSet =
    MOCK_EXAM_SETS.find((s) => s.id === selectedSetId) || MOCK_EXAM_SETS[0];

  // Canonical per-paper timing (listeningTimingForSet): the same
  // source the standalone Listening exam clock uses, so card, exam
  // and full-mock total agree. Set 16 previously read 30:31 here
  // vs 29:35 in the exam because dialogue+buffers and
  // file+check were totalled separately. Audio length and exam
  // clock are labelled distinctly below.
  const listeningTiming = getListeningTimingForSetId(selectedSet?.id);
  const listeningAudioSec = listeningTiming?.audioSeconds ?? 0;
  const listeningClockSec = listeningTiming?.examClockSeconds ?? 0;
  const fullMockStageSec =
    listeningClockSec + 60 * 60 + 60 * 60 + CD_SPEAKING_STAGE_SEC;
  const fmtClock = (sec: number) =>
    `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
  const fmtStageTotal = (sec: number) =>
    `${Math.floor(sec / 3600)}h ${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}m`;

  const startExamSession = useCallback(
    (mode: CDMockModule, explicitSetId?: string) => {
      const targetSetId =
        explicitSetId && MOCK_EXAM_SETS.some((s) => s.id === explicitSetId)
          ? explicitSetId
          : selectedSetId;
      setSelectedSetId(targetSetId);
      const currentSetup = loadExamSetup();
      saveExamSetup({
        ...currentSetup,
        mockSetId: targetSetId,
        scope: mode === 'full_mock' ? 'full' : mode
      });
      setActiveExamSession({
        mode,
        setId: targetSetId,
        launchKey: Date.now()
      });
    },
    [selectedSetId]
  );

  // Consume any pending launch queued by PreExamHardwareCheck or ExamSetup
  useEffect(() => {
    const consumePendingLaunch = () => {
      try {
        const raw = sessionStorage.getItem(PENDING_LAUNCH_STORAGE_KEY);
        if (!raw) return;
        sessionStorage.removeItem(PENDING_LAUNCH_STORAGE_KEY);
        const parsed = JSON.parse(raw) as { module?: CDMockModule; setId?: string };
        const validModules: CDMockModule[] = ['full_mock', 'listening', 'reading', 'writing', 'speaking'];
        const targetModule: CDMockModule =
          parsed?.module && validModules.includes(parsed.module) ? parsed.module : 'full_mock';
        startExamSession(targetModule, parsed?.setId);
      } catch {
        // ignore malformed sessionStorage payload
      }
    };

    consumePendingLaunch();

    const handleLaunchEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ module?: CDMockModule; setId?: string }>).detail;
      try {
        sessionStorage.removeItem(PENDING_LAUNCH_STORAGE_KEY);
      } catch {}
      const validModules: CDMockModule[] = ['full_mock', 'listening', 'reading', 'writing', 'speaking'];
      const targetModule: CDMockModule =
        detail?.module && validModules.includes(detail.module) ? detail.module : 'full_mock';
      startExamSession(targetModule, detail?.setId);
    };

    window.addEventListener('launch_cdielts_exam_room', handleLaunchEvent);
    return () => {
      window.removeEventListener('launch_cdielts_exam_room', handleLaunchEvent);
    };
  }, [startExamSession]);

  const openAudioHardwareCheck = (module: CDMockModule) => {
    soundManager.playBeep(560, 0.035);
    window.dispatchEvent(
      new CustomEvent('open_cdielts_preflight', {
        detail: { module, setId: selectedSetId }
      })
    );
  };

  const handleSelectPaper = (setId: string) => {
    soundManager.playBeep(520, 0.025);
    setSelectedSetId(setId);
    const currentSetup = loadExamSetup();
    const chosen = MOCK_EXAM_SETS.find((s) => s.id === setId);
    saveExamSetup({
      ...currentSetup,
      mockSetId: setId,
      examMode: chosen?.format === 'General Training' ? 'General Training' : 'Academic'
    });
  };

  const skillMocks = [
    {
      module: 'listening' as const,
      title: 'Listening CD-IELTS Mock',
      meta: `40 Questions · ${fmtClock(listeningClockSec)} exam clock for this paper (approx. ${fmtClock(listeningAudioSec)} section audio incl. reading/check pauses + final 2:00 check) · Single-play audio`,
      icon: Headphones
    },
    {
      module: 'reading' as const,
      title: 'Reading CD-IELTS Mock',
      meta: '3 Passages · 60 mins · Split-screen exam view',
      icon: BookOpen
    },
    {
      module: 'writing' as const,
      title: 'Writing CD-IELTS Mock',
      meta: 'Task 1 & Task 2 · 60 mins · 4-Criteria AI audit',
      icon: PenTool
    },
    {
      module: 'speaking' as const,
      title: 'Speaking Mock Interview',
      meta: 'Parts 1, 2 & 3 · 11–14 min interview · 20-min stage window · Voice examiner',
      icon: Mic
    }
  ];

  // Full-screen Smart Library (Volumes 10-21) Runner Overlay
  if (selectedLibraryPaper) {
    return (
      <div
        className={`${overlayClassName} bg-[#F7F9F8] dark:bg-[#0B1514] overflow-y-auto`}
        data-testid="practice-library-runner-overlay"
      >
        <Suspense fallback={<PageLoader label="Loading Practice Test Paper…" />}>
          <PracticePapers10to21Runner
            key={`${selectedLibraryPaper.skill}-${selectedLibraryPaper.volume}-${selectedLibraryPaper.edition}-${selectedLibraryPaper.testNumber}-${selectedLibraryPaper.fullLength ? '40' : '12'}`}
            skill={selectedLibraryPaper.skill}
            initialVolume={selectedLibraryPaper.volume}
            initialEdition={selectedLibraryPaper.edition}
            initialTestNumber={selectedLibraryPaper.testNumber}
            initialFullLength={selectedLibraryPaper.fullLength}
            onBack={() => setSelectedLibraryPaper(null)}
            onShowToast={onShowToast}
          />
        </Suspense>
      </div>
    );
  }

  // Full-screen Public Imported PDF Exam Overlay
  if (activePublicDrill) {
    return (
      <div
        className={`${overlayClassName} bg-[#F7F9F8] dark:bg-[#0B1514] overflow-y-auto p-3 sm:p-6`}
        data-testid="public-pdf-drill-overlay"
      >
        <div className="max-w-6xl mx-auto">
          <Suspense fallback={<PageLoader label="Loading Imported Exam Set…" />}>
            <VerifiedDrillPlayer
              drill={activePublicDrill}
              onBack={() => setActivePublicDrill(null)}
              onComplete={(id, pct) => markQuestionCompleted(id, pct)}
              onShowToast={onShowToast}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // Full-screen Computer-Delivered IELTS Exam Workstation Overlay
  if (activeExamSession) {
    if (activeExamSession.mode === 'speaking') {
      return (
        <div
          className={`${overlayClassName} h-dvh max-h-dvh min-h-0 bg-[#F7F9F8] dark:bg-[#0B1514] overflow-hidden`}
          data-testid="cdielts-speaking-overlay"
        >
          <Suspense fallback={<PageLoader label="Loading CD-IELTS Speaking Interview…" />}>
            <CDIELTSSpeakingSuite
              key={activeExamSession.launchKey}
              candidateName={user?.name}
              onExit={() => setActiveExamSession(null)}
              onShowToast={onShowToast}
              onOpenPracticeLabs={() => {
                setActiveExamSession(null);
                onNavigate('/practice/speaking');
              }}
            />
          </Suspense>
        </div>
      );
    }

    return (
      <div
        className={`${overlayClassName} h-dvh max-h-dvh min-h-0 bg-[#F7F9F8] dark:bg-[#0B1514] overflow-hidden`}
        data-testid="cdielts-exam-overlay"
      >
        <Suspense fallback={<PageLoader label="Launching CD Exam Mock Test…" />}>
          <CDIELTSExamMode
            key={`${activeExamSession.setId}-${activeExamSession.mode}-${activeExamSession.launchKey}`}
            candidateName={user?.name}
            initialSkill={activeExamSession.mode}
            initialSetId={activeExamSession.setId}
            standaloneSkill={activeExamSession.mode !== 'full_mock'}
            onNavigateToSpeaking={() =>
              setActiveExamSession({
                mode: 'speaking',
                setId: activeExamSession.setId,
                launchKey: Date.now()
              })
            }
            onExit={() => setActiveExamSession(null)}
            onShowToast={onShowToast}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="w-full min-h-[calc(100dvh-7rem)] space-y-6 animate-fade-in pb-12">
      {/* 1. Full Mock Hero — BandSprint Pine */}
      <section className="rounded-2xl bg-[#0F4C45] dark:bg-[#0D3833] text-white p-6 sm:p-8 border border-[#1F8A70]/35 shadow-sm">
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-white/80">
            <span className="uppercase tracking-wider font-semibold text-[#F4A62A]">
              Computer-Delivered Practice Simulation
            </span>
            <span className="inline-flex items-center gap-1.5 text-white/80">
              <Cloud className="w-3.5 h-3.5 text-[#F4A62A]" />
              Scores synced to your account
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Full IELTS Mock Test Room
            </h1>
            <p className="text-sm text-white/80 max-w-2xl leading-relaxed">
              Timed practice simulation covering Listening, Reading, Writing, and Speaking under computer-delivered test conditions. Practice simulation — not the official IELTS test.
            </p>
          </div>

          {/* 4-Skill Blueprint Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            {[
              { label: 'Listening', value: `40 Qs · ${fmtClock(listeningClockSec)} exam clock`, icon: Headphones },
              { label: 'Reading', value: '40 Qs · 60m', icon: BookOpen },
              { label: 'Writing', value: '2 Tasks · 60m', icon: PenTool },
              { label: 'Speaking', value: '3 Parts · 11–14m', icon: Mic }
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="p-3 rounded-xl bg-white/10 border border-white/15 flex items-center gap-3"
                >
                  <div className="w-9 h-9 rounded-lg bg-white/15 text-[#F4A62A] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-white/75 font-medium">{item.label}</div>
                    <div className="text-xs font-bold text-white tabular-nums truncate">
                      {item.value}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Mock Paper Selector */}
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono font-semibold uppercase tracking-wider text-white/80 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#F4A62A]" />
                Select Mock Test Paper ({MOCK_EXAM_SETS.length} Full Sets)
              </span>
              <span className="text-[11px] text-white/75 font-mono">
                Active: <strong className="text-white">{selectedSet?.title}</strong>
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {MOCK_EXAM_SETS.map((paper) => {
                const isSelected = paper.id === selectedSetId;
                return (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() => handleSelectPaper(paper.id)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-white text-[#0E1F1E] border-[#F4A62A] shadow-sm'
                        : 'bg-white/10 hover:bg-white/15 text-white border-white/15'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{paper.title}</div>
                      <div
                        className={`text-[11px] font-mono mt-0.5 ${
                          isSelected ? 'text-[#0F4C45]' : 'text-white/75'
                        }`}
                      >
                        {paper.format || 'Academic'} · {paper.level || 'Full 40+40 Qs'}
                      </div>
                    </div>
                    {isSelected && (
                      <CheckCircle2 className="w-4 h-4 text-[#0F4C45] shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Timing & Scale Row */}
          <div className="flex flex-wrap items-center gap-5 text-xs text-white/85 font-mono tabular-nums">
            <span className="flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[#F4A62A]" />
              Total stage time for this paper:{' '}
              <strong className="text-white">about {fmtStageTotal(fullMockStageSec)}</strong>
              <span className="text-white/70">
                {' '}(Listening {fmtClock(listeningClockSec)} exam clock + Reading 60m + Writing 60m +
                Speaking stage window {Math.round(CD_SPEAKING_STAGE_SEC / 60)}m; the interview
                itself is 11–14m)
              </span>
            </span>
            <span className="flex items-center gap-1.5">
              <Award className="w-4 h-4 text-[#F4A62A]" />
              Estimated Band Scale: <strong className="text-white">0.0 – 9.0</strong>
            </span>
          </div>

          {/* Primary Actions */}
          <div className="pt-2 flex flex-wrap gap-3">
            <button
              type="button"
              data-testid="start-full-cd-mock-btn"
              onClick={() => {
                soundManager.playSuccess();
                startExamSession('full_mock', selectedSetId);
              }}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-[#F4A62A] hover:bg-[#E0951B] text-[#0E1F1E] font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start Timed CD-IELTS Mock</span>
            </button>

            <button
              type="button"
              onClick={() => openAudioHardwareCheck('full_mock')}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs border border-white/25 transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-4 h-4 text-[#F4A62A]" />
              <span>Audio &amp; Mic Check</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundManager.playBeep(560, 0.03);
                onNavigate('/learn/diagnostic');
              }}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs border border-white/25 transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#F4A62A]" />
              <span>10-Min Quick Diagnostic</span>
            </button>

            <button
              type="button"
              onClick={onOpenBandModal}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs border border-white/25 transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sliders className="w-4 h-4 text-[#F4A62A]" />
              <span>Band Calculator &amp; OSR</span>
            </button>
          </div>
        </div>
      </section>

      {/* Test Paper Library — select the exact paper for CD exam / Practice */}
      <TestPaperLibrary
        history={history}
        selectedSetId={selectedSetId}
        defaultTrack={user.progress.intendedFormat || loadExamSetup().examMode}
        resume={(() => {
          try {
            const raw = localStorage.getItem(
              getUserScopedKey(CD_EXAM_SESSION_STORAGE_BASE_KEY)
            );
            const target = resumeTargetFromSession(raw);
            if (!target) return null;
            const deadline = resumeDeadlineFromSession(raw);
            return { ...target, deadlineAt: deadline?.deadlineAt ?? null };
          } catch { return null; }
        })()}
        onSelectPaper={handleSelectPaper}
        onStartExam={(mode, setId) => {
          soundManager.playSuccess();
          startExamSession(mode, setId);
        }}
        onStartPractice={(skill, setId) => {
          handleSelectPaper(setId);
          // Carry the exact chosen paper in the URL (?set=): saving it
          // to exam setup alone was not read by the practice rooms,
          // which fell back to their own saved/default set (Set 16).
          onNavigate(libraryPracticePath(skill, setId));
        }}
        onResume={() => {
          let target = null;
          try {
            target = resumeTargetFromSession(
              localStorage.getItem(getUserScopedKey(CD_EXAM_SESSION_STORAGE_BASE_KEY))
            );
          } catch {}
          if (target) {
            startExamSession(
              target.standaloneSkill ? target.stage : 'full_mock',
              target.setId || selectedSetId
            );
          }
        }}
      />

      {/* Clean 5-Mode Practice Workspace Switcher */}
      <div
        role="tablist"
        aria-label="Mock Test and Practice Modes"
        className="flex items-center gap-1.5 p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 overflow-x-auto scrollbar-none"
      >
        {(
          [
            { id: 'mocks', label: 'Full & Skill Mocks' },
            { id: 'library', label: 'Smart Library 10–21' },
            { id: 'byob', label: 'BYOB Books 10–21 Sheet' },
            { id: 'typewise', label: 'Type-Wise Drills' },
            { id: 'transcript', label: 'Transcript Trap Review' },
          ] as const
        ).map((tab) => {
          const active = workspaceTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`mock-workspace-tab-${tab.id}`}
              onClick={() => {
                soundManager.playBeep(560, 0.03);
                setWorkspaceTab(tab.id);
              }}
              className={`flex-1 min-w-[148px] min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                active
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {workspaceTab === 'library' && (
        <SmartTestLibrarySelector
          skill={librarySkill}
          onSkillChange={setLibrarySkill}
          selectedVolume={libraryVolume}
          selectedEdition={libraryEdition}
          onEditionChange={setLibraryEdition}
          selectedTestNumber={libraryTestNumber}
          selectedFullLength={libraryFullLength}
          onFullLengthChange={setLibraryFullLength}
          onNavigate={onNavigate}
          onSelectPaper={(params) => {
            soundManager.playBeep(560, 0.035);
            setLibraryVolume(params.volume);
            setLibraryTestNumber(params.testNumber);
            setLibraryFullLength(params.fullLength);
            setSelectedLibraryPaper(params);
          }}
        />
      )}
      {workspaceTab === 'byob' && <BringYourOwnBookSheet onShowToast={onShowToast} />}
      {workspaceTab === 'typewise' && <TypeWiseDrillHub onShowToast={onShowToast} />}
      {workspaceTab === 'transcript' && (
        <ClickableTranscriptTrapReview onShowToast={onShowToast} />
      )}

      {workspaceTab === 'mocks' && (
        <>
      {/* 2. Individual Skill Simulations */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
            Single-Skill Timed Mocks ({selectedSet?.title})
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('/practice')}
            className="text-xs font-semibold text-[#0F4C45] dark:text-[#4DB6A4] hover:underline cursor-pointer"
          >
            Open Practice →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {skillMocks.map((skill) => {
            const Icon = skill.icon;
            return (
              <button
                key={skill.module}
                type="button"
                data-testid={`start-skill-mock-${skill.module}`}
                onClick={() => {
                  soundManager.playBeep(560, 0.035);
                  startExamSession(skill.module, selectedSetId);
                }}
                className="p-4 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] dark:hover:border-[#4DB6A4] transition text-left cursor-pointer flex items-center justify-between gap-3 group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#4DB6A4] border border-[#D3DDDA] dark:border-[#1E3330] flex items-center justify-center shrink-0 group-hover:bg-[#0F4C45] group-hover:text-white transition-colors">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1] truncate">
                      {skill.title}
                    </div>
                    <div className="text-xs text-[#566664] dark:text-[#96B0AC] truncate mt-0.5">
                      {skill.meta}
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#566664] group-hover:text-[#0F4C45] dark:group-hover:text-[#4DB6A4] shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>
            );
          })}
        </div>
      </section>

      {/* 2B. Public Imported IELTS & PDF Exam Sets */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
            Public Imported IELTS &amp; PDF Exam Sets ({publicImportedDrills.length})
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('/practice/question-bank')}
            className="text-xs font-semibold text-[#0F4C45] dark:text-[#F4A62A] hover:underline cursor-pointer"
          >
            Import More PDFs →
          </button>
        </div>

        {isLoadingPublicDrills ? (
          <div className="p-4 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-xs text-[#566664] dark:text-[#96B0AC]">
            Loading public imported PDF exam sets…
          </div>
        ) : publicImportedDrills.length === 0 ? (
          <div className="p-4 rounded-xl bg-white dark:bg-[#11201E] border border-dashed border-[#D3DDDA] dark:border-[#1E3330] flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#566664] dark:text-[#96B0AC]">
              No public PDF exam sets published yet. Upload an authorized IELTS PDF or paste a passage in the PDF Exam Importer to launch it here.
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/practice/question-bank')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0D3833] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              Open PDF Importer
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {publicImportedDrills.map((drill) => (
              <div
                key={drill.id}
                className="p-4 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] transition flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="font-bold uppercase text-[#0F4C45] dark:text-[#7CD4C4]">
                      {drill.module} · {drill.examTrack} · Band {drill.targetBand.toFixed(1)}
                    </span>
                    <span className="text-[#566664] dark:text-[#96B0AC] flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {drill.suggestedMinutes || 20}m · {drill.questions?.length || 0} Qs
                    </span>
                  </div>
                  <div className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1] line-clamp-1">
                    {drill.title}
                  </div>
                  <div className="text-xs text-[#566664] dark:text-[#96B0AC] line-clamp-1">
                    {drill.topic} · {drill.questionType}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#D3DDDA]/60 dark:border-[#1E3330]">
                  <span className="text-[11px] font-mono font-semibold text-[#B45309] dark:text-[#F4A62A]">
                    Public PDF Import
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      soundManager.playBeep(560, 0.035);
                      setActivePublicDrill(drill);
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0D3833] text-white text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Launch Timed Set</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Recent Test Attempts */}
      <section className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#4DB6A4] flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Recent Mock Attempts
              </h2>
              <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
                Saved on this device; syncs across devices when you're signed in
              </p>
            </div>
          </div>
          {history.length > 0 && (
            <div className="text-right">
              <span className="text-xs font-mono font-semibold text-[#566664] dark:text-[#96B0AC] tabular-nums block">
                {historySummary.headerBadgeText}
              </span>
              <span className="text-[10px] font-mono text-[#566664]/80 dark:text-[#96B0AC]/80 tabular-nums">
                {historyAgg.completedFullMockCount} Full Mock{historyAgg.completedFullMockCount === 1 ? '' : 's'}
                {historyAgg.overall.best !== null ? ` · Best ${historyAgg.overall.best.toFixed(1)}` : ''}
              </span>
            </div>
          )}
        </div>

        {history.length === 0 ? (
          <div className="p-8 text-center bg-[#F7F9F8] dark:bg-[#0B1514] rounded-xl border border-dashed border-[#D3DDDA] dark:border-[#1E3330] space-y-3">
            <Award className="w-8 h-8 text-[#0F4C45] dark:text-[#4DB6A4] mx-auto" />
            <div className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              No mock tests recorded yet
            </div>
            <p className="text-xs text-[#566664] dark:text-[#96B0AC] max-w-md mx-auto leading-relaxed">
              Complete your first timed mock simulation to calculate your estimated band score and track weak question types.
            </p>
            <button
              type="button"
              onClick={() => startExamSession('full_mock', selectedSetId)}
              className="mt-1 px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Start First Mock Exam</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {history.slice(0, 6).map((test, index) => {
              const attemptNumber = history.length - index;
              const desc = describeExamHistoryDisplay(test, attemptNumber);
              const testDate = new Date(test.timestamp).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric'
              });

              return (
                <div
                  key={test.id || index}
                  className="p-3.5 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1514] flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-lg flex items-center justify-center font-mono font-bold text-sm tabular-nums shrink-0 ${
                        desc.isIncompleteMock
                          ? 'bg-[#FDF6E7] dark:bg-[#2A2010] text-[#9A5B00] dark:text-[#F4A62A] border border-[#F4A62A]/40 text-xs'
                          : 'bg-[#0F4C45] text-white'
                      }`}
                    >
                      {desc.badgeScore}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                          {desc.title}
                        </span>
                        {desc.isFullMock && (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-[10px] font-mono font-semibold">
                            4-Skill Complete
                          </span>
                        )}
                        {desc.isIncompleteMock && (
                          <span className="px-2 py-0.5 rounded bg-[#FDF6E7] dark:bg-[#2A2010] text-[#9A5B00] dark:text-[#F4A62A] border border-[#F4A62A]/40 text-[10px] font-mono font-semibold">
                            Incomplete
                          </span>
                        )}
                        {desc.badgeScore === 'DIAG' && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-mono font-semibold">
                            Diagnostic Only
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#566664] dark:text-[#96B0AC] font-mono tabular-nums flex flex-wrap items-center gap-2 mt-0.5">
                        <span>{testDate}</span>
                        <span>•</span>
                        {desc.skillSummaryParts.map((part, pIdx) => (
                          <span key={pIdx}>{part}</span>
                        ))}
                        {desc.statusNote && (
                          <>
                            <span>•</span>
                            <span className="text-[#9A5B00] dark:text-[#F4A62A] font-medium">
                              {desc.statusNote}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const candidateName = sanitizeCandidateName(user.name, 'Candidate');
                          const overallVal = validateOptionalHalfBand(test.overallBand);
                          await exportScorecardPdf({
                            fileName: `BandSprint-Attempt-${attemptNumber}-Scorecard.pdf`,
                            reportTitle: 'IELTS MOCK ATTEMPT SCORECARD',
                            subtitle: `${desc.title} · ${testDate}`,
                            referenceId: test.id ? String(test.id).slice(-8).toUpperCase() : `ATT-${attemptNumber}`,
                            generatedDate: testDate,
                            candidateName,
                            candidateEmailOrId: user.email || undefined,
                            examMode: desc.isFullMock ? 'Full 4-Skill Mock' : desc.title,
                            targetBand: user.progress?.targetBand,
                            overallBand: overallVal,
                            summaryText: desc.statusNote || `${desc.title} (${desc.skillSummaryParts.join(' · ')})`,
                            skills: [
                              { label: 'Listening', band: validateOptionalHalfBand(test.listeningBand), allowZero: false },
                              { label: 'Reading', band: validateOptionalHalfBand(test.readingBand), allowZero: false },
                              { label: 'Writing', band: validateOptionalHalfBand(test.writingBand) },
                              { label: 'Speaking', band: validateOptionalHalfBand(test.speakingBand) }
                            ]
                          });
                          onShowToast(`Attempt #${attemptNumber} PDF scorecard downloaded!`);
                        } catch (err) {
                          console.error('Attempt PDF export failed:', err);
                          onShowToast('Unable to generate PDF scorecard right now.');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-semibold transition inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/progress/history')}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-semibold transition whitespace-nowrap cursor-pointer"
                    >
                      View History
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
};
