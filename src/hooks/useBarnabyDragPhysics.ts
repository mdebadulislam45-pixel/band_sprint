import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collectScreenObstacles,
  findNonObstructiveSpot,
  isPositionObstructed,
} from '../services/barnabyRoamEngine';

export interface BarnabyDragOptions {
  /** Approximate rendered width/height of the floating Barnaby character in px */
  characterSize?: number;
  /** Approximate rendered width/height on mobile (<768px) */
  mobileCharacterSize?: number;
  /** Minimum clearance from the top of the viewport (keeps header clear) */
  minTop?: number;
  /** Minimum clearance from the bottom of the viewport (keeps mobile BottomNav clear) */
  minBottom?: number;
  /** Horizontal inset from left/right viewport margins */
  edgeMargin?: number;
  /** Custom desktop bottom offset (defaults to 12px) */
  desktopBottomOffset?: number;
  /** Custom desktop right offset (defaults to 12px) */
  desktopRightOffset?: number;
  /** Custom mobile bottom offset (defaults to 76px) */
  mobileBottomOffset?: number;
  /** Custom mobile right offset (defaults to 10px) */
  mobileRightOffset?: number;
  /** Custom localStorage key for persisted position */
  storageKey?: string;
  /** Optional live visual origin resolver (e.g., when autonomous roaming moved the DOM transform) */
  getDragOrigin?: () => { x: number; y: number } | null;
  onSingleTap?: () => void;
  onDoubleTap?: () => void;
  onLongPress?: () => void;
  onDragStart?: () => void;
  onDragMove?: (pos: { x: number; y: number }) => void;
  onDragEnd?: (pos: { x: number; y: number }) => void;
}

export interface DragVelocity {
  vx: number;
  vy: number;
}

export interface DragOffset {
  dx: number;
  dy: number;
}

export interface BarnabyDragPhysicsResult {
  pos: { x: number; y: number };
  effSize: number;
  dragOffset: DragOffset;
  dragVelocity: DragVelocity;
  isDragging: boolean;
  dockSide: 'left' | 'right';
  isHydrated: boolean;
  resetToSafeCorner: () => void;
  setPosition: (nextPos: { x: number; y: number }, persist?: boolean) => void;
  handlers: {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  };
}

const DRAG_THRESHOLD_PX = 5;
const DOUBLE_TAP_WINDOW_MS = 260;
const LONG_PRESS_DURATION_MS = 580;

export const POS_STORAGE_KEY = 'barnaby_pos_v18';
const LEGACY_POS_KEYS = [
  'barnaby_pos_v1',
  'barnaby_pos_v2',
  'barnaby_pos_v3',
  'barnaby_pos_v4',
  'barnaby_pos_v5',
  'barnaby_pos_v6',
  'barnaby_pos_v7',
  'barnaby_pos_v8',
  'barnaby_pos_v9',
  'barnaby_pos_v10',
  'barnaby_pos_v11',
  'barnaby_pos_v12',
  'barnaby_pos_v13',
  'barnaby_pos_v14',
  'barnaby_pos_v15',
  'barnaby_pos_v16',
  'barnaby_pos_v17',
  'bandsprint_barnaby_pos_v1',
  'bandsprint_barnaby_float_pos_v1',
  'bandsprint_barnaby_float_pos_v2',
  'bandsprint_barnaby_float_minimized_v2',
];

const MOBILE_CHAR_SIZE = 60;
const DESKTOP_CHAR_SIZE = 96;
const MOBILE_BOTTOM_OFFSET = 76;
const DESKTOP_BOTTOM_OFFSET = 12;
const MOBILE_RIGHT_OFFSET = 10;
const DESKTOP_RIGHT_OFFSET = 12;

interface ViewportMetricConfig {
  characterSize?: number;
  mobileCharacterSize?: number;
  desktopBottomOffset?: number;
  desktopRightOffset?: number;
  mobileBottomOffset?: number;
  mobileRightOffset?: number;
  edgeMargin?: number;
  viewportWidth?: number;
  viewportHeight?: number;
}

