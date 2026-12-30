/**
 * Barnaby position / bubble geometry — pure, dependency-free helpers.
 *
 * Root-cause context (Phase D): Barnaby parked half off-screen and settled on
 * controls because three different size models disagreed — the drag hook
 * clamped with a 76px mobile / 104px desktop square, the JSX actually renders
 * 76px (<640px), 92px (640–767px) or 104px (>=768px) plus a utility strip
 * below the character, and the roam engine used yet another size. These
 * helpers are the single source of truth for the rendered footprint, viewport
 * clamping (visual viewport + safe-area insets), drag maths, bubble placement
 * and clear-spot parking, so every caller clamps against what is on screen.
 */

export interface BarnabyPointLike {
  x: number;
  y: number;
}

export interface BarnabySizeLike {
  width: number;
  height: number;
}

export interface BarnabyRectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface BarnabyInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface BarnabyViewportLike {
  width: number;
  height: number;
  /** visualViewport offset (pinch-zoom / on-screen keyboard pan). */
  offsetLeft?: number;
  offsetTop?: number;
}

export const ZERO_INSETS: BarnabyInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Movement (px) before a press becomes a drag; below this a tap stays a tap. */
export const BARNABY_DRAG_THRESHOLD_PX = 6;

/** Height reserved under the character for the hover utility strip. */
export const BARNABY_UTILITY_STRIP_HEIGHT = 48; // 44px quick-action targets + bottom inset; 28 clipped them

/** Header clearance so Barnaby never parks under the app header. */
export const BARNABY_MIN_TOP = 76;

/**
 * Rendered character size, matching the JSX breakpoints exactly:
 * `w-[52px] min-[413px]:w-[60px] sm:w-[72px] md:w-[84px]`
 * (FloatingBarnaby character + canvas). Audit 6.1: this helper used
 * to claim 76/92/104px, so clamping, bubble anchoring and obstacle
 * avoidance all reserved a footprint ~40% larger than the character
 * on screen — Barnaby "blocked" content he was not even covering,
 * and the bubble parked away from him. Keep in lockstep with JSX.
 */
export function getBarnabyCharacterSize(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth < 413) return 52;
  if (viewportWidth < 640) return 60;
  if (viewportWidth < 768) return 72;
  return 84;
}

/**
 * Full on-screen footprint: character plus the utility strip reserved below
 * it. Clamping/parking must use this, not the character square alone.
 */
export function getBarnabyFootprint(viewportWidth: number): BarnabySizeLike {
  const character = getBarnabyCharacterSize(viewportWidth);
  return { width: character, height: character + BARNABY_UTILITY_STRIP_HEIGHT };
}

export interface ClampPositionOptions {
  size: BarnabySizeLike;
  viewport: BarnabyViewportLike;
  insets?: Partial<BarnabyInsets>;
  /** Minimum gap to the left/right viewport edges. */
  edgeMargin?: number;
  /** Minimum y (header clearance). Safe-area top is added on top. */
  minTop?: number;
  /** Extra clearance above the bottom edge (e.g. mobile bottom nav). */
  bottomClearance?: number;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Clamp a top-left position so the whole footprint stays inside the visible
 * viewport, honouring safe-area insets and visual-viewport offsets. When the
 * viewport is smaller than the footprint, the position pins to the
 * top-left safe corner instead of going negative/off-screen.
 */
export function clampPosition(
  pos: BarnabyPointLike,
  options: ClampPositionOptions
): BarnabyPointLike {
  const { size, viewport } = options;
  const insets: BarnabyInsets = { ...ZERO_INSETS, ...(options.insets ?? {}) };
  const edgeMargin = finiteOr(options.edgeMargin, 10);
  const minTop = finiteOr(options.minTop, BARNABY_MIN_TOP);
  const bottomClearance = finiteOr(options.bottomClearance, 0);
  const offsetLeft = finiteOr(viewport.offsetLeft, 0);
  const offsetTop = finiteOr(viewport.offsetTop, 0);

  const minX = offsetLeft + insets.left + edgeMargin;
  const maxX = Math.max(
    minX,
    offsetLeft + viewport.width - insets.right - edgeMargin - size.width
  );
  const minY = offsetTop + insets.top + minTop;
  const maxY = Math.max(
    minY,
    offsetTop + viewport.height - insets.bottom - bottomClearance - size.height
  );

  const x = Number.isFinite(pos.x) ? pos.x : maxX;
  const y = Number.isFinite(pos.y) ? pos.y : maxY;
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, x))),
    y: Math.round(Math.max(minY, Math.min(maxY, y))),
  };
}

