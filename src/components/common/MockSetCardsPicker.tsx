import React from 'react';
import { CheckCircle2, FileText } from 'lucide-react';

export interface MockSetCardItem {
  id: string;
  title: string;
  format?: string;
  badge?: string;
  level?: string;
  questionCount?: number;
  draftSummary?: string | null;
}

interface MockSetCardsPickerProps {
  items: MockSetCardItem[];
  selectedId: string;
  onSelect: (id: string) => void;
  variant?: 'practice' | 'exam';
  columns?: 1 | 2;
  testIdPrefix?: string;
}

export const MockSetCardsPicker: React.FC<MockSetCardsPickerProps> = ({
  items,
  selectedId,
  onSelect,
  variant = 'practice',
  columns = 2,
  testIdPrefix = 'mock-set-card',
}) => {
  const isExam = variant === 'exam';

  return (
    <div
      className={`grid grid-cols-1 ${columns === 2 ? 'sm:grid-cols-2' : ''} gap-2`}
      role="radiogroup"
      aria-label="Test paper selection"
    >
      {items.map((item) => {
        const isSelected = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            data-testid={`${testIdPrefix}-${item.id}`}
            onClick={() => onSelect(item.id)}
            className={`min-h-[56px] p-3.5 border text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-xs motion-reduce:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 cursor-pointer flex items-start justify-between gap-2.5 ${
              isExam
                ? isSelected
                  ? 'rounded bg-[#EFF6FF] border-[#0066CC] text-[#0F172A] focus-visible:ring-[#0066CC]'
                  : 'rounded bg-[#F8FAFC] hover:bg-white border-[#CBD5E1] text-[#1E293B] focus-visible:ring-[#0066CC]'
                : isSelected
                ? 'rounded-xl bg-[#0F4C45] text-white border-[#0F4C45] focus-visible:ring-[#F4A62A]'
                : 'rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-white border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A]'
            }`}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <FileText
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isExam
                      ? isSelected
                        ? 'text-[#0066CC]'
                        : 'text-[#475569]'
                      : isSelected
                      ? 'text-[#F4A62A]'
                      : 'text-[#0F4C45] dark:text-[#6EE7B7]'
                  }`}
                />
                <span className="text-xs font-bold truncate">{item.title}</span>
              </div>

              <div
                className={`text-[11px] font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
                  isExam
                    ? 'text-[#475569]'
                    : isSelected
                    ? 'text-white/80'
                    : 'text-[#566664] dark:text-slate-400'
                }`}
              >
                {item.format && <span>{item.format}</span>}
                <span>· {item.questionCount ?? 40} Qs</span>
                {item.draftSummary && (
                  <span
                    className={`font-bold ${
                      isExam
                        ? 'text-amber-700'
                        : isSelected
                        ? 'text-[#F4A62A]'
                        : 'text-amber-700 dark:text-[#F4A62A]'
                    }`}
                  >
                    · {item.draftSummary}
                  </span>
                )}
              </div>
            </div>

            {isSelected && (
              <CheckCircle2
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  isExam ? 'text-[#0066CC]' : 'text-[#F4A62A]'
                }`}
              />
            )}
          </button>
        );
      })}
    </div>
  );
};
