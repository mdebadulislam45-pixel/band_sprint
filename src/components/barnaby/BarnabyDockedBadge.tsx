import React, { Suspense, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { nextBlinkDelayMs, shouldBlink } from '../../utils/barnabyPosition';
import { BarnabyCrest } from '../common/BarnabyCrest';
import {
  BARNABY_BUILD_VERSION,
  clearLegacyBarnabyPositionKeys,
} from './barnabyFloatingConfig';
import type {
  BarnabyAnimationState,
  BarnabyExpression,
  BarnabyFelineBehavior,
  BarnabyMode,
  BarnabyMoodState,
  BarnabyVisibilitySetting,
} from '../../types/barnaby';

// The docked Barnaby is the living rig character (exact BarnabyRig pose
// assets: ears, tail, blink, mouth), not a static crest. The rig stays in
// its own lazy chunk — shared with the expanded branch — so it never
// enters the entry bundle; the crest is only the loading fallback.
const BarnabyRig = React.lazy(() =>
  import('../BarnabyRig').then((m) => ({ default: m.BarnabyRig }))
);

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
  /** Hover/focus wakes a resting Barnaby (Focus Mode excluded upstream). */
  onHoverWake?: () => void;
  /** Live state forwarded from FloatingBarnaby so the dock stays alive. */
  behavior?: BarnabyFelineBehavior;
  animationState?: BarnabyAnimationState;
  moodState?: BarnabyMoodState;
  isSpeaking?: boolean;
  isListening?: boolean;
  isThinking?: boolean;
  isSleeping?: boolean;
  isCelebrating?: boolean;
  prefersReducedMotion?: boolean;
  /** Obstacle-avoidance shift from the corner anchor (px). */
  dockOffset?: { dx: number; dy: number };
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
  onHoverWake,
  behavior = 'idle',
  animationState = 'idle',
  moodState = 'neutral',
  isSpeaking = false,
  isListening = false,
  isThinking = false,
  isSleeping = false,
  isCelebrating = false,
  prefersReducedMotion = false,
  dockOffset = { dx: 0, dy: 0 },
}) => {
  // Pure CSS corner anchor: no drag physics, no obstacle avoidance, no
  // persisted position. Legacy drag offsets are cleared on mount so a
  // stale barnaby_docked_pos_v1 can never detach the badge again.
  useEffect(() => {
    clearLegacyBarnabyPositionKeys();
  }, []);

  const sleeping = isFocusModeActive || isSleeping;

  // Blink in the dock, respecting reduced-motion, sleep/focus, tab
  // visibility and live reduced-motion changes.
  const [isBlinking, setIsBlinking] = useState(false);
  const [docHidden, setDocHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden
  );
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  useEffect(() => setReducedMotion(prefersReducedMotion), [prefersReducedMotion]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = () => setReducedMotion(Boolean(mq?.matches) || prefersReducedMotion);
    const onVis = () => setDocHidden(document.hidden);
    onMq();
    mq?.addEventListener?.('change', onMq);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      mq?.removeEventListener?.('change', onMq);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      !shouldBlink({
        prefersReducedMotion: reducedMotion,
        isSleeping: sleeping,
        isHidden: docHidden,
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
  }, [sleeping, isFocusModeActive, docHidden, reducedMotion]);

  // Click feedback: a short hop before/with activation (drawer-open and
  // minimal-badge taps keep the dock mounted, so the hop is visible).
  const [clickHop, setClickHop] = useState(false);
  const hopTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (hopTimerRef.current !== null) window.clearTimeout(hopTimerRef.current);
    },
    []
  );
  const handleActivate = () => {
    if (!reducedMotion && !sleeping) {
      setClickHop(true);
      if (hopTimerRef.current !== null) window.clearTimeout(hopTimerRef.current);
      hopTimerRef.current = window.setTimeout(() => setClickHop(false), 760);
    }
    onActivate();
  };

  const stageClass = reducedMotion
    ? ''
    : isCelebrating && !sleeping
    ? 'animate-barnaby-celebratory'
    : clickHop
    ? 'animate-barnaby-hop'
    : isThinking && !sleeping
    ? 'barnaby-rig-ponder'
    : '';

  return (
    <div
      data-testid="floating-barnaby-docked"
      data-barnaby-overlay="true"
      data-build-version={BARNABY_BUILD_VERSION}
      data-barnaby-mode={isFocusModeActive ? 'focus' : mode}
      data-barnaby-focus-mode={isFocusModeActive ? 'true' : 'false'}
      data-barnaby-sleeping={sleeping ? 'true' : 'false'}
      data-barnaby-secondary-animations={isFocusModeActive ? 'hidden' : 'active'}
      data-barnaby-mood-machine={isFocusModeActive ? 'sleepy' : moodMachineMood}
      data-barnaby-behavior={sleeping ? 'sleeping' : behavior}
      data-barnaby-speaking={isSpeaking && !sleeping ? 'true' : 'false'}
      data-barnaby-listening={isListening && !sleeping ? 'true' : 'false'}
      data-barnaby-thinking={isThinking && !sleeping ? 'true' : 'false'}
      data-barnaby-celebrating={isCelebrating && !sleeping ? 'true' : 'false'}
      data-barnaby-blinking={isBlinking && !sleeping ? 'true' : 'false'}
      data-barnaby-dock-side="right"
      data-barnaby-dragging="false"
      style={{
        right: 'calc(20px + env(safe-area-inset-right, 0px))',
        bottom:
          'calc(var(--barnaby-dock-bottom, 88px) + env(safe-area-inset-bottom, 0px))',
        // Obstacle-avoidance shift; corner anchor stays the default.
        // `translate` (not transform): the barnaby-dock-in animation
        // fills forwards with its own transform, which would override
        // an inline transform forever; the separate translate property
        // composes with it.
        translate:
          dockOffset.dx !== 0 || dockOffset.dy !== 0
            ? `${dockOffset.dx}px ${dockOffset.dy}px`
            : undefined,
        transition: prefersReducedMotion ? undefined : 'translate 300ms ease-out',
      }}
      className={`barnaby-dock-in group pointer-events-none fixed z-30 h-[52px] w-[52px] origin-bottom-right select-none sm:h-14 sm:w-14 md:h-16 md:w-16 [--barnaby-dock-bottom:96px] md:[--barnaby-dock-bottom:24px] ${
        reducedMotion ? 'barnaby-anim-paused' : ''
      }`}
    >
      <button
        type="button"
        data-testid="floating-barnaby-crest-badge"
        onClick={handleActivate}
        onPointerEnter={onHoverWake}
        onFocus={onHoverWake}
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
        className="pointer-events-auto relative flex h-full w-full origin-bottom-right cursor-pointer items-center justify-center rounded-2xl bg-transparent transition-transform duration-200 ease-out hover:-translate-y-0.5 hover:scale-[1.04] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:hover:scale-100 motion-reduce:active:scale-100"
      >
        <span
          data-testid="floating-barnaby-docked-stage"
          className={`pointer-events-none flex h-full w-full items-center justify-center ${stageClass}`}
        >
          <Suspense
            fallback={
              <span
                data-testid="floating-barnaby-docked-crest"
                className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#F59E0B]/85 bg-[#134E41] dark:bg-[#0D3A30]"
              >
                <BarnabyCrest size={34} />
              </span>
            }
          >
            <BarnabyRig
              expression={sleeping ? 'sleepy' : expression}
              mode={isFocusModeActive ? 'focus' : mode}
              felineBehavior={sleeping ? 'sleeping' : behavior}
              animationState={sleeping ? 'sleeping' : animationState}
              moodState={sleeping ? 'sleepy' : moodState}
              isSpeaking={isSpeaking && !sleeping}
              isUserTyping={isListening && !sleeping}
              isBlinking={isBlinking && !sleeping}
              isSleeping={sleeping}
              isCelebratingSpin={isCelebrating && !sleeping}
              isAffectionate={isCelebrating && !sleeping}
              hasPerformanceFlair={hasPerformanceFlair}
              paused={reducedMotion}
              interactive={false}
              decorative
              showCelestialStars
              testId="floating-barnaby-docked-rig"
              className="relative h-full w-full bg-transparent"
              canvasClassName="h-full w-full pointer-events-none select-none bg-transparent"
            />
          </Suspense>
        </span>
      </button>
      {onHide && (
        <button
          type="button"
          data-no-drag="true"
          data-testid="floating-barnaby-docked-dismiss"
          aria-label="Hide Barnaby for this session"
          title="Hide Barnaby for this session"
          onClick={(e) => {
            e.stopPropagation();
            onHide();
          }}
          className="pointer-events-auto absolute right-0 top-0 z-30 flex h-11 w-11 min-h-[44px] min-w-[44px] cursor-pointer items-start justify-end rounded-full bg-transparent text-[#566664] transition hover:text-[#0E1F1E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] dark:text-[#EEF3F1]"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#134E41]/25 bg-white/95 shadow-sm dark:border-[#1F8A70]/40 dark:bg-[#11201E]/95">
            <X className="h-3 w-3" />
          </span>
        </button>
      )}
    </div>
  );
};
