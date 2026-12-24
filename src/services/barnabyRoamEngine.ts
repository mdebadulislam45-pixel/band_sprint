import { BARNABY_MIN_TOP, getBarnabyFootprint } from '../utils/barnabyPosition';
/**
 * Barnaby Roam Engine — Lightweight Spatial Intelligence, Obstacle Avoidance & Event Bus
 *
 * Powers Barnaby's autonomous floating desktop-pet movement across BandSprint:
 * - Zero heavy dependencies (pure geometry + throttled DOM rect sampling)
 * - Understands interactive obstacles (buttons, inputs, dialogs, menus, exam elements)
 * - Computes smooth, organic flight destinations, resting perches, approach spots, and evasive glides
 * - Adapts cleanly across desktop (1360x768+) and mobile (360-430px) viewports
 */

export const BARNABY_LOCOMOTION_STATES = [
  'perched',
  'flying',
  'hovering',
  'landing',
  'walking',
  'looking',
  'sleeping',
  'dragging'
] as const;

export type BarnabyLocomotionState = (typeof BARNABY_LOCOMOTION_STATES)[number];

export type BarnabyFacing = 'left' | 'right';

export interface BarnabyPoint {
  x: number;
  y: number;
}

export interface BarnabySize {
  width: number;
  height: number;
}

export interface BarnabyRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  priority?: 'normal' | 'high' | 'critical';
}

export interface BarnabyViewportBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  size: BarnabySize;
}

export type BarnabyCompanionEventType =
  | 'dashboard_enter'
  | 'achievement'
  | 'task_completed'
  | 'mistake_detected'
  | 'study_encouragement'
  | 'summon'
  | 'hide'
  | 'pause_roam'
  | 'resume_roam';

export interface BarnabyCompanionEventDetail {
  type: BarnabyCompanionEventType;
  message?: string;
  skill?: string;
  route?: string;
}

export const BARNABY_COMPANION_EVENT = 'bandsprint_barnaby_companion_event';

/**
 * Dispatches a structured companion event so Barnaby reacts organically to learning moments.
 */
export function dispatchBarnabyEvent(
  type: BarnabyCompanionEventType,
  detail?: Omit<BarnabyCompanionEventDetail, 'type'>
): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<BarnabyCompanionEventDetail>(BARNABY_COMPANION_EVENT, {
        detail: { type, ...detail }
      })
    );
  } catch {
    // Safe no-op in non-DOM test environments
  }
}

/**
 * Responsive unclipped full-body purple fox/cat dimensions.
 * Expressive enough to read as a living companion without obscuring interface controls.
 */
export function getBarnabySize(viewportWidth: number): BarnabySize {
  // Single footprint model shared with rendering/clamping (character +
  // utility strip) so roaming never parks him half off-screen.
  return getBarnabyFootprint(viewportWidth);
}

/**
 * Computes safe viewport bounds respecting app header, mobile bottom navigation, and outer gutters.
 */
export function getSafeViewportBounds(
  viewportWidth: number,
  viewportHeight: number
): BarnabyViewportBounds {
  const safeW = Math.max(320, Math.round(viewportWidth || 1280));
  const safeH = Math.max(480, Math.round(viewportHeight || 768));
  const size = getBarnabySize(safeW);
  const isMobile = safeW < 768;

  const edgePad = isMobile ? 10 : 14;
  const headerClearance = BARNABY_MIN_TOP;
  const bottomClearance = isMobile ? 84 : 18;

  const minX = edgePad;
  const maxX = Math.max(minX, safeW - size.width - (isMobile ? 12 : 24));
  const minY = headerClearance;
  const maxY = Math.max(minY, safeH - size.height - bottomClearance);

  return { minX, maxX, minY, maxY, size };
}

/**
 * Clamps any coordinate strictly inside the visible safe viewport bounds.
 */
export function clampBarnabyPosition(
  pos: BarnabyPoint,
  viewportWidth: number,
  viewportHeight: number
): BarnabyPoint {
  const bounds = getSafeViewportBounds(viewportWidth, viewportHeight);
  return {
    x: Math.round(Math.max(bounds.minX, Math.min(bounds.maxX, pos.x))),
    y: Math.round(Math.max(bounds.minY, Math.min(bounds.maxY, pos.y)))
  };
}

