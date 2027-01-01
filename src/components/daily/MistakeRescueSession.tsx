import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  XCircle
} from 'lucide-react';
import {
  buildMistakeRescueQueue,
  loadMistakeRescueState,
  MISTAKE_RESCUE_SYNCED_EVENT,
  MistakeRescueItem,
  MistakeRescueState,
  recordMistakeRescueAttempt,
  RescueSourceType
} from '../../utils/mistakeRescueQueue';
import { speakWithWebSpeech } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';

interface MistakeRescueSessionProps {
  onShowToast: (msg: string) => void;
  onNavigate?: (path: string) => void;
}

const SPRINT_SECONDS = 5 * 60;

export const MistakeRescueSession: React.FC<MistakeRescueSessionProps> = ({
  onShowToast,
  onNavigate
}) => {
  const [sourceFilter, setSourceFilter] = useState<'all' | RescueSourceType>('all');
  const [includeUpcoming, setIncludeUpcoming] = useState<boolean>(false);
  const [rescueState, setRescueState] = useState<MistakeRescueState>(() => loadMistakeRescueState());
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // 5-Minute Sprint Countdown Timer
  const [secondsLeft, setSecondsLeft] = useState<number>(SPRINT_SECONDS);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  // Active item interaction state
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [spellingDraft, setSpellingDraft] = useState<string>('');
  const [spellingVerdict, setSpellingVerdict] = useState<'idle' | 'correct' | 'wrong'>('idle');

  useEffect(() => {
    const sync = () => {
      setRescueState(loadMistakeRescueState());
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener(MISTAKE_RESCUE_SYNCED_EVENT, sync);
    window.addEventListener('vault_updated', sync);
    window.addEventListener('bandsprint_spelling_progress_saved', sync);
    window.addEventListener('bandsprint_spelling_progress_synced', sync);
    return () => {
      window.removeEventListener(MISTAKE_RESCUE_SYNCED_EVENT, sync);
      window.removeEventListener('vault_updated', sync);
      window.removeEventListener('bandsprint_spelling_progress_saved', sync);
      window.removeEventListener('bandsprint_spelling_progress_synced', sync);
    };
  }, []);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          soundManager.playSuccess();
          onShowToast('5-Minute Mistake Rescue sprint complete!');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, onShowToast]);

  const queue = useMemo(() => {
    void refreshTick;
    return buildMistakeRescueQueue({ includeScheduledFuture: includeUpcoming });
  }, [includeUpcoming, refreshTick]);

  const activePool = includeUpcoming ? queue.allItems : queue.dueItems;
  const filteredItems = useMemo(() => {
    if (sourceFilter === 'all') return activePool;
    return activePool.filter((i) => i.sourceType === sourceFilter);
  }, [activePool, sourceFilter]);

  const currentItem: MistakeRescueItem | null = filteredItems[0] || null;

  useEffect(() => {
    setSpellingDraft('');
    setSpellingVerdict('idle');
  }, [currentItem?.key]);

  const formatTimer = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handlePlaySpellingAudio = (item: MistakeRescueItem) => {
    if (!timerRunning && secondsLeft === SPRINT_SECONDS) setTimerRunning(true);
    soundManager.playBeep(560, 0.04);
    speakWithWebSpeech(item.targetAnswer, { rate: 0.85 });
  };

  const handleCheckSpelling = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentItem) return;
    if (!timerRunning && secondsLeft === SPRINT_SECONDS) setTimerRunning(true);
    const cleanInput = spellingDraft.trim().toLowerCase();
    const target = currentItem.targetAnswer.trim().toLowerCase();
    if (!cleanInput) return;

    if (cleanInput === target) {
      soundManager.playSuccess();
      setSpellingVerdict('correct');
      setRevealedKeys((prev) => ({ ...prev, [currentItem.key]: true }));
    } else {
      soundManager.playWarning();
      setSpellingVerdict('wrong');
      setRevealedKeys((prev) => ({ ...prev, [currentItem.key]: true }));
    }
  };

  const handleOutcome = (
    item: MistakeRescueItem,
    outcome: 'passed' | 'retry' | 'graduate'
  ) => {
    if (!timerRunning && secondsLeft === SPRINT_SECONDS) setTimerRunning(true);
    const res = recordMistakeRescueAttempt(item, outcome);
    setRescueState(res.state);
    setRefreshTick((t) => t + 1);
    setSpellingDraft('');
    setSpellingVerdict('idle');

    if (res.graduated) {
      soundManager.playSuccess();
      onShowToast(`"${item.targetAnswer}" graduated from Mistake Rescue!`);
    } else if (outcome === 'passed') {
      soundManager.playBeep(660, 0.05);
      onShowToast(`Scheduled next review in ${res.nextIntervalLabel}.`);
    } else {
      soundManager.playBeep(460, 0.05);
      onShowToast(`Kept "${item.targetAnswer}" in your 1-day rescue queue.`);
    }
  };

  return (
    <section
      data-testid="mistake-rescue-sprint"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] p-4 sm:p-6 space-y-5"
    >
      {/* Top Header + 5-Min Countdown */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#EEF3F1] dark:border-[#1E3330]">
        <div className="space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#9B6314] dark:text-[#F4A62A] font-bold flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5" />
            <span>5-Min Mistake Rescue · 1 → 3 → 7 Day Spaced Repetition</span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            Smart Mistake Rescue Queue
          </h2>
          <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
            Rescue scope only — not your Mistake Vault due count and not the SR missed-exam queue: missed Spelling traps plus due Reading/Listening and Writing fixes, in one 5-minute sprint.
          </p>
        </div>

        {/* 5-Minute Sprint Clock */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
            <span className="font-mono font-bold text-sm text-[#0E1F1E] dark:text-[#EEF3F1] tabular-nums">
              {formatTimer(secondsLeft)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setTimerRunning((r) => !r)}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
          >
            {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{timerRunning ? 'Pause' : 'Start 5m'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTimerRunning(false);
              setSecondsLeft(SPRINT_SECONDS);
            }}
            aria-label="Reset 5-minute sprint timer"
            className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Source Breakdown + Rescued Counter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All Rescue Due', count: activePool.length },
              { id: 'spelling', label: 'Spelling Traps', count: queue.countsBySource.spelling },
              {
                id: 'reading_listening',
                label: 'Reading / Listening',
                count: queue.countsBySource.reading_listening
              },
              {
                id: 'writing_grammar',
                label: 'Writing Grammar',
                count: queue.countsBySource.writing_grammar
              }
            ] as const
          ).map((tab) => {
            const isActive = sourceFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`min-h-[44px] px-3.5 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                  isActive
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono font-bold text-[#0F4C45] dark:text-[#7CD4C4]">
            Rescued Today: {rescueState.rescuedTodayCount}
          </span>
          {queue.allItems.length > queue.dueItems.length && (
            <button
              type="button"
              onClick={() => setIncludeUpcoming((v) => !v)}
              className="min-h-[44px] px-3 py-1 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-[#EEF3F1] font-semibold cursor-pointer"
            >
              {includeUpcoming
                ? `Due Now Only (${queue.dueItems.length})`
                : `Include Scheduled (${queue.allItems.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Active Rescue Drill Card or Clear State */}
      {!currentItem ? (
        <div className="p-4 sm:p-6 rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                {queue.allItems.length === 0
                  ? 'No missed words or questions queued yet.'
                  : 'Every due Mistake Rescue item is cleared for today!'}
              </span>
            </div>
            <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
              Practice Spelling dictation or Reading &amp; Listening mock sets — any missed word or saved error automatically joins your 1 → 3 → 7-day Rescue Queue.
            </p>
          </div>
          {onNavigate && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('/learn/spelling')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold cursor-pointer"
              >
                Open Spelling
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/practice/mock-tests')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-bold cursor-pointer"
              >
                Practice Mock Tests
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="p-5 sm:p-6 rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] space-y-4">
          {/* Card Meta Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span className="px-2.5 py-1 rounded-lg bg-[#0F4C45]/10 dark:bg-[#0F4C45]/35 text-[#0F4C45] dark:text-[#7CD4C4] font-bold">
                {currentItem.moduleLabel}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold">
                Interval: {currentItem.currentIntervalDays}d →{' '}
                {currentItem.currentIntervalDays === 1
                  ? '3d'
                  : currentItem.currentIntervalDays === 3
                  ? '7d'
                  : 'Graduate'}
              </span>
            </div>
            <span className="text-xs font-mono text-[#566664] dark:text-[#96B0AC] tabular-nums">
              {filteredItems.length} remaining in queue
            </span>
          </div>

          {/* Prompt */}
          <div className="space-y-1.5">
            <h3 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              {currentItem.prompt}
            </h3>
            {currentItem.userPreviousAnswer && (
              <p className="text-xs text-rose-700 dark:text-rose-300 font-medium">
                Previous mistake: “{currentItem.userPreviousAnswer}”
              </p>
            )}
          </div>

          {/* Interactive Spelling Re-type OR Active Recall Reveal */}
          {currentItem.sourceType === 'spelling' ? (
            <form onSubmit={handleCheckSpelling} className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePlaySpellingAudio(currentItem)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Listen (UK Dictation)</span>
                </button>
                <input
                  type="text"
                  value={spellingDraft}
                  onChange={(e) => setSpellingDraft(e.target.value)}
                  placeholder="Type exact spelling..."
                  aria-label="Type exact spelling"
                  className="flex-1 min-w-0 sm:min-w-[200px] min-h-[44px] px-4 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] text-sm font-mono text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:border-[#0F4C45]"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] text-xs font-bold cursor-pointer"
                >
                  Check Spelling
                </button>
              </div>

              {spellingVerdict === 'correct' && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 text-xs text-emerald-800 dark:text-emerald-200 font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Exact match! Ready to advance "{currentItem.targetAnswer}".</span>
                </div>
              )}

              {spellingVerdict === 'wrong' && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 text-xs text-rose-800 dark:text-rose-200 font-semibold flex items-center gap-2">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>
                    Target spelling: <strong className="font-mono">{currentItem.targetAnswer}</strong>
                  </span>
                </div>
              )}
            </form>
          ) : (
            <button
              type="button"
              onClick={() =>
                setRevealedKeys((prev) => ({
                  ...prev,
                  [currentItem.key]: !prev[currentItem.key]
                }))
              }
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] inline-flex items-center gap-2 cursor-pointer"
            >
              <Eye className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
              <span>
                {revealedKeys[currentItem.key] ? 'Hide Answer & Note' : 'Reveal Correction & Explanation'}
              </span>
            </button>
          )}

          {/* Revealed Explanation Box */}
          {revealedKeys[currentItem.key] && (
            <div className="p-4 rounded-xl bg-white dark:bg-[#11201E] border border-[#0F4C45]/30 space-y-2 text-xs">
              <div className="font-bold text-emerald-700 dark:text-emerald-300">
                ✓ Target Answer / Correction: {currentItem.targetAnswer}
              </div>
              {currentItem.hintBn && (
                <div className="font-semibold text-[#0F4C45] dark:text-[#7CD4C4]">
                  <span lang="bn">বাংলা নোট</span>: <span lang="bn">{currentItem.hintBn}</span>
                </div>
              )}
              <p className="text-[#384543] dark:text-[#C5D5D2] leading-relaxed">
                {currentItem.explanationEn}
              </p>
              {currentItem.contextExcerpt && (
                <p className="italic text-[#566664] dark:text-[#96B0AC]">
                  “{currentItem.contextExcerpt}”
                </p>
              )}
            </div>
          )}

          {/* Spaced-Repetition Grading Controls */}
          <div className="pt-2 border-t border-[#D3DDDA]/60 dark:border-[#1E3330] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleOutcome(currentItem, 'retry')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry Tomorrow (1d)</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleOutcome(currentItem, 'graduate')}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
                <span>Graduate Now</span>
              </button>
              <button
                type="button"
                onClick={() => handleOutcome(currentItem, 'passed')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  Got It ({currentItem.currentIntervalDays === 1 ? 'Next: 3d' : currentItem.currentIntervalDays === 3 ? 'Next: 7d' : 'Graduate'})
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
