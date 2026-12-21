import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, GripHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import { computeSafeOverlayScreenPosition } from './barnabyFloatingConfig';

export interface BarnabyMicroBubbleProps {
  text: string | null;
  visible: boolean;
  performanceEmote: { label: string; lab?: string } | null;
  action: { label: string; route: string } | null;
  isSpeakingCue: boolean;
  voiceLabel?: string | null;
  anchorPos: { x: number; y: number; size: number };
  bubbleDragOffset: { dx: number; dy: number };
  onBubbleDragChange: (dx: number, dy: number, persist: boolean) => void;
  onCollapse: () => void;
  onActionNavigate: (route: string) => void;
  onToggleSpeakCue: () => void;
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
}) => {
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 268, height: 90 });
  const [viewport, setViewport] = useState(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1200, height: 800 }
  );
  const [isDraggingBubble, setIsDraggingBubble] = useState(false);
  const [isObstructing, setIsObstructing] = useState(false);

  const dragRef = useRef({
    active: false,
    pointerId: null as number | null,
    startX: 0,
    startY: 0,
    originDx: 0,
    originDy: 0,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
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
  }, [text, action, performanceEmote, voiceLabel, visible]);

  const screenPos = computeSafeOverlayScreenPosition({
    anchorX: anchorPos.x,
    anchorY: anchorPos.y,
    anchorSize: anchorPos.size,
    overlayWidth: size.width,
    overlayHeight: size.height,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    dragDx: bubbleDragOffset.dx,
    dragDy: bubbleDragOffset.dy,
  });

  // Phase A6: never cover a button, link, input, price or plan name.
  // If the bubble would overlap interactive/protected content, it waits
  // (hidden) until Barnaby moves to a clear spot.
  useEffect(() => {
    if (!visible || !text || typeof document === 'undefined') {
      setIsObstructing(false);
      return;
    }
    const check = () => {
      const bubbleRect = {
        left: screenPos.x,
        top: screenPos.y,
        right: screenPos.x + size.width,
        bottom: screenPos.y + size.height,
      };
      const protectedEls = document.querySelectorAll<HTMLElement>(
        'main button, main a[href], main input, main select, main textarea, main [role="button"], [data-barnaby-protect]'
      );
      let blocked = false;
      protectedEls.forEach((el) => {
        if (blocked) return;
        if (el.closest('[data-barnaby-overlay="true"]')) return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        const overlapX = Math.min(bubbleRect.right, r.right) - Math.max(bubbleRect.left, r.left);
        const overlapY = Math.min(bubbleRect.bottom, r.bottom) - Math.max(bubbleRect.top, r.top);
        if (overlapX > 8 && overlapY > 8) blocked = true;
      });
      setIsObstructing(blocked);
    };
    check();
    window.addEventListener('scroll', check, { passive: true, capture: true });
    window.addEventListener('resize', check, { passive: true });
    return () => {
      window.removeEventListener('scroll', check, { capture: true } as EventListenerOptions);
      window.removeEventListener('resize', check);
    };
  }, [visible, text, screenPos.x, screenPos.y, size.width, size.height]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-drag="true"]')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originDx: bubbleDragOffset.dx,
      originDy: bubbleDragOffset.dy,
    };
    setIsDraggingBubble(true);
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragRef.current;
    if (!ds.active || ds.pointerId !== e.pointerId) return;
    const nextDx = Math.round(ds.originDx + (e.clientX - ds.startX));
    const nextDy = Math.round(ds.originDy + (e.clientY - ds.startY));
    onBubbleDragChange(nextDx, nextDy, false);
  };

  const handlePointerFinish = (e: React.PointerEvent<HTMLDivElement>) => {
    const ds = dragRef.current;
    if (!ds.active || ds.pointerId !== e.pointerId) return;
    const nextDx = Math.round(ds.originDx + (e.clientX - ds.startX));
    const nextDy = Math.round(ds.originDy + (e.clientY - ds.startY));
    ds.active = false;
    ds.pointerId = null;
    setIsDraggingBubble(false);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    onBubbleDragChange(nextDx, nextDy, true);
  };

  return (
    <div
      ref={bubbleRef}
      data-testid="floating-barnaby-micro-bubble"
      data-barnaby-overlay="true"
      aria-live="polite"
      style={{
        transform: `translate3d(${screenPos.x}px, ${screenPos.y}px, 0)`,
        touchAction: 'none',
      }}
      data-barnaby-bubble-obstructing={isObstructing ? 'true' : 'false'}
      className={`fixed left-0 top-0 max-w-[min(248px,calc(100vw-24px))] z-30 transition-opacity duration-200 ease-out ${
        visible && text && !isObstructing
          ? 'opacity-100 pointer-events-auto'
          : 'opacity-0 pointer-events-none'
      }`}
    >
      {text && (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerFinish}
          onPointerCancel={handlePointerFinish}
          title="Drag to move message · Click × to collapse"
          className={`bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-medium px-3 py-2.5 rounded-2xl shadow-lg border border-[#134E41]/18 dark:border-[#1F8A70]/35 max-w-full sm:max-w-[248px] flex flex-col gap-1.5 select-none ${
            isDraggingBubble ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] text-[#566664] dark:text-slate-400">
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
                className={`p-1 rounded-full transition-colors cursor-pointer shrink-0 ${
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
                className="p-1 rounded-full text-[#566664] hover:text-[#0E1F1E] dark:hover:text-white hover:bg-[#EEF3F1] dark:hover:bg-[#17302C] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="min-w-0 space-y-1">
            <span className="leading-snug break-words block">{text}</span>
            {voiceLabel && (
              <div
                data-testid="barnaby-bubble-voice-label"
                className="text-[10px] font-mono text-[#566664] dark:text-slate-400 truncate"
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
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] hover:underline cursor-pointer"
              >
                <span>{action.label}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
