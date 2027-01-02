import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  Keyboard,
  Lightbulb,
  ListChecks,
  Shuffle,
  Volume2,
  XCircle,
} from 'lucide-react';
import { recordSm2Review, type Sm2ItemKind } from '../../utils/sm2Scheduler';
import { captureWordToVocabDeck } from '../../utils/vocabAutoCapture';
import { soundManager } from '../../utils/audioEffects';
import { audioManager } from '../../services/AudioManager';
import { StreakCounterBadge } from '../common/StreakCounterBadge';
import { triggerBarnabyPerformanceReaction } from '../../utils/barnabyStateEngine';

export type DailyCardQuizMode = 'recall' | 'choice' | 'cloze';

export interface UnifiedDailyCardItem {
  id: string;
  term: string;
  phonetic?: string;
  metaLabel: string;
  banglaMeaning: string;
  definition: string;
  tip?: string;
  synonyms?: string[];
  exampleSentence: string;
  kind: Extract<Sm2ItemKind, 'vocab' | 'idiom' | 'phrase' | 'synonym'>;
}

interface SmartDailyCardTrainerProps {
  items: UnifiedDailyCardItem[];
  kind: Extract<Sm2ItemKind, 'vocab' | 'idiom' | 'phrase' | 'synonym'>;
  headingLabel: string;
  emptyLabel: string;
  masteredIds: string[];
  onToggleMastered: (id: string) => void;
  onMarkMastered: (id: string) => void;
  onSpeakEnglish: (text: string) => void;
  onSpeakBangla: (bnText: string, enFallback: string) => void;
  onShowToast?: (msg: string) => void;
  testId?: string;
}

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normalizeAnswer(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildClozeSentence(sentence: string, term: string): { text: string; matched: boolean } {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\b`, 'i');
  if (re.test(sentence)) {
    return { text: sentence.replace(re, '__________'), matched: true };
  }
  // Fallback for multi-word phrases or inflected forms (match leading core word)
  const core = term
    .split(/\s+/)
    .find((w) => w.length >= 4);
  if (core) {
    const coreEscaped = core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const coreRe = new RegExp(`\\b${coreEscaped}[a-z]*\\b`, 'i');
    if (coreRe.test(sentence)) {
      return { text: sentence.replace(coreRe, '__________'), matched: true };
    }
  }
  return { text: sentence, matched: false };
}

function buildChoiceOptions(
  target: UnifiedDailyCardItem,
  pool: UnifiedDailyCardItem[]
): Array<{ id: string; label: string; subLabel: string; isCorrect: boolean }> {
  const distractors = pool
    .filter((item) => item.id !== target.id && item.banglaMeaning !== target.banglaMeaning)
    .sort((a, b) => deterministicHash(target.id + a.id) - deterministicHash(target.id + b.id))
    .slice(0, 3);

  const combined = [
    { id: target.id, label: target.banglaMeaning, subLabel: target.definition, isCorrect: true },
    ...distractors.map((d) => ({
      id: d.id,
      label: d.banglaMeaning,
      subLabel: d.definition,
      isCorrect: false,
    })),
  ];

  return combined.sort((a, b) => deterministicHash('opt:' + target.id + a.id) - deterministicHash('opt:' + target.id + b.id));
}

function maskTermPreview(term: string): string {
  const parts = term.trim().split(/\s+/);
  return parts
    .map((word) => {
      if (word.length <= 2) return word[0] + '_';
      return `${word[0]}${'•'.repeat(Math.min(6, Math.max(2, word.length - 2)))}${word[word.length - 1]}`;
    })
    .join(' ');
}

export const SmartDailyCardTrainer: React.FC<SmartDailyCardTrainerProps> = ({
  items,
  kind,
  headingLabel,
  emptyLabel,
  masteredIds,
  onToggleMastered,
  onMarkMastered,
  onSpeakEnglish,
  onSpeakBangla,
  onShowToast,
  testId,
}) => {
  const [quizMode, setQuizMode] = useState<DailyCardQuizMode>('choice');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [inputVal, setInputVal] = useState('');
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [showHint, setShowHint] = useState(false);
  const [sessionStreak, setSessionStreak] = useState(0);
  const [sessionStats, setSessionStats] = useState({ correct: 0, attempts: 0 });
  const [missedIds, setMissedIds] = useState<string[]>([]);
  const [retryQueueIds, setRetryQueueIds] = useState<string[]>([]);
  const [savedDeckIds, setSavedDeckIds] = useState<Record<string, boolean>>({});
  const [bankViewMode, setBankViewMode] = useState<'masked' | 'study'>('masked');
  const [bankFilter, setBankFilter] = useState<'all' | 'pending' | 'mastered' | 'retry'>('all');

  const inputRef = useRef<HTMLInputElement | null>(null);

  const safeIdx = items.length > 0 ? currentIdx % items.length : 0;
  const currentItem = items[safeIdx];

  const masteredSet = useMemo(() => new Set(masteredIds), [masteredIds]);
  const missedSet = useMemo(() => new Set(missedIds), [missedIds]);

  const masteredInList = useMemo(
    () => items.filter((it) => masteredSet.has(it.id)).length,
    [items, masteredSet]
  );

  const masteryPct = items.length > 0 ? Math.round((masteredInList / items.length) * 100) : 0;

  const choices = useMemo(
    () => (currentItem ? buildChoiceOptions(currentItem, items) : []),
    [currentItem, items]
  );

  const clozeData = useMemo(
    () =>
      currentItem
        ? buildClozeSentence(currentItem.exampleSentence, currentItem.term)
        : { text: '', matched: false },
    [currentItem]
  );

  const resetTurn = () => {
    setInputVal('');
    setSelectedChoiceId(null);
    setFeedback('idle');
    setShowHint(false);
  };

  const goToIndex = (nextIdx: number) => {
    if (items.length === 0) return;
    resetTurn();
    setCurrentIdx((nextIdx + items.length) % items.length);
    window.setTimeout(() => {
      if (quizMode === 'recall' || quizMode === 'cloze') {
        inputRef.current?.focus();
      }
    }, 40);
  };

  const handleNextSmart = () => {
    if (retryQueueIds.length > 0 && currentItem) {
      const [retryId, ...rest] = retryQueueIds;
      const found = items.findIndex((i) => i.id === retryId);
      setRetryQueueIds(rest);
      if (found >= 0 && retryId !== currentItem.id) {
        goToIndex(found);
        onShowToast?.(`Smart Retry: Revisiting a tricky ${headingLabel.toLowerCase()} item.`);
        return;
      }
    }
    goToIndex(safeIdx + 1);
  };

  const recordOutcome = (isMatch: boolean) => {
    if (!currentItem) return;

    recordSm2Review({
      id: currentItem.id,
      kind,
      label: currentItem.term,
      hint: currentItem.banglaMeaning,
      isCorrect: isMatch,
      hard: isMatch && showHint,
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
      soundManager.playSuccess();
      triggerBarnabyPerformanceReaction({
        lab: `Daily Sprint ${headingLabel}`,
        outcome: nextStreak >= 3 ? 'streak' : 'correct',
        streakCount: nextStreak,
        detailText: `Locked in "${currentItem.term}" for spaced review!`,
      });
    } else {
      const brokenStreak = sessionStreak;
      setSessionStreak(0);
      setFeedback('wrong');
      setMissedIds((prev) => (prev.includes(currentItem.id) ? prev : [...prev, currentItem.id]));
      setRetryQueueIds((prev) =>
        prev.includes(currentItem.id) ? prev : [...prev, currentItem.id]
      );
      soundManager.playBeep(340, 0.08);
      triggerBarnabyPerformanceReaction({
        lab: `Daily Sprint ${headingLabel}`,
        outcome: 'wrong',
        brokenStreak,
        detailText: `Queued "${currentItem.term}" for smart retry.`,
      });
    }
  };

  const handleSubmitTyped = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!currentItem) return;
    if (feedback !== 'idle') {
      handleNextSmart();
      return;
    }
    const cleanInput = normalizeAnswer(inputVal);
    if (!cleanInput) return;
    const cleanTarget = normalizeAnswer(currentItem.term);
    const isMatch =
      cleanInput === cleanTarget ||
      (kind !== 'vocab' &&
        cleanInput.length >= Math.max(4, Math.floor(cleanTarget.length * 0.72)) &&
        cleanTarget.includes(cleanInput));
    recordOutcome(isMatch);
  };

  const handleSaveToDeck = () => {
    if (!currentItem) return;
    const res = captureWordToVocabDeck({
      word: currentItem.term,
      meaningEn: currentItem.definition,
      meaningBn: currentItem.banglaMeaning,
      exampleSentence: currentItem.exampleSentence,
      source: 'reading',
      phonetic: currentItem.phonetic,
      alsoLogMistake: feedback === 'wrong',
    });
    setSavedDeckIds((prev) => ({ ...prev, [currentItem.id]: true }));
    soundManager.playSuccess();
    onShowToast?.(
      res.added
        ? `Saved "${currentItem.term}" to your bilingual Vocab Deck!`
        : `"${currentItem.term}" is already in your Vocab Deck.`
    );
  };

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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.id, feedback, retryQueueIds.length]);

  const bankFilteredItems = useMemo(() => {
    return items.filter((item) => {
      const done = masteredSet.has(item.id);
      const retry = missedSet.has(item.id);
      if (bankFilter === 'pending') return !done;
      if (bankFilter === 'mastered') return done;
      if (bankFilter === 'retry') return retry;
      return true;
    });
  }, [items, bankFilter, masteredSet, missedSet]);

  if (!currentItem) {
    return (
      <div
        data-testid={testId}
        className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-center text-xs text-[#566664] dark:text-slate-400"
      >
        {emptyLabel}
      </div>
    );
  }

  const accuracyPct =
    sessionStats.attempts > 0
      ? Math.round((sessionStats.correct / sessionStats.attempts) * 100)
      : 0;

  return (
    <div data-testid={testId} className="space-y-5">
      {/* Unboxed Session Progress Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA] dark:border-[#1F8A70]/25 text-xs text-[#566664] dark:text-slate-300 font-mono tabular-nums">
        <div className="flex items-center gap-2">
          <span className="font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
            {headingLabel} {safeIdx + 1}/{items.length}
          </span>
          <span aria-hidden="true">·</span>
          <span>{currentItem.metaLabel}</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <StreakCounterBadge
            streakDays={sessionStreak}
            variant="inline"
            unit="streak"
            enableConfetti={false}
          />
          <span aria-hidden="true" className="text-[#D3DDDA] dark:text-slate-700">·</span>
          <span>
            Mastered{' '}
            <strong className="text-[#0E1F1E] dark:text-white">
              {masteredInList}/{items.length}
            </strong>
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
                {retryQueueIds.length} retry queued
              </span>
            </>
          )}
        </div>
      </div>

      {/* Main Interactive Drill Stage (Single-Level Card) */}
      <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-4 sm:p-7 space-y-5">
        {/* Progress Bar + Quiz Mode Switcher + Nav */}
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label={`${headingLabel} interactive modes`}
              className="flex items-center gap-1 p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 overflow-x-auto max-w-full snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {(
                [
                  { id: 'choice', label: 'Meaning Match', icon: ListChecks },
                  { id: 'recall', label: 'Audio Recall', icon: Volume2 },
                  { id: 'cloze', label: 'Fill-in-Blank', icon: Keyboard },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = quizMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      audioManager.playUiClick('toggle');
                      resetTurn();
                      setQuizMode(m.id);
                    }}
                    className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                      active
                        ? 'bg-white dark:bg-[#11201E] text-[#0F4C45] dark:text-[#6EE7B7] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/40'
                        : 'text-[#566664] dark:text-slate-400 hover:text-[#0E1F1E] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => goToIndex(safeIdx - 1)}
                aria-label={`Previous ${headingLabel}`}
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
                aria-label={`Random ${headingLabel}`}
                className="w-9 h-9 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] cursor-pointer transition"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleNextSmart}
                aria-label={`Next ${headingLabel}`}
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
        </div>

        {/* Prompt Center (Zero Spoilers in Recall/Cloze) */}
        <div className="text-center space-y-3 py-2 max-w-2xl mx-auto">
          {quizMode === 'choice' ? (
            <>
              <div className="text-xs font-medium text-[#566664] dark:text-slate-400">
                Choose the accurate <span lang="bn">বাংলা</span> meaning for this IELTS expression
              </div>
              <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#0E1F1E] dark:text-white tracking-tight">
                {currentItem.term}
              </h3>
              {currentItem.phonetic && (
                <div className="text-xs font-mono text-[#566664] dark:text-slate-400">
                  {currentItem.phonetic}
                </div>
              )}
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onSpeakEnglish(currentItem.term)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
                >
                  <Volume2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                  <span>Hear UK</span>
                </button>
              </div>
            </>
          ) : quizMode === 'recall' ? (
            <>
              <div className="text-xs font-medium text-[#566664] dark:text-slate-400">
                Listen and read the <span lang="bn">বাংলা</span> meaning — recall and type the English term
              </div>
              <h3 lang="bn" className="text-xl sm:text-2xl font-bold text-[#0E1F1E] dark:text-white">
                {currentItem.banglaMeaning}
              </h3>
              <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-300 leading-relaxed">
                {currentItem.definition}
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onSpeakEnglish(currentItem.term)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
                >
                  <Volume2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                  <span>Listen Audio Clue</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSpeakBangla(currentItem.banglaMeaning, currentItem.definition)
                  }
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span lang="bn">বাংলা অডিও</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-xs font-medium text-[#566664] dark:text-slate-400">
                Complete the IELTS sentence with the missing {headingLabel.toLowerCase()}
              </div>
              <p className="text-base sm:text-lg font-medium text-[#0E1F1E] dark:text-white leading-relaxed px-2">
                “{clozeData.text}”
              </p>
              <div className="text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7]">
                <span lang="bn">বাংলা</span> clue: <span lang="bn">{currentItem.banglaMeaning}</span>
              </div>
            </>
          )}

          {showHint && feedback === 'idle' && (
            <div className="max-w-md mx-auto px-4 py-2.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs text-[#0E1F1E] dark:text-slate-200 space-y-1">
              <div className="font-mono font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                Pattern: {maskTermPreview(currentItem.term)}
              </div>
              {currentItem.synonyms && currentItem.synonyms.length > 0 && (
                <div>Synonyms: {currentItem.synonyms.slice(0, 3).join(' · ')}</div>
              )}
            </div>
          )}
        </div>

        {/* Mode-Specific Controls */}
        {quizMode === 'choice' ? (
          <div className="max-w-2xl mx-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {choices.map((opt) => {
              const isSelected = selectedChoiceId === opt.id;
              let btnClass =
                'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-white hover:border-[#0F4C45]';
              if (feedback !== 'idle') {
                if (opt.isCorrect) {
                  btnClass =
                    'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                } else if (isSelected) {
                  btnClass =
                    'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200';
                } else {
                  btnClass =
                    'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA]/60 dark:border-[#1F8A70]/15 text-[#566664] dark:text-slate-500 opacity-65';
                }
              }
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={feedback !== 'idle'}
                  onClick={() => {
                    setSelectedChoiceId(opt.id);
                    recordOutcome(opt.isCorrect);
                  }}
                  className={`min-h-[60px] p-3.5 rounded-xl border-2 text-left transition cursor-pointer space-y-0.5 ${btnClass}`}
                >
                  <div className="text-sm font-bold">{opt.label}</div>
                  <div className="text-[11px] opacity-80 line-clamp-1">{opt.subLabel}</div>
                </button>
              );
            })}
          </div>
        ) : (
          <form onSubmit={handleSubmitTyped} className="max-w-xl mx-auto space-y-3">
            <input
              ref={inputRef}
              type="text"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={feedback !== 'idle'}
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              placeholder={`Type the ${headingLabel.toLowerCase()}...`}
              aria-label={`Type the ${headingLabel.toLowerCase()}`}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border-2 border-[#D3DDDA] dark:border-[#1F8A70]/35 focus:border-[#0F4C45] dark:focus:border-[#F4A62A] text-center font-semibold text-base text-[#0E1F1E] dark:text-white focus:outline-none disabled:opacity-70"
            />
            {feedback === 'idle' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={!inputVal.trim()}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs sm:text-sm font-bold whitespace-nowrap cursor-pointer disabled:opacity-45 transition"
                >
                  Check Answer
                </button>
                <button
                  type="button"
                  onClick={() => setShowHint(true)}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0E1F1E] dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5 text-[#F4A62A]" />
                  <span>Hint</span>
                </button>
                <button
                  type="button"
                  onClick={() => recordOutcome(false)}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#566664] dark:text-slate-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>Reveal</span>
                </button>
              </div>
            )}
          </form>
        )}

        {/* Reveal / Next Controls & Rich Bilingual Breakdown */}
        {feedback !== 'idle' && (
          <div
            className={`max-w-2xl mx-auto p-4 sm:p-5 rounded-xl border space-y-3 ${
              feedback === 'correct'
                ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/60'
                : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/60'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {feedback === 'correct' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-5 h-5 text-amber-700 dark:text-[#F4A62A] shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="text-base font-bold text-[#0F4C45] dark:text-emerald-300">
                    {currentItem.term}
                  </div>
                  <div className="text-xs font-semibold text-[#0E1F1E] dark:text-slate-200">
                    <span lang="bn">বাংলা</span>: <span lang="bn">{currentItem.banglaMeaning}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveToDeck}
                className={`min-h-[44px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                  savedDeckIds[currentItem.id]
                    ? 'bg-emerald-100 dark:bg-emerald-950/50 border-emerald-300 text-emerald-800 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7]'
                }`}
              >
                {savedDeckIds[currentItem.id] ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5 text-[#F4A62A]" />
                    <span>Save to Deck</span>
                  </>
                )}
              </button>
            </div>

            <div className="text-xs text-[#384543] dark:text-slate-300 space-y-1.5">
              <p>{currentItem.definition}</p>
              {currentItem.synonyms && currentItem.synonyms.length > 0 && (
                <p>
                  <strong className="text-[#0E1F1E] dark:text-white">Band 8+ Equivalents:</strong>{' '}
                  {currentItem.synonyms.join(' · ')}
                </p>
              )}
              <p className="italic text-[#0E1F1E] dark:text-[#EEF3F1]">
                “{currentItem.exampleSentence}”
              </p>
              {currentItem.tip && (
                <p className="text-[#0F4C45] dark:text-[#6EE7B7] font-medium">{currentItem.tip}</p>
              )}
            </div>

            <button
              type="button"
              onClick={handleNextSmart}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <span>
                {retryQueueIds.length > 0
                  ? 'Continue (Smart Retry Queued)'
                  : `Next ${headingLabel}`}
              </span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>

      {/* Masked Quiz vs Study Bank */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(
              [
                { id: 'all', label: `All (${items.length})` },
                { id: 'pending', label: `Pending (${items.length - masteredInList})` },
                { id: 'mastered', label: `Mastered (${masteredInList})` },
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
            onClick={() => setBankViewMode((m) => (m === 'masked' ? 'study' : 'masked'))}
            className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            {bankViewMode === 'masked' ? (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>Show Terms (Study Mode)</span>
              </>
            ) : (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>Mask Terms (Quiz Mode)</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[360px] overflow-y-auto pr-1">
          {bankFilteredItems.map((item) => {
            const isDone = masteredSet.has(item.id);
            const isActive = item.id === currentItem.id;
            const needsRetry = missedSet.has(item.id);
            const itemIdx = items.findIndex((x) => x.id === item.id);
            const showPlain = bankViewMode === 'study' || isDone;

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
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-mono text-[#566664] dark:text-slate-400 tabular-nums">
                    <span>#{itemIdx + 1}</span>
                    <span>·</span>
                    <span className="text-[#0F4C45] dark:text-[#6EE7B7]">{item.metaLabel}</span>
                    {needsRetry && !isDone && (
                      <>
                        <span>·</span>
                        <span className="text-amber-700 dark:text-[#F4A62A] font-semibold">
                          Retry
                        </span>
                      </>
                    )}
                  </div>
                  <div className="font-semibold text-sm text-[#0E1F1E] dark:text-white truncate">
                    {showPlain ? item.term : maskTermPreview(item.term)}
                  </div>
                  <div lang="bn" className="text-xs text-[#566664] dark:text-slate-300 truncate">
                    {item.banglaMeaning}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label={isDone ? `Unmark ${item.term}` : 'Mark mastered'}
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
