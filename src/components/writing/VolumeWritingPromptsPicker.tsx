import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, PenTool, Search } from 'lucide-react';
import { getVolumeCompanionPrompts } from '../../data/volumePrompts10to21';
import { PRACTICE_VOLUME_LIST } from '../../data/practicePapers10to21';
import {
  loadWritingVolumeSelection,
  saveWritingVolumeSelection,
} from '../../utils/practiceLabDrafts';

export type WritingPromptCategory = 'task2' | 'task1_ac' | 'task1_gt';

export interface SelectedWritingVolumePrompt {
  volume: number;
  year: number;
  category: WritingPromptCategory;
  taskNumber: 1 | 2;
  format: 'Academic' | 'General Training';
  promptText: string;
  promptId: string;
}

interface VolumeWritingPromptsPickerProps {
  onLoadInSandbox: (item: SelectedWritingVolumePrompt) => void;
  onOpenInExamRoom: (item: SelectedWritingVolumePrompt) => void;
  activePromptId?: string;
}

const CATEGORY_TABS: Array<{ id: WritingPromptCategory; label: string }> = [
  { id: 'task2', label: 'Task 2 Essays' },
  { id: 'task1_ac', label: 'Academic Task 1' },
  { id: 'task1_gt', label: 'General Training Letters' },
];

