import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Flame,
  Play,
  RotateCcw,
  Target,
  Zap,
} from 'lucide-react';
import {
  getDueSm2Items,
  getSm2Summary,
  SM2_UPDATED_EVENT,
  type Sm2ReviewRecord,
  type Sm2Summary,
} from '../../utils/sm2Scheduler';
import { getMistakes } from '../../utils/vaultStorage';
import { deriveVaultCounts, isSampleMistake } from '../../utils/studentNumbers';
import { loadSpellingProgress } from '../../utils/spellingProgressStore';
import { loadCapturedVocabCards } from '../../utils/vocabAutoCapture';
import { audioManager } from '../../services/AudioManager';

interface WeakSpotSnapshot {
  sm2: Sm2Summary;
  dueItems: Sm2ReviewRecord[];
  weakestSkill: string | null;
  weakestSkillCount: number;
  unresolvedMistakes: number;
  missedSpellingWords: string[];
  savedVocabCount: number;
}

const EMPTY_SNAPSHOT: WeakSpotSnapshot = {
  sm2: {
    totalTracked: 0,
    dueNow: 0,
    masteredLongTerm: 0,
    strugglingCount: 0,
    nextDueInHours: null,
  },
  dueItems: [],
  weakestSkill: null,
  weakestSkillCount: 0,
  unresolvedMistakes: 0,
  missedSpellingWords: [],
  savedVocabCount: 0,
};

function readWeakSpotSnapshot(): WeakSpotSnapshot {
  if (typeof localStorage === 'undefined') return EMPTY_SNAPSHOT;
  const sm2 = getSm2Summary();
  const dueItems = getDueSm2Items().slice(0, 6);
  // Seeded samples must not drive the weakest-skill count or the
  // unresolved total — exclude them like every other vault count.
  const mistakes = getMistakes().filter(
    (m) => !isSampleMistake(m) && !m.mastered && m.status !== 'mastered'
  );
  const counts: Record<string, number> = {};
  for (const m of mistakes) {
    counts[m.module] = (counts[m.module] || 0) + 1;
  }
  let weakestSkill: string | null = null;
  let weakestSkillCount = 0;
  for (const [mod, count] of Object.entries(counts)) {
    if (count > weakestSkillCount) {
      weakestSkill = mod.charAt(0).toUpperCase() + mod.slice(1);
      weakestSkillCount = count;
    }
  }
  const spelling = loadSpellingProgress();
  const savedVocab = loadCapturedVocabCards();

  return {
    sm2,
    dueItems,
    weakestSkill,
    weakestSkillCount,
    unresolvedMistakes: deriveVaultCounts(mistakes).unmastered,
    missedSpellingWords: spelling.wrongWords.slice(0, 6),
    savedVocabCount: savedVocab.length,
  };
}

export interface WeakSpotWarmupPanelProps {
  onStartSpelling?: () => void;
  onStartVocab?: () => void;
  onStartSpeedSprint?: () => void;
  onStartConfusion?: () => void;
  onNavigate?: (path: string) => void;
  compact?: boolean;
}