/**
 * Computes rectangle intersection area in px^2.
 */
export function computeOverlapArea(a: BarnabyRect, b: BarnabyRect): number {
  const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  if (xOverlap <= 0) return 0;
  const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

/**
 * Builds Barnaby's bounding rectangle at a candidate top-left position.
 */
export function getBarnabyRectAt(pos: BarnabyPoint, size: BarnabySize): BarnabyRect {
  return {
    left: pos.x,
    top: pos.y,
    right: pos.x + size.width,
    bottom: pos.y + size.height
  };
}

function isElementVisible(el: HTMLElement): boolean {
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const opacity = parseFloat(style.opacity || '1');
      if (Number.isFinite(opacity) && opacity <= 0.05) return false;
    } catch {
      // Ignore computed style errors in non-standard DOM mocks
    }
  }
  return true;
}

function hasDirectVisibleText(el: HTMLElement): boolean {
  const nodes = el.childNodes;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (n && n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Samples visible interactive/blocking elements in the DOM to create avoidance zones.
 * Covers buttons, filter chips, search boxes, inputs, badges, card headings, card text, and dialogs.
 */
// Wave 1 speed: obstacle scans are the Barnaby hot path (periodic timer +
// scroll/click/input/MutationObserver, up to ~560 getBoundingClientRect
// plus a getComputedStyle per candidate). Cache the last scan briefly so
// bursts of triggers in the same moment share one scan, and never scan
// while the tab is hidden — nobody can see Barnaby cover anything then,
// and the last known obstacles are the safest answer for park decisions.
const OBSTACLE_CACHE_TTL_MS = 300;
let obstacleCache: { at: number; key: string; obstacles: BarnabyRect[] } | null = null;

export function collectScreenObstacles(doc?: Document): BarnabyRect[] {
  const targetDoc = doc || (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc || typeof targetDoc.querySelectorAll !== 'function') return [];

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

  const isRealDocument = !doc && typeof document !== 'undefined' && targetDoc === document;
  if (isRealDocument && document.hidden) {
    return obstacleCache?.obstacles ?? [];
  }
  const scrollX = typeof window !== 'undefined' ? window.scrollX || 0 : 0;
  const scrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
  const cacheKey = `${vw}x${vh}@${scrollX},${scrollY}`;
  if (
    isRealDocument &&
    obstacleCache &&
    obstacleCache.key === cacheKey &&
    Date.now() - obstacleCache.at < OBSTACLE_CACHE_TTL_MS
  ) {
    return obstacleCache.obstacles;
  }

  const obstacles: BarnabyRect[] = [];

  const pushRect = (rect: DOMRect, pad: number, priority: BarnabyRect['priority']) => {
    if (rect.width < 6 || rect.height < 6) return;
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) return;
    // Ignore giant full-screen wrappers that cover >85% of viewport unless they are actual modals/dialogs
    if (priority !== 'critical' && rect.width > vw * 0.85 && rect.height > vh * 0.85) return;
    obstacles.push({
      left: rect.left - pad,
      top: rect.top - pad,
      right: rect.right + pad,
      bottom: rect.bottom + pad,
      priority
    });
  };

  // Cheap rect bounds check BEFORE getComputedStyle: most candidates on a
  // long page are off-screen, and computed-style reads were the expensive
  // part of every scan. Semantics unchanged — off-screen/tiny elements
  // were already discarded by pushRect.
  const candidateRect = (el: HTMLElement): DOMRect | null => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 6 || rect.height < 6) return null;
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) return null;
    if (!isElementVisible(el)) return null;
    return rect;
  };

  // 1. Critical obstacles: open modals, dialogs, popovers, active inputs
  const criticalSelector =
    '[role="dialog"], [aria-modal="true"], [data-barnaby-avoid="critical"], input:focus, textarea:focus, select:focus, [contenteditable="true"]:focus';
  try {
    const criticalNodes = targetDoc.querySelectorAll(criticalSelector);
    for (let i = 0; i < criticalNodes.length && obstacles.length < 48; i++) {
      const el = criticalNodes[i] as HTMLElement;
      if (el.closest('[data-barnaby-overlay="true"]')) continue;
      const rect = candidateRect(el);
      if (!rect) continue;
      pushRect(rect, 18, 'critical');
    }
  } catch {
    // Ignore selector edge cases
  }

  // 2. High-priority interactive controls, search boxes, filter chips, navigation, and badges
  const highInteractiveSelector =
    'button, a[href], input, textarea, select, label, summary, [contenteditable="true"], [role="button"], [role="link"], [role="tab"], [role="radio"], [role="checkbox"], [role="switch"], [role="option"], [role="menuitem"], [role="search"], [role="searchbox"], [role="combobox"], form[role="search"], [aria-pressed], [aria-selected], [tabindex]:not([tabindex="-1"]), [data-barnaby-avoid], .exam-question, header, nav, aside, [class*="badge"], [data-testid*="badge"], [data-badge], [role="status"], main span.rounded-full';
  try {
    const highNodes = targetDoc.querySelectorAll(highInteractiveSelector);
    for (let i = 0; i < highNodes.length && obstacles.length < 240; i++) {
      const el = highNodes[i] as HTMLElement;
      if (el.closest('[data-barnaby-overlay="true"]')) continue;
      const rect = candidateRect(el);
      if (!rect) continue;
      const tag = el.tagName;
      const isFormControl =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON';
      if (!isFormControl && rect.width > vw * 0.85 && rect.height > vh * 0.5) continue;
      pushRect(rect, 10, 'high');
    }
  } catch {
    // Ignore
  }

  // 3. Card headings & card text (h1-h6, paragraphs, list items, table cells, and leaf text blocks inside main)
  try {
    const textSelector =
      'h1, h2, h3, h4, h5, h6, main p, main li, main td, main th, main dt, main dd, main blockquote, main figcaption, [data-testid*="heading"], [data-testid*="title"]';
    const textNodes = targetDoc.querySelectorAll(textSelector);
    const step = textNodes.length > 140 ? Math.ceil(textNodes.length / 140) : 1;
    for (let i = 0; i < textNodes.length && obstacles.length < 380; i += step) {
      const el = textNodes[i] as HTMLElement;
      if (el.closest('[data-barnaby-overlay="true"]')) continue;
      if (!el.textContent || el.textContent.trim().length === 0) continue;
      const rect = candidateRect(el);
      if (!rect) continue;
      if (rect.width > vw * 0.85 && rect.height > vh * 0.45) continue;
      pushRect(rect, 8, 'high');
    }

    // Leaf text divs/spans inside main cards (catches custom card headings/subtitles not wrapped in h1-h6/p)
    const leafNodes = targetDoc.querySelectorAll('main div, main span');
    const leafStep = leafNodes.length > 220 ? Math.ceil(leafNodes.length / 220) : 1;
    for (let i = 0; i < leafNodes.length && obstacles.length < 480; i += leafStep) {
      const el = leafNodes[i] as HTMLElement;
      if (el.closest('[data-barnaby-overlay="true"]')) continue;
      if (el.childElementCount > 2) continue;
      if (!hasDirectVisibleText(el)) continue;
      const rect = candidateRect(el);
      if (!rect) continue;
      if (rect.width > vw * 0.82 || rect.height > vh * 0.35) continue;
      pushRect(rect, 8, 'high');
    }
  } catch {
    // Ignore
  }

  // 4. Card containers themselves (prefers clean open margins over card interiors when margin space exists)
  try {
    const cardNodes = targetDoc.querySelectorAll(
      'main section, main article, [data-testid*="card"], [data-testid="daily-command-center-hero"], main .rounded-2xl, main .rounded-xl'
    );
    const step = cardNodes.length > 80 ? Math.ceil(cardNodes.length / 80) : 1;
    for (let i = 0; i < cardNodes.length && obstacles.length < 560; i += step) {
      const el = cardNodes[i] as HTMLElement;
      if (el.closest('[data-barnaby-overlay="true"]')) continue;
      const rect = candidateRect(el);
      if (!rect) continue;
      if (rect.width > vw * 0.78 || rect.height > vh * 0.68) continue;
      if (rect.width >= 60 && rect.height >= 44) {
        pushRect(rect, 8, 'normal');
      }
    }
  } catch {
    // Ignore
  }

  if (isRealDocument) {
    obstacleCache = { at: Date.now(), key: cacheKey, obstacles };
  }
  return obstacles;
}

