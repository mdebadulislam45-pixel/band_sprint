import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { nextBlinkDelayMs, shouldBlink } from '../../utils/barnabyPosition';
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
  onHide?: () => void;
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
  onHide,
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

  // Blink even in the docked badge (lightweight rig has no internal blink),
  // respecting reduced-motion, sleep/focus and tab visibility.
  const [isBlinking, setIsBlinking] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (
      !shouldBlink({
        prefersReducedMotion: Boolean(reduced),
        isSleeping: isFocusModeActive,
        isHidden: typeof document !== 'undefined' ? document.hidden : false,
        isFocusMode: isFocusModeActive,
      })
    ) {
      setIsBlinking(false);
      return;
    }
    let cancelled = false;
    let startTimer: number | null = null;
    let endTimer: number | null = null;
    const schedule = (initial: boolean) => {
      startTimer = window.setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(true);
        endTimer = window.setTimeout(() => {
          if (cancelled) return;
          setIsBlinking(false);
          schedule(false);
        }, 320);
      }, nextBlinkDelayMs(initial));
    };
    schedule(true);
    return () => {
      cancelled = true;
      if (startTimer !== null) window.clearTimeout(startTimer);
      if (endTimer !== null) window.clearTimeout(endTimer);
    };
  }, [isFocusModeActive]);

  return (
    <div
      data-testid="floating-barnaby-docked"
      data-barnaby-overlay="true"
      data-barnaby-mode={isFocusModeActive ? 'focus' : mode}
      data-barnaby-focus-mode={isFocusModeActive ? 'true' : 'false'}
      data-barnaby-sleeping={isFocusModeActive ? 'true' : 'false'}
      data-barnaby-secondary-animations={isFocusModeActive ? 'hidden' : 'active'}
      data-barnaby-mood-machine={isFocusModeActive ? 'sleepy' : moodMachineMood}
      data-barnaby-dock-side={dockSide}
      data-barnaby-dragging={isDragging ? 'true' : 'false'}
      onPointerDown={(e) => {
        if (e.pointerType !== 'mouse' || e.button === 0) {
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {}
        }
        handlers.onPointerDown(e);
      }}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={(e) => {
        handlers.onPointerUp(e);
        try {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {}
      }}
      onPointerCancel={(e) => {
        handlers.onPointerCancel(e);
        try {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {}
      }}
      onDragStart={(e) => e.preventDefault()}
      style={{
        transform: `translate3d(${dragOffset.dx}px, ${dragOffset.dy}px, 0)`,
        right: 'calc(8px + env(safe-area-inset-right, 0px))',
      }}
      className={`fixed bottom-[74px] md:bottom-[8px] z-30 select-none ${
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
        style={{ touchAction: 'none' }}
        className={`relative w-10 h-10 rounded-full bg-[#134E41] dark:bg-[#0D3A30] border-2 ${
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
          isBlinking={isBlinking}
          lightweightBadge
          className="w-full h-full pointer-events-none"
          canvasClassName="w-full h-full border-0 shadow-none pointer-events-none"
          ariaLabel={
            isFocusModeActive ? 'Barnaby sleeping in Focus Mode' : 'Barnaby docked icon'
          }
        />
        {/* Eyelid blink overlay (lightweight rig branch has none of its own);
            anchors match the stand pose eye positions in BarnabyRig. */}
        {isBlinking && !isFocusModeActive && (
          <span
            aria-hidden="true"
            data-testid="barnaby-docked-blink-overlay"
            className="pointer-events-none absolute inset-0 z-10"
          >
            {[33.4, 45.4].map((cx) => (
              <svg
                key={cx}
                viewBox="0 0 24 20"
                preserveAspectRatio="none"
                className="barnaby-eyelid-blink pointer-events-none absolute"
                style={{
                  left: `${cx - 5}%`,
                  top: '22.5%',
                  width: '10%',
                  height: '8.5%',
                  transformOrigin: '50% 8%',
                }}
                fill="none"
              >
                <ellipse cx="12" cy="10" rx="11.6" ry="9.6" fill="#90D2C4" />
              </svg>
            ))}
          </span>
        )}
      </button>
      {onHide && (
        <button
          type="button"
          data-no-drag="true"
          data-testid="floating-barnaby-docked-dismiss"
          aria-label="Hide Barnaby for this session"
          title="Hide Barnaby for this session"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onHide();
          }}
          className="absolute -top-1.5 -right-1.5 z-30 flex h-5 w-5 items-center justify-center rounded-full border border-[#134E41]/25 bg-white/95 text-[#566664] shadow-sm transition hover:text-[#0E1F1E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] dark:border-[#1F8A70]/40 dark:bg-[#11201E]/95 dark:text-[#EEF3F1] cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};
