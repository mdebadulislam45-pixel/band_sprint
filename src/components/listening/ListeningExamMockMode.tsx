import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useExamDialogFocusTrap } from '../../hooks/useExamDialogFocusTrap';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Headphones,
  HelpCircle,
  Lock,
  Play,
  Settings,
  Volume2,
  VolumeX,
  AlertTriangle,
  CheckCircle2,
  X
} from 'lucide-react';
import { audioService, AudioPlaybackState } from '../../services/audioService';
import { soundManager } from '../../utils/audioEffects';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';
import { CDIELTSListeningSheet } from '../cdielts/CDIELTSListeningSheet';
import type { ColorScheme, ZoomLevel } from '../cdielts/CDIELTSExamMode';
import {
  evaluateListeningExam,
  formatListeningClock,
  getListeningModeSets,
  isRestoredListeningSessionExpired,
  listeningTimingForSet,
  LISTENING_FINAL_CHECK_SECONDS,
  type ListeningExamEvaluationSummary,
  type ListeningModeTestSet
} from '../../utils/listeningModeContent';
import { MockSetCardsPicker } from '../common/MockSetCardsPicker';
import { loadLastLabSetId, saveLastLabSetId } from '../../utils/practiceLabDrafts';
import { resolveTrackDefaultSetId } from '../../utils/trackDefaultSet';
import { getCurrentUser, getUserScopedKey, recordExamAttempt } from '../../utils/userStorage';
import { remainingSecFromDeadline, resolveExamDeadline } from '../../utils/examIntegrity';
import { listeningAudioUrl, waitForListeningSectionReady } from '../../services/listeningAudioClient';
import { STUDIO_PREPARE_POLL_MS, STUDIO_PREPARE_TIMEOUT_MS } from '../../utils/audioStartPolicy';
import { isTransientVoiceLabel } from '../../utils/listeningCaptions';
import { replaceSetIdInUrl } from '../../router/useAppRouter';

interface ListeningExamMockModeProps {
  onShowToast: (msg: string) => void;
  onBack?: () => void;
  initialSetId?: string;
}

type PartAudioStatus = 'ready' | 'playing' | 'played';
type ExamStage = 'lobby' | 'active' | 'results';

const FINAL_CHECK_SECONDS = LISTENING_FINAL_CHECK_SECONDS; // Standard 2-minute check on computer IELTS (NO 10-minute transfer time)

interface ListeningMockSession {
  setId: string;
  activePart: 1 | 2 | 3 | 4;
  activeQuestionIdx: number;
  userAnswers: Record<number, string>;
  flaggedQuestions: number[];
  partAudioStatus: Record<1 | 2 | 3 | 4, PartAudioStatus>;
  isFinalCheckPhase: boolean;
  deadlineAt: number;
  finalCheckDeadlineAt: number | null;
  updatedAt: number;
}

const listeningSessionKey = () => getUserScopedKey('bandsprint_cd_listening_exam_session_v1');

