import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  X,
  BookOpen,
  Mic,
  ArrowRight,
  Sun,
  Moon
} from 'lucide-react';
import { VocabCard } from '../../types';
import { soundManager } from '../../utils/audioEffects';
import { useTheme } from '../../context/ThemeContext';
import { getMistakes } from '../../utils/vaultStorage';
import { deriveVaultCounts } from '../../utils/studentNumbers';
import { FEATURE_CATALOG, FEATURE_GROUPS, searchFeatures } from '../../navigation/featureCatalog';
import {
  globalSearchDestination,
  stashGlobalSearchTerm
} from '../../utils/globalSearchHandoff';
import { useExamDialogFocusTrap } from '../../hooks/useExamDialogFocusTrap';
import {
  PARTNER_SEARCH_INDEX,
  PARTNER_SEARCH_DESTINATION
} from '../../utils/partnerSearchIndex';
import { searchVocabItems, searchTokensMatch } from '../../utils/globalSearchVocab';

let cachedCombinedVocab: VocabCard[] | null = null;

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (page: string) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  onNavigate
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [vocabItems, setVocabItems] = useState<VocabCard[]>(() => cachedCombinedVocab || []);
  // Vocabulary loads lazily on first query. Until it settles the modal
  // must say so — it used to show "No matching tools or vocabulary"
  // while the chunk was still loading (and forever if the import
  // failed, with the error swallowed), which read as a dead search.
  const [vocabState, setVocabState] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    () => (cachedCombinedVocab ? 'ready' : 'idle')
  );
  const [vocabRetry, setVocabRetry] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { resolvedTheme, toggleTheme } = useTheme();

  const mistakes = React.useMemo(() => (isOpen ? getMistakes() : []), [isOpen]);
  // Seeded samples are not the learner's mistakes — same vault counts
  // as every other surface (deriveVaultCounts excludes samples).
  const unmasteredCount = deriveVaultCounts(mistakes).unmastered;

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // aria-modal must behave like one: Tab cycles inside the dialog and
  // focus returns to the search button on close (shared trap hook).
  useExamDialogFocusTrap(isOpen);

  // Escape closes from anywhere in the dialog, not only the input
  // (focus on the close/retry button used to swallow it).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Arrow-key selection must stay visible in the scrolling list.
  useEffect(() => {
    if (!isOpen) return;
    document
      .getElementById(`global-search-option-${selectedIndex}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, selectedIndex]);

  useEffect(() => {
    if (!isOpen || !query.trim()) return;
    if (cachedCombinedVocab) {
      setVocabItems(cachedCombinedVocab);
      setVocabState('ready');
      return;
    }
    let active = true;
    setVocabState('loading');
    import('../VocabDeck')
      .then((mod) => {
        cachedCombinedVocab = mod.ALL_COMBINED_VOCAB;
        if (active) {
          setVocabItems(mod.ALL_COMBINED_VOCAB);
          setVocabState('ready');
        }
      })
      .catch(() => {
        if (active) setVocabState('error');
      });
    return () => {
      active = false;
    };
  }, [isOpen, query, vocabRetry]);

  if (!isOpen) return null;

  const q = query.trim().toLowerCase();

  // One catalog drives search: every feature exactly once, grouped,
  // plain label + Bangla subtitle, English/Bangla keywords. No
  // hand-written quick commands duplicating feature routes.
  const groupLabel = (id: string) =>
    FEATURE_GROUPS.find((group) => group.id === id)?.label || id;
  const featureCommands = (q
    ? searchFeatures(query, 30)
    : FEATURE_CATALOG.filter((entry) =>
        ['start', 'daily', 'exam'].includes(entry.group) && !entry.hub
      )
  ).map((entry) => ({
    id: `feature_${entry.path}`,
    title: entry.label,
    sub: entry.path === '/progress/mistakes'
      ? `${entry.bangla} · ${unmasteredCount} to review · ${entry.description}`
      : entry.path === '/practice/listening'
        ? `${entry.bangla} · Studio voices when available, labelled device-voice fallback`
        : `${entry.bangla} · ${entry.description}`,
    icon: BookOpen,
    action: () => { onNavigate(entry.path); onClose(); },
    category: groupLabel(entry.group),
    badge: undefined as string | undefined,
    keywords: entry.keywords,
    path: entry.path
  }));
  // The one non-route action: appearance. Everything else is a feature.
  const themeCommand = {
    id: 'cmd_theme',
    title: `Switch to ${resolvedTheme === 'dark' ? 'Light' : 'Dark'} Mode`,
    sub: 'Toggle dashboard appearance',
    icon: resolvedTheme === 'dark' ? Sun : Moon,
    action: () => {
      toggleTheme();
      soundManager.playBeep(640, 0.04);
      onClose();
    },
    category: 'Account & Help',
    badge: 'Theme' as string | undefined,
    keywords: 'theme dark light mode appearance',
    path: ''
  };
  // Speaking partners are searchable by name/title/accent ("Clara" finds
  // Dr. Clara Sterling). Results land on the selection page, where the
  // per-card AI label sits before Call — never straight into a call.
  const partnerCommands = q
    ? PARTNER_SEARCH_INDEX.filter((partner) =>
        searchTokensMatch(
          `partner call ai speaking ${partner.name} ${partner.title} ${partner.accent}`.toLowerCase(),
          q.split(/\s+/).filter(Boolean)
        )
      ).map((partner) => ({
        id: `partner_${partner.id}`,
        title: `${partner.name} — AI speaking partner`,
        sub: `${partner.title} · ${partner.accent} voice · choose & call from Speaking Partners`,
        icon: Mic,
        action: () => { onNavigate(PARTNER_SEARCH_DESTINATION); onClose(); },
        category: 'Practice',
        badge: 'AI' as string | undefined,
        keywords: `partner call ai speaking ${partner.name} ${partner.title} ${partner.accent}`,
        path: PARTNER_SEARCH_DESTINATION
      }))
    : [];
  const themeMatches = q
    ? searchTokensMatch(
        `${themeCommand.title} ${themeCommand.keywords}`.toLowerCase(),
        q.split(/\s+/).filter(Boolean)
      )
    : true;
  const filteredCommands = [
    ...featureCommands,
    ...partnerCommands,
    ...(themeMatches ? [themeCommand] : [])
  ];

  // Search lexical database (loaded lazily on query). Ranked English
  // + Bangla matching: exact/prefix term and Bangla-meaning hits
  // first, every query token must match, null-safe fields.
  const matchedVocab = q ? searchVocabItems(vocabItems, query, 8) : [];

  const allItemsCount = filteredCommands.length + matchedVocab.length;

  // Open the tapped item itself, not just its generic page: the term
  // travels via the handoff and the destination page searches for it.
  const openVocabItem = (item: VocabCard) => {
    const dest = globalSearchDestination(item.category);
    stashGlobalSearchTerm(dest.target, item.item);
    onNavigate(dest.path);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % (allItemsCount || 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + allItemsCount) % (allItemsCount || 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex < filteredCommands.length) {
        filteredCommands[selectedIndex]?.action();
      } else {
        const item = matchedVocab[selectedIndex - filteredCommands.length];
        if (item) openVocabItem(item);
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSelectedIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSelectedIndex(Math.max(0, allItemsCount - 1));
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center p-3 sm:p-4 pt-16 sm:pt-24 overflow-y-auto animate-fade-in select-none"
    >
      <div
        role="dialog"
        aria-modal="true"
        data-focus-trap-dialog="true"
        aria-label="Search BandSprint"
        onClick={(e) => e.stopPropagation()}
        className="bs-search-morph bg-white dark:bg-slate-900 rounded-3xl max-w-xl w-full p-4 sm:p-5 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
      >
        {/* Search Input Bar */}
        <div className="relative">
          <span className="bs-shared-search-icon absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true"><Search className="w-5 h-5 text-slate-400 dark:text-slate-500" /></span>
          <label htmlFor="global-search-input" className="sr-only">
            Search pages, tools and vocabulary
          </label>
          {/* type="text" (not "search"): the native clear-× of
              type="search" sat beside our close × as a duplicate,
              overlapping the ESC chip. One × only: Close search. */}
          <input
            id="global-search-input"
            aria-label="Search pages, tools and vocabulary"
            ref={inputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            role="combobox"
            aria-expanded={allItemsCount > 0}
            aria-controls="global-search-results"
            aria-activedescendant={allItemsCount > 0 ? `global-search-option-${selectedIndex}` : undefined}
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Find a feature or word — English or বাংলা অর্থ…"
            className="w-full pl-11 pr-16 sm:pr-28 py-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400"
          />
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            <kbd aria-hidden="true" className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-[10px] font-mono text-slate-400">
              ESC
            </kbd>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close search"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X aria-hidden="true" className="w-4 h-4" />
            </button>
          </div>
        </div>

        <p role="status" aria-live="polite" className="sr-only">
          {q
            ? `${allItemsCount} result${allItemsCount === 1 ? '' : 's'} for ${query}`
            : 'Quick actions and navigation'}
        </p>

        {/* Results Container */}
        <div id="global-search-results" role="listbox" aria-label="Search results" className="bs-success-stagger max-h-[60vh] overflow-y-auto space-y-4 pr-1">
          {/* Quick Action Commands */}
          {filteredCommands.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-2 py-0.5 flex items-center justify-between">
                <span>{q ? 'Features' : 'Start Here · Daily Sprint · Exam'}</span>
                <span className="text-[9px] lowercase font-normal">use ↑↓ to navigate, ↵ to run</span>
              </div>

              <div className="space-y-1">
                {filteredCommands.map((cmd, idx) => {
                  const Icon = cmd.icon;
                  const isSelected = selectedIndex === idx;

                  return (
                    <button
                      key={cmd.id}
                      id={`global-search-option-${idx}`}
                      role="option"
                      tabIndex={-1}
                      aria-selected={isSelected}
                      onClick={() => {
                        soundManager.playBeep(600, 0.04);
                        cmd.action();
                      }}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      className={`w-full p-2.5 rounded-2xl text-left transition flex items-center justify-between gap-3 border ${
                        isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 shadow-2xs'
                          : 'bg-white dark:bg-slate-800/40 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {cmd.title}
                            </span>
                            {cmd.badge && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300">
                                {cmd.badge}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {cmd.sub}
                          </div>
                        </div>
                      </div>

                      <ArrowRight
                        className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                          isSelected ? 'text-blue-600 dark:text-blue-400 translate-x-0.5' : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Lexical Matches */}
          {matchedVocab.length > 0 && (
            <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-2 py-0.5">
                Vocabulary, Phrases & Idioms ({matchedVocab.length})
              </div>

              <div className="space-y-1">
                {matchedVocab.map((item, idx) => {
                  const globalIdx = filteredCommands.length + idx;
                  const isSelected = selectedIndex === globalIdx;

                  return (
                    <button
                      key={item.id}
                      id={`global-search-option-${globalIdx}`}
                      role="option"
                      tabIndex={-1}
                      aria-selected={isSelected}
                      onClick={() => {
                        soundManager.playBeep(600, 0.04);
                        openVocabItem(item);
                      }}
                      onMouseEnter={() => setSelectedIndex(globalIdx)}
                      className={`w-full p-2.5 rounded-2xl text-left transition flex items-center justify-between gap-3 border ${
                        isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 shadow-2xs'
                          : 'bg-white dark:bg-slate-800/40 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                            {item.item}
                          </span>
                          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                            {item.category}
                          </span>
                        </div>
                        <div lang="bn" className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium truncate mt-0.5">
                          {item.banglaMeaning}
                        </div>
                      </div>

                      <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 shrink-0">
                        Open →
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {q && vocabState === 'loading' && (
            <div role="status" className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">
              Searching vocabulary, phrases &amp; idioms…
            </div>
          )}

          {q && vocabState === 'error' && (
            <div role="alert" className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
              <span>Vocabulary search could not load — page and tool results above still work.</span>
              <button
                type="button"
                onClick={() => setVocabRetry((n) => n + 1)}
                className="min-h-[44px] px-3 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer"
              >
                Retry vocabulary search
              </button>
            </div>
          )}

          {q && vocabState === 'ready' && matchedVocab.length === 0 && filteredCommands.length === 0 && (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-400">
                <Search className="w-5 h-5" />
              </div>
              <div className="font-bold text-slate-700 dark:text-slate-200">
                No matching tools or vocabulary found for "{query}".
              </div>
              <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                Try "word meaning", "sentence", "speaking partner", or a Bangla meaning like "<span lang="bn">কমানো</span>".
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