export const VolumeWritingPromptsPicker: React.FC<VolumeWritingPromptsPickerProps> = ({
  onLoadInSandbox,
  onOpenInExamRoom,
  activePromptId,
}) => {
  const [initialSel] = useState(() => loadWritingVolumeSelection());
  const [category, setCategory] = useState<WritingPromptCategory>(initialSel.taskCategory);
  const [selectedVol, setSelectedVol] = useState<number>(initialSel.volume);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  const cards = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return PRACTICE_VOLUME_LIST.map((vol) => {
      const p = getVolumeCompanionPrompts(vol);
      const promptText =
        category === 'task2'
          ? p.writingTask2
          : category === 'task1_ac'
          ? p.writingTask1Academic
          : p.writingTask1General;
      const taskNumber: 1 | 2 = category === 'task2' ? 2 : 1;
      const format: 'Academic' | 'General Training' =
        category === 'task1_gt' ? 'General Training' : 'Academic';
      const promptId = `vol_${vol}_${category}`;
      return {
        volume: vol,
        year: p.year,
        category,
        taskNumber,
        format,
        promptText,
        promptId,
      };
    }).filter((item) => {
      if (!query) return true;
      return (
        item.promptText.toLowerCase().includes(query) ||
        `vol ${item.volume}`.includes(query) ||
        `volume ${item.volume}`.includes(query) ||
        String(item.year).includes(query)
      );
    });
  }, [category, searchQuery]);

  const activeCard =
    cards.find((c) => c.volume === selectedVol) ||
    cards[0] || {
      volume: 21,
      year: 2026,
      category,
      taskNumber: category === 'task2' ? (2 as const) : (1 as const),
      format: category === 'task1_gt' ? ('General Training' as const) : ('Academic' as const),
      promptText: getVolumeCompanionPrompts(21).writingTask2,
      promptId: `vol_21_${category}`,
    };

  const handleCategoryChange = (next: WritingPromptCategory) => {
    setCategory(next);
    saveWritingVolumeSelection({
      volume: selectedVol,
      taskCategory: next,
      updatedAt: Date.now(),
    });
  };

  const handlePickCard = (item: SelectedWritingVolumePrompt) => {
    setSelectedVol(item.volume);
    saveWritingVolumeSelection({
      volume: item.volume,
      taskCategory: item.category,
      updatedAt: Date.now(),
    });
    onLoadInSandbox(item);
  };

  return (
    <section
      data-testid="writing-volumes-10-21-picker"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-xs font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#4DB6A4] font-semibold">
            Writing Prompt Library · 36 original practice tasks (not Cambridge volumes)
          </div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            Pick a Practice Prompt
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Selected: Practice Set {activeCard.volume} · {activeCard.format} · Part{' '}
            {activeCard.taskNumber}
            {category === 'task1_ac' ? ' · Needs chart — visual not included, prompt study only' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="writing-volumes-toggle-btn"
            onClick={() => setIsExpanded((v) => !v)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0E1F1E] dark:text-white cursor-pointer whitespace-nowrap"
          >
            {isExpanded ? 'Hide Practice Set Grid' : 'Browse All 12 Practice Sets'}
          </button>

          <button
            type="button"
            data-testid="writing-volumes-open-exam-btn"
            onClick={() => onOpenInExamRoom(activeCard)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition"
          >
            <span>Open Practice Set {activeCard.volume} in Writing Practice</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Category Switcher + Quick Active Preview */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Writing Prompt Category"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] overflow-x-auto"
        >
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`writing-vol-cat-${tab.id}`}
                onClick={() => handleCategoryChange(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                  active
                    ? 'bg-[#0F4C45] text-white'
                    : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {isExpanded && (
          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[#566664] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search topic or practice set..."
              aria-label="Search Writing Prompts"
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-xs text-[#0E1F1E] dark:text-white outline-none focus:border-[#0F4C45]"
            />
          </div>
        )}
      </div>

      {/* Quick Spotlight Card when collapsed */}
      {!isExpanded && (
        <div className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="text-[11px] font-mono text-[#566664] dark:text-slate-400 flex flex-wrap items-center gap-1.5 tabular-nums">
              <span className="font-semibold text-[#0F4C45] dark:text-[#F4A62A]">
                Vol {activeCard.volume}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeCard.year}</span>
              <span aria-hidden="true">·</span>
              <span>{activeCard.format}</span>
              <span aria-hidden="true">·</span>
              <span>Task {activeCard.taskNumber}</span>
            </div>
            <p className="text-xs sm:text-sm text-[#0E1F1E] dark:text-slate-200 leading-relaxed line-clamp-2">
              {activeCard.promptText}
            </p>
          </div>

          <button
            type="button"
            data-testid="writing-vol-load-active-btn"
            onClick={() => handlePickCard(activeCard)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Load Into Sandbox</span>
          </button>
        </div>
      )}

      {/* Expandable 12-Volume Cards Grid */}
      {isExpanded && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[380px] overflow-y-auto pr-0.5">
          {cards.length === 0 ? (
            <div className="sm:col-span-2 lg:col-span-3 p-6 text-center text-xs text-[#566664] dark:text-slate-400">
              No prompts matched &ldquo;{searchQuery}&rdquo;. Try another keyword or clear the search.
            </div>
          ) : (
            cards.map((item) => {
              const isSelected =
                item.promptId === activePromptId ||
                (item.volume === selectedVol && item.category === category);
              return (
                <div
                  key={item.promptId}
                  data-testid={`writing-vol-card-${item.volume}`}
                  className={`p-3.5 rounded-xl border transition flex flex-col justify-between gap-3 ${
                    isSelected
                      ? 'bg-[#EEF3F1] dark:bg-[#162724] border-[#0F4C45] dark:border-[#4DB6A4]'
                      : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#566664] dark:text-slate-400">
                      <span className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                        Vol {item.volume} · {item.year}
                      </span>
                      <span className="flex items-center gap-1">
                        <span>{item.format === 'General Training' ? 'GT' : 'AC'}</span>
                        {isSelected && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#4DB6A4]" />
                        )}
                      </span>
                    </div>
                    <p className="text-xs text-[#0E1F1E] dark:text-slate-200 leading-relaxed line-clamp-3">
                      {item.promptText}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handlePickCard(item)}
                      className="flex-1 min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-[11px] font-bold cursor-pointer transition whitespace-nowrap"
                    >
                      Load Sandbox
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVol(item.volume);
                        saveWritingVolumeSelection({
                          volume: item.volume,
                          taskCategory: item.category,
                          updatedAt: Date.now(),
                        });
                        onOpenInExamRoom(item);
                      }}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] text-[#0E1F1E] dark:text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      title={`Open Vol ${item.volume} as CD Exam Mock Test`}
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>Exam</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
};