/**
 * Parse + re-clamp a persisted position. Accepts the stored shapes used by
 * the drag hook (`{x, y}` absolute, legacy `{dx, dy}` offset from the
 * bottom-right anchor). Anything malformed returns null so the caller falls
 * back to a safe corner — a stale position from a bigger screen can never
 * resurrect Barnaby off-screen on a smaller one.
 */
export function clampPersistedPosition(
  raw: unknown,
  options: ClampPositionOptions & { anchor?: BarnabyPointLike }
): BarnabyPointLike | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;

  if (
    typeof record.x === 'number' &&
    Number.isFinite(record.x) &&
    typeof record.y === 'number' &&
    Number.isFinite(record.y)
  ) {
    return clampPosition({ x: record.x, y: record.y }, options);
  }
  if (
    typeof record.dx === 'number' &&
    Number.isFinite(record.dx) &&
    typeof record.dy === 'number' &&
    Number.isFinite(record.dy) &&
    options.anchor
  ) {
    return clampPosition(
      { x: options.anchor.x + record.dx, y: options.anchor.y + record.dy },
      options
    );
  }
  return null;
}

/** True once a press has moved far enough to count as a drag, not a tap. */
export function isDragThresholdExceeded(
  start: BarnabyPointLike,
  current: BarnabyPointLike,
  thresholdPx: number = BARNABY_DRAG_THRESHOLD_PX
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) >= thresholdPx;
}

/**
 * 1:1 drag tracking: the character follows the pointer delta from the exact
 * grab point (no offset jump), then clamps to the viewport.
 */
export function computeDragPosition(params: {
  origin: BarnabyPointLike;
  start: BarnabyPointLike;
  current: BarnabyPointLike;
  clamp: ClampPositionOptions;
}): BarnabyPointLike {
  const { origin, start, current, clamp } = params;
  return clampPosition(
    {
      x: origin.x + (current.x - start.x),
      y: origin.y + (current.y - start.y),
    },
    clamp
  );
}

export function rectOverlapArea(a: BarnabyRectLike, b: BarnabyRectLike): number {
  const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (overlapX <= 0) return 0;
  const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (overlapY <= 0) return 0;
  return overlapX * overlapY;
}

export function rectAt(pos: BarnabyPointLike, size: BarnabySizeLike): BarnabyRectLike {
  return {
    left: pos.x,
    top: pos.y,
    right: pos.x + size.width,
    bottom: pos.y + size.height,
  };
}

/**
 * Find the nearest parking spot whose footprint overlaps no obstacle rect
 * (interactive elements, protected text). Candidates are a coarse grid over
 * the clamped viewport plus the current spot; the nearest completely clear
 * candidate wins. Returns null when every candidate is obstructed (caller
 * keeps Barnaby put / hides the bubble rather than covering a control).
 */
export function findClearParkPosition(params: {
  current: BarnabyPointLike;
  size: BarnabySizeLike;
  viewport: BarnabyViewportLike;
  insets?: Partial<BarnabyInsets>;
  edgeMargin?: number;
  minTop?: number;
  bottomClearance?: number;
  obstacles: BarnabyRectLike[];
  /** Overlap area (px^2) tolerated per obstacle; default 0 = strict. */
  tolerancePx2?: number;
}): BarnabyPointLike | null {
  const { current, size, obstacles } = params;
  const tolerance = finiteOr(params.tolerancePx2, 0);
  const clampOpts: ClampPositionOptions = {
    size,
    viewport: params.viewport,
    insets: params.insets,
    edgeMargin: params.edgeMargin,
    minTop: params.minTop,
    bottomClearance: params.bottomClearance,
  };

  const isClear = (pos: BarnabyPointLike): boolean => {
    const rect = rectAt(pos, size);
    return obstacles.every((obs) => rectOverlapArea(rect, obs) <= tolerance);
  };

  const clampedCurrent = clampPosition(current, clampOpts);
  if (isClear(clampedCurrent)) return clampedCurrent;

  const corner = clampPosition(
    { x: Number.MAX_SAFE_INTEGER, y: Number.MAX_SAFE_INTEGER },
    clampOpts
  );
  const origin = clampPosition({ x: -Number.MAX_SAFE_INTEGER, y: -Number.MAX_SAFE_INTEGER }, clampOpts);
  const spanX = Math.max(0, corner.x - origin.x);
  const spanY = Math.max(0, corner.y - origin.y);
  const cols = 9;
  const rows = 9;

  let best: BarnabyPointLike | null = null;
  let bestDist = Infinity;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const candidate = clampPosition(
        {
          x: origin.x + (spanX * c) / (cols - 1),
          y: origin.y + (spanY * r) / (rows - 1),
        },
        clampOpts
      );
      if (!isClear(candidate)) continue;
      const dist = Math.hypot(candidate.x - clampedCurrent.x, candidate.y - clampedCurrent.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = candidate;
      }
    }
  }
  return best;
}

