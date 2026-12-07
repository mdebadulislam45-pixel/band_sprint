import React from 'react';
import { BarnabyRig } from '../BarnabyRig';
import type { BarnabyExpression, BarnabyMode, BarnabyVisibilitySetting } from '../../types/barnaby';

export interface BarnabyDockedBadgeProps {
  isFocusMode: boolean;
  isFocusModeActive: boolean;
  mode: BarnabyMode;
  expression: BarnabyExpression;
  moodMachineMood: string;
  dockSide: string;
  visibility: BarnabyVisibilitySetting;
  hasPerformanceFlair: boolean;
  onActivate: () => void;
}

export const BarnabyDockedBadge: React.FC<BarnabyDockedBadgeProps> = ({
  isFocusMode,
  isFocusModeActive,
  mode,
  expression,
  moodMachineMood,
  dockSide,
  visibility,
  hasPerformanceFlair,
  onActivate,
}) => (
  <div
    data-testid="floating-barnaby-docked"
    data-barnaby-mode={isFocusModeActive ? 'focus' : mode}
    data-barnaby-focus-mode={isFocusModeActive ? 'true' : 'false'}
    data-barnaby-sleeping={isFocusModeActive ? 'true' : 'false'}
    data-barnaby-secondary-animations={isFocusModeActive ? 'hidden' : 'active'}
    data-barnaby-mood-machine={isFocusModeActive ? 'sleepy' : moodMachineMood}
    data-barnaby-dock-side={dockSide}
    className={`fixed right-[14px] bottom-[80px] md:right-[20px] md:bottom-[20px] z-30 select-none ${
      isFocusModeActive ? 'barnaby-anim-paused barnaby-focus-static' : ''
    }`}
  >
    <button
      type="button"
      data-testid="floating-barnaby-crest-badge"
      onClick={onActivate}
      aria-label={
        isFocusMode
          ? 'Exit Focus Mode and wake Barnaby'
          : isFocusModeActive
          ? 'Barnaby sleeping in timed focus mode. Tap to open tutor drawer.'
          : visibility === 'minimal_badge'
          ? 'Open Ask Barnaby tutor drawer'
          : 'Wake floating Barnaby companion'
      }
      title={
        isFocusMode
          ? 'Focus Mode active (sleeping) · Click to wake Barnaby'
          : isFocusModeActive
          ? 'Focus Mode (sleeping) · Click for quick hint'
          : 'Ask Barnaby'
      }
      className={`w-11 h-11 rounded-full bg-[#134E41] dark:bg-[#0D3A30] border-2 ${
        isFocusModeActive
          ? 'border-[#F59E0B]/55 shadow-[0_4px_12px_rgba(19,78,65,0.22)] opacity-90'
          : 'border-[#F59E0B]/85 shadow-[0_8px_22px_rgba(19,78,65,0.34)] hover:scale-105 hover:border-[#FDE68A] transition-transform'
      } flex items-center justify-center overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]`}
    >
      <BarnabyRig
        expression={isFocusModeActive ? 'sleepy' : expression}
        mode={isFocusModeActive ? 'focus' : mode}
        isSleeping={isFocusModeActive}
        hasPerformanceFlair={isFocusModeActive ? false : hasPerformanceFlair}
        interactive={false}
        lightweightBadge
        className="w-full h-full"
        canvasClassName="w-full h-full border-0 shadow-none"
        ariaLabel={
          isFocusModeActive ? 'Barnaby sleeping in Focus Mode' : 'Barnaby docked icon'
        }
      />
    </button>
  </div>
);
