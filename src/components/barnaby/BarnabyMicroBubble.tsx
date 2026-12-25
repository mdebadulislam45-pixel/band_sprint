import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, GripHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import {
  BARNABY_DRAG_THRESHOLD_PX,
  getBubbleMaxWidth,
  isDragThresholdExceeded,
  placeBubble,
  readSafeAreaInsets,
  readVisualViewport,
  rectOverlapArea,
  type BarnabyInsets,
  type BarnabyViewportLike,
} from '../../utils/barnabyPosition';
import { BUBBLE_OBSTRUCTION_SELECTOR } from './barnabyGuard';

export interface BarnabyMicroBubbleProps {
  text: string | null;
  visible: boolean;
  performanceEmote: { label: string; lab?: string } | null;
  action: { label: string; route: string } | null;
  isSpeakingCue: boolean;
  voiceLabel?: string | null;
  anchorPos: { x: number; y: number; size: number; width?: number; height?: number };
  bubbleDragOffset: { dx: number; dy: number };
  onBubbleDragChange: (dx: number, dy: number, persist: boolean) => void;
  onCollapse: () => void;
  onActionNavigate: (route: string) => void;
  onToggleSpeakCue: () => void;
  /** Measure this element's live rect as the anchor (docked badge / root). */
  anchorSelector?: string;
  /** Lets the owner pause/requeue the hide timer while obstructed. */
  onObstructedChange?: (obstructed: boolean) => void;
}