function getViewportMetrics(cfg: ViewportMetricConfig = {}) {
  const desktopSize = cfg.characterSize ?? DESKTOP_CHAR_SIZE;
  const mobileSize = cfg.mobileCharacterSize ?? MOBILE_CHAR_SIZE;
  const deskBottom = cfg.desktopBottomOffset ?? DESKTOP_BOTTOM_OFFSET;
  const deskRight = cfg.desktopRightOffset ?? DESKTOP_RIGHT_OFFSET;
  const mobBottom = cfg.mobileBottomOffset ?? MOBILE_BOTTOM_OFFSET;
  const mobRight = cfg.mobileRightOffset ?? MOBILE_RIGHT_OFFSET;
  const edgePad = cfg.edgeMargin ?? 10;

  const hasCustomViewport =
    typeof cfg.viewportWidth === 'number' && typeof cfg.viewportHeight === 'number';
  if (!hasCustomViewport && typeof window === 'undefined') {
    return {
      vw: 1024,
      vh: 768,
      isMobile: false,
      effSize: desktopSize,
      bottomOffset: deskBottom,
      rightOffset: deskRight,
      edgePad,
    };
  }
  const vw = hasCustomViewport ? cfg.viewportWidth! : window.innerWidth;
  const vh = hasCustomViewport ? cfg.viewportHeight! : window.innerHeight;
  const isMobile = vw < 768;
  const effSize = isMobile ? mobileSize : desktopSize;
  const bottomOffset = isMobile ? mobBottom : deskBottom;
  const rightOffset = isMobile ? mobRight : deskRight;
  return { vw, vh, isMobile, effSize, bottomOffset, rightOffset, edgePad };
}

function clampAbsolutePoint(
  x: number,
  y: number,
  minTop: number,
  cfg: ViewportMetricConfig = {}
): { dx: number; dy: number; x: number; y: number; effSize: number; dockSide: 'left' | 'right' } {
  const { vw, vh, effSize, bottomOffset, rightOffset, edgePad } = getViewportMetrics(cfg);
  const anchorX = Math.max(edgePad, vw - effSize - rightOffset);
  const anchorY = Math.max(minTop, vh - effSize - bottomOffset);

  const minX = edgePad;
  const maxX = Math.max(minX, vw - effSize - edgePad);
  const minY = minTop;
  const maxY = Math.max(minY, vh - effSize - bottomOffset);

  const clampedX = Math.round(Math.max(minX, Math.min(maxX, x)));
  const clampedY = Math.round(Math.max(minY, Math.min(maxY, y)));
  const dx = clampedX - anchorX;
  const dy = clampedY - anchorY;
  const dockSide: 'left' | 'right' = clampedX + effSize / 2 < vw / 2 ? 'left' : 'right';

  return { dx, dy, x: clampedX, y: clampedY, effSize, dockSide };
}

export function computeDragDropPoint(params: {
  originX: number;
  originY: number;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  minTop?: number;
  cfg?: ViewportMetricConfig;
}): { dx: number; dy: number; x: number; y: number; effSize: number; dockSide: 'left' | 'right' } {
  const {
    originX,
    originY,
    startX,
    startY,
    clientX,
    clientY,
    minTop = 76,
    cfg = {},
  } = params;
  return clampAbsolutePoint(
    originX + (clientX - startX),
    originY + (clientY - startY),
    minTop,
    cfg
  );
}

function clampDragOffset(
  dx: number,
  dy: number,
  minTop: number,
  cfg: ViewportMetricConfig = {}
): { dx: number; dy: number; x: number; y: number; effSize: number; dockSide: 'left' | 'right' } {
  const { vw, vh, effSize, bottomOffset, rightOffset, edgePad } = getViewportMetrics(cfg);
  const anchorX = Math.max(edgePad, vw - effSize - rightOffset);
  const anchorY = Math.max(minTop, vh - effSize - bottomOffset);
  return clampAbsolutePoint(anchorX + dx, anchorY + dy, minTop, cfg);
}

