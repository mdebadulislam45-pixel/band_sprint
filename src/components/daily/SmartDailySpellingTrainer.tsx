import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Delete,
  Eye,
  EyeOff,
  HelpCircle,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  RotateCcw,
  Shuffle,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import type { DailySprintSpellingItem } from '../../data/dailyBanglaSprintData';
import { isSpellingAnswerMatch } from '../../data/ieltsSpellingData';
import {
  computeSpellingCharDiff,
  formatSpellOutLetters,
  summarizeSpellingDiff,
} from '../../utils/spellingDiff';
import {
  buildMissingLetterSlots,
  buildScrambleTiles,
  buildTrapSpotterChoices,
  maskWordPreview,
} from '../../utils/smartSpellingEngine';
import { captureWordToVocabDeck } from '../../utils/vocabAutoCapture';
import { speakBritish, stopSpeech } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';
import { audioManager } from '../../services/AudioManager';
import { StreakCounterBadge } from '../common/StreakCounterBadge';
import { triggerBarnabyPerformanceReaction } from '../../utils/barnabyStateEngine';
import {
  getDueSm2Items,
  recordSm2Review,
  SM2_UPDATED_EVENT,
} from '../../utils/sm2Scheduler';

export type SmartSpellingDrillMode = 'dictation' | 'scramble' | 'trap' | 'cloze';

interface SmartDailySpellingTrainerProps {
  items: DailySprintSpellingItem[];
  sourceMode: 'daily' | 'listening1200';
  onSourceModeChange: (mode: 'daily' | 'listening1200') => void;
  dailyCount: number;
  listening1200Count: number;
  listening1200Category: string;
  listening1200Categories: string[];
  onListening1200CategoryChange: (cat: string) => void;
  masteredIds: string[];
  onToggleMastered: (id: string) => void;
  onMarkMastered: (id: string) => void;
  onSpeakEnglish: (text: string) => void;
  onSpeakBangla: (bnText: string, enFallback: string) => void;
  onShowToast?: (msg: string) => void;
}

