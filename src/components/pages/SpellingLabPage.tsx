import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Volume2,
  VolumeX,
  Search,
  CheckCircle2,
  XCircle,
  Lightbulb,
  Shuffle,
  ChevronLeft,
  ChevronRight,
  List,
  Eye,
  X,
  Mic,
  MicOff,
  Headphones,
  RotateCcw,
  BookmarkPlus,
  Check
} from 'lucide-react';
import {
  IELTS_SPELLING_TRAPS,
  CORE_SPELLING_TRAPS_COUNT,
  LISTENING_1200_TRAPS_COUNT,
  LISTENING_1200_CATEGORIES,
  isSpellingAnswerMatch,
  SpellingCategory,
  SpellingTrapItem
} from '../../data/ieltsSpellingData';
import { speakBritish, speakWithWebSpeech, stopSpeech } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';
import {
  loadSpellingProgress,
  saveSpellingProgress
} from '../../utils/spellingProgressStore';
import { recordSm2Review } from '../../utils/sm2Scheduler';
import { triggerBarnabyPerformanceReaction } from '../../utils/barnabyStateEngine';
import {
  LexicalTopicPackGrid,
  LexicalTopicPack,
  resolveLexicalTopicMeta
} from '../vocab/LexicalTopicPackGrid';
import { SoundWaveIndicator } from '../audio/SoundWaveIndicator';
import { StreakCounterBadge } from '../common/StreakCounterBadge';
import {
  computeSpellingCharDiff,
  formatSpellOutLetters,
  summarizeSpellingDiff
} from '../../utils/spellingDiff';
import { captureWordToVocabDeck } from '../../utils/vocabAutoCapture';
import {
  evaluateShadowingAttempt,
  type ShadowingPracticeEvaluation
} from '../../utils/scoringIntegrity';

interface SpellingLabPageProps {
  onBack: () => void;
  onShowToast: (msg: string) => void;
  onOpenShadowing?: (sentence: string, topic?: string) => void;
}

const CATEGORIES: Array<'All' | SpellingCategory> = [
  'All',
  'Listening Traps',
  'Double Letters',
  'Silent Letters',
  'Tricky Vowels',
  'Academic Writing'
];

const WORDS_PER_PAGE = 24;