function findNonOverlappingInitialPoint(
  minTop: number,
  cfg: ViewportMetricConfig
): { dx: number; dy: number; x: number; y: number; effSize: number; dockSide: 'left' | 'right' } {
  const { vw, vh, isMobile, effSize, bottomOffset, rightOffset, edgePad } = getViewportMetrics(cfg);
  const anchorX = Math.max(edgePad, vw - effSize - rightOffset);
  const anchorY = Math.max(minTop, vh - effSize - bottomOffset);
  const defaultCorner = clampAbsolutePoint(anchorX, anchorY, minTop, cfg);

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return defaultCorner;
  }

  const obstacles = collectScreenObstacles();
  const bSize = { width: effSize, height: effSize };

  const heroEl = document.querySelector('[data-testid="daily-command-center-hero"]');
  const heroRect = heroEl?.getBoundingClientRect();
  const minSafeBelowHero =
    heroRect && heroRect.bottom > 0 && heroRect.bottom + 8 <= anchorY
      ? Math.round(heroRect.bottom + 8)
      : minTop;

  const sidebarLeftX = isMobile ? edgePad : vw >= 1024 ? 268 : 244;
  const candidates: Array<{ x: number; y: number }> = [
    { x: anchorX, y: Math.max(minSafeBelowHero, anchorY) },
    { x: anchorX, y: Math.max(minTop, anchorY - 88) },
    { x: anchorX, y: minTop + 14 },
    { x: anchorX, y: Math.round(vh * 0.45) },
    { x: sidebarLeftX, y: anchorY },
    { x: sidebarLeftX, y: minTop + 18 },
    { x: Math.round(vw * 0.55), y: anchorY },
  ];

  for (const cand of candidates) {
    const clamped = clampAbsolutePoint(cand.x, cand.y, minTop, cfg);
    if (!isPositionObstructed({ x: clamped.x, y: clamped.y }, bSize, obstacles)) {
      return clamped;
    }
  }

  const clearSpot = findNonObstructiveSpot({
    current: { x: defaultCorner.x, y: defaultCorner.y },
    viewportWidth: vw,
    viewportHeight: vh,
    obstacles,
  });
  if (clearSpot) {
    return clampAbsolutePoint(clearSpot.x, clearSpot.y, minTop, cfg);
  }

  return defaultCorner;
}

function clearLegacyStoredPositions(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    LEGACY_POS_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {}
}

function readStoredPosition(
  storageKey: string,
  minTop: number,
  cfg: ViewportMetricConfig
): { dx: number; dy: number; x: number; y: number; effSize: number; dockSide: 'left' | 'right' } | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      x?: unknown;
      y?: unknown;
      dx?: unknown;
      dy?: unknown;
    };
    if (
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y)
    ) {
      return clampAbsolutePoint(parsed.x, parsed.y, minTop, cfg);
    }
    if (
      typeof parsed.dx === 'number' &&
      typeof parsed.dy === 'number' &&
      Number.isFinite(parsed.dx) &&
      Number.isFinite(parsed.dy)
    ) {
      return clampDragOffset(parsed.dx, parsed.dy, minTop, cfg);
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredPosition(
  storageKey: string,
  x: number,
  y: number,
  dx: number,
  dy: number,
  dockSide: 'left' | 'right'
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        x: Math.round(x),
        y: Math.round(y),
        dx: Math.round(dx),
        dy: Math.round(dy),
        dockSide,
      })
    );
  } catch {}
}

