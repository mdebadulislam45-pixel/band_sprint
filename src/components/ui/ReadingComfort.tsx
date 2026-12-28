import React, { useState } from 'react';

export type ReadingTone = 'paper' | 'sepia';

/**
 * Reading comfort wrapper: 65–72ch measure, relaxed leading, and an
 * optional sepia tone for long passages (CSS in index.css:
 * .bs-reading / .bs-reading--sepia). Tone is local state unless the
 * parent controls it; nothing is persisted here, so exam surfaces
 * that must stay paper-white simply never mount the toggle.
 */
export const ReadingComfort: React.FC<{
  children: React.ReactNode;
  tone?: ReadingTone;
  showToneToggle?: boolean;
  className?: string;
}> = ({ children, tone: controlledTone, showToneToggle = false, className = '' }) => {
  const [tone, setTone] = useState<ReadingTone>('paper');
  const activeTone = controlledTone ?? tone;
  return (
    <div className={className}>
      {showToneToggle && controlledTone === undefined && (
        <div className="flex justify-end pb-2">
          <button
            type="button"
            aria-pressed={activeTone === 'sepia'}
            onClick={() => setTone(activeTone === 'sepia' ? 'paper' : 'sepia')}
            className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#11201E] text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7] transition cursor-pointer"
          >
            {activeTone === 'sepia' ? 'Sepia on' : 'Sepia'}
          </button>
        </div>
      )}
      <div className={`bs-reading${activeTone === 'sepia' ? ' bs-reading--sepia' : ''}`}>
        {children}
      </div>
    </div>
  );
};
