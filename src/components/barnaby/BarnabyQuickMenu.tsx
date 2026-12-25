import React, { useEffect, useState } from 'react';
import { Award, CalendarCheck2, EyeOff, HelpCircle, Mic, Moon, Sparkles, Target } from 'lucide-react';
import type { BarnabyDrawerTab } from '../BarnabyTutorDrawer';
import {
  placeBubble,
  readSafeAreaInsets,
  readVisualViewport,
  type BarnabyViewportLike,
} from '../../utils/barnabyPosition';

export interface BarnabyQuickMenuProps {
  menuRef: React.RefObject<HTMLDivElement | null>;
  anchorPos: { x: number; y: number; size: number; width?: number; height?: number };
  dueMistakesCount: number;
  topWeakness?: string | null;
  onHint?: () => void;
  onStudyPlan?: () => void;
  onOpenDrawerTab: (tab: BarnabyDrawerTab) => void;
  onNavigateDrill: () => void;
  onOpenBadges: () => void;
  onEnableFocusMode: () => void;
  onMinimize: () => void;
}

export const BarnabyQuickMenu: React.FC<BarnabyQuickMenuProps> = ({
  menuRef,
  anchorPos,
  dueMistakesCount,
  topWeakness,
  onHint,
  onStudyPlan,
  onOpenDrawerTab,
  onNavigateDrill,
  onOpenBadges,
  onEnableFocusMode,
  onMinimize,
}) => {
  const [viewport, setViewport] = useState<BarnabyViewportLike>(() => readVisualViewport());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setViewport(readVisualViewport());
    sync();
    window.addEventListener('resize', sync, { passive: true });
    window.addEventListener('orientationchange', sync, { passive: true });
    window.visualViewport?.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.visualViewport?.removeEventListener('resize', sync);
    };
  }, []);

  const anchorWidth = anchorPos.width ?? anchorPos.size;
  const anchorHeight = anchorPos.height ?? anchorPos.size;
  const placed = placeBubble({
    anchor: {
      left: anchorPos.x,
      top: anchorPos.y,
      right: anchorPos.x + anchorWidth,
      bottom: anchorPos.y + anchorHeight,
    },
    bubble: { width: 232, height: 390 },
    viewport,
    insets: readSafeAreaInsets(),
    minTop: 64,
    bottomClearance: viewport.width < 768 ? 96 : 12,
  });
  const screenPos = { x: placed.x, y: placed.y };

  return (
  <div
    ref={menuRef}
    role="menu"
    aria-label="Barnaby Quick Actions"
    data-testid="floating-barnaby-quick-menu"
    data-barnaby-overlay="true"
    style={{ transform: `translate3d(${screenPos.x}px, ${screenPos.y}px, 0)` }}
    className="fixed left-0 top-0 z-40 w-[232px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-140px)] overflow-y-auto rounded-2xl bg-white dark:bg-[#11201E] border border-[#134E41]/18 dark:border-[#1F8A70]/35 shadow-xl p-1.5 space-y-0.5"
  >
    <button
      type="button"
      role="menuitem"
      data-testid="floating-barnaby-hint-action"
      onClick={() => (onHint ? onHint() : onOpenDrawerTab('coach'))}
      className="w-full flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-medium text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer"
    >
      <HelpCircle className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#6EE7B7] shrink-0" />
      <span className="truncate">Hint — show me the answer</span>
    </button>
    <button
      type="button"
      role="menuitem"
      data-testid="floating-barnaby-study-plan-action"
      onClick={() => (onStudyPlan ? onStudyPlan() : onOpenDrawerTab('coach'))}
      className="w-full flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-medium text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer"
    >
      <CalendarCheck2 className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#6EE7B7] shrink-0" />
      <span className="truncate">My study plan</span>
    </button>
    <button
      type="button"
      role="menuitem"
      onClick={() => onOpenDrawerTab('warmup')}
      className="w-full flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-medium text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer"
    >
      <Mic className="w-3.5 h-3.5 text-[#F4A62A] shrink-0" />
      <span className="truncate">60s Speaking Warm-Up</span>
    </button>
    <button
      type="button"
      role="menuitem"
      onClick={onNavigateDrill}
      className="w-full flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-medium text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer"
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <Target className="w-3.5 h-3.5 text-[#1F8A70] shrink-0" />
        <span className="truncate">
          {dueMistakesCount > 0
            ? 'Review Mistakes'
            : topWeakness
            ? `Drill ${topWeakness}`
            : 'Targeted Drill'}
        </span>
      </span>
      {dueMistakesCount > 0 && (
        <span className="font-mono text-[10px] font-bold text-[#9A630B] dark:text-[#F4A62A] tabular-nums shrink-0">
          {dueMistakesCount}
        </span>
      )}
    </button>
    <button
      type="button"
      role="menuitem"
      onClick={() => onOpenDrawerTab('flair')}
      className="w-full flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-medium text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer"
    >
      <Award className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
      <span className="truncate">Flair Locker</span>
    </button>
    <button
      type="button"
      role="menuitem"
      onClick={onOpenBadges}
      className="w-full flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-medium text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer"
    >
      <Sparkles className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
      <span className="truncate">Badges &amp; Animations</span>
    </button>
    <div className="my-1 border-t border-[#134E41]/10 dark:border-[#1F8A70]/25" />
    <button
      type="button"
      role="menuitem"
      data-testid="floating-barnaby-menu-focus-toggle"
      onClick={onEnableFocusMode}
      className="w-full flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-medium text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer"
    >
      <Moon className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
      <span className="truncate">Focus Mode (Static Sleep)</span>
    </button>
    <button
      type="button"
      role="menuitem"
      onClick={onMinimize}
      className="w-full flex items-center gap-2.5 min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-medium text-[#566664] dark:text-slate-400 hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] hover:text-[#0E1F1E] dark:hover:text-white transition-colors cursor-pointer"
    >
      <EyeOff className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate">Quiet mode (dock)</span>
    </button>
  </div>
  );
};