/**
 * Computes weighted obstruction penalty for placing Barnaby at `pos`.
 * Zero means completely unobstructed open airspace or clean margin perch.
 */
export function scorePositionObstruction(
  pos: BarnabyPoint,
  size: BarnabySize,
  obstacles: BarnabyRect[]
): number {
  const barnabyRect = getBarnabyRectAt(pos, size);
  let penalty = 0;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const area = computeOverlapArea(barnabyRect, obs);
    if (area <= 0) continue;
    const weight = obs.priority === 'critical' ? 12 : obs.priority === 'high' ? 5 : 1;
    penalty += area * weight;
  }
  return penalty;
}

/**
 * Checks whether Barnaby is currently overlapping a critical or interactive/text UI obstacle.
 */
export function isPositionObstructed(
  pos: BarnabyPoint,
  size: BarnabySize,
  obstacles: BarnabyRect[],
  thresholdRatio = 0.015
): boolean {
  const barnabyArea = Math.max(1, size.width * size.height);
  const barnabyRect = getBarnabyRectAt(pos, size);

  let normalOverlap = 0;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const area = computeOverlapArea(barnabyRect, obs);
    if (area <= 0) continue;
    // Zero-tolerance on dialogs/focused inputs; near-zero tolerance on buttons, chips, search boxes, badges, headings, and text
    if (obs.priority === 'critical' && area > 0) {
      return true;
    }
    if (obs.priority === 'high' && area > Math.min(12, barnabyArea * 0.002)) {
      return true;
    }
    normalOverlap += area;
  }

  return normalOverlap > barnabyArea * thresholdRatio;
}