export const SpellingLabPage: React.FC<SpellingLabPageProps> = ({
  onBack,
  onShowToast,
  onOpenShadowing
}) => {
  const [deckMode, setDeckMode] = useState<'all' | 'listening1200' | 'core'>('listening1200');
  const [selectedCategory, setSelectedCategory] = useState<'All' | SpellingCategory>('All');
  const [selectedListeningTopic, setSelectedListeningTopic] = useState<string>('All');
  const [hasOpenedPack, setHasOpenedPack] = useState(false);
  const [packSearchQuery, setPackSearchQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeWordIndex, setActiveWordIndex] = useState(0);
  const [userSpellingInput, setUserSpellingInput] = useState('');
  const [showAnswer, setShowAnswer] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [slowMode, setSlowMode] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [isSpellingOut, setIsSpellingOut] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'wrong' | 'unseen' | 'mastered'>('all');
  const [spellingStreak, setSpellingStreak] = useState(0);
  const [savedVocabMap, setSavedVocabMap] = useState<Record<string, boolean>>({});
  const [score, setScore] = useState(() => {
    const saved = loadSpellingProgress();
    return { correct: saved.correctCount, attempted: saved.attemptedCount };
  });
  const [studiedWords, setStudiedWords] = useState<Record<string, 'correct' | 'wrong'>>(() => {
    const saved = loadSpellingProgress();
    const map: Record<string, 'correct' | 'wrong'> = {};
    saved.wrongWords.forEach((id) => {
      map[id] = 'wrong';
    });
    saved.masteredWords.forEach((id) => {
      map[id] = 'correct';
    });
    return map;
  });
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserPage, setBrowserPage] = useState(0);
  const [speakingWordId, setSpeakingWordId] = useState<string | null>(null);
  const [isPlayingPageAudio, setIsPlayingPageAudio] = useState(false);
  const [isSpeakingShadowModel, setIsSpeakingShadowModel] = useState(false);
  const [isShadowRecording, setIsShadowRecording] = useState(false);
  const [shadowTranscript, setShadowTranscript] = useState('');
  const [shadowEval, setShadowEval] = useState<ShadowingPracticeEvaluation | null>(null);
  const correctStreakRef = useRef(0);
  const pagePlaybackRunRef = useRef(0);
  const browserItemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const shadowRecRef = useRef<any>(null);
  const shadowTranscriptRef = useRef('');
  const shadowStartRef = useRef(0);
  const shadowEvalTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      pagePlaybackRunRef.current += 1;
      stopSpeech();
      if (shadowEvalTimerRef.current !== null) {
        window.clearTimeout(shadowEvalTimerRef.current);
      }
      try {
        shadowRecRef.current?.abort();
      } catch {}
    };
  }, []);

  useEffect(() => {
    const syncSpellingState = () => {
      const saved = loadSpellingProgress();
      setScore({ correct: saved.correctCount, attempted: saved.attemptedCount });
      const map: Record<string, 'correct' | 'wrong'> = {};
      saved.wrongWords.forEach((id) => {
        map[id] = 'wrong';
      });
      saved.masteredWords.forEach((id) => {
        map[id] = 'correct';
      });
      setStudiedWords(map);
    };
    window.addEventListener('bandsprint_cloud_sync_updated', syncSpellingState);
    window.addEventListener('bandsprint_spelling_progress_saved', syncSpellingState);
    return () => {
      window.removeEventListener('bandsprint_cloud_sync_updated', syncSpellingState);
      window.removeEventListener('bandsprint_spelling_progress_saved', syncSpellingState);
    };
  }, []);

  const deckBase = useMemo(() => {
    if (deckMode === 'core') {
      return IELTS_SPELLING_TRAPS.filter((w) => w.isCoreTrap);
    }
    if (deckMode === 'listening1200') {
      return IELTS_SPELLING_TRAPS.filter((w) => {
        if (!w.isListening1200) return false;
        if (selectedListeningTopic === 'All') return true;
        return w.listeningCategory === selectedListeningTopic;
      });
    }
    return IELTS_SPELLING_TRAPS;
  }, [deckMode, selectedListeningTopic]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: deckBase.length };
    for (const item of deckBase) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [deckBase]);

  const statusCounts = useMemo(() => {
    let wrong = 0;
    let mastered = 0;
    let unseen = 0;
    for (const item of deckBase) {
      const matchCat = selectedCategory === 'All' || item.category === selectedCategory;
      if (!matchCat) continue;
      const st = studiedWords[item.id] ?? studiedWords[item.word.toLowerCase()];
      if (st === 'correct') mastered += 1;
      else if (st === 'wrong') wrong += 1;
      else unseen += 1;
    }
    return { all: wrong + mastered + unseen, wrong, unseen, mastered };
  }, [deckBase, selectedCategory, studiedWords]);

  const filteredTraps = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return deckBase.filter((item) => {
      const matchCat = selectedCategory === 'All' || item.category === selectedCategory;
      if (!matchCat) return false;
      const st = studiedWords[item.id] ?? studiedWords[item.word.toLowerCase()];
      if (statusFilter === 'wrong' && st !== 'wrong') return false;
      if (statusFilter === 'mastered' && st !== 'correct') return false;
      if (statusFilter === 'unseen' && (st === 'correct' || st === 'wrong')) return false;
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.meaning_bn.toLowerCase().includes(q) ||
        item.commonError.toLowerCase().includes(q) ||
        (item.topic || '').toLowerCase().includes(q) ||
        (item.listeningCategory || '').toLowerCase().includes(q) ||
        (item.listeningCategoryBn || '').toLowerCase().includes(q)
      );
    });
  }, [deckBase, selectedCategory, searchQuery, statusFilter, studiedWords]);

  const safeIndex =
    filteredTraps.length > 0 ? Math.min(activeWordIndex, filteredTraps.length - 1) : 0;
  const currentWord: SpellingTrapItem | undefined = filteredTraps[safeIndex];

  const totalBrowserPages = Math.max(1, Math.ceil(filteredTraps.length / WORDS_PER_PAGE));
  const safeBrowserPage = Math.min(browserPage, totalBrowserPages - 1);
  const browserSlice = useMemo(
    () =>
      filteredTraps.slice(
        safeBrowserPage * WORDS_PER_PAGE,
        (safeBrowserPage + 1) * WORDS_PER_PAGE
      ),
    [filteredTraps, safeBrowserPage]
  );

  const resetCardState = () => {
    pagePlaybackRunRef.current += 1;
    stopSpeech();
    if (shadowEvalTimerRef.current !== null) {
      window.clearTimeout(shadowEvalTimerRef.current);
      shadowEvalTimerRef.current = null;
    }
    try {
      shadowRecRef.current?.abort();
    } catch {}
    setIsDictating(false);
    setIsSpellingOut(false);
    setIsPlayingPageAudio(false);
    setSpeakingWordId(null);
    setIsSpeakingShadowModel(false);
    setIsShadowRecording(false);
    setShadowTranscript('');
    setShadowEval(null);
    setShowAnswer(false);
    setShowHint(false);
    setUserSpellingInput('');
  };

  const selectWordAt = (idx: number) => {
    resetCardState();
    setActiveWordIndex(idx);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
  };

  const spellingPacks: LexicalTopicPack[] = useMemo(() => {
    const q = packSearchQuery.trim().toLowerCase();
    const packs: LexicalTopicPack[] = [];

    if (deckMode === 'listening1200') {
      const listeningItems = IELTS_SPELLING_TRAPS.filter((w) => w.isListening1200);
      const totalMastered = listeningItems.filter((w) => studiedWords[w.id] === 'correct').length;

      packs.push({
        id: '__ALL__',
        title: `All ${LISTENING_1200_TRAPS_COUNT.toLocaleString()} Listening Words`,
        description:
          `${LISTENING_1200_CATEGORIES.length}-topic IELTS Listening spelling deck with generated British-style dictation; Bangla meanings where authored.`,
        iconKey: 'all',
        primaryCountLabel: `${listeningItems.length} words`,
        secondaryCountLabel: 'UK voice on tap (generated, not recorded)',
        tertiaryCountLabel: totalMastered > 0 ? `${totalMastered} mastered` : undefined
      });

      const byTopic = new Map<string, SpellingTrapItem[]>();
      for (const item of listeningItems) {
        const topicName = item.listeningCategory || 'Essential IELTS Exam Terms';
        const arr = byTopic.get(topicName);
        if (arr) {
          arr.push(item);
        } else {
          byTopic.set(topicName, [item]);
        }
      }

      for (const topicName of LISTENING_1200_CATEGORIES) {
        const items = byTopic.get(topicName) || [];
        if (items.length === 0) continue;
        const mastered = items.filter((w) => studiedWords[w.id] === 'correct').length;
        const meta = resolveLexicalTopicMeta(topicName);
        packs.push({
          id: topicName,
          title: topicName,
          description: meta.description,
          iconKey: meta.iconKey,
          primaryCountLabel: `${items.length} words`,
          secondaryCountLabel: 'UK voice on tap (generated, not recorded)',
          tertiaryCountLabel: mastered > 0 ? `${mastered} mastered` : undefined
        });
      }
    } else {
      const sourceItems =
        deckMode === 'core'
          ? IELTS_SPELLING_TRAPS.filter((w) => w.isCoreTrap)
          : IELTS_SPELLING_TRAPS;
      const totalMastered = sourceItems.filter((w) => studiedWords[w.id] === 'correct').length;

      packs.push({
        id: '__ALL__',
        title:
          deckMode === 'core'
            ? `Top ${CORE_SPELLING_TRAPS_COUNT} Spelling Traps`
            : 'Complete Spelling Bank',
        description:
          deckMode === 'core'
            ? 'Hand-authored core spelling traps across Listening and Writing.'
            : 'BandSprint academic and everyday spelling entries (core traps, listening words and vocabulary-bank words).',
        iconKey: 'all',
        primaryCountLabel: `${sourceItems.length} words`,
        secondaryCountLabel: 'UK voice on tap (generated, not recorded)',
        tertiaryCountLabel: totalMastered > 0 ? `${totalMastered} mastered` : undefined
      });

      for (const cat of CATEGORIES) {
        if (cat === 'All') continue;
        const items = sourceItems.filter((w) => w.category === cat);
        if (items.length === 0) continue;
        const mastered = items.filter((w) => studiedWords[w.id] === 'correct').length;
        const meta = resolveLexicalTopicMeta(cat);
        packs.push({
          id: cat,
          title: cat,
          description: meta.description,
          iconKey: meta.iconKey,
          primaryCountLabel: `${items.length} words`,
          secondaryCountLabel: 'UK voice on tap (generated, not recorded)',
          tertiaryCountLabel: mastered > 0 ? `${mastered} mastered` : undefined
        });
      }
    }

    if (!q) return packs;
    return packs.filter(
      (p) => p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
    );
  }, [deckMode, packSearchQuery, studiedWords]);

  const isPackBrowserView =
    !hasOpenedPack &&
    !searchQuery.trim() &&
    selectedListeningTopic === 'All' &&
    selectedCategory === 'All';

  const handleReturnToPacks = () => {
    stopSpeech();
    setIsDictating(false);
    setHasOpenedPack(false);
    setSelectedCategory('All');
    setSelectedListeningTopic('All');
    setSearchQuery('');
    setBrowserOpen(false);
    setBrowserPage(0);
    selectWordAt(0);
    soundManager.playBeep(560, 0.04);
  };

  const handleStartPack = (pack: LexicalTopicPack) => {
    if (deckMode === 'listening1200') {
      setSelectedListeningTopic(pack.id === '__ALL__' ? 'All' : pack.id);
      setSelectedCategory('All');
    } else {
      setSelectedCategory(pack.id === '__ALL__' ? 'All' : (pack.id as SpellingCategory));
      setSelectedListeningTopic('All');
    }
    setHasOpenedPack(true);
    setBrowserPage(0);
    selectWordAt(0);
  };

  const handlePlayDictation = (sentenceOnly = false) => {
    if (!currentWord) return;
    pagePlaybackRunRef.current += 1;
    setIsPlayingPageAudio(false);
    setSpeakingWordId(null);
    setIsSpellingOut(false);
    if (isDictating) {
      stopSpeech();
      setIsDictating(false);
      return;
    }
    setIsDictating(true);
    const textToSpeak = sentenceOnly
      ? currentWord.dictationSentence
      : `Spell the word: ${currentWord.word}. In context: ${currentWord.dictationSentence}. The word again is: ${currentWord.word}.`;

    speakBritish(textToSpeak, {
      rate: slowMode ? 0.74 : 0.92,
      onEnd: () => setIsDictating(false),
      onError: () => {
        setIsDictating(false);
        onShowToast('Audio playback failed — tap Play Dictation to retry.');
      }
    });
  };

  const handleSpellOutLetters = () => {
    if (!currentWord) return;
    pagePlaybackRunRef.current += 1;
    setIsPlayingPageAudio(false);
    setSpeakingWordId(null);
    setIsDictating(false);
    if (isSpellingOut) {
      stopSpeech();
      setIsSpellingOut(false);
      return;
    }
    setIsSpellingOut(true);
    speakBritish(formatSpellOutLetters(currentWord.word), {
      rate: 0.72,
      onEnd: () => setIsSpellingOut(false),
      onError: () => {
        setIsSpellingOut(false);
        onShowToast('Letter audio playback failed — try again.');
      }
    });
  };

  const handleSpeakWord = (item: SpellingTrapItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    pagePlaybackRunRef.current += 1;
    setIsPlayingPageAudio(false);
    setIsDictating(false);

    if (speakingWordId === item.id) {
      stopSpeech();
      setSpeakingWordId(null);
      return;
    }

    setSpeakingWordId(item.id);
    speakWithWebSpeech(item.word, {
      rate: slowMode ? 0.74 : 0.94,
      onStart: () => setSpeakingWordId(item.id),
      onEnd: () => setSpeakingWordId((cur) => (cur === item.id ? null : cur)),
      onError: () => setSpeakingWordId((cur) => (cur === item.id ? null : cur))
    });
  };

  const handlePlayPageSequence = async () => {
    if (isPlayingPageAudio) {
      pagePlaybackRunRef.current += 1;
      stopSpeech();
      setIsPlayingPageAudio(false);
      setSpeakingWordId(null);
      return;
    }

    if (browserSlice.length === 0) return;

    const runId = ++pagePlaybackRunRef.current;
    setIsDictating(false);
    setIsPlayingPageAudio(true);

    for (const item of browserSlice) {
      if (pagePlaybackRunRef.current !== runId) break;
      setSpeakingWordId(item.id);
      browserItemRefs.current[item.id]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest'
      });
      await new Promise<void>((resolve) => {
        speakWithWebSpeech(item.word, {
          rate: slowMode ? 0.74 : 0.94,
          onStart: () => {
            if (pagePlaybackRunRef.current === runId) setSpeakingWordId(item.id);
          },
          onEnd: () => resolve(),
          onError: () => resolve()
        });
      });
      if (pagePlaybackRunRef.current !== runId) break;
      await new Promise<void>((resolve) => window.setTimeout(resolve, 180));
    }

    if (pagePlaybackRunRef.current === runId) {
      setIsPlayingPageAudio(false);
      setSpeakingWordId(null);
    }
  };

  const handlePlayShadowSentence = (sentence: string) => {
    pagePlaybackRunRef.current += 1;
    setIsPlayingPageAudio(false);
    setSpeakingWordId(null);
    setIsDictating(false);

    if (isSpeakingShadowModel) {
      stopSpeech();
      setIsSpeakingShadowModel(false);
      return;
    }

    setIsSpeakingShadowModel(true);
    speakWithWebSpeech(sentence, {
      rate: slowMode ? 0.75 : 0.94,
      onStart: () => setIsSpeakingShadowModel(true),
      onEnd: () => setIsSpeakingShadowModel(false),
      onError: () => setIsSpeakingShadowModel(false)
    });
  };

  const handleToggleInlineShadowRecord = (targetSentence: string) => {
    if (isShadowRecording) {
      setIsShadowRecording(false);
      try {
        shadowRecRef.current?.stop();
      } catch {}
      soundManager.playBeep(640, 0.04);
      const elapsedSec = Math.max(1, (Date.now() - shadowStartRef.current) / 1000);
      if (shadowEvalTimerRef.current !== null) {
        window.clearTimeout(shadowEvalTimerRef.current);
      }
      shadowEvalTimerRef.current = window.setTimeout(() => {
        shadowEvalTimerRef.current = null;
        const spoken = shadowTranscriptRef.current.trim();
        const wordsCount = targetSentence.split(/\s+/).filter(Boolean).length;
        const result = evaluateShadowingAttempt({
          targetText: targetSentence,
          spokenTranscript: spoken,
          elapsedSec,
          expectedDurationSec: (wordsCount / 140) * 60 / (slowMode ? 0.75 : 0.94),
          hasAudioBlob: Boolean(spoken),
          recognitionConfidence: null,
          recognitionError: spoken ? null : 'no_speech_captured'
        });
        setShadowEval(result);
      }, 320);
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      onShowToast('Live microphone speech recognition is not supported in this browser.');
      return;
    }

    stopSpeech();
    setIsSpeakingShadowModel(false);
    setShadowEval(null);
    setShadowTranscript('');
    shadowTranscriptRef.current = '';
    shadowStartRef.current = Date.now();
    soundManager.playBeep(540, 0.05);

    try {
      const rec = new SpeechRecognition();
      shadowRecRef.current = rec;
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-GB';
      let finalText = '';
      rec.onresult = (ev: any) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const piece = ev.results[i][0]?.transcript || '';
          if (ev.results[i].isFinal) finalText += ' ' + piece;
          else interim += piece;
        }
        const combined = `${finalText} ${interim}`.trim();
        shadowTranscriptRef.current = combined;
        setShadowTranscript(combined);
      };
      rec.onerror = () => {
        setIsShadowRecording(false);
      };
      rec.onend = () => {
        setIsShadowRecording(false);
      };
      rec.start();
      setIsShadowRecording(true);
    } catch {
      setIsShadowRecording(false);
      onShowToast('Could not start microphone recognition. Check mic permissions.');
    }
  };

  const handleCheckSpelling = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!currentWord) return;
    if (showAnswer) {
      handleNextWord();
      return;
    }
    if (!userSpellingInput.trim()) return;

    const isMatch = isSpellingAnswerMatch(userSpellingInput, currentWord.word);

    const nextScore = {
      correct: isMatch ? score.correct + 1 : score.correct,
      attempted: score.attempted + 1
    };
    const nextStudied: Record<string, 'correct' | 'wrong'> = {
      ...studiedWords,
      [currentWord.id]: isMatch ? 'correct' : 'wrong'
    };

    setShowAnswer(true);
    setScore(nextScore);
    setStudiedWords(nextStudied);

    const masteredWords = Object.entries(nextStudied)
      .filter(([, status]) => status === 'correct')
      .map(([id]) => id);
    const wrongWords = Object.entries(nextStudied)
      .filter(([, status]) => status === 'wrong')
      .map(([id]) => id);

    saveSpellingProgress({
      correctCount: nextScore.correct,
      attemptedCount: nextScore.attempted,
      masteredWords,
      wrongWords
    });

    recordSm2Review({
      id: currentWord.id,
      kind: 'spelling',
      label: currentWord.word,
      hint: currentWord.meaning_bn || currentWord.memoryTrick || currentWord.category,
      isCorrect: isMatch,
    });

    if (isMatch) {
      const nextStreak = correctStreakRef.current + 1;
      correctStreakRef.current = nextStreak;
      setSpellingStreak(nextStreak);
      soundManager.playSuccess();
      onShowToast(`Correct — "${currentWord.word}"`);
      triggerBarnabyPerformanceReaction({
        lab: 'Spelling',
        outcome: nextStreak >= 3 ? 'streak' : 'correct',
        streakCount: nextStreak,
        detailText:
          nextStreak >= 3
            ? `${nextStreak} accurate spellings in a row! "${currentWord.word}" mastered.`
            : `Spot-on spelling of "${currentWord.word}"!`
      });
    } else {
      const brokenStreak = correctStreakRef.current;
      correctStreakRef.current = 0;
      setSpellingStreak(0);
      soundManager.playBeep(350, 0.08);
      onShowToast(`Review the spelling of "${currentWord.word}".`);
      triggerBarnabyPerformanceReaction({
        lab: 'Spelling',
        outcome: 'wrong',
        brokenStreak,
        detailText:
          brokenStreak >= 3
            ? `Whoa—"${currentWord.word}" broke your ${brokenStreak}x streak! Lock in the memory trick.`
            : `Watch the trap in "${currentWord.word}"—review the memory trick!`
      });
    }
  };

  const handleNextWord = () => {
    if (filteredTraps.length === 0) return;
    selectWordAt((safeIndex + 1) % filteredTraps.length);
  };

  const handlePrevWord = () => {
    if (filteredTraps.length === 0) return;
    selectWordAt((safeIndex - 1 + filteredTraps.length) % filteredTraps.length);
  };

  const handleShuffle = () => {
    if (filteredTraps.length <= 1) return;
    let randomIdx = Math.floor(Math.random() * filteredTraps.length);
    if (randomIdx === safeIndex) {
      randomIdx = (safeIndex + 1) % filteredTraps.length;
    }
    soundManager.playBeep(620, 0.04);
    selectWordAt(randomIdx);
  };

  const accuracy =
    score.attempted > 0 ? Math.round((score.correct / score.attempted) * 100) : 0;

  const isExactMatch =
    showAnswer &&
    currentWord &&
    isSpellingAnswerMatch(userSpellingInput, currentWord.word);

  const spellingDiffTokens = useMemo(() => {
    if (!showAnswer || !currentWord || isExactMatch || !userSpellingInput.trim()) return [];
    return computeSpellingCharDiff(userSpellingInput, currentWord.word);
  }, [showAnswer, currentWord, isExactMatch, userSpellingInput]);

  const spellingDiffSummary = useMemo(
    () => summarizeSpellingDiff(spellingDiffTokens),
    [spellingDiffTokens]
  );

  // Keyboard shortcuts: Enter advances on revealed card, Arrow keys step when input isn't focused, Alt+P replays
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (isPackBrowserView || !currentWord) return;
      const target = ev.target as HTMLElement | null;
      const isTextInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (showAnswer && ev.key === 'Enter' && !isTextInput) {
        ev.preventDefault();
        handleNextWord();
        return;
      }
      if (ev.altKey && ev.key.toLowerCase() === 'p') {
        ev.preventDefault();
        handlePlayDictation(false);
        return;
      }
      if (ev.altKey && ev.key.toLowerCase() === 'h' && !showAnswer) {
        ev.preventDefault();
        setShowHint((prev) => !prev);
        return;
      }
      if (!isTextInput && ev.key === 'ArrowRight') {
        ev.preventDefault();
        handleNextWord();
      } else if (!isTextInput && ev.key === 'ArrowLeft') {
        ev.preventDefault();
        handlePrevWord();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPackBrowserView, currentWord, showAnswer, safeIndex, filteredTraps.length, isDictating, slowMode]);

  const handleSaveCurrentToVocab = () => {
    if (!currentWord) return;
    const res = captureWordToVocabDeck({
      word: currentWord.word,
      meaningEn: currentWord.hint,
      meaningBn: currentWord.meaning_bn,
      exampleSentence: currentWord.dictationSentence,
      source: 'spelling',
      phonetic: currentWord.phonetic,
      commonError: currentWord.commonError,
      alsoLogMistake: !isExactMatch
    });
    setSavedVocabMap((prev) => ({ ...prev, [currentWord.id]: true }));
    soundManager.playSuccess();
    onShowToast(
      res.added
        ? `Saved "${currentWord.word}" to your bilingual Vocab Deck!`
        : `"${currentWord.word}" is already in your Vocab Deck.`
    );
  };

  const renderHighlightedSentence = (sentence: string, word: string) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped}\\w*)`, 'gi');
    const parts = sentence.split(regex);
    return parts.map((part, i) =>
      part.toLowerCase().startsWith(word.toLowerCase()) ? (
        <strong
          key={i}
          className="font-semibold text-[#0F4C45] dark:text-[#F4A62A] not-italic"
        >
          {part}
        </strong>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );
  };

  return (
    <div className="w-full min-h-[calc(100dvh-7rem)] space-y-5 animate-fade-in pb-16">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={isPackBrowserView ? onBack : handleReturnToPacks}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isPackBrowserView ? 'Back to Learn' : 'All Spelling Packs'}</span>
        </button>

        {/* Inline Tabular Session Stats + Live Spelling Streak Badge */}
        <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs text-[#566664] dark:text-slate-300 font-mono tabular-nums">
          <StreakCounterBadge
            streakDays={spellingStreak}
            variant="inline"
            unit="streak"
            enableConfetti={false}
            testId="spelling-streak-badge"
          />
          <span>
            Attempted: <strong className="text-[#0E1F1E] dark:text-white">{score.attempted}</strong>
          </span>
          <span>
            Correct:{' '}
            <strong className="text-[#1F8A70] dark:text-emerald-400">{score.correct}</strong>
          </span>
          <span>
            Accuracy: <strong className="text-[#0E1F1E] dark:text-white">{accuracy}%</strong>
          </span>
        </div>
      </div>

      {/* BandSprint Pine Header */}
      <section className="rounded-2xl bg-[#0F4C45] text-white p-5 sm:p-7 border border-[#0B3833]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
              IELTS Spelling &amp; Dictation Lab · {IELTS_SPELLING_TRAPS.length.toLocaleString()} Words
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Train accurate British spelling under dictation
            </h1>
            <p className="text-sm text-[#EEF3F1]/80 leading-relaxed">
              Listening Section 1–4 answers are marked wrong for a single missing letter. Pick a Topic Pack below to drill all {LISTENING_1200_TRAPS_COUNT.toLocaleString()} IELTS Listening words across {LISTENING_1200_CATEGORIES.length} categories, the {CORE_SPELLING_TRAPS_COUNT} hand-authored core traps, or all {IELTS_SPELLING_TRAPS.length.toLocaleString()} BandSprint entries.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex flex-wrap rounded-xl bg-[#0B3833] p-1 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setDeckMode('listening1200');
                  setSelectedCategory('All');
                  setSelectedListeningTopic('All');
                  setHasOpenedPack(false);
                  setPackSearchQuery('');
                  setSearchQuery('');
                  setBrowserOpen(false);
                  setBrowserPage(0);
                  selectWordAt(0);
                }}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  deckMode === 'listening1200'
                    ? 'bg-[#F4A62A] text-[#0E1F1E]'
                    : 'text-[#EEF3F1]/80 hover:text-white'
                }`}
              >
                Listening Words ({LISTENING_1200_TRAPS_COUNT.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeckMode('all');
                  setSelectedCategory('All');
                  setSelectedListeningTopic('All');
                  setHasOpenedPack(false);
                  setPackSearchQuery('');
                  setSearchQuery('');
                  setBrowserOpen(false);
                  setBrowserPage(0);
                  selectWordAt(0);
                }}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  deckMode === 'all'
                    ? 'bg-[#F4A62A] text-[#0E1F1E]'
                    : 'text-[#EEF3F1]/80 hover:text-white'
                }`}
              >
                All Words ({IELTS_SPELLING_TRAPS.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeckMode('core');
                  setSelectedCategory('All');
                  setSelectedListeningTopic('All');
                  setHasOpenedPack(false);
                  setPackSearchQuery('');
                  setSearchQuery('');
                  setBrowserOpen(false);
                  setBrowserPage(0);
                  selectWordAt(0);
                }}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  deckMode === 'core'
                    ? 'bg-[#F4A62A] text-[#0E1F1E]'
                    : 'text-[#EEF3F1]/80 hover:text-white'
                }`}
              >
                Top {CORE_SPELLING_TRAPS_COUNT} Traps
              </button>
            </div>
          </div>
        </div>
      </section>

      {isPackBrowserView ? (
        <LexicalTopicPackGrid
          heading={
            deckMode === 'listening1200'
              ? 'Choose a Listening Spelling Pack'
              : deckMode === 'core'
              ? `Choose a Top ${CORE_SPELLING_TRAPS_COUNT} Trap Pack`
              : 'Choose a Spelling Pattern Pack'
          }
          subtitle={
            deckMode === 'listening1200'
              ? '37 thematic IELTS Listening packs with British audio dictation, memory tricks, and Bangla clues.'
              : 'Select a spelling trap category below, then click Start to begin dictation practice.'
          }
          packs={spellingPacks}
          searchQuery={packSearchQuery}
          onSearchChange={setPackSearchQuery}
          searchPlaceholder={
            deckMode === 'listening1200'
              ? `Search ${LISTENING_1200_CATEGORIES.length} listening spelling packs...`
              : 'Search spelling packs...'
          }
          onBrowseAll={() => {
            setSelectedCategory('All');
            setSelectedListeningTopic('All');
            setHasOpenedPack(true);
            setBrowserOpen(true);
            setBrowserPage(0);
            selectWordAt(0);
          }}
          browseAllLabel={
            deckMode === 'listening1200'
              ? `Browse All Words (${LISTENING_1200_TRAPS_COUNT})`
              : deckMode === 'core'
              ? `Browse All (${CORE_SPELLING_TRAPS_COUNT})`
              : `Browse All (${IELTS_SPELLING_TRAPS.length})`
          }
          onStartPack={handleStartPack}
          emptyText="No spelling packs matched your search."
        />
      ) : (
        <>
      {/* Search & Category Controls */}
      <div className="p-4 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#566664] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setActiveWordIndex(0);
                setBrowserPage(0);
                setShowAnswer(false);
                setShowHint(false);
                setUserSpellingInput('');
              }}
              aria-label="Search any English word, বাংলা অর্থ, or topic"
              placeholder="Search any English word, বাংলা অর্থ, or topic..."
              className="w-full min-h-[44px] pl-10 pr-9 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-sm text-[#0E1F1E] dark:text-[#EEF3F1] placeholder:text-[#566664] focus:outline-none focus:border-[#0F4C45]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActiveWordIndex(0);
                  setBrowserPage(0);
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#566664] hover:text-[#0E1F1E] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShuffle}
              disabled={filteredTraps.length <= 1}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-40 cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
              <span>Random Word</span>
            </button>

            <button
              type="button"
              onClick={() => setBrowserOpen((v) => !v)}
              className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                browserOpen
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#EEF3F1] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-[#EEF3F1] hover:border-[#0F4C45]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Browse List ({filteredTraps.length})</span>
            </button>
          </div>
        </div>

        {/* Listening topic filter (visible in Listening Words mode) */}
        {deckMode === 'listening1200' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-[#EEF3F1] dark:border-[#1F8A70]/20">
            <div className="text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7]">
              Listening PDF Topic Filter (37 Categories)
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedListeningTopic}
                onChange={(e) => {
                  setSelectedListeningTopic(e.target.value);
                  setBrowserPage(0);
                  selectWordAt(0);
                }}
                aria-label="Filter by IELTS Listening category"
                className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:border-[#0F4C45] cursor-pointer"
              >
                <option value="All">All {LISTENING_1200_CATEGORIES.length} Listening Categories ({LISTENING_1200_TRAPS_COUNT.toLocaleString()})</option>
                {LISTENING_1200_CATEGORIES.map((topicName) => (
                  <option key={topicName} value={topicName}>
                    {topicName}
                  </option>
                ))}
              </select>
              {selectedListeningTopic !== 'All' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedListeningTopic('All');
                    setBrowserPage(0);
                    selectWordAt(0);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#566664] hover:text-[#0E1F1E] dark:text-slate-300 border border-[#D3DDDA] dark:border-[#1F8A70]/30 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
          {CATEGORIES.map((cat) => {
            const isActive = selectedCategory === cat;
            const count = categoryCounts[cat] || 0;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  setBrowserPage(0);
                  selectWordAt(0);
                  soundManager.playBeep(600, 0.03);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition border cursor-pointer tabular-nums ${
                  isActive
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]'
                }`}
              >
                {cat} <span className="opacity-75">({count})</span>
              </button>
            );
          })}
        </div>

        {/* Status Filter Pills & Pack Mastery Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-[#EEF3F1] dark:border-[#1F8A70]/20">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
            {(
              [
                { id: 'all', label: 'All Status', count: statusCounts.all },
                { id: 'wrong', label: 'Missed Only', count: statusCounts.wrong },
                { id: 'unseen', label: 'Unseen', count: statusCounts.unseen },
                { id: 'mastered', label: 'Mastered', count: statusCounts.mastered }
              ] as const
            ).map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  data-testid={`spelling-status-filter-${pill.id}`}
                  onClick={() => {
                    setStatusFilter(pill.id);
                    setBrowserPage(0);
                    selectWordAt(0);
                    soundManager.playBeep(590, 0.03);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition border cursor-pointer tabular-nums ${
                    active
                      ? pill.id === 'wrong'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : pill.id === 'mastered'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-[#0F4C45] text-white border-[#0F4C45]'
                      : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]'
                  }`}
                >
                  {pill.label} ({pill.count})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5 shrink-0 min-w-[180px]">
            <div className="flex-1 h-2 rounded-full bg-[#EEF3F1] dark:bg-[#0B1514] overflow-hidden border border-[#D3DDDA]/60 dark:border-[#1F8A70]/20">
              <div
                className="h-full bg-[#1F8A70] dark:bg-[#4DB6A4] transition-all duration-300"
                style={{
                  width: `${statusCounts.all > 0 ? Math.round((statusCounts.mastered / statusCounts.all) * 100) : 0}%`
                }}
              />
            </div>
            <span className="text-[11px] font-mono font-semibold text-[#0F4C45] dark:text-[#6EE7B7] tabular-nums whitespace-nowrap">
              {statusCounts.all > 0 ? Math.round((statusCounts.mastered / statusCounts.all) * 100) : 0}% mastered
            </span>
          </div>
        </div>
      </div>

      {/* Empty Search State */}
      {!currentWord ? (
        <div className="p-10 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-center space-y-3">
          <div className="text-base font-bold text-[#0E1F1E] dark:text-white">
            No spelling entries match "{searchQuery}"
          </div>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Try switching to "All Words" or clearing your search filter.
          </p>
          <button
            type="button"
            onClick={() => {
              resetCardState();
              setSearchQuery('');
              setSelectedCategory('All');
              setSelectedListeningTopic('All');
              setStatusFilter('all');
              setBrowserPage(0);
              setActiveWordIndex(0);
            }}
            className="px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-semibold cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        /* Active Dictation Workbench */
        <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 sm:p-8 space-y-6">
          {/* Card Header Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EEF3F1] dark:border-[#1F8A70]/20">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="font-mono font-semibold text-[#0F4C45] dark:text-[#F4A62A] uppercase tracking-wide">
                {currentWord.category}
              </span>
              {currentWord.isListening1200 && currentWord.listeningCategory && (
                <>
                  <span className="text-[#D3DDDA] dark:text-slate-700">|</span>
                  <span className="font-mono font-semibold text-[#1F8A70] dark:text-emerald-300">
                    Listening deck · {currentWord.listeningCategory}
                  </span>
                </>
              )}
              {currentWord.sectionTag && (
                <>
                  <span className="text-[#D3DDDA] dark:text-slate-700">|</span>
                  <span className="font-mono text-[#566664] dark:text-slate-300">
                    {currentWord.sectionTag}
                  </span>
                </>
              )}
              <span className="text-[#D3DDDA] dark:text-slate-700">|</span>
              <span className="font-mono text-[#566664] dark:text-slate-400 tabular-nums">
                Word {safeIndex + 1} of {filteredTraps.length}
              </span>
              {currentWord.cefr && (
                <>
                  <span className="text-[#D3DDDA] dark:text-slate-700">|</span>
                  <span className="font-mono font-semibold text-[#0E1F1E] dark:text-slate-200">
                    CEFR {currentWord.cefr}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrevWord}
                aria-label="Previous word"
                className="w-9 h-9 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] flex items-center justify-center text-[#0E1F1E] dark:text-[#EEF3F1] transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNextWord}
                aria-label="Next word"
                className="w-9 h-9 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] flex items-center justify-center text-[#0E1F1E] dark:text-[#EEF3F1] transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Meaning Prompt + Audio Controls */}
          <div className="flex flex-col items-center text-center space-y-4 py-2">
            <div className="space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400">
                Meaning Clue (<span lang="bn">বাংলা</span>)
              </div>
              {currentWord.meaning_bn ? (
                <div lang="bn" className="text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
                  {currentWord.meaning_bn}
                </div>
              ) : (
                <div className="text-sm text-[#566664] dark:text-slate-400">
                  {currentWord.listeningCategory ? `Listening category: ${currentWord.listeningCategory}` : 'Listen and spell the word you hear.'}
                </div>
              )}
              {currentWord.topic && (
                <div className="text-xs text-[#566664] dark:text-slate-400">
                  Topic: {currentWord.topic}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => handlePlayDictation(false)}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-semibold text-sm inline-flex items-center gap-2 transition cursor-pointer"
              >
                {isDictating ? (
                  <>
                    <SoundWaveIndicator active size="sm" tone="gold" label="Dictation playing" />
                    <span>Stop Audio</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-[#F4A62A]" />
                    <span>Play Dictation (British)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handlePlayDictation(true)}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] font-semibold text-xs transition cursor-pointer whitespace-nowrap"
              >
                Sentence Only
              </button>

              <button
                type="button"
                data-testid="spell-out-letters-btn"
                onClick={handleSpellOutLetters}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl border text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  isSpellingOut
                    ? 'bg-[#F4A62A] border-[#F4A62A] text-[#0E1F1E]'
                    : 'bg-[#EEF3F1] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1]'
                }`}
                title="Hear each letter spoken slowly (UK)"
              >
                {isSpellingOut ? (
                  <>
                    <SoundWaveIndicator active size="sm" tone="pine" />
                    <span>Stop Letters</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
                    <span>Spell Out Letters</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSlowMode((s) => !s)}
                className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-xs font-mono font-semibold transition cursor-pointer ${
                  slowMode
                    ? 'bg-[#F4A62A]/15 border-[#F4A62A] text-[#9B6314] dark:text-[#F4A62A]'
                    : 'bg-white dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#566664] dark:text-slate-300'
                }`}
              >
                {slowMode ? '0.75x Slow' : '1.0x Normal'}
              </button>
            </div>

            {showHint && !showAnswer && (
              <div className="px-4 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs text-[#0E1F1E] dark:text-[#EEF3F1]">
                <span className="font-mono font-semibold text-[#0F4C45] dark:text-[#F4A62A] mr-2">
                  {currentWord.word
                    .split(' ')
                    .map((segment) =>
                      segment.length <= 1
                        ? segment.toUpperCase()
                        : `${segment[0].toUpperCase()}${' _'.repeat(segment.length - 1)}`
                    )
                    .join('   /   ')}
                </span>
                <span className="text-[#566664] dark:text-slate-400">
                  ({currentWord.word.replace(/\s+/g, '').length} letters · {currentWord.hint})
                </span>
              </div>
            )}
          </div>

          {/* Spelling Input Form */}
          <form onSubmit={handleCheckSpelling} className="space-y-3 max-w-lg mx-auto">
            <input
              ref={inputRef}
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={showAnswer}
              value={userSpellingInput}
              onChange={(e) => setUserSpellingInput(e.target.value)}
              placeholder="Type exact spelling here... (Alt+P audio · Alt+H hint)"
              className="w-full text-center text-lg sm:text-xl font-mono font-bold py-3.5 px-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-white border-2 border-[#D3DDDA] dark:border-[#1F8A70]/40 focus:border-[#0F4C45] dark:focus:border-[#F4A62A] focus:outline-none transition disabled:opacity-75"
            />

            {!showAnswer ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={!userSpellingInput.trim()}
                  className="flex-1 min-h-[46px] py-2.5 px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-semibold text-sm disabled:opacity-45 transition cursor-pointer"
                >
                  Verify Spelling
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const willOpen = !showHint;
                    setShowHint(willOpen);
                    if (willOpen && currentWord) {
                      triggerBarnabyPerformanceReaction({
                        lab: 'Spelling',
                        outcome: 'hint',
                        detailText: `Inspecting clue: ${currentWord.hint}`
                      });
                    }
                  }}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-[#EEF3F1] font-semibold text-xs hover:border-[#0F4C45] transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5 text-[#F4A62A]" />
                  <span>{showHint ? 'Hide Hint' : 'Hint'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopSpeech();
                    setIsDictating(false);
                    setIsSpellingOut(false);
                    setShowAnswer(true);
                  }}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#566664] dark:text-slate-300 font-semibold text-xs hover:border-[#0F4C45] transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Reveal</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleNextWord}
                className="w-full min-h-[46px] py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] font-bold text-sm transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Next Word</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </form>

          {/* Answer Reveal & Memory Trick */}
          {showAnswer && (
            <div className="p-5 rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-4 animate-fade-in">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/20">
                <div className="flex flex-wrap items-center gap-3">
                  {isExactMatch ? (
                    <CheckCircle2 className="w-5 h-5 text-[#1F8A70] dark:text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-5 h-5 text-amber-600 dark:text-[#F4A62A] shrink-0" />
                  )}
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400">
                      Correct Spelling
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-xl sm:text-2xl font-mono font-bold text-[#0F4C45] dark:text-emerald-400">
                        {currentWord.word}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSpeakWord(currentWord)}
                    aria-label={`Pronounce ${currentWord.word}`}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                      speakingWordId === currentWord.id
                        ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                        : 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] hover:border-[#0F4C45]'
                    }`}
                  >
                    {speakingWordId === currentWord.id ? (
                      <>
                        <SoundWaveIndicator active size="sm" tone="gold" />
                        <span>Stop Word</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                        <span>Pronounce Word</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="text-left sm:text-right">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400">
                    {currentWord.commonErrorIsAuthored ? 'Common Misspelling Trap' : 'Misspelling to Avoid (generated example)'}
                  </div>
                  <div className="text-sm font-mono line-through text-red-600 dark:text-red-400">
                    {currentWord.commonError}
                  </div>
                  {currentWord.phonetic && (
                    <div className="text-[11px] font-mono text-[#566664] dark:text-slate-400">
                      {currentWord.phonetic}
                    </div>
                  )}
                </div>
              </div>

              {/* Character-by-Character Diff Feedback when answer is incorrect */}
              {!isExactMatch && spellingDiffTokens.length > 0 && (
                <div
                  data-testid="spelling-char-diff"
                  className="p-3.5 rounded-xl bg-white dark:bg-[#11201E] border border-amber-200 dark:border-amber-800/60 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="font-bold uppercase tracking-wider text-amber-800 dark:text-[#F4A62A]">
                      Letter-by-Letter Comparison
                    </span>
                    <span className="text-[#566664] dark:text-slate-400 tabular-nums">
                      {spellingDiffSummary.missing > 0 && `${spellingDiffSummary.missing} missing · `}
                      {spellingDiffSummary.extra > 0 && `${spellingDiffSummary.extra} extra · `}
                      {spellingDiffSummary.wrong > 0 && `${spellingDiffSummary.wrong} wrong`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 font-mono text-sm sm:text-base font-bold">
                    {spellingDiffTokens.map((tok, idx) => (
                      <span
                        key={idx}
                        title={
                          tok.kind === 'missing'
                            ? `Missing letter "${tok.expected}"`
                            : tok.kind === 'extra'
                            ? `Extra letter "${tok.char}"`
                            : tok.kind === 'wrong'
                            ? `Typed "${tok.char}", expected "${tok.expected}"`
                            : 'Correct letter'
                        }
                        className={`inline-flex flex-col items-center justify-center min-w-[24px] px-1.5 py-1 rounded-md border ${
                          tok.kind === 'match'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                            : tok.kind === 'missing'
                            ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-[#F4A62A] border-dashed'
                            : tok.kind === 'extra'
                            ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 line-through'
                            : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-300'
                        }`}
                      >
                        <span>{tok.char === ' ' ? '␣' : tok.char}</span>
                        {tok.kind === 'wrong' && tok.expected && (
                          <span className="text-[9px] text-emerald-700 dark:text-emerald-400 leading-none mt-0.5">
                            {tok.expected}
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Save to Bilingual Vocab Deck CTA */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#566664] dark:text-slate-400">
                  Press <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 font-mono text-[10px]">Enter</kbd> for next word · <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 font-mono text-[10px]">Alt+P</kbd> audio
                </span>
                <button
                  type="button"
                  data-testid="spelling-save-vocab-btn"
                  onClick={handleSaveCurrentToVocab}
                  className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                    savedVocabMap[currentWord.id]
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                      : 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] hover:border-[#0F4C45]'
                  }`}
                >
                  {savedVocabMap[currentWord.id] ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Saved to Vocab Deck</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="w-3.5 h-3.5 text-[#F4A62A]" />
                      <span>Save to Vocab Deck</span>
                    </>
                  )}
                </button>
              </div>

              {/* Memory Trick */}
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#0E1F1E] dark:text-white">
                  <Lightbulb className="w-3.5 h-3.5 text-[#F4A62A] shrink-0" />
                  <span>Memory Trick: {currentWord.memoryTrick}</span>
                </div>
                <p lang="bn" className="text-[#566664] dark:text-slate-300 pl-5 leading-relaxed">
                  {currentWord.memoryTrick_bn}
                </p>
              </div>

              {/* Context Sentence + Inline Quick Shadowing Option */}
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs sm:text-sm text-[#566664] dark:text-slate-300 italic leading-relaxed">
                    "{renderHighlightedSentence(currentWord.dictationSentence, currentWord.word)}"
                  </div>
                  {isSpeakingShadowModel && (
                    <SoundWaveIndicator active size="sm" tone="pine" label="Playing sentence" />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EEF3F1] dark:border-[#1F8A70]/20">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePlayShadowSentence(currentWord.dictationSentence)}
                      className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                        isSpeakingShadowModel
                          ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                          : 'bg-[#EEF3F1] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] hover:border-[#0F4C45]'
                      }`}
                    >
                      {isSpeakingShadowModel ? (
                        <>
                          <SoundWaveIndicator active size="sm" tone="gold" />
                          <span>Stop Model</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
                          <span>Hear Sentence ({slowMode ? '0.75×' : '1.0×'})</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleInlineShadowRecord(currentWord.dictationSentence)}
                      className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                        isShadowRecording
                          ? 'bg-rose-600 text-white'
                          : 'bg-[#0F4C45] hover:bg-[#0B3833] text-white'
                      }`}
                    >
                      {isShadowRecording ? (
                        <>
                          <MicOff className="w-3.5 h-3.5" />
                          <span>Stop &amp; Check Shadow</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5 text-[#F4A62A]" />
                          <span>Quick Shadow</span>
                        </>
                      )}
                    </button>
                  </div>

                  {onOpenShadowing && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenShadowing(
                          currentWord.dictationSentence,
                          currentWord.topic || currentWord.category
                        )
                      }
                      className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/35 bg-[#F7F9F8] dark:bg-[#0B1514] hover:border-[#0F4C45] text-xs font-semibold text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      <span>Open Full Shadow Studio →</span>
                    </button>
                  )}
                </div>

                {(isShadowRecording || shadowEval) && (
                  <div className="pt-2 border-t border-[#EEF3F1] dark:border-[#1F8A70]/20 text-xs space-y-1.5">
                    {isShadowRecording ? (
                      <div className="flex items-center gap-2 text-[#0F4C45] dark:text-[#F4A62A] font-medium">
                        <SoundWaveIndicator active size="sm" tone="pine" />
                        <span>
                          {shadowTranscript
                            ? `Listening: "${shadowTranscript}"`
                            : 'Speak the sentence aloud naturally...'}
                        </span>
                      </div>
                    ) : shadowEval ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[#0E1F1E] dark:text-[#EEF3F1]">
                        <span>
                          {shadowEval.status === 'valid'
                            ? `Word alignment: ${shadowEval.wordAccuracyPct}% (${shadowEval.matchedCount}/${shadowEval.targetWordCount} words · ${shadowEval.wpm} WPM)`
                            : shadowEval.honestSummary}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleInlineShadowRecord(currentWord.dictationSentence)}
                          className="text-[11px] font-semibold text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Paginated Collapsible Word Browser (fast for 1,000+ entries) */}
      {browserOpen && filteredTraps.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EEF3F1] dark:border-[#1F8A70]/20">
            <div>
              <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
                Word Bank Browser
              </h2>
              <p className="text-xs text-[#566664] dark:text-slate-400 tabular-nums">
                Showing {safeBrowserPage * WORDS_PER_PAGE + 1}–
                {Math.min((safeBrowserPage + 1) * WORDS_PER_PAGE, filteredTraps.length)} of{' '}
                {filteredTraps.length} matching words. Click any entry to practice it.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
              <button
                type="button"
                onClick={handlePlayPageSequence}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl border font-sans font-semibold text-xs inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  isPlayingPageAudio
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : 'bg-[#EEF3F1] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] hover:border-[#0F4C45]'
                }`}
              >
                {isPlayingPageAudio ? (
                  <>
                    <VolumeX className="w-4 h-4 text-[#F4A62A]" />
                    <span>Stop Audio</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                    <span>Pronounce Page</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={safeBrowserPage === 0}
                onClick={() => {
                  pagePlaybackRunRef.current += 1;
                  stopSpeech();
                  setIsPlayingPageAudio(false);
                  setSpeakingWordId(null);
                  setBrowserPage((p) => Math.max(0, p - 1));
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 disabled:opacity-40 text-[#0E1F1E] dark:text-[#EEF3F1] cursor-pointer whitespace-nowrap"
              >
                Prev
              </button>
              <span className="text-[#566664] dark:text-slate-400 px-1">
                Page {safeBrowserPage + 1} / {totalBrowserPages}
              </span>
              <button
                type="button"
                disabled={safeBrowserPage >= totalBrowserPages - 1}
                onClick={() => {
                  pagePlaybackRunRef.current += 1;
                  stopSpeech();
                  setIsPlayingPageAudio(false);
                  setSpeakingWordId(null);
                  setBrowserPage((p) => Math.min(totalBrowserPages - 1, p + 1));
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 disabled:opacity-40 text-[#0E1F1E] dark:text-[#EEF3F1] cursor-pointer whitespace-nowrap"
              >
                Next
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {browserSlice.map((item, localIdx) => {
              const absoluteIdx = safeBrowserPage * WORDS_PER_PAGE + localIdx;
              const isSelected = absoluteIdx === safeIndex;
              const isSpeakingItem = speakingWordId === item.id;
              const status = studiedWords[item.id];
              return (
                <div
                  key={item.id}
                  ref={(el) => {
                    browserItemRefs.current[item.id] = el;
                  }}
                  role="button"
                  tabIndex={0}
                  onClick={() => selectWordAt(absoluteIdx)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectWordAt(absoluteIdx);
                    }
                  }}
                  className={`p-3 rounded-xl border text-left transition-all duration-200 flex items-start justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] ${
                    isSpeakingItem
                      ? 'bg-[#EEF3F1] dark:bg-[#142B28] border-[#F4A62A] shadow-sm'
                      : isSelected
                      ? 'bg-[#EEF3F1] dark:bg-[#0F4C45]/35 border-[#0F4C45]'
                      : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA]/70 dark:border-[#1F8A70]/20 hover:border-[#0F4C45]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-mono font-bold text-[#0E1F1E] dark:text-white truncate">
                        {item.word}
                      </span>
                      {isSpeakingItem && (
                        <SoundWaveIndicator
                          active
                          size="sm"
                          tone="pine"
                          label={`Playing pronunciation for ${item.word}`}
                        />
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-red-600 dark:text-red-400 truncate">
                      Avoid: <span className="line-through">{item.commonError}</span>
                    </div>
                    {item.meaning_bn && (
                      <div lang="bn" className="text-[11px] text-[#566664] dark:text-slate-400 truncate">
                        {item.meaning_bn}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    {status === 'correct' && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#1F8A70] dark:text-emerald-400" />
                    )}
                    {status === 'wrong' && (
                      <XCircle className="w-3.5 h-3.5 text-amber-600 dark:text-[#F4A62A]" />
                    )}
                    {item.cefr && (
                      <span className="text-[10px] font-mono text-[#566664] dark:text-slate-400">
                        {item.cefr}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleSpeakWord(item, e)}
                      aria-label={`Pronounce ${item.word}`}
                      title={`Pronounce ${item.word}`}
                      className={`min-h-[44px] min-w-[44px] rounded-xl border inline-flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                        isSpeakingItem
                          ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                          : 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#F4A62A] hover:border-[#0F4C45]'
                      }`}
                    >
                      {isSpeakingItem ? (
                        <SoundWaveIndicator active size="sm" tone="gold" label={`Stop ${item.word}`} />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
};
