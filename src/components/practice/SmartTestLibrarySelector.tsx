import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Headphones,
  Mic,
  PenTool,
  Play,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { getVolumeCompanionPrompts } from '../../data/volumePrompts10to21';
import {
  PaperEdition,
  PaperSkill,
  PRACTICE_10_21_NOTICE,
  PRACTICE_LIBRARY_COUNTS,
  PRACTICE_VOLUME_LIST,
  PRACTICE_UNIQUE_QUESTION_COUNTS,
} from '../../data/practicePapers10to21';
import {
  clearPracticePaperDraft,
  computeSmartNextPaper,
  getVolumeDifficultyTier,
  getVolumeTopicPreview,
  getVolumeYear,
  indexProgressByPaperId,
  loadLastPaperSelection,
  loadPracticePaperDrafts,
  loadSmartPaperAttempts,
  makeDraftStorageKey,
  makePaperId,
  PRACTICE_10_21_ATTEMPTS_EVENT,
  PRACTICE_PAPER_DRAFTS_EVENT,
  PracticePaperDraft,
  SmartPaperAttempt,
} from '../../utils/smartTestProgress';

interface SmartTestLibrarySelectorProps {
  skill: PaperSkill;
  onSkillChange?: (next: PaperSkill) => void;
  selectedVolume: number;
  selectedEdition: PaperEdition;
  onEditionChange?: (next: PaperEdition) => void;
  selectedTestNumber: 1 | 2 | 3 | 4;
  selectedFullLength?: boolean;
  onFullLengthChange?: (next: boolean) => void;
  onSelectPaper: (params: {
    volume: number;
    edition: PaperEdition;
    testNumber: 1 | 2 | 3 | 4;
    skill: PaperSkill;
    fullLength: boolean;
  }) => void;
  onBack?: () => void;
  backLabel?: string;
  onNavigate?: (path: string) => void;
  compact?: boolean;
}