export const SmartDailySpellingTrainer: React.FC<SmartDailySpellingTrainerProps> = ({
  items,
  sourceMode,
  onSourceModeChange,
  dailyCount,
  listening1200Count,
  listening1200Category,
  listening1200Categories,
  onListening1200CategoryChange,
  masteredIds,
  onToggleMastered,
  onMarkMastered,
  onSpeakEnglish,
  onSpeakBangla,
  onShowToast,
}) => {
  const [drillMode, setDrillMode] = useState<SmartSpellingDrillMode>('dictation');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [inputVal, setInputVal] = useState('');
  const [feedback, setFeedback] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [slowAudio, setSlowAudio] = useState(false);
  const [autoPlayAudio, setAutoPlayAudio] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSpellingOut, setIsSpellingOut] = useState(false);
  const [sessionStreak, setSessionStreak] = useState(0);
  const [sessionStats, setSessionStats] = useState({ correct: 0, attempts: 0 });
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [retryQueueIds, setRetryQueueIds] = useState<string[]>([]);
  const [savedVocabIds, setSavedVocabIds] = useState<Record<string, boolean>>({});
  const [bankViewMode, setBankViewMode] = useState<'masked' | 'study'>('masked');
  const [bankFilter, setBankFilter] = useState<'all' | 'due' | 'pending' | 'mastered' | 'retry'>('all');
  const [dueSm2IdSet, setDueSm2IdSet] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const syncDue = () => {
      const due = getDueSm2Items(Date.now(), 'spelling');
      setDueSm2IdSet(new Set(due.map((r) => r.id)));
    };
    syncDue();
    window.addEventListener(SM2_UPDATED_EVENT, syncDue);
    return () => window.removeEventListener(SM2_UPDATED_EVENT, syncDue);
  }, []);

  // Scramble mode state
  const [pickedTileIds, setPickedTileIds] = useState<string[]>([]);
  const [scrambleSeed, setScrambleSeed] = useState(0);

  // Trap Spotter state
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);

  // Cloze / Missing Letters state
  const [clozeValues, setClozeValues] = useState<Record<number, string>>({});

  const inputRef = useRef<HTMLInputElement | null>(null);

  const safeIdx = items.length > 0 ? currentIdx % items.length : 0;
  const currentItem = items[safeIdx];

  const masteredSet = useMemo(() => new Set(masteredIds), [masteredIds]);
  const missedSet = useMemo(() => new Set(missedIds), [missedIds]);

  const masteredInCurrentList = useMemo(
    () => items.filter((item) => masteredSet.has(item.id)).length,
    [items, masteredSet]
  );

  const masteryPct =
    items.length > 0 ? Math.round((masteredInCurrentList / items.length) * 100) : 0;

  // Derived smart generators for the active word
  const scrambleTiles = useMemo(
    () => (currentItem ? buildScrambleTiles(currentItem.word, scrambleSeed) : []),
    [currentItem, scrambleSeed]
  );

  const trapChoices = useMemo(
    () => (currentItem ? buildTrapSpotterChoices(currentItem.word) : []),
    [currentItem]
  );

  const clozeSlots = useMemo(
    () => (currentItem ? buildMissingLetterSlots(currentItem.word) : []),
    [currentItem]
  );

  const assembledScramble = useMemo(() => {
    const byId = new Map(scrambleTiles.map((t) => [t.id, t.char]));
    return pickedTileIds.map((id) => byId.get(id) || '').join('');
  }, [scrambleTiles, pickedTileIds]);

  const assembledCloze = useMemo(() => {
    return clozeSlots
      .map((slot) => (slot.isBlank ? clozeValues[slot.index] || '' : slot.target))
      .join('');
  }, [clozeSlots, clozeValues]);

  // Reset per-card state cleanly
  const resetTurn = () => {
    stopSpeech();
    setIsSpeaking(false);
    setIsSpellingOut(false);
    setInputVal('');
    setFeedback('idle');
    setHintLevel(0);
    setPickedTileIds([]);
    setSelectedChoice(null);
    setClozeValues({});
  };

  const goToIndex = (nextIdx: number) => {
    if (items.length === 0) return;
    resetTurn();
    const wrapped = (nextIdx + items.length) % items.length;
    setCurrentIdx(wrapped);
    window.setTimeout(() => {
      if (drillMode === 'dictation') inputRef.current?.focus();
    }, 50);
  };

  const handleNextSmart = () => {
    // Adaptive retry: pop a recently missed word back into focus if available
    if (retryQueueIds.length > 0 && currentItem) {
      const [nextRetryId, ...rest] = retryQueueIds;
      const foundIdx = items.findIndex((i) => i.id === nextRetryId);
      if (foundIdx >= 0 && nextRetryId !== currentItem.id) {
        setRetryQueueIds(rest);
        goToIndex(foundIdx);
        onShowToast?.('Smart Retry: Bringing back a tricky word you missed!');
        return;
      }
      setRetryQueueIds(rest);
    }
    goToIndex(safeIdx + 1);
  };

  const playWordAudio = (slow = slowAudio) => {
    if (!currentItem) return;
    stopSpeech();
    setIsSpellingOut(false);
    setIsSpeaking(true);
    if (slow) {
      speakBritish(currentItem.word, {
        rate: 0.72,
        onEnd: () => setIsSpeaking(false),
        onError: () => {
          setIsSpeaking(false);
          onSpeakEnglish(currentItem.word);
        },
      });
    } else {
      onSpeakEnglish(currentItem.word);
      window.setTimeout(() => setIsSpeaking(false), 1100);
    }
  };

  const handleSpellOut = () => {
    if (!currentItem) return;
    if (isSpellingOut) {
      stopSpeech();
      setIsSpellingOut(false);
      return;
    }
    stopSpeech();
    setIsSpeaking(false);
    setIsSpellingOut(true);
    speakBritish(formatSpellOutLetters(currentItem.word), {
      rate: 0.72,
      onEnd: () => setIsSpellingOut(false),
      onError: () => setIsSpellingOut(false),
    });
  };

  // Optional auto-play when switching words
  useEffect(() => {
    if (!autoPlayAudio || !currentItem || feedback !== 'idle') return;
    const t = window.setTimeout(() => {
      playWordAudio(slowAudio);
    }, 220);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.id, autoPlayAudio]);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  const recordOutcome = (submittedRaw: string) => {
    if (!currentItem) return;
    const isMatch = isSpellingAnswerMatch(submittedRaw, currentItem.word);

    recordSm2Review({
      id: currentItem.id,
      kind: 'spelling',
      label: currentItem.word,
      hint: currentItem.banglaMeaning,
      isCorrect: isMatch,
      hard: isMatch && hintLevel >= 2,
    });

    setSessionStats((prev) => ({
      correct: prev.correct + (isMatch ? 1 : 0),
      attempts: prev.attempts + 1,
    }));

    if (isMatch) {
      const nextStreak = sessionStreak + 1;
      setSessionStreak(nextStreak);
      setFeedback('correct');
      setMissedIds((prev) => prev.filter((id) => id !== currentItem.id));
      if (!masteredSet.has(currentItem.id)) {
        onMarkMastered(currentItem.id);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bandsprint_spelling_progress_saved'));
      }
      soundManager.playSuccess();
      triggerBarnabyPerformanceReaction({
        lab: 'Daily Sprint Spelling',
        outcome: nextStreak >= 3 ? 'streak' : 'correct',
        streakCount: nextStreak,
        detailText:
          nextStreak >= 3
            ? `${nextStreak}x spelling streak! "${currentItem.word}" locked in.`
            : `Clean spelling of "${currentItem.word}"!`,
      });
    } else {
      const brokenStreak = sessionStreak;
      setSessionStreak(0);
      setFeedback('wrong');
      setMissedIds((prev) => (prev.includes(currentItem.id) ? prev : [...prev, currentItem.id]));
      setRetryQueueIds((prev) =>
        prev.includes(currentItem.id) ? prev : [...prev, currentItem.id]
      );
      soundManager.playBeep(340, 0.09);
      triggerBarnabyPerformanceReaction({
        lab: 'Daily Sprint Spelling',
        outcome: 'wrong',
        brokenStreak,
        detailText: `Check the letter diff for "${currentItem.word}" — queued for smart retry!`,
      });
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!currentItem) return;
    if (feedback !== 'idle') {
      handleNextSmart();
      return;
    }

    if (drillMode === 'dictation') {
      if (!inputVal.trim()) return;
      recordOutcome(inputVal);
    } else if (drillMode === 'scramble') {
      if (assembledScramble.length === 0) return;
      recordOutcome(assembledScramble);
    } else if (drillMode === 'cloze') {
      if (!assembledCloze.trim()) return;
      recordOutcome(assembledCloze);
    } else if (drillMode === 'trap' && selectedChoice) {
      recordOutcome(selectedChoice);
    }
  };

  const handleAdvanceHint = () => {
    audioManager.playUiClick('soft');
    setHintLevel((prev) => {
      const next = Math.min(3, prev + 1) as 0 | 1 | 2 | 3;
      if (next === 3 && currentItem) {
        handleSpellOut();
      }
      return next;
    });
  };

  const handleSaveToVocab = () => {
    if (!currentItem) return;
    const res = captureWordToVocabDeck({
      word: currentItem.word,
      meaningEn: currentItem.trapNote,
      meaningBn: currentItem.banglaMeaning,
      exampleSentence: `IELTS ${currentItem.sectionContext} focus: Watch the spelling of "${currentItem.word}".`,
      source: 'spelling',
      phonetic: currentItem.phonetic,
      alsoLogMistake: feedback === 'wrong',
    });
    setSavedVocabIds((prev) => ({ ...prev, [currentItem.id]: true }));
    soundManager.playSuccess();
    onShowToast?.(
      res.added
        ? `Saved "${currentItem.word}" to your bilingual Vocab Deck!`
        : `"${currentItem.word}" is already in your Vocab Deck.`
    );
  };

  const submittedValueForDiff =
    drillMode === 'dictation'
      ? inputVal
      : drillMode === 'scramble'
      ? assembledScramble
      : drillMode === 'cloze'
      ? assembledCloze
      : selectedChoice || '';

  const diffTokens = useMemo(() => {
    if (feedback !== 'wrong' || !currentItem || !submittedValueForDiff.trim()) return [];
    return computeSpellingCharDiff(submittedValueForDiff, currentItem.word);
  }, [feedback, currentItem, submittedValueForDiff]);

  const diffSummary = useMemo(() => summarizeSpellingDiff(diffTokens), [diffTokens]);

  // Global keyboard shortcuts inside the active drill
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!currentItem) return;
      const target = ev.target as HTMLElement | null;
      const isTextInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (feedback !== 'idle' && ev.key === 'Enter' && !isTextInput) {
        ev.preventDefault();
        handleNextSmart();
        return;
      }
      if (ev.altKey && ev.key.toLowerCase() === 'p') {
        ev.preventDefault();
        playWordAudio(slowAudio);
        return;
      }
      if (ev.altKey && ev.key.toLowerCase() === 'h' && feedback === 'idle') {
        ev.preventDefault();
        handleAdvanceHint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.id, feedback, slowAudio, retryQueueIds.length]);

  const dueCountInCurrentList = useMemo(
    () => items.filter((item) => dueSm2IdSet.has(item.id)).length,
    [items, dueSm2IdSet]
  );

  const bankFilteredItems = useMemo(() => {
    return items.filter((item) => {
      const done = masteredSet.has(item.id);
      const retry = missedSet.has(item.id);
      const due = dueSm2IdSet.has(item.id);
      if (bankFilter === 'due') return due;
      if (bankFilter === 'pending') return !done;
      if (bankFilter === 'mastered') return done;
      if (bankFilter === 'retry') return retry;
      return true;
    });
  }, [items, bankFilter, masteredSet, missedSet, dueSm2IdSet]);

  const accuracyPct =
    sessionStats.attempts > 0
      ? Math.round((sessionStats.correct / sessionStats.attempts) * 100)
      : 0;

  if (!currentItem) {
    return (
      <div className="p-8 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-center text-sm text-[#566664] dark:text-slate-400">
        No spelling targets available for this filter.
      </div>
    );
  }

  const targetLetters = Array.from(currentItem.word.replace(/\s+/g, ''));
  const userChars = Array.from(inputVal.replace(/\s+/g, ''));
  const firstAndLastHint = currentItem.word
    .split(/\s+/)
    .map((seg) =>
      seg.length <= 2
        ? `${seg[0]}_`
        : `${seg[0]}${' _'.repeat(seg.length - 2)} ${seg[seg.length - 1]}`
    )
    .join('   ');

  return (
    <div data-testid="sprint-panel-spelling" className="space-y-5">
      {/* Top Toolbar: Source Deck Switcher + Topic Filter + Session Metrics */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA] dark:border-[#1F8A70]/25">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-1 border border-[#D3DDDA] dark:border-[#1F8A70]/25">
            <button
              type="button"
              onClick={() => {
                audioManager.playUiClick('toggle');
                resetTurn();
                setCurrentIdx(0);
                onSourceModeChange('daily');
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                sourceMode === 'daily'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
              }`}
            >
              Daily Targets ({dailyCount})
            </button>
            <button
              type="button"
              onClick={() => {
                audioManager.playUiClick('toggle');
                resetTurn();
                setCurrentIdx(0);
                onSourceModeChange('listening1200');
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                sourceMode === 'listening1200'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
              }`}
            >
              Listening Words ({listening1200Count.toLocaleString()})
            </button>
          </div>

          {sourceMode === 'listening1200' && (
            <select
              value={listening1200Category}
              onChange={(e) => {
                resetTurn();
                setCurrentIdx(0);
                onListening1200CategoryChange(e.target.value);
              }}
              aria-label="Filter IELTS Listening category"
              className="min-h-[44px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] cursor-pointer"
            >
              <option value="All">All 37 Listening Topics</option>
              {listening1200Categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Clean Unboxed Telemetry (Zero-Pill Rule) */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-[#566664] dark:text-slate-300 font-mono tabular-nums">
          <StreakCounterBadge
            streakDays={sessionStreak}
            variant="inline"
            unit="streak"
            enableConfetti={false}
            testId="daily-spelling-streak"
          />
          <span aria-hidden="true" className="text-[#D3DDDA] dark:text-slate-700">·</span>
          <span>
            Mastered <strong className="text-[#0E1F1E] dark:text-white">{masteredInCurrentList}/{items.length}</strong>
          </span>
          {sessionStats.attempts > 0 && (
            <>
              <span aria-hidden="true" className="text-[#D3DDDA] dark:text-slate-700">·</span>
              <span>
                Accuracy <strong className="text-[#0F4C45] dark:text-[#6EE7B7]">{accuracyPct}%</strong>
              </span>
            </>
          )}
          {retryQueueIds.length > 0 && (
            <>
              <span aria-hidden="true" className="text-[#D3DDDA] dark:text-slate-700">·</span>
              <span className="text-amber-700 dark:text-[#F4A62A] font-semibold">
                {retryQueueIds.length} queued retry
              </span>
            </>
          )}
        </div>
      </div>

      {/* Main Interactive Smart Trainer Stage (Single-Elevation Card) */}
      <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-7 space-y-6">
        {/* Progress Bar + Mode Switcher + Navigation */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#566664] dark:text-slate-400 font-mono tabular-nums">
              <span className="font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
                Word {safeIdx + 1} of {items.length}
              </span>
              <span aria-hidden="true">·</span>
              <span>{currentItem.sectionContext}</span>
              <span aria-hidden="true">·</span>
              <span>{targetLetters.length} letters</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => goToIndex(safeIdx - 1)}
                aria-label="Previous word"
                className="w-9 h-9 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] flex items-center justify-center text-[#0E1F1E] dark:text-[#EEF3F1] cursor-pointer transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const r = Math.floor(Math.random() * items.length);
                  goToIndex(r === safeIdx ? safeIdx + 1 : r);
                }}
                aria-label="Shuffle to random word"
                title="Random word"
                className="w-9 h-9 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] cursor-pointer transition"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleNextSmart}
                aria-label="Next word"
                className="w-9 h-9 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] flex items-center justify-center text-[#0E1F1E] dark:text-[#EEF3F1] cursor-pointer transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="h-1.5 w-full rounded-full bg-[#EEF3F1] dark:bg-[#0B1514] overflow-hidden">
            <div
              className="h-full bg-[#0F4C45] dark:bg-[#4DB6A4] transition-all duration-300"
              style={{ width: `${masteryPct}%` }}
            />
          </div>

          {/* 4 Smart Mode Tabs */}
          <div
            role="tablist"
            aria-label="Smart spelling drill modes"
            className="flex items-center gap-1 p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 overflow-x-auto max-w-full snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {(
              [
                { id: 'dictation', label: 'Audio Dictation', icon: Volume2 },
                { id: 'scramble', label: 'Scramble Tiles', icon: LayoutGrid },
                { id: 'trap', label: 'Trap Spotter', icon: Zap },
                { id: 'cloze', label: 'Missing Letters', icon: Keyboard },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active = drillMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`daily-spelling-mode-${m.id}`}
                  onClick={() => {
                    audioManager.playUiClick('toggle');
                    resetTurn();
                    setDrillMode(m.id);
                    if (m.id === 'scramble') setScrambleSeed((s) => s + 1);
                  }}
                  className={`flex-1 min-w-[125px] min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                    active
                      ? 'bg-white dark:bg-[#11201E] text-[#0F4C45] dark:text-[#6EE7B7] shadow-xs border border-[#D3DDDA]/80 dark:border-[#1F8A70]/40'
                      : 'text-[#566664] dark:text-slate-400 hover:text-[#0E1F1E] dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Prompt Center Stage: Bangla Meaning + Phonetic + Audio Controls (NO ANSWER LEAK!) */}
        <div className="flex flex-col items-center text-center space-y-4 py-2">
          <div className="space-y-1.5 max-w-xl">
            <div className="text-xs font-medium text-[#566664] dark:text-slate-400">
              Spell the English word from audio and meaning
            </div>
            <h3 lang="bn" className="text-xl sm:text-2xl font-bold text-[#0E1F1E] dark:text-white tracking-tight">
              {currentItem.banglaMeaning}
            </h3>
            {/* IPA stays hidden until the answer is checked — showing it
                (or a fabricated /word/ fallback) under the clue spoils
                the spelling before typing. */}
            {feedback !== 'idle' &&
              currentItem.phonetic &&
              currentItem.phonetic.replace(/\//g, '').toLowerCase() !==
                currentItem.word.toLowerCase() && (
                <div className="text-xs font-mono text-[#566664] dark:text-slate-400">
                  {currentItem.phonetic}
                </div>
              )}
          </div>

          {/* Primary Audio Action Cluster */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              data-testid="daily-spelling-play-btn"
              onClick={() => playWordAudio(slowAudio)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              {isSpeaking ? (
                <>
                  <VolumeX className="w-4 h-4 text-[#F4A62A]" />
                  <span>Playing...</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4 text-[#F4A62A]" />
                  <span>Listen ({slowAudio ? '0.72x' : '1.0x'})</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSpellOut}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                isSpellingOut
                  ? 'bg-[#F4A62A] border-[#F4A62A] text-[#0E1F1E]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-slate-200 hover:border-[#0F4C45]'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
              <span>{isSpellingOut ? 'Stop Letters' : 'Spell Out'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSlowAudio((s) => !s)}
              className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-xs font-mono font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                slowAudio
                  ? 'bg-[#F4A62A]/15 border-[#F4A62A] text-[#8F5B0E] dark:text-[#F4A62A]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#566664] dark:text-slate-300'
              }`}
            >
              {slowAudio ? 'Slow On' : 'Normal Speed'}
            </button>

            <button
              type="button"
              onClick={() => setAutoPlayAudio((a) => !a)}
              className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                autoPlayAudio
                  ? 'bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 border-[#0F4C45] text-[#0F4C45] dark:text-[#6EE7B7]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#566664] dark:text-slate-300'
              }`}
            >
              {autoPlayAudio ? 'Auto-Play: On' : 'Auto-Play: Off'}
            </button>
          </div>

          {/* Progressive Hint Ladder Output (Hidden until requested) */}
          {hintLevel >= 1 && feedback === 'idle' && (
            <div className="max-w-lg w-full px-4 py-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-1.5 text-left text-xs">
              <div className="font-mono font-semibold text-[#0F4C45] dark:text-[#F4A62A] tracking-wide">
                Clue 1: {firstAndLastHint}
              </div>
              {hintLevel >= 2 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[#0E1F1E] dark:text-slate-200">
                  <span>Clue 2: {currentItem.trapNote}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onSpeakBangla(
                        `${currentItem.banglaMeaning}। ${currentItem.trapNote}`,
                        `Watch the tricky letters carefully.`
                      )
                    }
                    className="px-2 py-1 rounded-md bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#6EE7B7] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Volume2 className="w-3 h-3" />
                    <span lang="bn">বাংলা টিপ</span>
                  </button>
                </div>
              )}
              {hintLevel >= 3 && (
                <div className="text-[#566664] dark:text-slate-400">
                  Clue 3: Slow letter-by-letter audio enabled.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Mode-Specific Interactive Input Zone */}
        <form onSubmit={handleSubmit} className="max-w-xl mx-auto space-y-4">
          {drillMode === 'dictation' && (
            <div className="space-y-3">
              {/* Visual Letter Slots (mirrors typing without spoiling letters) */}
              <div
                aria-hidden="true"
                className="flex flex-wrap items-center justify-center gap-1.5"
              >
                {targetLetters.map((_, idx) => {
                  const typedChar = userChars[idx];
                  const isActiveSlot = idx === userChars.length && feedback === 'idle';
                  return (
                    <span
                      key={idx}
                      className={`w-7 h-9 sm:w-8 sm:h-10 rounded-lg border flex items-center justify-center font-mono text-sm sm:text-base font-bold transition ${
                        typedChar
                          ? 'bg-[#0F4C45]/8 dark:bg-[#1F8A70]/20 border-[#0F4C45] dark:border-[#4DB6A4] text-[#0E1F1E] dark:text-white'
                          : isActiveSlot
                          ? 'bg-[#F4A62A]/12 border-[#F4A62A] text-transparent'
                          : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25 text-transparent'
                      }`}
                    >
                      {typedChar || '·'}
                    </span>
                  );
                })}
              </div>

              <input
                ref={inputRef}
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={feedback !== 'idle'}
                value={inputVal}
                onChange={(e) => {
                  setInputVal(e.target.value);
                  if (feedback !== 'idle') setFeedback('idle');
                }}
                placeholder="Type the exact British spelling..."
                aria-label="Type the exact British spelling"
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border-2 border-[#D3DDDA] dark:border-[#1F8A70]/35 focus:border-[#0F4C45] dark:focus:border-[#F4A62A] text-center font-mono text-lg font-bold text-[#0E1F1E] dark:text-white placeholder:text-[#566664]/70 placeholder:font-sans placeholder:font-normal placeholder:text-sm focus:outline-none transition disabled:opacity-70"
              />
            </div>
          )}

          {drillMode === 'scramble' && (
            <div className="space-y-4">
              {/* Answer Slot Display */}
              <div className="min-h-[54px] px-4 py-2.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border-2 border-dashed border-[#D3DDDA] dark:border-[#1F8A70]/35 flex flex-wrap items-center justify-center gap-1.5">
                {pickedTileIds.length === 0 ? (
                  <span className="text-xs text-[#566664] dark:text-slate-400">
                    Tap letters in order to build the word
                  </span>
                ) : (
                  pickedTileIds.map((id) => {
                    const tile = scrambleTiles.find((t) => t.id === id);
                    if (!tile) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        disabled={feedback !== 'idle'}
                        onClick={() =>
                          setPickedTileIds((prev) => prev.filter((itemId) => itemId !== id))
                        }
                        className="w-9 h-10 rounded-lg bg-[#0F4C45] text-white font-mono text-base font-bold cursor-pointer transition hover:brightness-110 disabled:opacity-70"
                      >
                        {tile.char}
                      </button>
                    );
                  })
                )}
              </div>

              {/* Available Shuffled Letter Bank */}
              <div className="flex flex-wrap items-center justify-center gap-2">
                {scrambleTiles.map((tile) => {
                  const used = pickedTileIds.includes(tile.id);
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      disabled={used || feedback !== 'idle'}
                      onClick={() => {
                        audioManager.playUiClick('soft');
                        setPickedTileIds((prev) => [...prev, tile.id]);
                      }}
                      className={`w-10 h-11 rounded-xl border font-mono text-base font-bold transition cursor-pointer ${
                        used
                          ? 'bg-[#EEF3F1] dark:bg-[#0B1514] border-transparent text-transparent pointer-events-none'
                          : 'bg-white dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/35 hover:border-[#0F4C45] text-[#0E1F1E] dark:text-white shadow-2xs active:scale-95'
                      }`}
                    >
                      {tile.char}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={pickedTileIds.length === 0 || feedback !== 'idle'}
                  onClick={() => setPickedTileIds((prev) => prev.slice(0, -1))}
                  className="min-h-[44px] px-3 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#566664] dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Delete className="w-3.5 h-3.5" />
                  <span>Backspace</span>
                </button>
                <button
                  type="button"
                  disabled={feedback !== 'idle'}
                  onClick={() => {
                    setPickedTileIds([]);
                    setScrambleSeed((s) => s + 1);
                  }}
                  className="min-h-[44px] px-3 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#566664] dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reshuffle</span>
                </button>
              </div>
            </div>
          )}

          {drillMode === 'trap' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {trapChoices.map((choice) => {
                const isSelected = selectedChoice === choice;
                const isExact = choice.toLowerCase() === currentItem.word.toLowerCase();
                let btnClass =
                  'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-white hover:border-[#0F4C45]';
                if (feedback !== 'idle') {
                  if (isExact) {
                    btnClass =
                      'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                  } else if (isSelected) {
                    btnClass =
                      'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200 line-through';
                  } else {
                    btnClass =
                      'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA]/60 dark:border-[#1F8A70]/20 text-[#566664] dark:text-slate-500 opacity-65';
                  }
                } else if (isSelected) {
                  btnClass = 'bg-[#0F4C45] border-[#0F4C45] text-white';
                }

                return (
                  <button
                    key={choice}
                    type="button"
                    disabled={feedback !== 'idle'}
                    onClick={() => {
                      setSelectedChoice(choice);
                      recordOutcome(choice);
                    }}
                    className={`min-h-[52px] px-4 py-3 rounded-xl border-2 font-mono text-base font-bold transition cursor-pointer ${btnClass}`}
                  >
                    {choice}
                  </button>
                );
              })}
            </div>
          )}

          {drillMode === 'cloze' && (
            <div className="space-y-2 text-center">
              <div className="text-xs text-[#566664] dark:text-slate-400">
                Fill in the highlighted trap letters only
              </div>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {clozeSlots.map((slot) =>
                  slot.isBlank ? (
                    <input
                      key={slot.index}
                      type="text"
                      maxLength={1}
                      disabled={feedback !== 'idle'}
                      value={clozeValues[slot.index] || ''}
                      onChange={(e) => {
                        const val = e.target.value.slice(-1);
                        setClozeValues((prev) => ({ ...prev, [slot.index]: val }));
                        if (val) {
                          const nextInput = e.currentTarget
                            .parentElement?.querySelector<HTMLInputElement>(
                              `input[data-slot="${slot.index + 1}"], input[data-blank-after="${slot.index}"]`
                            );
                          if (nextInput) {
                            nextInput.focus();
                          } else {
                            // Jump to next available blank input
                            const allInputs = Array.from(
                              e.currentTarget.parentElement?.querySelectorAll('input') || []
                            );
                            const myPos = allInputs.indexOf(e.currentTarget);
                            if (myPos >= 0 && myPos + 1 < allInputs.length) {
                              allInputs[myPos + 1].focus();
                            }
                          }
                        }
                      }}
                      data-slot={slot.index}
                      aria-label={`Missing letter ${slot.index + 1}`}
                      className="w-9 h-11 rounded-lg bg-[#F4A62A]/10 dark:bg-[#F4A62A]/15 border-2 border-[#F4A62A] text-center font-mono text-lg font-bold text-[#0E1F1E] dark:text-white focus:outline-none focus:border-[#0F4C45]"
                    />
                  ) : (
                    <span
                      key={slot.index}
                      className="w-7 h-11 flex items-center justify-center font-mono text-lg font-bold text-[#0E1F1E] dark:text-white"
                    >
                      {slot.target}
                    </span>
                  )
                )}
              </div>
            </div>
          )}

          {/* Action Row */}
          {feedback === 'idle' ? (
            <div className="flex flex-wrap items-center gap-2">
              {drillMode !== 'trap' && (
                <button
                  type="submit"
                  data-testid="daily-spelling-check-btn"
                  disabled={
                    (drillMode === 'dictation' && !inputVal.trim()) ||
                    (drillMode === 'scramble' && assembledScramble.length === 0) ||
                    (drillMode === 'cloze' &&
                      clozeSlots.some((s) => s.isBlank && !(clozeValues[s.index] || '').trim()))
                  }
                  className="flex-1 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-bold whitespace-nowrap cursor-pointer disabled:opacity-45 transition"
                >
                  Check Spelling
                </button>
              )}

              <button
                type="button"
                onClick={handleAdvanceHint}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] text-[#0E1F1E] dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
              >
                <Lightbulb className="w-3.5 h-3.5 text-[#F4A62A]" />
                <span>
                  {hintLevel === 0
                    ? 'Hint (1/3)'
                    : hintLevel === 1
                    ? 'More Hint (2/3)'
                    : hintLevel === 2
                    ? 'Spell Out (3/3)'
                    : 'Replay Letters'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFeedback('wrong');
                  setSessionStreak(0);
                  setMissedIds((prev) =>
                    prev.includes(currentItem.id) ? prev : [...prev, currentItem.id]
                  );
                }}
                className="min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#566664] dark:text-slate-300 hover:border-[#0F4C45] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Reveal</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="daily-spelling-next-btn"
              onClick={handleNextSmart}
              className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <span>{retryQueueIds.length > 0 ? 'Continue (Smart Retry Ready)' : 'Next Word'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </form>

        {/* Rich Post-Answer Feedback & Levenshtein Character Diff */}
        {feedback !== 'idle' && (
          <div
            data-testid="daily-spelling-feedback"
            className={`p-4 sm:p-5 rounded-xl border space-y-3 ${
              feedback === 'correct'
                ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/60'
                : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/60'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {feedback === 'correct' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-5 h-5 text-amber-700 dark:text-[#F4A62A] shrink-0" />
                )}
                <div>
                  <div className="text-xs font-semibold text-[#566664] dark:text-slate-400">
                    {feedback === 'correct' ? 'Exact match — marked mastered' : 'Exact British spelling'}
                  </div>
                  <div className="font-mono text-xl font-bold text-[#0F4C45] dark:text-emerald-300">
                    {currentItem.word}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveToVocab}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                  savedVocabIds[currentItem.id]
                    ? 'bg-emerald-100 dark:bg-emerald-950/50 border-emerald-300 text-emerald-800 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7]'
                }`}
              >
                {savedVocabIds[currentItem.id] ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Saved to Deck</span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5 text-[#F4A62A]" />
                    <span>Save to Vocab Deck</span>
                  </>
                )}
              </button>
            </div>

            {feedback === 'wrong' && diffTokens.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-amber-200/70 dark:border-amber-800/40">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#566664] dark:text-slate-300 tabular-nums">
                  <span className="font-bold text-amber-900 dark:text-[#F4A62A]">
                    Letter-by-letter mismatch
                  </span>
                  <span>
                    {diffSummary.missing > 0 && `${diffSummary.missing} missing · `}
                    {diffSummary.extra > 0 && `${diffSummary.extra} extra · `}
                    {diffSummary.wrong > 0 && `${diffSummary.wrong} wrong`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1 font-mono text-sm font-bold">
                  {diffTokens.map((tok, i) => (
                    <span
                      key={i}
                      className={`inline-flex flex-col items-center justify-center min-w-[26px] px-1.5 py-1 rounded-md border ${
                        tok.kind === 'match'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                          : tok.kind === 'missing'
                          ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 dark:border-amber-600 text-amber-900 dark:text-[#F4A62A] border-dashed'
                          : tok.kind === 'extra'
                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 line-through'
                          : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-300'
                      }`}
                    >
                      <span>{tok.char}</span>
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

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#0E1F1E] dark:text-slate-200 pt-2 border-t border-[#D3DDDA]/60 dark:border-[#1F8A70]/25">
              <span>Trap Tip: {currentItem.trapNote}</span>
              <button
                type="button"
                onClick={() =>
                  onSpeakBangla(
                    `${currentItem.banglaMeaning}। ${currentItem.trapNote}`,
                    `Correct spelling: ${currentItem.word}.`
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#6EE7B7] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Volume2 className="w-3 h-3" />
                <span lang="bn">বাংলা টিপ</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Unspoiled Smart Word Bank */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(
              [
                { id: 'all', label: `All (${items.length})` },
                { id: 'due', label: `Spelling due in this list (${dueCountInCurrentList})` },
                { id: 'pending', label: `Pending (${items.length - masteredInCurrentList})` },
                { id: 'mastered', label: `Mastered (${masteredInCurrentList})` },
                { id: 'retry', label: `Needs Retry (${missedIds.length})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setBankFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition tabular-nums ${
                  bankFilter === f.id
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="toggle-bank-spoiler-btn"
            onClick={() => setBankViewMode((m) => (m === 'masked' ? 'study' : 'masked'))}
            className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition self-start sm:self-auto"
          >
            {bankViewMode === 'masked' ? (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>Show Spellings (Study Mode)</span>
              </>
            ) : (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>Mask Spellings (Quiz Mode)</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
          {bankFilteredItems.slice(0, 120).map((item) => {
            const isDone = masteredSet.has(item.id);
            const isActive = item.id === currentItem.id;
            const needsRetry = missedSet.has(item.id);
            const itemIdx = items.findIndex((x) => x.id === item.id);
            const showPlainWord = bankViewMode === 'study' || isDone;

            return (
              <div
                key={item.id}
                onClick={() => {
                  audioManager.playUiClick('soft');
                  goToIndex(itemIdx >= 0 ? itemIdx : 0);
                }}
                className={`p-3.5 rounded-xl border transition cursor-pointer flex items-start justify-between gap-2.5 ${
                  isActive
                    ? 'bg-[#0F4C45]/6 dark:bg-[#1F8A70]/15 border-[#0F4C45] dark:border-[#4DB6A4]'
                    : isDone
                    ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-600/30'
                    : needsRetry
                    ? 'bg-amber-50/50 dark:bg-amber-950/15 border-amber-400/50'
                    : 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-mono">
                    <span className="text-[#566664] dark:text-slate-400 tabular-nums">
                      #{itemIdx + 1}
                    </span>
                    <span className="text-[#566664] dark:text-slate-400">·</span>
                    <span className="text-[#0F4C45] dark:text-[#6EE7B7]">
                      {item.sectionContext}
                    </span>
                    {needsRetry && !isDone && (
                      <>
                        <span className="text-[#566664]">·</span>
                        <span className="text-amber-700 dark:text-[#F4A62A] font-semibold">
                          Retry
                        </span>
                      </>
                    )}
                  </div>
                  <div className="font-mono text-sm font-bold text-[#0E1F1E] dark:text-white tracking-wide">
                    {showPlainWord ? item.word : maskWordPreview(item.word)}
                  </div>
                  <div lang="bn" className="text-xs font-medium text-[#566664] dark:text-slate-300 truncate">
                    {item.banglaMeaning}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={isDone ? `Unmark ${item.word}` : `Mark mastered`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleMastered(item.id);
                  }}
                  className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition cursor-pointer ${
                    isDone
                      ? 'bg-[#0F4C45] text-white'
                      : 'border border-[#D3DDDA] dark:border-[#1F8A70]/40 text-transparent hover:border-[#0F4C45]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
