import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  HelpCircle,
  Lightbulb,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  UserCheck,
  Volume2
} from 'lucide-react';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';
import { speakBritish, stopSpeech } from '../../utils/britishVoice';
import { getStoredSessionToken } from '../../services/authService';
import {
  evaluateSingleSpeakingTurn,
  evaluateSpeakingSession
} from '../../services/SpeakingEvaluationService';
import {
  AcousticTelemetry,
  InstantSpeakingFeedback,
  SpeakingPart
} from '../../types/speakingTypes';
import {
  buildSpeakingAnswerRecord,
  formatSpeakingClock,
  getSpeakingModeSets,
  SPEAKING_HUMAN_EXAMINER_DISCLOSURE,
  SpeakingModeSet
} from '../../utils/speakingModeContent';
import {
  blobToBase64,
  LiveAcousticSnapshot,
  SpeakingAcousticMonitor,
  startSpeakingAcousticMonitor
} from '../../utils/speakingAudioAnalyzer';
import { buildEnrichedSpeakingResults } from '../../utils/speakingResultsFeedback';
import { SpeakingResultsBreakdown } from './SpeakingResultsBreakdown';

interface SpeakingPracticeModeProps {
  onShowToast?: (msg: string) => void;
  onBack?: () => void;
  initialSetId?: string;
}

interface PracticeTurnResult {
  questionId: string;
  part: SpeakingPart;
  topic: string;
  questionText: string;
  transcript: string;
  durationSec: number;
  wordCount: number;
  audioUrl: string | null;
  audioBytes: number;
  audioBlob?: Blob | null;
  pauseCount?: number | null;
  longPauseCount?: number | null;
  clarityScore?: number;
  acousticMetrics?: AcousticTelemetry;
  sampleAnswer?: string;
  sampleKeyPhrases?: string[];
  mispronouncedWords?: Array<{
    word: string;
    observedIssue: string;
    ipaTarget: string;
    fixTipBn?: string;
  }>;
  aiPronunciationBand?: number | null;
  aiPronunciationSummary?: string;
  feedback?: InstantSpeakingFeedback | null;
}

