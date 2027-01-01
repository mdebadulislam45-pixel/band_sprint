import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { getPreferredSpeakingRate } from '../../config/voiceConfig';
import { RecognitionRestartGuard, TranscriptAccumulator, loadSttLanguage, recognitionResultsFromEvent } from '../../utils/micCapture';
import { micStreamConstraints } from '../../utils/micCapture';
import {
  Volume2,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  Play,
  Pause,
  ChevronRight,
  ChevronLeft,
  Flame,
  Award,
  Headphones,
  RefreshCw,
  Archive,
  Info,
  ArrowLeftRight,
  Plus,
  X,
  Timer
} from 'lucide-react';
import { SHADOWING_ITEMS, ShadowingItem } from '../../data/shadowingSentences';
import { audioService } from '../../services/audioService';
import { speakWithWebSpeech, stopSpeech } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';
import { addMistake } from '../../utils/vaultStorage';
import { AudioWaveformVisualizer } from '../audio/AudioWaveformVisualizer';
import { SoundWaveIndicator } from '../audio/SoundWaveIndicator';
import { PronunciationDrillStudio } from './PronunciationDrillStudio';
import {
  assessRecordedAudioBlob,
  createSpeakingMediaRecorder,
  mapSpeakingMicError,
  mapSpeechRecognitionError
} from '../../utils/speakingRecorder';
import { SpeakingTranscriptHighlighter } from './SpeakingTranscriptHighlighter';
import { RealtimePhonemePacePanel } from './RealtimePhonemePacePanel';
import { analyzeRealtimeShadowing } from '../../utils/phonemeComparison';
import {
  evaluateShadowingAttempt,
  type ShadowingPracticeEvaluation
} from '../../utils/scoringIntegrity';

export const SHADOW_CUSTOM_STORAGE_KEY = 'bandsprint_shadow_custom_sentence';
export const SHADOW_LOAD_EVENT = 'bandsprint_load_shadow_sentence';

interface CustomShadowPayload {
  text: string;
  topic?: string;
  ts?: number;
}

interface ShadowingPracticeProps {
  onShowToast: (msg: string) => void;
  onNavigateToVault?: () => void;
}

type EvaluationResult = ShadowingPracticeEvaluation;

