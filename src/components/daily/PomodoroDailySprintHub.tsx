import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Flame,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  List,
  Maximize2,
  MessageSquareQuote,
  Minimize2,
  Pause,
  PenTool,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Volume2,
  VolumeX
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { SprintQuotaTier } from '../../data/dailyBanglaSprintData';
import {
  DailyMasteryExamModal,
  DailyMasteryExamSummary,
  loadTodayMasteryExamSummary
} from './DailyMasteryExamModal';
import { audioManager } from '../../services/AudioManager';
import {
  triggerBarnabyCelebration,
  triggerBarnabyPerformanceReaction
} from '../../utils/barnabyStateEngine';
import { PomodoroStarConfettiOverlay } from './PomodoroStarConfettiOverlay';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';
import {
  dailyQuotaLabel,
  DailySprintProgressState,
  DAILY_SPRINT_SYNCED_EVENT,
  loadDailySprintProgress,
  markVocabMasteredToday,
  recordPomodoroFocus,
  saveDailySprintProgress,
  SentenceStructureDailyCount,
  sentenceStructureRotationAnchorOf,
  setSentenceStructureDailyCount,
  setSynonymDailyCount,
  SynonymDailyCount,
  synonymRotationAnchorOf,
  toggleMasteredVocab
} from '../../utils/dailySprintProgressStore';
import { SynonymDailyCountSelector } from './SynonymDailyCountSelector';
import { SentenceStructureDailyCountSelector } from './SentenceStructureDailyCountSelector';
import { SentenceStructureDailyPanel } from './SentenceStructureDailyPanel';
import {
  BanglaVoiceGender,
  countOfflineAudioPackClips,
  getPreferredBanglaVoiceGender,
  precacheDailyAudioPack,
  setPreferredBanglaVoiceGender,
  speakBanglaCue,
  speakEnglishTerm
} from '../../utils/banglaSpeech';
import {
  computeSmartSprintBrief,
  DailySprintRotatedPools,
  getListening1200SpellingItems,
  getRotatedDailySprintPools,
  LISTENING_1200_CATEGORY_LIST,
  SmartSprintBrief
} from '../../utils/smartSprintEngine';
import { isSpellingAnswerMatch } from '../../data/ieltsSpellingData';
import { getDhakaDateKey } from '../../utils/dailySprintRotation';
import { SmartDailySpellingTrainer } from './SmartDailySpellingTrainer';
import { SmartDailyCardTrainer } from './SmartDailyCardTrainer';
import { Section1SpeedSprintPanel } from './Section1SpeedSprintPanel';
import { PhoneticConfusionDrillPanel } from './PhoneticConfusionDrillPanel';
import { SentenceDictationReplayPanel } from './SentenceDictationReplayPanel';
import { WeakSpotWarmupPanel } from './WeakSpotWarmupPanel';
import { UserProfile } from '../../types';
import {
  remapOptionRefsInExplanation,
  shuffleOptionsWithKeys
} from '../../utils/optionShuffle';

export type DailySprintTabId = 'vocabulary' | 'idioms' | 'phrases' | 'spelling' | 'grammar' | 'synonyms' | 'sentence-structures';

interface PomodoroPreset {
  id: '25_5' | '15_5' | '50_10';
  label: string;
  focusMinutes: number;
  breakMinutes: number;
}

const POMODORO_PRESETS: PomodoroPreset[] = [
  { id: '15_5', label: '15 / 5 min', focusMinutes: 15, breakMinutes: 5 },
  { id: '25_5', label: '25 / 5 min', focusMinutes: 25, breakMinutes: 5 },
  { id: '50_10', label: '50 / 10 min', focusMinutes: 50, breakMinutes: 10 }
];

export interface PomodoroDailySprintHubProps {
  user?: UserProfile | null;
  onShowToast?: (msg: string) => void;
  onNavigate?: (path: string) => void;
  compactHeader?: boolean;
  pools?: DailySprintRotatedPools;
  smartBrief?: SmartSprintBrief;
  cycleOffset?: number;
  onCycleOffsetChange?: (offset: number) => void;
  initialTab?: DailySprintTabId;
}

