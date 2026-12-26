import React, { useState } from 'react';
import { Eye, StickyNote, Type, X } from 'lucide-react';

export type CDContrastTheme = 'standard' | 'yellow-on-black' | 'white-on-black';
export type CDTextScale = 'base' | 'lg' | 'xl';

export function getCDThemeClasses(theme: CDContrastTheme): {
  surface: string;
  panel: string;
  text: string;
  muted: string;
  border: string;
  input: string;
} {
  if (theme === 'yellow-on-black') {
    return {
      surface: 'bg-black text-[#FFF100]',
      panel: 'bg-[#0F0F0F] text-[#FFF100] border-[#FFF100]/60',
      text: 'text-[#FFF100]',
      muted: 'text-[#FFF100]/80',
      border: 'border-[#FFF100]/50',
      input: 'bg-[#171717] text-[#FFF100] border-[#FFF100] placeholder:text-[#FFF100]/50',
    };
  }
  if (theme === 'white-on-black') {
    return {
      surface: 'bg-[#0B0B0B] text-white',
      panel: 'bg-[#141414] text-white border-white/45',
      text: 'text-white',
      muted: 'text-slate-300',
      border: 'border-white/40',
      input: 'bg-[#1F1F1F] text-white border-white/60 placeholder:text-slate-400',
    };
  }
  return {
    surface: 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1]',
    panel: 'bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1F8A70]/35',
    text: 'text-[#0E1F1E] dark:text-white',
    muted: 'text-[#566664] dark:text-slate-400',
    border: 'border-[#D3DDDA] dark:border-[#1F8A70]/30',
    input: 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-white border-[#D3DDDA] dark:border-[#1F8A70]/35',
  };
}

export function getCDTextScaleClass(scale: CDTextScale): string {
  if (scale === 'xl') return 'text-lg leading-relaxed';
  if (scale === 'lg') return 'text-base leading-relaxed';
  return 'text-sm leading-relaxed';
}

interface CDExamToolkitBarProps {
  theme: CDContrastTheme;
  onThemeChange: (t: CDContrastTheme) => void;
  textScale: CDTextScale;
  onTextScaleChange: (s: CDTextScale) => void;
  notes?: string;
  onNotesChange?: (val: string) => void;
}

export const CDExamToolkitBar: React.FC<CDExamToolkitBarProps> = ({
  theme,
  onThemeChange,
  textScale,
  onTextScaleChange,
  notes = '',
  onNotesChange,
}) => {
  const [notesOpen, setNotesOpen] = useState(false);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
            <span className="font-semibold text-[#566664] dark:text-slate-400 hidden sm:inline">
              Contrast:
            </span>
            <div className="inline-flex rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 overflow-hidden">
              {(
                [
                  { id: 'standard', label: 'Std' },
                  { id: 'yellow-on-black', label: 'Y/B' },
                  { id: 'white-on-black', label: 'W/B' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onThemeChange(opt.id)}
                  className={`min-h-11 px-2.5 py-1 text-[11px] font-mono font-bold cursor-pointer whitespace-nowrap transition ${
                    theme === opt.id
                      ? 'bg-[#0F4C45] text-white'
                      : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <Type className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
            <span className="font-semibold text-[#566664] dark:text-slate-400 hidden sm:inline">
              Size:
            </span>
            <div className="inline-flex rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/30 overflow-hidden">
              {(
                [
                  { id: 'base', label: 'A' },
                  { id: 'lg', label: 'A+' },
                  { id: 'xl', label: 'A++' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onTextScaleChange(opt.id)}
                  className={`min-h-11 px-2.5 py-1 text-[11px] font-mono font-bold cursor-pointer whitespace-nowrap transition ${
                    textScale === opt.id
                      ? 'bg-[#0F4C45] text-white'
                      : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {onNotesChange && (
          <button
            type="button"
            onClick={() => setNotesOpen((v) => !v)}
            className={`min-h-11 px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition ${
              notesOpen
                ? 'bg-[#F4A62A] border-[#F4A62A] text-[#0E1F1E]'
                : 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#6EE7B7]'
            }`}
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>{notesOpen ? 'Hide Notes' : 'Scratchpad Notes'}</span>
          </button>
        )}
      </div>

      {notesOpen && onNotesChange && (
        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-[#1A2420] border border-amber-300/70 dark:border-[#F4A62A]/40 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-amber-900 dark:text-[#F4A62A]">
            <span>CD-IELTS Digital Scratchpad (notes stay local to your session)</span>
            <button
              type="button"
              onClick={() => setNotesOpen(false)}
              className="p-0.5 cursor-pointer"
              aria-label="Close scratchpad notes"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => onNotesChange(e.target.value)}
            placeholder="Jot down keywords, paragraph summaries, or listening clues..."
            className="w-full min-w-0 max-w-full rounded-lg bg-white dark:bg-[#0B1514] border border-amber-200 dark:border-[#1F8A70]/30 p-2.5 text-base text-[#0E1F1E] dark:text-white focus:outline-none focus:border-[#0F4C45] sm:text-xs"
          />
        </div>
      )}
    </div>
  );
};
