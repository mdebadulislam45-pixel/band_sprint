import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RecognitionRestartGuard,
  TranscriptAccumulator,
  micStreamConstraints,
  recognitionResultsFromEvent
} from '../../utils/micCapture';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Mic,
  ShieldCheck,
  Square,
  UserCheck,
  Volume2
} from 'lucide-react';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';
import { speakBritish, stopSpeech } from '../../utils/britishVoice';
import { getStoredSessionToken } from '../../services/authService';
import { firebaseSyncService } from '../../services/firebaseSyncService';
import { evaluateSpeakingSession } from '../../services/SpeakingEvaluationService';
import { audioBlobToEvidence } from '../../utils/speakingAudioEvidence';
import {
  assessRecordedAudioBlob,
  createSpeakingMediaRecorder,
  mapSpeakingMicError,
  mapSpeechRecognitionError
} from '../../utils/speakingRecorder';
import {
  DetailedGrammarError,
  SpeakingAnswerRecord,
  SpeakingEvaluationReport
} from '../../types/speakingTypes';
import {
  buildSpeakingAnswerRecord,
  formatSpeakingClock,
  getSpeakingModeSets,
  SPEAKING_HUMAN_EXAMINER_DISCLOSURE,
  SPEAKING_PART1_DURATION_SEC,
  SPEAKING_PART2_PREP_SEC,
  SPEAKING_PART2_TALK_SEC,
  SPEAKING_PART3_DURATION_SEC,
  SpeakingModeSet
} from '../../utils/speakingModeContent';
import {
  blobToBase64,
  LiveAcousticSnapshot,
  SpeakingAcousticMonitor,
  startSpeakingAcousticMonitor
} from '../../utils/speakingAudioAnalyzer';
import {
  buildEnrichedSpeakingResults,
  SpeakingAiSummaryOverride
} from '../../utils/speakingResultsFeedback';
import { SpeakingResultsBreakdown } from './SpeakingResultsBreakdown';
import { MockSetCardsPicker } from '../common/MockSetCardsPicker';
import { loadLastLabSetId, saveLastLabSetId } from '../../utils/practiceLabDrafts';
import {
  canRepeatSpeakingQuestion,
  shouldShowLiveSpeakingTranscript,
  shouldShowSpeakingQuestionText
} from '../../utils/examIntegrity';

interface SpeakingExamMockModeProps {
  onShowToast?: (msg: string) => void;
  onBack?: () => void;
  initialSetId?: string;
}

type SimulationStage =
  | 'briefing'
  | 'part1'
  | 'part2_prep'
  | 'part2_speak'
  | 'part3'
  | 'result';

interface RecordedStageResponse {
  record: SpeakingAnswerRecord;
  audioUrl: string | null;
  audioBytes: number;
  audioBlob?: Blob | null;
  sampleAnswer?: string;
  sampleKeyPhrases?: string[];
}

