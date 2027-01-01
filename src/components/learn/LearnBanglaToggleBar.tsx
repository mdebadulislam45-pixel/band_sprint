import React from 'react';
import { Languages } from 'lucide-react';
import { soundManager } from '../../utils/audioEffects';

interface LearnBanglaToggleBarProps {
  showBangla: boolean;
  onToggle: () => void;
  compact?: boolean;
  title?: string;
  subtitle?: string;
}

export const LearnBanglaToggleBar: React.FC<LearnBanglaToggleBarProps> = ({
  showBangla,
  onToggle,
  compact = false,
  title = 'Bangla Explanation Layer (বাংলা ব্যাখ্যা)',
  subtitle = 'English content stays intact. Toggle Bangla explanations and Bangladeshi mistake alerts on or off.'
}) => {
  return (
    <div
      data-testid="learn-bangla-toggle-bar"
      className={`rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/35 bg-[#F7F9F8] dark:bg-[#0B1514] flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
        compact ? 'px-4 py-3' : 'px-4 sm:px-5 py-3.5'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#6EE7B7] shrink-0">
          <Languages className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            {title}
          </div>
          {!compact && (
            <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={showBangla}
        data-testid="learn-bangla-toggle-btn"
        onClick={() => {
          soundManager.playBeep(showBangla ? 480 : 620, 0.04);
          onToggle();
        }}
        className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer border transition ${
          showBangla
            ? 'bg-[#0F4C45] hover:bg-[#0B3833] text-white border-[#0F4C45]'
            : 'bg-white dark:bg-[#11201E] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1F8A70]/35'
        }`}
      >
        <span
          className={`w-2 h-2 rounded-full ${
            showBangla ? 'bg-[#F4A62A]' : 'bg-[#566664]/45 dark:bg-slate-500'
          }`}
        />
        <span>{showBangla ? <><span lang="bn">বাংলা ব্যাখ্যা: চালু</span>{" (ON)"}</> : <><span lang="bn">বাংলা ব্যাখ্যা: বন্ধ</span>{" (OFF)"}</>}</span>
      </button>
    </div>
  );
};