export const BarnabyMicroBubble: React.FC<BarnabyMicroBubbleProps> = ({
  text,
  visible,
  performanceEmote,
  action,
  isSpeakingCue,
  voiceLabel = null,
  anchorPos,
  bubbleDragOffset,
  onBubbleDragChange,
  onCollapse,
  onActionNavigate,
  onToggleSpeakCue,
  anchorSelector,
  onObstructedChange,
}) => {
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<BarnabyViewportLike>(() => readVisualViewport());
  const [insets, setInsets] = useState<BarnabyInsets>(() => readSafeAreaInsets());
  const [size, setSize] = useState(() => ({
    width: getBubbleMaxWidth(viewport.width, insets),
    height: 90,
  }));
  const [isDraggingBubble, setIsDraggingBubble] = useState(false);
  const [isObstructing, setIsObstructing] = useState(false);
  const [measuredAnchor, setMeasuredAnchor] = useState<{
    left: number; top: number; right: number; bottom: number;
  } | null>(null);

  // Anchor to the badge/root element's actual rect, re-measured on
  // resize/scroll — never to a computed guess that can drift from it.
  useEffect(() => {
    if (!anchorSelector || typeof document === 'undefined') {
      setMeasuredAnchor(null);
      return;
    }
    let rafId: number | null = null;
    const measure = () => {
      rafId = null;
      const el = document.querySelector<HTMLElement>(anchorSelector);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      setMeasuredAnchor((prev) =>
        prev &&
        Math.abs(prev.left - r.left) < 1 &&
        Math.abs(prev.top - r.top) < 1 &&
        Math.abs(prev.right - r.right) < 1 &&
        Math.abs(prev.bottom - r.bottom) < 1
          ? prev
          : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      );
    };
    const schedule = () => {
      if (rafId === null) rafId = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, { capture: true } as EventListenerOptions);
    };
  }, [anchorSelector, visible, text]);

  useEffect(() => {
    onObstructedChange?.(isObstructing);
  }, [isObstructing, onObstructedChange]);

  const dragRef = useRef({
    active: false,
    moved: false,
    pointerId: null as number | null,
    startX: 0,
    startY: 0,
    originDx: 0,
    originDy: 0,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      setViewport(readVisualViewport());
      setInsets(readSafeAreaInsets());
    };
    sync();
    window.addEventListener('resize', sync, { passive: true });
    window.addEventListener('orientationchange', sync, { passive: true });
    window.visualViewport?.addEventListener('resize', sync);
    window.visualViewport?.addEventListener('scroll', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.visualViewport?.removeEventListener('resize', sync);
      window.visualViewport?.removeEventListener('scroll', sync);
    };
  }, []);

  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setSize((prev) =>
        Math.abs(prev.width - rect.width) > 2 || Math.abs(prev.height - rect.height) > 2
          ? { width: Math.ceil(rect.width), height: Math.ceil(rect.height) }
          : prev
      );
    }
  }, [text, action, performanceEmote, voiceLabel, visible, viewport.width]);

  const anchorWidth = anchorPos.width ?? anchorPos.size;
  const anchorHeight = anchorPos.height ?? anchorPos.size;
  const anchorRect = measuredAnchor ?? {
    left: anchorPos.x,
    top: anchorPos.y,
    right: anchorPos.x + anchorWidth,
    bottom: anchorPos.y + anchorHeight,
  };
  // Hide button: 44px hit area inside the character container's top-right
  // (28px visual at the corner), so the footprint contains it fully.
  const dismissRect = {
    left: anchorRect.right - 44,
    top: anchorRect.top,
    right: anchorRect.right,
    bottom: anchorRect.top + 44,
  };

  // Flip/clamp placement: above/below/left/right, inside the visual viewport
  // with safe-area insets, never covering Barnaby or his dismiss button.
  const placed = placeBubble({
    anchor: anchorRect,
    bubble: size,
    viewport,
    insets,
    dragOffset: { x: bubbleDragOffset.dx, y: bubbleDragOffset.dy },
    dismissRect,
    minTop: 76,
    bottomClearance: viewport.width < 768 ? 96 : 12,
    // Narrower on phones so the tip covers less content (390px audit).
    preferredMaxWidth: viewport.width < 640 ? 208 : 248,
  });
  const screenPos = { x: placed.x, y: placed.y };

  // Never cover a button, link, input, nav, price or plan name.
  // If the bubble would overlap interactive/protected content (or Barnaby's
  // own dismiss), it waits (hidden) until Barnaby moves to a clear spot.
  useEffect(() => {
    if (!visible || !text || typeof document === 'undefined') {
      setIsObstructing(false);
      return;
    }
    let rafId: number | null = null;
    const check = () => {
      rafId = null;
      if (placed.overlapsAnchor) {
        setIsObstructing(true);
        return;
      }
      const bubbleRect = {
        left: screenPos.x,
        top: screenPos.y,
        right: screenPos.x + Math.min(size.width, placed.maxWidth),
        bottom: screenPos.y + size.height,
      };
      // Interactive controls only: body text/headings never suppress a tip.
      const protectedEls = document.querySelectorAll<HTMLElement>(
        BUBBLE_OBSTRUCTION_SELECTOR
      );
      let blocked = false;
      protectedEls.forEach((el) => {
        if (blocked) return;
        if (el.closest('[data-barnaby-overlay="true"]')) return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        // Skip full-screen wrappers; they are not controls to protect.
        if (r.width > viewport.width * 0.92 && r.height > viewport.height * 0.6) return;
        if (
          rectOverlapArea(bubbleRect, {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
          }) > 0
        ) {
          blocked = true;
        }
      });
      setIsObstructing(blocked);
    };
    const schedule = () => {
      if (rafId === null) rafId = window.requestAnimationFrame(check);
    };
    check();
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('orientationchange', schedule, { passive: true });
    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && document.body) {
      observer = new MutationObserver((mutations) => {
        const relevant = mutations.some((m) => {
          const el = m.target as HTMLElement | null;
          return !el?.closest?.('[data-barnaby-overlay="true"]');
        });
        if (relevant) schedule();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', schedule, { capture: true } as EventListenerOptions);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      observer?.disconnect();
    };
    // placed/screenPos derive from these inputs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    visible,
    text,
    screenPos.x,
    screenPos.y,
    size.width,
    size.height,
    placed.overlapsAnchor,
    placed.maxWidth,
    viewport.width,
    viewport.height,
  ]);

  // Drag only from the header handle, only after the threshold so taps on
  // the bubble/buttons still work; capture on press for 1:1 tracking.
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-drag="true"]')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originDx: bubbleDragOffset.dx,
      originDy: bubbleDragOffset.dy,
    };
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragRef.current;
    if (!ds.active || ds.pointerId !== e.pointerId) return;
    if (
      !ds.moved &&
      !isDragThresholdExceeded(
        { x: ds.startX, y: ds.startY },
        { x: e.clientX, y: e.clientY },
        BARNABY_DRAG_THRESHOLD_PX
      )
    ) {
      return;
    }
    ds.moved = true;
    setIsDraggingBubble(true);
    onBubbleDragChange(
      Math.round(ds.originDx + (e.clientX - ds.startX)),
      Math.round(ds.originDy + (e.clientY - ds.startY)),
      false
    );
  };

  const handlePointerFinish = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragRef.current;
    if (!ds.active || ds.pointerId !== e.pointerId) return;
    const wasMoved = ds.moved;
    ds.active = false;
    ds.moved = false;
    ds.pointerId = null;
    setIsDraggingBubble(false);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    if (wasMoved) {
      onBubbleDragChange(
        Math.round(ds.originDx + (e.clientX - ds.startX)),
        Math.round(ds.originDy + (e.clientY - ds.startY)),
        true
      );
    }
  };

  const showBubble = visible && text && !isObstructing;

  return (
    <div
      ref={bubbleRef}
      data-testid="floating-barnaby-micro-bubble"
      data-barnaby-overlay="true"
      data-barnaby-bubble-placement={placed.placement}
      aria-live="polite"
      aria-hidden={!showBubble}
      style={{
        transform: `translate3d(${screenPos.x}px, ${screenPos.y}px, 0)`,
        maxWidth: placed.maxWidth,
      }}
      data-barnaby-bubble-obstructing={isObstructing ? 'true' : 'false'}
      className={`fixed left-0 top-0 max-w-[min(208px,calc(100vw-24px))] sm:max-w-[min(248px,calc(100vw-24px))] z-30 pointer-events-none motion-reduce:transition-none ${
        isDraggingBubble
          ? 'transition-opacity duration-200 ease-out'
          : 'transition-[opacity,transform] duration-200 ease-out'
      } ${
        showBubble ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {text && (
        <div
          title="Drag the header to move message · Click × to collapse"
          className={`bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-medium px-3 py-2.5 rounded-2xl shadow-lg border border-[#134E41]/18 dark:border-[#1F8A70]/35 max-w-full flex flex-col gap-1.5 ${
            showBubble ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerFinish}
            onPointerCancel={handlePointerFinish}
            style={{ touchAction: 'none' }}
            className={`flex items-center justify-between gap-2 text-[10px] text-[#566664] dark:text-slate-400 select-none ${
              isDraggingBubble ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <span className="inline-flex items-center gap-1 min-w-0 truncate">
              <GripHorizontal className="w-3 h-3 shrink-0 opacity-70" />
              <span className="font-semibold text-[#0F4C45] dark:text-[#F4A62A] truncate">
                {performanceEmote
                  ? `${performanceEmote.label}${performanceEmote.lab ? ` · ${performanceEmote.lab}` : ''}`
                  : 'Barnaby'}
              </span>
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-no-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSpeakCue();
                }}
                aria-label={isSpeakingCue ? 'Stop Barnaby voice' : 'Listen to Barnaby'}
                title={isSpeakingCue ? 'Stop Barnaby voice' : 'Tap to hear Barnaby'}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors cursor-pointer shrink-0 ${
                  isSpeakingCue
                    ? 'bg-[#134E41]/15 text-[#134E41] dark:bg-[#10B981]/25 dark:text-[#6EE7B7]'
                    : 'text-[#566664] hover:text-[#134E41] dark:hover:text-[#F59E0B]'
                }`}
              >
                {isSpeakingCue ? (
                  <VolumeX className="w-3.5 h-3.5" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                data-no-drag="true"
                data-testid="floating-barnaby-bubble-collapse"
                onClick={(e) => {
                  e.stopPropagation();
                  onCollapse();
                }}
                aria-label="Collapse Barnaby message"
                title="Collapse message"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#566664] hover:text-[#0E1F1E] dark:hover:text-white hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="min-w-0 space-y-1">
            <span className="leading-snug break-words block select-text">{text}</span>
            {voiceLabel && (
              <div
                data-testid="barnaby-bubble-voice-label"
                className="text-[10px] font-mono text-[#566664] dark:text-slate-400 break-words"
              >
                {voiceLabel}
              </div>
            )}
            {action && (
              <button
                type="button"
                data-no-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onActionNavigate(action.route);
                }}
                className="inline-flex min-h-[44px] max-w-full items-center gap-1 text-left text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] hover:underline cursor-pointer"
              >
                <span className="min-w-0 break-words">{action.label}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