export type BarnabyBubblePlacement = 'above' | 'below' | 'left' | 'right';

export interface BubblePlacementResult extends BarnabyPointLike {
  placement: BarnabyBubblePlacement;
  /** True when even the best spot overlaps Barnaby/dismiss — caller waits. */
  overlapsAnchor: boolean;
  maxWidth: number;
}

/** Bubble never wider than the viewport minus margins and safe-area insets. */
export function getBubbleMaxWidth(
  viewportWidth: number,
  insets?: Partial<BarnabyInsets>,
  preferredMax = 248
): number {
  const left = finiteOr(insets?.left, 0);
  const right = finiteOr(insets?.right, 0);
  return Math.max(160, Math.min(preferredMax, viewportWidth - left - right - 24));
}

/**
 * Place the tip bubble beside Barnaby: tries above, below, left, right
 * (flipping at viewport edges), clamps inside the viewport with safe-area
 * insets, and never knowingly covers Barnaby's own dismiss button — if every
 * candidate overlaps the anchor/dismiss, `overlapsAnchor` is set so the
 * caller can wait instead of covering text/controls.
 */
export function placeBubble(params: {
  anchor: BarnabyRectLike;
  bubble: BarnabySizeLike;
  viewport: BarnabyViewportLike;
  insets?: Partial<BarnabyInsets>;
  dragOffset?: BarnabyPointLike;
  /** Barnaby's dismiss button rect; the bubble must not cover it. */
  dismissRect?: BarnabyRectLike | null;
  gap?: number;
  minTop?: number;
  bottomClearance?: number;
  /** Preferred max width (default 248 for the tip bubble; overlays may differ). */
  preferredMaxWidth?: number;
}): BubblePlacementResult {
  const { anchor, bubble, viewport } = params;
  const gap = finiteOr(params.gap, 10);
  const drag = params.dragOffset ?? { x: 0, y: 0 };
  const maxWidth = getBubbleMaxWidth(viewport.width, params.insets, params.preferredMaxWidth ?? 248);
  const effectiveBubble: BarnabySizeLike = {
    width: Math.min(bubble.width, maxWidth),
    height: bubble.height,
  };
  const clampOpts: ClampPositionOptions = {
    size: effectiveBubble,
    viewport,
    insets: params.insets,
    edgeMargin: 12,
    minTop: params.minTop ?? 12,
    bottomClearance: params.bottomClearance ?? 12,
  };

  const anchorCenterX = (anchor.left + anchor.right) / 2;
  const anchorCenterY = (anchor.top + anchor.bottom) / 2;
  const rawCandidates: Array<{ placement: BarnabyBubblePlacement; pos: BarnabyPointLike }> = [
    {
      placement: 'above',
      pos: { x: anchorCenterX - effectiveBubble.width / 2, y: anchor.top - effectiveBubble.height - gap },
    },
    {
      placement: 'below',
      pos: { x: anchorCenterX - effectiveBubble.width / 2, y: anchor.bottom + gap },
    },
    {
      placement: 'left',
      pos: { x: anchor.left - effectiveBubble.width - gap, y: anchorCenterY - effectiveBubble.height / 2 },
    },
    {
      placement: 'right',
      pos: { x: anchor.right + gap, y: anchorCenterY - effectiveBubble.height / 2 },
    },
  ];

  // Prefer the side with room: above first when Barnaby is in the lower half
  // (the common parked-at-bottom case), below first otherwise.
  const viewportMidY = finiteOr(viewport.offsetTop, 0) + viewport.height / 2;
  const ordered =
    anchorCenterY > viewportMidY
      ? rawCandidates
      : [rawCandidates[1], rawCandidates[0], rawCandidates[2], rawCandidates[3]];

  let best: BubblePlacementResult | null = null;
  let bestOverlap = Infinity;
  for (const candidate of ordered) {
    const clamped = clampPosition(
      { x: candidate.pos.x + drag.x, y: candidate.pos.y + drag.y },
      clampOpts
    );
    const rect = rectAt(clamped, effectiveBubble);
    let overlap = rectOverlapArea(rect, anchor);
    if (params.dismissRect) overlap += rectOverlapArea(rect, params.dismissRect);
    if (overlap === 0) {
      return { ...clamped, placement: candidate.placement, overlapsAnchor: false, maxWidth };
    }
    if (overlap < bestOverlap) {
      bestOverlap = overlap;
      best = { ...clamped, placement: candidate.placement, overlapsAnchor: true, maxWidth };
    }
  }
  // ordered is never empty, so best is always set.
  return best as BubblePlacementResult;
}