export const SmartTestLibrarySelector: React.FC<SmartTestLibrarySelectorProps> = ({
  skill,
  onSkillChange,
  selectedVolume,
  selectedEdition,
  onEditionChange,
  selectedTestNumber,
  selectedFullLength,
  onFullLengthChange,
  onSelectPaper,
  onBack,
  backLabel = 'Back to Practice',
  onNavigate,
  compact = false,
}) => {
  const [attempts, setAttempts] = useState<SmartPaperAttempt[]>([]);
  const [draftsMap, setDraftsMap] = useState<Record<string, PracticePaperDraft>>({});
  const [internalFullLength, setInternalFullLength] = useState<boolean>(() => {
    if (typeof selectedFullLength === 'boolean') return selectedFullLength;
    return Boolean(loadLastPaperSelection()?.fullLength);
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'contemporary' | 'standard' | 'foundation'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'saved' | 'new' | 'done' | 'retry'>('all');
  const [activeVol, setActiveVol] = useState<number>(selectedVolume);

  const fullLengthMode = typeof selectedFullLength === 'boolean' ? selectedFullLength : internalFullLength;

  const setFullLengthMode = (next: boolean) => {
    setInternalFullLength(next);
    onFullLengthChange?.(next);
  };

  useEffect(() => {
    setActiveVol(selectedVolume);
  }, [selectedVolume]);

  useEffect(() => {
    const syncAttempts = () => setAttempts(loadSmartPaperAttempts());
    const syncDrafts = () => setDraftsMap(loadPracticePaperDrafts());
    syncAttempts();
    syncDrafts();
    window.addEventListener(PRACTICE_10_21_ATTEMPTS_EVENT, syncAttempts);
    window.addEventListener(PRACTICE_PAPER_DRAFTS_EVENT, syncDrafts);
    return () => {
      window.removeEventListener(PRACTICE_10_21_ATTEMPTS_EVENT, syncAttempts);
      window.removeEventListener(PRACTICE_PAPER_DRAFTS_EVENT, syncDrafts);
    };
  }, []);

  const progressMap = useMemo(() => indexProgressByPaperId(attempts), [attempts]);

  const recommendation = useMemo(
    () => computeSmartNextPaper(attempts, skill, selectedEdition),
    [attempts, skill, selectedEdition]
  );

  const latestActiveDraft = useMemo(() => {
    const matching = Object.values(draftsMap)
      .filter((d) => d.skill === skill && d.edition === selectedEdition)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return matching[0] || null;
  }, [draftsMap, skill, selectedEdition]);

  const volumeCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return PRACTICE_VOLUME_LIST.map((vol) => {
      const year = getVolumeYear(vol);
      const tier = getVolumeDifficultyTier(vol);
      const tests = ([1, 2, 3, 4] as const).map((t) => {
        const id = makePaperId(vol, selectedEdition, t, skill);
        const meta = progressMap[id];
        const draftExact = draftsMap[makeDraftStorageKey(id, fullLengthMode)];
        const draftOther = draftsMap[makeDraftStorageKey(id, !fullLengthMode)];
        const draft = draftExact || draftOther || null;
        const preview = getVolumeTopicPreview(vol, selectedEdition, t, skill);
        return { testNumber: t, id, meta, draft, preview };
      });
      const completedCount = tests.filter((t) => Boolean(t.meta)).length;
      const inProgressCount = tests.filter((t) => Boolean(t.draft)).length;
      const retryCount = tests.filter((t) => Boolean(t.meta?.needsRetry)).length;
      const bestBand = tests.reduce<number | null>(
        (acc, t) => (t.meta ? (acc === null ? t.meta.bestBand : Math.max(acc, t.meta.bestBand)) : acc),
        null
      );
      const searchBlob = `volume ${vol} vol ${vol} ${year} ${tier} ${tests.map((t) => t.preview).join(' ')}`.toLowerCase();
      return { vol, year, tier, tests, completedCount, inProgressCount, retryCount, bestBand, searchBlob };
    }).filter((card) => {
      if (tierFilter !== 'all' && card.tier !== tierFilter) return false;
      if (statusFilter === 'saved' && card.inProgressCount === 0) return false;
      if (statusFilter === 'new' && card.completedCount === 4) return false;
      if (statusFilter === 'done' && card.completedCount === 0) return false;
      if (statusFilter === 'retry' && card.retryCount === 0) return false;
      if (q && !card.searchBlob.includes(q)) return false;
      return true;
    });
  }, [draftsMap, fullLengthMode, progressMap, searchQuery, selectedEdition, skill, statusFilter, tierFilter]);

  const focusedVolume =
    volumeCards.find((v) => v.vol === activeVol) || volumeCards[0] || null;

  const totalCompletedForSkill = useMemo(
    () =>
      PRACTICE_VOLUME_LIST.reduce((sum, vol) => {
        return (
          sum +
          ([1, 2, 3, 4] as const).filter((t) =>
            Boolean(progressMap[makePaperId(vol, selectedEdition, t, skill)])
          ).length
        );
      }, 0),
    [progressMap, selectedEdition, skill]
  );

  const handleRestartPaper = (draft: PracticePaperDraft) => {
    clearPracticePaperDraft(draft.paperId, draft.fullLength);
    setDraftsMap(loadPracticePaperDrafts());
    setActiveVol(draft.volume);
    onSelectPaper({
      volume: draft.volume,
      edition: draft.edition,
      testNumber: draft.testNumber,
      skill: draft.skill,
      fullLength: draft.fullLength,
    });
  };

  return (
    <section
      data-testid="smart-test-library-selector"
      className={`rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 ${
        compact ? 'p-3.5 sm:p-4 space-y-4' : 'p-4 sm:p-6 space-y-5'
      }`}
    >
      {/* Top Bar: Title + Back + Length/Skill/Edition Switchers */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {onBack && (
              <button
                type="button"
                data-testid="smart-selector-back-btn"
                onClick={onBack}
                className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/35 bg-[#F7F9F8] dark:bg-[#0B1514] text-xs font-semibold text-[#0E1F1E] dark:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer hover:border-[#0F4C45]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{backLabel}</span>
              </button>
            )}
            <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#0F4C45] dark:text-[#F4A62A]">
              Smart Test Library
            </div>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] dark:text-white">
            Choose Your {skill === 'listening' ? 'Listening' : 'Reading'} Test Paper
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            {totalCompletedForSkill}/{PRACTICE_LIBRARY_COUNTS.combinationsPerEdition} {selectedEdition} practice-set combinations completed · sets share one bank of{' '}
            {skill === 'listening'
              ? PRACTICE_UNIQUE_QUESTION_COUNTS.listening
              : selectedEdition === 'General Training'
                ? PRACTICE_UNIQUE_QUESTION_COUNTS.readingGeneral
                : PRACTICE_UNIQUE_QUESTION_COUNTS.readingAcademic}{' '}
            distinct {skill} questions, so sets overlap and never repeat a question inside one set.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          {/* 12-Q Sprint vs Full 40-Q Exam */}
          <div
            data-testid="smart-selector-length-toggle"
            className="inline-flex rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-1 border border-[#D3DDDA] dark:border-[#1F8A70]/25"
          >
            {(
              [
                { val: false, label: '12-Q Sprint' },
                { val: true, label: 'Full set (distinct Qs)' },
              ] as const
            ).map((len) => (
              <button
                key={String(len.val)}
                type="button"
                data-testid={`smart-selector-len-${len.val ? '40' : '12'}`}
                onClick={() => setFullLengthMode(len.val)}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                  fullLengthMode === len.val
                    ? 'bg-[#0F4C45] text-white'
                    : 'text-[#566664] dark:text-slate-300'
                }`}
              >
                {len.label}
              </button>
            ))}
          </div>

          {onSkillChange && (
            <div className="inline-flex rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-1 border border-[#D3DDDA] dark:border-[#1F8A70]/25">
              {(
                [
                  { id: 'listening', label: 'Listening', icon: Headphones },
                  { id: 'reading', label: 'Reading', icon: BookOpen },
                ] as const
              ).map((sk) => {
                const Icon = sk.icon;
                const active = skill === sk.id;
                return (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => onSkillChange(sk.id)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                      active
                        ? 'bg-[#0F4C45] text-white'
                        : 'text-[#566664] dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{sk.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="inline-flex rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-1 border border-[#D3DDDA] dark:border-[#1F8A70]/25">
            {(['Academic', 'General Training'] as const).map((ed) => (
              <button
                key={ed}
                type="button"
                onClick={() => {
                  if (onEditionChange) {
                    onEditionChange(ed);
                  } else {
                    onSelectPaper({
                      volume: selectedVolume,
                      edition: ed,
                      testNumber: selectedTestNumber,
                      skill,
                      fullLength: fullLengthMode,
                    });
                  }
                }}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                  selectedEdition === ed
                    ? 'bg-[#F4A62A] text-[#0E1F1E]'
                    : 'text-[#566664] dark:text-slate-300'
                }`}
              >
                {ed === 'General Training' ? 'General' : 'Academic'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Resume In-Progress Test Banner (shown when an incomplete draft is auto-saved) */}
      {latestActiveDraft && (
        <div
          data-testid="smart-selector-resume-banner"
          className="rounded-xl bg-[#FEF6E8] dark:bg-[#2A2010]/70 border border-[#F4A62A] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#9A5B00] dark:text-[#F4A62A] font-bold">
              In Progress · Auto-saved on this device
            </div>
            <div className="font-display text-sm sm:text-base font-bold text-[#0E1F1E] dark:text-white truncate">
              BandSprint Practice Set {latestActiveDraft.volume} · {latestActiveDraft.edition} · Test {latestActiveDraft.testNumber} ({latestActiveDraft.fullLength ? 'Full set' : '12-Q Sprint'})
            </div>
            <div className="text-xs text-[#566664] dark:text-slate-300 font-mono tabular-nums">
              {latestActiveDraft.answeredCount}/{latestActiveDraft.totalQuestions} answered · {Math.floor(latestActiveDraft.secondsLeft / 60)}m {String(latestActiveDraft.secondsLeft % 60).padStart(2, '0')}s left
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="smart-selector-restart-latest-btn"
              onClick={() => handleRestartPaper(latestActiveDraft)}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restart</span>
            </button>
            <button
              type="button"
              data-testid="smart-selector-resume-latest-btn"
              onClick={() => {
                setActiveVol(latestActiveDraft.volume);
                onSelectPaper({
                  volume: latestActiveDraft.volume,
                  edition: latestActiveDraft.edition,
                  testNumber: latestActiveDraft.testNumber,
                  skill: latestActiveDraft.skill,
                  fullLength: latestActiveDraft.fullLength,
                });
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Resume Test</span>
            </button>
          </div>
        </div>
      )}

      {/* Smart Next Recommended Test Banner */}
      <div className="rounded-xl bg-[#0F4C45] text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{recommendation.mode === 'retry' ? 'Smart Retry Recommended' : 'Recommended Next Test'}</span>
          </div>
          <div className="font-display text-sm sm:text-base font-bold truncate">
            BandSprint Practice Set {recommendation.volume} · {recommendation.edition} · Test {recommendation.testNumber}
          </div>
          <div className="text-xs text-[#EEF3F1]/80">{recommendation.reason}</div>
        </div>

        <button
          type="button"
          data-testid="smart-selector-launch-recommended-btn"
          onClick={() => {
            setActiveVol(recommendation.volume);
            onSelectPaper({
              volume: recommendation.volume,
              edition: recommendation.edition,
              testNumber: recommendation.testNumber,
              skill,
              fullLength: fullLengthMode,
            });
          }}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>{recommendation.mode === 'retry' ? 'Retry Weak Test' : 'Start Recommended'}</span>
        </button>
      </div>

      {/* Search & Smart Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-[#566664] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search volume, year, or topic (e.g. timber, 2025)..."
            aria-label="Search BandSprint practice sets and topics"
            className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs text-[#0E1F1E] dark:text-white focus:outline-none focus:border-[#0F4C45]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Years' },
              { id: 'contemporary', label: '19–21' },
              { id: 'standard', label: '15–18' },
              { id: 'foundation', label: '10–14' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setTierFilter(f.id)}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                tierFilter === f.id
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/25'
              }`}
            >
              {f.label}
            </button>
          ))}

          <span aria-hidden="true" className="text-[#D3DDDA] dark:text-slate-700 mx-0.5">|</span>

          {(
            [
              { id: 'all', label: 'Any Status' },
              { id: 'saved', label: 'In Progress' },
              { id: 'new', label: 'Unfinished' },
              { id: 'done', label: 'Completed' },
              { id: 'retry', label: 'Retry (<6.5)' },
            ] as const
          ).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStatusFilter(st.id)}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                statusFilter === st.id
                  ? 'bg-[#F4A62A] text-[#0E1F1E] border-[#F4A62A]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/25'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {/* Volume Shelf Grid (12 volumes: 21 -> 10) */}
      {volumeCards.length === 0 ? (
        <div className="p-4 sm:p-6 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-center text-xs text-[#566664] dark:text-slate-400 space-y-2">
          <div>No volumes match your current search or filters.</div>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setTierFilter('all');
              setStatusFilter('all');
            }}
            className="text-[#0F4C45] dark:text-[#F4A62A] font-semibold underline cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {volumeCards.map((v) => {
            const isSelected = focusedVolume?.vol === v.vol;
            const pct = Math.round((v.completedCount / 4) * 100);
            return (
              <button
                key={v.vol}
                type="button"
                data-testid={`smart-vol-card-${v.vol}`}
                onClick={() => setActiveVol(v.vol)}
                className={`p-3 rounded-xl border text-left transition cursor-pointer space-y-2 ${
                  isSelected
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-white border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                  <span className={isSelected ? 'text-[#F4A62A] font-bold' : 'text-[#566664] dark:text-slate-400'}>
                    {v.year}
                  </span>
                  {v.bestBand !== null ? (
                    <span className={isSelected ? 'text-white font-bold' : 'text-[#0F4C45] dark:text-[#6EE7B7] font-bold'}>
                      B{v.bestBand.toFixed(1)}
                    </span>
                  ) : v.inProgressCount > 0 ? (
                    <span className={isSelected ? 'text-[#F4A62A] font-bold' : 'text-amber-700 dark:text-[#F4A62A] font-bold'}>
                      Saved
                    </span>
                  ) : null}
                </div>

                <div className="font-display text-sm font-bold leading-tight">
                  Vol {v.vol}
                </div>

                <div className="space-y-1">
                  <div className={`w-full h-1.5 rounded-full overflow-hidden ${isSelected ? 'bg-white/20' : 'bg-[#D3DDDA]/60 dark:bg-slate-800'}`}>
                    <div
                      className={`h-full transition-all duration-300 ${isSelected ? 'bg-[#F4A62A]' : 'bg-[#0F4C45] dark:bg-[#4DB6A4]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className={`text-[10px] font-mono tabular-nums ${isSelected ? 'text-white/80' : 'text-[#566664] dark:text-slate-400'}`}>
                    {v.completedCount}/4 done{v.inProgressCount > 0 ? ` · ${v.inProgressCount} saved` : v.retryCount > 0 ? ` · ${v.retryCount} retry` : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Volume Test 1-4 Card Matrix */}
      {focusedVolume && (
        <div className="pt-3 border-t border-[#EEF3F1] dark:border-[#1F8A70]/25 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-mono text-[#566664] dark:text-slate-300">
              <strong className="text-[#0E1F1E] dark:text-white">BandSprint Practice Sets {focusedVolume.vol} (original practice, not Cambridge)</strong>
              {' · '}
              {focusedVolume.year}
              {' · '}
              {focusedVolume.tier === 'contemporary'
                ? 'Band 6.5–9.0 Contemporary'
                : focusedVolume.tier === 'standard'
                ? 'Band 6.0–8.5 Standard'
                : 'Band 5.5–8.0 Foundation'}
            </div>
            <div className="text-[11px] text-[#566664] dark:text-slate-400 inline-flex items-center gap-1 font-mono">
              <Clock className="w-3 h-3" />
              <span>{skill === 'listening' ? '30m Timed' : '60m Timed'} · {fullLengthMode ? 'Full 40 Qs' : '12-Q Sprint'}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {focusedVolume.tests.map((t) => {
              const isCurrent =
                selectedVolume === focusedVolume.vol && selectedTestNumber === t.testNumber;
              const done = Boolean(t.meta);
              const retry = Boolean(t.meta?.needsRetry);
              const draft = t.draft;

              return (
                <div
                  key={t.id}
                  className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 transition ${
                    draft
                      ? 'bg-[#FEF6E8]/70 dark:bg-[#2A2010]/40 border-[#F4A62A]'
                      : isCurrent
                      ? 'bg-[#0F4C45]/6 dark:bg-[#1F8A70]/15 border-[#0F4C45] dark:border-[#4DB6A4]'
                      : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-display font-bold text-[#0E1F1E] dark:text-white">
                        Test {t.testNumber}
                      </span>
                      {draft ? (
                        <span
                          data-testid={`smart-draft-badge-v${focusedVolume.vol}-t${t.testNumber}`}
                          className="font-mono font-bold tabular-nums text-[11px] text-amber-800 dark:text-[#F4A62A]"
                        >
                          In Progress · {draft.answeredCount}/{draft.totalQuestions}
                        </span>
                      ) : done ? (
                        <span
                          className={`font-mono font-bold tabular-nums inline-flex items-center gap-1 ${
                            retry
                              ? 'text-amber-700 dark:text-[#F4A62A]'
                              : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {retry ? (
                            <RotateCcw className="w-3 h-3" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          <span>Band {t.meta!.bestBand.toFixed(1)}</span>
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-[#566664] dark:text-slate-400">
                          Untried
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#566664] dark:text-slate-400 leading-relaxed line-clamp-2">
                      {t.preview}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`smart-start-v${focusedVolume.vol}-t${t.testNumber}`}
                      onClick={() =>
                        onSelectPaper({
                          volume: focusedVolume.vol,
                          edition: selectedEdition,
                          testNumber: t.testNumber,
                          skill,
                          fullLength: draft ? draft.fullLength : fullLengthMode,
                        })
                      }
                      className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition ${
                        draft
                          ? 'bg-[#0F4C45] text-white hover:bg-[#0B3833]'
                          : isCurrent
                          ? 'bg-[#0F4C45] text-white'
                          : retry
                          ? 'bg-[#F4A62A] text-[#0E1F1E]'
                          : 'bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] hover:border-[#0F4C45]'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>
                        {draft
                          ? 'Resume Test'
                          : isCurrent
                          ? 'Active Paper'
                          : done
                          ? 'Retake Test'
                          : 'Start Test'}
                      </span>
                    </button>

                    {draft && (
                      <button
                        type="button"
                        title="Discard saved draft and restart fresh"
                        data-testid={`smart-restart-v${focusedVolume.vol}-t${t.testNumber}`}
                        onClick={() => handleRestartPaper(draft)}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/35 bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] cursor-pointer shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {!compact && (() => {
            const companion = getVolumeCompanionPrompts(focusedVolume.vol);
            return (
              <div
                data-testid="smart-volume-companion-prompts"
                className="pt-3 border-t border-[#EEF3F1] dark:border-[#1F8A70]/25 grid grid-cols-1 md:grid-cols-2 gap-3"
              >
                <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5">
                      <PenTool className="w-3.5 h-3.5" />
                      <span>Vol {companion.volume} Writing Prompts</span>
                    </span>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('/practice/writing')}
                        className="text-[11px] font-semibold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer hover:underline whitespace-nowrap shrink-0"
                      >
                        <span>Open Lab</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[#0E1F1E] dark:text-slate-200 leading-relaxed">
                    <strong>Task 1 ({selectedEdition === 'General Training' ? 'Letter' : 'Report'}):</strong>{' '}
                    {selectedEdition === 'General Training'
                      ? companion.writingTask1General
                      : companion.writingTask1Academic}
                  </p>
                  <p className="text-xs text-[#566664] dark:text-slate-300 leading-relaxed">
                    <strong>Task 2 Essay:</strong> {companion.writingTask2}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5">
                      <Mic className="w-3.5 h-3.5" />
                      <span>Vol {companion.volume} Speaking Cue Card</span>
                    </span>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('/practice/speaking')}
                        className="text-[11px] font-semibold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer hover:underline whitespace-nowrap shrink-0"
                      >
                        <span>Practice</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs font-bold text-[#0E1F1E] dark:text-white">
                    {companion.speakingPart2CueCard}
                  </p>
                  <ul className="text-[11px] text-[#566664] dark:text-slate-300 space-y-0.5 list-disc pl-4">
                    {companion.speakingPart2Bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      <div className="text-[11px] text-[#566664] dark:text-slate-400 pt-1">
        {PRACTICE_10_21_NOTICE}
      </div>
    </section>
  );
};
