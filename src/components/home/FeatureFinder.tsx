import React, { useMemo, useState } from 'react';
import { ArrowRight, Compass, Search, X } from 'lucide-react';
import {
  FEATURE_GROUPS,
  FINDER_FEATURES,
  searchFeatures,
  type FeatureGroupId
} from '../../navigation/featureCatalog';
import { prefetchRoute } from '../../router/useAppRouter';

const tourKey = (userId?: string | null) =>
  `bandsprint_start_here_dismissed_${userId || 'guest'}`;

/**
 * "Find a feature" — every BandSprint feature, grouped in plain
 * language with Bangla subtitles, one tap each, no duplicates.
 * The catalog is the same one search and navigation use.
 */
export const FeatureFinder: React.FC<{
  userId?: string | null;
  onNavigate: (path: string) => void;
}> = ({ userId, onNavigate }) => {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<FeatureGroupId | 'all'>('all');
  const [tourDismissed, setTourDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(tourKey(userId)) === '1';
    } catch {
      return false;
    }
  });

  const dismissTour = () => {
    setTourDismissed(true);
    try {
      localStorage.setItem(tourKey(userId), '1');
    } catch { /* storage unavailable: dismiss for this session */ }
  };
  const reopenTour = () => {
    setTourDismissed(false);
    try {
      localStorage.removeItem(tourKey(userId));
    } catch { /* ignore */ }
  };

  const visible = useMemo(() => {
    if (query.trim()) return searchFeatures(query, 60).filter((entry) => !entry.hub);
    return group === 'all'
      ? FINDER_FEATURES
      : FINDER_FEATURES.filter((entry) => entry.group === group);
  }, [query, group]);

  const steps = [
    { label: '1 · Daily Sprint', bangla: 'আজকের অনুশীলন', path: '/learn/daily-sprint' },
    { label: '2 · Practice a skill', bangla: 'একটি স্কিল অনুশীলন', path: '/practice' },
    { label: '3 · Full Mock Test', bangla: 'পূর্ণ মক পরীক্ষা', path: '/practice/mock-tests' }
  ];

  return (
    <section
      data-testid="feature-finder"
      aria-label="Find a feature"
      className="rounded-lg bg-white dark:bg-[#11201E] border border-[#A9C2BB] dark:border-[#1F8A70]/60 p-4 sm:p-5 space-y-4 min-w-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <h2 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white flex items-center gap-2">
            <Compass className="w-5 h-5 shrink-0 text-[#0F4C45] dark:text-[#F4A62A]" aria-hidden />
            Find a feature
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400 mt-0.5">
            Everything in BandSprint, grouped. <span lang="bn">সব ফিচার এক জায়গায়।</span>
          </p>
        </div>
        {tourDismissed && (
          <button
            type="button"
            onClick={reopenTour}
            className="min-h-[44px] px-3 rounded-md text-xs font-bold text-[#0F4C45] dark:text-[#F4A62A] hover:bg-[#EEF3F1] dark:hover:bg-[#0B1514] cursor-pointer"
          >
            Start here guide
          </button>
        )}
      </div>

      {!tourDismissed && (
        <div
          data-testid="start-here-tour"
          className="rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-3 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#0E1F1E] dark:text-white">
              Start here <span lang="bn" className="font-medium text-[#566664] dark:text-slate-400">· এখান থেকে শুরু করুন</span>
            </p>
            <button
              type="button"
              onClick={dismissTour}
              aria-label="Dismiss start here guide"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md text-[#566664] dark:text-slate-400 hover:text-[#0E1F1E] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {steps.map((step) => (
              <button
                key={step.path}
                type="button"
                onClick={() => onNavigate(step.path)}
                onMouseEnter={() => prefetchRoute(step.path)}
                onFocus={() => prefetchRoute(step.path)}
                className="min-h-[44px] px-3 py-2 rounded-md bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-left cursor-pointer hover:border-[#0F4C45] dark:hover:border-[#F4A62A]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]"
              >
                <span className="block text-xs font-bold text-[#0E1F1E] dark:text-white">{step.label}</span>
                <span lang="bn" className="block text-[11px] text-[#566664] dark:text-slate-400">{step.bangla}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <label className="relative block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#566664]" aria-hidden />
        <input
          type="text"
          inputMode="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search features — try “word meaning”, “sentence”, “বানান”…"
          aria-label="Search features"
          className="w-full min-h-[44px] rounded-md border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-[#F7F9F8] dark:bg-[#0B1514] pl-9 pr-3 text-base sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
        />
      </label>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Feature groups">
        <button
          type="button"
          aria-pressed={group === 'all' && !query}
          onClick={() => { setGroup('all'); setQuery(''); }}
          className={`min-h-[44px] px-3 rounded-full text-xs font-bold cursor-pointer ${group === 'all' && !query ? 'bg-[#0F4C45] text-white' : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300'}`}
        >
          All
        </button>
        {FEATURE_GROUPS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={group === item.id && !query}
            onClick={() => { setGroup(item.id); setQuery(''); }}
            className={`min-h-[44px] px-3 rounded-full text-xs font-bold cursor-pointer ${group === item.id && !query ? 'bg-[#0F4C45] text-white' : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="text-xs text-[#566664] dark:text-slate-400 py-4 text-center" role="status">
          No feature matches “{query}”. Try “word meaning”, “sentence” or <span lang="bn">“বানান”</span>.
        </p>
      ) : (
        FEATURE_GROUPS.map((item) => {
          const entries = visible.filter((entry) => entry.group === item.id);
          if (entries.length === 0) return null;
          return (
            <div key={item.id} className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F4C45] dark:text-[#F4A62A]">
                {item.label} <span lang="bn" className="normal-case font-medium text-[#566664] dark:text-slate-400">· {item.bangla}</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {entries.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    data-feature-path={entry.path}
                    onClick={() => onNavigate(entry.path)}
                    onMouseEnter={() => prefetchRoute(entry.path)}
                    onFocus={() => prefetchRoute(entry.path)}
                    className="min-h-[44px] min-w-0 px-3 py-2.5 rounded-md border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-[#F7F9F8] dark:bg-[#0B1514] text-left cursor-pointer hover:border-[#0F4C45] dark:hover:border-[#F4A62A]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-[#0E1F1E] dark:text-white break-words">{entry.label}</span>
                      <span lang="bn" className="block text-[11px] text-[#566664] dark:text-slate-400 break-words">{entry.bangla}</span>
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[#0F4C45] dark:text-[#F4A62A]" aria-hidden />
                  </button>
                ))}
              </div>
            </div>
          );
        })
      )}
    </section>
  );
};