/** Parse computed `env(safe-area-inset-*)` probe values (px strings). */
export function parseSafeAreaInsets(values: {
  top?: string | number | null;
  right?: string | number | null;
  bottom?: string | number | null;
  left?: string | number | null;
}): BarnabyInsets {
  const parse = (v: string | number | null | undefined): number => {
    const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  };
  return {
    top: parse(values.top),
    right: parse(values.right),
    bottom: parse(values.bottom),
    left: parse(values.left),
  };
}

let safeAreaProbe: HTMLDivElement | null = null;

/**
 * Read live safe-area insets via a hidden probe element using CSS env().
 * Returns zeros outside the browser / when env() is unsupported.
 */
export function readSafeAreaInsets(doc?: Document): BarnabyInsets {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc?.body || typeof window === 'undefined') return { ...ZERO_INSETS };
  try {
    if (!safeAreaProbe || !safeAreaProbe.isConnected) {
      safeAreaProbe = targetDoc.createElement('div');
      safeAreaProbe.setAttribute('aria-hidden', 'true');
      safeAreaProbe.style.cssText =
        'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);' +
        'padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);';
      targetDoc.body.appendChild(safeAreaProbe);
    }
    const style = window.getComputedStyle(safeAreaProbe);
    return parseSafeAreaInsets({
      top: style.paddingTop,
      right: style.paddingRight,
      bottom: style.paddingBottom,
      left: style.paddingLeft,
    });
  } catch {
    return { ...ZERO_INSETS };
  }
}

/**
 * Visible viewport size/offset: visualViewport when available (on-screen
 * keyboard, pinch zoom, orientation), else the layout viewport.
 */
export function readVisualViewport(win?: Window): BarnabyViewportLike {
  const target = win ?? (typeof window !== 'undefined' ? window : undefined);
  if (!target) return { width: 1200, height: 800, offsetLeft: 0, offsetTop: 0 };
  const vv = target.visualViewport;
  if (vv && vv.width > 0 && vv.height > 0) {
    return {
      width: Math.round(vv.width),
      height: Math.round(vv.height),
      offsetLeft: Math.round(vv.offsetLeft || 0),
      offsetTop: Math.round(vv.offsetTop || 0),
    };
  }
  return {
    width: target.innerWidth,
    height: target.innerHeight,
    offsetLeft: 0,
    offsetTop: 0,
  };
}

/** Next blink delay: first blink soon after mount, then a natural 2–4.5s. */
export function nextBlinkDelayMs(isInitial: boolean, rng: () => number = Math.random): number {
  const min = isInitial ? 700 : 2000;
  const max = isInitial ? 1400 : 4500;
  return Math.round(min + rng() * (max - min));
}

/** Blink only when awake, visible and motion is allowed. */
export function shouldBlink(params: {
  prefersReducedMotion?: boolean;
  isSleeping?: boolean;
  isHidden?: boolean;
  isMinimized?: boolean;
  isFocusMode?: boolean;
}): boolean {
  return !(
    params.prefersReducedMotion ||
    params.isSleeping ||
    params.isHidden ||
    params.isMinimized ||
    params.isFocusMode
  );
}
