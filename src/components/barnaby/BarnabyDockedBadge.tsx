import React from 'react';
import { BarnabyRig } from '../BarnabyRig';
import { useBarnabyDragPhysics } from '../../hooks/useBarnabyDragPhysics';
import { DOCKED_POS_STORAGE_KEY } from './barnabyFloatingConfig';
import type { BarnabyExpression, BarnabyMode, BarnabyVisibilitySetting } from '../../types/barnaby';

export interface BarnabyDockedBadgeProps {
  isFocusMode: boolean;
  isFocusModeActive: boolean;
  mode: BarnabyMode;
  expression: BarnabyExpression;
  moodMachineMood: string;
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
  visibility,
  hasPerformanceFlair,
  onActivate,
}) => {
  const resetRef = React.useRef<() => void>(() => {});
  const { dragOffset, dockSide, isDragging, resetToSafeCorner, handlers } =
    useBarnabyDragPhysics({
      characterSize: 40,
      mobileCharacterSize: 40,
      desktopBottomOffset: 8,
      desktopRightOffset: 8,
      mobileBottomOffset: 74,
      mobileRightOffset: 8,
      minTop: 72,
      storageKey: DOCKED_POS_STORAGE_KEY,
      onSingleTap: onActivate,
      onDoubleTap: () => resetRef.current(),
    });
  resetRef.current = resetToSafeCorner;

  return (
    <div
      data-testid="floating-barnaby-docked"
      data-barnaby-mode={isFocusModeActive ? 'focus' : mode}
      data-barnaby-focus-mode={isFocusModeActive ? 'true' : 'false'}
      data-barnaby-sleeping={isFocusModeActive ? 'true' : 'false'}
      data-barnaby-secondary-animations={isFocusModeActive ? 'hidden' : 'active'}
      data-barnaby-mood-machine={isFocusModeActive ? 'sleepy' : moodMachineMood}
      data-barnaby-dock-side={dockSide}
      data-barnaby-dragging={isDragging ? 'true' : 'false'}
      onPointerDown={handlers.onPointerDown}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      style={{
        transform: `translate3d(${dragOffset.dx}px, ${dragOffset.dy}px, 0)`,
        touchAction: 'none',
      }}
      className={`fixed right-[8px] bottom-[74px] md:right-[8px] md:bottom-[8px] z-30 select-none ${
        isFocusModeActive ? 'barnaby-anim-paused barnaby-focus-static' : ''
      }`}
    >
      <button
        type="button"
        data-testid="floating-barnaby-crest-badge"
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onActivate();
          }
        }}
        aria-label={
          isFocusMode
            ? 'Exit Focus Mode and wake Barnaby'
            : isFocusModeActive
            ? 'Barnaby sleeping in timed focus mode. Tap to open tutor drawer.'
            : visibility === 'minimal_badge'
            ? 'Open Ask Barnaby tutor drawer'
            : 'Wake floating Barnaby companion (drag to move)'
        }
        title={
          isFocusMode
            ? 'Focus Mode active (sleeping) · Click to wake Barnaby'
            : isFocusModeActive
            ? 'Focus Mode (sleeping) · Click for quick hint'
            : 'Ask Barnaby · Drag to reposition'
        }
        className={`w-10 h-10 rounded-full bg-[#134E41] dark:bg-[#0D3A30] border-2 ${
          isFocusModeActive
            ? 'border-[#F59E0B]/55 shadow-[0_4px_12px_rgba(19,78,65,0.22)] opacity-90'
            : 'border-[#F59E0B]/85 shadow-[0_8px_22px_rgba(19,78,65,0.34)] hover:scale-105 hover:border-[#FDE68A] transition-transform'
        } flex items-center justify-center overflow-hidden ${
          isDragging ? 'cursor-grabbing' : 'cursor-pointer'
        } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]`}
      >
        <BarnabyRig
          expression={isFocusModeActive ? 'sleepy' : expression}
          mode={isFocusModeActive ? 'focus' : mode}
          isSleeping={isFocusModeActive}
          hasPerformanceFlair={isFocusModeActive ? false : hasPerformanceFlair}
          interactive={false}
          lightweightBadge
          className="w-full h-full pointer-events-none"
          canvasClassName="w-full h-full border-0 shadow-none pointer-events-none"
          ariaLabel={
            isFocusModeActive ? 'Barnaby sleeping in Focus Mode' : 'Barnaby docked icon'
          }
        />
      </button>
    </div>
  );
};