function loadListeningMockSession(): ListeningMockSession | null {
  try {
    const raw = localStorage.getItem(listeningSessionKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ListeningMockSession;
    return parsed && typeof parsed.deadlineAt === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

function formatTimerClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export const ListeningExamMockMode: React.FC<ListeningExamMockModeProps> = ({
  onShowToast,
  onBack,
  initialSetId
}) => {
  const sets = useMemo(() => getListeningModeSets(), []);
  // A persisted in-progress session resumes exactly where it left off:
  // played parts stay played (no replay), deadline kept running.
  const [initialSession] = useState<ListeningMockSession | null>(() => {
    const session = loadListeningMockSession();
    return session && sets.some((set) => set.id === session.setId) ? session : null;
  });
  // A session that expired before re-entry must not auto-submit and
  // present a pre-existing COMPLETED 0/40 Band 1.0 (recording it)
  // before the candidate does anything. It waits in the lobby as an
  // explicit submit-or-discard choice instead.
  const [expiredSession, setExpiredSession] = useState<ListeningMockSession | null>(() =>
    initialSession && isRestoredListeningSessionExpired(initialSession, Date.now())
      ? initialSession
      : null
  );
  const [restoredSession] = useState<ListeningMockSession | null>(() =>
    initialSession && !isRestoredListeningSessionExpired(initialSession, Date.now())
      ? initialSession
      : null
  );
  const [selectedSetId, setSelectedSetId] = useState<string>(() =>
    restoredSession?.setId ??
    expiredSession?.setId ??
    // Track-correct default (Phase A2): never preselect the wrong module.
    resolveTrackDefaultSetId(sets, {
      initialSetId,
      savedSetId: loadLastLabSetId('listening_exam'),
      track: getCurrentUser()?.progress?.intendedFormat
    })
  );

  useEffect(() => {
    saveLastLabSetId('listening_exam', selectedSetId);
  }, [selectedSetId]);

  const activeSet: ListeningModeTestSet = useMemo(
    () => sets.find((s) => s.id === selectedSetId) || sets[0],
    [sets, selectedSetId]
  );

  const [stage, setStage] = useState<ExamStage>(restoredSession ? 'active' : 'lobby');
  const [activePart, setActivePart] = useState<1 | 2 | 3 | 4>(restoredSession?.activePart ?? 1);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState<number>(restoredSession?.activeQuestionIdx ?? 0);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>(restoredSession?.userAnswers ?? {});
  const [flaggedQuestions, setFlaggedQuestions] = useState<Set<number>>(new Set(restoredSession?.flaggedQuestions ?? []));

  const [partAudioStatus, setPartAudioStatus] = useState<Record<1 | 2 | 3 | 4, PartAudioStatus>>(() => {
    const restored = restoredSession?.partAudioStatus;
    if (!restored) return { 1: 'ready', 2: 'ready', 3: 'ready', 4: 'ready' };
    // A part interrupted mid-play is consumed: played, never replayed.
    const normalize = (status: PartAudioStatus): PartAudioStatus =>
      status === 'playing' ? 'played' : status;
    return {
      1: normalize(restored[1] ?? 'ready'),
      2: normalize(restored[2] ?? 'ready'),
      3: normalize(restored[3] ?? 'ready'),
      4: normalize(restored[4] ?? 'ready'),
    };
  });
  const [partAudioError, setPartAudioError] = useState<string | null>(null);
  // Immediate Loading… from the Play click + bounded start watchdog:
  // this surface previously had neither, so a silently-dead start
  // sat at 'Playing (Once Only)' / 00:00 with re-clicks disabled.
  const [isStartingAudio, setIsStartingAudio] = useState<boolean>(false);
  // Studio section still being prepared server-side: notice only,
  // never a retry-counted failure (reaudit 6.8 false timeout).
  const [isPreparingStudioAudio, setIsPreparingStudioAudio] = useState<boolean>(false);
  const [preparingProgress, setPreparingProgress] = useState<string>('');
  const playClickedAtRef = useRef<number>(0);
  const preparingCompensatedRef = useRef<boolean>(false);
  const startWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dialogueAudibleRef = useRef<boolean>(false);
  const retryCountRef = useRef<Record<number, number>>({});
  const [audioProgressState, setAudioProgressState] = useState<{ currentTime: number; duration: number }>({
    currentTime: 0,
    duration: 0
  });
  const [isFinalCheckPhase, setIsFinalCheckPhase] = useState<boolean>(restoredSession?.isFinalCheckPhase ?? false);
  const [finalCheckRemainingSec, setFinalCheckRemainingSec] = useState<number>(FINAL_CHECK_SECONDS);

  // Canonical clock (listeningTimingForSet): the same number the
  // mock card and full-mock blueprint show for this paper. Set 16
  // previously read 29:35 here vs 30:31 on the card because the two
  // playback models (baked-pause files vs dialogue+buffers) were
  // totalled separately; the canonical clock covers both.
  const examClockSecFor = (setId: string) => {
    const set = sets.find((candidate) => candidate.id === setId);
    return set ? listeningTimingForSet(set).examClockSeconds : 1680 + FINAL_CHECK_SECONDS;
  };
  const examDurationSec = examClockSecFor(selectedSetId);
  const deadlineRef = useRef<number>(
    restoredSession
      ? resolveExamDeadline({
          deadlineAt: restoredSession.deadlineAt,
          durationSec: examDurationSec,
          now: Date.now(),
        }).deadlineAt
      : Date.now() + examDurationSec * 1000
  );
  const finalCheckDeadlineRef = useRef<number | null>(
    restoredSession?.finalCheckDeadlineAt ?? null
  );
  const hasSubmittedRef = useRef<boolean>(false);
  const [timeRemainingSec, setTimeRemainingSec] = useState<number>(() =>
    remainingSecFromDeadline(deadlineRef.current, Date.now())
  );

  const [volume, setVolume] = useState<number>(0.9);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [colorScheme, setColorScheme] = useState<ColorScheme>('standard');
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>('100%');
  const [showOptionsMenu, setShowOptionsMenu] = useState<boolean>(false);
  const [showHelpModal, setShowHelpModal] = useState<boolean>(false);
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [showExitModal, setShowExitModal] = useState<boolean>(false);
  useExamDialogFocusTrap(Boolean(showHelpModal || showSubmitModal || showExitModal));
  const [evaluationResult, setEvaluationResult] = useState<ListeningExamEvaluationSummary | null>(null);
  const [scrollTrigger, setScrollTrigger] = useState<{ questionId: number; nonce: number } | null>(null);

  const playbackTokenRef = useRef<number>(0);
  const optionsRef = useRef<HTMLDivElement | null>(null);
  const { overlayClassName } = useFullScreenSection(true);

  const allQuestions = activeSet.allQuestions;
  const activePartSection = activeSet.sections[activePart];
  const currentQuestion = allQuestions[activeQuestionIdx] || allQuestions[0];
  const partStartIdx = (activePart - 1) * 10;
  const partEndIdx = Math.min(allQuestions.length - 1, partStartIdx + 9);
  // Suppress floating companion throughout entire exam room lifecycle
  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = true;
    window.dispatchEvent(new CustomEvent('barnaby-float-hide'));
    return () => {
      (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = false;
      window.dispatchEvent(new CustomEvent('barnaby-float-show'));
    };
  }, []);

  // Cleanup audio when unmounting
  useEffect(() => {
    return () => {
      playbackTokenRef.current += 1;
      if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
      audioService.stop();
    };
  }, []);

  // Voice telemetry tracking for honest voice labelling
  const [partVoiceLabels, setPartVoiceLabels] = useState<Record<number, string>>({
    1: 'Practice audio uses computer voices, not real exam recordings.',
    2: 'Practice audio uses computer voices, not real exam recordings.',
    3: 'Practice audio uses computer voices, not real exam recordings.',
    4: 'Practice audio uses computer voices, not real exam recordings.'
  });
  const [currentPlaybackVoiceLabel, setCurrentPlaybackVoiceLabel] = useState<string>('');
  const [headsetTestState, setHeadsetTestState] = useState<'idle' | 'playing' | 'done' | 'failed'>('idle');

  // Phase A4: instant local test tone (no network/TTS) with visible
  // confirmation, so the headset check can never fail silently.
  const playHeadsetTestTone = useCallback(() => {
    try {
      audioService.unlockAudio();
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) throw new Error('WebAudio unavailable');
      const ctx = new Ctx();
      void ctx.resume();
      const gain = ctx.createGain();
      gain.gain.value = Math.max(0.05, Math.min(0.5, volume * 0.4));
      gain.connect(ctx.destination);
      setHeadsetTestState('playing');
      [660, 880].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(gain);
        const start = ctx.currentTime + i * 0.45;
        osc.start(start);
        osc.stop(start + 0.4);
      });
      window.setTimeout(() => {
        setHeadsetTestState('done');
        void ctx.close().catch(() => {});
      }, 1000);
    } catch {
      setHeadsetTestState('failed');
    }
  }, [volume]);

  const partAudioStatusRef = useRef(partAudioStatus);
  partAudioStatusRef.current = partAudioStatus;

  // Subscribe to audioService for progress bar time/duration and confirmed voice telemetry
  useEffect(() => {
    const unsub = audioService.subscribe((s: AudioPlaybackState) => {
      setAudioProgressState({
        currentTime: s.currentTime || 0,
        // File estimate (intro + baked pauses + outro) until playback
        // actually advances: adopting streamed-duration refinements
        // during load made the progress total jump (+72s observed).
        duration:
          s.duration && (s.currentTime || 0) > 0.25
            ? s.duration
            : activePartSection.fileEstimatedDurationSec || 1
      });
      // Only this part's own playing stream may set its voice label;
      // other surfaces' labels must not be persisted onto the part.
      if (s.activeVoiceLabel && partAudioStatusRef.current[activePart] === 'playing') {
        setCurrentPlaybackVoiceLabel(s.activeVoiceLabel);
        if (!isTransientVoiceLabel(s.activeVoiceLabel)) {
          setPartVoiceLabels((prev) => ({
            ...prev,
            [activePart]: s.activeVoiceLabel!
          }));
        }
      }
    });
    return unsub;
  }, [activePart, activePartSection.fileEstimatedDurationSec]);

  const currentVoiceLabel =
    (partAudioStatus[activePart] === 'playing' && currentPlaybackVoiceLabel) ||
    partVoiceLabels[activePart] ||
    'Practice audio uses computer voices, not real exam recordings.';

  // Submit & score: records the attempt + activity exactly like
  // Reading (recordExamAttempt logs completion activity), once only.
  const submitExam = useCallback(() => {
    if (hasSubmittedRef.current) return;
    hasSubmittedRef.current = true;
    playbackTokenRef.current += 1;
    audioService.stop();
    const result = evaluateListeningExam(allQuestions, userAnswers);
    setEvaluationResult(result);
    setShowSubmitModal(false);
    setShowExitModal(false);
    setStage('results');
    try {
      localStorage.removeItem(listeningSessionKey());
    } catch {}
    try {
      recordExamAttempt({
        id: `listening_${deadlineRef.current}`,
        examType: 'listening_only',
        overallBand: null,
        listeningBand: result.bandScore,
        readingBand: null,
        writingBand: null,
        speakingBand: null,
        wordCount: 0,
        submissionType: 'manual',
        correctCount: result.correctCount,
        totalQuestions: result.totalQuestions,
        elapsedSeconds: Math.max(
          0,
          examDurationSec - remainingSecFromDeadline(deadlineRef.current, Date.now())
        ),
        completedSkills: {
          listening: true,
          reading: false,
          writing: false,
          speaking: false,
        },
      });
    } catch {
      // Storage failure must not block showing results.
    }
    soundManager.playBeep(660, 0.15);
  }, [allQuestions, userAnswers, examDurationSec]);


  // Explicit choice for a session that expired before re-entry:
  // submit it now (only on the candidate's click) or discard it.
  // It is never auto-submitted into a pre-existing result.
  const discardExpiredSession = useCallback(() => {
    setExpiredSession(null);
    try {
      localStorage.removeItem(listeningSessionKey());
    } catch {}
    onShowToast('Expired attempt discarded. Start a fresh CD Exam Mock Test when ready.');
  }, [onShowToast]);

  const submitExpiredSession = useCallback(() => {
    if (!expiredSession || hasSubmittedRef.current) return;
    hasSubmittedRef.current = true;
    const expiredSet =
      sets.find((set) => set.id === expiredSession.setId) || activeSet;
    const result = evaluateListeningExam(
      expiredSet.allQuestions,
      expiredSession.userAnswers || {}
    );
    setSelectedSetId(expiredSet.id);
    setUserAnswers(expiredSession.userAnswers || {});
    setEvaluationResult(result);
    setExpiredSession(null);
    setStage('results');
    try {
      localStorage.removeItem(listeningSessionKey());
    } catch {}
    try {
      recordExamAttempt({
        id: `listening_${expiredSession.deadlineAt}`,
        examType: 'listening_only',
        overallBand: null,
        listeningBand: result.bandScore,
        readingBand: null,
        writingBand: null,
        speakingBand: null,
        wordCount: 0,
        submissionType: 'manual',
        correctCount: result.correctCount,
        totalQuestions: result.totalQuestions,
        elapsedSeconds: examClockSecFor(expiredSet.id),
        completedSkills: {
          listening: true,
          reading: false,
          writing: false,
          speaking: false,
        },
      });
    } catch {}
  }, [expiredSession, sets, activeSet]);

  // Persist the live session (answers, played parts, absolute
  // deadline) so refresh/exit resumes without pausing or replaying.
  useEffect(() => {
    if (stage !== 'active' || hasSubmittedRef.current) return;
    try {
      const session: ListeningMockSession = {
        setId: selectedSetId,
        activePart,
        activeQuestionIdx,
        userAnswers,
        flaggedQuestions: Array.from(flaggedQuestions),
        partAudioStatus,
        isFinalCheckPhase,
        deadlineAt: deadlineRef.current,
        finalCheckDeadlineAt: finalCheckDeadlineRef.current,
        updatedAt: Date.now(),
      };
      localStorage.setItem(listeningSessionKey(), JSON.stringify(session));
    } catch {}
  }, [
    stage,
    selectedSetId,
    activePart,
    activeQuestionIdx,
    userAnswers,
    flaggedQuestions,
    partAudioStatus,
    isFinalCheckPhase,
    timeRemainingSec,
  ]);

  // Absolute-deadline countdown (NO 10-minute transfer time). Expiry
  // locks and auto-submits; backgrounding/refresh never pauses it.
  useEffect(() => {
    if (stage !== 'active') return;
    const tick = () => {
      const remaining = remainingSecFromDeadline(deadlineRef.current, Date.now());
      setTimeRemainingSec(remaining);
      if (isFinalCheckPhase && finalCheckDeadlineRef.current) {
        const checkRemaining = remainingSecFromDeadline(
          finalCheckDeadlineRef.current,
          Date.now()
        );
        setFinalCheckRemainingSec(checkRemaining);
        if (checkRemaining <= 0) {
          submitExam();
          return;
        }
      }
      if (remaining <= 0) submitExam();
    };
    tick();
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
  }, [stage, isFinalCheckPhase, submitExam]);

  // Close Display Options popover on outside click
  useEffect(() => {
    if (!showOptionsMenu) return;
    const onOutside = (e: MouseEvent) => {
      if (optionsRef.current && !optionsRef.current.contains(e.target as Node)) {
        setShowOptionsMenu(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [showOptionsMenu]);

  const handleStartExam = () => {
    playbackTokenRef.current += 1;
    audioService.stop();
    audioService.unlockAudio();
    audioService.setPlaybackRate(1.0, false);
    setActivePart(1);
    setActiveQuestionIdx(0);
    setUserAnswers({});
    setFlaggedQuestions(new Set());
    setPartAudioStatus({ 1: 'ready', 2: 'ready', 3: 'ready', 4: 'ready' });
    setPartAudioError(null);
    setIsFinalCheckPhase(false);
    setFinalCheckRemainingSec(FINAL_CHECK_SECONDS);
    hasSubmittedRef.current = false;
    setExpiredSession(null);
    try {
      localStorage.removeItem(listeningSessionKey());
    } catch {}
    deadlineRef.current = Date.now() + examClockSecFor(activeSet.id) * 1000;
    finalCheckDeadlineRef.current = null;
    setTimeRemainingSec(examClockSecFor(activeSet.id));
    setEvaluationResult(null);
    setStage('active');
    onShowToast('CD Exam Mock Test started. Press Play in the audio bar when ready for Part 1.');
  };

  // Single Play Trigger — audio plays strictly ONCE per section (no pause, no replay, no scrub)
  const handleSinglePlayPart = () => {
    const currentStatus = partAudioStatus[activePart];
    if (currentStatus !== 'ready') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPartAudioError('You are offline. Exam audio needs a connection or a downloaded offline pack — the clock is running, reconnect to play.');
      return;
    }

    const token = ++playbackTokenRef.current;
    setPartAudioError(null);
    setIsStartingAudio(true);
    setIsPreparingStudioAudio(false);
    playClickedAtRef.current = Date.now();
    preparingCompensatedRef.current = false;
    dialogueAudibleRef.current = false;
    setCurrentPlaybackVoiceLabel('');
    audioService.unlockAudio();
    audioService.setPlaybackRate(1.0, false);
    audioService.setVolume(isMuted ? 0 : volume);

    const lines = activePartSection.dialogueLines;
    if (!lines || lines.length === 0) {
      setPartAudioError(`Audio script for Part ${activePart} is unavailable.`);
      return;
    }

    setPartAudioStatus((prev) => ({ ...prev, [activePart]: 'playing' }));

    // Start watchdog (reaudit 6.8): slow studio serving is not a
    // failure. At ~10s we only show "Preparing studio audio…" (a
    // cache-miss section is synthesized server-side before the first
    // byte; the old 12s bound stopped it, counted a retry, and could
    // lock the part). Stop+retry only after the generation-covering
    // bound; fallback only on a true audioService error, labelled.
    const armExamStartWatchdog = (waitedMs: number) => {
      if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
      startWatchdogRef.current = setTimeout(() => {
        if (playbackTokenRef.current !== token) return;
        const svc = audioService.getState();
        if (dialogueAudibleRef.current || svc.currentTime > 0.25) {
          setIsStartingAudio(false);
          setIsPreparingStudioAudio(false);
          return;
        }
        if (waitedMs === 0) {
          setIsPreparingStudioAudio(true);
          armExamStartWatchdog(10000);
          return;
        }
        playbackTokenRef.current += 1;
        audioService.stop();
        setIsStartingAudio(false);
        setIsPreparingStudioAudio(false);
        retryCountRef.current[activePart] = (retryCountRef.current[activePart] || 0) + 1;
        if (retryCountRef.current[activePart] > 2) {
          setPartAudioStatus((prev) => ({ ...prev, [activePart]: 'played' }));
          setPartAudioError('Audio failed after 2 retries. This part is now locked, as in the real exam.');
        } else {
          setPartAudioStatus((prev) => ({ ...prev, [activePart]: 'ready' }));
          setPartAudioError(
            'Audio did not start. Check your connection and headset volume, then press Retry Stream.'
          );
        }
      }, waitedMs === 0 ? 10000 : 120000);
    };
    armExamStartWatchdog(0);

    // Pre-generated mastered section MP3 first; live dialogue only as fallback.
    let fellBack = false;
    const playLiveDialogue = () => { if (fellBack) return; fellBack = true;
    setIsPreparingStudioAudio(false);
    setCurrentPlaybackVoiceLabel(
      'Studio recording unavailable — fallback exam voices (not the studio recording).'
    );
    onShowToast('Studio recording unavailable — playing labelled fallback exam voices.');
    void audioService.playDialogueSequentially(lines, {
      examId: activeSet.id,
      recordingId: `${activeSet.id}-part-${activePart}-mock`,
      rate: 1.0,
      requireAllLinesComplete: true,
      onStart: () => {
        if (playbackTokenRef.current !== token) return;
        dialogueAudibleRef.current = true;
        setIsStartingAudio(false);
        setIsPreparingStudioAudio(false);
      },
      onComplete: () => {
        if (playbackTokenRef.current !== token) return;
        setPartAudioStatus((prev) => ({ ...prev, [activePart]: 'played' }));
        if (activePart === 4) {
          setIsFinalCheckPhase(true);
          finalCheckDeadlineRef.current = Date.now() + FINAL_CHECK_SECONDS * 1000;
          setFinalCheckRemainingSec(FINAL_CHECK_SECONDS);
          onShowToast('Part 4 audio completed. You have 2 minutes to check your answers (no 10-minute transfer time).');
        } else {
          onShowToast(`Part ${activePart} audio completed. Proceed to Part ${activePart + 1} in order.`);
        }
      },
      onError: (err) => {
        if (playbackTokenRef.current !== token) return;
        setIsStartingAudio(false);
        const msg = err instanceof Error ? err.message : 'Audio playback error occurred.';
        setPartAudioError(msg);
        // Reset only back to ready if playback failed before completing so the candidate isn't stuck with zero audio
        retryCountRef.current[activePart] = (retryCountRef.current[activePart] || 0) + 1;
        setPartAudioStatus((prev) => ({
          ...prev,
          [activePart]: prev[activePart] === 'played' || retryCountRef.current[activePart] > 2 ? 'played' : 'ready'
        }));
        if (retryCountRef.current[activePart] > 2) setPartAudioError('Audio failed after 2 retries. This part is now locked, as in the real exam.');
      }
    });
    };
    // Strict CD mode, same file-first rule (audit 6.6): poll for the
    // pre-generated recording with Preparing progress and auto-start
    // it once ready (element primed by unlockAudio at tap); labelled
    // fallback only after the generous bound. Once-only unchanged:
    // status stays 'playing' throughout, no pause/replay appears.
    void (async () => {
      const outcome = await waitForListeningSectionReady(activeSet.id, activePart, {
        timeoutMs: STUDIO_PREPARE_TIMEOUT_MS,
        pollMs: STUDIO_PREPARE_POLL_MS,
        isCancelled: () => playbackTokenRef.current !== token,
        onReadyQuality: (degraded) => {
          if (degraded && playbackTokenRef.current === token) {
            onShowToast('Playing labelled degraded fallback audio for this part — not studio quality. It auto-upgrades when studio voices recover.');
          }
        },
        onProgress: ({ cachedSegments, segmentCount }) => {
          if (playbackTokenRef.current !== token) return;
          setIsPreparingStudioAudio(true);
          setPreparingProgress(segmentCount > 0
            ? ` — ${Math.min(cachedSegments, segmentCount)}/${segmentCount} parts ready`
            : '');
        },
      });
      if (playbackTokenRef.current !== token) return;
      if (outcome !== 'ready') { playLiveDialogue(); return; }
      setIsPreparingStudioAudio(false);
      setPreparingProgress('');
      void audioService.playAuthorizedAudioUrl(listeningAudioUrl(activeSet.id, activePart), {
        onEnd: () => {
          if (playbackTokenRef.current !== token) return;
          setPartAudioStatus((prev) => ({ ...prev, [activePart]: 'played' }));
          if (activePart === 4) { setIsFinalCheckPhase(true); finalCheckDeadlineRef.current = Date.now() + FINAL_CHECK_SECONDS * 1000; setFinalCheckRemainingSec(FINAL_CHECK_SECONDS); }
          onShowToast(`Part ${activePart} audio completed.`);
        },
        onError: () => { if (playbackTokenRef.current === token) playLiveDialogue(); }
      });
    })();
  };

  // Advance strictly in order to the next Part (1 -> 2 -> 3 -> 4). Never backward or out of order.
  const handleProceedToNextPart = () => {
    if (partAudioStatus[activePart] !== 'played') return;
    if (activePart < 4) {
      const nextPart = (activePart + 1) as 1 | 2 | 3 | 4;
      setActivePart(nextPart);
      const nextStartIdx = (nextPart - 1) * 10;
      setActiveQuestionIdx(nextStartIdx);
      setPartAudioError(null);
      setAudioProgressState({ currentTime: 0, duration: activeSet.sections[nextPart].fileEstimatedDurationSec });
      const firstQ = allQuestions[nextStartIdx];
      if (firstQ) {
        setScrollTrigger({ questionId: firstQ.id, nonce: Date.now() });
      }
      soundManager.playBeep(540, 0.03);
    }
  };

  // Strictly sequential forward question advancement inside current Part (NO backward / random jumps)
  const handleNextQuestionInOrder = () => {
    if (activeQuestionIdx >= partEndIdx) return;
    const nextIdx = activeQuestionIdx + 1;
    const nextQ = allQuestions[nextIdx];
    setActiveQuestionIdx(nextIdx);
    if (nextQ) {
      setScrollTrigger({ questionId: nextQ.id, nonce: Date.now() });
    }
    soundManager.playBeep(520, 0.02);
  };

  // Advancing counter proves the start worked.
  useEffect(() => {
    if (audioProgressState.currentTime <= 0.25) return;
    setIsStartingAudio(false);
    setIsPreparingStudioAudio(false);
    // Preparation wait beyond a normal start must not eat the exam
    // clock: extend the deadline once by the excess wait.
    if (!preparingCompensatedRef.current && playClickedAtRef.current > 0) {
      preparingCompensatedRef.current = true;
      const excessMs = Date.now() - playClickedAtRef.current - 10000;
      if (excessMs > 0) deadlineRef.current += excessMs;
    }
  }, [audioProgressState.currentTime]);

  const progressPercentage = useMemo(() => {
    if (partAudioStatus[activePart] === 'played') return 100;
    if (partAudioStatus[activePart] === 'ready') return 0;
    const dur = audioProgressState.duration || activePartSection.fileEstimatedDurationSec || 1;
    return Math.min(100, Math.max(0, (audioProgressState.currentTime / dur) * 100));
  }, [activePart, partAudioStatus, audioProgressState, activePartSection.fileEstimatedDurationSec]);

  const themeSurface = useMemo(() => {
    switch (colorScheme) {
      case 'black-on-yellow':
        return {
          shell: 'bg-[#FFF100] text-black',
          header: 'bg-[#FFE600] text-black border-black',
          bar: 'bg-[#FFEE33] text-black border-black',
          footer: 'bg-[#FFE600] text-black border-black',
          card: 'bg-[#FFF777] text-black border-black'
        };
      case 'yellow-on-black':
        return {
          shell: 'bg-black text-[#FFF100]',
          header: 'bg-[#111111] text-[#FFF100] border-[#FFF100]',
          bar: 'bg-[#181818] text-[#FFF100] border-[#FFF100]',
          footer: 'bg-[#111111] text-[#FFF100] border-[#FFF100]',
          card: 'bg-[#0D0D0D] text-[#FFF100] border-[#FFF100]'
        };
      case 'white-on-black':
        return {
          shell: 'bg-black text-white',
          header: 'bg-[#111111] text-white border-white',
          bar: 'bg-[#181818] text-white border-white',
          footer: 'bg-[#111111] text-white border-white',
          card: 'bg-[#111111] text-white border-white'
        };
      case 'standard':
      default:
        return {
          shell: 'bg-[#EAEEF2] text-[#111827]',
          header: 'bg-white text-[#111827] border-[#CBD5E1]',
          bar: 'bg-[#F1F5F9] text-[#1E293B] border-[#CBD5E1]',
          footer: 'bg-[#F8FAFC] text-[#111827] border-[#CBD5E1]',
          card: 'bg-white text-[#111827] border-[#CBD5E1]'
        };
    }
  }, [colorScheme]);

  // ==================== SCREEN 1: PRE-TEST MOCK EXAM LOBBY ====================
  if (stage === 'lobby') {
    return (
      <div
        data-testid="cd-exam-mock-lobby"
        className={`${overlayClassName} bg-[#EAEEF2] text-[#111827] overflow-y-auto p-4 sm:p-8 flex flex-col items-center font-sans`}
      >
        <div className="max-w-2xl w-full my-auto bg-white border border-[#CBD5E1] shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <div className="space-y-1">
              <span
                data-testid="listening-mode-badge"
                className="inline-block px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-[#0F172A] text-white"
              >
                CD Exam Mock Test
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-[#111827] tracking-tight">
                IELTS on Computer · Listening Simulation
              </h1>
            </div>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-11 px-3 py-1.5 text-xs font-semibold border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#334155] cursor-pointer"
              >
                Back
              </button>
            )}
          </div>


          {expiredSession && (
            <div
              role="alert"
              data-testid="cd-listening-expired-session"
              className="border border-amber-500 bg-amber-50 p-4 space-y-3 text-xs text-amber-950 leading-relaxed"
            >
              <div className="font-bold uppercase tracking-wide">
                Previous attempt expired
              </div>
              <p>
                An earlier CD Listening attempt
                {sets.find((set) => set.id === expiredSession.setId)
                  ? ` (${sets.find((set) => set.id === expiredSession.setId)!.title})`
                  : ''}{' '}
                ran out of time before you came back. It has{' '}
                <strong>not</strong> been submitted or scored. Submit it
                now to see its result, or discard it and start fresh.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="cd-listening-submit-expired-btn"
                  onClick={submitExpiredSession}
                  className="min-h-11 px-4 py-2 bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs font-bold cursor-pointer"
                >
                  Submit expired attempt
                </button>
                <button
                  type="button"
                  data-testid="cd-listening-discard-expired-btn"
                  onClick={discardExpiredSession}
                  className="min-h-11 px-4 py-2 border border-[#94A3B8] bg-white hover:bg-[#F1F5F9] text-[#1E293B] text-xs font-bold cursor-pointer"
                >
                  Discard and start fresh
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wide text-[#475569]">
              Select Listening Exam Paper
            </div>
            <MockSetCardsPicker
              variant="exam"
              testIdPrefix="cd-mock-set-card"
              selectedId={selectedSetId}
              onSelect={(nextSetId) => {
                setSelectedSetId(nextSetId);
                replaceSetIdInUrl(nextSetId);
              }}
              items={sets.map((s) => ({
                id: s.id,
                title: s.title,
                format: s.format,
                questionCount: 40,
              }))}
            />
          </div>

          <div className="bg-[#F8FAFC] border border-[#CBD5E1] p-4 space-y-2 text-xs text-[#334155] leading-relaxed">
            <div className="font-bold text-[#0F172A] uppercase tracking-wide">
              CD Exam Mock Test Conditions
            </div>
            <ul className="list-disc pl-4 space-y-1">
              <li>One audio player with a single Play button. Each section plays <strong>once only</strong> — no replay, no pause-and-resume, and no scrubbing.</li>
              <li>Parts 1–4 and all 40 questions proceed <strong>strictly in order</strong>. Jumping to other parts or questions out of order is disabled.</li>
              <li>Type or select your answers directly on the worksheet while listening.</li>
              <li>No transcript button and no live captions are available.</li>
              <li>Includes a 2-minute check at the end of Part 4. There is <strong>no 10-minute transfer time</strong> on computer IELTS.</li>
              <li>
                Exam clock for this paper: about{' '}
                <strong>{formatListeningClock(listeningTimingForSet(activeSet).examClockSeconds)}</strong>{' '}
                — section audio about {formatListeningClock(listeningTimingForSet(activeSet).audioSeconds)}{' '}
                (reading/check pauses included) plus the final 2-minute check, with buffer so the
                clock always covers the audio. This is the same clock shown on the mock card;
                each part's audio length is shorter than the full exam clock.
              </li>
              <li>BandSprint audio only in this strict exam — attaching your own recording is available in Practice, never here.</li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                data-testid="headset-test-btn"
                onClick={playHeadsetTestTone}
                className="min-h-11 px-4 py-2.5 border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#1E293B] text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Headphones className="w-4 h-4 text-[#0066CC]" />
                <span>Test Headset Sound</span>
              </button>
              {headsetTestState === 'playing' && (
                <span data-testid="headset-test-status" className="text-[11px] font-semibold text-[#334155]">
                  Playing test sound…
                </span>
              )}
              {headsetTestState === 'done' && (
                <span data-testid="headset-test-status" className="text-[11px] font-semibold text-[#166534]">
                  Test sound played. No sound? Check your headset is plugged in, your device volume is up, and this tab is not muted.
                </span>
              )}
              {headsetTestState === 'failed' && (
                <span data-testid="headset-test-status" className="text-[11px] font-semibold text-[#B91C1C]">
                  Could not play the test sound. Check your headset, device volume, and that this tab is not muted, then try again.
                </span>
              )}
              {currentPlaybackVoiceLabel && (
                <span
                  data-testid="listening-headset-voice-label"
                  className="text-[11px] font-mono px-2 py-1 rounded border border-[#CBD5E1] bg-slate-100 text-[#1E293B]"
                >
                  {currentPlaybackVoiceLabel}
                </span>
              )}
            </div>

            <button
              type="button"
              data-testid="begin-cd-exam-mock-btn"
              onClick={handleStartExam}
              className="min-h-11 px-6 py-2.5 bg-[#0066CC] hover:bg-[#0052A3] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start CD Exam Mock Test</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== SCREEN 3: MOCK TEST RESULTS ====================
  if (stage === 'results' && evaluationResult) {
    return (
      <div
        data-testid="cd-exam-mock-results"
        className={`${overlayClassName} bg-[#EAEEF2] text-[#111827] overflow-y-auto p-4 sm:p-8 font-sans`}
      >
        <div className="max-w-3xl mx-auto bg-white border border-[#CBD5E1] shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <div className="space-y-1">
              <span
                data-testid="listening-mode-badge"
                className="inline-block px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-[#0F172A] text-white"
              >
                CD Exam Mock Test · Completed
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-[#111827]">
                {activeSet.title}
              </h1>
            </div>
            <CheckCircle2 className="w-8 h-8 text-[#0066CC]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-5 border border-[#CBD5E1] bg-[#F8FAFC]">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
                Estimated Listening Band
              </div>
              <div className="text-4xl font-bold text-[#0F172A] tabular-nums mt-1">
                Band {evaluationResult.bandScore.toFixed(1)}
              </div>
            </div>
            <div className="p-5 border border-[#CBD5E1] bg-[#F8FAFC]">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
                Raw Score
              </div>
              <div className="text-4xl font-bold text-[#0F172A] tabular-nums mt-1">
                {evaluationResult.correctCount} / {evaluationResult.totalQuestions}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {([1, 2, 3, 4] as const).map((p) => {
              const stat = evaluationResult.perPart[p];
              return (
                <div key={p} className="p-3.5 border border-[#CBD5E1] bg-white">
                  <div className="text-xs font-bold text-[#475569]">Part {p}</div>
                  <div className="text-lg font-bold text-[#111827] tabular-nums mt-0.5">
                    {stat.correct}/{stat.total}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-[#E2E8F0] pt-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStage('lobby')}
              className="min-h-11 px-4 py-2 border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#1E293B] text-xs font-bold cursor-pointer"
            >
              Take Another CD Exam Mock Test
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-11 px-5 py-2 bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs font-bold cursor-pointer"
              >
                Return to Practice
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==================== SCREEN 2: ACTIVE CD EXAM MOCK TEST WORKSTATION ====================
  const answeredCount = allQuestions.filter((q) => Boolean(userAnswers[q.id]?.trim())).length;
  const partQuestions = activePartSection.questions;
  const currentPartStatus = partAudioStatus[activePart];

  return (
    <div
      data-testid="cd-exam-mock-active"
      className={`${overlayClassName} flex flex-col overflow-hidden font-sans select-none ${themeSurface.shell}`}
    >
      {/* 1. TOP WORKSTATION HEADER WITH MODE LABEL & TIMER AT THE TOP */}
      <header className={`flex min-h-12 w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b px-2.5 py-1 shrink-0 sm:px-5 ${themeSurface.header}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setShowExitModal(true)}
            className="min-h-11 px-2.5 py-1 text-xs font-medium rounded border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9] cursor-pointer flex items-center gap-1 shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>

          <span
            data-testid="listening-mode-badge"
            className="hidden px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-[#0F172A] text-white rounded-[2px] shrink-0 min-[520px]:inline"
          >
            CD Exam Mock Test
          </span>

          <span className="hidden lg:inline text-xs font-semibold truncate opacity-80">
            {activeSet.title}
          </span>
        </div>

        {/* Center: Timer at the top */}
        <div
          data-testid="mock-exam-timer"
          className={`flex items-center gap-2 px-3 py-1 rounded border text-xs sm:text-sm font-bold tabular-nums shrink-0 ${
            timeRemainingSec <= 120
              ? 'bg-rose-50 text-rose-700 border-rose-400'
              : 'bg-[#F8FAFC] text-[#0F172A] border-[#CBD5E1]'
          }`}
        >
          <Clock className="w-3.5 h-3.5 opacity-75" />
          <span>{formatTimerClock(timeRemainingSec)}</span>
        </div>

        {/* Right: Volume + Help + Display Options (NO practice aids!) + Finish */}
        <div className="relative flex min-w-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 px-1.5 py-1 rounded border border-[#CBD5E1] bg-[#F8FAFC] text-[#111827] sm:gap-1.5 sm:px-2.5">
            <button
              type="button"
              onClick={() => {
                const nextMuted = !isMuted;
                setIsMuted(nextMuted);
                audioService.setVolume(nextMuted ? 0 : volume);
              }}
              aria-label="Toggle headset mute"
              className="min-h-11 cursor-pointer"
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-600" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                setVolume(val);
                setIsMuted(val === 0);
                audioService.setVolume(val);
              }}
              aria-label="Headset Volume"
              className="min-h-11 w-12 min-[420px]:w-16 accent-[#0066CC] cursor-pointer h-1.5"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            className="min-h-11 hidden sm:inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9] cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Help</span>
          </button>

          {/* Display Options (Contrast & Size ONLY — strictly zero transcripts/captions/practice aids) */}
          <div className="relative" ref={optionsRef}>
            <button
              type="button"
              onClick={() => setShowOptionsMenu((v) => !v)}
              className="min-h-11 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9] cursor-pointer"
              aria-expanded={showOptionsMenu}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Display</span>
            </button>

            {showOptionsMenu && (
              <div className="absolute right-0 mt-1.5 w-64 max-w-[calc(100vw-1.25rem)] max-h-[80dvh] overflow-y-auto bg-white text-[#111827] border border-[#CBD5E1] rounded shadow-xl p-3.5 space-y-3 z-50 text-xs">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-1.5">
                  <span className="font-bold">Display Settings</span>
                  <button type="button" onClick={() => setShowOptionsMenu(false)} className="min-h-11 p-0.5 cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-[#475569]">Text Size</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['100%', '125%', '150%'] as ZoomLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setZoomLevel(lvl)}
                        className={`min-h-11 py-1 rounded border text-xs font-medium cursor-pointer ${
                          zoomLevel === lvl
                            ? 'bg-[#0066CC] text-white border-[#0066CC]'
                            : 'bg-white text-[#334155] border-[#CBD5E1]'
                        }`}
                      >
                        {lvl === '100%' ? 'Std' : lvl === '125%' ? 'Large' : 'XL'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <label htmlFor="mock-contrast-select" className="block font-semibold text-[#475569]">
                    Contrast
                  </label>
                  <select
                    id="mock-contrast-select"
                    value={colorScheme}
                    onChange={(e) => setColorScheme(e.target.value as ColorScheme)}
                    className="min-h-11 w-full min-w-0 max-w-full px-2 py-1.5 border border-[#CBD5E1] rounded bg-white text-[#111827] text-base sm:text-xs"
                  >
                    <option value="standard">Black on white (Standard)</option>
                    <option value="black-on-yellow">Black on yellow</option>
                    <option value="yellow-on-black">Yellow on black</option>
                    <option value="white-on-black">White on black</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="mock-finish-test-btn"
            onClick={() => setShowSubmitModal(true)}
            className="min-h-11 px-2.5 py-1 bg-[#1E293B] hover:bg-[#0F172A] text-white font-semibold text-xs rounded cursor-pointer whitespace-nowrap sm:px-3.5"
          >
            Finish Test
          </button>
        </div>
      </header>

      {/* 2. ONE AUDIO PLAYER WITH SINGLE PLAY BUTTON + PROGRESS BAR UNDER PLAYER (NO REPLAY / NO PAUSE / NO SCRUB) */}
      <div
        data-testid="mock-single-audio-player"
        className={`w-full px-3 sm:px-5 py-2.5 border-b shrink-0 ${themeSurface.bar}`}
      >
        <div className="max-w-[920px] mx-auto space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs flex-wrap">
              <span className="font-bold">
                Part {activePart} of 4
              </span>
              <span aria-hidden="true">·</span>
              <span className="opacity-80 tabular-nums">
                Questions {partStartIdx + 1}–{partEndIdx + 1}
              </span>
              <span aria-hidden="true">·</span>
              <span
                data-testid="listening-voice-label"
                className="text-[11px] font-mono px-2 py-0.5 rounded border border-[#CBD5E1] dark:border-slate-700 bg-black/5 dark:bg-white/5 opacity-90"
              >
                {currentVoiceLabel}
              </span>
            </div>

            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-3">
              {/* SINGLE PLAY BUTTON: Enabled ONLY while 'ready'. Once clicked, plays once with NO pause, NO replay, NO scrub */}
              <button
                type="button"
                data-testid="mock-single-play-btn"
                onClick={handleSinglePlayPart}
                disabled={currentPartStatus !== 'ready'}
                className={`min-h-11 min-w-0 flex-1 justify-center px-3 py-1.5 rounded text-xs font-bold flex items-center gap-1.5 transition sm:flex-none sm:px-3.5 ${
                  currentPartStatus === 'ready'
                    ? 'bg-[#0066CC] hover:bg-[#0052A3] text-white cursor-pointer'
                    : 'bg-[#CBD5E1] text-[#475569] cursor-not-allowed'
                }`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {currentPartStatus === 'ready'
                    ? `Play Part ${activePart} Audio`
                    : currentPartStatus === 'playing'
                    ? isStartingAudio
                      ? isPreparingStudioAudio ? `Preparing Part ${activePart} Studio Audio…` : `Loading Part ${activePart} Audio…`
                      : `Playing Part ${activePart} (Once Only)`
                    : `Part ${activePart} Audio Played`}
                </span>
              </button>

              {isFinalCheckPhase && (
                <span className="w-full text-center text-xs font-bold text-amber-800 bg-amber-100 px-2.5 py-1 rounded border border-amber-300 tabular-nums sm:w-auto">
                  Final Answer Check: {formatTimerClock(finalCheckRemainingSec)}
                </span>
              )}
            </div>
          </div>

          {/* Non-interactive visual progress bar directly under the audio player */}
          <div
            role="progressbar"
            aria-label={`Part ${activePart} audio playback progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progressPercentage)}
            className="w-full h-2 bg-[#CBD5E1] rounded-full overflow-hidden"
          >
            <div
              className="h-full bg-[#0066CC] transition-all duration-300"
              style={{ width: `${progressPercentage}%` }}
            />
          </div>

          <div
            data-testid="mock-audio-status"
            className="flex items-center justify-between text-[11px] font-mono tabular-nums opacity-80"
          >
            <span className="inline-block min-w-[10.5rem]">
              {formatTimerClock(
                currentPartStatus === 'ready' ? 0 : audioProgressState.currentTime
              )}{' '}
              / ≈{formatTimerClock(activePartSection.fileEstimatedDurationSec)} part audio
            </span>
            <span>
              {partAudioError
                ? 'Audio failed to start'
                : currentPartStatus === 'ready'
                  ? 'Ready to play'
                  : currentPartStatus === 'playing'
                    ? isPreparingStudioAudio
                      ? `Preparing studio audio${preparingProgress} — first play can take a while…`
                      : isStartingAudio
                        ? 'Loading audio…'
                        : 'Playing'
                    : 'Played'}
            </span>
          </div>

          {partAudioError && (
            <div className="px-3 py-1.5 rounded border border-amber-500 bg-amber-50 text-amber-950 text-xs flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>{partAudioError}</span>
              </span>
              {currentPartStatus === 'ready' && (
                <button
                  type="button"
                  onClick={handleSinglePlayPart}
                  className="min-h-11 px-2.5 py-0.5 rounded bg-[#1E293B] text-white font-semibold text-[11px] cursor-pointer"
                >
                  Retry Stream
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 3. OFFICIAL QUESTION SHEET VIEWPORT (TYPED DIRECTLY WHILE LISTENING, IN ORDER, ZERO PRACTICE AIDS) */}
      <main className="flex-1 w-full overflow-y-auto min-h-0">
        <CDIELTSListeningSheet
          listeningSection={activePart}
          allListeningQuestions={allQuestions}
          userAnswers={userAnswers}
          flaggedQuestions={flaggedQuestions}
          activeQuestionId={currentQuestion?.id ?? 1}
          isLocked={false}
          colorScheme={colorScheme}
          zoomLevel={zoomLevel}
          onAnswerChange={(qId, value) => {
            setUserAnswers((prev) => ({ ...prev, [qId]: value }));
            soundManager.playBeep(540, 0.02);
          }}
          onToggleFlag={(qId) => {
            setFlaggedQuestions((prev) => {
              const next = new Set(prev);
              if (next.has(qId)) next.delete(qId);
              else next.add(qId);
              return next;
            });
          }}
          onFocusQuestion={(_qId, globalIdx) => {
            // Restrict navigation state updates strictly to forward/current order inside active Part
            if (globalIdx >= partStartIdx && globalIdx <= partEndIdx && globalIdx >= activeQuestionIdx) {
              setActiveQuestionIdx(globalIdx);
            }
          }}
          onSwitchPart={() => {
            // Disabled in CD Exam Mock Test: Parts strictly follow 1 -> 2 -> 3 -> 4 in order
          }}
          renderHighlightedText={(text) => text}
          scrollTrigger={scrollTrigger}
        />
      </main>

      {/* 4. BOTTOM SECTION TABS (PARTS 1-4 IN ORDER) & ORDERED QUESTION STATUS */}
      <footer className={`w-full border-t px-2.5 sm:px-5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shrink-0 ${themeSurface.footer}`}>
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
          {/* Parts 1-4 Tabs (Strictly locked to current active Part — no jumping out of order) */}
          <div className="flex items-center gap-2 overflow-x-auto py-0.5 flex-1 min-w-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {([1, 2, 3, 4] as const).map((partNum) => {
              const isCurrentPart = activePart === partNum;
              const isCompletedPart = partNum < activePart;
              return (
                <div key={partNum} className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid={`mock-part-tab-${partNum}`}
                    disabled={!isCurrentPart}
                    aria-current={isCurrentPart ? 'step' : undefined}
                    title={
                      isCurrentPart
                        ? `Current Section: Part ${partNum}`
                        : 'Parts must be completed in order (1 → 4)'
                    }
                    className={`min-h-11 shrink-0 px-2.5 py-1 text-xs font-bold rounded border flex items-center gap-1 whitespace-nowrap ${
                      isCurrentPart
                        ? 'bg-[#1E293B] text-white border-[#1E293B]'
                        : isCompletedPart
                        ? 'bg-[#E2E8F0] text-[#475569] border-[#CBD5E1] cursor-not-allowed'
                        : 'bg-white text-[#94A3B8] border-[#CBD5E1] cursor-not-allowed'
                    }`}
                  >
                    {!isCurrentPart && <Lock className="w-3 h-3 opacity-70" />}
                    <span>Part {partNum}</span>
                  </button>

                  {/* Non-clickable ordered question indicators inside current Part */}
                  {isCurrentPart && (
                    <div className="flex items-center gap-1 pl-1" aria-label={`Part ${partNum} questions in order`}>
                      {partQuestions.map((q, localIdx) => {
                        const globalIdx = partStartIdx + localIdx;
                        const displayNum = globalIdx + 1;
                        const isAnswered = Boolean(userAnswers[q.id]?.trim());
                        const isCurrentQ = activeQuestionIdx === globalIdx;
                        return (
                          <span
                            key={q.id}
                            data-testid={`mock-q-indicator-${displayNum}`}
                            aria-current={isCurrentQ ? 'step' : undefined}
                            className={`min-h-11 min-w-11 w-11 h-11 flex items-center justify-center text-xs font-bold tabular-nums rounded-[3px] border shrink-0 ${
                              isAnswered
                                ? 'bg-[#1E293B] text-white border-[#1E293B]'
                                : 'bg-white text-[#1E293B] border-[#94A3B8]'
                            } ${isCurrentQ ? 'ring-2 ring-[#0066CC] ring-offset-1' : ''}`}
                          >
                            {displayNum}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Strict Forward-Only Progression Controls */}
          <div className="flex w-full flex-wrap items-center gap-2 shrink-0 sm:w-auto [&>button]:min-w-0 [&>button]:flex-1 sm:[&>button]:flex-none">
            <span className="hidden sm:inline text-xs font-medium text-[#475569] tabular-nums">
              {answeredCount}/{allQuestions.length} Answered
            </span>

            <button
              type="button"
              data-testid="mock-next-question-btn"
              disabled={activeQuestionIdx >= partEndIdx}
              onClick={handleNextQuestionInOrder}
              className="min-h-11 px-3 py-1.5 text-xs font-semibold rounded border border-[#94A3B8] bg-white hover:bg-[#F1F5F9] text-[#1E293B] disabled:opacity-40 cursor-pointer flex items-center gap-1"
            >
              <span>Next Question</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {activePart < 4 ? (
              <button
                type="button"
                data-testid="mock-next-part-btn"
                disabled={currentPartStatus !== 'played'}
                onClick={handleProceedToNextPart}
                className="min-h-11 px-3.5 py-1.5 text-xs font-bold rounded bg-[#0066CC] hover:bg-[#0052A3] text-white disabled:bg-[#CBD5E1] disabled:text-[#475569] disabled:cursor-not-allowed cursor-pointer flex items-center gap-1"
              >
                <span>Next: Part {activePart + 1}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                data-testid="mock-submit-final-btn"
                onClick={() => setShowSubmitModal(true)}
                className="min-h-11 px-3.5 py-1.5 text-xs font-bold rounded bg-[#1E293B] hover:bg-[#0F172A] text-white cursor-pointer"
              >
                Submit Mock Test
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Help Modal */}
      {showHelpModal && (
        <div data-exam-dialog role="dialog" aria-modal="true" aria-label="Listening exam instructions" tabIndex={-1} className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-white text-[#111827] border border-[#CBD5E1] p-6 max-w-lg w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
              <h2 className="text-base font-bold">CD Exam Mock Test — Instructions</h2>
              <button type="button" onClick={() => setShowHelpModal(false)} className="min-h-11 p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-[#334155] space-y-2 leading-relaxed">
              <p><strong>Single Audio Rule:</strong> Click Play once for each Part. Audio cannot be paused, replayed, or scrubbed.</p>
              <p><strong>Strict Order:</strong> Parts 1–4 and Questions 1–40 follow strict numerical order with no out-of-order jumping.</p>
              <p><strong>No 10-Minute Transfer Time:</strong> Type or select your answers directly while listening. You get 2 minutes after Part 4 finishes to review before submitting.</p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="min-h-11 px-4 py-2 bg-[#1E293B] text-white text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div data-exam-dialog role="dialog" aria-modal="true" aria-label="Finish listening exam confirmation" tabIndex={-1} className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-white text-[#111827] border-2 border-[#0F172A] p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#CBD5E1] pb-2">
              <h2 className="text-base font-bold uppercase">Finish CD Exam Mock Test</h2>
              <button type="button" onClick={() => setShowSubmitModal(false)} className="min-h-11 p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-[#334155] space-y-1.5">
              <p>Answered: <strong>{answeredCount}</strong> of <strong>{allQuestions.length}</strong> questions</p>
              <p>Submitting now will lock your answers and calculate your Band score.</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="min-h-11 px-4 py-2 border border-[#CBD5E1] text-xs font-bold cursor-pointer"
              >
                Return to Test
              </button>
              <button
                type="button"
                data-testid="confirm-mock-submit-btn"
                onClick={submitExam}
                className="min-h-11 px-4 py-2 bg-[#0066CC] text-white text-xs font-bold cursor-pointer"
              >
                Submit &amp; Score
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exit Confirmation Modal */}
      {showExitModal && (
        <div data-exam-dialog role="dialog" aria-modal="true" aria-label="Leave listening exam confirmation" tabIndex={-1} className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center overflow-y-auto overscroll-contain p-3 sm:p-4">
          <div className="bg-white text-[#111827] border-2 border-[#0F172A] p-5 sm:p-6 max-w-md w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain my-auto space-y-4 shadow-2xl">
            <h2 className="text-base font-bold">Leave CD Exam Mock Test?</h2>
            <p className="text-xs text-[#334155]">
              Your active audio session will stop if you exit before submitting.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                className="min-h-11 px-4 py-2 border border-[#CBD5E1] text-xs font-bold cursor-pointer"
              >
                Stay in Test
              </button>
              <button
                type="button"
                onClick={() => {
                  playbackTokenRef.current += 1;
                  audioService.stop();
                  onBack?.();
                }}
                className="min-h-11 px-4 py-2 bg-[#1E293B] text-white text-xs font-bold cursor-pointer"
              >
                Exit Test
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