export const SpeakingExamMockMode: React.FC<SpeakingExamMockModeProps> = ({
  onBack,
  initialSetId
}) => {
  const sets = useMemo(() => getSpeakingModeSets(), []);
  const [selectedSetId, setSelectedSetId] = useState<string>(() => {
    if (initialSetId && sets.some((s) => s.id === initialSetId)) return initialSetId;
    const saved = loadLastLabSetId('speaking_exam');
    if (saved && sets.some((s) => s.id === saved)) return saved;
    return sets[0]?.id || 'spk_tech';
  });

  useEffect(() => {
    saveLastLabSetId('speaking_exam', selectedSetId);
  }, [selectedSetId]);

  const activeSet: SpeakingModeSet = useMemo(
    () => sets.find((s) => s.id === selectedSetId) || sets[0],
    [sets, selectedSetId]
  );

  const [stage, setStage] = useState<SimulationStage>('briefing');
  const [part1Index, setPart1Index] = useState<number>(0);
  const [part3Index, setPart3Index] = useState<number>(0);

  // Authentic IELTS stage timers
  const [part1SecondsLeft, setPart1SecondsLeft] = useState<number>(SPEAKING_PART1_DURATION_SEC);
  const [prepSecondsLeft, setPrepSecondsLeft] = useState<number>(SPEAKING_PART2_PREP_SEC);
  const [talkSecondsLeft, setTalkSecondsLeft] = useState<number>(SPEAKING_PART2_TALK_SEC);
  const [part3SecondsLeft, setPart3SecondsLeft] = useState<number>(SPEAKING_PART3_DURATION_SEC);
  const [examinerStopNotice, setExaminerStopNotice] = useState<string | null>(null);

  // Institutional Human Examiner Role voice status (no cartoon avatar, no pick-your-examiner screen)
  const [isExaminerSpeaking, setIsExaminerSpeaking] = useState<boolean>(false);
  const [, setActiveExaminerUtterance] = useState<string>(''); // speech state only; captions are never rendered in strict exam
  // Strict exam: the examiner repeats a Part 1/3 question at most once
  // per question (real-interview behaviour), never unlimited replay.
  const [questionRepeatsUsed, setQuestionRepeatsUsed] = useState<Record<string, number>>({});
  const currentQuestionKey =
    stage === 'part1' ? `part1-${part1Index}` : stage === 'part3' ? `part3-${part3Index}` : '';
  const repeatsUsedForCurrent = questionRepeatsUsed[currentQuestionKey] || 0;
  const canRepeatCurrentQuestion = canRepeatSpeakingQuestion(repeatsUsedForCurrent);
  // This room is always the strict CD Exam Mock; live transcript/captions
  // and Part 1/3 question text belong to labelled untimed Practice.
  const showLiveTranscript = shouldShowLiveSpeakingTranscript('cd_exam');

  // Hardware & strictly voice-only capture state (zero typed answers as speech)
  const [micPermission, setMicPermission] = useState<'unchecked' | 'granted' | 'denied' | 'unsupported'>('unchecked');
  const [micError, setMicError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [turnElapsedSec, setTurnElapsedSec] = useState<number>(0);
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const liveTranscriptRef = useRef<string>('');
  const turnStartTimeRef = useRef<number>(Date.now());
  const turnElapsedRef = useRef<number>(0);

  // Part 2 preparation scratchpad notes (strictly reference notes only — NEVER graded as speech)
  const [part2PrepNotes, setPart2PrepNotes] = useState<string>('');

  // Captured voice records (locked one-way progression; no retake on scored path)
  const [capturedResponses, setCapturedResponses] = useState<RecordedStageResponse[]>([]);
  const capturedResponsesRef = useRef<RecordedStageResponse[]>([]);
  const [isEvaluatingResult, setIsEvaluatingResult] = useState<boolean>(false);
  const [evaluationReport, setEvaluationReport] = useState<SpeakingEvaluationReport | null>(null);
  const [aiFeedbackSummary, setAiFeedbackSummary] = useState<string | null>(null);
  const [aiOverride, setAiOverride] = useState<SpeakingAiSummaryOverride>({});
  const [mispronouncedWords, setMispronouncedWords] = useState<
    Array<{ word: string; observedIssue: string; ipaTarget: string; fixTipBn?: string }>
  >([]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const createdBlobUrlsRef = useRef<Set<string>>(new Set());
  const recognitionRef = useRef<any>(null);
  const acousticMonitorRef = useRef<SpeakingAcousticMonitor | null>(null);
  const micStartingRef = useRef<boolean>(false);
  const transcriptAccumulatorRef = useRef(new TranscriptAccumulator());
  const recognitionGuardRef = useRef(new RecognitionRestartGuard());
  const micGenerationRef = useRef(0);
  const [micLevelRms, setMicLevelRms] = useState(0);
  const captureFailedRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const prepExpiredRef = useRef<boolean>(false);
  const talkExpiredRef = useRef<boolean>(false);
  const part1ExpiredRef = useRef<boolean>(false);
  const part3ExpiredRef = useRef<boolean>(false);
  const latestAudioRef = useRef<{ url: string | null; bytes: number; blob: Blob | null }>({
    url: null,
    bytes: 0,
    blob: null
  });
  const stageRef = useRef<SimulationStage>('briefing');

  const { overlayClassName } = useFullScreenSection(true);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  // Hide Barnaby throughout entire exam simulation lifecycle (including briefing & result screens)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = true;
      window.dispatchEvent(new Event('barnaby-float-hide'));
    }
    return () => {
      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = false;
        window.dispatchEvent(new Event('barnaby-float-show'));
      }
    };
  }, []);

  // Stop speech recognition cleanly without wiping transcript ref
  const stopVoiceCapture = useCallback(async (): Promise<{
    transcript: string;
    durationSec: number;
    audioUrl: string | null;
    audioBytes: number;
    audioBlob: Blob | null;
    acoustic: LiveAcousticSnapshot;
  }> => {
    micGenerationRef.current += 1;
    recognitionGuardRef.current.cancelPending();
    setMicLevelRms(0);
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

    let audioUrl: string | null = latestAudioRef.current.url;
    let audioBytes = latestAudioRef.current.bytes;
    let audioBlob: Blob | null = latestAudioRef.current.blob;

    if (recorder && recorder.state !== 'inactive') {
      const chunks = recordedChunksRef.current;
      const failed = captureFailedRef.current;
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          const type = recorder.mimeType || chunks[0]?.type || '';
          const blob = new Blob(chunks, type ? { type } : undefined);
          if (!failed && blob.size > 0) {
            audioUrl = URL.createObjectURL(blob);
            createdBlobUrlsRef.current.add(audioUrl);
            audioBytes = blob.size;
            audioBlob = blob;
            latestAudioRef.current = { url: audioUrl, bytes: audioBytes, blob };
          }
          resolve();
        };
        const timeout = window.setTimeout(finish, 600);
        recorder.onstop = () => {
          window.clearTimeout(timeout);
          finish();
        };
        try {
          recorder.stop();
        } catch {
          window.clearTimeout(timeout);
          finish();
        }
      });
      const assessment = assessRecordedAudioBlob(audioBlob);
      if (!assessment.usable) {
        setMicError(
          `${assessment.message} Typed answers are not permitted as speech in Exam Simulation.`
        );
      }
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    setIsRecording(false);
    return {
      transcript: liveTranscriptRef.current.trim(),
      durationSec: Math.max(1, turnElapsedRef.current),
      audioUrl,
      audioBytes,
      audioBlob,
      acoustic: acousticSnapshot
    };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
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
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      createdBlobUrlsRef.current.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      });
      createdBlobUrlsRef.current.clear();
    };
  }, []);

  // Speak institutional human examiner prompt (no pick-your-examiner persona, single neutral British voice)
  const speakExaminerLine = useCallback((text: string, onDone?: () => void) => {
    stopSpeech();
    setActiveExaminerUtterance(text);
    setIsExaminerSpeaking(true);
    let settled = false;
    const settle = () => {
      if (settled || !isMountedRef.current) return;
      settled = true;
      setIsExaminerSpeaking(false);
      onDone?.();
    };
    speakBritish(text, {
      rate: 0.95,
      speakerId: 'speaker_04',
      gender: 'male',
      onStart: () => {
        if (isMountedRef.current) setIsExaminerSpeaking(true);
      },
      onEnd: settle,
      onError: settle
    });
  }, []);

  // Start candidate microphone capture (voice-only — zero typed answers as speech)
  const startVoiceCapture = useCallback(async () => {
    if (micStartingRef.current || mediaRecorderRef.current) return;
    micStartingRef.current = true;
    const micGeneration = ++micGenerationRef.current;
    transcriptAccumulatorRef.current.reset();
    recognitionGuardRef.current.reset();
    captureFailedRef.current = false;
    stopSpeech();
    setIsExaminerSpeaking(false);
    setMicError(null);
    recordedChunksRef.current = [];
    latestAudioRef.current = { url: null, bytes: 0, blob: null };
    liveTranscriptRef.current = '';
    setLiveTranscript('');
    turnElapsedRef.current = 0;
    setTurnElapsedSec(0);
    turnStartTimeRef.current = Date.now();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      micStartingRef.current = false;
      setMicPermission('unsupported');
      setIsRecording(false);
      setMicError(
        'Microphone recording is not supported in this browser. Speaking Simulation requires a microphone; typed text is never accepted as speech.'
      );
      return;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia(micStreamConstraints());
      if (micGeneration !== micGenerationRef.current || !isMountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        micStartingRef.current = false;
        return;
      }
      mediaStreamRef.current = stream;
      acousticMonitorRef.current = startSpeakingAcousticMonitor(stream, {
        onLevel: (level) => setMicLevelRms(level)
      });
      setMicPermission('granted');

      const recorder = createSpeakingMediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onerror = () => {
        captureFailedRef.current = true;
        setIsRecording(false);
        setMicError(
          'Audio recording was interrupted. Check your microphone and record the answer again.'
        );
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
              const { fullText } = transcriptAccumulatorRef.current.ingest(
                recognitionResultsFromEvent(event)
              );
              recognitionGuardRef.current.noteResult();
              if (fullText) {
                liveTranscriptRef.current = fullText;
                setLiveTranscript(fullText);
              }
            };
            rec.onerror = (event: any) => {
              const info = mapSpeechRecognitionError(event?.error);
              if (info.message) setMicError(info.message);
              if (info.fatal) recognitionGuardRef.current.markFatal();
            };
            rec.onend = () => {
              transcriptAccumulatorRef.current.commitSession();
              if (mediaRecorderRef.current) {
                recognitionGuardRef.current.scheduleRestart(() => {
                  if (mediaRecorderRef.current) {
                    try { rec.start(); } catch {}
                  }
                });
              }
            };
            rec.start();
            recognitionRef.current = rec;
          } catch {}
        }
      }

      recorder.start(250);
      setIsRecording(true);
    } catch (err: any) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      recognitionRef.current = null;
      acousticMonitorRef.current?.stop();
      acousticMonitorRef.current = null;
      mediaRecorderRef.current = null;
      stream?.getTracks().forEach((t) => t.stop());
      if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
      const mapped = mapSpeakingMicError(err, {
        secureContext:
          typeof window !== 'undefined' ? window.isSecureContext : undefined
      });
      setMicPermission(mapped.kind === 'permission-denied' ? 'denied' : 'unchecked');
      setIsRecording(false);
      setMicError(
        `${mapped.message} Typed answers are not permitted as speech in Exam Simulation.`
      );
    } finally {
      micStartingRef.current = false;
    }
  }, []);

  // Verify microphone on Briefing screen before starting
  const handleCheckMicrophone = async () => {
    setMicError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setMicPermission('unsupported');
      setMicError(
        'Microphone API unavailable in this browser. Switch to Chrome or Edge with microphone access for voice simulation.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(micStreamConstraints());
      stream.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
    } catch (err) {
      const mapped = mapSpeakingMicError(err, {
        secureContext:
          typeof window !== 'undefined' ? window.isSecureContext : undefined
      });
      setMicPermission(mapped.kind === 'permission-denied' ? 'denied' : 'unchecked');
      setMicError(
        `${mapped.message} Typed answers cannot substitute for speech in this simulation.`
      );
    }
  };

  // Live elapsed timer for the currently recording turn
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      turnElapsedRef.current += 1;
      setTurnElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  // Helper to commit a captured voice turn (one-way only)
  const commitRecordedTurn = useCallback(
    (entry: RecordedStageResponse) => {
      const next = [...capturedResponsesRef.current, entry];
      capturedResponsesRef.current = next;
      setCapturedResponses(next);
    },
    []
  );

  // Final evaluation once Part 3 completes (or Part 3 timer expires)
  const completeSimulation = useCallback(
    async (allResponses: RecordedStageResponse[]) => {
      stopSpeech();
      setStage('result');
      setIsEvaluatingResult(true);
      setAiOverride({});
      setMispronouncedWords([]);

      const records = allResponses.map((r) => r.record);
      const localReport = evaluateSpeakingSession(records);
      setEvaluationReport(localReport);

      const combinedTranscript = records
        .map((r) => r.transcript)
        .filter(Boolean)
        .join(' ');
      const totalDuration = records.reduce((sum, r) => sum + (r.durationSec || 0), 0);
      const wordCount = combinedTranscript.split(/\s+/).filter(Boolean).length;
      const recordedTurnsWithAudio = allResponses.filter(
        (r) => r.audioBytes > 0 && r.audioBlob && r.audioBlob.size > 1000
      );

      // Only an AI-verified overall (incl. verified Pronunciation) may be
      // persisted as a band; otherwise persist null/unassessed.
      let persistedOverallBand: number | null = null;
      let persistedPronunciationObservable = false;

      if (wordCount >= 5) {
        try {
          const token = getStoredSessionToken();
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (token) headers['Authorization'] = `Bearer ${token}`;

          const nextOverride: SpeakingAiSummaryOverride = {};

          // Prompt 10: send the actual recorded audio as evidence; without
          // it the server returns Unassessed and no band is awarded.
          const bestEvidenceTurn = [...recordedTurnsWithAudio].sort(
            (a, b) => b.audioBytes - a.audioBytes
          )[0];
          const audioEvidence = await audioBlobToEvidence(bestEvidenceTurn?.audioBlob);

          const turnPromise = fetch('/api/evaluate-speaking-turn', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              part: 2,
              question: activeSet.part2CueCard.prompt,
              cueCardBulletPoints: activeSet.part2CueCard.bulletPoints,
              transcript: combinedTranscript,
              durationSec: Math.max(10, totalDuration),
              wordsPerMinute:
                totalDuration > 0 ? Math.round((wordCount / totalDuration) * 60) : 0,
              evidence: audioEvidence || undefined
            })
          })
            .then(async (r) => (r.ok ? r.json() : null))
            .catch((): null => null);

          // Verified multimodal Pronunciation check ONLY when genuine recorded audio exists
          let pronunciationPromise: Promise<any> = Promise.resolve(null);
          if (recordedTurnsWithAudio.length > 0) {
            const bestAudioTurn = [...recordedTurnsWithAudio].sort(
              (a, b) => b.audioBytes - a.audioBytes
            )[0];
            if (bestAudioTurn?.audioBlob) {
              pronunciationPromise = blobToBase64(bestAudioTurn.audioBlob)
                .then((audioBase64) => {
                  if (!audioBase64 || audioBase64.length < 200) return null;
                  return fetch('/api/evaluate-pronunciation', {
                    method: 'POST',
                    headers,
                    signal: AbortSignal.timeout(20_000),
                    body: JSON.stringify({
                      audioBase64,
                      mimeType: (bestAudioTurn.audioBlob?.type || '').split(';')[0],
                      transcript: bestAudioTurn.record.transcript || combinedTranscript,
                      prompt: bestAudioTurn.record.questionText
                    })
                  }).then(async (r) => (r.ok ? r.json() : null));
                })
                .catch((): null => null);
            }
          }

          const [data, pronData] = await Promise.all([turnPromise, pronunciationPromise]);

          if (data) {
            if (typeof data?.feedbackEn === 'string' && data.feedbackEn.trim()) {
              setAiFeedbackSummary(data.feedbackEn.trim());
            }
            const fc = data?.criteria?.fc ?? data?.estimatedBands?.fluency;
            const lr = data?.criteria?.lr ?? data?.estimatedBands?.lexical;
            const gra = data?.criteria?.gra ?? data?.estimatedBands?.grammar;
            if (typeof fc === 'number') nextOverride.fluencyBand = fc;
            if (typeof lr === 'number') nextOverride.lexicalBand = lr;
            if (typeof gra === 'number') nextOverride.grammarBand = gra;
            if (data?.criterionNotes) {
              nextOverride.criterionNotes = data.criterionNotes;
            }
            if (Array.isArray(data?.grammaticalErrors)) {
              nextOverride.grammaticalErrors = data.grammaticalErrors as DetailedGrammarError[];
            }
          }

          if (
            pronData?.ok &&
            pronData?.acousticEvidenceVerified &&
            typeof pronData?.pronunciationBand === 'number' &&
            recordedTurnsWithAudio.length > 0
          ) {
            nextOverride.pronunciationBand = pronData.pronunciationBand;
            if (typeof pronData.claritySummaryEn === 'string' && pronData.claritySummaryEn.trim()) {
              nextOverride.pronunciationSummary = pronData.claritySummaryEn.trim();
            }
            if (Array.isArray(pronData.mispronouncedWords)) {
              setMispronouncedWords(pronData.mispronouncedWords);
            }
          }

          setAiOverride(nextOverride);

          // Pronunciation band ONLY from the verified AI audio assessment.
          // The local mic level / clarity estimate must never become a band,
          // so there is deliberately no fallback to the local report: when
          // the AI check fails, Pronunciation stays unassessed (null).
          const finalPr =
            recordedTurnsWithAudio.length > 0
              ? nextOverride.pronunciationBand ?? null
              : null;

          if (
            typeof nextOverride.fluencyBand === 'number' &&
            typeof nextOverride.lexicalBand === 'number' &&
            typeof nextOverride.grammarBand === 'number'
          ) {
            persistedPronunciationObservable = finalPr !== null;
            persistedOverallBand =
              finalPr !== null
                ? Math.round(
                    ((nextOverride.fluencyBand +
                      nextOverride.lexicalBand +
                      nextOverride.grammarBand +
                      finalPr) /
                      4) *
                      2
                  ) / 2
                : null;
            setEvaluationReport((prev) =>
              prev
                ? {
                    ...prev,
                    fluencyBand: nextOverride.fluencyBand ?? prev.fluencyBand,
                    lexicalBand: nextOverride.lexicalBand ?? prev.lexicalBand,
                    grammarBand: nextOverride.grammarBand ?? prev.grammarBand,
                    pronunciationBand: finalPr,
                    overallBand:
                      finalPr !== null
                        ? Math.round(
                            ((nextOverride.fluencyBand! +
                              nextOverride.lexicalBand! +
                              nextOverride.grammarBand! +
                              finalPr) /
                              4) *
                              2
                          ) / 2
                        : null
                  }
                : prev
            );
          }
        } catch {
          // Honest fallback already represented in localReport
        }
      }

      try {
        firebaseSyncService
          .recordTestSubmission(
            'speaking',
            `cd-mock-speaking-${activeSet.id}`,
            persistedOverallBand,
            records.length,
            records.length,
            totalDuration,
            {
              assessmentStatus: persistedPronunciationObservable
                ? 'evaluated'
                : localReport.assessmentStatus,
              isPartialAssessment: !persistedPronunciationObservable,
              pronunciationObservable: persistedPronunciationObservable
            }
          )
          .catch(() => {});
      } catch {}

      setIsEvaluatingResult(false);
    },
    [activeSet]
  );

  // Transition helper: enter Part 2 Preparation (examiner-controlled 1-minute prep timer starts automatically)
  const enterPart2Preparation = useCallback(() => {
    setExaminerStopNotice(null);
    prepExpiredRef.current = false;
    setPrepSecondsLeft(SPEAKING_PART2_PREP_SEC);
    setPart2PrepNotes('');
    setStage('part2_prep');
    speakExaminerLine(
      "Thank you. Now, I'm going to give you a topic and I'd like you to talk about it for one to two minutes. Before you talk, you'll have one minute to think about what you are going to say. You can make some notes if you wish. Here is your task card."
    );
  }, [speakExaminerLine]);

  // Transition helper: enter Part 2 Long Turn (up to 2 minutes, automatically stopped by examiner at 2:00)
  const enterPart2LongTurn = useCallback(() => {
    setExaminerStopNotice(null);
    talkExpiredRef.current = false;
    setTalkSecondsLeft(SPEAKING_PART2_TALK_SEC);
    setStage('part2_speak');
    speakExaminerLine(
      'Your one minute preparation time is up. Please begin speaking now. I will stop you when the two minutes have elapsed.',
      () => {
        if (stageRef.current === 'part2_speak') {
          void startVoiceCapture();
        }
      }
    );
  }, [speakExaminerLine, startVoiceCapture]);

  // Transition helper: enter Part 3 Two-Way Discussion (4-5 minute interview)
  const enterPart3Discussion = useCallback(
    (notice?: string) => {
      part3ExpiredRef.current = false;
      setPart3Index(0);
      setPart3SecondsLeft(SPEAKING_PART3_DURATION_SEC);
      setExaminerStopNotice(notice || null);
      setStage('part3');
      const firstQ = activeSet.part3Questions[0];
      const prefix = notice
        ? `${notice} Now let's move on to Part 3 and discuss a few broader questions connected to this topic.`
        : "Thank you. Can I take the task card back, please? We've been talking about this topic, and now I'd like to ask you a few more general questions in Part 3.";
      speakExaminerLine(`${prefix} ${firstQ.question}`, () => {
        if (stageRef.current === 'part3') {
          void startVoiceCapture();
        }
      });
    },
    [activeSet.part3Questions, speakExaminerLine, startVoiceCapture]
  );

  // Start Simulation from Briefing
  const handleStartSimulation = () => {
    stopSpeech();
    capturedResponsesRef.current = [];
    setCapturedResponses([]);
    setEvaluationReport(null);
    setAiFeedbackSummary(null);
    setAiOverride({});
    setMispronouncedWords([]);
    setExaminerStopNotice(null);
    part1ExpiredRef.current = false;
    prepExpiredRef.current = false;
    talkExpiredRef.current = false;
    part3ExpiredRef.current = false;
    setPart1Index(0);
    setPart3Index(0);
    setQuestionRepeatsUsed({});
    setPart1SecondsLeft(SPEAKING_PART1_DURATION_SEC);
    setPrepSecondsLeft(SPEAKING_PART2_PREP_SEC);
    setTalkSecondsLeft(SPEAKING_PART2_TALK_SEC);
    setPart3SecondsLeft(SPEAKING_PART3_DURATION_SEC);
    setStage('part1');

    const firstQ = activeSet.part1Questions[0];
    speakExaminerLine(
      `Good afternoon. This is a practice simulation of the three-part IELTS Speaking interview. In Part 1, I would like to ask you a few questions about familiar topics. ${firstQ.question}`,
      () => {
        if (stageRef.current === 'part1') {
          void startVoiceCapture();
        }
      }
    );
  };

  // Part 1: Advance one-way to next familiar question or Part 2
  const handleSubmitPart1Turn = useCallback(async () => {
    const q = activeSet.part1Questions[part1Index];
    const capture = await stopVoiceCapture();
    if (q) {
      commitRecordedTurn({
        record: buildSpeakingAnswerRecord({
          questionId: q.id,
          part: 1,
          topic: q.topic,
          questionText: q.question,
          transcript: capture.transcript,
          durationSec: capture.durationSec,
          startTime: turnStartTimeRef.current,
          pauseCount: capture.acoustic.pauseCount,
          longPauseCount: capture.acoustic.longPauseCount,
          clarityScore: capture.acoustic.clarityScore,
          acousticMetrics: capture.acoustic.acousticMetrics
        }),
        audioUrl: capture.audioUrl,
        audioBytes: capture.audioBytes,
        audioBlob: capture.audioBlob,
        sampleAnswer: q.sampleAnswer,
        sampleKeyPhrases: q.keyPhrases
      });
    }

    if (part1Index < activeSet.part1Questions.length - 1) {
      const nextIdx = part1Index + 1;
      setPart1Index(nextIdx);
      const nextQ = activeSet.part1Questions[nextIdx];
      speakExaminerLine(`Thank you. ${nextQ.question}`, () => {
        if (stageRef.current === 'part1') {
          void startVoiceCapture();
        }
      });
    } else {
      enterPart2Preparation();
    }
  }, [
    activeSet.part1Questions,
    part1Index,
    stopVoiceCapture,
    commitRecordedTurn,
    speakExaminerLine,
    startVoiceCapture,
    enterPart2Preparation
  ]);

  // Part 2 Talk: Finish early (1-2 min) OR automatically stopped by examiner at 2:00
  const handleFinishPart2Talk = useCallback(
    async (stoppedByExaminer: boolean) => {
      const capture = await stopVoiceCapture();
      commitRecordedTurn({
        record: buildSpeakingAnswerRecord({
          questionId: activeSet.part2CueCard.id,
          part: 2,
          topic: activeSet.part2CueCard.topic,
          questionText: activeSet.part2CueCard.prompt,
          transcript: capture.transcript,
          durationSec: capture.durationSec,
          startTime: turnStartTimeRef.current,
          pauseCount: capture.acoustic.pauseCount,
          longPauseCount: capture.acoustic.longPauseCount,
          clarityScore: capture.acoustic.clarityScore,
          acousticMetrics: capture.acoustic.acousticMetrics
        }),
        audioUrl: capture.audioUrl,
        audioBytes: capture.audioBytes,
        audioBlob: capture.audioBlob,
        sampleAnswer: activeSet.part2CueCard.sampleAnswer,
        sampleKeyPhrases: activeSet.part2CueCard.keyPhrases
      });
      enterPart3Discussion(
        stoppedByExaminer
          ? 'Time is up (2:00) — stopped by the examiner.'
          : undefined
      );
    },
    [activeSet.part2CueCard, stopVoiceCapture, commitRecordedTurn, enterPart3Discussion]
  );

  // Part 3: Advance one-way through discussion questions -> complete simulation
  const handleSubmitPart3Turn = useCallback(async () => {
    const q = activeSet.part3Questions[part3Index];
    const capture = await stopVoiceCapture();
    if (q) {
      commitRecordedTurn({
        record: buildSpeakingAnswerRecord({
          questionId: q.id,
          part: 3,
          topic: q.topic,
          questionText: q.question,
          transcript: capture.transcript,
          durationSec: capture.durationSec,
          startTime: turnStartTimeRef.current,
          pauseCount: capture.acoustic.pauseCount,
          longPauseCount: capture.acoustic.longPauseCount,
          clarityScore: capture.acoustic.clarityScore,
          acousticMetrics: capture.acoustic.acousticMetrics
        }),
        audioUrl: capture.audioUrl,
        audioBytes: capture.audioBytes,
        audioBlob: capture.audioBlob,
        sampleAnswer: q.sampleAnswer,
        sampleKeyPhrases: q.keyPhrases
      });
    }

    if (part3Index < activeSet.part3Questions.length - 1) {
      const nextIdx = part3Index + 1;
      setPart3Index(nextIdx);
      const nextQ = activeSet.part3Questions[nextIdx];
      speakExaminerLine(`Thank you. ${nextQ.question}`, () => {
        if (stageRef.current === 'part3') {
          void startVoiceCapture();
        }
      });
    } else {
      await completeSimulation(capturedResponsesRef.current);
    }
  }, [
    activeSet.part3Questions,
    part3Index,
    stopVoiceCapture,
    commitRecordedTurn,
    speakExaminerLine,
    startVoiceCapture,
    completeSimulation
  ]);

  // Ref wrappers so interval auto-stop timers call latest state closures
  const part1ExpireActionRef = useRef<() => void>(() => {});
  part1ExpireActionRef.current = () => {
    if (part1ExpiredRef.current) return;
    part1ExpiredRef.current = true;
    void (async () => {
      const q = activeSet.part1Questions[part1Index];
      const capture = await stopVoiceCapture();
      if (q && (capture.transcript || capture.audioBytes > 0)) {
        commitRecordedTurn({
          record: buildSpeakingAnswerRecord({
            questionId: q.id,
            part: 1,
            topic: q.topic,
            questionText: q.question,
            transcript: capture.transcript,
            durationSec: capture.durationSec,
            startTime: turnStartTimeRef.current,
            pauseCount: capture.acoustic.pauseCount,
            longPauseCount: capture.acoustic.longPauseCount,
            clarityScore: capture.acoustic.clarityScore,
            acousticMetrics: capture.acoustic.acousticMetrics
          }),
          audioUrl: capture.audioUrl,
          audioBytes: capture.audioBytes,
          audioBlob: capture.audioBlob,
          sampleAnswer: q.sampleAnswer,
          sampleKeyPhrases: q.keyPhrases
        });
      }
      enterPart2Preparation();
    })();
  };

  const part2PrepExpireActionRef = useRef<() => void>(() => {});
  part2PrepExpireActionRef.current = () => {
    if (prepExpiredRef.current) return;
    prepExpiredRef.current = true;
    enterPart2LongTurn();
  };

  const part2TalkExpireActionRef = useRef<() => void>(() => {});
  part2TalkExpireActionRef.current = () => {
    if (talkExpiredRef.current) return;
    talkExpiredRef.current = true;
    void handleFinishPart2Talk(true);
  };

  const part3ExpireActionRef = useRef<() => void>(() => {});
  part3ExpireActionRef.current = () => {
    if (part3ExpiredRef.current) return;
    part3ExpiredRef.current = true;
    void (async () => {
      const q = activeSet.part3Questions[part3Index];
      const capture = await stopVoiceCapture();
      if (q && (capture.transcript || capture.audioBytes > 0)) {
        commitRecordedTurn({
          record: buildSpeakingAnswerRecord({
            questionId: q.id,
            part: 3,
            topic: q.topic,
            questionText: q.question,
            transcript: capture.transcript,
            durationSec: capture.durationSec,
            startTime: turnStartTimeRef.current,
            pauseCount: capture.acoustic.pauseCount,
            longPauseCount: capture.acoustic.longPauseCount,
            clarityScore: capture.acoustic.clarityScore,
            acousticMetrics: capture.acoustic.acousticMetrics
          }),
          audioUrl: capture.audioUrl,
          audioBytes: capture.audioBytes,
          audioBlob: capture.audioBlob,
          sampleAnswer: q.sampleAnswer,
          sampleKeyPhrases: q.keyPhrases
        });
      }
      await completeSimulation(capturedResponsesRef.current);
    })();
  };

  // Part 1 4-5 minute countdown timer
  useEffect(() => {
    if (stage !== 'part1') return;
    const id = window.setInterval(() => {
      setPart1SecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          window.setTimeout(() => part1ExpireActionRef.current(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  // Part 2 Examiner-Controlled 1-Minute Preparation Timer (cannot be skipped by candidate)
  useEffect(() => {
    if (stage !== 'part2_prep') return;
    const id = window.setInterval(() => {
      setPrepSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          window.setTimeout(() => part2PrepExpireActionRef.current(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  // Part 2 2-Minute Long Turn Timer — examiner stops candidate at 2:00 (00:00)
  useEffect(() => {
    if (stage !== 'part2_speak') return;
    const id = window.setInterval(() => {
      setTalkSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          window.setTimeout(() => part2TalkExpireActionRef.current(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  // Part 3 4-5 minute discussion countdown timer
  useEffect(() => {
    if (stage !== 'part3') return;
    const id = window.setInterval(() => {
      setPart3SecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          window.setTimeout(() => part3ExpireActionRef.current(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  const activeStageTimerDisplay =
    stage === 'part1'
      ? `Part 1 · ${formatSpeakingClock(part1SecondsLeft)}`
      : stage === 'part2_prep'
      ? `Prep · ${formatSpeakingClock(prepSecondsLeft)}`
      : stage === 'part2_speak'
      ? `Long Turn · ${formatSpeakingClock(talkSecondsLeft)}`
      : stage === 'part3'
      ? `Part 3 · ${formatSpeakingClock(part3SecondsLeft)}`
      : '11–14 min';

  return (
    <div
      data-testid="speaking-exam-mock-screen"
      className={`${overlayClassName} h-dvh max-h-dvh w-full bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] flex flex-col font-sans`}
    >
      {/* Top Bar */}
      <header className="flex min-h-14 w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-[#0F4C45] px-3 py-1.5 text-white border-b border-[#0B3833] shrink-0 sm:px-6">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                void stopVoiceCapture().then(() => onBack());
              }}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Exit</span>
            </button>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="px-2 py-0.5 rounded bg-white text-[#0F4C45] text-[10px] font-mono font-bold uppercase tracking-wider shrink-0 sm:px-2.5 sm:text-[11px]">
              CD Exam Mock Test
            </span>
            <span
              data-testid="speaking-practice-simulation-badge"
              className="px-2 py-0.5 rounded bg-[#F4A62A] text-[#0E1F1E] text-[10px] font-mono font-bold uppercase tracking-wider shrink-0 sm:px-2.5 sm:text-[11px]"
            >
              Practice Simulation
            </span>
          </div>
        </div>

        {/* Center Stage Timer */}
        {stage !== 'briefing' && stage !== 'result' && (
          <div
            data-testid="speaking-exam-timer"
            className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 border border-white/20 text-xs font-mono font-bold tabular-nums shrink-0"
          >
            <Clock className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>{activeStageTimerDisplay}</span>
          </div>
        )}

        <div className="text-[11px] font-mono text-[#EEF3F1]/80 hidden md:block truncate">
          {activeSet.title} · {activeSet.topicName}
        </div>
      </header>

      {/* Persistent Explicit Face-to-Face Human Examiner Disclosure Strip */}
      <div
        data-testid="speaking-human-examiner-banner"
        className="w-full bg-[#FEF6E6] dark:bg-[#162724] border-b border-[#F4A62A]/50 px-4 sm:px-6 py-2 text-xs text-[#0E1F1E] dark:text-[#EEF3F1] shrink-0"
      >
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <UserCheck className="w-4 h-4 text-[#B45309] dark:text-[#F4A62A] shrink-0" />
            <span>
              <strong>Practice Simulation:</strong> {SPEAKING_HUMAN_EXAMINER_DISCLOSURE}
            </span>
          </div>
          <span className="text-[11px] font-mono font-semibold text-[#B45309] dark:text-[#F4A62A]">
            Voice-only · No retakes on scored exam path
          </span>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-y-auto px-3 py-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+4.25rem))] sm:px-6 sm:py-6 sm:pb-16">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* ==================== STAGE 0: BRIEFING ==================== */}
          {stage === 'briefing' && (
            <section
              data-testid="speaking-exam-briefing"
              className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-6 sm:p-8 space-y-6 shadow-2xs"
            >
              <div className="space-y-2 border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>CD Exam Mock Test · Practice Simulation</span>
                  </span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0E1F1E] dark:text-white">
                  IELTS Speaking Practice Simulation
                </h1>
                <p
                  data-testid="speaking-human-examiner-notice"
                  className="text-xs sm:text-sm text-[#0E1F1E] dark:text-slate-200 bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 rounded-xl p-3.5 leading-relaxed font-medium"
                >
                  {SPEAKING_HUMAN_EXAMINER_DISCLOSURE} This Practice Simulation follows the exact 3-part live interview format and examiner-controlled timings so you can rehearse real test conditions.
                </p>
              </div>

              {/* Official 3-Part Structure Overview */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
                <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-1">
                  <div className="font-mono font-bold uppercase text-[#0F4C45] dark:text-[#F4A62A]">
                    Part 1 · 4–5 minutes
                  </div>
                  <div className="font-bold text-sm">Introduction &amp; Interview</div>
                  <p className="text-[#566664] dark:text-slate-300 leading-relaxed">
                    Examiner-led questions on familiar everyday topics. Spoken microphone responses only.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-1">
                  <div className="font-mono font-bold uppercase text-[#0F4C45] dark:text-[#F4A62A]">
                    Part 2 · 1m Prep + 2m Talk
                  </div>
                  <div className="font-bold text-sm">Individual Long Turn</div>
                  <p className="text-[#566664] dark:text-slate-300 leading-relaxed">
                    Task card with an examiner-controlled 1-minute prep timer, followed by a 2-minute talk automatically stopped by the examiner.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-1">
                  <div className="font-mono font-bold uppercase text-[#0F4C45] dark:text-[#F4A62A]">
                    Part 3 · 4–5 minutes
                  </div>
                  <div className="font-bold text-sm">Two-Way Discussion</div>
                  <p className="text-[#566664] dark:text-slate-300 leading-relaxed">
                    Abstract analytical discussion extending ideas raised in your Part 2 task card.
                  </p>
                </div>
              </div>

              {/* Pre-start Set Selector (Locked once simulation begins) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-300">
                    Select Interview Topic Set (Locked Once Simulation Starts)
                  </span>
                  <span className="text-[11px] font-mono text-[#0F4C45] dark:text-[#F4A62A]">
                    Active: {activeSet.topicName}
                  </span>
                </div>
                <div id="speaking-sim-set-select" data-testid="speaking-sim-set-select">
                  <MockSetCardsPicker
                    variant="practice"
                    columns={2}
                    testIdPrefix="speaking-sim-card"
                    selectedId={selectedSetId}
                    items={sets.map((s) => ({
                      id: s.id,
                      title: s.title,
                      format: s.topicName,
                      questionCount: s.part1Questions.length + 1 + s.part3Questions.length,
                      draftSummary: 'Parts 1–3'
                    }))}
                    onSelect={(nextId) => setSelectedSetId(nextId)}
                  />
                </div>
              </div>

              {/* Microphone Verification (Voice-Only Requirement) */}
              <div className="p-4 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-bold flex items-center gap-2">
                    <Mic className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                    <span>Microphone Check (Voice-Only Simulation)</span>
                  </div>
                  <p className="text-xs text-[#566664] dark:text-slate-300">
                    {micPermission === 'granted'
                      ? 'Microphone verified and ready. Spoken responses will be recorded aloud — no typed answers allowed.'
                      : 'Verify microphone access before starting. Typed answers cannot substitute for speech in Speaking Simulation.'}
                  </p>
                  {micError && (
                    <p className="text-xs text-rose-700 dark:text-rose-400 font-medium">
                      {micError}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleCheckMicrophone}
                  className={`px-4 py-2 rounded-xl border text-xs font-bold cursor-pointer shrink-0 transition ${
                    micPermission === 'granted'
                      ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                      : 'bg-white dark:bg-[#11201E] text-[#0F4C45] dark:text-[#F4A62A] border-[#D3DDDA] dark:border-[#1F8A70]/40 hover:border-[#0F4C45]'
                  }`}
                >
                  {micPermission === 'granted' ? 'Microphone Ready ✓' : 'Check Microphone'}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#D3DDDA] dark:border-[#1F8A70]/20">
                <span className="text-xs text-[#566664] dark:text-slate-300">
                  Audio-led simulation · Zero examiner picker · Zero cartoon avatars · Zero retakes
                </span>
                <button
                  type="button"
                  data-testid="speaking-exam-start-btn"
                  onClick={handleStartSimulation}
                  className="min-h-[46px] px-6 py-3 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer transition"
                >
                  <span>Start Practice Simulation</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </section>
          )}

          {/* ==================== ACTIVE SIMULATION STAGES ==================== */}
          {(stage === 'part1' ||
            stage === 'part2_prep' ||
            stage === 'part2_speak' ||
            stage === 'part3') && (
            <>
              {/* Stage Stepper */}
              <div className="grid grid-cols-2 gap-2 text-xs min-[480px]:grid-cols-4">
                {[
                  { id: 'part1', label: '1. Part 1 (4–5m)' },
                  { id: 'part2_prep', label: '2. Prep (1m)' },
                  { id: 'part2_speak', label: '3. Long Turn (2m)' },
                  { id: 'part3', label: '4. Part 3 (4–5m)' }
                ].map((s) => {
                  const isCurrent = stage === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`px-3 py-2 rounded-xl border font-semibold text-center truncate ${
                        isCurrent
                          ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                          : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-400 border-[#D3DDDA] dark:border-[#1F8A70]/30'
                      }`}
                    >
                      {s.label}
                    </div>
                  );
                })}
              </div>

              {examinerStopNotice && (
                <div
                  data-testid="speaking-examiner-stop-notice"
                  className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/40 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-2"
                >
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>{examinerStopNotice}</span>
                </div>
              )}

              {/* Voice-Only Institutional Examiner Audio Bar (Strictly No Cartoon Avatar) */}
              <section
                data-testid="speaking-examiner-audio-console"
                className="rounded-2xl bg-[#0F4C45] text-white border border-[#0B3833] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center">
                      <Volume2
                        className={`w-5 h-5 text-[#F4A62A] ${isExaminerSpeaking ? 'animate-pulse' : ''}`}
                      />
                    </div>
                    <div>
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-bold">
                        Simulated Human Examiner Audio
                      </div>
                      <div className="text-xs text-[#EEF3F1]/85">
                        {isExaminerSpeaking
                          ? 'Examiner speaking prompt...'
                          : stage === 'part2_prep'
                          ? 'Examiner timing 1-minute preparation silently'
                          : isRecording
                          ? 'Examiner listening to your spoken response'
                          : 'Examiner waiting'}
                      </div>
                    </div>
                  </div>

                  {/* Examiner repeat: at most once per question, as in the real interview */}
                  {(stage === 'part1' || stage === 'part3') && (
                    <button
                      type="button"
                      data-testid="speaking-question-repeat-btn"
                      disabled={isExaminerSpeaking || isRecording || !canRepeatCurrentQuestion}
                      onClick={() => {
                        if (isRecording || isExaminerSpeaking) return;
                        if (!canRepeatSpeakingQuestion(repeatsUsedForCurrent)) return;
                        const q =
                          stage === 'part1'
                            ? activeSet.part1Questions[part1Index]
                            : activeSet.part3Questions[part3Index];
                        if (!q) return;
                        setQuestionRepeatsUsed((prev) => ({
                          ...prev,
                          [currentQuestionKey]: (prev[currentQuestionKey] || 0) + 1
                        }));
                        speakExaminerLine(q.question);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-50 border border-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>
                        {canRepeatCurrentQuestion
                          ? 'Ask Examiner to Repeat (once)'
                          : 'Question Already Repeated Once'}
                      </span>
                    </button>
                  )}
                </div>

                {/* No captions in strict CD Exam Mock: examiner questions are spoken only.
                    (examiner utterance kept for speech state, never rendered.) */}
                <p className="text-xs text-[#EEF3F1]/80">
                  {stage === 'part2_prep' || stage === 'part2_speak'
                    ? 'Part 2 task card is shown below, as on test day.'
                    : 'Listen to the examiner’s question — it is spoken only, with no captions, as on test day.'}
                </p>
              </section>

              {/* -------- PART 1 -------- */}
              {stage === 'part1' && (
                <section
                  data-testid="speaking-exam-part1"
                  className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-6 space-y-5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 pb-3">
                    <div>
                      <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                        Part 1 · 4–5 Minute Interview · Familiar Topics
                      </div>
                      <h2 className="font-display text-lg sm:text-xl font-bold mt-1">
                        Question {part1Index + 1} of {activeSet.part1Questions.length}
                      </h2>
                    </div>
                    <div
                      data-testid="speaking-part1-timer"
                      className="px-3 py-1 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 font-mono text-xs font-bold tabular-nums"
                    >
                      Part 1 Window: {formatSpeakingClock(part1SecondsLeft)}
                    </div>
                  </div>

                  {!shouldShowSpeakingQuestionText(1) && (
                    <p className="text-base sm:text-lg font-semibold leading-relaxed text-[#0E1F1E] dark:text-white">
                      Listen to the examiner’s question and answer aloud.
                      {activeSet.part1Questions[part1Index]?.topic
                        ? ` Topic: ${activeSet.part1Questions[part1Index].topic}.`
                        : ''}
                    </p>
                  )}

                  {/* Voice-Only Mic Panel (NO typed answers as speech, NO retake button) */}
                  <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        {isRecording ? (
                          <span className="inline-flex items-center gap-2 text-rose-700 dark:text-rose-400">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                            <span>Recording spoken answer ({formatSpeakingClock(turnElapsedSec)})</span>
                          </span>
                        ) : (
                          <span className="text-[#566664] dark:text-slate-300">
                            Microphone standby — speak aloud to answer
                          </span>
                        )}
                      </div>

                      {!isRecording && (
                        <button
                          type="button"
                          onClick={() => void startVoiceCapture()}
                          className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>Enable Microphone</span>
                        </button>
                      )}
                    </div>

                    {micError && (
                      <div
                        role="alert"
                        className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-700/40 text-xs text-rose-900 dark:text-rose-200"
                      >
                        {micError}
                      </div>
                    )}

                    <div
                      data-testid="speaking-live-capture-status"
                      className="p-3 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/20 min-h-[72px] text-xs sm:text-sm text-[#0E1F1E] dark:text-slate-200"
                    >
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400 mb-1">
                        Recording Status (No Live Transcript in CD Exam Mock · Typed Speech Disabled)
                      </div>
                      {showLiveTranscript && liveTranscript ? (
                        <p className="leading-relaxed">{liveTranscript}</p>
                      ) : (
                        <p className="italic text-[#566664] dark:text-slate-400">
                          {isRecording
                            ? 'Listening to your microphone audio...'
                            : 'Microphone will begin listening automatically after the examiner finishes the question.'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      data-testid="speaking-part1-next-btn"
                      onClick={() => void handleSubmitPart1Turn()}
                      className="px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <span>
                        {part1Index < activeSet.part1Questions.length - 1
                          ? 'Finish Answer & Next Question'
                          : 'Finish Part 1 & Continue to Part 2'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </section>
              )}

              {/* -------- PART 2: EXAMINER-CONTROLLED 1-MINUTE PREP -------- */}
              {stage === 'part2_prep' && (
                <section
                  data-testid="speaking-exam-part2-prep"
                  className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-6 space-y-5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 pb-3">
                    <div>
                      <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                        Part 2 · Individual Long Turn · Examiner-Controlled Preparation
                      </div>
                      <h2 className="font-display text-lg sm:text-xl font-bold mt-1">
                        Prepare Your 1–2 Minute Talk (1-Minute Timer)
                      </h2>
                    </div>

                    <div
                      data-testid="speaking-part2-prep-timer"
                      className={`px-3.5 py-1.5 rounded-xl border font-mono text-sm font-bold tabular-nums flex items-center gap-2 ${
                        prepSecondsLeft <= 10
                          ? 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300'
                          : 'bg-[#FEF6E6] text-[#9A5B00] border-[#F4A62A]/60 dark:bg-[#0B1514] dark:text-[#F4A62A]'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                      <span>Prep: {formatSpeakingClock(prepSecondsLeft)}</span>
                    </div>
                  </div>

                  {/* Official Task Card */}
                  <div
                    data-testid="speaking-task-card"
                    className="p-5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border-2 border-[#0F4C45]/30 dark:border-[#1F8A70]/40 space-y-3"
                  >
                    <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                      Candidate Task Card
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white leading-snug">
                      {activeSet.part2CueCard.prompt}
                    </h3>
                    <p className="text-xs font-semibold text-[#566664] dark:text-slate-300">
                      You should say:
                    </p>
                    <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-[#0E1F1E] dark:text-slate-200">
                      {activeSet.part2CueCard.bulletPoints.map((cue, idx) => (
                        <li key={idx}>{cue}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Private Note Sheet ONLY (Never submitted or graded as speech) */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="part2-prep-scratchpad"
                      className="text-xs font-bold flex items-center gap-1.5 text-[#0E1F1E] dark:text-slate-200"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
                      <span>Prep Scratchpad Notes (Private Reference Only — Never Graded as Speech)</span>
                    </label>
                    <textarea
                      id="part2-prep-scratchpad"
                      data-testid="speaking-part2-prep-notes"
                      rows={4}
                      value={part2PrepNotes}
                      onChange={(e) => setPart2PrepNotes(e.target.value)}
                      placeholder="Jot brief bullet keywords while the examiner runs your 1-minute preparation timer..."
                      className="w-full p-3 rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-[#0F4C45]"
                    />
                  </div>

                  {/* Examiner Controls Prep Duration Strictly */}
                  <div className="p-3.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center gap-2.5 text-xs font-medium text-[#0E1F1E] dark:text-slate-200">
                    <Lock className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A] shrink-0" />
                    <span>
                      The 1-minute preparation timer is controlled by the examiner. Speaking opens automatically when prep finishes.
                    </span>
                  </div>
                </section>
              )}

              {/* -------- PART 2: 2-MINUTE TALK (STOPPED BY EXAMINER AT 2:00) -------- */}
              {stage === 'part2_speak' && (
                <section
                  data-testid="speaking-exam-part2-speak"
                  className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-6 space-y-5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 pb-3">
                    <div>
                      <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                        Part 2 · Individual Long Turn · 2-Minute Talk
                      </div>
                      <h2 className="font-display text-lg sm:text-xl font-bold mt-1">
                        Speak for 1–2 Minutes (Examiner Stops at 2:00)
                      </h2>
                    </div>

                    <div
                      data-testid="speaking-part2-talk-timer"
                      className={`px-3.5 py-1.5 rounded-xl border font-mono text-sm font-bold tabular-nums flex items-center gap-2 ${
                        talkSecondsLeft <= 20
                          ? 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300'
                          : 'bg-[#EEF3F1] text-[#0F4C45] border-[#D3DDDA] dark:bg-[#0B1514] dark:text-[#F4A62A]'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                      <span>Remaining: {formatSpeakingClock(talkSecondsLeft)}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-2 text-xs sm:text-sm">
                      <div className="text-[11px] font-mono font-bold uppercase text-[#0F4C45] dark:text-[#F4A62A]">
                        Task Card
                      </div>
                      <div className="font-bold">{activeSet.part2CueCard.prompt}</div>
                      <ul className="list-disc pl-4 space-y-1 text-xs text-[#566664] dark:text-slate-300">
                        {activeSet.part2CueCard.bulletPoints.map((cue, idx) => (
                          <li key={idx}>{cue}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-2 text-xs">
                      <div className="text-[11px] font-mono font-bold uppercase text-[#566664] dark:text-slate-400">
                        Your Prep Notes (Reference Only)
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed text-[#0E1F1E] dark:text-slate-200">
                        {part2PrepNotes.trim() || 'No prep notes written.'}
                      </p>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        {isRecording ? (
                          <span className="inline-flex items-center gap-2 text-rose-700 dark:text-rose-400">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                            <span>Recording Part 2 Talk ({formatSpeakingClock(turnElapsedSec)})</span>
                          </span>
                        ) : (
                          <span>Microphone standby — press Enable Microphone to speak</span>
                        )}
                      </div>
                      {!isRecording && (
                        <button
                          type="button"
                          onClick={() => void startVoiceCapture()}
                          className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>Enable Microphone</span>
                        </button>
                      )}
                    </div>

                    {micError && (
                      <div
                        role="alert"
                        className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-700/40 text-xs text-rose-900 dark:text-rose-200"
                      >
                        {micError}
                      </div>
                    )}

                    <div
                      data-testid="speaking-live-capture-status"
                      className="p-3 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/20 min-h-[84px] text-xs sm:text-sm"
                    >
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400 mb-1">
                        Recording Status (No Live Transcript in CD Exam Mock · Examiner Auto-Stops at 02:00)
                      </div>
                      {showLiveTranscript && liveTranscript ? (
                        <p className="leading-relaxed">{liveTranscript}</p>
                      ) : (
                        <p className="italic text-[#566664] dark:text-slate-400">
                          {isRecording
                            ? 'Recording continuously — the examiner will automatically stop you after 2 minutes...'
                            : 'Preparing microphone...'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      data-testid="speaking-part2-finish-btn"
                      onClick={() => void handleFinishPart2Talk(false)}
                      className="px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Finish Part 2 Talk &amp; Move to Part 3</span>
                    </button>
                  </div>
                </section>
              )}

              {/* -------- PART 3 -------- */}
              {stage === 'part3' && (
                <section
                  data-testid="speaking-exam-part3"
                  className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-6 space-y-5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 pb-3">
                    <div>
                      <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                        Part 3 · 4–5 Minute Discussion
                      </div>
                      <h2 className="font-display text-lg sm:text-xl font-bold mt-1">
                        Discussion Question {part3Index + 1} of {activeSet.part3Questions.length}
                      </h2>
                    </div>
                    <div
                      data-testid="speaking-part3-timer"
                      className="px-3 py-1 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 font-mono text-xs font-bold tabular-nums"
                    >
                      Part 3 Window: {formatSpeakingClock(part3SecondsLeft)}
                    </div>
                  </div>

                  {!shouldShowSpeakingQuestionText(3) && (
                    <p className="text-base sm:text-lg font-semibold leading-relaxed text-[#0E1F1E] dark:text-white">
                      Listen to the examiner’s discussion question and answer aloud.
                      {activeSet.part3Questions[part3Index]?.topic
                        ? ` Topic: ${activeSet.part3Questions[part3Index].topic}.`
                        : ''}
                    </p>
                  )}

                  <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        {isRecording ? (
                          <span className="inline-flex items-center gap-2 text-rose-700 dark:text-rose-400">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                            <span>Recording Part 3 response ({formatSpeakingClock(turnElapsedSec)})</span>
                          </span>
                        ) : (
                          <span>Microphone standby — speak aloud to answer</span>
                        )}
                      </div>
                      {!isRecording && (
                        <button
                          type="button"
                          onClick={() => void startVoiceCapture()}
                          className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>Enable Microphone</span>
                        </button>
                      )}
                    </div>

                    {micError && (
                      <div
                        role="alert"
                        className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-700/40 text-xs text-rose-900 dark:text-rose-200"
                      >
                        {micError}
                      </div>
                    )}

                    <div
                      data-testid="speaking-live-capture-status"
                      className="p-3 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/20 min-h-[72px] text-xs sm:text-sm"
                    >
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400 mb-1">
                        Recording Status (No Live Transcript in CD Exam Mock · Typed Speech Disabled)
                      </div>
                      {showLiveTranscript && liveTranscript ? (
                        <p className="leading-relaxed">{liveTranscript}</p>
                      ) : (
                        <p className="italic text-[#566664] dark:text-slate-400">
                          {isRecording
                            ? 'Listening to your microphone audio...'
                            : 'Microphone activates after the examiner asks the discussion question.'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      data-testid="speaking-part3-next-btn"
                      onClick={() => void handleSubmitPart3Turn()}
                      className="px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <span>
                        {part3Index < activeSet.part3Questions.length - 1
                          ? 'Finish Answer & Next Question'
                          : 'Complete Practice Simulation'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </section>
              )}
            </>
          )}

          {/* ==================== STAGE 4: SIMULATION COMPLETE (NO RETAKE ON SCORED EXAM PATH) ==================== */}
          {stage === 'result' && (
            <section
              data-testid="speaking-exam-result"
              className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-6 sm:p-8 space-y-6 shadow-2xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 pb-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                    <Award className="w-4 h-4" />
                    <span>CD Exam Mock Test · Practice Simulation Completed</span>
                  </div>
                  <h2 className="font-display text-2xl font-bold">
                    Speaking Practice Simulation Report
                  </h2>
                  <p className="text-xs text-[#566664] dark:text-slate-300">
                    {SPEAKING_HUMAN_EXAMINER_DISCLOSURE} Retakes are locked on scored simulation attempts.
                  </p>
                </div>

                {onBack && (
                  <button
                    type="button"
                    data-testid="speaking-exam-exit-btn"
                    onClick={onBack}
                    className="px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold cursor-pointer"
                  >
                    Return to Practice
                  </button>
                )}
              </div>

              {isEvaluatingResult ? (
                <div className="py-8 text-center text-xs sm:text-sm text-[#566664] dark:text-slate-300">
                  Finalising spoken turn assessment across all 3 parts...
                </div>
              ) : (
                <div className="space-y-6">
                  <SpeakingResultsBreakdown
                    allowRetake={false}
                    title="Four Official Criteria & Overall Simulation Band"
                    subtitle="Scored simulation attempts lock retakes and keep criteria Unassessed whenever no speech audio was recorded."
                    results={buildEnrichedSpeakingResults({
                      turns: capturedResponses.map((item) => ({
                        record: item.record,
                        audioUrl: item.audioUrl,
                        audioBytes: item.audioBytes,
                        sampleAnswer: item.sampleAnswer,
                        sampleKeyPhrases: item.sampleKeyPhrases,
                        mispronouncedWords
                      })),
                      baseReport: evaluationReport,
                      aiOverride
                    })}
                  />

                  {aiFeedbackSummary && (
                    <div className="p-4 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs sm:text-sm leading-relaxed">
                      <div className="font-bold mb-1 flex items-center gap-1.5 text-[#0F4C45] dark:text-[#F4A62A]">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Examiner Simulation Notes</span>
                      </div>
                      <p>{aiFeedbackSummary}</p>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
};