export const WeakSpotWarmupPanel: React.FC<WeakSpotWarmupPanelProps> = ({
  onStartSpelling,
  onStartVocab,
  onStartSpeedSprint,
  onStartConfusion,
  onNavigate,
  compact = false,
}) => {
  // Start with deterministic empty snapshot so SSR matches initial client hydration
  const [snap, setSnap] = useState<WeakSpotSnapshot>(EMPTY_SNAPSHOT);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setSnap(readWeakSpotSnapshot());
      setHydrated(true);
    };
    refresh();
    window.addEventListener(SM2_UPDATED_EVENT, refresh);
    window.addEventListener('bandsprint_spelling_progress_saved', refresh);
    window.addEventListener('bandsprint_cloud_sync_updated', refresh);
    window.addEventListener('bandsprint_auto_captured_vocab_updated', refresh);
    window.addEventListener('vault_updated', refresh);
    window.addEventListener('ielts_mistakes_updated', refresh);
    return () => {
      window.removeEventListener(SM2_UPDATED_EVENT, refresh);
      window.removeEventListener('bandsprint_spelling_progress_saved', refresh);
      window.removeEventListener('bandsprint_cloud_sync_updated', refresh);
      window.removeEventListener('bandsprint_auto_captured_vocab_updated', refresh);
      window.removeEventListener('vault_updated', refresh);
      window.removeEventListener('ielts_mistakes_updated', refresh);
    };
  }, []);

  const handleAction = (cb?: () => void, fallbackPath?: string) => {
    audioManager.playUiClick('soft');
    if (cb) cb();
    else if (fallbackPath && onNavigate) onNavigate(fallbackPath);
  };

  const warmupSteps = [
    {
      id: 'sm2-review',
      duration: '2 min',
      title:
        snap.sm2.dueNow > 0
          ? `Clear ${snap.sm2.dueNow} due review ${snap.sm2.dueNow === 1 ? 'item' : 'items'}`
          : 'Recall today’s core vocabulary targets',
      actionLabel: snap.sm2.dueNow > 0 ? 'Start Review' : 'Drill Vocab',
      onClick: () => handleAction(onStartVocab, '/learn/daily-sprint'),
    },
    {
      id: 'speed-sprint',
      duration: '1 min',
      title: '60s Section 1 Dictation Speed Sprint (names, dates, postcodes)',
      actionLabel: 'Start 60s Sprint',
      onClick: () => handleAction(onStartSpeedSprint, '/learn/daily-sprint'),
    },
    {
      id: 'weak-spot',
      duration: '2 min',
      title:
        snap.missedSpellingWords.length > 0
          ? `Re-drill ${snap.missedSpellingWords.length} missed spelling ${snap.missedSpellingWords.length === 1 ? 'trap' : 'traps'}`
          : 'Sharpen Sound-Alike Traps (accept/except, affect/effect)',
      actionLabel: snap.missedSpellingWords.length > 0 ? 'Fix Traps' : 'Open Traps',
      onClick: () =>
        snap.missedSpellingWords.length > 0
          ? handleAction(onStartSpelling, '/learn/spelling')
          : handleAction(onStartConfusion, '/learn/daily-sprint'),
    },
  ];

  return (
    <section
      data-testid="weak-spot-warmup-panel"
      className={`rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 ${
        compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6'
      } space-y-4`}
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A] font-semibold flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5" />
            <span>5-Minute Smart Warm-Up · Spaced Repetition</span>
          </div>
          <h3 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            Personal Weak-Spot Focus
          </h3>
        </div>

        <button
          type="button"
          onClick={() =>
            handleAction(
              snap.missedSpellingWords.length > 0 ? onStartSpelling : onStartSpeedSprint,
              '/learn/daily-sprint'
            )
          }
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition self-start sm:self-auto"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Launch 5-Min Warm-Up</span>
        </button>
      </div>

      {/* Compact Tabular KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25">
          <div className="text-[11px] text-[#566664] dark:text-slate-400">Drill reviews due (spelling/vocab)</div>
          <div className="font-mono text-lg font-bold text-[#0F4C45] dark:text-[#F4A62A] tabular-nums">
            {hydrated ? snap.sm2.dueNow : 0}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25">
          <div className="text-[11px] text-[#566664] dark:text-slate-400">Drill items long-term mastered</div>
          <div className="font-mono text-lg font-bold text-[#0E1F1E] dark:text-white tabular-nums">
            {hydrated ? snap.sm2.masteredLongTerm : 0}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25">
          <div className="text-[11px] text-[#566664] dark:text-slate-400">Most mistakes in</div>
          <div className="font-mono text-sm sm:text-base font-bold text-[#0E1F1E] dark:text-white truncate pt-0.5">
            {hydrated && snap.weakestSkill
              ? `${snap.weakestSkill} (${snap.weakestSkillCount})`
              : 'All Balanced'}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25">
          <div className="text-[11px] text-[#566664] dark:text-slate-400">Saved Vocab Deck</div>
          <div className="font-mono text-lg font-bold text-[#0E1F1E] dark:text-white tabular-nums">
            {hydrated ? snap.savedVocabCount : 0}
          </div>
        </div>
      </div>

      {/* 3-Step Auto-Generated Warm-Up Checklist */}
      <div className="space-y-2">
        {warmupSteps.map((step, i) => (
          <div
            key={step.id}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25"
          >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <span className="w-6 h-6 rounded-lg bg-[#0F4C45] text-white font-mono text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                {i + 1}
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  {step.title}
                </div>
                <div className="text-[11px] font-mono text-[#566664] dark:text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>{step.duration}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={step.onClick}
              className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 hover:border-[#0F4C45] text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition self-start sm:self-auto"
            >
              <span>{step.actionLabel}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>

      {/* Live Missed Words / Due Preview (Unboxed text-link chips) */}
      {hydrated && (snap.dueItems.length > 0 || snap.missedSpellingWords.length > 0) && (
        <div className="pt-2 border-t border-[#EEF3F1] dark:border-[#1F8A70]/20 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          <span className="text-[#566664] dark:text-slate-400 font-semibold inline-flex items-center gap-1">
            {snap.dueItems.length > 0 ? (
              <>
                <RotateCcw className="w-3 h-3 text-[#F4A62A]" />
                <span>Next Due:</span>
              </>
            ) : (
              <>
                <Target className="w-3 h-3 text-[#F4A62A]" />
                <span>Traps to Fix:</span>
              </>
            )}
          </span>
          {(snap.dueItems.length > 0
            ? snap.dueItems.map((d) => d.label)
            : snap.missedSpellingWords
          ).map((label, idx, arr) => (
            <React.Fragment key={label + idx}>
              <span className="font-mono font-semibold text-[#0F4C45] dark:text-[#6EE7B7]">
                {label}
              </span>
              {idx < arr.length - 1 && (
                <span aria-hidden="true" className="text-[#D3DDDA] dark:text-slate-700">
                  ·
                </span>
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      {hydrated && snap.sm2.totalTracked === 0 && snap.unresolvedMistakes === 0 && (
        <div className="text-xs text-[#566664] dark:text-slate-400 flex items-center gap-1.5 pt-1">
          <Zap className="w-3.5 h-3.5 text-[#F4A62A] shrink-0" />
          <span>
            Complete any Spelling, Vocab, or Sound-Alike drill and spaced repetition will automatically schedule 1 / 3 / 7 / 14-day reviews here.
          </span>
        </div>
      )}
    </section>
  );
};