/**
 * Weighted obstruction along the straight transit path between two points.
 * Destination-only avoidance let Barnaby cross cards/controls mid-flight;
 * sampling the footprint along the segment closes that hole.
 */
export function scorePathObstruction(
  from: BarnabyPoint,
  to: BarnabyPoint,
  size: BarnabySize,
  obstacles: BarnabyRect[]
): number {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(dist / 28));
  let worst = 0;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const pt = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    worst = Math.max(worst, scorePositionObstruction(pt, size, obstacles));
  }
  return worst;
}

export function isPathClear(
  from: BarnabyPoint,
  to: BarnabyPoint,
  size: BarnabySize,
  obstacles: BarnabyRect[]
): boolean {
  return (
    !isPositionObstructed(to, size, obstacles) &&
    scorePositionObstruction(to, size, obstacles) === 0 &&
    scorePathObstruction(from, to, size, obstacles) === 0
  );
}

/**
 * Generates diverse natural resting perches and open flight waypoints across the viewport.
 */
export function generateCandidatePerches(
  viewportWidth: number,
  viewportHeight: number,
  options?: { includeMidAir?: boolean }
): Array<BarnabyPoint & { kind: 'edge' | 'corner' | 'air' }> {
  const b = getSafeViewportBounds(viewportWidth, viewportHeight);
  const spanX = Math.max(1, b.maxX - b.minX);
  const spanY = Math.max(1, b.maxY - b.minY);
  const isDesktop = viewportWidth >= 1024;

  // Keep left-side waypoints past the desktop sidebar (~230px) so Barnaby glides over open workspace margins
  const contentLeftX = isDesktop ? Math.min(b.maxX, Math.max(b.minX + 244, b.minX + spanX * 0.22)) : b.minX;

  const candidates: Array<BarnabyPoint & { kind: 'edge' | 'corner' | 'air' }> = [
    // Screen corners & classic perches
    { x: b.maxX, y: b.maxY, kind: 'corner' },
    { x: b.maxX, y: b.minY + 10, kind: 'corner' },
    { x: contentLeftX, y: b.maxY, kind: 'corner' },
    { x: contentLeftX, y: b.minY + 12, kind: 'corner' },

    // Right edge resting perches
    { x: b.maxX, y: b.minY + spanY * 0.22, kind: 'edge' },
    { x: b.maxX, y: b.minY + spanY * 0.42, kind: 'edge' },
    { x: b.maxX, y: b.minY + spanY * 0.62, kind: 'edge' },
    { x: b.maxX, y: b.minY + spanY * 0.82, kind: 'edge' },

    // Bottom edge perches (natural sitting ledges)
    { x: b.minX + spanX * 0.84, y: b.maxY, kind: 'edge' },
    { x: b.minX + spanX * 0.66, y: b.maxY, kind: 'edge' },
    { x: b.minX + spanX * 0.50, y: b.maxY, kind: 'edge' },
    { x: b.minX + spanX * 0.34, y: b.maxY, kind: 'edge' },

    // Upper margin perches (below header)
    { x: b.minX + spanX * 0.84, y: b.minY + 8, kind: 'edge' },
    { x: b.minX + spanX * 0.64, y: b.minY + 8, kind: 'edge' },
    { x: b.minX + spanX * 0.42, y: b.minY + 8, kind: 'edge' },

    // Left workspace gutter perches
    { x: contentLeftX, y: b.minY + spanY * 0.28, kind: 'edge' },
    { x: contentLeftX, y: b.minY + spanY * 0.52, kind: 'edge' },
    { x: contentLeftX, y: b.minY + spanY * 0.76, kind: 'edge' }
  ];

  if (options?.includeMidAir !== false) {
    // Graceful mid-air hover / cross-screen waypoints & dense 7x5 open-gutter grid
    const cols = 7;
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const gx = b.minX + (spanX * c) / (cols - 1);
        const gy = b.minY + (spanY * r) / (rows - 1);
        candidates.push({ x: gx, y: gy, kind: 'air' });
      }
    }
  }

  return candidates.map((pt) => ({
    ...clampBarnabyPosition(pt, viewportWidth, viewportHeight),
    kind: pt.kind
  }));
}

