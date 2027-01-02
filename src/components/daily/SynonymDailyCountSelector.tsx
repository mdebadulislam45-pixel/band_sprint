import React from 'react';
import {
  SYNONYM_DAILY_COUNT_CHOICES,
  SynonymDailyCount
} from '../../utils/dailySprintProgressStore';

interface SynonymDailyCountSelectorProps {
  value: SynonymDailyCount;
  onChange: (count: SynonymDailyCount) => void;
  /** Dark hero surface (Synonyms page header) vs light card (hub). */
  dark?: boolean;
}

/**
 * "How many synonyms every day?" — 5/10/15/20/30, default 10.
 * Shared by the Daily Sprint hub and the Synonyms page so the choice
 * is the same setting in both places.
 */
export const SynonymDailyCountSelector: React.FC<SynonymDailyCountSelectorProps> = ({
  value,
  onChange,
  dark = false
}) => (
  <div
    role="group"
    aria-label="Synonyms per day"
    data-testid="synonym-daily-count-selector"
    className={`flex flex-wrap items-center gap-2 rounded-xl border p-2 ${
      dark
        ? 'bg-white/10 border-white/20'
        : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30'
    }`}
  >
    <span
      className={`text-xs font-bold px-1 ${dark ? 'text-white' : 'text-[#0E1F1E] dark:text-[#EEF3F1]'}`}
    >
      Synonyms per day · <span lang="bn">প্রতিদিন সমার্থক শব্দ</span>
    </span>
    <div className="flex flex-wrap gap-1">
      {SYNONYM_DAILY_COUNT_CHOICES.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={value === choice}
          data-testid={`synonym-count-${choice}`}
          onClick={() => onChange(choice)}
          className={`min-h-[44px] min-w-[44px] px-3 rounded-lg text-xs font-bold tabular-nums transition cursor-pointer ${
            value === choice
              ? 'bg-[#F4A62A] text-[#0B2522]'
              : dark
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'bg-[#EEF3F1] dark:bg-[#11201E] text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
          }`}
        >
          {choice}
        </button>
      ))}
    </div>
  </div>
);