export const SpeakingPracticeMode: React.FC<SpeakingPracticeModeProps> = ({
  onBack,
  initialSetId
}) => {
  const sets = useMemo(() => getSpeakingModeSets(), []);
  const [selectedSetId, setSelectedSetId] = useState<string>(() => {
    if (initialSetId && sets.some((s) => s.id === initialSetId)) return initialSetId;
    return sets[0]?.id || 'spk_tech';
  });

  const activeSet: SpeakingModeSet = useMemo(
    () => sets.find((s) => s.id === selectedSetId) || sets[0],
    [sets, selectedSetId]
  );

  const [activePart, setActivePart] = useState<SpeakingPart>(1);
  const [part1Index, setPart1Index] = useState<number>(0);
  const [part3Index, setPart3Index] = useState<number>(0);

  // Untimed study clock (optional, hideable, zero exam pressure)
  const [showStudyClock, setShowStudyClock] = useState<boolean>(false);
  const [studyElapsedSec, setStudyElapsedSec] = useState<number>(0);

  // Optional Part 2 free-pacing helper timers (user can start/pause/reset anytime)
  const [part2GuidePhase, setPart2GuidePhase] = useState<'prep' | 'talk'>('prep');
  const [part2GuideSec, setPart2GuideSec] = useState<number>(0);
  const [part2GuideRunning, setPart2GuideRunning] = useState<boolean>(false);
  const [showPart2Outline, setShowPart2Outline] = useState<boolean>(true);
  const [practiceNotes, setPracticeNotes] = useState<string>('');

  // Voice recording state (no typed answers as speech)
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isExaminerSpeaking, setIsExaminerSpeaking] = useState<boolean>(false);
  const [recordingSec, setRecordingSec] = useState<number>(0);
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [micError, setMicError] = useState<string | null>(null);
  const [isCheckingFeedback, setIsCheckingFeedback] = useState<boolean>(false);

  // Per-question saved attempts (unlimited retakes permitted)
  const [attemptsByKey, setAttemptsByKey] = useState<Record<string, PracticeTurnResult>>({});

  const liveTranscriptRef = useRef<string>('');
  const recordingSecRef = useRef<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);
  const acousticMonitorRef = useRef<SpeakingAcousticMonitor | null>(null);
  const { overlayClassName } = useFullScreenSection(true);

  const currentQuestionInfo = useMemo(() => {
    if (activePart === 1) {
      const q = activeSet.part1Questions[part1Index] || activeSet.part1Questions[0];
      return {
        key: q.id,
        part: 1 as SpeakingPart,
        topic: q.topic,
        questionText: q.question,
        examinerTip: q.examinerTip,
        sampleAnswer: q.sampleAnswer,
        keyPhrases: q.keyPhrases
      };
    }
    if (activePart === 2) {
      const c = activeSet.part2CueCard;
      return {
        key: c.id,
        part: 2 as SpeakingPart,
        topic: c.topic,
        questionText: c.prompt,
        examinerTip: c.examinerTip,
        bulletPoints: c.bulletPoints,
        sampleAnswer: c.sampleAnswer,
        keyPhrases: c.keyPhrases
      };
    }
    const q = activeSet.part3Questions[part3Index] || activeSet.part3Questions[0];
    return {
      key: q.id,
      part: 3 as SpeakingPart,
      topic: q.topic,
      questionText: q.question,
      examinerTip: q.examinerTip,
      sampleAnswer: q.sampleAnswer,
      keyPhrases: q.keyPhrases
    };
  }, [activePart, activeSet, part1Index, part3Index]);

  const currentAttempt = attemptsByKey[currentQuestionInfo.key] || null;

  const livePaceMetrics = useMemo(() => {
    const textSource = isRecording
      ? liveTranscript
      : currentAttempt?.transcript || '';
    const cleanText = textSource.trim();
    const words = cleanText ? cleanText.split(/\s+/).filter(Boolean).length : 0;
    const elapsed = isRecording ? recordingSec : currentAttempt?.durationSec || 0;
    const wpm = elapsed >= 3 && words > 0 ? Math.round((words / elapsed) * 60) : 0;
    const fillerMatches = cleanText.match(/\b(um+|uh+|er+|ah+|like|you know|actually|basically)\b/gi);
    const fillerCount = fillerMatches ? fillerMatches.length : 0;

    let paceStatus = 'Speak clearly at 120–150 WPM';
    let paceToneClass = 'text-[#566664] dark:text-[#96B0AC]';
    if (wpm > 0) {
      if (wpm >= 120 && wpm <= 155) {
        paceStatus = 'Ideal Examiner Pace (120–155 WPM)';
        paceToneClass = 'text-emerald-700 dark:text-emerald-300';
      } else if (wpm > 155) {
        paceStatus = 'Fast Pace (>155 WPM) — pause between clauses';
        paceToneClass = 'text-amber-700 dark:text-amber-300';
      } else {
        paceStatus = 'Measured / Slow (<120 WPM) — extend ideas smoothly';
        paceToneClass = 'text-sky-700 dark:text-sky-300';
      }
    }
    return { words, wpm, fillerCount, paceStatus, paceToneClass };
  }, [currentAttempt?.durationSec, currentAttempt?.transcript, isRecording, liveTranscript, recordingSec]);

  // Optional untimed elapsed clock
  useEffect(() => {
    const id = window.setInterval(() => {
      setStudyElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Optional Part 2 helper stopwatch (no cutoff, purely informational)
  useEffect(() => {
    if (!part2GuideRunning) return;
    const id = window.setInterval(() => {
      setPart2GuideSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [part2GuideRunning]);

  // Active recording elapsed timer
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      recordingSecRef.current += 1;
      setRecordingSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const stopPracticeCapture = useCallback(async () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }

    const acousticSnapshot: LiveAcousticSnapshot = acousticMonitorRef.current
      ? acousticMonitorRef.current.stop()
      : { pauseCount: null, longPauseCount: null, activeSpeechMs: 0 };
    acousticMonitorRef.current = null;

    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    let audioUrl: string | null = null;
    let audioBytes = 0;
    let audioBlob: Blob | null = null;

    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 600);
        recorder.onstop = () => {
          window.clearTimeout(timer);
          const blob = new Blob(recordedChunksRef.current, {
            type: recorder.mimeType || 'audio/webm'
          });
          if (blob.size > 0) {
            audioUrl = URL.createObjectURL(blob);
            audioBytes = blob.size;
            audioBlob = blob;
          }
          resolve();
        };
        try {
          recorder.stop();
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }

    setIsRecording(false);
    return {
      transcript: liveTranscriptRef.current.trim(),
      durationSec: Math.max(1, recordingSecRef.current),
      audioUrl,
      audioBytes,
      audioBlob,
      acoustic: acousticSnapshot
    };
  }, []);

  useEffect(() => {
    return () => {
      stopSpeech();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handlePlayPromptAudio = (text: string) => {
    stopSpeech();
    setIsExaminerSpeaking(true);
    speakBritish(text, {
      rate: 0.96,
      speakerId: 'speaker_04',
      gender: 'male',
      onStart: () => setIsExaminerSpeaking(true),
      onEnd: () => setIsExaminerSpeaking(false),
      onError: () => setIsExaminerSpeaking(false)
    });
  };

  const handleStartPracticeRecording = async () => {
    stopSpeech();
    setIsExaminerSpeaking(false);
    setMicError(null);
    recordedChunksRef.current = [];
    liveTranscriptRef.current = '';
    setLiveTranscript('');
    recordingSecRef.current = 0;
    setRecordingSec(0);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicError(
        'Microphone recording is unavailable in this browser. Speaking answers must be spoken aloud.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      acousticMonitorRef.current = startSpeakingAcousticMonitor(stream);
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
      };

      if (typeof window !== 'undefined') {
        const SpeechRec =
          (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (SpeechRec) {
          try {
            const rec = new SpeechRec();
            rec.continuous = true;
            rec.interimResults = true;
            rec.lang = 'en-GB';
            rec.onresult = (event: any) => {
              let full = '';
              for (let i = 0; i < event.results.length; i++) {
                full += event.results[i][0].transcript + ' ';
              }
              const cleaned = full.trim();
              if (cleaned) {
                liveTranscriptRef.current = cleaned;
                setLiveTranscript(cleaned);
              }
            };
            rec.start();
            recognitionRef.current = rec;
          } catch {}
        }
      }

      recorder.start(250);
      setIsRecording(true);
    } catch {
      setMicError(
        'Microphone permission denied or no microphone detected. Enable your microphone to record spoken answers.'
      );
    }
  };

  const handleStopAndSaveAnswer = async () => {
    const capture = await stopPracticeCapture();
    const record = buildSpeakingAnswerRecord({
      questionId: currentQuestionInfo.key,
      part: currentQuestionInfo.part,
      topic: currentQuestionInfo.topic,
      questionText: currentQuestionInfo.questionText,
      transcript: capture.transcript,
      durationSec: capture.durationSec,
      pauseCount: capture.acoustic.pauseCount,
      longPauseCount: capture.acoustic.longPauseCount,
      clarityScore: capture.acoustic.clarityScore,
      acousticMetrics: capture.acoustic.acousticMetrics
    });

    setAttemptsByKey((prev) => ({
      ...prev,
      [currentQuestionInfo.key]: {
        questionId: currentQuestionInfo.key,
        part: currentQuestionInfo.part,
        topic: currentQuestionInfo.topic,
        questionText: currentQuestionInfo.questionText,
        transcript: record.transcript,
        durationSec: record.durationSec,
        wordCount: record.wordCount,
        audioUrl: capture.audioUrl,
        audioBytes: capture.audioBytes,
        audioBlob: capture.audioBlob,
        pauseCount: record.pauseCount,
        longPauseCount: record.longPauseCount,
        clarityScore: record.clarityScore,
        acousticMetrics: record.acousticMetrics,
        sampleAnswer: currentQuestionInfo.sampleAnswer,
        sampleKeyPhrases: currentQuestionInfo.keyPhrases,
        feedback: null
      }
    }));
  };

  const handleRetakeQuestion = (targetKey?: string) => {
    stopSpeech();
    if (isRecording) {
      void stopPracticeCapture();
    }
    const keyToClear = targetKey || currentQuestionInfo.key;
    setAttemptsByKey((prev) => {
      const copy = { ...prev };
      delete copy[keyToClear];
      return copy;
    });
    if (!targetKey || targetKey === currentQuestionInfo.key) {
      liveTranscriptRef.current = '';
      setLiveTranscript('');
      setRecordingSec(0);
      setMicError(null);
    }
  };

  const handleCheckAIFeedback = async () => {
    if (!currentAttempt) return;
    setIsCheckingFeedback(true);
    try {
      const record = buildSpeakingAnswerRecord({
        questionId: currentQuestionInfo.key,
        part: currentQuestionInfo.part,
        topic: currentQuestionInfo.topic,
        questionText: currentQuestionInfo.questionText,
        transcript: currentAttempt.transcript,
        durationSec: currentAttempt.durationSec,
        pauseCount: currentAttempt.pauseCount,
        longPauseCount: currentAttempt.longPauseCount,
        clarityScore: currentAttempt.clarityScore,
        acousticMetrics: currentAttempt.acousticMetrics
      });

      const turnPromise = evaluateSingleSpeakingTurn(
        record,
        currentQuestionInfo.part === 2 ? activeSet.part2CueCard.bulletPoints : []
      );

      let pronunciationPromise: Promise<any> = Promise.resolve(null);
      if (
        currentAttempt.audioBytes > 0 &&
        currentAttempt.audioBlob &&
        currentAttempt.audioBlob.size > 1000 &&
        currentAttempt.wordCount >= 5
      ) {
        const token = getStoredSessionToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        pronunciationPromise = blobToBase64(currentAttempt.audioBlob)
          .then((audioBase64) => {
            if (!audioBase64 || audioBase64.length < 200) return null;
            return fetch('/api/evaluate-pronunciation', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                audioBase64,
                mimeType: currentAttempt.audioBlob?.type || 'audio/webm',
                transcript: currentAttempt.transcript,
                prompt: currentQuestionInfo.questionText
              })
            }).then(async (r) => (r.ok ? r.json() : null));
          })
          .catch(() => null);
      }

      const [feedback, pronData] = await Promise.all([turnPromise, pronunciationPromise]);

      setAttemptsByKey((prev) => ({
        ...prev,
        [currentQuestionInfo.key]: {
          ...prev[currentQuestionInfo.key],
          feedback,
          aiPronunciationBand:
            pronData?.ok &&
            pronData?.acousticEvidenceVerified &&
            typeof pronData?.pronunciationBand === 'number'
              ? pronData.pronunciationBand
              : prev[currentQuestionInfo.key]?.aiPronunciationBand,
          aiPronunciationSummary:
            typeof pronData?.claritySummaryEn === 'string' ? pronData.claritySummaryEn : undefined,
          mispronouncedWords: Array.isArray(pronData?.mispronouncedWords)
            ? pronData.mispronouncedWords
            : undefined
        }
      }));
    } finally {
      setIsCheckingFeedback(false);
    }
  };

  const handleSwitchSet = async (nextId: string) => {
    if (isRecording) await stopPracticeCapture();
    stopSpeech();
    setSelectedSetId(nextId);
    setActivePart(1);
    setPart1Index(0);
    setPart3Index(0);
    setAttemptsByKey({});
    setPracticeNotes('');
    setLiveTranscript('');
    setPart2GuideRunning(false);
    setPart2GuideSec(0);
  };

  const handleResetSet = async () => {
    if (isRecording) await stopPracticeCapture();
    stopSpeech();
    setAttemptsByKey({});
    setLiveTranscript('');
    setPracticeNotes('');
    setPart2GuideRunning(false);
    setPart2GuideSec(0);
  };

  return (
    <div
      data-testid="speaking-practice-mode-screen"
      className={`${overlayClassName} min-h-screen w-full bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] flex flex-col font-sans`}
    >
      {/* Top Practice Header */}
      <header className="w-full h-14 bg-white dark:bg-[#11201E] border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                void stopPracticeCapture().then(() => onBack());
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <span className="px-2.5 py-0.5 rounded bg-[#F4A62A] text-[#0E1F1E] text-[11px] font-mono font-bold uppercase tracking-wider shrink-0">
            Practice
          </span>
          <span className="text-xs sm:text-sm font-semibold text-[#566664] dark:text-slate-300 truncate">
            Untimed practice with retakes and tips — not a timed exam
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {showStudyClock && (
            <span className="px-2.5 py-1 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 font-mono text-xs font-semibold tabular-nums">
              {formatSpeakingClock(studyElapsedSec)}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowStudyClock((v) => !v)}
            className="px-3 py-1.5 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {showStudyClock ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showStudyClock ? 'Hide Timer' : 'Show Timer'}</span>
          </button>
        </div>
      </header>

      {/* Honest Face-to-Face Reminder Bar */}
      <div className="w-full bg-[#EEF3F1] dark:bg-[#162724] border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 px-4 sm:px-6 py-2 text-xs text-[#0E1F1E] dark:text-slate-200 shrink-0">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A] shrink-0" />
            <span>
              <strong>Untimed Practice:</strong> {SPEAKING_HUMAN_EXAMINER_DISCLOSURE} Use retakes and tips below to build fluency at your own pace.
            </span>
          </div>
          <span className="text-[11px] font-mono font-semibold text-[#0F4C45] dark:text-[#F4A62A]">
            Unlimited Retakes Enabled
          </span>
        </div>
      </div>

      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-5xl mx-auto space-y-5">
          {/* Controls Strip: Set Selector + Part Switcher + Reset */}
          <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              {([1, 2, 3] as SpeakingPart[]).map((partNum) => (
                <button
                  key={partNum}
                  type="button"
                  data-testid={`speaking-practice-part-${partNum}`}
                  onClick={() => setActivePart(partNum)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                    activePart === partNum
                      ? 'bg-[#0F4C45] text-white'
                      : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-slate-200 hover:border-[#0F4C45] border border-[#D3DDDA] dark:border-[#1F8A70]/30'
                  }`}
                >
                  {partNum === 1
                    ? 'Part 1 · Familiar Topics'
                    : partNum === 2
                    ? 'Part 2 · Task Card'
                    : 'Part 3 · Discussion'}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select Practice Speaking Set"
                value={selectedSetId}
                onChange={(e) => void handleSwitchSet(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold outline-none cursor-pointer"
              >
                {sets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} · {s.topicName}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void handleResetSet()}
                className="px-3 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Set</span>
              </button>
            </div>
          </div>

          {/* Free Question Chips for Part 1 & Part 3 */}
          {activePart !== 2 && (
            <div className="flex flex-wrap items-center gap-2">
              {(activePart === 1 ? activeSet.part1Questions : activeSet.part3Questions).map(
                (q, idx) => {
                  const isActive =
                    activePart === 1 ? part1Index === idx : part3Index === idx;
                  const isRecorded = Boolean(attemptsByKey[q.id]);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() =>
                        activePart === 1 ? setPart1Index(idx) : setPart3Index(idx)
                      }
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                        isActive
                          ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                          : isRecorded
                          ? 'bg-[#EEF3F1] dark:bg-[#11201E] text-[#0F4C45] dark:text-[#F4A62A] border-[#0F4C45]/40'
                          : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/30'
                      }`}
                    >
                      <span>Question {idx + 1}</span>
                      {isRecorded && <CheckCircle2 className="w-3.5 h-3.5" />}
                    </button>
                  );
                }
              )}
            </div>
          )}

          {/* Main Workspace Grid: Question + Voice Recorder Left, Tips & Structure Right */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left 7 Cols: Prompt + Voice Recorder */}
            <div className="lg:col-span-7 space-y-5">
              <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-6 space-y-4 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 pb-3">
                  <div>
                    <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                      {activePart === 1
                        ? `Part 1 · Familiar Topic (${currentQuestionInfo.topic})`
                        : activePart === 2
                        ? `Part 2 · Candidate Task Card (${currentQuestionInfo.topic})`
                        : `Part 3 · Abstract Discussion (${currentQuestionInfo.topic})`}
                    </div>
                    <h2 className="font-display text-lg sm:text-xl font-bold mt-1 leading-snug">
                      {currentQuestionInfo.questionText}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => handlePlayPromptAudio(currentQuestionInfo.questionText)}
                    className="px-3 py-1.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Volume2 className={`w-3.5 h-3.5 ${isExaminerSpeaking ? 'animate-pulse text-[#0F4C45]' : ''}`} />
                    <span>Listen to Prompt</span>
                  </button>
                </div>

                {/* Part 2 Bullets + Free Pacing Stopwatch */}
                {activePart === 2 && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-2 text-xs sm:text-sm">
                      <div className="font-semibold text-[#566664] dark:text-slate-300">
                        You should say:
                      </div>
                      <ul className="list-disc pl-5 space-y-1">
                        {activeSet.part2CueCard.bulletPoints.map((b, i) => (
                          <li key={i}>{b}</li>
                        ))}
                      </ul>
                    </div>

                    {/* Optional Part 2 Prep/Talk Pacing Guide (Untimed — Full Control) */}
                    <div className="p-3.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                        <span className="font-semibold">
                          Optional Pacing Guide ({part2GuidePhase === 'prep' ? '1m Prep Target' : '2m Talk Target'}):
                        </span>
                        <span className="font-mono font-bold tabular-nums">
                          {formatSpeakingClock(part2GuideSec)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPart2GuidePhase((p) => (p === 'prep' ? 'talk' : 'prep'));
                            setPart2GuideSec(0);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 font-semibold cursor-pointer"
                        >
                          Switch to {part2GuidePhase === 'prep' ? '2m Talk' : '1m Prep'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPart2GuideRunning((r) => !r)}
                          className="px-2.5 py-1 rounded-lg bg-[#0F4C45] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {part2GuideRunning ? (
                            <>
                              <Pause className="w-3 h-3" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3 h-3" />
                              <span>Start Guide</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#566664] dark:text-slate-300">
                        Brainstorm Notes (Optional Cue Card Keywords Only)
                      </label>
                      <textarea
                        rows={3}
                        value={practiceNotes}
                        onChange={(e) => setPracticeNotes(e.target.value)}
                        placeholder="Jot optional bullet ideas before recording..."
                        className="w-full p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-[#0F4C45]"
                      />
                    </div>
                  </div>
                )}

                {/* Voice Recorder Console (Voice Only + Retake Allowed in Untimed Practice) */}
                <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      {isRecording ? (
                        <span className="inline-flex items-center gap-2 text-rose-700 dark:text-rose-400">
                          <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                          <span>Recording spoken answer ({formatSpeakingClock(recordingSec)})</span>
                        </span>
                      ) : currentAttempt ? (
                        <span className="text-[#0F4C45] dark:text-[#F4A62A]">
                          Answer recorded ({formatSpeakingClock(currentAttempt.durationSec)} ·{' '}
                          {currentAttempt.wordCount} words)
                        </span>
                      ) : (
                        <span className="text-[#566664] dark:text-slate-300">
                          Ready to record — speak aloud (no typed answers as speech)
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isRecording && !currentAttempt && (
                        <button
                          type="button"
                          data-testid="speaking-practice-record-btn"
                          onClick={() => void handleStartPracticeRecording()}
                          className="px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>Start Recording</span>
                        </button>
                      )}

                      {isRecording && (
                        <button
                          type="button"
                          data-testid="speaking-practice-stop-btn"
                          onClick={() => void handleStopAndSaveAnswer()}
                          className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5" />
                          <span>Stop &amp; Save Answer</span>
                        </button>
                      )}

                      {!isRecording && currentAttempt && (
                        <>
                          <button
                            type="button"
                            data-testid="speaking-practice-retake-btn"
                            onClick={() => handleRetakeQuestion()}
                            className="px-3.5 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Retake Answer</span>
                          </button>

                          <button
                            type="button"
                            data-testid="speaking-practice-feedback-btn"
                            disabled={isCheckingFeedback}
                            onClick={() => void handleCheckAIFeedback()}
                            className="px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
                            <span>
                              {isCheckingFeedback ? 'Reviewing...' : 'Get AI Practice Feedback'}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {micError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-300 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{micError}</span>
                    </div>
                  )}

                  {currentAttempt?.audioUrl && (
                    <audio src={currentAttempt.audioUrl} controls className="w-full h-8" />
                  )}

                  {(isRecording || currentAttempt) && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                        <span>
                          Pace:{' '}
                          <strong className="text-[#0E1F1E] dark:text-[#EEF3F1]">
                            {livePaceMetrics.wpm > 0 ? `${livePaceMetrics.wpm} WPM` : 'Listening...'}
                          </strong>
                        </span>
                        <span className="opacity-40">·</span>
                        <span>Words: {livePaceMetrics.words}</span>
                        <span className="opacity-40">·</span>
                        <span>Fillers: {livePaceMetrics.fillerCount}</span>
                      </div>
                      <span className={`font-semibold ${livePaceMetrics.paceToneClass}`}>
                        {livePaceMetrics.paceStatus}
                      </span>
                    </div>
                  )}

                  <div className="p-3 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/20 text-xs sm:text-sm min-h-[70px]">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400 mb-1">
                      Captured Speech Transcript (Read-Only)
                    </div>
                    {isRecording ? (
                      <p className="leading-relaxed">
                        {liveTranscript || 'Listening to microphone...'}
                      </p>
                    ) : currentAttempt ? (
                      <p className="leading-relaxed">
                        {currentAttempt.transcript ||
                          (currentAttempt.audioBytes > 0
                            ? `Audio captured (${Math.max(1, Math.round(currentAttempt.audioBytes / 1024))} KB).`
                            : 'No speech transcript captured.')}
                      </p>
                    ) : (
                      <p className="italic text-[#566664] dark:text-slate-400">
                        Press Start Recording to answer this question orally.
                      </p>
                    )}
                  </div>
                </div>

                {/* Practice Question Per-Criterion Breakdown + Word-for-Word Transcript & Sample Comparison */}
                {currentAttempt && (currentAttempt.feedback || currentAttempt.wordCount > 0 || currentAttempt.audioBytes > 0) && (() => {
                  const rec = buildSpeakingAnswerRecord({
                    questionId: currentQuestionInfo.key,
                    part: currentQuestionInfo.part,
                    topic: currentQuestionInfo.topic,
                    questionText: currentQuestionInfo.questionText,
                    transcript: currentAttempt.transcript,
                    durationSec: currentAttempt.durationSec,
                    pauseCount: currentAttempt.pauseCount,
                    longPauseCount: currentAttempt.longPauseCount,
                    clarityScore: currentAttempt.clarityScore,
                    acousticMetrics: currentAttempt.acousticMetrics
                  });
                  const localTurnReport = evaluateSpeakingSession([rec]);
                  const aiFb = currentAttempt.feedback;
                  const enrichedTurn = buildEnrichedSpeakingResults({
                    turns: [
                      {
                        record: rec,
                        audioUrl: currentAttempt.audioUrl,
                        audioBytes: currentAttempt.audioBytes,
                        sampleAnswer: currentAttempt.sampleAnswer || currentQuestionInfo.sampleAnswer,
                        sampleKeyPhrases:
                          currentAttempt.sampleKeyPhrases || currentQuestionInfo.keyPhrases,
                        aiGrammaticalErrors: aiFb?.grammaticalErrors,
                        mispronouncedWords: currentAttempt.mispronouncedWords
                      }
                    ],
                    baseReport: localTurnReport,
                    aiOverride: {
                      fluencyBand:
                        typeof aiFb?.criteria?.fc === 'number' ? aiFb.criteria.fc : undefined,
                      lexicalBand:
                        typeof aiFb?.criteria?.lr === 'number' ? aiFb.criteria.lr : undefined,
                      grammarBand:
                        typeof aiFb?.criteria?.gra === 'number' ? aiFb.criteria.gra : undefined,
                      pronunciationBand:
                        typeof currentAttempt.aiPronunciationBand === 'number'
                          ? currentAttempt.aiPronunciationBand
                          : undefined,
                      pronunciationSummary: currentAttempt.aiPronunciationSummary,
                      grammaticalErrors: aiFb?.grammaticalErrors
                    }
                  });
                  return (
                    <div
                      data-testid="speaking-practice-ai-feedback"
                      className="pt-3 border-t border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-4"
                    >
                      <SpeakingResultsBreakdown
                        allowRetake={true}
                        onRetakeTurn={(qId) => handleRetakeQuestion(qId)}
                        title="Practice Question Criteria & Sample Comparison"
                        subtitle="Untimed practice review — inspect your exact transcript moments, compare the Band 8 sample answer, and retake anytime."
                        results={enrichedTurn}
                      />

                      {aiFb?.feedbackEn && (
                        <div className="p-4 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#0F4C45]/30 space-y-2 text-xs sm:text-sm">
                          <div className="font-bold text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{aiFb.feedbackTitle}</span>
                          </div>
                          <p className="leading-relaxed">{aiFb.feedbackEn}</p>
                          {aiFb.actionableTips?.length > 0 && (
                            <ul className="list-disc pl-5 space-y-1 text-xs text-[#566664] dark:text-slate-300">
                              {aiFb.actionableTips.map((tip, i) => (
                                <li key={i}>{tip}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>
            </div>

            {/* Right 5 Cols: Examiner Tips & Practice Guidance (Visible in Practice Mode Only) */}
            <aside className="lg:col-span-5 space-y-4">
              <section
                data-testid="speaking-practice-tips-card"
                className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 space-y-3 shadow-2xs"
              >
                <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#B45309] dark:text-[#F4A62A]">
                  <Lightbulb className="w-4 h-4" />
                  <span>Examiner Tip (Practice Mode Aid)</span>
                </div>
                <p className="text-xs sm:text-sm leading-relaxed text-[#0E1F1E] dark:text-slate-200 bg-[#FEF6E6] dark:bg-[#0B1514] border border-[#F4A62A]/40 rounded-xl p-3.5">
                  {currentQuestionInfo.examinerTip}
                </p>
              </section>

              <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 space-y-3 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setShowPart2Outline((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4" />
                    <span>Part 2 Band 8 Response Structure</span>
                  </span>
                  <span>{showPart2Outline ? 'Hide' : 'Show'}</span>
                </button>

                {showPart2Outline && (
                  <ol className="list-decimal pl-5 space-y-2 text-xs text-[#566664] dark:text-slate-300 leading-relaxed">
                    {activeSet.part2CueCard.sampleOutline.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                )}
              </section>

              <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 space-y-2 text-xs text-[#566664] dark:text-slate-300">
                <div className="font-bold text-[#0E1F1E] dark:text-white flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                  <span>Practice vs. Exam Simulation</span>
                </div>
                <p className="leading-relaxed">
                  Unlike <strong>CD Exam Mock Test (Practice Simulation)</strong>, this untimed Practice room lets you replay questions, check tips, and retake spoken answers as often as you want before sitting a timed simulation.
                </p>
              </section>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
};