export function useBarnabyDragPhysics(
  options: BarnabyDragOptions = {}
): BarnabyDragPhysicsResult {
  const {
    characterSize = DESKTOP_CHAR_SIZE,
    mobileCharacterSize = MOBILE_CHAR_SIZE,
    desktopBottomOffset = DESKTOP_BOTTOM_OFFSET,
    desktopRightOffset = DESKTOP_RIGHT_OFFSET,
    mobileBottomOffset = MOBILE_BOTTOM_OFFSET,
    mobileRightOffset = MOBILE_RIGHT_OFFSET,
    edgeMargin = 10,
    storageKey = POS_STORAGE_KEY,
    minTop = 76,
    onSingleTap,
    onDoubleTap,
    onLongPress,
    onDragStart,
    onDragMove,
    onDragEnd,
    getDragOrigin,
  } = options;

  const metricCfg: ViewportMetricConfig = {
    characterSize,
    mobileCharacterSize,
    desktopBottomOffset,
    desktopRightOffset,
    mobileBottomOffset,
    mobileRightOffset,
    edgeMargin,
  };
  const metricCfgRef = useRef<ViewportMetricConfig>(metricCfg);
  metricCfgRef.current = metricCfg;

  const [isHydrated, setIsHydrated] = useState(false);
  const [dragOffset, setDragOffset] = useState<DragOffset>({ dx: 0, dy: 0 });
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    const initial = clampDragOffset(0, 0, minTop, metricCfg);
    return { x: initial.x, y: initial.y };
  });
  const [effSize, setEffSize] = useState<number>(() => getViewportMetrics(metricCfg).effSize);
  const [dockSide, setDockSide] = useState<'left' | 'right'>('right');
  const [isDragging, setIsDragging] = useState(false);
  const [dragVelocity, setDragVelocity] = useState<DragVelocity>({ vx: 0, vy: 0 });

  const posRef = useRef<{ x: number; y: number }>(pos);
  posRef.current = pos;

  const offsetRef = useRef<DragOffset>(dragOffset);
  offsetRef.current = dragOffset;

  const velRef = useRef<DragVelocity>({ vx: 0, vy: 0 });
  const singleTapTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const lastTapAtRef = useRef<number>(0);

  const callbacksRef = useRef({
    onSingleTap,
    onDoubleTap,
    onLongPress,
    onDragStart,
    onDragMove,
    onDragEnd,
    getDragOrigin,
  });
  callbacksRef.current = {
    onSingleTap,
    onDoubleTap,
    onLongPress,
    onDragStart,
    onDragMove,
    onDragEnd,
    getDragOrigin,
  };

  const handledNativeEventsRef = useRef<WeakSet<Event>>(new WeakSet());
  const windowCleanupRef = useRef<(() => void) | null>(null);

  const dragStateRef = useRef({
    active: false,
    pointerId: null as number | null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    moved: false,
    longPressed: false,
  });

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const applyClamped = useCallback(
    (clamped: {
      dx: number;
      dy: number;
      x: number;
      y: number;
      effSize: number;
      dockSide: 'left' | 'right';
    }) => {
      posRef.current = { x: clamped.x, y: clamped.y };
      offsetRef.current = { dx: clamped.dx, dy: clamped.dy };
      setPos({ x: clamped.x, y: clamped.y });
      setDragOffset({ dx: clamped.dx, dy: clamped.dy });
      setEffSize(clamped.effSize);
      setDockSide(clamped.dockSide);
    },
    []
  );

  const setPosition = useCallback(
    (nextPos: { x: number; y: number }, persist = false) => {
      const clamped = clampAbsolutePoint(nextPos.x, nextPos.y, minTop, metricCfgRef.current);
      applyClamped(clamped);
      if (persist) {
        saveStoredPosition(
          storageKey,
          clamped.x,
          clamped.y,
          clamped.dx,
          clamped.dy,
          clamped.dockSide
        );
      }
    },
    [applyClamped, minTop, storageKey]
  );

  // Hydrate persisted position (clearing legacy keys) & keep clamped on resize
  useEffect(() => {
    if (typeof window === 'undefined') return;
    clearLegacyStoredPositions();
    const restored = readStoredPosition(storageKey, minTop, metricCfgRef.current);
    const initial =
      restored ?? findNonOverlappingInitialPoint(minTop, metricCfgRef.current);
    applyClamped(initial);
    setIsHydrated(true);

    const onResize = () => {
      const clamped = clampAbsolutePoint(
        posRef.current.x,
        posRef.current.y,
        minTop,
        metricCfgRef.current
      );
      applyClamped(clamped);
    };

    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      windowCleanupRef.current?.();
      windowCleanupRef.current = null;
      clearLongPress();
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, [applyClamped, characterSize, clearLongPress, minTop, storageKey]);

  const processMove = useCallback(
    (
      clientX: number,
      clientY: number,
      pointerId: number,
      captureTarget?: HTMLElement | null
    ) => {
      const ds = dragStateRef.current;
      if (!ds.active || ds.pointerId !== pointerId) return;

      const deltaX = clientX - ds.startX;
      const deltaY = clientY - ds.startY;

      if (!ds.moved) {
        if (Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD_PX) return;
        ds.moved = true;
        clearLongPress();
        callbacksRef.current.onDragStart?.();
        setIsDragging(true);
        try {
          captureTarget?.setPointerCapture?.(pointerId);
        } catch {}
      }

      const now = performance.now();
      const dt = Math.max(0.008, (now - ds.lastTime) / 1000);
      const rawVx = (clientX - ds.lastX) / dt;
      const rawVy = (clientY - ds.lastY) / dt;
      const smoothVx = velRef.current.vx * 0.55 + rawVx * 0.45;
      const smoothVy = velRef.current.vy * 0.55 + rawVy * 0.45;
      velRef.current = { vx: smoothVx, vy: smoothVy };
      ds.lastX = clientX;
      ds.lastY = clientY;
      ds.lastTime = now;

      const clamped = computeDragDropPoint({
        originX: ds.originX,
        originY: ds.originY,
        startX: ds.startX,
        startY: ds.startY,
        clientX,
        clientY,
        minTop,
        cfg: metricCfgRef.current,
      });
      applyClamped(clamped);
      callbacksRef.current.onDragMove?.({ x: clamped.x, y: clamped.y });
      setDragVelocity({ vx: smoothVx, vy: smoothVy });
    },
    [applyClamped, clearLongPress, minTop]
  );

  const finishPointerCoords = useCallback(
    (
      clientX: number,
      clientY: number,
      pointerId: number,
      isCancel: boolean,
      releaseTarget?: HTMLElement | null
    ) => {
      const ds = dragStateRef.current;
      clearLongPress();

      if (!ds.active || ds.pointerId !== pointerId) return;

      windowCleanupRef.current?.();
      windowCleanupRef.current = null;

      const wasMoved = ds.moved;
      const wasLongPressed = ds.longPressed;
      const hasValidDropCoords =
        !isCancel &&
        Number.isFinite(clientX) &&
        Number.isFinite(clientY) &&
        !(
          clientX === 0 &&
          clientY === 0 &&
          (Math.abs(ds.lastX) > 2 || Math.abs(ds.lastY) > 2)
        );
      const dropDist = hasValidDropCoords
        ? Math.hypot(clientX - ds.startX, clientY - ds.startY)
        : 0;
      const didDrag = wasMoved || (!isCancel && dropDist >= DRAG_THRESHOLD_PX);

      ds.active = false;
      ds.pointerId = null;
      ds.moved = false;
      ds.longPressed = false;
      setIsDragging(false);
      velRef.current = { vx: 0, vy: 0 };
      setDragVelocity({ vx: 0, vy: 0 });

      try {
        if (releaseTarget?.hasPointerCapture?.(pointerId)) {
          releaseTarget.releasePointerCapture(pointerId);
        }
      } catch {}

      if (wasLongPressed) return;

      if (didDrag) {
        if (!wasMoved) {
          callbacksRef.current.onDragStart?.();
        }
        const clamped = hasValidDropCoords
          ? computeDragDropPoint({
              originX: ds.originX,
              originY: ds.originY,
              startX: ds.startX,
              startY: ds.startY,
              clientX,
              clientY,
              minTop,
              cfg: metricCfgRef.current,
            })
          : clampAbsolutePoint(
              posRef.current.x,
              posRef.current.y,
              minTop,
              metricCfgRef.current
            );
        applyClamped(clamped);
        saveStoredPosition(
          storageKey,
          clamped.x,
          clamped.y,
          clamped.dx,
          clamped.dy,
          clamped.dockSide
        );
        callbacksRef.current.onDragEnd?.({ x: clamped.x, y: clamped.y });
        return;
      }

      if (isCancel) return;

      const now = performance.now();
      if (now - lastTapAtRef.current <= DOUBLE_TAP_WINDOW_MS) {
        lastTapAtRef.current = 0;
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        callbacksRef.current.onDoubleTap?.();
      } else {
        lastTapAtRef.current = now;
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
        }
        singleTapTimerRef.current = window.setTimeout(() => {
          singleTapTimerRef.current = null;
          lastTapAtRef.current = 0;
          callbacksRef.current.onSingleTap?.();
        }, DOUBLE_TAP_WINDOW_MS);
      }
    },
    [applyClamped, clearLongPress, minTop, storageKey]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-drag="true"]')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      clearLongPress();
      windowCleanupRef.current?.();
      windowCleanupRef.current = null;

      const resolvedOrigin = callbacksRef.current.getDragOrigin?.();
      const originX = resolvedOrigin ? resolvedOrigin.x : posRef.current.x;
      const originY = resolvedOrigin ? resolvedOrigin.y : posRef.current.y;
      if (resolvedOrigin) {
        posRef.current = { x: originX, y: originY };
      }

      const rootEl = e.currentTarget;
      const pointerId = e.pointerId;
      const now = performance.now();
      dragStateRef.current = {
        active: true,
        pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX,
        originY,
        lastX: e.clientX,
        lastY: e.clientY,
        lastTime: now,
        moved: false,
        longPressed: false,
      };

      if (typeof window !== 'undefined') {
        const onWindowMove = (ev: PointerEvent) => {
          if (ev.pointerId !== pointerId) return;
          if (handledNativeEventsRef.current.has(ev)) return;
          handledNativeEventsRef.current.add(ev);
          processMove(ev.clientX, ev.clientY, ev.pointerId, rootEl);
        };
        const onWindowUp = (ev: PointerEvent) => {
          if (ev.pointerId !== pointerId) return;
          if (handledNativeEventsRef.current.has(ev)) return;
          handledNativeEventsRef.current.add(ev);
          finishPointerCoords(ev.clientX, ev.clientY, ev.pointerId, false, rootEl);
        };
        const onWindowCancel = (ev: PointerEvent) => {
          if (ev.pointerId !== pointerId) return;
          if (handledNativeEventsRef.current.has(ev)) return;
          handledNativeEventsRef.current.add(ev);
          finishPointerCoords(ev.clientX, ev.clientY, ev.pointerId, true, rootEl);
        };

        window.addEventListener('pointermove', onWindowMove, { passive: true });
        window.addEventListener('pointerup', onWindowUp);
        window.addEventListener('pointercancel', onWindowCancel);
        windowCleanupRef.current = () => {
          window.removeEventListener('pointermove', onWindowMove);
          window.removeEventListener('pointerup', onWindowUp);
          window.removeEventListener('pointercancel', onWindowCancel);
        };
      }

      // Only trigger optional long-press callback when explicitly requested by caller (never minimize Barnaby on drag!)
      if (callbacksRef.current.onLongPress) {
        longPressTimerRef.current = window.setTimeout(() => {
          if (dragStateRef.current.active && !dragStateRef.current.moved) {
            windowCleanupRef.current?.();
            windowCleanupRef.current = null;
            dragStateRef.current.longPressed = true;
            dragStateRef.current.active = false;
            dragStateRef.current.pointerId = null;
            setIsDragging(false);
            if (singleTapTimerRef.current !== null) {
              window.clearTimeout(singleTapTimerRef.current);
              singleTapTimerRef.current = null;
            }
            callbacksRef.current.onLongPress?.();
          }
        }, LONG_PRESS_DURATION_MS);
      }
    },
    [clearLongPress, finishPointerCoords, processMove]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.nativeEvent) {
        if (handledNativeEventsRef.current.has(e.nativeEvent)) return;
        handledNativeEventsRef.current.add(e.nativeEvent);
      }
      processMove(e.clientX, e.clientY, e.pointerId, e.currentTarget);
    },
    [processMove]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.nativeEvent) {
        if (handledNativeEventsRef.current.has(e.nativeEvent)) return;
        handledNativeEventsRef.current.add(e.nativeEvent);
      }
      finishPointerCoords(e.clientX, e.clientY, e.pointerId, false, e.currentTarget);
    },
    [finishPointerCoords]
  );

  const onPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.nativeEvent) {
        if (handledNativeEventsRef.current.has(e.nativeEvent)) return;
        handledNativeEventsRef.current.add(e.nativeEvent);
      }
      finishPointerCoords(e.clientX, e.clientY, e.pointerId, true, e.currentTarget);
    },
    [finishPointerCoords]
  );

  const resetToSafeCorner = useCallback(() => {
    const corner = findNonOverlappingInitialPoint(minTop, metricCfgRef.current);
    applyClamped(corner);
    velRef.current = { vx: 0, vy: 0 };
    setDragVelocity({ vx: 0, vy: 0 });
    saveStoredPosition(storageKey, corner.x, corner.y, corner.dx, corner.dy, corner.dockSide);
  }, [applyClamped, minTop, storageKey]);

  return {
    pos,
    effSize,
    dragOffset,
    dragVelocity,
    isDragging,
    dockSide,
    isHydrated,
    resetToSafeCorner,
    setPosition,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
  };
}