export function distanceBetween(a: BarnabyPoint, b: BarnabyPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Selects a smooth, non-obstructive flight destination at an organic distance.
 * Never picks an obstructed candidate for variety when clean unobstructed spots exist.
 */
export function pickNextRoamTarget(params: {
  current: BarnabyPoint;
  viewportWidth: number;
  viewportHeight: number;
  obstacles: BarnabyRect[];
  preferEdge?: boolean;
  minDistance?: number;
  rng?: () => number;
}): { point: BarnabyPoint; kind: 'edge' | 'corner' | 'air'; clear: boolean } {
  const {
    current,
    viewportWidth,
    viewportHeight,
    obstacles,
    preferEdge = false,
    minDistance = viewportWidth < 640 ? 90 : 140,
    rng = Math.random
  } = params;

  const bounds = getSafeViewportBounds(viewportWidth, viewportHeight);
  const candidates = generateCandidatePerches(viewportWidth, viewportHeight, {
    includeMidAir: !preferEdge
  });

  const evaluated = candidates.map((cand) => {
    const dist = distanceBetween(current, cand);
    const obstructed = isPositionObstructed(cand, bounds.size, obstacles);
    const obstruction = scorePositionObstruction(cand, bounds.size, obstacles);
    const pathObstruction = scorePathObstruction(current, cand, bounds.size, obstacles);
    const tooClosePenalty = dist < minDistance ? 80000 : 0;
    const edgeBonus = preferEdge && cand.kind !== 'air' ? -300 : 0;
    const varietyJitter = rng() * 650;
    return {
      cand,
      dist,
      obstructed,
      obstruction,
      pathObstruction,
      score: obstruction + pathObstruction + tooClosePenalty + edgeBonus + varietyJitter
    };
  });

  // Strictly prioritize candidates whose destination AND transit path are
  // completely clear; never dilute topPool with obstructed spots.
  const pathClear = evaluated.filter(
    (e) => !e.obstructed && e.obstruction === 0 && e.pathObstruction === 0
  );
  const completelyClear = pathClear.length > 0
    ? pathClear
    : evaluated.filter((e) => !e.obstructed && e.obstruction === 0);
  const nonObstructed = completelyClear.length > 0
    ? completelyClear
    : evaluated.filter((e) => !e.obstructed);

  const poolSource = (nonObstructed.length > 0 ? nonObstructed : evaluated).sort((a, b) => {
    if (nonObstructed.length === 0 && a.obstruction !== b.obstruction) {
      return a.obstruction - b.obstruction;
    }
    return a.score - b.score;
  });

  // Only diversify among destinations that are equally unobstructed (or at minimum distance)
  const bestObstruction = poolSource[0]?.obstruction ?? 0;
  const cleanTop = poolSource.filter(
    (e) => e.obstruction <= bestObstruction + 20 && e.dist >= minDistance
  );
  const topCandidates = cleanTop.length > 0 ? cleanTop : poolSource;
  const topPool = topCandidates.slice(0, Math.min(4, topCandidates.length));
  const chosen = topPool[Math.floor(rng() * topPool.length)] || poolSource[0];

  return {
    point: { x: chosen.cand.x, y: chosen.cand.y },
    kind: chosen.cand.kind,
    clear: !chosen.obstructed && chosen.obstruction === 0 && chosen.pathObstruction === 0
  };
}

/**
 * Picks a polite, unobtrusive attentive spot when Barnaby approaches with a helpful suggestion.
 */
export function pickApproachTarget(params: {
  current: BarnabyPoint;
  viewportWidth: number;
  viewportHeight: number;
  obstacles: BarnabyRect[];
}): BarnabyPoint {
  const { viewportWidth, viewportHeight, obstacles } = params;
  const bounds = getSafeViewportBounds(viewportWidth, viewportHeight);
  const spanX = Math.max(1, bounds.maxX - bounds.minX);
  const spanY = Math.max(1, bounds.maxY - bounds.minY);

  // Friendly attentive margins where speech bubble fits cleanly without blocking central text
  const preferredSpots: BarnabyPoint[] = [
    { x: bounds.maxX - 10, y: bounds.minY + spanY * 0.24 },
    { x: bounds.maxX - 10, y: bounds.maxY - 14 },
    { x: bounds.minX + spanX * 0.82, y: bounds.minY + 18 },
    { x: bounds.maxX - 12, y: bounds.minY + spanY * 0.52 },
    { x: bounds.minX + 16, y: bounds.maxY - 12 }
  ].map((pt) => clampBarnabyPosition(pt, viewportWidth, viewportHeight));

  let best = preferredSpots[0];
  let bestScore = Infinity;
  for (const pt of preferredSpots) {
    const score = scorePositionObstruction(pt, bounds.size, obstacles);
    if (score < bestScore) {
      bestScore = score;
      best = pt;
    }
  }
  if (!isPositionObstructed(best, bounds.size, obstacles)) {
    return best;
  }

  return (
    findNonObstructiveSpot({
      current: best,
      viewportWidth,
      viewportHeight,
      obstacles
    }) || best
  );
}

/**
 * Picks Barnaby's resting perch — honoring user's chosen resting spot when unobstructed.
 */
export function pickRestPerch(params: {
  current: BarnabyPoint;
  viewportWidth: number;
  viewportHeight: number;
  obstacles: BarnabyRect[];
  userRestSpot?: BarnabyPoint | null;
}): BarnabyPoint {
  const { current, viewportWidth, viewportHeight, obstacles, userRestSpot } = params;
  const bounds = getSafeViewportBounds(viewportWidth, viewportHeight);

  if (userRestSpot) {
    const clamped = clampBarnabyPosition(userRestSpot, viewportWidth, viewportHeight);
    if (!isPositionObstructed(clamped, bounds.size, obstacles)) {
      return clamped;
    }
  }

  return pickNextRoamTarget({
    current,
    viewportWidth,
    viewportHeight,
    obstacles,
    preferEdge: true,
    minDistance: 0
  }).point;
}

/**
 * Finds the nearest clean non-obstructive spot when a button, chip, search box, heading, card text, or dialog overlaps Barnaby.
 */
export function findNonObstructiveSpot(params: {
  current: BarnabyPoint;
  viewportWidth: number;
  viewportHeight: number;
  obstacles: BarnabyRect[];
}): BarnabyPoint | null {
  const { current, viewportWidth, viewportHeight, obstacles } = params;
  const bounds = getSafeViewportBounds(viewportWidth, viewportHeight);
  const clampedCurrent = clampBarnabyPosition(current, viewportWidth, viewportHeight);

  if (!isPositionObstructed(clampedCurrent, bounds.size, obstacles)) {
    return null;
  }

  // Probe local radial offsets first so Barnaby steps neatly aside from a button, chip, or heading, plus full viewport perches
  const candidates: BarnabyPoint[] = [];
  for (const radius of [36, 68, 108, 156]) {
    for (let angleIdx = 0; angleIdx < 8; angleIdx++) {
      const theta = (Math.PI * 2 * angleIdx) / 8;
      candidates.push(
        clampBarnabyPosition(
          {
            x: clampedCurrent.x + Math.cos(theta) * radius,
            y: clampedCurrent.y + Math.sin(theta) * radius
          },
          viewportWidth,
          viewportHeight
        )
      );
    }
  }
  for (const perch of generateCandidatePerches(viewportWidth, viewportHeight, { includeMidAir: true })) {
    candidates.push({ x: perch.x, y: perch.y });
  }

  let best: BarnabyPoint = { x: bounds.maxX, y: bounds.maxY };
  let bestIsClear = false;
  let bestScore = Infinity;

  for (const cand of candidates) {
    const isClear = !isPositionObstructed(cand, bounds.size, obstacles);
    const obstruction = scorePositionObstruction(cand, bounds.size, obstacles);
    const distBias = distanceBetween(clampedCurrent, cand) * 1.25;
    const total = obstruction + distBias;

    if (isClear && !bestIsClear) {
      bestIsClear = true;
      bestScore = total;
      best = cand;
    } else if (isClear === bestIsClear && total < bestScore) {
      bestScore = total;
      best = cand;
    }
  }

  return best;
}

/**
 * Computes a short horizontal walk/hop along a resting perch if the adjacent path is unobstructed.
 */
export function computeWalkStepTarget(params: {
  current: BarnabyPoint;
  viewportWidth: number;
  viewportHeight: number;
  obstacles: BarnabyRect[];
  preferredDirection?: BarnabyFacing;
}): { point: BarnabyPoint; facing: BarnabyFacing } | null {
  const { current, viewportWidth, viewportHeight, obstacles, preferredDirection } = params;
  const bounds = getSafeViewportBounds(viewportWidth, viewportHeight);
  const stepDist = viewportWidth < 640 ? 52 : 76;

  const directions: BarnabyFacing[] =
    preferredDirection === 'left'
      ? ['left', 'right']
      : preferredDirection === 'right'
      ? ['right', 'left']
      : current.x > (bounds.minX + bounds.maxX) / 2
      ? ['left', 'right']
      : ['right', 'left'];

  for (const dir of directions) {
    const dx = dir === 'left' ? -stepDist : stepDist;
    const candidate = clampBarnabyPosition(
      { x: current.x + dx, y: current.y },
      viewportWidth,
      viewportHeight
    );
    if (Math.abs(candidate.x - current.x) < 28) continue;
    if (!isPositionObstructed(candidate, bounds.size, obstacles)) {
      return { point: candidate, facing: dir };
    }
  }

  return null;
}

/**
 * Calculates organic flight duration proportional to distance (never frantic, never teleporting).
 */
export function computeFlightDurationMs(from: BarnabyPoint, to: BarnabyPoint): number {
  const dist = distanceBetween(from, to);
  if (dist < 10) return 450;
  return Math.round(Math.max(820, Math.min(2100, 720 + dist * 2.0)));
}

/**
 * Resolves Barnaby's horizontal facing direction based on travel delta.
 */
export function computeFacing(
  from: BarnabyPoint,
  to: BarnabyPoint,
  fallback: BarnabyFacing = 'right'
): BarnabyFacing {
  const dx = to.x - from.x;
  if (dx < -16) return 'left';
  if (dx > 16) return 'right';
  return fallback;
}
