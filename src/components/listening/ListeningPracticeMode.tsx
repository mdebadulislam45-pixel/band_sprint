import { shuffleOptionsWithKeys } from '../../utils/optionShuffle';
import { getPreferredSpeakingRate } from '../../config/voiceConfig';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Captions,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Headphones,
  HelpCircle,
  LayoutGrid,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  XCircle
} from 'lucide-react';
import { audioService, type AudioPlaybackState, type DialogueLine } from '../../services/audioService';
import { soundManager } from '../../utils/audioEffects';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';
import { CDIELTSSVGMap } from '../cdielts/CDIELTSInteractiveVisuals';
import {
  checkSingleListeningQuestion,
  getListeningModeSets,
  stripListeningQuestionPrefix,
  type ListeningModeTestSet
} from '../../utils/listeningModeContent';
import { PracticePapers10to21Runner } from '../practice/PracticePapers10to21Runner';
import { SmartTestLibrarySelector } from '../practice/SmartTestLibrarySelector';
import { MockSetCardsPicker } from '../common/MockSetCardsPicker';
import {
  PRACTICE_LIBRARY_COUNTS,
  PRACTICE_UNIQUE_QUESTION_COUNTS,
  type PaperEdition,
} from '../../data/practicePapers10to21';
import { loadLastPaperSelection } from '../../utils/smartTestProgress';
import {
  clearListeningPracticeDraft,
  getListeningPracticeDraft,
  loadAllListeningPracticeDrafts,
  loadLastLabSetId,
  saveLastLabSetId,
  saveListeningPracticeDraft
} from '../../utils/practiceLabDrafts';
import { resolveTrackDefaultSetId } from '../../utils/trackDefaultSet';
import { replaceSetIdInUrl } from '../../router/useAppRouter';
import { getCurrentUser } from '../../utils/userStorage';
import { OfficialAudioAttachBar } from '../audio/OfficialAudioAttachBar';
import { getOfficialAudio, type OfficialAudioEntry } from '../../utils/officialAudioStore';
import { listeningAudioUrl, prewarmListeningSection, waitForListeningSectionReady } from '../../services/listeningAudioClient';
import {
  PRACTICE_FALLBACK_AUDIBLE_BOUND_MS,
  PRACTICE_FALLBACK_LINE_DEADLINE_MS,
  PRACTICE_STUDIO_FALLBACK_AFTER_MS,
  PREPARING_NOTICE_AFTER_MS,
  STUDIO_PREPARE_POLL_MS,
  STUDIO_PREPARE_TIMEOUT_MS
} from '../../utils/audioStartPolicy';
import {
  captionIndexAtProgress,
  captionSpeakerDisplay,
  captionSpeakerLabel,
  DEFAULT_LISTENING_SPEED,
  formatSpeedLabel,
  isTransientVoiceLabel,
  LISTENING_PRACTICE_SPEEDS
} from '../../utils/listeningCaptions';

interface ListeningPracticeModeProps {
  onShowToast: (msg: string) => void;
  onBack?: () => void;
  initialSetId?: string;
}

function formatElapsedTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export const ListeningPracticeMode: React.FC<ListeningPracticeModeProps> = ({
  onShowToast,
  onBack,
  initialSetId
}) => {
  const sets = useMemo(() => getListeningModeSets(), []);
  const [selectedSetId, setSelectedSetId] = useState<string>(() =>
    // Track-correct default (Phase A2): never preselect the wrong module.
    resolveTrackDefaultSetId(sets, {
      initialSetId,
      savedSetId: loadLastLabSetId('listening_practice'),
      track: getCurrentUser()?.progress?.intendedFormat
    })
  );

  const activeSet: ListeningModeTestSet = useMemo(
    () => sets.find((s) => s.id === selectedSetId) || sets[0],
    [sets, selectedSetId]
  );

  const initialDraft = useMemo(() => getListeningPracticeDraft(selectedSetId), []);

  const [activePart, setActivePart] = useState<1 | 2 | 3 | 4>(() => initialDraft?.activePart || 1);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>(() => initialDraft?.userAnswers || {});
  const [checkedQuestions, setCheckedQuestions] = useState<Record<number, boolean>>(() => initialDraft?.checkedQuestions || {});
  const [showSetPicker, setShowSetPicker] = useState<boolean>(false);
  const [hasPickedPaper, setHasPickedPaper] = useState<boolean>(() => Boolean(initialSetId));
  const [showPapers10to21, setShowPapers10to21] = useState<boolean>(false);
  const [pickedPaper10to21, setPickedPaper10to21] = useState<{
    volume: number;
    edition: PaperEdition;
    testNumber: 1 | 2 | 3 | 4;
    fullLength: boolean;
  } | null>(null);
  const [libraryFilterEdition, setLibraryFilterEdition] = useState<PaperEdition>(
    () => loadLastPaperSelection()?.edition || 'Academic'
  );

  // Optional hideable study timer (no timer pressure)
  const [isTimerVisible, setIsTimerVisible] = useState<boolean>(true);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() => initialDraft?.elapsedSeconds || 0);

  // Live captions & post-answer transcript state
  const [showLiveCaptions, setShowLiveCaptions] = useState<boolean>(true);
  const [activeCaptionIndex, setActiveCaptionIndex] = useState<number>(-1);
  const [activeCaptionLine, setActiveCaptionLine] = useState<DialogueLine | null>(null);
  // Play Line caption override: the section clock is frozen during a
  // line replay (preserveDisplayState), so progress-derived captions
  // stayed on the old line while a different line was sounding.
  const [playLineCaption, setPlayLineCaption] = useState<{ index: number; line: DialogueLine } | null>(null);
  // Play Line feedback: Loading from the click, Playing when audible,
  // persistent inline error with retry — never a silent no-op.
  const [playLineStatus, setPlayLineStatus] = useState<{
    index: number;
    phase: 'loading' | 'playing' | 'error';
    message?: string;
  } | null>(null);
  const playLineWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playLineTokenRef = useRef<number>(0);
  const playLineCaptionRef = useRef<{ index: number; line: DialogueLine } | null>(null);
  playLineCaptionRef.current = playLineCaption;
  const [isTranscriptExpanded, setIsTranscriptExpanded] = useState<boolean>(false);

  // Audio playback tracking
  const [audioState, setAudioState] = useState<AudioPlaybackState>(audioService.getState());
  const [hasStartedCurrentPart, setHasStartedCurrentPart] = useState<boolean>(false);
  // Which transport is sounding: pre-rendered file (captions synced by
  // progress), live dialogue (exact line callbacks), or the student's
  // own attached recording (no script captions — never faked).
  const [playbackKind, setPlaybackKind] = useState<'file' | 'dialogue' | 'official' | null>(null);
  const [activePlaybackSetPartKey, setActivePlaybackSetPartKey] = useState<string | null>(null);
  // Persistent, in-player failure state: a toast alone left Play stuck
  // at 00:00 with no visible error and no retry affordance.
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  // Immediate click feedback: set synchronously on Play so the button
  // reads Loading… from the click, before any service state arrives.
  const [isStartingAudio, setIsStartingAudio] = useState<boolean>(false);
  // Studio audio still being prepared server-side (cache-miss
  // generation): a notice, never an error or a fallback trigger.
  const [isPreparingStudioAudio, setIsPreparingStudioAudio] = useState<boolean>(false);
  // Honest prepare progress from section status (segments cached/total).
  const [preparingProgress, setPreparingProgress] = useState<string>('');
  const playbackTokenRef = useRef<number>(0);
  const startWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // True only once dialogue audio is actually sounding (onStart),
  // not when a line merely begins synthesizing (onLineStart).
  const dialogueAudibleRef = useRef<boolean>(false);
  const playbackKindRef = useRef<'file' | 'dialogue' | 'official' | null>(null);
  // Labelled live-dialogue fallback for the current Play attempt;
  // the start watchdog invokes it at its bound if the studio file
  // still has not sounded.
  const dialogueFallbackRef = useRef<(() => boolean) | null>(null);
  const questionRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const { overlayClassName } = useFullScreenSection(true);

  const activeSection = activeSet.sections[activePart];
  const partQuestions = activeSection.questions;
  const partStartNum = (activePart - 1) * 10 + 1;
  const currentSetPartKey = `${activeSet.id}:${activePart}`;
  const isThisPartActiveStream = activePlaybackSetPartKey === currentSetPartKey;
  const officialAudioKey = `${activeSet.id}-part-${activePart}`;
  const [officialAudioEntry, setOfficialAudioEntry] = useState<OfficialAudioEntry | null>(() =>
    getOfficialAudio(`${activeSet.id}-part-${activePart}`)
  );

  useEffect(() => {
    setOfficialAudioEntry(getOfficialAudio(officialAudioKey));
  }, [officialAudioKey]);

  // Practice speed starts from the student's saved Voice pace on
  // entry, but practice speed changes are session-only: they never
  // write back to Voice pace (Profile), and leaving restores it.
  useEffect(() => {
    audioService.setPlaybackRate(getPreferredSpeakingRate(), false);
  }, []);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      playbackTokenRef.current += 1;
      if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
      audioService.stop();
      audioService.setPlaybackRate(getPreferredSpeakingRate(), false);
    };
  }, []);

  // Voice telemetry tracking for honest voice labelling
  const [practiceVoiceLabels, setPracticeVoiceLabels] = useState<Record<number, string>>({
    1: 'Practice audio uses computer voices, not real exam recordings.',
    2: 'Practice audio uses computer voices, not real exam recordings.',
    3: 'Practice audio uses computer voices, not real exam recordings.',
    4: 'Practice audio uses computer voices, not real exam recordings.'
  });
  const [currentPlaybackPracticeVoiceLabel, setCurrentPlaybackPracticeVoiceLabel] = useState<string>('');

  useEffect(() => {
    playbackKindRef.current = playbackKind;
  }, [playbackKind]);

  const activeStreamKeyRef = useRef<string | null>(null);
  activeStreamKeyRef.current = activePlaybackSetPartKey;
  const currentSetPartKeyRef = useRef(currentSetPartKey);
  currentSetPartKeyRef.current = currentSetPartKey;

  // Subscribe to live playback state
  useEffect(() => {
    const unsub = audioService.subscribe((nextState) => {
      setAudioState(nextState);
      if (
        nextState.activeVoiceLabel &&
        activeStreamKeyRef.current === currentSetPartKeyRef.current
      ) {
        setCurrentPlaybackPracticeVoiceLabel(nextState.activeVoiceLabel);
        if (!isTransientVoiceLabel(nextState.activeVoiceLabel)) {
          setPracticeVoiceLabels((prev) => ({
            ...prev,
            [activePart]: nextState.activeVoiceLabel!
          }));
        }
      }
    });
    return unsub;
  }, [activePart]);

  const currentPracticeVoiceLabel =
    (isThisPartActiveStream && currentPlaybackPracticeVoiceLabel) ||
    practiceVoiceLabels[activePart] ||
    'Practice audio uses computer voices, not real exam recordings.';

  // Remember last selected set
  useEffect(() => {
    saveLastLabSetId('listening_practice', selectedSetId);
  }, [selectedSetId]);

  // Warm the shown part's studio file ahead of Play: generation runs
  // server-side at on-demand priority while the student reads the
  // questions, so Play starts from cache instead of paying full
  // section synthesis (the 20-35s Set 16/17 fallback wait).
  useEffect(() => {
    if (!hasPickedPaper || officialAudioEntry?.url) return;
    prewarmListeningSection(activeSet.id, activePart);
  }, [hasPickedPaper, activeSet.id, activePart, officialAudioEntry?.url]);

  // Auto-save practice progress whenever answers or checked state update
  const elapsedRef = useRef<number>(elapsedSeconds);
  elapsedRef.current = elapsedSeconds;
  useEffect(() => {
    const answeredCount = Object.values(userAnswers).filter((v) => String(v || '').trim().length > 0).length;
    const hasChecked = Object.values(checkedQuestions).some(Boolean);
    if (answeredCount === 0 && !hasChecked) return;
    saveListeningPracticeDraft({
      setId: selectedSetId,
      activePart,
      userAnswers,
      checkedQuestions,
      elapsedSeconds: elapsedRef.current,
      answeredCount,
      updatedAt: Date.now(),
    });
  }, [selectedSetId, activePart, userAnswers, checkedQuestions]);

  // Optional relaxed elapsed timer (never locks, never pressures, can be hidden).
  // It counts only while this paper is open in the room: running on
  // the picker / in the papers runner inflated the saved draft's
  // elapsed time for time the student was not studying this set.
  useEffect(() => {
    if (!hasPickedPaper || showPapers10to21) return;
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [hasPickedPaper, showPapers10to21]);

  const stopPartAudio = useCallback(() => {
    playbackTokenRef.current += 1;
    if (startWatchdogRef.current) {
      clearTimeout(startWatchdogRef.current);
      startWatchdogRef.current = null;
    }
    setPlaybackError(null);
    setIsStartingAudio(false);
    setIsPreparingStudioAudio(false);
    dialogueFallbackRef.current = null;
    audioService.stop();
    setPlaybackKind(null);
    setHasStartedCurrentPart(false);
    setActivePlaybackSetPartKey(null);
    setActiveCaptionIndex(-1);
    setActiveCaptionLine(null);
    playLineTokenRef.current += 1;
    if (playLineWatchdogRef.current) clearTimeout(playLineWatchdogRef.current);
    setPlayLineCaption(null);
    setPlayLineStatus(null);
  }, []);

  // Start watchdog (audit 6.6 first-Play): Play polls for the
  // pre-generated file with Preparing progress; a cached file sounds
  // almost immediately. Stages: ~2.5s "Preparing studio audio…";
  // labelled fallback only after the generous prepare bound (the old
  // 7s bound fired before any cold file could exist: studio 0/3);
  // fallback then has its own audible bound before a
  // persistent error+Retry. Fallback only from the start — a
  // seek/resume mid-part never restarts dialogue from line 1.
  // Dialogue clock estimates from skipped lines are NOT audible
  // proof. Paused re-arms the same stage.
  const armStartWatchdog = useCallback((token: number, stage = 0, baseSec = 0) => {
    if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
    const waitMs =
      stage === 0
        ? PREPARING_NOTICE_AFTER_MS
        : stage === 1
          ? PRACTICE_STUDIO_FALLBACK_AFTER_MS - PREPARING_NOTICE_AFTER_MS
          : PRACTICE_FALLBACK_AUDIBLE_BOUND_MS;
    startWatchdogRef.current = setTimeout(() => {
      if (playbackTokenRef.current !== token) return;
      const svc = audioService.getState();
      const audible =
        dialogueAudibleRef.current ||
        (playbackKindRef.current !== 'dialogue' &&
          svc.isPlaying &&
          // Advancing past where Play/Resume started is the proof;
          // merely sitting at a paused-seek position is not.
          svc.currentTime > baseSec + 0.25);
      if (audible) {
        setIsStartingAudio(false);
        setIsPreparingStudioAudio(false);
        return;
      }
      if (svc.isPaused) {
        armStartWatchdog(token, stage, baseSec);
        return;
      }
      if (stage === 0) {
        setIsPreparingStudioAudio(true);
        armStartWatchdog(token, 1, baseSec);
        return;
      }
      if (stage === 1) {
        if (svc.currentTime <= 0.25 && dialogueFallbackRef.current?.()) {
          // Fallback dialogue is starting; give it its own bound.
          armStartWatchdog(token, 2, baseSec);
          return;
        }
        // No fallback from here (attached file / seek / resume):
        // one final audible bound, then error+Retry.
        armStartWatchdog(token, 2, baseSec);
        return;
      }
      setIsStartingAudio(false);
      setIsPreparingStudioAudio(false);
      // Keep the stream identity + position on screen: stopping and
      // clearing them reset the player to 00:00 'Ready' and lost the
      // paused-seek position (audit 6.6). Retry resumes from here.
      audioService.pause();
      setPlaybackError(
        baseSec > 0.25
          ? 'Audio did not resume. Check your connection and device volume, then press Retry to continue from here.'
          : 'Audio did not start. Check your connection and device volume, then press Retry.'
      );
    }, waitMs);
  }, []);

  const startPartAudioFromBeginning = useCallback((seekTargetSec?: number) => {
    const token = ++playbackTokenRef.current;
    setPlaybackError(null);
    setIsStartingAudio(true);
    setIsPreparingStudioAudio(false);
    dialogueAudibleRef.current = false;
    dialogueFallbackRef.current = null;
    playLineTokenRef.current += 1;
    if (playLineWatchdogRef.current) clearTimeout(playLineWatchdogRef.current);
    setPlayLineCaption(null);
    setPlayLineStatus(null);
    armStartWatchdog(token);
    audioService.unlockAudio();
    setCurrentPlaybackPracticeVoiceLabel('');
    setHasStartedCurrentPart(true);
    setActivePlaybackSetPartKey(currentSetPartKey);

    if (officialAudioEntry?.url) {
      setPlaybackKind('official');
      setActiveCaptionIndex(-1);
      setActiveCaptionLine(null);
      void audioService.playAuthorizedAudioUrl(officialAudioEntry.url, {
        onEnd: () => {
          if (playbackTokenRef.current !== token) return;
          if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
          setIsStartingAudio(false);
          setIsPreparingStudioAudio(false);
          onShowToast(`Finished your attached Part ${activePart} practice recording. Press Replay anytime.`);
        },
        onError: () => {
          if (playbackTokenRef.current !== token) return;
          if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
          setIsStartingAudio(false);
          setIsPreparingStudioAudio(false);
          setHasStartedCurrentPart(false);
          setActivePlaybackSetPartKey(null);
          setPlaybackKind(null);
          setPlaybackError(
            'Could not play your attached audio file or link. Check the file or link, then press Retry.'
          );
        }
      });
      return;
    }

    const lines = activeSection.dialogueLines;
    if (!lines || lines.length === 0) {
      setHasStartedCurrentPart(false);
      setIsStartingAudio(false);
      setActivePlaybackSetPartKey(null);
      setPlaybackError(`Audio script for Part ${activePart} is unavailable.`);
      return;
    }

    // File playback is tried first and starts with the narrator intro,
    // so the first caption is the file plan's first line, not the
    // first dialogue line. Live-dialogue fallback corrects via
    // onLineStart if the file is unavailable.
    setActiveCaptionIndex(0);
    setActiveCaptionLine((activeSection.fileCaptionLines[0] as DialogueLine) || lines[0] || null);

    let fellBack = false;
    let skippedLines = 0;
    const playLiveDialogue = (): boolean => { if (fellBack) return false; fellBack = true;
    // Element/HTTP error or the watchdog bound: fallback is
    // announced and labelled, never a silent swap.
    setIsPreparingStudioAudio(false);
    setCurrentPlaybackPracticeVoiceLabel(
      'Studio recording unavailable — fallback practice voices (not the studio recording).'
    );
    onShowToast('Studio recording is still preparing — playing labelled fallback practice voices.');
    setPlaybackKind('dialogue');
    void audioService.playDialogueSequentially(lines, {
      examId: activeSet.id,
      recordingId: `${activeSet.id}-part-${activePart}-practice`,
      requireAllLinesComplete: false,
      // First audible sound early: a slow line hands over to the
      // labelled device voice instead of stacking synthesis waits.
      synthesisDeadlineMs: PRACTICE_FALLBACK_LINE_DEADLINE_MS,
      onStart: () => {
        if (playbackTokenRef.current !== token) return;
        dialogueAudibleRef.current = true;
        setIsStartingAudio(false);
        setIsPreparingStudioAudio(false);
      },
      onLineStart: (idx, line) => {
        if (playbackTokenRef.current !== token) return;
        setActiveCaptionIndex(idx);
        setActiveCaptionLine(line);
      },
      onLineSkipped: () => {
        skippedLines += 1;
      },
      onComplete: () => {
        if (playbackTokenRef.current !== token) return;
        if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
        setIsStartingAudio(false);
        setIsPreparingStudioAudio(false);
        onShowToast(
          skippedLines > 0
            ? `Finished Part ${activePart} playback, but ${skippedLines} line(s) could not play. Press Replay to try again.`
            : `Finished Part ${activePart} playback. Press Replay anytime to listen again.`
        );
      },
      onError: (err) => {
        if (playbackTokenRef.current !== token) return;
        if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
        const msg = err instanceof Error ? err.message : 'Unable to play audio stream.';
        setIsStartingAudio(false);
        setIsPreparingStudioAudio(false);
        setHasStartedCurrentPart(false);
        setActivePlaybackSetPartKey(null);
        setPlaybackKind(null);
        setPlaybackError(`${msg} Press Retry to try again.`);
      }
    });
    return true;
    };
    dialogueFallbackRef.current = playLiveDialogue;
    setPlaybackKind('file');
    // Play = playing the pre-generated file (audit 6.6): poll section
    // status with honest Preparing progress and auto-start the file
    // on the element primed by unlockAudio() at tap time the moment
    // it is ready. Cached file: first poll is ready, starts at once.
    // Labelled fallback only after the generous prepare bound.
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
          if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
          setIsStartingAudio(false);
          setIsPreparingStudioAudio(false);
          onShowToast(`Finished Part ${activePart} recording. Press Replay anytime.`);
        },
        onError: () => {
          if (playbackTokenRef.current !== token) return;
          const atSec = Math.max(audioService.getState().currentTime || 0, seekTargetSec || 0);
          if (atSec <= 0.25) { playLiveDialogue(); return; }
          if (startWatchdogRef.current) clearTimeout(startWatchdogRef.current);
          setIsStartingAudio(false);
          setIsPreparingStudioAudio(false);
          audioService.pause();
          setPlaybackError('Audio stopped at this position. Check your connection, then press Retry to continue from here.');
        }
      });
      if (seekTargetSec && seekTargetSec > 0) audioService.seek(seekTargetSec);
    })();
    // Seek-before-play is applied when the ready file starts (above).
  }, [activeSection.dialogueLines, activeSection.fileCaptionLines, activePart, activeSet.id, currentSetPartKey, officialAudioEntry, onShowToast, armStartWatchdog]);

  const handlePlayOrPause = () => {
    audioService.unlockAudio();
    if (playbackError) {
      startPartAudioFromBeginning(
        audioState.currentTime > 0.25 ? audioState.currentTime : undefined
      );
      return;
    }
    // Pause while playing AND while loading/synthesizing: tapping the
    // button during buffering used to restart the part from the top.
    if (isThisPartActiveStream && isStartingAudio && isPreparingStudioAudio && audioState.currentTime <= 0.25) {
      // Pause while the studio file is still preparing: cancel this
      // Play attempt (generation continues server-side); pressing
      // Play again starts the by-then-ready file instead of audio
      // bursting in after the student paused.
      stopPartAudio();
      onShowToast('Studio audio is still preparing — press Play when ready.');
      return;
    }
    if (isThisPartActiveStream && (audioState.isPlaying || audioState.isLoading || isStartingAudio) && !audioState.isPaused) {
      audioService.pause();
      return;
    }
    if (isThisPartActiveStream && audioState.isPaused) {
      // Resume is a fresh start bound at ANY position (pause+seek
      // included): if the clock never advances past the resume
      // point, the watchdog surfaces error + Retry at that position
      // instead of a silent reset to 00:00 'Ready'.
      setPlaybackError(null);
      setIsStartingAudio(true);
      armStartWatchdog(playbackTokenRef.current, 0, audioState.currentTime || 0);
      audioService.resume();
      return;
    }
    startPartAudioFromBeginning();
  };

  const handleReplay = () => {
    soundManager.playBeep(560, 0.03);
    startPartAudioFromBeginning();
  };

  const handlePlayLine = (line: DialogueLine, index: number) => {
    // Tap again while loading/playing stops the line (was disabled,
    // so a hung line could not be cancelled from its own button).
    if (playLineStatus?.index === index && playLineStatus.phase !== 'error') {
      playLineTokenRef.current += 1;
      if (playLineWatchdogRef.current) clearTimeout(playLineWatchdogRef.current);
      audioService.stopOwner('exam');
      setPlayLineCaption(null);
      setPlayLineStatus(null);
      return;
    }
    const token = ++playLineTokenRef.current;
    if (playLineWatchdogRef.current) clearTimeout(playLineWatchdogRef.current);
    // Immediate feedback from the click, before synthesis returns.
    setPlayLineStatus({ index, phase: 'loading' });
    audioService.unlockAudio();
    // Prime device speech on this tap: if the studio clip misses the
    // deadline, the labelled device voice must actually speak the
    // line, not instant-fail after the gesture has expired.
    audioService.primeSpeechSynthesis();
    const fail = () => {
      if (playLineTokenRef.current !== token) return;
      if (playLineWatchdogRef.current) clearTimeout(playLineWatchdogRef.current);
      setPlayLineCaption(null);
      setPlayLineStatus({
        index,
        phase: 'error',
        message: 'Could not play this line. Tap Play Line to retry.',
      });
      onShowToast('Could not play this line. Tap Play Line to retry.');
    };
    // Backstop: synthesis deadline + device fallback are bounded in
    // the service; if nothing audible arrives, surface the error
    // instead of leaving the button looking dead.
    playLineWatchdogRef.current = setTimeout(() => {
      if (playLineTokenRef.current !== token) return;
      setPlayLineStatus((prev) =>
        prev && prev.index === index && prev.phase === 'loading'
          ? { index, phase: 'error', message: 'This line did not start. Tap Play Line to retry.' }
          : prev
      );
    }, PRACTICE_FALLBACK_LINE_DEADLINE_MS + 10000);
    void audioService
      .speakText(line.text, line.speakerId || 'speaker_04', {
        gender: line.gender,
        owner: 'exam',
        // Current practice speed, live-adjustable during the line.
        rate: audioState.playbackRate,
        // Section duration/clock stay put: no scrubber jump to
        // line length, and Resume restarts the section in place.
        preserveDisplayState: true,
        // Studio clip (cached studio path first: memory + offline
        // Cache Storage, same canonical request identity as section
        // synthesis — no providerHint, which would miss that cache)
        // or labelled device voice within this bound.
        synthesisDeadlineMs: PRACTICE_FALLBACK_LINE_DEADLINE_MS,
        primeDeviceVoice: true,
        // Caption moves when the line is actually audible
        // (onStart), not on click while synthesis is loading.
        onStart: () => {
          if (playLineTokenRef.current !== token) return;
          if (playLineWatchdogRef.current) clearTimeout(playLineWatchdogRef.current);
          setPlayLineStatus({ index, phase: 'playing' });
          setPlayLineCaption({ index, line });
          setActiveCaptionIndex(index);
          setActiveCaptionLine(line);
        },
        onEnd: () => {
          if (playLineTokenRef.current !== token) return;
          if (playLineWatchdogRef.current) clearTimeout(playLineWatchdogRef.current);
          setPlayLineCaption(null);
          setPlayLineStatus(null);
        },
        onError: fail,
      })
      .catch(fail);
  };

  const handleSelectSet = (newSetId: string) => {
    stopPartAudio();
    setSelectedSetId(newSetId);
    // URL moves with the content: ?set= must name the paper on
    // screen, not the one the student arrived on (audit 6.6).
    replaceSetIdInUrl(newSetId);
    const saved = getListeningPracticeDraft(newSetId);
    if (saved) {
      setActivePart(saved.activePart || 1);
      setUserAnswers(saved.userAnswers || {});
      setCheckedQuestions(saved.checkedQuestions || {});
      setElapsedSeconds(saved.elapsedSeconds || 0);
      onShowToast(`Resumed saved draft (${saved.answeredCount}/40 answered).`);
    } else {
      setActivePart(1);
      setUserAnswers({});
      setCheckedQuestions({});
      setElapsedSeconds(0);
      onShowToast('Loaded Practice set.');
    }
    setIsTranscriptExpanded(false);
    setShowSetPicker(false);
    setHasPickedPaper(true);
  };

  const handleSwitchPart = (partNum: 1 | 2 | 3 | 4) => {
    if (partNum === activePart) return;
    stopPartAudio();
    setActivePart(partNum);
    setIsTranscriptExpanded(false);
    soundManager.playBeep(520, 0.02);
  };

  const handleCheckQuestion = (questionId: number) => {
    const val = (userAnswers[questionId] || '').trim();
    if (!val) {
      onShowToast('Enter or select an answer first to view the explanation.');
      return;
    }
    setCheckedQuestions((prev) => ({ ...prev, [questionId]: true }));
    soundManager.playBeep(620, 0.03);
  };

  // Count how many questions in the active Part have been answered & checked
  const checkedInPartCount = partQuestions.filter((q) => Boolean(checkedQuestions[q.id])).length;
  const answeredInPartCount = partQuestions.filter((q) => Boolean((userAnswers[q.id] || '').trim())).length;
  // Transcript unlocks strictly AFTER answering (at least one answered/checked question in the active Part)
  const isTranscriptUnlocked = checkedInPartCount > 0 || answeredInPartCount > 0;

  const isAudioActivelyPlaying = isThisPartActiveStream && audioState.isPlaying && !audioState.isPaused;
  const isAudioBuffering = isThisPartActiveStream && (audioState.isLoading || isStartingAudio);
  const isAudioPaused = isThisPartActiveStream && audioState.isPaused;
  const currentTime = isThisPartActiveStream ? audioState.currentTime : 0;
  // Hold the ≈estimate until playback actually advances: streamed
  // files refine duration as buffers arrive, and adopting every
  // refinement made the total jump around during load. Once the
  // clock moves, the real duration is settled and adopted once.
  const hasRealDuration =
    isThisPartActiveStream && audioState.duration > 0 && audioState.currentTime > 0.25;
  // Freeze the displayed total once the real duration is known for
  // this set:part (audit 6.6 shifting estimate): streamed-file
  // refinements / per-line dialogue measurements must not move the
  // label or scrubber while playing. Only a clock reaching the
  // latched end adopts a longer real total.
  const latchedDurationRef = useRef<{ key: string; duration: number } | null>(null);
  if (hasRealDuration && latchedDurationRef.current?.key !== currentSetPartKey) {
    latchedDurationRef.current = { key: currentSetPartKey, duration: audioState.duration };
  }
  const latchedDuration =
    latchedDurationRef.current?.key === currentSetPartKey
      ? latchedDurationRef.current.duration
      : 0;
  const totalDuration =
    latchedDuration > 0
      ? currentTime >= latchedDuration - 0.5 && audioState.duration > latchedDuration
        ? audioState.duration
        : latchedDuration
      : activeSection.fileEstimatedDurationSec;

  // Real progress proves the start succeeded: clear Loading and any
  // start-timeout error (a slow fallback that landed late). Dialogue
  // currentTime alone is not proof — skipped lines advance it by
  // estimate in silence; dialogue needs its audible onStart.
  useEffect(() => {
    if (!isThisPartActiveStream || audioState.currentTime <= 0.25) return;
    if (playbackKind === 'dialogue' && !dialogueAudibleRef.current) return;
    setIsStartingAudio(false);
    setIsPreparingStudioAudio(false);
    setPlaybackError((prev) =>
      prev && prev.startsWith('Audio did not start') ? null : prev
    );
  }, [isThisPartActiveStream, audioState.currentTime, playbackKind]);

  // File playback has no line callbacks: sync caption + speaker by
  // progress so they move with the audio (and with seeks/pauses).
  useEffect(() => {
    if (playbackKind !== 'file' || !isThisPartActiveStream) return;
    if (playLineCaptionRef.current) return; // Play Line owns the caption
    const fileLines = activeSection.fileCaptionLines.length
      ? activeSection.fileCaptionLines
      : activeSection.dialogueLines;
    const idx = captionIndexAtProgress(
      fileLines,
      audioState.currentTime,
      audioState.duration > 0 ? audioState.duration : activeSection.fileEstimatedDurationSec
    );
    if (idx >= 0 && idx !== activeCaptionIndex) {
      setActiveCaptionIndex(idx);
      setActiveCaptionLine((fileLines[idx] as DialogueLine) || null);
    }
  }, [playbackKind, isThisPartActiveStream, audioState.currentTime, audioState.duration, activeSection, activeCaptionIndex]);

  // Caption shown is derived from playback position in render, not
  // only from the sync effect: a missed effect left the box stuck on
  // the Narrator intro while Emma/Callum (etc.) were speaking.
  const captionFileLines = activeSection.fileCaptionLines.length
    ? activeSection.fileCaptionLines
    : activeSection.dialogueLines;
  const derivedFileCaptionLine =
    playbackKind === 'file' && isThisPartActiveStream
      ? captionFileLines[
          captionIndexAtProgress(
            captionFileLines,
            audioState.currentTime,
            audioState.duration > 0
              ? audioState.duration
              : activeSection.fileEstimatedDurationSec
          )
        ] || null
      : null;
  const displayCaptionLine =
    playLineCaption?.line ||
    derivedFileCaptionLine ||
    (hasStartedCurrentPart ? activeCaptionLine : null);
  // Actual dialogue speakers for this part (never just 'Narrator').
  const dialogueSpeakerNames = [
    ...new Set(
      activeSection.dialogueLines
        .map((line) => captionSpeakerLabel(line))
        .filter((name) => name !== 'Narrator' && !/examiner/i.test(name))
    )
  ];

  const hasMapGroupInPart = partQuestions.some((q) => {
    const t = (q.type || '').toLowerCase();
    const p = (q.prompt || '').toLowerCase();
    return t.includes('map') || p.includes('floor plan');
  });

  if (showPapers10to21) {
    if (!pickedPaper10to21) {
      const lastSel = loadLastPaperSelection();
      return (
        <div
          data-testid="listening-library-first-picker"
          className={`${overlayClassName} overflow-y-auto bg-[#F7F9F8] dark:bg-[#0B1514] p-4 sm:p-6`}
        >
          <div className="max-w-6xl mx-auto">
            <SmartTestLibrarySelector
              skill="listening"
              selectedVolume={lastSel?.volume || 21}
              selectedEdition={libraryFilterEdition}
              onEditionChange={setLibraryFilterEdition}
              selectedTestNumber={lastSel?.testNumber || 1}
              selectedFullLength={lastSel?.fullLength}
              onBack={() => setShowPapers10to21(false)}
              backLabel="Back to Practice Lab"
              onSelectPaper={({ volume, edition, testNumber, fullLength }) => {
                setPickedPaper10to21({ volume, edition, testNumber, fullLength });
              }}
            />
          </div>
        </div>
      );
    }

    return (
      <div className={`${overlayClassName} overflow-y-auto bg-[#F7F9F8] dark:bg-[#0B1514]`}>
        <PracticePapers10to21Runner
          key={`l-${pickedPaper10to21.volume}-${pickedPaper10to21.edition}-${pickedPaper10to21.testNumber}-${pickedPaper10to21.fullLength ? '40' : '12'}`}
          skill="listening"
          initialVolume={pickedPaper10to21.volume}
          initialEdition={pickedPaper10to21.edition}
          initialTestNumber={pickedPaper10to21.testNumber}
          initialFullLength={pickedPaper10to21.fullLength}
          onBack={() => setPickedPaper10to21(null)}
          onShowToast={onShowToast}
        />
      </div>
    );
  }

  if (!hasPickedPaper) {
    const drafts = loadAllListeningPracticeDrafts();
    return (
      <div
        data-testid="listening-practice-initial-picker"
        className={`${overlayClassName} h-dvh max-h-dvh overflow-y-auto bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] font-sans`}
      >
        <header className="sticky top-0 z-20 w-full bg-white dark:bg-[#11201E] border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 px-3 py-3 sm:px-6">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="min-h-[44px] px-3 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#EEF3F1] dark:bg-[#0B1514] hover:border-[#0F4C45] text-xs font-semibold flex items-center gap-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              )}
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#9B6314] dark:text-[#F4A62A] shrink-0">
                Practice
              </span>
              <span aria-hidden="true" className="text-[#566664]/50 shrink-0">·</span>
              <h1 className="font-display text-sm sm:text-base font-bold truncate">
                Choose a Listening Test
              </h1>
            </div>
          </div>
        </header>

        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-16 space-y-6">
          <div className="rounded-2xl bg-[#0F4C45] text-white p-5 sm:p-6 border border-[#0B3833] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
                Practice Paper Library
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold">
                Listening practice library — {PRACTICE_UNIQUE_QUESTION_COUNTS.listening} unique
                questions from {PRACTICE_UNIQUE_QUESTION_COUNTS.scenarioSets} recordings
              </h2>
              <p className="text-xs text-[#EEF3F1]/85 leading-relaxed">
                {PRACTICE_LIBRARY_COUNTS.combinationsPerSkill} Volume (10–21) × Edition × Test
                (1–4) combinations rotate that one shared bank for re-practice — Academic and
                General Training use the same Listening questions, so combinations overlap and
                are not {PRACTICE_LIBRARY_COUNTS.combinationsPerSkill} distinct papers. Multi-speaker
                UK, AU &amp; CA audio with auto-saved progress.
              </p>
            </div>
            <button
              type="button"
              data-testid="listening-open-papers-10-21-btn"
              onClick={() => {
                audioService.stop();
                setPickedPaper10to21(null);
                setShowPapers10to21(true);
              }}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              Browse practice papers
            </button>
          </div>

          <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="font-display text-base sm:text-lg font-bold">
                Full 40-Question Listening Practice Sets
              </h2>
              <p className="text-xs text-[#566664] dark:text-slate-300">
                Select any test set below to start with pause, replay, speed control, live captions, and explanations.
              </p>
            </div>

            <MockSetCardsPicker
              variant="practice"
              testIdPrefix="listening-practice-set-card"
              selectedId=""
              onSelect={handleSelectSet}
              items={sets.map((s) => {
                const d = drafts[s.id];
                return {
                  id: s.id,
                  title: s.title,
                  format: s.format,
                  questionCount: s.allQuestions.length,
                  draftSummary: d && d.answeredCount > 0 ? `Saved ${d.answeredCount}/40` : null,
                };
              })}
            />
          </section>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="listening-practice-mode"
      className={`${overlayClassName} h-dvh max-h-dvh bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] overflow-y-auto font-sans`}
    >
      {/* Top Bar: Mode Identity ("Practice"), Set Switcher, Optional Hideable Timer */}
      <header className="sticky top-0 z-20 w-full bg-white dark:bg-[#11201E] border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 px-3 py-3 sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={() => {
                  stopPartAudio();
                  onBack();
                }}
                className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#EEF3F1] dark:bg-[#0B1514] hover:border-[#0F4C45] text-xs font-semibold flex items-center gap-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}

            <span
              data-testid="listening-mode-badge"
              className="px-2.5 py-1 rounded-md bg-[#F4A62A] text-[#0E1F1E] text-xs font-bold uppercase tracking-wider shrink-0"
            >
              Practice
            </span>

            <span className="text-xs text-[#566664] dark:text-slate-300 font-medium hidden md:inline">
              Learning Mode · Pause, replay, live captions &amp; explanations enabled (not a timed exam)
            </span>
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:gap-2.5">
            {/* Optional Hideable Study Timer (No timer pressure) */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#EEF3F1] dark:bg-[#0B1514] text-xs">
              <Clock className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
              {isTimerVisible ? (
                <span data-testid="practice-optional-timer" className="font-mono font-bold tabular-nums">
                  {formatElapsedTime(elapsedSeconds)}
                </span>
              ) : (
                <span className="text-[#566664] dark:text-slate-400 font-medium">Timer hidden</span>
              )}
              <button
                type="button"
                data-testid="practice-toggle-timer-btn"
                onClick={() => setIsTimerVisible((v) => !v)}
                className="ml-1 text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] underline cursor-pointer"
              >
                {isTimerVisible ? 'Hide Timer' : 'Show Timer'}
              </button>
            </div>

            {/* Paper Picker Drawer Trigger */}
            <button
              type="button"
              data-testid="listening-practice-change-paper-btn"
              onClick={() => setShowSetPicker((v) => !v)}
              className="min-h-[44px] min-w-0 flex-1 px-3 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#0B1514] hover:border-[#0F4C45] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer sm:max-w-[240px] sm:flex-none"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0" />
              <span className="truncate">{activeSet.title}</span>
              {showSetPicker ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>

          </div>
        </div>
      </header>

      {showSetPicker && (
        <div className="bg-white dark:bg-[#11201E] border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 px-4 sm:px-6 py-4">
          <div className="max-w-6xl mx-auto space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                Choose Listening Practice Paper
              </span>
              <div className="flex items-center gap-3">
                {Object.values(userAnswers).some((v) => String(v || '').trim().length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      clearListeningPracticeDraft(selectedSetId);
                      setUserAnswers({});
                      setCheckedQuestions({});
                      setElapsedSeconds(0);
                      onShowToast('Cleared saved progress for this set.');
                    }}
                    className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 underline cursor-pointer"
                  >
                    Reset Current Set
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSetPicker(false)}
                  className="text-[11px] font-semibold text-[#566664] dark:text-slate-300 underline cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <MockSetCardsPicker
              variant="practice"
              testIdPrefix="listening-practice-set-card"
              selectedId={selectedSetId}
              onSelect={handleSelectSet}
              items={(() => {
                const drafts = loadAllListeningPracticeDrafts();
                return sets.map((s) => {
                  const d = drafts[s.id];
                  return {
                    id: s.id,
                    title: s.title,
                    format: s.format,
                    questionCount: s.allQuestions.length,
                    draftSummary: d && d.answeredCount > 0 ? `Saved ${d.answeredCount}/40` : null,
                  };
                });
              })()}
            />
          </div>
        </div>
      )}

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {/* Practice Audio Player + Controls (Play, Pause, Replay, Scrub, Speed, Live Captions Toggle) */}
        <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white flex items-center justify-center shrink-0">
                <Headphones className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                    Practice · Part {activePart} of 4
                  </div>
                  <span aria-hidden="true">·</span>
                  <span
                    data-testid="listening-voice-label"
                    className="text-[11px] font-mono px-2 py-0.5 rounded border border-[#D3DDDA] dark:border-slate-700 bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-slate-300"
                  >
                    {currentPracticeVoiceLabel}
                  </span>
                </div>
                <h1 className="font-display text-base sm:text-lg font-bold truncate">
                  {activeSection.title}
                </h1>
              </div>
            </div>

            {/* Free Part 1-4 Navigation Tabs */}
            <div className="flex flex-wrap items-center gap-1.5">
              {([1, 2, 3, 4] as const).map((partNum) => {
                const isActive = partNum === activePart;
                return (
                  <button
                    key={partNum}
                    type="button"
                    data-testid={`practice-part-tab-${partNum}`}
                    onClick={() => handleSwitchPart(partNum)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      isActive
                        ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                        : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-slate-200 border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45]'
                    }`}
                  >
                    Part {partNum}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Speaker avatar + segment waveform (audit 6.6): bars are
              the real dialogue segments sized by line length, filled
              up to playback progress — no fake audio data. */}
          <div className="flex items-center gap-3" data-testid="listening-speaker-waveform">
            <div aria-hidden="true" className="w-9 h-9 rounded-full bg-[#F4A62A] text-[#0E1F1E] flex items-center justify-center text-xs font-black shrink-0">
              {(displayCaptionLine ? captionSpeakerLabel(displayCaptionLine as DialogueLine) : 'Narrator').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold truncate">
                {displayCaptionLine ? captionSpeakerLabel(displayCaptionLine as DialogueLine) : 'Narrator'}
              </div>
              <div className="flex items-end gap-[2px] h-6" aria-hidden="true">
                {activeSection.dialogueLines.map((line, i) => {
                  const played = totalDuration > 0 && (i / Math.max(1, activeSection.dialogueLines.length)) <= (currentTime / totalDuration);
                  const h = 6 + Math.min(18, Math.round((line.text?.length || 20) / 12));
                  return <span key={i} style={{ height: `${h}px` }} className={`flex-1 min-w-[2px] rounded-sm ${played ? 'bg-[#0F4C45] dark:bg-[#F4A62A]' : 'bg-[#D3DDDA] dark:bg-slate-700'}`} />;
                })}
              </div>
            </div>
          </div>

          {/* Scrubbable Audio Timeline */}
          <div className="space-y-1.5">
            <input
              type="range"
              aria-label="Seek practice audio"
              min={0}
              max={totalDuration > 0 ? totalDuration : 100}
              step={0.5}
              value={Math.max(0, Math.min(currentTime, totalDuration || 100))}
              onChange={(e) => {
                const target = parseFloat(e.target.value);
                if (!hasStartedCurrentPart) {
                  startPartAudioFromBeginning(target);
                  return;
                }
                // Seek while playing keeps Playing: stale start
                // flags must not flip the status to Loading/Ready.
                if (audioState.currentTime > 0.25) {
                  setIsStartingAudio(false);
                  setIsPreparingStudioAudio(false);
                }
                audioService.seek(target);
              }}
              className="w-full h-2 bg-[#EEF3F1] dark:bg-[#0B1514] rounded-lg accent-[#0F4C45] cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] font-mono text-[#566664] dark:text-slate-400 tabular-nums">
              <span className="inline-block min-w-[2.75rem]">{formatElapsedTime(currentTime)}</span>
              <span>
                {playbackError
                  ? 'Audio needs Retry'
                  : isAudioActivelyPlaying && !isStartingAudio && currentTime > 0.25
                  ? 'Playing Practice Audio'
                  : isPreparingStudioAudio
                  ? `Preparing studio audio${preparingProgress}…`
                  : isAudioBuffering
                  ? 'Loading audio…'
                  : isAudioActivelyPlaying
                  ? 'Playing Practice Audio'
                  : isAudioPaused
                  ? 'Paused'
                  : 'Ready · Replay & Pause Enabled'}
              </span>
              <span className="inline-block min-w-[7.5rem] text-right" title="Part audio length including reading/check pauses — this is the audio, not the exam clock">
                <span aria-hidden="true" className="inline-block w-3 text-center">
                  {hasRealDuration ? '' : '≈'}
                </span>
                {formatElapsedTime(totalDuration)} part audio
              </span>
            </div>
          </div>

          {/* Player Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="practice-play-pause-btn"
                aria-busy={isAudioBuffering}
                onClick={handlePlayOrPause}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold flex items-center gap-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-1 cursor-pointer"
              >
                {isAudioBuffering ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading…</span>
                  </>
                ) : isAudioActivelyPlaying ? (
                  <>
                    <Pause className="w-4 h-4 fill-current" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>{isAudioPaused ? 'Resume' : 'Play'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="practice-replay-btn"
                onClick={handleReplay}
                className="px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#EEF3F1] dark:bg-[#0B1514] hover:border-[#0F4C45] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Replay</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!hasStartedCurrentPart) return;
                  if (audioState.currentTime > 0.25) {
                    setIsStartingAudio(false);
                    setIsPreparingStudioAudio(false);
                  }
                  audioService.seekRelative(-10);
                }}
                disabled={!hasStartedCurrentPart}
                className="px-2.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/40 text-xs font-mono font-bold disabled:opacity-40 cursor-pointer"
              >
                -10s
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!hasStartedCurrentPart) return;
                  if (audioState.currentTime > 0.25) {
                    setIsStartingAudio(false);
                    setIsPreparingStudioAudio(false);
                  }
                  audioService.seekRelative(10);
                }}
                disabled={!hasStartedCurrentPart}
                className="px-2.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/40 text-xs font-mono font-bold disabled:opacity-40 cursor-pointer"
              >
                +10s
              </button>

              <button
                type="button"
                data-testid="practice-live-captions-toggle"
                onClick={() => setShowLiveCaptions((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  showLiveCaptions
                    ? 'bg-[#FEF6E6] border-[#F4A62A] text-[#0E1F1E]'
                    : 'bg-white dark:bg-[#0B1514] border-[#D3DDDA] text-[#566664]'
                }`}
              >
                <Captions className="w-4 h-4 text-[#0F4C45]" />
                <span>Live Captions: {showLiveCaptions ? 'On' : 'Off'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span
                className="text-[11px] font-mono font-bold text-[#566664] dark:text-slate-400"
                title="Practice speed for this session only — it does not change your Voice pace in Profile"
              >
                Practice speed
              </span>
              <div
                role="group"
                aria-label="Practice speed (this session only, separate from Voice pace)"
                className="flex items-center gap-1 border border-[#D3DDDA] dark:border-[#1F8A70]/40 rounded-lg p-0.5 text-[11px] font-mono font-bold"
              >
                {LISTENING_PRACTICE_SPEEDS.map((speed) => (
                  <button
                    key={speed}
                    type="button"
                    data-testid={`practice-speed-${speed}`}
                    aria-pressed={Math.abs(audioState.playbackRate - speed) < 0.05}
                    title={`Practice speed ${formatSpeedLabel(speed)} — applies live, this session only (Voice pace unchanged)`}
                    onClick={() => audioService.setPlaybackRate(speed, false)}
                    className={`px-2 py-1 rounded-md cursor-pointer ${
                      Math.abs(audioState.playbackRate - speed) < 0.05
                        ? 'bg-[#0F4C45] text-white'
                        : 'text-[#566664] dark:text-slate-300'
                    }`}
                  >
                    {formatSpeedLabel(speed)}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => audioService.setVolume(audioState.volume > 0 ? 0 : 0.9)}
                aria-label="Toggle mute"
                className="p-2 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 cursor-pointer"
              >
                {audioState.volume === 0 ? (
                  <VolumeX className="w-4 h-4 text-rose-500" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                )}
              </button>
            </div>
          </div>

          {playbackError && (
            <div
              role="alert"
              data-testid="practice-audio-error"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 dark:border-rose-800/60 dark:bg-rose-950/40 px-3.5 py-3 text-xs text-rose-900 dark:text-rose-200"
            >
              <span className="flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{playbackError}</span>
              </span>
              <button
                type="button"
                data-testid="practice-audio-retry-btn"
                onClick={() =>
                  startPartAudioFromBeginning(
                    currentTime > 0.25 ? currentTime : undefined
                  )
                }
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}

          <OfficialAudioAttachBar
            storageKey={officialAudioKey}
            currentEntry={officialAudioEntry}
            onChange={(next) => {
              stopPartAudio();
              setOfficialAudioEntry(next);
            }}
            onNotify={onShowToast}
          />

          {/* LIVE CAPTIONS STRIP */}
          {showLiveCaptions && (
            <div
              data-testid="practice-live-captions-box"
              className="p-3.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-1"
            >
              <div className="flex items-center justify-between text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                <span className="flex items-center gap-1.5">
                  <Captions className="w-3.5 h-3.5" />
                  <span>Live Captions</span>
                </span>
                {/* Speaker is always visible in the captions box —
                    active line while playing, first line before Play /
                    after stopping, honest "unavailable" for the
                    student's own attached recording. */}
                <span data-testid="practice-caption-speaker">
                  Speaker:{' '}
                  {playbackKind === 'official' && isThisPartActiveStream
                    ? 'unavailable for attached recording'
                    : displayCaptionLine
                      ? captionSpeakerLabel(displayCaptionLine as DialogueLine)
                      : dialogueSpeakerNames.length
                        ? `Narrator intro, then ${dialogueSpeakerNames.join(' & ')}`
                        : captionSpeakerDisplay(activeSection.dialogueLines[0])}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#0E1F1E] dark:text-slate-100 leading-relaxed min-h-[2.75rem]">
                {playbackKind === 'official' && isThisPartActiveStream
                  ? 'Your attached recording is playing — script captions are unavailable for it.'
                  : displayCaptionLine?.text ||
                    'Press Play to start Part ' + activePart + ' audio with live captions.'}
              </p>
            </div>
          )}
        </section>

        {/* Main Split: Left Questions (with Per-Question Explanation) + Right Quick Jump & Transcript After Answering */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Questions Column */}
          <div className="lg:col-span-8 space-y-4">
            {hasMapGroupInPart && (
              <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4">
                <CDIELTSSVGMap
                  currentAnswer=""
                  onSelectPin={(letter) => {
                    const targetMapQ = partQuestions.find(
                      (q) =>
                        (q.type || '').toLowerCase().includes('map') &&
                        !(userAnswers[q.id] || '').trim()
                    ) || partQuestions.find((q) => (q.type || '').toLowerCase().includes('map'));
                    if (targetMapQ) {
                      setUserAnswers((prev) => ({ ...prev, [targetMapQ.id]: letter }));
                    }
                  }}
                  sectionNumber={activePart}
                  title={activeSection.title}
                />
              </div>
            )}

            {partQuestions.map((q, localIdx) => {
              const displayNum = partStartNum + localIdx;
              const cleanPrompt = stripListeningQuestionPrefix(q.prompt, displayNum);
              const val = userAnswers[q.id] || '';
              const isChecked = Boolean(checkedQuestions[q.id]);
              const isCorrect = isChecked && checkSingleListeningQuestion(q, val);

              return (
                <div
                  key={q.id}
                  ref={(el) => {
                    questionRefs.current[q.id] = el;
                  }}
                  data-testid={`practice-question-card-${displayNum}`}
                  className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 space-y-3 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-lg bg-[#0F4C45] text-white text-xs font-mono font-bold tabular-nums shrink-0">
                        {displayNum}
                      </span>
                      <div className="space-y-1">
                        <span className="text-[11px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400">
                          {q.type}
                        </span>
                        <p className="text-sm sm:text-[15px] font-semibold leading-snug">
                          {cleanPrompt}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Answer Input or MCQ/Matching Options */}
                  {q.options && q.options.length > 0 ? (
                    <div className="space-y-2 pl-10">
                      {shuffleOptionsWithKeys(q.options, String(q.id)).map((shuffled) => { const opt = shuffled.original; const displayOpt = shuffled.display;
                        const letter = shuffled.displayLetter;
                        const labelText = displayOpt.replace(/^[A-Z][).]\s*/, '');
                        const isSelected = val === opt || val === shuffled.originalLetter;
                        return (
                          <label
                            key={opt}
                            className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm cursor-pointer transition ${
                              isSelected
                                ? 'bg-[#EEF3F1] dark:bg-[#0B1514] border-[#0F4C45] font-semibold'
                                : 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45]'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`practice-q-${q.id}`}
                              checked={isSelected}
                              onChange={() => {
                                setUserAnswers((prev) => ({ ...prev, [q.id]: letter }));
                              }}
                              className="w-4 h-4 accent-[#0F4C45] shrink-0"
                            />
                            <span className="font-bold text-xs">{letter}</span>
                            <span>{labelText}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="pl-10">
                      <input
                        type="text"
                        value={val}
                        onChange={(e) => {
                          setUserAnswers((prev) => ({ ...prev, [q.id]: e.target.value }));
                        }}
                        placeholder="Type your answer..."
                        aria-label={`Practice question ${displayNum} answer`}
                        className="w-full sm:max-w-sm px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#F7F9F8] dark:bg-[#0B1514] text-sm font-medium outline-none focus:border-[#0F4C45]"
                      />
                    </div>
                  )}

                  {/* Per-Question Check Answer Action */}
                  <div className="flex flex-wrap items-center gap-2 pl-2 sm:pl-10">
                    <button
                      type="button"
                      data-testid={`practice-check-q-${displayNum}`}
                      onClick={() => handleCheckQuestion(q.id)}
                      className="px-3.5 py-1.5 rounded-lg bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] text-xs font-bold cursor-pointer"
                    >
                      {isChecked ? 'Re-check Answer' : 'Check Answer & Explain'}
                    </button>
                  </div>

                  {/* Explanation Shown Right After Answering/Checking Each Question */}
                  {isChecked && (
                    <div
                      data-testid={`practice-explanation-${displayNum}`}
                      className={`ml-2 p-3.5 rounded-xl border text-xs space-y-1.5 sm:ml-10 ${
                        isCorrect
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 text-emerald-950 dark:text-emerald-200'
                          : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 text-amber-950 dark:text-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span className="flex items-center gap-1.5">
                          {isCorrect ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-600" />
                          )}
                          <span>{isCorrect ? 'Correct' : 'Review Answer'}</span>
                        </span>
                        <span className="font-mono">
                          Answer: {q.correctAnswer}
                        </span>
                      </div>
                      <p className="leading-relaxed">
                        <strong>Explanation:</strong> {q.explanation || 'Check the audio transcript for details.'}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right Column: Question Jump Bar + Transcript (Gated Until After Answering) */}
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
            {/* Free Question Navigator */}
            <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-mono font-bold uppercase tracking-wider">
                  Part {activePart} Questions
                </h2>
                <span className="text-xs font-mono text-[#566664] dark:text-slate-400">
                  {checkedInPartCount}/{partQuestions.length} checked
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5 min-[420px]:gap-2">
                {partQuestions.map((q, idx) => {
                  const displayNum = partStartNum + idx;
                  const answered = Boolean((userAnswers[q.id] || '').trim());
                  const checked = Boolean(checkedQuestions[q.id]);
                  const right = checked && checkSingleListeningQuestion(q, userAnswers[q.id] || '');
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => questionRefs.current[q.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                      className={`min-h-[44px] min-w-0 rounded-lg border text-xs font-mono font-bold cursor-pointer transition ${
                        checked && right
                          ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                          : checked
                          ? 'bg-amber-100 border-amber-400 text-amber-900'
                          : answered
                          ? 'bg-[#EEF3F1] border-[#0F4C45] text-[#0F4C45]'
                          : 'bg-white dark:bg-[#0B1514] border-[#D3DDDA] text-[#566664]'
                      }`}
                    >
                      {displayNum}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Transcript Card — Unlocked STRICTLY After Answering */}
            <div
              data-testid="practice-transcript-card"
              className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#D3DDDA] dark:border-[#1F8A70]/25 pb-2.5">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                  <h2 className="text-xs font-mono font-bold uppercase tracking-wider">
                    Part {activePart} Transcript
                  </h2>
                </div>

                {isTranscriptUnlocked ? (
                  <button
                    type="button"
                    data-testid="practice-transcript-toggle"
                    onClick={() => setIsTranscriptExpanded((v) => !v)}
                    className="text-xs font-bold text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1 cursor-pointer"
                  >
                    {isTranscriptExpanded ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{isTranscriptExpanded ? 'Hide Transcript' : 'Show Transcript'}</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#566664] dark:text-slate-400">
                    <Lock className="w-3 h-3" />
                    <span>Locked</span>
                  </span>
                )}
              </div>

              {!isTranscriptUnlocked ? (
                <div
                  data-testid="practice-transcript-locked-msg"
                  className="p-4 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-dashed border-[#D3DDDA] dark:border-[#1F8A70]/30 text-center space-y-2"
                >
                  <HelpCircle className="w-5 h-5 text-[#0F4C45] dark:text-[#F4A62A] mx-auto" />
                  <p className="text-xs text-[#566664] dark:text-slate-300 leading-relaxed">
                    Transcript unlocks after answering. Type or select an answer in Part {activePart} to view the full dialogue script.
                  </p>
                </div>
              ) : isTranscriptExpanded ? (
                <div
                  data-testid="practice-transcript-content"
                  className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1 text-xs"
                >
                  {activeSection.dialogueLines.map((line, i) => {
                    const isActiveLine =
                      playLineCaption?.index === i ||
                      (isThisPartActiveStream && !playLineCaption && activeCaptionIndex === i);
                    return (
                      <div
                        key={i}
                        className={`p-3 rounded-xl border space-y-1 transition ${
                          isActiveLine
                            ? 'bg-[#FEF6E6] dark:bg-[#192E2A] border-[#F4A62A]'
                            : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                            {captionSpeakerLabel(line)}
                          </span>
                          <button
                            type="button"
                            data-testid={`practice-play-line-${i}`}
                            aria-busy={playLineStatus?.index === i && playLineStatus.phase === 'loading'}
                            aria-pressed={playLineStatus?.index === i && playLineStatus.phase !== 'error'}
                            aria-label={
                              playLineStatus?.index === i && playLineStatus.phase !== 'error'
                                ? 'Stop this line'
                                : playLineStatus?.index === i
                                  ? 'Retry this line'
                                  : 'Play this line'
                            }
                            onClick={() => handlePlayLine(line as DialogueLine, i)}
                            className="min-h-[36px] text-[11px] font-bold text-[#566664] hover:text-[#0F4C45] flex items-center gap-1 cursor-pointer"
                          >
                            {playLineStatus?.index === i && playLineStatus.phase === 'loading' ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Loading… tap to stop</span>
                              </>
                            ) : playLineStatus?.index === i && playLineStatus.phase === 'playing' ? (
                              <>
                                <Square className="w-3 h-3" />
                                <span>Playing… tap to stop</span>
                              </>
                            ) : playLineStatus?.index === i && playLineStatus.phase === 'error' ? (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                <span>Retry line</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3 h-3" />
                                <span>Play Line</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="text-[#0E1F1E] dark:text-slate-200 leading-relaxed">{line.text}</p>
                        {playLineStatus?.index === i && playLineStatus.phase === 'error' && (
                          <p
                            role="alert"
                            data-testid={`practice-play-line-error-${i}`}
                            className="text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                          >
                            {playLineStatus.message}{' '}
                            <button
                              type="button"
                              className="min-h-[32px] font-bold underline cursor-pointer"
                              onClick={() => handlePlayLine(line as DialogueLine, i)}
                            >
                              Retry line
                            </button>
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#566664] dark:text-slate-300">
                  Transcript unlocked! Click <strong>Show Transcript</strong> above to review every spoken line in Part {activePart}.
                </p>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