export const PomodoroDailySprintHub: React.FC<PomodoroDailySprintHubProps> = ({
  user,
  onShowToast,
  onNavigate,
  pools: propPools,
  smartBrief: propSmartBrief,
  cycleOffset: propCycleOffset,
  onCycleOffsetChange,
  initialTab
}) => {
  const [sprintState, setSprintState] = useState<DailySprintProgressState>(() =>
    loadDailySprintProgress()
  );
  const [banglaVoice, setBanglaVoice] = useState<BanglaVoiceGender>(() =>
    getPreferredBanglaVoiceGender()
  );
  const [internalCycleOffset, setInternalCycleOffset] = useState<number>(0);
  const effectiveCycleOffset = propCycleOffset ?? internalCycleOffset;

  const smartBrief = useMemo(
    () => propSmartBrief ?? computeSmartSprintBrief(user, sprintState),
    [propSmartBrief, sprintState, user]
  );

  const pools = useMemo(
    () =>
      propPools ??
      getRotatedDailySprintPools(sprintState.quotaTier, getDhakaDateKey(), effectiveCycleOffset, {
        userId: user?.id ?? null,
        synonymDailyCount: sprintState.synonymDailyCount,
        synonymRotationAnchor: synonymRotationAnchorOf(sprintState),
        sentenceStructureDailyCount: sprintState.sentenceStructureDailyCount,
        sentenceStructureRotationAnchor: sentenceStructureRotationAnchorOf(sprintState)
      }),
    [effectiveCycleOffset, propPools, sprintState, user?.id]
  );

  const [activeTab, setActiveTab] = useState<DailySprintTabId>(
    () => initialTab ?? smartBrief.recommendedTab ?? 'vocabulary'
  );
  const [viewMode, setViewMode] = useState<'flashcard' | 'list'>('flashcard');
  const [cardIndexByTab, setCardIndexByTab] = useState<Record<DailySprintTabId, number>>({
    vocabulary: 0,
    idioms: 0,
    phrases: 0,
    spelling: 0,
    grammar: 0,
    synonyms: 0,
    'sentence-structures': 0
  });
  const [revealedFlashcardIds, setRevealedFlashcardIds] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pendingOnly, setPendingOnly] = useState<boolean>(false);

  // Pomodoro Timer State
  const [selectedPresetId, setSelectedPresetId] = useState<PomodoroPreset['id']>(
    () => smartBrief.recommendedPreset || '25_5'
  );
  const activePreset =
    POMODORO_PRESETS.find((p) => p.id === selectedPresetId) || POMODORO_PRESETS[1];
  const [pomodoroPhase, setPomodoroPhase] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState<number>(activePreset.focusMinutes * 60);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isFullscreenFocus, setIsFullscreenFocus] = useState<boolean>(false);
  const [uiSoundEnabled, setUiSoundEnabled] = useState<boolean>(() =>
    audioManager.isUiSoundEnabled()
  );

  // Spelling Quick-Check / Type-the-Word Drill State
  const [spellingSourceMode, setSpellingSourceMode] = useState<'daily' | 'listening1200'>('daily');
  const [listening1200Category, setListening1200Category] = useState<string>('All');
  const [spellingDrillIdx, setSpellingDrillIdx] = useState<number>(0);
  const [spellingInput, setSpellingInput] = useState<string>('');
  const [spellingFeedback, setSpellingFeedback] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [hideSpellingTargetWord, setHideSpellingTargetWord] = useState<boolean>(false);
  const [spellingLabMode, setSpellingLabMode] = useState<'smart' | 'speed60' | 'confusion' | 'sentence'>('smart');

  // Grammar Quick-Check State (ruleId -> selected option index)
  const [grammarAnswers, setGrammarAnswers] = useState<Record<string, number>>({});

  // Daily Mastery Exam Modal State
  const [isMasteryExamOpen, setIsMasteryExamOpen] = useState<boolean>(false);
  const [confettiBurstCount, setConfettiBurstCount] = useState<number>(0);
  const [examSummary, setExamSummary] = useState<DailyMasteryExamSummary | null>(() =>
    loadTodayMasteryExamSummary()
  );

  // Offline Audio Commute Pack State
  const [audioPackStatus, setAudioPackStatus] = useState<'idle' | 'caching' | 'ready'>('idle');
  const [audioPackProgress, setAudioPackProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0
  });
  const [offlineClipsCount, setOfflineClipsCount] = useState<number>(0);
  const spellingStreakRef = useRef(0);

  useEffect(() => {
    void countOfflineAudioPackClips().then((cnt) => {
      if (cnt > 0) setOfflineClipsCount(cnt);
    });
  }, []);

  const updateSprintState = useCallback(
    (updater: (prev: DailySprintProgressState) => DailySprintProgressState) => {
      setSprintState((prev) => {
        const next = updater(prev);
        return saveDailySprintProgress(next);
      });
    },
    []
  );

  useEffect(() => {
    const syncFromStore = () => {
      setSprintState(loadDailySprintProgress());
      setExamSummary(loadTodayMasteryExamSummary());
    };
    const syncBanglaVoice = () => {
      setBanglaVoice(getPreferredBanglaVoiceGender());
    };
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, syncFromStore);
    window.addEventListener('bandsprint_cloud_sync_updated', syncFromStore);
    window.addEventListener('bandsprint_bangla_voice_changed', syncBanglaVoice);
    window.addEventListener('ielts_voice_gender_changed', syncBanglaVoice);
    return () => {
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, syncFromStore);
      window.removeEventListener('bandsprint_cloud_sync_updated', syncFromStore);
      window.removeEventListener('bandsprint_bangla_voice_changed', syncBanglaVoice);
      window.removeEventListener('ielts_voice_gender_changed', syncBanglaVoice);
    };
  }, []);

  const exitFullscreenFocus = useCallback(() => {
    setIsFullscreenFocus(false);
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    } catch {}
  }, []);

  const enterFullscreenFocus = useCallback(() => {
    setIsFullscreenFocus(true);
    try {
      if (typeof document !== 'undefined' && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {}
  }, []);

  const toggleFullscreenFocus = useCallback(() => {
    audioManager.playUiClick('toggle');
    if (isFullscreenFocus) {
      exitFullscreenFocus();
    } else {
      enterFullscreenFocus();
    }
  }, [enterFullscreenFocus, exitFullscreenFocus, isFullscreenFocus]);

  const { overlayClassName } = useFullScreenSection(isFullscreenFocus);

  useEffect(() => {
    if (!isFullscreenFocus) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        audioManager.playUiClick('soft');
        exitFullscreenFocus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exitFullscreenFocus, isFullscreenFocus]);

  const activeVocabList = pools.vocabulary;
  const activeIdiomList = pools.idioms;
  const activePhraseList = pools.phrases;
  const activeSpellingList = pools.spelling;
  const activeGrammarList = pools.grammar;
  const activeSynonymList = pools.synonyms ?? [];
  const activeSentenceStructureList = pools.sentenceStructures ?? [];

  const qLower = searchQuery.trim().toLowerCase();

  const filteredVocabList = useMemo(
    () =>
      activeVocabList.filter((item) => {
        if (pendingOnly && sprintState.masteredVocabIds.includes(item.id)) return false;
        if (!qLower) return true;
        return (
          item.word.toLowerCase().includes(qLower) ||
          item.banglaMeaning.toLowerCase().includes(qLower) ||
          item.englishDefinition.toLowerCase().includes(qLower)
        );
      }),
    [activeVocabList, pendingOnly, qLower, sprintState.masteredVocabIds]
  );

  const filteredIdiomList = useMemo(
    () =>
      activeIdiomList.filter((item) => {
        if (pendingOnly && sprintState.masteredIdiomIds.includes(item.id)) return false;
        if (!qLower) return true;
        return (
          item.idiom.toLowerCase().includes(qLower) ||
          item.banglaMeaning.toLowerCase().includes(qLower) ||
          item.naturalMeaning.toLowerCase().includes(qLower)
        );
      }),
    [activeIdiomList, pendingOnly, qLower, sprintState.masteredIdiomIds]
  );

  const filteredPhraseList = useMemo(
    () =>
      activePhraseList.filter((item) => {
        if (pendingOnly && sprintState.masteredPhraseIds.includes(item.id)) return false;
        if (!qLower) return true;
        return (
          item.phrase.toLowerCase().includes(qLower) ||
          item.banglaMeaning.toLowerCase().includes(qLower) ||
          item.category.toLowerCase().includes(qLower)
        );
      }),
    [activePhraseList, pendingOnly, qLower, sprintState.masteredPhraseIds]
  );

  const displayedSpellingList = useMemo(
    () =>
      spellingSourceMode === 'listening1200'
        ? getListening1200SpellingItems(listening1200Category)
        : activeSpellingList,
    [spellingSourceMode, listening1200Category, activeSpellingList]
  );

  const filteredSpellingList = useMemo(
    () =>
      displayedSpellingList.filter((item) => {
        if (pendingOnly && sprintState.masteredSpellingIds.includes(item.id)) return false;
        if (!qLower) return true;
        return (
          item.word.toLowerCase().includes(qLower) ||
          item.banglaMeaning.toLowerCase().includes(qLower) ||
          item.trapNote.toLowerCase().includes(qLower)
        );
      }),
    [displayedSpellingList, pendingOnly, qLower, sprintState.masteredSpellingIds]
  );

  const filteredGrammarList = useMemo(
    () =>
      activeGrammarList.filter((rule) => {
        if (pendingOnly && sprintState.masteredGrammarIds.includes(rule.id)) return false;
        if (!qLower) return true;
        return (
          rule.title.toLowerCase().includes(qLower) ||
          rule.banglaExplanation.toLowerCase().includes(qLower) ||
          rule.englishExplanation.toLowerCase().includes(qLower)
        );
      }),
    [activeGrammarList, pendingOnly, qLower, sprintState.masteredGrammarIds]
  );

  const filteredSynonymList = useMemo(
    () =>
      activeSynonymList.filter((item) => {
        if (pendingOnly && (sprintState.masteredSynonymIds ?? []).includes(item.id)) return false;
        if (!qLower) return true;
        return (
          item.headword.toLowerCase().includes(qLower) ||
          item.banglaMeaning.toLowerCase().includes(qLower) ||
          item.synonyms.some((alt) => alt.word.toLowerCase().includes(qLower))
        );
      }),
    [activeSynonymList, pendingOnly, qLower, sprintState.masteredSynonymIds]
  );

  const filteredSentenceStructureList = useMemo(
    () =>
      activeSentenceStructureList.filter((item) => {
        if (pendingOnly && (sprintState.masteredSentenceStructureIds ?? []).includes(item.id)) return false;
        if (!qLower) return true;
        return (
          item.name.toLowerCase().includes(qLower) ||
          item.formula.toLowerCase().includes(qLower) ||
          item.bangla.toLowerCase().includes(qLower)
        );
      }),
    [activeSentenceStructureList, pendingOnly, qLower, sprintState.masteredSentenceStructureIds]
  );

  const vocabDoneCount = useMemo(
    () => activeVocabList.filter((item) => sprintState.masteredVocabIds.includes(item.id)).length,
    [activeVocabList, sprintState.masteredVocabIds]
  );
  const idiomDoneCount = useMemo(
    () => activeIdiomList.filter((item) => sprintState.masteredIdiomIds.includes(item.id)).length,
    [activeIdiomList, sprintState.masteredIdiomIds]
  );
  const phraseDoneCount = useMemo(
    () =>
      activePhraseList.filter((item) => sprintState.masteredPhraseIds.includes(item.id)).length,
    [activePhraseList, sprintState.masteredPhraseIds]
  );
  const spellingDoneCount = useMemo(
    () =>
      activeSpellingList.filter((item) => sprintState.masteredSpellingIds.includes(item.id)).length,
    [activeSpellingList, sprintState.masteredSpellingIds]
  );
  const grammarDoneCount = useMemo(
    () =>
      activeGrammarList.filter((item) => sprintState.masteredGrammarIds.includes(item.id)).length,
    [activeGrammarList, sprintState.masteredGrammarIds]
  );

  const synonymDoneCount = useMemo(
    () =>
      activeSynonymList.filter((item) =>
        (sprintState.masteredSynonymIds ?? []).includes(item.id)
      ).length,
    [activeSynonymList, sprintState.masteredSynonymIds]
  );

  const sentenceStructureDoneCount = useMemo(
    () =>
      activeSentenceStructureList.filter((item) =>
        (sprintState.masteredSentenceStructureIds ?? []).includes(item.id)
      ).length,
    [activeSentenceStructureList, sprintState.masteredSentenceStructureIds]
  );

  const totalTargetsCount =
    activeVocabList.length +
    activeIdiomList.length +
    activePhraseList.length +
    activeSpellingList.length +
    activeGrammarList.length +
    activeSynonymList.length +
    activeSentenceStructureList.length;

  const totalDoneCount =
    vocabDoneCount + idiomDoneCount + phraseDoneCount + spellingDoneCount + grammarDoneCount + synonymDoneCount + sentenceStructureDoneCount;

  const overallSprintPct =
    totalTargetsCount > 0 ? Math.round((totalDoneCount / totalTargetsCount) * 100) : 0;

  const completedCategoriesCount = [
    vocabDoneCount >= activeVocabList.length,
    idiomDoneCount >= activeIdiomList.length,
    phraseDoneCount >= activePhraseList.length,
    spellingDoneCount >= activeSpellingList.length,
    grammarDoneCount >= activeGrammarList.length,
    synonymDoneCount >= activeSynonymList.length,
    sentenceStructureDoneCount >= activeSentenceStructureList.length
  ].filter(Boolean).length;

  const isMasteryExamHighlighted =
    sprintState.pomodoroBlocksCompleted >= 1 ||
    completedCategoriesCount >= 1 ||
    overallSprintPct >= 25;

  const handlePomodoroBlockFinished = useCallback(() => {
    audioManager.playPomodoroComplete();
    setConfettiBurstCount((c) => c + 1);
    if (pomodoroPhase === 'focus') {
      const focusMins = activePreset.focusMinutes;
      updateSprintState((prev) =>
        recordPomodoroFocus(prev, { minutes: focusMins, earnedBlock: true })
      );
      try {
        triggerBarnabyCelebration('pomodoro_sprint');
        window.dispatchEvent(
          new CustomEvent('bandsprint_pomodoro_completed', {
            detail: { minutes: focusMins }
          })
        );
      } catch {}
      onShowToast?.(
        `Pomodoro Focus Block (${focusMins}m) complete! Time for a ${activePreset.breakMinutes}m breather or the Daily Mastery Exam.`
      );
      setPomodoroPhase('break');
      setSecondsLeft(activePreset.breakMinutes * 60);
      setIsRunning(false);
    } else {
      try {
        triggerBarnabyCelebration('pomodoro_sprint');
      } catch {}
      onShowToast?.('Break finished! Ready for your next IELTS Focus Sprint.');
      setPomodoroPhase('focus');
      setSecondsLeft(activePreset.focusMinutes * 60);
      setIsRunning(false);
    }
  }, [activePreset, onShowToast, pomodoroPhase, updateSprintState]);

  // Manual finish logs ACTUAL elapsed focus time only. The full preset
  // minutes/block are earned solely by timer expiry — repeated Complete
  // clicks must not manufacture focus blocks.
  const handleManualPomodoroFinish = useCallback(() => {
    if (pomodoroPhase !== 'focus') {
      handlePomodoroBlockFinished();
      return;
    }
    const elapsedSec = activePreset.focusMinutes * 60 - secondsLeft;
    if (elapsedSec < 60) {
      onShowToast?.('Focus for at least 1 minute before logging this block.');
      return;
    }
    const elapsedMins = Math.floor(elapsedSec / 60);
    const earnedBlock = elapsedSec >= activePreset.focusMinutes * 60 * 0.9;
    updateSprintState((prev) =>
      recordPomodoroFocus(prev, { minutes: elapsedMins, earnedBlock })
    );
    onShowToast?.(
      earnedBlock
        ? `Focus block complete — ${elapsedMins}m logged.`
        : `${elapsedMins}m of focus logged (block needs the full ${activePreset.focusMinutes}m).`
    );
    setPomodoroPhase('break');
    setSecondsLeft(activePreset.breakMinutes * 60);
    setIsRunning(false);
  }, [activePreset, handlePomodoroBlockFinished, onShowToast, pomodoroPhase, secondsLeft, updateSprintState]);

  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setTimeout(() => handlePomodoroBlockFinished(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning, handlePomodoroBlockFinished]);

  const handleToggleStartPause = () => {
    setIsRunning((prevRunning) => {
      const nextRunning = !prevRunning;
      if (nextRunning) {
        audioManager.playPomodoroStart();
        if (selectedPresetId === '25_5' && !isFullscreenFocus) {
          enterFullscreenFocus();
        }
      } else {
        audioManager.playPomodoroPause();
      }
      return nextRunning;
    });
  };

  const handleToggleUiSounds = () => {
    const next = !uiSoundEnabled;
    audioManager.setUiSoundEnabled(next);
    setUiSoundEnabled(next);
    if (next) {
      audioManager.playUiClick('toggle');
    }
  };

  const handleSelectPreset = (preset: PomodoroPreset) => {
    audioManager.playUiClick('toggle');
    setSelectedPresetId(preset.id);
    setIsRunning(false);
    setPomodoroPhase('focus');
    setSecondsLeft(preset.focusMinutes * 60);
  };

  const handleResetTimer = () => {
    audioManager.playPomodoroReset();
    setIsRunning(false);
    setSecondsLeft(
      (pomodoroPhase === 'focus' ? activePreset.focusMinutes : activePreset.breakMinutes) * 60
    );
  };

  const handleSwitchPhase = (nextPhase: 'focus' | 'break') => {
    audioManager.playUiClick('toggle');
    setIsRunning(false);
    setPomodoroPhase(nextPhase);
    setSecondsLeft(
      (nextPhase === 'focus' ? activePreset.focusMinutes : activePreset.breakMinutes) * 60
    );
  };

  const handleQuotaChange = (tier: SprintQuotaTier) => {
    audioManager.playUiClick('toggle');
    updateSprintState((prev) => ({ ...prev, quotaTier: tier }));
    setSpellingDrillIdx(0);
    setCardIndexByTab({ vocabulary: 0, idioms: 0, phrases: 0, spelling: 0, grammar: 0, synonyms: 0, 'sentence-structures': 0 });
  };

  const handleSynonymCountChange = (count: SynonymDailyCount) => {
    if (count === sprintState.synonymDailyCount) return;
    audioManager.playUiClick('toggle');
    updateSprintState((prev) => setSynonymDailyCount(prev, count));
    setCardIndexByTab((prev) => ({ ...prev, synonyms: 0 }));
    onShowToast?.(
      `Synonyms set to ${count} per day. Today's set resized from the same start — no repeats.`
    );
  };

  const handleSentenceStructureCountChange = (count: SentenceStructureDailyCount) => {
    if (count === sprintState.sentenceStructureDailyCount) return;
    audioManager.playUiClick('toggle');
    updateSprintState((prev) => setSentenceStructureDailyCount(prev, count));
    setCardIndexByTab((prev) => ({ ...prev, 'sentence-structures': 0 }));
    onShowToast?.(
      `Sentence structures set to ${count} per day. Today's set resized from the same start — no repeats.`
    );
  };

  const handleNextCycle = () => {
    audioManager.playUiClick('toggle');
    const next = (effectiveCycleOffset + 1) % 7;
    if (onCycleOffsetChange) {
      onCycleOffsetChange(next);
    } else {
      setInternalCycleOffset(next);
    }
    setCardIndexByTab({ vocabulary: 0, idioms: 0, phrases: 0, spelling: 0, grammar: 0, synonyms: 0, 'sentence-structures': 0 });
    setSpellingDrillIdx(0);
    onShowToast?.(
      next === 0 ? 'Returned to today’s primary daily set.' : `Loaded Bonus Set #${next + 1}.`
    );
  };

  const toggleItemMastered = (
    field:
      | 'masteredVocabIds'
      | 'masteredIdiomIds'
      | 'masteredPhraseIds'
      | 'masteredSpellingIds'
      | 'masteredGrammarIds'
      | 'masteredSynonymIds'
      | 'masteredSentenceStructureIds',
    id: string
  ) => {
    audioManager.playUiClick('check');
    updateSprintState((prev) => {
      // Vocab keeps permanent + dated today sets in sync (today counts must
      // never read the permanent union); other categories are daily-only.
      if (field === 'masteredVocabIds') return toggleMasteredVocab(prev, id);
      const current = prev[field] ?? [];
      const exists = current.includes(id);
      const nextList = exists ? current.filter((x) => x !== id) : [...current, id];
      return { ...prev, [field]: nextList };
    });
  };

  const currentDrillSpellingItem =
    displayedSpellingList[spellingDrillIdx % Math.max(1, displayedSpellingList.length)] ||
    displayedSpellingList[0];

  const handleVerifySpellingDrill = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDrillSpellingItem) return;
    if (isSpellingAnswerMatch(spellingInput, currentDrillSpellingItem.word)) {
      const nextStreak = spellingStreakRef.current + 1;
      spellingStreakRef.current = nextStreak;
      audioManager.playPomodoroStart();
      setSpellingFeedback('correct');
      if (!sprintState.masteredSpellingIds.includes(currentDrillSpellingItem.id)) {
        toggleItemMastered('masteredSpellingIds', currentDrillSpellingItem.id);
      }
      window.dispatchEvent(new CustomEvent('bandsprint_spelling_progress_saved'));
      triggerBarnabyPerformanceReaction({
        lab: 'Daily Sprint',
        outcome: nextStreak >= 3 ? 'streak' : 'correct',
        streakCount: nextStreak,
        detailText:
          nextStreak >= 3
            ? `${nextStreak}x spelling streak! "${currentDrillSpellingItem.word}" locked in.`
            : `Accurate spelling of "${currentDrillSpellingItem.word}"!`
      });
    } else {
      const brokenStreak = spellingStreakRef.current;
      spellingStreakRef.current = 0;
      audioManager.playPomodoroPause();
      setSpellingFeedback('wrong');
      triggerBarnabyPerformanceReaction({
        lab: 'Daily Sprint',
        outcome: 'wrong',
        brokenStreak,
        detailText:
          brokenStreak >= 3
            ? `Whoa—"${currentDrillSpellingItem.word}" snapped your ${brokenStreak}x streak! Check the letters.`
            : `Watch the tricky letters in "${currentDrillSpellingItem.word}"!`
      });
    }
  };

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const totalPhaseSecs =
    (pomodoroPhase === 'focus' ? activePreset.focusMinutes : activePreset.breakMinutes) * 60;
  const timerProgressPct =
    totalPhaseSecs > 0
      ? Math.min(100, Math.max(0, Math.round(((totalPhaseSecs - secondsLeft) / totalPhaseSecs) * 100)))
      : 0;

  const tabs: Array<{
    id: DailySprintTabId;
    label: string;
    banglaSub: string;
    done: number;
    total: number;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'vocabulary',
      label: 'Vocabulary',
      banglaSub: 'ভোকাবুলারি',
      done: vocabDoneCount,
      total: activeVocabList.length,
      icon: BookOpen
    },
    {
      id: 'idioms',
      label: 'Idioms',
      banglaSub: 'ইডিয়ম',
      done: idiomDoneCount,
      total: activeIdiomList.length,
      icon: Lightbulb
    },
    {
      id: 'phrases',
      label: 'Phrases',
      banglaSub: 'কলোকেশন',
      done: phraseDoneCount,
      total: activePhraseList.length,
      icon: MessageSquareQuote
    },
    {
      id: 'spelling',
      label: 'Spelling',
      banglaSub: 'বানান ড্রিল',
      done: spellingDoneCount,
      total: activeSpellingList.length,
      icon: Keyboard
    },
    {
      id: 'grammar',
      label: 'Grammar',
      banglaSub: 'গ্রামার',
      done: grammarDoneCount,
      total: activeGrammarList.length,
      icon: PenTool
    },
    {
      id: 'synonyms',
      label: 'Synonyms',
      banglaSub: 'সমার্থক শব্দ',
      done: synonymDoneCount,
      total: activeSynonymList.length,
      icon: Sparkles
    },
    {
      id: 'sentence-structures',
      label: 'Sentences',
      banglaSub: 'বাক্যের গঠন',
      done: sentenceStructureDoneCount,
      total: activeSentenceStructureList.length,
      icon: PenTool
    }
  ];

  const stepCard = useCallback(
    (tab: DailySprintTabId, delta: number, maxLen: number) => {
      if (maxLen <= 0) return;
      audioManager.playUiClick('soft');
      setCardIndexByTab((prev) => ({
        ...prev,
        [tab]: (prev[tab] + delta + maxLen) % maxLen
      }));
    },
    []
  );

  const handleSaveOfflineAudioPack = async () => {
    if (audioPackStatus === 'caching') return;
    audioManager.playUiClick('soft');
    setAudioPackStatus('caching');
    const itemsToCache = [
      ...pools.vocabulary.slice(0, 12).map((v) => ({
        english: v.word,
        bangla: `${v.banglaMeaning}। ${v.banglaTip}`
      })),
      ...pools.idioms.slice(0, 6).map((i) => ({
        english: i.idiom,
        bangla: i.banglaMeaning
      })),
      ...pools.phrases.slice(0, 6).map((p) => ({
        english: p.phrase,
        bangla: p.banglaMeaning
      })),
      ...pools.spelling.slice(0, 10).map((s) => ({
        english: s.word
      }))
    ];
    const result = await precacheDailyAudioPack(itemsToCache, (done, total) => {
      setAudioPackProgress({ done, total });
    });
    const totalStored = await countOfflineAudioPackClips();
    setOfflineClipsCount(totalStored);
    setAudioPackStatus(
      result.total > 0 && result.cached >= result.total ? 'ready' : 'idle'
    );
    onShowToast?.(
      result.authRequired
        ? 'Sign in for studio voices before downloading the offline audio pack.'
        : result.total > 0 && result.cached >= result.total
        ? `Offline Audio Commute Pack ready (all ${result.cached} clips saved for data-free playback).`
        : result.cached > 0
        ? `Partial offline pack: ${result.cached}/${result.total} clips saved — not ready yet. Tap again to finish.`
        : 'Offline Audio Pack could not download clips right now.'
    );
  };

  // Focus Card Fast Keyboard Shortcuts (Space: flip/reveal, ArrowLeft/Right: step, M: master & advance)
  useEffect(() => {
    if (viewMode !== 'flashcard' || isFullscreenFocus || isMasteryExamOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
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
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (activeTab === 'vocabulary' && filteredVocabList.length > 0) {
        const idx = Math.min(cardIndexByTab.vocabulary, filteredVocabList.length - 1);
        const item = filteredVocabList[idx];
        if (e.code === 'Space') {
          e.preventDefault();
          audioManager.playUiClick('soft');
          setRevealedFlashcardIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepCard('vocabulary', -1, filteredVocabList.length);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepCard('vocabulary', 1, filteredVocabList.length);
        } else if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          if (!sprintState.masteredVocabIds.includes(item.id)) {
            toggleItemMastered('masteredVocabIds', item.id);
          }
          stepCard('vocabulary', 1, filteredVocabList.length);
        }
      } else if (activeTab === 'idioms' && filteredIdiomList.length > 0) {
        const idx = Math.min(cardIndexByTab.idioms, filteredIdiomList.length - 1);
        const item = filteredIdiomList[idx];
        if (e.code === 'Space') {
          e.preventDefault();
          speakEnglishTerm(item.idiom);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepCard('idioms', -1, filteredIdiomList.length);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepCard('idioms', 1, filteredIdiomList.length);
        } else if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          if (!sprintState.masteredIdiomIds.includes(item.id)) {
            toggleItemMastered('masteredIdiomIds', item.id);
          }
          stepCard('idioms', 1, filteredIdiomList.length);
        }
      } else if (activeTab === 'phrases' && filteredPhraseList.length > 0) {
        const idx = Math.min(cardIndexByTab.phrases, filteredPhraseList.length - 1);
        const item = filteredPhraseList[idx];
        if (e.code === 'Space') {
          e.preventDefault();
          speakEnglishTerm(item.phrase);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepCard('phrases', -1, filteredPhraseList.length);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepCard('phrases', 1, filteredPhraseList.length);
        } else if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          if (!sprintState.masteredPhraseIds.includes(item.id)) {
            toggleItemMastered('masteredPhraseIds', item.id);
          }
          stepCard('phrases', 1, filteredPhraseList.length);
        }
      } else if (activeTab === 'grammar' && filteredGrammarList.length > 0) {
        const idx = Math.min(cardIndexByTab.grammar, filteredGrammarList.length - 1);
        const rule = filteredGrammarList[idx];
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepCard('grammar', -1, filteredGrammarList.length);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepCard('grammar', 1, filteredGrammarList.length);
        } else if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          if (!sprintState.masteredGrammarIds.includes(rule.id)) {
            toggleItemMastered('masteredGrammarIds', rule.id);
          }
          stepCard('grammar', 1, filteredGrammarList.length);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTab,
    cardIndexByTab,
    filteredGrammarList,
    filteredIdiomList,
    filteredPhraseList,
    filteredVocabList,
    isFullscreenFocus,
    isMasteryExamOpen,
    sprintState.masteredGrammarIds,
    sprintState.masteredIdiomIds,
    sprintState.masteredPhraseIds,
    sprintState.masteredVocabIds,
    stepCard,
    viewMode
  ]);

  const quotaTier = sprintState.quotaTier;

  return (
    <section
      data-testid="pomodoro-daily-sprint-hub"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-4 sm:p-6 space-y-6"
    >
      {/* =====================================================================
          1. CLEAN STUDIO HEADER & QUOTA SELECTOR
      ===================================================================== */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
        <div className="space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] font-semibold flex flex-wrap items-center gap-2">
            <span>{pools.cycleLabel}</span>
            <span aria-hidden="true">·</span>
            <span>
              {pools.adaptivePath.difficultyTier === 'stretch'
                ? 'Stretch Mode (Band 8.5–9.0 material)'
                : pools.adaptivePath.difficultyTier === 'recovery'
                ? 'Recovery Mode (Band 7.5–8.0 material)'
                : user?.progress?.targetBand && user.progress.targetBand < 8
                  ? `Balanced Mode (Band 8.0 material — stretch above your ${user.progress.targetBand.toFixed(1)} target)`
                  : 'Balanced Mode (Band 8.0 material)'}
            </span>
            {pools.adaptivePath.prioritizedVocabIds.length +
              pools.adaptivePath.prioritizedGrammarIds.length >
              0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#9B6314] dark:text-[#F4A62A]">
                  {pools.adaptivePath.prioritizedVocabIds.length +
                    pools.adaptivePath.prioritizedGrammarIds.length}{' '}
                  Vault-Prioritized Lessons First
                </span>
              </>
            )}
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            Timed Focus &amp; 7 Daily IELTS Targets
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            {smartBrief.recommendedTabReason}
          </p>
          <p
            data-testid="daily-targets-summary"
            className="text-xs text-[#566664] dark:text-slate-400 tabular-nums"
          >
            Today’s targets ({quotaTier}): {pools.vocabulary.length} vocabulary ·{' '}
            {pools.idioms.length} idioms · {pools.phrases.length} phrases ·{' '}
            {pools.spelling.length} spelling
            · {pools.grammar.length}{' '}
            grammar · {activeSynonymList.length} synonyms · {activeSentenceStructureList.length}{' '}
            sentence structures — every item carries a Bangla meaning (<span lang="bn">বাংলা অর্থসহ</span>).
          </p>
          <div className="pt-1 max-w-full space-y-2">
            <SynonymDailyCountSelector
              value={sprintState.synonymDailyCount}
              onChange={handleSynonymCountChange}
            />
            <SentenceStructureDailyCountSelector
              value={sprintState.sentenceStructureDailyCount}
              onChange={handleSentenceStructureCountChange}
            />
          </div>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:w-auto lg:shrink-0 lg:flex-wrap lg:items-center [&>*]:min-w-0">
          <button
            type="button"
            data-testid="bangla-voice-gender-btn"
            onClick={() => {
              const next: BanglaVoiceGender = banglaVoice === 'female' ? 'male' : 'female';
              setBanglaVoice(next);
              setPreferredBanglaVoiceGender(next);
              audioManager.playUiClick('toggle');
              speakBanglaCue(
                next === 'female'
                  ? 'হ্যালো, আমি নবনীতা। চলুন আজকের স্প্রিন্ট শুরু করি।'
                  : 'হ্যালো, আমি প্রদীপ। চলুন আজকের স্প্রিন্ট শুরু করি।',
                { speaker: next }
              );
            }}
            className="order-1 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] hover:bg-[#EEF3F1] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7] cursor-pointer transition lg:order-none lg:w-auto"
            title="Switch Bangladeshi Bangla Coach Voice (Nabanita / Pradeep)"
          >
            <Volume2 className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span><span lang="bn">বাংলা</span>: {banglaVoice === 'female' ? 'Nabanita' : 'Pradeep'}</span>
          </button>

          <button
            type="button"
            data-testid="save-offline-audio-pack-btn"
            onClick={handleSaveOfflineAudioPack}
            disabled={audioPackStatus === 'caching'}
            className={`order-3 col-span-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition lg:order-none lg:col-span-1 lg:w-auto ${
              audioPackStatus === 'ready' || offlineClipsCount > 0
                ? 'bg-[#EEF3F1] dark:bg-[#0F4C45]/35 border-[#1F8A70]/45 text-[#0F4C45] dark:text-[#6EE7B7]'
                : 'bg-[#F7F9F8] dark:bg-[#0B1514] hover:bg-[#EEF3F1] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#6EE7B7]'
            }`}
            title="Cache today's British RP and Bangla coaching audio clips for offline commute study"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {audioPackStatus === 'caching'
                ? `Caching ${audioPackProgress.done}/${audioPackProgress.total}...`
                : offlineClipsCount > 0
                ? `Offline Audio (${offlineClipsCount})`
                : 'Save Audio Offline'}
            </span>
          </button>

          <button
            type="button"
            data-testid="sprint-next-rotation-btn"
            onClick={handleNextCycle}
            className="order-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] hover:bg-[#EEF3F1] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7] cursor-pointer transition lg:order-none lg:w-auto"
            title="Switch to next curated word/idiom set"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Fresh Set</span>
          </button>

          <div
            role="group"
            aria-label="Daily Sprint Quota Selector"
            className="order-4 col-span-2 grid w-full grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 lg:order-none lg:col-span-1 lg:inline-flex lg:w-auto"
          >
            <button
              type="button"
              data-testid="quota-standard-btn"
              onClick={() => handleQuotaChange('standard')}
              className={`min-h-[44px] whitespace-nowrap px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                quotaTier === 'standard'
                  ? 'bg-[#0F4C45] hover:bg-[#0B3833] text-white'
                  : 'text-[#566664] dark:text-slate-400 hover:text-[#0E1F1E]'
              }`}
            >
              Standard ({dailyQuotaLabel('standard', sprintState.synonymDailyCount, sprintState.sentenceStructureDailyCount)})
            </button>
            <button
              type="button"
              data-testid="quota-light-btn"
              onClick={() => handleQuotaChange('light')}
              className={`min-h-[44px] whitespace-nowrap px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                quotaTier === 'light'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-400 hover:text-[#0E1F1E]'
              }`}
            >
              Light ({dailyQuotaLabel('light', sprintState.synonymDailyCount, sprintState.sentenceStructureDailyCount)})
            </button>
          </div>
        </div>
      </div>

      {/* =====================================================================
          2. INTERACTIVE POMODORO TIMER + POST-SPRINT MASTERY EXAM LAUNCHER
      ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div
          data-testid="bandsprint-pomodoro-timer"
          className="lg:col-span-7 p-4 sm:p-5 rounded-2xl bg-[#0F4C45] text-white border border-[#1F8A70]/40 flex flex-col justify-between gap-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
            <div className="flex items-center gap-2.5 flex-wrap text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#EEF3F1]">
                <Clock className="w-4 h-4 text-[#F4A62A]" />
                <span>Pomodoro Timer</span>
              </span>
              <span className="text-[#EEF3F1]/60" aria-hidden="true">·</span>
              <span className="font-mono text-[#FDE68A] tabular-nums">
                {sprintState.pomodoroBlocksCompleted} blocks · {sprintState.pomodoroFocusMinutesLogged}m today
              </span>
              <button
                type="button"
                data-testid="pomodoro-sound-toggle-btn"
                onClick={handleToggleUiSounds}
                className="inline-flex min-h-[44px] items-center gap-1 px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#EEF3F1] text-[11px] font-semibold cursor-pointer transition"
                aria-label={uiSoundEnabled ? 'Mute subtle UI sounds' : 'Enable subtle UI sounds'}
              >
                {uiSoundEnabled ? (
                  <Volume2 className="w-3 h-3 text-[#F4A62A]" />
                ) : (
                  <VolumeX className="w-3 h-3 text-white/60" />
                )}
                <span>{uiSoundEnabled ? 'SFX On' : 'SFX Off'}</span>
              </button>
            </div>

            <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:items-center sm:gap-1">
              {POMODORO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`pomodoro-preset-${preset.id}`}
                  onClick={() => handleSelectPreset(preset)}
                  className={`min-h-[44px] whitespace-nowrap px-1 py-2 rounded-lg text-[10px] font-mono font-bold transition cursor-pointer sm:px-2.5 sm:text-[11px] ${
                    selectedPresetId === preset.id
                      ? 'bg-[#F4A62A] text-[#0E1F1E]'
                      : 'bg-white/10 hover:bg-white/20 text-[#EEF3F1]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSwitchPhase('focus')}
                  className={`min-h-[44px] px-3.5 py-2 rounded-lg text-[11px] font-bold cursor-pointer ${
                    pomodoroPhase === 'focus'
                      ? 'bg-[#1F8A70] text-white'
                      : 'bg-white/10 text-[#EEF3F1]/75'
                  }`}
                >
                  Focus ({activePreset.focusMinutes}m)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchPhase('break')}
                  className={`min-h-[44px] px-3.5 py-2 rounded-lg text-[11px] font-bold cursor-pointer ${
                    pomodoroPhase === 'break'
                      ? 'bg-[#F4A62A] text-[#0E1F1E]'
                      : 'bg-white/10 text-[#EEF3F1]/75'
                  }`}
                >
                  Break ({activePreset.breakMinutes}m)
                </button>
              </div>
              <div
                data-testid="pomodoro-clock-display"
                className="font-mono text-3xl sm:text-4xl font-bold tracking-tight text-white tabular-nums"
              >
                {formatTimer(secondsLeft)}
              </div>
            </div>

            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center [&>*]:min-w-0">
              <button
                type="button"
                data-testid="pomodoro-start-pause-btn"
                onClick={handleToggleStartPause}
                className="col-span-2 flex min-h-[48px] w-full items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] font-bold text-xs cursor-pointer transition sm:col-span-1 sm:w-auto"
              >
                {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isRunning ? 'Pause' : 'Start Timer'}</span>
              </button>

              <button
                type="button"
                data-testid="pomodoro-reset-btn"
                onClick={handleResetTimer}
                className="flex min-h-[44px] w-full items-center justify-center gap-1 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-semibold text-xs cursor-pointer transition sm:w-auto"
                title="Reset Timer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>

              <button
                type="button"
                data-testid="pomodoro-complete-block-btn"
                onClick={handleManualPomodoroFinish}
                className="flex min-h-[44px] w-full items-center justify-center gap-1 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-[#FDE68A] font-semibold text-xs cursor-pointer transition sm:w-auto"
                title="Log Pomodoro Block Now"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Complete</span>
              </button>

              <button
                type="button"
                data-testid="pomodoro-fullscreen-toggle-btn"
                aria-pressed={isFullscreenFocus}
                onClick={toggleFullscreenFocus}
                className="col-span-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold text-xs cursor-pointer transition sm:col-span-1 sm:w-auto"
                title={isFullscreenFocus ? 'Exit Full-Screen Focus View' : 'Enter Full-Screen Focus View'}
              >
                {isFullscreenFocus ? (
                  <Minimize2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                )}
                <span>{isFullscreenFocus ? 'Exit Full' : 'Full Screen'}</span>
              </button>
            </div>
          </div>

          <div className="w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#F4A62A] transition-all duration-300"
              style={{ width: `${timerProgressPct}%` }}
            />
          </div>
        </div>

        {/* Right 5 Columns: Adaptive Post-Sprint Mastery Exam Card */}
        <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7]">
                <Flame className="w-4 h-4 shrink-0 text-[#F4A62A]" />
                <span>Post-Sprint Mastery Exam</span>
              </span>
              <span className="block text-xs leading-snug text-[#566664] dark:text-slate-400 tabular-nums">
                <strong className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  {totalDoneCount}/{totalTargetsCount} today
                </strong>{' '}
                ({overallSprintPct}% of today's sprint targets done)
              </span>
            </div>

            <div className="w-full h-2 bg-[#D3DDDA] dark:bg-[#11201E] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0F4C45] dark:bg-[#1F8A70] transition-all duration-300"
                style={{ width: `${overallSprintPct}%` }}
              />
            </div>

            <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
              {examSummary ? (
                <>
                  Today’s Mastery Exam:{' '}
                  <strong className="text-[#0F4C45] dark:text-[#6EE7B7]">
                    {examSummary.totalCorrect}/{examSummary.totalQuestions} ({examSummary.scorePct}%) ·
                    rough Band-equivalent estimate {examSummary.estimatedBand.toFixed(1)} (sprint
                    check, not an IELTS score)
                  </strong>
                  . Adapts with your SR review queue and rotated set.
                </>
              ) : isMasteryExamHighlighted ? (
                <span className="text-[#0F4C45] dark:text-[#6EE7B7] font-semibold">
                  Milestone unlocked! Exam mixes your due review items with today’s Vocabulary, Idioms, Spelling, and Grammar.
                </span>
              ) : (
                'Smart 16-question timed check adapting to your Spaced-Repetition queue and today’s targets.'
              )}
            </p>
          </div>

          <button
            type="button"
            data-testid="start-daily-mastery-exam-btn"
            onClick={() => {
              audioManager.playUiClick('soft');
              setIsMasteryExamOpen(true);
            }}
            className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition flex items-center justify-center gap-2 cursor-pointer ${
              isMasteryExamHighlighted
                ? 'bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E]'
                : 'bg-[#0F4C45] text-white'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span>
              {examSummary ? 'Retake Daily Mastery Exam' : 'Start Daily Mastery Exam'}
            </span>
          </button>
        </div>
      </div>

      <WeakSpotWarmupPanel
        compact
        onStartVocab={() => setActiveTab('vocabulary')}
        onStartSpelling={() => {
          setSpellingLabMode('smart');
          setActiveTab('spelling');
        }}
        onStartSpeedSprint={() => {
          setSpellingLabMode('speed60');
          setActiveTab('spelling');
        }}
        onStartConfusion={() => {
          setSpellingLabMode('confusion');
          setActiveTab('spelling');
        }}
        onNavigate={onNavigate}
      />

      {/* =====================================================================
          3. CLEAN 5-TARGET NAVIGATION TABS + VIEW / FILTER BAR
      ===================================================================== */}
      <div className="space-y-3 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25 pb-4">
        <div
          role="tablist"
          aria-label="7 Daily IELTS Targets"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2"
        >
          {tabs.map((tab, tabIndex) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const isRecommended = smartBrief.recommendedTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`daily-sprint-tab-${tab.id}`}
                onClick={() => {
                  audioManager.playUiClick('tab');
                  setActiveTab(tab.id);
                }}
                className={`px-3 py-2.5 rounded-xl text-left transition flex items-start gap-2.5 cursor-pointer border min-h-[52px] ${tabIndex === tabs.length - 1 ? 'col-span-2 sm:col-span-1' : ''} ${
                  isActive
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="whitespace-nowrap text-xs font-bold leading-tight">{tab.label}</div>
                  <div
                    className={`mt-0.5 flex items-baseline justify-between gap-1.5 text-[10px] leading-tight ${
                      isActive ? 'text-[#EEF3F1]/80' : 'text-[#566664] dark:text-slate-400'
                    }`}
                  >
                    <span className="min-w-0">
                      <span lang="bn">{tab.banglaSub}</span>
                      {isRecommended ? ' · Priority' : ''}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                        isActive ? 'text-[#FDE68A]' : 'text-[#566664] dark:text-slate-400'
                      }`}
                    >
                      {tab.done}/{tab.total}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Calm Control Bar: Search + Pending Filter + Flashcard/List Toggle + Mark All */}
        <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1 sm:min-w-[210px]">
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#566664] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Filter ${activeTab} (English or বাংলা)...`}
                aria-label={`Filter ${activeTab}`}
                className="w-full min-h-[44px] pl-8 pr-3 py-1.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:ring-2 focus:ring-[#0F4C45]"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                audioManager.playUiClick('toggle');
                setPendingOnly((v) => !v);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer whitespace-nowrap ${
                pendingOnly
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/30'
              }`}
            >
              {pendingOnly ? 'Pending Only' : 'Show All'}
            </button>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            {activeTab !== 'spelling' && (
              <div
                role="group"
                aria-label="Study View Mode"
                className="grid w-full grid-cols-2 gap-0.5 p-0.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 sm:inline-flex sm:w-auto"
              >
                <button
                  type="button"
                  data-testid="sprint-view-flashcard-btn"
                  onClick={() => {
                    audioManager.playUiClick('toggle');
                    setViewMode('flashcard');
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    viewMode === 'flashcard'
                      ? 'bg-[#0F4C45] text-white'
                      : 'text-[#566664] dark:text-slate-300'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Focus Card</span>
                </button>
                <button
                  type="button"
                  data-testid="sprint-view-list-btn"
                  onClick={() => {
                    audioManager.playUiClick('toggle');
                    setViewMode('list');
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1 whitespace-nowrap px-2.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    viewMode === 'list'
                      ? 'bg-[#0F4C45] text-white'
                      : 'text-[#566664] dark:text-slate-300'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Clean List</span>
                </button>
              </div>
            )}

          </div>
        </div>
      </div>

      {/* =====================================================================
          4. CLEAN STUDY WORKSPACE PANELS (Focus Card vs Clean List)
      ===================================================================== */}

      {/* TAB 1: DAILY VOCABULARY (SMART ZERO-SPOILER TRAINER) */}
      {activeTab === 'vocabulary' && (
        <SmartDailyCardTrainer
          testId="sprint-panel-vocabulary"
          kind="vocab"
          headingLabel="Vocabulary"
          emptyLabel="No matching vocabulary items left under your current filter."
          items={filteredVocabList.map((item) => ({
            id: item.id,
            term: item.word,
            phonetic: item.phonetic,
            metaLabel: `${item.pos} · ${item.bandLevel}`,
            banglaMeaning: item.banglaMeaning,
            definition: item.englishDefinition,
            tip: item.banglaTip,
            synonyms: item.synonyms,
            exampleSentence: item.exampleSentence,
            kind: 'vocab' as const,
          }))}
          masteredIds={sprintState.masteredVocabIds}
          onToggleMastered={(id) => toggleItemMastered('masteredVocabIds', id)}
          onMarkMastered={(id) => {
            if (!sprintState.masteredVocabIds.includes(id)) {
              toggleItemMastered('masteredVocabIds', id);
            }
          }}
          onSpeakEnglish={speakEnglishTerm}
          onSpeakBangla={speakBanglaCue}
          onShowToast={onShowToast}
        />
      )}

      {/* TAB 2: DAILY IDIOMS (SMART ZERO-SPOILER TRAINER) */}
      {activeTab === 'idioms' && (
        <SmartDailyCardTrainer
          testId="sprint-panel-idioms"
          kind="idiom"
          headingLabel="Idiom"
          emptyLabel="No matching idioms left under your current filter."
          items={filteredIdiomList.map((item) => ({
            id: item.id,
            term: item.idiom,
            metaLabel: `Speaking ${item.speakingPart}`,
            banglaMeaning: item.banglaMeaning,
            definition: item.naturalMeaning,
            tip: item.usageTip,
            exampleSentence: item.exampleSentence,
            kind: 'idiom' as const,
          }))}
          masteredIds={sprintState.masteredIdiomIds}
          onToggleMastered={(id) => toggleItemMastered('masteredIdiomIds', id)}
          onMarkMastered={(id) => {
            if (!sprintState.masteredIdiomIds.includes(id)) {
              toggleItemMastered('masteredIdiomIds', id);
            }
          }}
          onSpeakEnglish={speakEnglishTerm}
          onSpeakBangla={speakBanglaCue}
          onShowToast={onShowToast}
        />
      )}

      {/* TAB 3: DAILY PHRASES & COLLOCATIONS (SMART ZERO-SPOILER TRAINER) */}
      {activeTab === 'phrases' && (
        <SmartDailyCardTrainer
          testId="sprint-panel-phrases"
          kind="phrase"
          headingLabel="Collocation"
          emptyLabel="No matching phrases left under your current filter."
          items={filteredPhraseList.map((item) => ({
            id: item.id,
            term: item.phrase,
            metaLabel: item.category,
            banglaMeaning: item.banglaMeaning,
            definition: item.englishFunction,
            synonyms: item.synonyms,
            exampleSentence: item.exampleSentence,
            kind: 'phrase' as const,
          }))}
          masteredIds={sprintState.masteredPhraseIds}
          onToggleMastered={(id) => toggleItemMastered('masteredPhraseIds', id)}
          onMarkMastered={(id) => {
            if (!sprintState.masteredPhraseIds.includes(id)) {
              toggleItemMastered('masteredPhraseIds', id);
            }
          }}
          onSpeakEnglish={speakEnglishTerm}
          onSpeakBangla={speakBanglaCue}
          onShowToast={onShowToast}
        />
      )}

      {/* TAB: DAILY SYNONYMS (learner-chosen count/day paraphrase trainer) */}
      {activeTab === 'synonyms' && (
        <SmartDailyCardTrainer
          testId="sprint-panel-synonyms"
          kind="synonym"
          headingLabel="Synonym group"
          emptyLabel="No matching synonym groups left under your current filter."
          items={filteredSynonymList.map((item) => ({
            id: item.id,
            term: item.headword,
            metaLabel: `${item.cefr} · ${item.bandUsefulness} · ${item.topic}`,
            banglaMeaning: item.banglaMeaning,
            definition: item.synonyms.map((alt) => `${alt.word} (${alt.nuance})`).join(' · '),
            synonyms: item.synonyms.map((alt) => alt.word),
            tip: item.trap,
            exampleSentence: item.example,
            kind: 'synonym' as const,
          }))}
          masteredIds={sprintState.masteredSynonymIds ?? []}
          onToggleMastered={(id) => toggleItemMastered('masteredSynonymIds', id)}
          onMarkMastered={(id) => {
            if (!(sprintState.masteredSynonymIds ?? []).includes(id)) {
              toggleItemMastered('masteredSynonymIds', id);
            }
          }}
          onSpeakEnglish={speakEnglishTerm}
          onSpeakBangla={speakBanglaCue}
          onShowToast={onShowToast}
        />
      )}

      {/* TAB: DAILY SENTENCE STRUCTURES (learner-chosen count/day patterns) */}
      {activeTab === 'sentence-structures' && (
        <SentenceStructureDailyPanel
          items={filteredSentenceStructureList}
          masteredIds={sprintState.masteredSentenceStructureIds ?? []}
          onToggleMastered={(id) => toggleItemMastered('masteredSentenceStructureIds', id)}
          onNavigate={onNavigate}
        />
      )}

      {/* TAB 4: SMART DAILY SPELLING TRAINER + POWER-UP LABS */}
      {activeTab === 'spelling' && (
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Spelling and Dictation Power-Up Labs"
            className="flex items-center gap-1.5 p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 overflow-x-auto overscroll-x-contain max-w-full snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:overflow-visible"
          >
            {(
              [
                { id: 'smart', label: 'Smart Spelling Trainer' },
                { id: 'speed60', label: '60s Section 1 Sprint' },
                { id: 'confusion', label: 'Sound-Alike Traps' },
                { id: 'sentence', label: 'Sentence Dictation' },
              ] as const
            ).map((lab) => {
              const active = spellingLabMode === lab.id;
              return (
                <button
                  key={lab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`spelling-powerup-${lab.id}`}
                  onClick={() => {
                    audioManager.playUiClick('toggle');
                    setSpellingLabMode(lab.id);
                  }}
                  className={`shrink-0 snap-start min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition sm:flex-1 sm:shrink ${
                    active
                      ? 'bg-[#0F4C45] text-white'
                      : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
                  }`}
                >
                  {lab.label}
                </button>
              );
            })}
          </div>

          {spellingLabMode === 'smart' && (
            <SmartDailySpellingTrainer
              items={filteredSpellingList}
              sourceMode={spellingSourceMode}
              onSourceModeChange={(mode) => {
                setSpellingSourceMode(mode);
                setSpellingDrillIdx(0);
                setSpellingInput('');
                setSpellingFeedback('idle');
              }}
              dailyCount={activeSpellingList.length}
              listening1200Count={getListening1200SpellingItems('All').length}
              listening1200Category={listening1200Category}
              listening1200Categories={LISTENING_1200_CATEGORY_LIST}
              onListening1200CategoryChange={(cat) => {
                setListening1200Category(cat);
                setSpellingDrillIdx(0);
                setSpellingInput('');
                setSpellingFeedback('idle');
              }}
              masteredIds={sprintState.masteredSpellingIds}
              onToggleMastered={(id) => toggleItemMastered('masteredSpellingIds', id)}
              onMarkMastered={(id) => {
                if (!sprintState.masteredSpellingIds.includes(id)) {
                  toggleItemMastered('masteredSpellingIds', id);
                }
              }}
              onSpeakEnglish={speakEnglishTerm}
              onSpeakBangla={speakBanglaCue}
              onShowToast={onShowToast}
            />
          )}

          {spellingLabMode === 'speed60' && (
            <Section1SpeedSprintPanel onShowToast={onShowToast} />
          )}

          {spellingLabMode === 'confusion' && (
            <PhoneticConfusionDrillPanel onShowToast={onShowToast} />
          )}

          {spellingLabMode === 'sentence' && (
            <SentenceDictationReplayPanel onShowToast={onShowToast} />
          )}
        </div>
      )}

      {/* TAB 5: IELTS GRAMMAR IMPROVEMENT */}
      {activeTab === 'grammar' && (
        <div data-testid="sprint-panel-grammar">
          {filteredGrammarList.length === 0 ? (
            <div className="p-4 sm:p-6 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] text-center text-xs text-[#566664] dark:text-slate-400">
              No matching grammar rules left under your current filter.
            </div>
          ) : (
            <div className="space-y-4">
              {viewMode === 'flashcard' && (
                <div className="flex items-center justify-between text-xs text-[#566664] dark:text-slate-400">
                  <span className="font-mono font-semibold tabular-nums">
                    Rule {Math.min(cardIndexByTab.grammar, filteredGrammarList.length - 1) + 1} of{' '}
                    {filteredGrammarList.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepCard('grammar', -1, filteredGrammarList.length)}
                      aria-label="Previous grammar rule"
                      className="grid min-h-[44px] min-w-[44px] place-items-center rounded-lg bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepCard('grammar', 1, filteredGrammarList.length)}
                      aria-label="Next grammar rule"
                      className="grid min-h-[44px] min-w-[44px] place-items-center rounded-lg bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              <div
                className={
                  viewMode === 'list' ? 'space-y-4 max-h-[520px] overflow-y-auto pr-1' : 'space-y-4'
                }
              >
                {(viewMode === 'flashcard'
                  ? [
                      filteredGrammarList[
                        Math.min(cardIndexByTab.grammar, filteredGrammarList.length - 1)
                      ]
                    ]
                  : filteredGrammarList
                ).map((rule) => {
                  const isDone = sprintState.masteredGrammarIds.includes(rule.id);
                  const selectedAnswer = grammarAnswers[rule.id];
                  const isCorrect = selectedAnswer === rule.quickCheck.correctIndex;
                  const adaptiveMeta = pools.adaptivePath.priorityByItemId[rule.id];
                  const shuffledGrammarOptions = shuffleOptionsWithKeys(
                    rule.quickCheck.options,
                    rule.id
                  );

                  return (
                    <div
                      key={rule.id}
                      className={`p-4 sm:p-5 rounded-2xl border transition space-y-3.5 ${
                        isDone
                          ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-600/30'
                          : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                              {rule.title}
                            </h3>
                            <span className="text-xs font-mono text-[#0F4C45] dark:text-[#6EE7B7] font-semibold">
                              · {rule.bandImpact}
                            </span>
                          </div>
                          {adaptiveMeta && (
                            <p className="text-[11px] font-semibold text-[#9B6314] dark:text-[#F4A62A] mt-0.5">
                              {adaptiveMeta.tag} · {adaptiveMeta.reason}
                            </p>
                          )}
                          <p className="text-xs text-[#384543] dark:text-slate-300 mt-1">
                            {rule.englishExplanation}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleItemMastered('masteredGrammarIds', rule.id)}
                          aria-label={isDone ? 'Mark grammar rule not done' : 'Mark grammar rule done'}
                          className={`grid min-h-[44px] min-w-[44px] place-items-center rounded-lg shrink-0 transition cursor-pointer ${
                            isDone
                              ? 'bg-[#0F4C45] text-white'
                              : 'border-2 border-[#D3DDDA] dark:border-[#1F8A70]/40 text-transparent hover:border-[#0F4C45]'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="p-3 rounded-xl bg-white dark:bg-[#11201E] border border-[#1F8A70]/25 text-xs space-y-1.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="font-bold text-[#0F4C45] dark:text-[#6EE7B7] flex-1">
                            <span><span lang="bn">বাংলা ব্যাখ্যা</span>: </span><span lang="bn">{rule.banglaExplanation}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              audioManager.playUiClick('soft');
                              speakBanglaCue(rule.banglaExplanation, rule.englishExplanation);
                            }}
                            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-3 py-2 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#6EE7B7] text-[11px] font-bold cursor-pointer"
                          >
                            <Volume2 className="w-3 h-3" />
                            <span lang="bn">বাংলা ব্যাখ্যা শুনুন</span>
                          </button>
                        </div>
                        <div lang="bn" className="text-[#566664] dark:text-slate-400">
                          {rule.whyItMattersBangla}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div className="p-3 rounded-xl bg-red-50/70 dark:bg-red-950/20 border border-red-400/30">
                          <div className="font-bold text-red-700 dark:text-red-300">
                            ✗ Common Band 6.0 Mistake:
                          </div>
                          <div className="mt-0.5 text-[#0E1F1E] dark:text-[#EEF3F1]">
                            “{rule.commonMistake}”
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-500/30">
                          <div className="font-bold text-emerald-800 dark:text-emerald-300">
                            ✓ Band 8.5 Academic Correction:
                          </div>
                          <div className="mt-0.5 text-[#0E1F1E] dark:text-[#EEF3F1]">
                            “{rule.band8Correction}”
                          </div>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-2.5">
                        <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                          Quick Practice Check: {rule.quickCheck.question}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {shuffledGrammarOptions.map((shuffled) => {
                            const opt = shuffled.display;
                            const optIdx = shuffled.originalIndex;
                            const isChosen = selectedAnswer === optIdx;
                            const isRightOption = optIdx === rule.quickCheck.correctIndex;
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                onClick={() => {
                                  setGrammarAnswers((prev) => ({ ...prev, [rule.id]: optIdx }));
                                  if (optIdx === rule.quickCheck.correctIndex) {
                                    audioManager.playUiClick('check');
                                    if (!sprintState.masteredGrammarIds.includes(rule.id)) {
                                      toggleItemMastered('masteredGrammarIds', rule.id);
                                    }
                                  } else {
                                    audioManager.playPomodoroPause();
                                  }
                                }}
                                className={`min-h-[44px] p-3 rounded-lg border text-left text-xs leading-snug transition cursor-pointer ${
                                  isChosen
                                    ? isRightOption
                                      ? 'bg-emerald-600 text-white border-emerald-600 font-semibold'
                                      : 'bg-red-600 text-white border-red-600 font-semibold'
                                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45]'
                                }`}
                              >
                                <span className="font-bold">{shuffled.displayLetter})</span> {opt}
                              </button>
                            );
                          })}
                        </div>
                        {selectedAnswer !== undefined && (
                          <div
                            className={`text-xs font-medium pt-1 ${
                              isCorrect
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {isCorrect ? <span lang="bn">✓ সঠিক উত্তর! </span> : <span lang="bn">✗ লক্ষ্য করুন: </span>}
                            {remapOptionRefsInExplanation(
                              rule.quickCheck.explanationBangla,
                              shuffledGrammarOptions
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Minimalist Distraction-Free Full-Screen Pomodoro Focus View */}
      <AnimatePresence>
        {isFullscreenFocus && (
          <motion.div
            data-testid="pomodoro-fullscreen-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Distraction-Free Pomodoro Focus View"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={`${overlayClassName} z-[95] bg-[#061513] text-white flex flex-col justify-between p-5 sm:p-8 select-none`}
          >
            <div
              className="pointer-events-none absolute inset-0 opacity-45"
              style={{
                background:
                  pomodoroPhase === 'focus'
                    ? 'rgba(31, 138, 112, 0.14)'
                    : 'rgba(244, 166, 42, 0.12)'
              }}
              aria-hidden="true"
            />

            <div className="relative z-10 w-full flex items-center justify-between gap-3">
              <div className="text-xs font-mono uppercase tracking-widest text-[#EEF3F1]/65">
                {activePreset.label} · {pomodoroPhase === 'focus' ? 'Deep Focus' : 'Recovery Break'}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleUiSounds}
                  aria-label={uiSoundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
                  className="min-h-[44px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                >
                  {uiSoundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-white/60" />
                  )}
                  <span className="hidden sm:inline">{uiSoundEnabled ? 'SFX On' : 'SFX Off'}</span>
                </button>

                <button
                  type="button"
                  data-testid="pomodoro-exit-fullscreen-btn"
                  onClick={toggleFullscreenFocus}
                  className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Minimize2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                  <span>Exit Full Screen</span>
                </button>
              </div>
            </div>

            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-xl mx-auto flex flex-col items-center justify-center text-center gap-7 my-auto"
            >
              <div className="inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-1 rounded-xl bg-white/10 border border-white/10">
                <button
                  type="button"
                  onClick={() => handleSwitchPhase('focus')}
                  className={`min-h-[44px] whitespace-nowrap px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition ${
                    pomodoroPhase === 'focus'
                      ? 'bg-[#1F8A70] text-white'
                      : 'text-[#EEF3F1]/70 hover:text-white'
                  }`}
                >
                  Focus ({activePreset.focusMinutes}m)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchPhase('break')}
                  className={`min-h-[44px] whitespace-nowrap px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition ${
                    pomodoroPhase === 'break'
                      ? 'bg-[#F4A62A] text-[#0E1F1E]'
                      : 'text-[#EEF3F1]/70 hover:text-white'
                  }`}
                >
                  Break ({activePreset.breakMinutes}m)
                </button>
              </div>

              <div
                data-testid="pomodoro-fullscreen-clock"
                className="font-mono text-7xl sm:text-8xl md:text-9xl font-bold tracking-tight tabular-nums text-white leading-none"
              >
                {formatTimer(secondsLeft)}
              </div>

              <div className="w-full max-w-md space-y-2">
                <div
                  role="progressbar"
                  aria-valuenow={timerProgressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Pomodoro session progress"
                  className="w-full h-2.5 rounded-full bg-white/15 overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-500 ease-out ${
                      pomodoroPhase === 'focus' ? 'bg-[#F4A62A]' : 'bg-[#34D399]'
                    }`}
                    style={{ width: `${timerProgressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-[#EEF3F1]/60">
                  <span>{pomodoroPhase === 'focus' ? 'Focus Sprint' : 'Rest Break'}</span>
                  <span>{timerProgressPct}% complete</span>
                </div>
              </div>

              <div className="flex items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleToggleStartPause}
                  className="min-h-[48px] px-7 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] font-bold text-sm flex items-center gap-2 cursor-pointer transition shadow-lg"
                >
                  {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  <span>{isRunning ? 'Pause' : 'Start Focus'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetTimer}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm flex items-center gap-1.5 cursor-pointer transition"
                  aria-label="Reset timer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Reset</span>
                </button>
              </div>
            </motion.div>

            <div className="relative z-10 text-center text-[11px] font-mono text-[#EEF3F1]/40">
              Press Esc anytime to return to your Daily Sprint
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Post-Sprint Daily Mastery Exam Modal */}
      <DailyMasteryExamModal
        isOpen={isMasteryExamOpen}
        onClose={() => setIsMasteryExamOpen(false)}
        onExamCompleted={(summary) => setExamSummary(summary)}
        onShowToast={onShowToast}
        cycleOffset={effectiveCycleOffset}
        userId={user?.id ?? null}
      />

      {/* Gold Star Confetti Celebration Overlay */}
      <PomodoroStarConfettiOverlay triggerKey={confettiBurstCount} />
    </section>
  );
};