function buildCustomShadowItem(text: string, topic?: string, idSuffix?: string): ShadowingItem {
  const cleanText = text.trim();
  const words = cleanText
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z'-]/g, ''))
    .filter((w) => w.length >= 6);
  const uniqueFocusWords = Array.from(new Set(words)).slice(0, 4);
  if (uniqueFocusWords.length === 0) {
    uniqueFocusWords.push(
      ...cleanText
        .split(/\s+/)
        .map((w) => w.replace(/[^a-zA-Z'-]/g, ''))
        .filter(Boolean)
        .slice(0, 3)
    );
  }

  return {
    id: `custom_${idSuffix || Date.now()}`,
    category: 'part1_fluency',
    topic: topic?.trim() || 'Custom Practice Sentence',
    bandTarget: '8.5',
    targetSentence: cleanText,
    focusTip:
      'Focus on smooth linking between stressed content words, clear final consonants, and natural British rhythm. Tap any single word above to hear it slowly.',
    phoneticKeyWords: uniqueFocusWords,
    intonationPattern: 'rising-falling',
    contextNote: 'Custom sentence loaded for targeted pronunciation & rhythm shadowing.',
    modelVoice: 'speaker_04'
  };
}

export const ShadowingPractice: React.FC<ShadowingPracticeProps> = ({
  onShowToast,
  onNavigateToVault
}) => {
  // Studio View: Native Shadowing vs Dedicated Pronunciation & Minimal-Pair Drills
  const [studioMode, setStudioMode] = useState<'shadowing' | 'pronunciation'>('shadowing');

  // Custom sentences injected from Spelling / Band 9 Vault / user composer
  const [customItems, setCustomItems] = useState<ShadowingItem[]>([]);
  const [showCustomComposer, setShowCustomComposer] = useState<boolean>(false);
  const [customInputText, setCustomInputText] = useState<string>('');
  const [customInputTopic, setCustomInputTopic] = useState<string>('');

  // Category & Item selection
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [currentIndex, setCurrentIndex] = useState<number>(0);

  // Practice Modes: 'echo' (listen then repeat), 'simultaneous' (speak together), 'loop' (repeat until 90%)
  const [practiceMode, setPracticeMode] = useState<'echo' | 'simultaneous' | 'loop'>('echo');
  const [autoEchoAfterModel, setAutoEchoAfterModel] = useState<boolean>(false);
  const [echoCountdown, setEchoCountdown] = useState<number | null>(null);

  // Playback & Speech states
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(() => getPreferredSpeakingRate());
  const [selectedVoice, setSelectedVoice] = useState<
    'speaker_04' | 'speaker_05' | 'speaker_17' | 'speaker_18'
  >('speaker_04');
  const [activeWordIndex, setActiveWordIndex] = useState<number | null>(null);
  const [speakingWordIdx, setSpeakingWordIdx] = useState<number | null>(null);

  // Recording & Speech Recognition states
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<string>('');
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [recordingStartTime, setRecordingStartTime] = useState<number>(0);
  const [recordingElapsedSec, setRecordingElapsedSec] = useState<number>(0);
  const [finalElapsedSec, setFinalElapsedSec] = useState<number>(1);
  const [speakingWordText, setSpeakingWordText] = useState<string | null>(null);

  // User playback & A/B Comparison state
  const [isPlayingUserRecording, setIsPlayingUserRecording] = useState<boolean>(false);
  const [abComparePhase, setAbComparePhase] = useState<'idle' | 'model' | 'pause' | 'user'>('idle');

  // Saved / Vault state
  const [savedToVault, setSavedToVault] = useState<boolean>(false);

  // Session Stats
  const [practicedCount, setPracticedCount] = useState<number>(0);
  const [accuracySum, setAccuracySum] = useState<number>(0);
  const [currentStreak, setCurrentStreak] = useState<number>(0);

  // Loop mode drill attempts
  const [loopAttempts, setLoopAttempts] = useState<number>(0);

  const recognitionRef = useRef<any>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordingElapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wordHighlightTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const echoCountdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abPauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abActiveRef = useRef<boolean>(false);
  const userAudioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const isRecordingRef = useRef<boolean>(false);
  const transcriptRef = useRef<string>('');
  const recognitionConfidenceRef = useRef<number[]>([]);
  const recognitionErrorRef = useRef<string | null>(null);
  const hasAudioBlobRef = useRef<boolean>(false);
  const recordingStartTimeRef = useRef<number>(0);
  const handleStopRecordingRef = useRef<() => void>(() => {});
  const handleStartRecordingRef = useRef<() => void>(() => {});

  // Consume external handoff from Spelling or Band 9 Vault
  const consumeCustomPayload = useCallback(
    (payload: CustomShadowPayload | null) => {
      if (!payload || typeof payload.text !== 'string' || !payload.text.trim()) return;
      const newItem = buildCustomShadowItem(payload.text, payload.topic, String(payload.ts || Date.now()));
      setCustomItems((prev) => {
        const filtered = prev.filter(
          (item) => item.targetSentence.toLowerCase() !== newItem.targetSentence.toLowerCase()
        );
        return [newItem, ...filtered].slice(0, 8);
      });
      setStudioMode('shadowing');
      setSelectedCategory('all');
      setCurrentIndex(0);
      try {
        sessionStorage.removeItem(SHADOW_CUSTOM_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      onShowToast(`Loaded "${newItem.topic}" into Shadowing Studio`);
    },
    [onShowToast]
  );

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SHADOW_CUSTOM_STORAGE_KEY);
      if (raw) {
        consumeCustomPayload(JSON.parse(raw));
      }
    } catch {
      // Ignore invalid JSON
    }

    const handleLoadEvent = (ev: Event) => {
      const customEv = ev as CustomEvent<CustomShadowPayload>;
      if (customEv?.detail?.text) {
        consumeCustomPayload(customEv.detail);
        return;
      }
      try {
        const raw = sessionStorage.getItem(SHADOW_CUSTOM_STORAGE_KEY);
        if (raw) consumeCustomPayload(JSON.parse(raw));
      } catch {
        // Ignore
      }
    };

    window.addEventListener(SHADOW_LOAD_EVENT, handleLoadEvent);
    return () => window.removeEventListener(SHADOW_LOAD_EVENT, handleLoadEvent);
  }, [consumeCustomPayload]);

  // Combined & filtered items (custom sentences surface first in "all" or in "custom")
  const filteredItems = useMemo(() => {
    const allCombined = [...customItems, ...SHADOWING_ITEMS];
    if (selectedCategory === 'all') return allCombined;
    if (selectedCategory === 'custom') return customItems;
    return SHADOWING_ITEMS.filter((item) => item.category === selectedCategory);
  }, [selectedCategory, customItems]);

  const currentItem: ShadowingItem =
    filteredItems[currentIndex] || filteredItems[0] || SHADOWING_ITEMS[0];

  const sentenceTokens = useMemo(
    () => currentItem.targetSentence.split(/\s+/).filter(Boolean),
    [currentItem.targetSentence]
  );

  const clearPlaybackHelpers = useCallback(() => {
    if (wordHighlightTimerRef.current) {
      clearInterval(wordHighlightTimerRef.current);
      wordHighlightTimerRef.current = null;
    }
    if (echoCountdownTimerRef.current) {
      clearInterval(echoCountdownTimerRef.current);
      echoCountdownTimerRef.current = null;
    }
    if (abPauseTimerRef.current) {
      clearTimeout(abPauseTimerRef.current);
      abPauseTimerRef.current = null;
    }
    abActiveRef.current = false;
    setEchoCountdown(null);
    setActiveWordIndex(null);
    setSpeakingWordIdx(null);
    setSpeakingWordText(null);
    setAbComparePhase('idle');
    if (recordingElapsedTimerRef.current) {
      clearInterval(recordingElapsedTimerRef.current);
      recordingElapsedTimerRef.current = null;
    }
    if (userAudioPlayerRef.current) {
      try {
        userAudioPlayerRef.current.pause();
        userAudioPlayerRef.current.currentTime = 0;
      } catch {}
    }
    setIsPlayingUserRecording(false);
  }, []);

  // Reset per-sentence state cleanly
  useEffect(() => {
    if (currentItem?.modelVoice) {
      setSelectedVoice(currentItem.modelVoice);
    }
    setEvaluation(null);
    setTranscript('');
    setRecordingElapsedSec(0);
    setFinalElapsedSec(1);
    setRecordedAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSavedToVault(false);
    setLoopAttempts(0);
    audioService.stop();
    stopSpeech();
    setIsPlayingAudio(false);
    clearPlaybackHelpers();
  }, [currentItem, clearPlaybackHelpers]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      audioService.stop();
      stopSpeech();
      clearPlaybackHelpers();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }
      try {
        mediaRecorderRef.current?.stop();
      } catch {}
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };
  }, [clearPlaybackHelpers]);

  // Smooth proportional word-by-word highlight timeline synced to speech rate
  const startWordHighlightTimeline = useCallback(
    (tokens: string[], rate: number) => {
      if (wordHighlightTimerRef.current) clearInterval(wordHighlightTimerRef.current);
      if (tokens.length === 0) return;

      const weights = tokens.map((token) => {
        const cleanLen = Math.max(2, token.replace(/[^a-zA-Z0-9]/g, '').length);
        const punctPause = /[,.;:!?]$/.test(token) ? 3.5 : 0;
        return cleanLen + 2.2 + punctPause;
      });
      const totalWeight = weights.reduce((acc, w) => acc + w, 0);
      // British IELTS model speech averages ~142 WPM (~420ms/word base)
      const estimatedTotalMs = Math.max(1100, (tokens.length * 425) / Math.max(0.65, rate));

      const cumulativeEnds: number[] = [];
      let running = 0;
      for (const w of weights) {
        running += w;
        cumulativeEnds.push((running / totalWeight) * estimatedTotalMs);
      }

      const startAt = performance.now();
      setActiveWordIndex(0);

      wordHighlightTimerRef.current = setInterval(() => {
        const elapsed = performance.now() - startAt;
        const foundIdx = cumulativeEnds.findIndex((endMs) => elapsed <= endMs);
        if (foundIdx === -1) {
          setActiveWordIndex(tokens.length - 1);
          if (wordHighlightTimerRef.current) {
            clearInterval(wordHighlightTimerRef.current);
            wordHighlightTimerRef.current = null;
          }
        } else {
          setActiveWordIndex(foundIdx);
        }
      }, 75);
    },
    []
  );

  // Trigger guided 3-2-1 countdown for Auto-Echo mode
  const startEchoCountdown = useCallback(() => {
    if (echoCountdownTimerRef.current) clearInterval(echoCountdownTimerRef.current);
    let remaining = 3;
    setEchoCountdown(3);
    soundManager.playBeep(560, 0.04);

    echoCountdownTimerRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setEchoCountdown(remaining);
        soundManager.playBeep(560, 0.04);
      } else {
        if (echoCountdownTimerRef.current) {
          clearInterval(echoCountdownTimerRef.current);
          echoCountdownTimerRef.current = null;
        }
        setEchoCountdown(null);
        handleStartRecordingRef.current();
      }
    }, 520);
  }, []);

  const cancelEchoCountdown = useCallback(() => {
    if (echoCountdownTimerRef.current) {
      clearInterval(echoCountdownTimerRef.current);
      echoCountdownTimerRef.current = null;
    }
    setEchoCountdown(null);
  }, []);

  // Native Audio Playback
  const handlePlayNativeAudio = useCallback(() => {
    if (isPlayingAudio) {
      audioService.stop();
      stopSpeech();
      setIsPlayingAudio(false);
      clearPlaybackHelpers();
      return;
    }

    clearPlaybackHelpers();
    soundManager.playBeep(600, 0.05);
    setIsPlayingAudio(true);
    audioService.setPlaybackRate(playbackSpeed);

    audioService.speak(currentItem.targetSentence, {
      speakerId: selectedVoice,
      gender: selectedVoice === 'speaker_05' || selectedVoice === 'speaker_18' ? 'female' : 'male',
      deliveryProfile: 'pronunciation_model',
      onStart: () => {
        setIsPlayingAudio(true);
        startWordHighlightTimeline(sentenceTokens, playbackSpeed);
      },
      onEnd: () => {
        setIsPlayingAudio(false);
        if (wordHighlightTimerRef.current) {
          clearInterval(wordHighlightTimerRef.current);
          wordHighlightTimerRef.current = null;
        }
        setActiveWordIndex(null);

        if (practiceMode === 'simultaneous' && isRecordingRef.current) {
          setTimeout(() => {
            handleStopRecordingRef.current();
          }, 800);
          return;
        }

        if (practiceMode === 'echo' && autoEchoAfterModel && !isRecordingRef.current && !abActiveRef.current) {
          startEchoCountdown();
        }
      },
      onError: () => {
        setIsPlayingAudio(false);
        clearPlaybackHelpers();
        onShowToast('Audio stream reconnecting. Ready to repeat.');
      }
    });
  }, [
    isPlayingAudio,
    currentItem,
    selectedVoice,
    playbackSpeed,
    practiceMode,
    autoEchoAfterModel,
    sentenceTokens,
    startWordHighlightTimeline,
    startEchoCountdown,
    clearPlaybackHelpers,
    onShowToast
  ]);

  // Tap individual word in sentence for slow clear pronunciation
  const handleSpeakSingleWord = useCallback(
    (rawToken: string, tokenIndex: number) => {
      const cleanWord = rawToken.replace(/^[^a-zA-Z'-]+|[^a-zA-Z'-]+$/g, '');
      if (!cleanWord) return;
      if (isPlayingAudio) {
        audioService.stop();
        setIsPlayingAudio(false);
      }
      clearPlaybackHelpers();
      setSpeakingWordIdx(tokenIndex);
      speakWithWebSpeech(cleanWord, {
        rate: 0.78,
        gender: selectedVoice === 'speaker_05' || selectedVoice === 'speaker_18' ? 'female' : 'male',
        onStart: () => setSpeakingWordIdx(tokenIndex),
        onEnd: () => setSpeakingWordIdx((prev) => (prev === tokenIndex ? null : prev)),
        onError: () => setSpeakingWordIdx((prev) => (prev === tokenIndex ? null : prev))
      });
    },
    [isPlayingAudio, selectedVoice, clearPlaybackHelpers]
  );

  // Play recorded candidate voice
  const handlePlayUserRecording = useCallback(() => {
    if (!recordedAudioUrl) return;
    if (isPlayingUserRecording) {
      if (userAudioPlayerRef.current) {
        userAudioPlayerRef.current.pause();
        userAudioPlayerRef.current.currentTime = 0;
      }
      setIsPlayingUserRecording(false);
      return;
    }

    audioService.stop();
    stopSpeech();
    setIsPlayingAudio(false);
    clearPlaybackHelpers();

    const audio = new Audio(recordedAudioUrl);
    (audio as any).playsInline = true;
    audio.setAttribute('webkit-playsinline', 'true');
    userAudioPlayerRef.current = audio;
    setIsPlayingUserRecording(true);
    audio.onended = () => setIsPlayingUserRecording(false);
    audio.onerror = () => setIsPlayingUserRecording(false);
    audio.play().catch(() => setIsPlayingUserRecording(false));
  }, [recordedAudioUrl, isPlayingUserRecording, clearPlaybackHelpers]);

  // Seamless A/B Comparison: Model Speech -> short pause -> Candidate Recording
  const handleCompareAB = useCallback(() => {
    if (!recordedAudioUrl) return;
    if (abComparePhase !== 'idle') {
      audioService.stop();
      stopSpeech();
      setIsPlayingAudio(false);
      clearPlaybackHelpers();
      return;
    }

    clearPlaybackHelpers();
    abActiveRef.current = true;
    setAbComparePhase('model');
    setIsPlayingAudio(true);
    audioService.setPlaybackRate(playbackSpeed);

    audioService.speak(currentItem.targetSentence, {
      speakerId: selectedVoice,
      gender: selectedVoice === 'speaker_05' || selectedVoice === 'speaker_18' ? 'female' : 'male',
      deliveryProfile: 'pronunciation_model',
      onStart: () => {
        setIsPlayingAudio(true);
        startWordHighlightTimeline(sentenceTokens, playbackSpeed);
      },
      onEnd: () => {
        setIsPlayingAudio(false);
        if (wordHighlightTimerRef.current) {
          clearInterval(wordHighlightTimerRef.current);
          wordHighlightTimerRef.current = null;
        }
        setActiveWordIndex(null);
        if (!abActiveRef.current) return;

        setAbComparePhase('pause');
        abPauseTimerRef.current = setTimeout(() => {
          if (!abActiveRef.current) return;
          setAbComparePhase('user');
          setIsPlayingUserRecording(true);
          const audio = new Audio(recordedAudioUrl);
    (audio as any).playsInline = true;
    audio.setAttribute('webkit-playsinline', 'true');
          userAudioPlayerRef.current = audio;
          audio.onended = () => {
            abActiveRef.current = false;
            setIsPlayingUserRecording(false);
            setAbComparePhase('idle');
          };
          audio.onerror = () => {
            abActiveRef.current = false;
            setIsPlayingUserRecording(false);
            setAbComparePhase('idle');
          };
          audio.play().catch(() => {
            abActiveRef.current = false;
            setIsPlayingUserRecording(false);
            setAbComparePhase('idle');
          });
        }, 360);
      },
      onError: () => {
        clearPlaybackHelpers();
        setIsPlayingAudio(false);
      }
    });
  }, [
    recordedAudioUrl,
    abComparePhase,
    playbackSpeed,
    currentItem.targetSentence,
    selectedVoice,
    sentenceTokens,
    startWordHighlightTimeline,
    clearPlaybackHelpers
  ]);

  // Add custom sentence inside the studio
  const handleAddCustomSentence = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customInputText.trim();
    if (!trimmed) {
      onShowToast('Type or paste an English sentence first.');
      return;
    }
    const created = buildCustomShadowItem(trimmed, customInputTopic, String(Date.now()));
    setCustomItems((prev) => [created, ...prev].slice(0, 8));
    setSelectedCategory('all');
    setCurrentIndex(0);
    setCustomInputText('');
    setCustomInputTopic('');
    setShowCustomComposer(false);
    soundManager.playSuccess();
    onShowToast('Custom sentence added to the top of your practice queue!');
  };

  // Start Mic Recording & Speech Recognition
  const handleStartRecording = async () => {
    cancelEchoCountdown();
    audioService.stop();
    stopSpeech();
    setIsPlayingAudio(false);
    clearPlaybackHelpers();

    soundManager.playBeep(520, 0.08);
    transcriptRef.current = '';
    recognitionConfidenceRef.current = [];
    recognitionErrorRef.current = null;
    hasAudioBlobRef.current = false;
    setTranscript('');
    setEvaluation(null);
    setRecordedAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    isRecordingRef.current = true;
    setIsRecording(true);
    const now = Date.now();
    recordingStartTimeRef.current = now;
    setRecordingStartTime(now);
    setRecordingElapsedSec(0);
    setFinalElapsedSec(1);

    if (recordingElapsedTimerRef.current) clearInterval(recordingElapsedTimerRef.current);
    recordingElapsedTimerRef.current = setInterval(() => {
      setRecordingElapsedSec((Date.now() - now) / 1000);
    }, 200);

    // Visual target-cadence pacer during Echo/Loop recording
    if (practiceMode !== 'simultaneous') {
      startWordHighlightTimeline(sentenceTokens, playbackSpeed);
    }

    // Microphone failures are surfaced with the real reason (denied vs
    // no device vs busy), never silently scored as a failed attempt.
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      recognitionErrorRef.current = 'microphone_recording_unsupported';
      onShowToast(
        'Microphone recording is not supported in this browser. Try Chrome, Edge or Safari to practise aloud.'
      );
    } else {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia(micStreamConstraints());
        mediaStreamRef.current = stream;
        audioChunksRef.current = [];
        const chunks = audioChunksRef.current;
        const recorder = createSpeakingMediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onerror = () => {
          recognitionErrorRef.current = 'audio_recording_interrupted';
          onShowToast(
            'Audio recording was interrupted. Check your microphone and try again.'
          );
          stream?.getTracks().forEach((t) => t.stop());
          if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        };
        recorder.onstop = () => {
          const type = recorder.mimeType || chunks[0]?.type || '';
          const blob = new Blob(chunks, type ? { type } : undefined);
          const assessment = assessRecordedAudioBlob(blob);
          if (assessment.usable) {
            setRecordedAudioUrl(URL.createObjectURL(blob));
          } else if (isRecordingRef.current === false) {
            onShowToast(assessment.message);
          }
          stream?.getTracks().forEach((t) => t.stop());
          if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
          if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;
        };
        recorder.start(250);
      } catch (err) {
        stream?.getTracks().forEach((t) => t.stop());
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        const mapped = mapSpeakingMicError(err, {
          secureContext:
            typeof window !== 'undefined' ? window.isSecureContext : undefined
        });
        recognitionErrorRef.current = mapped.kind;
        onShowToast(mapped.message);
      }
    }

    if (practiceMode === 'simultaneous' && !isPlayingAudio) {
      setTimeout(() => {
        handlePlayNativeAudio();
      }, 200);
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognitionRef.current = recognition;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = loadSttLanguage();
        const accumulator = new TranscriptAccumulator();
        const restartGuard = new RecognitionRestartGuard();

        recognition.onresult = (e: any) => {
          for (let i = e.resultIndex; i < e.results.length; i++) {
            if (typeof e.results[i][0].confidence === 'number' && e.results[i][0].confidence > 0) {
              recognitionConfidenceRef.current.push(e.results[i][0].confidence);
            }
          }
          const { fullText: currentText } = accumulator.ingest(
            recognitionResultsFromEvent(e)
          );
          restartGuard.noteResult();
          transcriptRef.current = currentText;
          setTranscript(currentText);

          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = setTimeout(() => {
            if (currentText.split(/\s+/).length >= Math.floor(currentItem.targetSentence.split(/\s+/).length * 0.7)) {
              handleStopRecordingRef.current();
            }
          }, 2500);
        };

        recognition.onerror = (e: any) => {
          recognitionErrorRef.current = e?.error || 'speech_recognition_error';
          const info = mapSpeechRecognitionError(e?.error);
          if (info.message) onShowToast(info.message);
          if (info.fatal) restartGuard.markFatal();
        };

        recognition.onend = () => {
          accumulator.commitSession();
          if (isRecordingRef.current && recognitionRef.current === recognition) {
            restartGuard.scheduleRestart(() => {
              if (isRecordingRef.current && recognitionRef.current === recognition) {
                try { recognition.start(); } catch {}
              }
            });
          }
        };
        recognition.start();
      } catch (err: any) {
        recognitionErrorRef.current = err?.message || 'speech_recognition_unavailable';
      }
    } else {
      recognitionErrorRef.current = 'browser_speech_recognition_unsupported';
    }
  };

  handleStartRecordingRef.current = handleStartRecording;

  // Stop Recording & Process Honest Shadowing Practice Metrics (Never Fabricates an IELTS Band)
  const handleStopRecording = () => {
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    if (recordingElapsedTimerRef.current) {
      clearInterval(recordingElapsedTimerRef.current);
      recordingElapsedTimerRef.current = null;
    }
    if (wordHighlightTimerRef.current) {
      clearInterval(wordHighlightTimerRef.current);
      wordHighlightTimerRef.current = null;
    }
    setActiveWordIndex(null);
    if (!isRecordingRef.current && !isRecording) return;

    isRecordingRef.current = false;
    setIsRecording(false);

    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      try {
        rec.stop();
      } catch {}
    }

    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        if (audioChunksRef.current.length > 0) {
          hasAudioBlobRef.current = true;
        }
        mediaRecorderRef.current.stop();
      }
    } catch {}

    setIsEvaluating(true);
    const startTs = recordingStartTimeRef.current || recordingStartTime;
    const durationSec = Math.max(1, (Date.now() - startTs) / 1000);
    setFinalElapsedSec(durationSec);

    setTimeout(() => {
      setIsEvaluating(false);
      const rawSpoken = (transcriptRef.current || transcript).trim();
      const confSamples = recognitionConfidenceRef.current;
      const avgConf =
        confSamples.length > 0
          ? confSamples.reduce((a, b) => a + b, 0) / confSamples.length
          : null;
      const targetWordCount = currentItem.targetSentence.split(/\s+/).filter(Boolean).length;
      const expectedDurationSec = ((targetWordCount / 140) * 60) / Math.max(0.5, playbackSpeed);

      const result = evaluateShadowingAttempt({
        targetText: currentItem.targetSentence,
        spokenTranscript: rawSpoken,
        elapsedSec: durationSec,
        expectedDurationSec,
        hasAudioBlob: hasAudioBlobRef.current || Boolean(recordedAudioUrl),
        recognitionConfidence: avgConf,
        recognitionError: recognitionErrorRef.current
      });
      setEvaluation(result);

      if (result.status !== 'valid') {
        onShowToast(result.honestSummary);
        return;
      }

      setPracticedCount((prev) => prev + 1);
      setAccuracySum((prev) => prev + result.wordAccuracyPct);
      if (result.wordAccuracyPct >= 80) {
        setCurrentStreak((prev) => prev + 1);
        soundManager.playSuccess();
      } else {
        setCurrentStreak(0);
      }

      if (practiceMode === 'loop') {
        setLoopAttempts((prev) => prev + 1);
        if (result.wordAccuracyPct >= 90) {
          onShowToast('90%+ transcript alignment reached in Loop Drill. Listen back to verify rhythm and stress.');
        } else {
          onShowToast(`Word alignment: ${result.wordAccuracyPct}%. Try another pass to reach 90%+.`);
        }
      }
    }, 320);
  };

  handleStopRecordingRef.current = handleStopRecording;

  // Save problematic phrase to Mistake Vault
  const handleSaveToVault = () => {
    if (savedToVault) return;

    addMistake({
      title: `Shadowing: ${currentItem.topic} (${currentItem.bandTarget})`,
      userAnswer: transcript || 'Spoken trial recorded with accent divergence',
      correctAnswer: currentItem.targetSentence,
      explanation: `${currentItem.focusTip} Key phonetic focus words: ${currentItem.phoneticKeyWords.join(', ')}.`,
      module: 'speaking'
    });

    setSavedToVault(true);
    soundManager.playSuccess();
    onShowToast('Saved to Mistake Vault under Speaking Pronunciation!');
  };

  // Navigation handlers
  const handleNextSentence = useCallback(() => {
    setCurrentIndex((prev) => (prev < filteredItems.length - 1 ? prev + 1 : 0));
    soundManager.playBeep(600, 0.03);
  }, [filteredItems.length]);

  const handlePrevSentence = useCallback(() => {
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : filteredItems.length - 1));
    soundManager.playBeep(600, 0.03);
  }, [filteredItems.length]);

  // Keyboard shortcuts (Space = Listen, R = Record, ArrowLeft/Right = Navigate)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (studioMode !== 'shadowing') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handlePlayNativeAudio();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        if (isRecordingRef.current) {
          handleStopRecordingRef.current();
        } else {
          handleStartRecordingRef.current();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextSentence();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevSentence();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [studioMode, handlePlayNativeAudio, handleNextSentence, handlePrevSentence]);

  const avgAccuracy = practicedCount > 0 ? Math.round(accuracySum / practicedCount) : 0;
  const isCustomActive = currentItem.id.startsWith('custom_');

  const liveTelemetry = useMemo(
    () =>
      analyzeRealtimeShadowing({
        targetSentence: currentItem.targetSentence,
        liveTranscript: transcript,
        elapsedSec: isRecording ? Math.max(0.8, recordingElapsedSec) : finalElapsedSec,
        playbackSpeed,
        isFinal: !isRecording && Boolean(evaluation)
      }),
    [
      currentItem.targetSentence,
      transcript,
      isRecording,
      recordingElapsedSec,
      finalElapsedSec,
      playbackSpeed,
      evaluation
    ]
  );

  const handleSpeakEvaluatedWord = useCallback(
    (wordText: string) => {
      const cleanWord = wordText.replace(/^[^a-zA-Z'-]+|[^a-zA-Z'-]+$/g, '');
      if (!cleanWord) return;
      stopSpeech();
      setSpeakingWordText(wordText);
      speakWithWebSpeech(cleanWord, {
        rate: 0.75,
        gender: selectedVoice === 'speaker_05' || selectedVoice === 'speaker_18' ? 'female' : 'male',
        onStart: () => setSpeakingWordText(wordText),
        onEnd: () => setSpeakingWordText((prev) => (prev === wordText ? null : prev)),
        onError: () => setSpeakingWordText((prev) => (prev === wordText ? null : prev))
      });
    },
    [selectedVoice]
  );

  return (
    <div className="space-y-6 animate-fade-in pb-16">
      {/* 1. Header Banner & Studio Mode Toggle */}
      <div className="bg-[#0F4C45] text-white p-6 sm:p-7 rounded-2xl border border-[#1F8A70]/45 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0B3833] text-[#F4A62A] text-[11px] font-mono font-bold border border-white/10">
              <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>BAND 8.5+ PRONUNCIATION &amp; SHADOWING LAB</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight flex items-center gap-2.5 flex-wrap">
              <span>Shadowing &amp; Pronunciation Studio</span>
              <span className="text-xs font-mono font-bold bg-[#F4A62A] text-[#0E1F1E] px-2.5 py-0.5 rounded-lg">
                British RP · EN + <span lang="bn">বাংলা</span>
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-[#EEF3F1]/85 max-w-2xl leading-relaxed">
              Train native rhythm, intonation peaks, and consonant linking with live shadowing — or drill tricky IELTS minimal pairs, academic word stress, and voice-playback filler audits.
            </p>
          </div>

          {/* Quick Metrics Badge */}
          <div className="flex items-center gap-3 bg-[#0B3833] px-4 py-3 rounded-xl border border-white/10 shrink-0 tabular-nums">
            <div className="text-center px-2">
              <div className="text-[10px] text-[#EEF3F1]/70 uppercase font-bold font-mono">Practiced</div>
              <div className="text-lg font-bold text-white font-mono">{practicedCount}</div>
            </div>
            <div className="w-px h-8 bg-white/15"></div>
            <div className="text-center px-2">
              <div className="text-[10px] text-[#EEF3F1]/70 uppercase font-bold font-mono">Avg Match</div>
              <div className="text-lg font-bold text-[#F4A62A] font-mono">{avgAccuracy}%</div>
            </div>
            <div className="w-px h-8 bg-white/15"></div>
            <div className="text-center px-2">
              <div className="text-[10px] text-[#EEF3F1]/70 uppercase font-bold font-mono">Streak</div>
              <div className="text-lg font-bold text-emerald-300 font-mono flex items-center gap-1 justify-center">
                <Flame className="w-4 h-4 text-[#F4A62A]" />
                <span>{currentStreak}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Prominent 2-Mode Switcher: Shadowing vs Pronunciation & Minimal-Pair Drill */}
        <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#0B3833] border border-white/15">
          <button
            type="button"
            onClick={() => {
              setStudioMode('shadowing');
              soundManager.playBeep(600, 0.03);
            }}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              studioMode === 'shadowing'
                ? 'bg-[#F4A62A] text-[#0E1F1E]'
                : 'text-[#EEF3F1]/85 hover:text-white hover:bg-white/10'
            }`}
          >
            <Headphones className="w-4 h-4" />
            <span>1. Native Shadowing &amp; Cadence</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setStudioMode('pronunciation');
              soundManager.playBeep(640, 0.03);
            }}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
              studioMode === 'pronunciation'
                ? 'bg-[#F4A62A] text-[#0E1F1E]'
                : 'text-[#EEF3F1]/85 hover:text-white hover:bg-white/10'
            }`}
          >
            <Volume2 className="w-4 h-4" />
            <span>2. Pronunciation &amp; Minimal-Pair Drill (IPA + <span lang="bn">বাংলা</span>)</span>
          </button>
        </div>
      </div>

      {studioMode === 'pronunciation' ? (
        <PronunciationDrillStudio onShowToast={onShowToast} />
      ) : (
        <>
      {/* 2. Sticky Category Filter, Custom Composer Trigger & Mode Switcher */}
      <div className="sticky top-0 z-30 bg-[#FAF9F6]/95 dark:bg-[#0B1514]/95 backdrop-blur-md p-2.5 sm:p-3 rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] shadow-xs space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Category Filters */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
            {[
              { id: 'all', label: 'All Modules' },
              ...(customItems.length > 0
                ? [{ id: 'custom', label: `My Sentences (${customItems.length})` }]
                : []),
              { id: 'part1_fluency', label: 'Part 1: Everyday Fluency' },
              { id: 'part2_narrative', label: 'Part 2: Vivid Narratives' },
              { id: 'part3_academic', label: 'Part 3: Academic Arguments' },
              { id: 'collocations_markers', label: 'Band 8-9 Markers' },
              { id: 'pronunciation_drills', label: 'Consonant & Stress Drills' }
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat.id);
                  setCurrentIndex(0);
                  soundManager.playBeep(600, 0.03);
                }}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors duration-150 whitespace-nowrap cursor-pointer flex items-center shrink-0 ${
                  selectedCategory === cat.id
                    ? 'bg-[#0F4C45] text-white'
                    : 'bg-[#EEF3F1] dark:bg-[#11201E] text-[#354745] dark:text-[#C5D6D3] hover:bg-[#DFE8E5] dark:hover:bg-[#182D2A] border border-[#D3DDDA] dark:border-[#1E3330]'
                }`}
              >
                {cat.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setShowCustomComposer((v) => !v)}
              className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors duration-150 whitespace-nowrap cursor-pointer flex items-center gap-1.5 shrink-0 border ${
                showCustomComposer
                  ? 'bg-[#F4A62A] text-[#0E1F1E] border-[#F4A62A]'
                  : 'bg-white dark:bg-[#11201E] text-[#0F4C45] dark:text-[#F4A62A] border-[#0F4C45]/30 dark:border-[#F4A62A]/40 hover:bg-[#FEF6E6] dark:hover:bg-[#182D2A]'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Custom Sentence</span>
            </button>
          </div>

          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-start lg:self-auto">
            <div className="flex items-center gap-1 p-1 bg-[#EEF3F1] dark:bg-[#11201E] rounded-lg border border-[#D3DDDA] dark:border-[#1E3330]">
              <button
                type="button"
                onClick={() => {
                  setPracticeMode('echo');
                  soundManager.playBeep(600, 0.03);
                }}
                className={`min-h-[36px] px-2.5 py-1 rounded-md text-xs font-bold transition-colors duration-150 cursor-pointer flex items-center whitespace-nowrap ${
                  practiceMode === 'echo'
                    ? 'bg-[#0F4C45] text-white'
                    : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-white'
                }`}
                title="Listen first, then repeat with optional auto-record countdown"
              >
                Echo (Listen &amp; Repeat)
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelEchoCountdown();
                  setPracticeMode('simultaneous');
                  soundManager.playBeep(600, 0.03);
                }}
                className={`min-h-[36px] px-2.5 py-1 rounded-md text-xs font-bold transition-colors duration-150 cursor-pointer flex items-center whitespace-nowrap ${
                  practiceMode === 'simultaneous'
                    ? 'bg-[#0F4C45] text-white'
                    : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-white'
                }`}
                title="Speak concurrently with native speaker (200ms delay)"
              >
                Simultaneous
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelEchoCountdown();
                  setPracticeMode('loop');
                  soundManager.playBeep(600, 0.03);
                }}
                className={`min-h-[36px] px-2.5 py-1 rounded-md text-xs font-bold transition-colors duration-150 cursor-pointer flex items-center whitespace-nowrap ${
                  practiceMode === 'loop'
                    ? 'bg-[#0F4C45] text-white'
                    : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-white'
                }`}
                title="Repeat until 90%+ accuracy is reached"
              >
                Loop Drill{practiceMode === 'loop' && loopAttempts > 0 ? ` (${loopAttempts})` : ''}
              </button>
            </div>

            {practiceMode === 'echo' && (
              <button
                type="button"
                onClick={() => {
                  setAutoEchoAfterModel((v) => !v);
                  if (autoEchoAfterModel) cancelEchoCountdown();
                }}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors duration-150 cursor-pointer flex items-center gap-1.5 border whitespace-nowrap ${
                  autoEchoAfterModel
                    ? 'bg-[#FEF6E6] dark:bg-[#231D10] text-[#9A5B06] dark:text-[#F4A62A] border-[#F4A62A]'
                    : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-[#96B0AC] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
                }`}
                title="Automatically start 3-2-1 countdown to record right after the model finishes"
              >
                <Timer className="w-3.5 h-3.5" />
                <span>Auto-Echo {autoEchoAfterModel ? 'On' : 'Off'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Custom Sentence Composer */}
        {showCustomComposer && (
          <form
            onSubmit={handleAddCustomSentence}
            className="p-3.5 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            <div className="sm:col-span-3 space-y-1">
              <label className="text-[11px] font-mono font-bold uppercase text-[#566664] dark:text-[#96B0AC]">
                Topic Label (Optional)
              </label>
              <input
                type="text"
                value={customInputTopic}
                onChange={(e) => setCustomInputTopic(e.target.value)}
                placeholder="e.g., Part 2 Cue Card"
                className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-xs text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:border-[#0F4C45]"
              />
            </div>
            <div className="sm:col-span-6 space-y-1">
              <label className="text-[11px] font-mono font-bold uppercase text-[#566664] dark:text-[#96B0AC]">
                Sentence to Shadow
              </label>
              <input
                type="text"
                value={customInputText}
                onChange={(e) => setCustomInputText(e.target.value)}
                placeholder="Paste any IELTS sentence or spelling example to practice aloud..."
                className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-xs text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:border-[#0F4C45]"
              />
            </div>
            <div className="sm:col-span-3 flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 min-h-[42px] px-4 py-2 rounded-lg bg-[#0F4C45] hover:bg-[#145E55] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                Load Sentence
              </button>
              <button
                type="button"
                onClick={() => setShowCustomComposer(false)}
                className="min-h-[42px] min-w-[42px] rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-[#566664] dark:text-[#96B0AC] flex items-center justify-center cursor-pointer"
                aria-label="Close custom sentence form"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 3. Main Practice Card */}
      <div className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] p-4 sm:p-6 shadow-xs flex flex-col flex-1 gap-4">
        {/* Card Header & Speed / Voice Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-[#EEF3F1] dark:border-[#1E3330] shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-md bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#F4A62A] border border-[#D3DDDA] dark:border-[#1E3330] font-bold">
              {currentIndex + 1} / {filteredItems.length}
            </span>
            <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1] uppercase tracking-wider">
              {currentItem.topic}
            </span>
            <span className="text-[#566664] dark:text-[#96B0AC]">·</span>
            <span className="px-2 py-0.5 rounded-md bg-[#FEF6E6] dark:bg-[#231D10] text-[#9A5B06] dark:text-[#F4A62A] border border-[#F4A62A]/40 text-[11px] font-bold">
              Target Band {currentItem.bandTarget}
            </span>
            {isCustomActive && (
              <button
                type="button"
                onClick={() => {
                  setCustomItems((prev) => prev.filter((it) => it.id !== currentItem.id));
                  setCurrentIndex(0);
                }}
                className="px-2 py-0.5 rounded-md bg-[#EEF3F1] dark:bg-[#0B1514] text-[#566664] dark:text-[#96B0AC] hover:text-rose-600 text-[11px] font-sans font-semibold flex items-center gap-1 cursor-pointer"
                title="Remove this custom sentence from queue"
              >
                <X className="w-3 h-3" />
                <span>Remove</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Speed Selector */}
            <div className="flex items-center gap-0.5 bg-[#EEF3F1] dark:bg-[#0B1514] p-0.5 rounded-lg border border-[#D3DDDA] dark:border-[#1E3330] text-xs font-mono font-bold">
              {[0.75, 0.9, 1.0, 1.1].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setPlaybackSpeed(s);
                    audioService.setPlaybackRate(s);
                    soundManager.playBeep(600, 0.02);
                  }}
                  className={`min-h-[34px] px-2.5 py-1 rounded-md transition-colors cursor-pointer flex items-center ${
                    playbackSpeed === s
                      ? 'bg-[#0F4C45] text-white'
                      : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-white'
                  }`}
                  title={s === 0.75 ? 'Slow pace for phonetic articulation' : `${s}x speed`}
                >
                  {s}×
                </button>
              ))}
            </div>

            {/* Voice Model Selector */}
            <select
              value={selectedVoice}
              onChange={(e) => {
                setSelectedVoice(e.target.value as any);
                soundManager.playBeep(600, 0.03);
              }}
              className="min-h-[44px] w-full min-w-0 max-w-full bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1] rounded-lg px-2.5 py-1.5 outline-none focus:border-[#0F4C45] sm:w-auto sm:text-xs"
              title="Select authentic British Model Voice"
            >
              <option value="speaker_04">Prof. Arthur · Male British RP</option>
              <option value="speaker_05">Dr. Clara · Female British RP</option>
              <option value="speaker_17">Oliver Vance · Male British</option>
              <option value="speaker_18">Dr. Eleanor Vance · Female British</option>
            </select>
          </div>
        </div>

        {/* 4. Target Sentence Prompt Container (Interactive Word Follow-Along & Tap-to-Hear) */}
        <div className="relative p-4 sm:p-6 rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] space-y-4 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span className="flex items-center gap-2 font-bold text-[#0F4C45] dark:text-[#EEF3F1]">
              <Headphones className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
              <span>Target Model Speech (Native British RP)</span>
              <SoundWaveIndicator
                active={isPlayingAudio || speakingWordIdx !== null}
                size="sm"
                tone={isPlayingAudio ? 'pine' : 'gold'}
              />
            </span>
            <span className="text-[11px] text-[#566664] dark:text-[#96B0AC]">
              Intonation: <strong className="text-[#0E1F1E] dark:text-[#EEF3F1]">{currentItem.intonationPattern}</strong> · Tap any word to hear slowly
            </span>
          </div>

          {/* Interactive Word-by-Word Sentence Display */}
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-2 text-lg sm:text-2xl font-bold text-[#0E1F1E] dark:text-[#EEF3F1] leading-snug tracking-tight">
            {sentenceTokens.map((token, idx) => {
              const isModelActive = activeWordIndex === idx;
              const isTappedSpeaking = speakingWordIdx === idx;
              return (
                <button
                  key={`${idx}-${token}`}
                  type="button"
                  onClick={() => handleSpeakSingleWord(token, idx)}
                  title="Tap to hear this word slowly"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg transition-colors duration-150 cursor-pointer text-left ${
                    isTappedSpeaking
                      ? 'bg-[#F4A62A] text-[#0E1F1E]'
                      : isModelActive
                      ? 'bg-[#0F4C45] text-white'
                      : 'hover:bg-[#EEF3F1] dark:hover:bg-[#182D2A] hover:text-[#0F4C45] dark:hover:text-[#F4A62A]'
                  }`}
                >
                  <span>{token}</span>
                  {isTappedSpeaking && (
                    <SoundWaveIndicator active={true} size="sm" tone="pine" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Linguistic Coaching & Clickable Key Terms */}
          <div className="p-3.5 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-xs text-[#354745] dark:text-[#C5D6D3] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <Info className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-[#0E1F1E] dark:text-white">Pronunciation Coaching: </span>
                <span>{currentItem.focusTip}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="text-[10px] font-mono font-bold text-[#566664] dark:text-[#96B0AC] uppercase">
                Key Terms:
              </span>
              {currentItem.phoneticKeyWords.map((word) => (
                <button
                  key={word}
                  type="button"
                  onClick={() => handleSpeakSingleWord(word, -1)}
                  className="px-2.5 py-1 rounded-md bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#0F4C45] hover:text-white dark:hover:bg-[#F4A62A] dark:hover:text-[#0E1F1E] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0F4C45] dark:text-[#F4A62A] font-mono text-[11px] font-bold transition-colors cursor-pointer"
                  title="Tap to pronounce key word"
                >
                  {word}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 5. Docked Action Controls, Countdown, A/B Comparison & Evaluation */}
        <div className="sticky bottom-0 z-20 bg-white/95 dark:bg-[#11201E]/95 backdrop-blur-md border-t border-[#D3DDDA] dark:border-[#1E3330] pt-3 pb-[max(0.75rem,calc(env(safe-area-inset-bottom)+4.25rem))] sm:pb-3 rounded-b-xl mt-auto shrink-0 space-y-3">
          {/* Guided Auto-Echo Countdown Strip */}
          {echoCountdown !== null && (
            <div className="p-3 rounded-xl bg-[#FEF6E6] dark:bg-[#231D10] border border-[#F4A62A] flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-[#0E1F1E] dark:text-[#F4A62A]">
                <Timer className="w-4 h-4 text-[#9A5B06] dark:text-[#F4A62A]" />
                <span>Auto-Echo ready — microphone starts in {echoCountdown}...</span>
              </div>
              <button
                type="button"
                onClick={cancelEchoCountdown}
                className="min-h-[34px] px-3 py-1 rounded-md bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-[#EEF3F1] font-bold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Primary Listen & Record Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handlePlayNativeAudio}
              className={`min-h-[48px] px-5 py-3 rounded-xl font-bold text-xs sm:text-sm transition-colors duration-150 flex items-center justify-center gap-2.5 cursor-pointer whitespace-nowrap ${
                isPlayingAudio
                  ? 'bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E]'
                  : 'bg-[#0F4C45] hover:bg-[#145E55] text-white'
              }`}
              title="Listen to authentic British pronunciation (Shortcut: Space)"
            >
              {isPlayingAudio ? (
                <>
                  <Pause className="w-4 h-4 fill-current shrink-0" />
                  <span>Pause Native Model</span>
                  <SoundWaveIndicator active={true} size="sm" tone="pine" />
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 shrink-0" />
                  <span>Listen to Native Model ({playbackSpeed}×)</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={isRecording ? handleStopRecording : handleStartRecording}
              className={`min-h-[48px] px-5 py-3 rounded-xl font-bold text-xs sm:text-sm transition-colors duration-150 flex items-center justify-center gap-2.5 cursor-pointer whitespace-nowrap ${
                isRecording
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E]'
              }`}
              title={isRecording ? 'Finish speaking (Shortcut: R)' : 'Record your voice (Shortcut: R)'}
            >
              {isRecording ? (
                <>
                  <MicOff className="w-4 h-4 shrink-0" />
                  <span>Stop &amp; Check Alignment</span>
                  <SoundWaveIndicator active={true} size="sm" tone="light" />
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4 shrink-0" />
                  <span>
                    {practiceMode === 'simultaneous'
                      ? 'Start Simultaneous Shadow'
                      : 'Shadow Now (Record)'}
                  </span>
                </>
              )}
            </button>
          </div>

          {/* Smooth A/B Comparison Strip when User Recording Exists */}
          {recordedAudioUrl && !isRecording && (
            <div className="p-2.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#354745] dark:text-[#C5D6D3] flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                <span>
                  {abComparePhase === 'model'
                    ? 'Playing Step 1: Native Model...'
                    : abComparePhase === 'pause'
                    ? 'Transitioning to your voice...'
                    : abComparePhase === 'user'
                    ? 'Playing Step 2: Your Recorded Voice...'
                    : 'Compare your rhythm side-by-side against the British model'}
                </span>
                {(abComparePhase === 'model' || abComparePhase === 'user' || isPlayingUserRecording) && (
                  <SoundWaveIndicator
                    active={true}
                    size="sm"
                    tone={abComparePhase === 'user' || isPlayingUserRecording ? 'gold' : 'pine'}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCompareAB}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    abComparePhase !== 'idle'
                      ? 'bg-rose-600 text-white'
                      : 'bg-[#0F4C45] hover:bg-[#145E55] text-white'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{abComparePhase !== 'idle' ? 'Stop Compare' : 'Compare: Model → Yours'}</span>
                </button>

                <button
                  type="button"
                  onClick={handlePlayUserRecording}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-white dark:bg-[#11201E] hover:bg-[#F7F9F8] dark:hover:bg-[#182D2A] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {isPlayingUserRecording ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>Stop My Voice</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Play My Voice</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Live Audio Waveform + Real-Time Phoneme Comparison & Pace Telemetry */}
          {isRecording && (
            <div className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#0F4C45]/35 dark:border-[#F4A62A]/40 space-y-3 animate-fade-in max-h-[38vh] overflow-y-auto overscroll-contain">
              <div className="flex items-center justify-between text-xs text-[#0E1F1E] dark:text-[#EEF3F1] font-bold">
                <span className="flex items-center gap-2">
                  <SoundWaveIndicator active={true} size="sm" tone="pine" />
                  <span>Live Shadowing — follow the highlighted cadence bar</span>
                </span>
                <span className="font-mono text-[10px] text-[#566664] dark:text-[#96B0AC] tabular-nums">
                  {recordingElapsedSec.toFixed(1)}s · LIVE MIC
                </span>
              </div>
              <AudioWaveformVisualizer isRecording={isRecording} height={36} showMetrics={false} />
              <RealtimePhonemePacePanel
                mode="live"
                telemetry={liveTelemetry}
                playbackSpeed={playbackSpeed}
              />
            </div>
          )}

          {/* Evaluating loader */}
          {isEvaluating && (
            <div className="p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-center text-xs text-[#566664] dark:text-[#96B0AC] flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A] animate-spin" />
              <span>Analyzing lexical alignment and pacing...</span>
            </div>
          )}

          {/* Honest Shadowing Practice Metrics (Never Fabricates an IELTS Band) */}
          {evaluation && (
            <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] space-y-3.5 animate-fade-in max-h-[38vh] overflow-y-auto overscroll-contain">
              {evaluation.status !== 'valid' ? (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-rose-800 dark:text-rose-200">
                      {evaluation.status === 'recognition_failed'
                        ? 'Speech Recognition Unavailable'
                        : 'No Clear Speech Captured'}
                    </span>
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Try Recording Again</span>
                    </button>
                  </div>
                  <p className="text-xs font-semibold text-rose-900 dark:text-rose-100">{evaluation.honestSummary}</p>
                  <p className="text-[11px] text-rose-700 dark:text-rose-300">{evaluation.practiceGuidance}</p>
                </div>
              ) : (
                <>
                  {/* Header Score Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[#D3DDDA] dark:border-[#1E3330]">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center font-bold text-white shrink-0 tabular-nums ${
                          evaluation.wordAccuracyPct >= 85
                            ? 'bg-emerald-700'
                            : evaluation.wordAccuracyPct >= 70
                            ? 'bg-[#0F4C45]'
                            : 'bg-amber-600'
                        }`}
                      >
                        <span className="text-base leading-none">{evaluation.wordAccuracyPct}%</span>
                        <span className="text-[8px] uppercase font-mono opacity-85">Words</span>
                      </div>
                      <div>
                        <div className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1] flex items-center gap-2 flex-wrap">
                          <span>Shadowing Alignment (Practice Only)</span>
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0F4C45] dark:text-[#F4A62A] font-bold font-mono tabular-nums">
                            {evaluation.wpm} WPM · {evaluation.paceStatus.replace('_', ' ')}
                          </span>
                          <span className="text-[11px] text-[#566664] dark:text-[#96B0AC] font-mono">
                            Not an IELTS Band
                          </span>
                        </div>
                        <div className="text-xs text-[#354745] dark:text-[#C5D6D3] mt-0.5">{evaluation.honestSummary}</div>
                        <div className="text-[11px] text-[#566664] dark:text-[#96B0AC] mt-0.5">{evaluation.practiceGuidance}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleSaveToVault}
                        disabled={savedToVault}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 border cursor-pointer ${
                          savedToVault
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800'
                            : 'bg-white dark:bg-[#11201E] hover:bg-[#EEF3F1] dark:hover:bg-[#182D2A] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1E3330]'
                        }`}
                        title="Save sentence to Mistake Vault for spaced repetition"
                      >
                        <Archive className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
                        <span>{savedToVault ? 'Saved' : 'Save'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleStartRecording}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0F4C45] hover:bg-[#145E55] text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Retry</span>
                      </button>
                    </div>
                  </div>

                  {/* Transparent Metric Breakdown */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-[11px] tabular-nums">
                    <div className="p-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330]">
                      <div className="text-[#566664] dark:text-[#96B0AC] font-mono uppercase text-[9px]">Matched</div>
                      <div className="font-bold text-emerald-700 dark:text-emerald-400">
                        {evaluation.matchedCount}/{evaluation.targetWordCount}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330]">
                      <div className="text-[#566664] dark:text-[#96B0AC] font-mono uppercase text-[9px]">Missing</div>
                      <div className="font-bold text-rose-700 dark:text-rose-400">{evaluation.missingCount}</div>
                    </div>
                    <div className="p-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330]">
                      <div className="text-[#566664] dark:text-[#96B0AC] font-mono uppercase text-[9px]">Substituted</div>
                      <div className="font-bold text-amber-700 dark:text-amber-400">{evaluation.substitutedCount}</div>
                    </div>
                    <div className="p-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330]">
                      <div className="text-[#566664] dark:text-[#96B0AC] font-mono uppercase text-[9px]">Extra</div>
                      <div className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">{evaluation.extraCount}</div>
                    </div>
                    <div className="p-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330]">
                      <div className="text-[#566664] dark:text-[#96B0AC] font-mono uppercase text-[9px]">Timing Sync</div>
                      <div className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1] capitalize">
                        {evaluation.timingSyncStatus.replace('_', ' ')}
                      </div>
                    </div>
                  </div>

                  {/* Real-Time Phoneme Comparison & Pace Inspector */}
                  <RealtimePhonemePacePanel
                    mode="final"
                    telemetry={liveTelemetry}
                    playbackSpeed={playbackSpeed}
                    onSpeakWord={handleSpeakEvaluatedWord}
                    speakingWord={speakingWordText}
                  />

                  <p className="text-[11px] text-[#566664] dark:text-[#96B0AC] italic">{evaluation.disclaimer}</p>
                </>
              )}

              {/* Candidate Voice Playback & Filler-Word Highlighter */}
              {(transcript || recordedAudioUrl) && (
                <SpeakingTranscriptHighlighter
                  transcript={transcript}
                  audioUrl={recordedAudioUrl}
                  contextLabel={`Shadowing: ${currentItem.topic}`}
                  onShowToast={onShowToast}
                  compact
                />
              )}
            </div>
          )}

          {/* Bottom Navigation Bar + Keyboard Hints */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EEF3F1] dark:border-[#1E3330]">
            <button
              type="button"
              onClick={handlePrevSentence}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#DFE8E5] dark:hover:bg-[#182D2A] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-[#EEF3F1] font-bold text-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            <div className="text-[11px] text-[#566664] dark:text-[#96B0AC] font-mono text-center">
              Sentence {currentIndex + 1} of {filteredItems.length} · Space: Listen · R: Record · ←/→: Next
            </div>

            <button
              type="button"
              onClick={handleNextSentence}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-[#0F4C45] hover:bg-[#145E55] text-white font-bold text-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 8. Spaced Repetition Coaching Card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[#EEF3F1] dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F4C45] text-[#F4A62A] flex items-center justify-center shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1] text-sm">
              How Shadowing Builds Spoken Rhythm &amp; Chunking
            </div>
            <p className="text-[#354745] dark:text-[#C5D6D3] mt-0.5 leading-relaxed">
              Shadowing 10 sentences daily trains natural phrase chunking, pacing, and sentence stress. Use <strong>Compare: Model → Yours</strong> to hear intonation differences immediately.
            </p>
          </div>
        </div>

        {onNavigateToVault && (
          <button
            type="button"
            onClick={onNavigateToVault}
            className="min-h-[42px] px-3.5 py-2 rounded-lg bg-white dark:bg-[#0B1514] hover:bg-[#F7F9F8] dark:hover:bg-[#182D2A] text-[#0F4C45] dark:text-[#F4A62A] font-bold border border-[#D3DDDA] dark:border-[#1E3330] shrink-0 transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Archive className="w-4 h-4" />
            <span>View Saved Mistakes</span>
          </button>
        )}
      </div>
        </>
      )}
    </div>
  );
};
