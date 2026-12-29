/**
 * Barnaby layering / obstacle / bubble-route guard (Wave 4).
 *
 * Layer contract (single source of truth):
 * - Barnaby character, docked badge and micro-bubble: z-30.
 * - Barnaby quick menu: z-40.
 * - Barnaby tutor drawer: z-[45] (above Barnaby, below app modals).
 * - App modals/dialogs: z-50+ (ResponsiveModal z-[90]).
 * Barnaby must NEVER be raised above a modal/dialog — the old drawer-clear
 * state used z-[55], which put him over Privacy/Terms (z-50).
 */
import {
  clampPosition,
  type BarnabyInsets,
  type BarnabyPointLike,
  type BarnabyRectLike,
  type BarnabySizeLike,
  type BarnabyViewportLike,
} from '../../utils/barnabyPosition';
import type { BarnabyRect } from '../../services/barnabyRoamEngine';
import { isCdExamPath, isListeningPath, isPartnerCallPath } from '../../router/useAppRouter';

export { isCdExamPath, isListeningPath, isPartnerCallPath };

export const BARNABY_LAYER_Z = 30;
export const BARNABY_QUICK_MENU_Z = 40;
export const BARNABY_DRAWER_Z = 45;
export const MODAL_LAYER_Z = 90;

/**
 * Extra obstacles the roam engine's scan misses or under-weights:
 * open menus/popovers/listboxes (account menu), dialogs, headings and
 * every real interactive control. Tagged `critical` so parking treats
 * them as zero-tolerance: Barnaby never settles covering them.
 */
export const EXTRA_OBSTACLE_SELECTOR = [
  // Whole-card no-park zones (dashboard hero, Up Next): covering card
  // body text/CTA corner is still covering content, even when the exact
  // pixels under him are not a button/heading.
  '[data-barnaby-avoid]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[role="tooltip"]',
  '[data-state="open"]',
  'h1, h2, h3',
  'button, a[href], input, textarea, select, summary',
  '[role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"]',
  'header, nav',
].join(', ');

export function collectExtraObstacles(
  doc?: Document,
  viewportWidth?: number,
  viewportHeight?: number
): BarnabyRect[] {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc || typeof targetDoc.querySelectorAll !== 'function') return [];
  const vw =
    viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1280);
  const vh =
    viewportHeight ?? (typeof window !== 'undefined' ? window.innerHeight : 768);
  const obstacles: BarnabyRect[] = [];
  try {
    const nodes = targetDoc.querySelectorAll(EXTRA_OBSTACLE_SELECTOR);
    for (let i = 0; i < nodes.length && obstacles.length < 320; i += 1) {
      const el = nodes[i] as HTMLElement;
      if (el.closest?.('[data-barnaby-overlay="true"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 6 || rect.height < 6) continue;
      if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) {
        continue;
      }
      // Skip giant wrappers (full-screen layout shells) unless dialog/menu.
      const role = el.getAttribute?.('role');
      const isOverlay =
        role === 'dialog' || role === 'menu' || role === 'listbox' ||
        el.getAttribute?.('aria-modal') === 'true';
      if (!isOverlay && rect.width > vw * 0.92 && rect.height > vh * 0.92) continue;
      obstacles.push({
        left: rect.left - 6,
        top: rect.top - 6,
        right: rect.right + 6,
        bottom: rect.bottom + 6,
        priority: 'critical',
      });
    }
  } catch {
    // Selector/DOM edge cases: fall back to the roam engine's scan alone.
  }
  return obstacles;
}

export function mergeObstacles(
  base: BarnabyRect[],
  extra: BarnabyRect[]
): BarnabyRect[] {
  return extra.length === 0 ? base : [...extra, ...base];
}

export function overlapArea(a: BarnabyRectLike, b: BarnabyRectLike): number {
  const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (x <= 0) return 0;
  const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return y <= 0 ? 0 : x * y;
}

function rectAt(pos: BarnabyPointLike, size: BarnabySizeLike): BarnabyRectLike {
  return {
    left: pos.x,
    top: pos.y,
    right: pos.x + size.width,
    bottom: pos.y + size.height,
  };
}

/** Strict: any overlap with a critical (interactive/menu/dialog/heading) rect. */
export function isInteractiveObstructed(
  pos: BarnabyPointLike,
  size: BarnabySizeLike,
  obstacles: BarnabyRect[]
): boolean {
  const rect = rectAt(pos, size);
  return obstacles.some(
    (obs) => obs.priority === 'critical' && overlapArea(rect, obs) > 0
  );
}

export function obstructionScore(
  pos: BarnabyPointLike,
  size: BarnabySizeLike,
  obstacles: BarnabyRect[]
): number {
  const rect = rectAt(pos, size);
  let score = 0;
  for (const obs of obstacles) {
    const area = overlapArea(rect, obs);
    if (area <= 0) continue;
    score += area * (obs.priority === 'critical' ? 12 : obs.priority === 'high' ? 5 : 1);
  }
  return score;
}

/**
 * Nearest safe parking spot, fully clamped on-screen (footprint incl. the
 * hide button, which lives inside the container). Tier 1: overlaps
 * nothing. Tier 2: overlaps no critical interactive/menu/dialog/heading
 * rect (may touch card body text on dense screens). Returns null when
 * even tier 2 is impossible — caller docks Barnaby to the badge instead
 * of settling over controls.
 */
export function pickSafeParkSpot(params: {
  current: BarnabyPointLike;
  size: BarnabySizeLike;
  viewport: BarnabyViewportLike;
  insets?: Partial<BarnabyInsets>;
  edgeMargin?: number;
  minTop?: number;
  bottomClearance?: number;
  obstacles: BarnabyRect[];
}): BarnabyPointLike | null {
  const { current, size, obstacles } = params;
  const clampOpts = {
    size,
    viewport: params.viewport,
    insets: params.insets,
    edgeMargin: params.edgeMargin ?? 10,
    minTop: params.minTop,
    bottomClearance: params.bottomClearance,
  };
  const origin = clampPosition({ x: -1e9, y: -1e9 }, clampOpts);
  const corner = clampPosition({ x: 1e9, y: 1e9 }, clampOpts);
  const spanX = Math.max(0, corner.x - origin.x);
  const spanY = Math.max(0, corner.y - origin.y);

  const candidates: BarnabyPointLike[] = [clampPosition(current, clampOpts)];
  const cols = 9;
  const rows = 9;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      candidates.push(
        clampPosition(
          {
            x: origin.x + (spanX * c) / (cols - 1),
            y: origin.y + (spanY * r) / (rows - 1),
          },
          clampOpts
        )
      );
    }
  }

  let bestTier1: BarnabyPointLike | null = null;
  let bestTier1Dist = Infinity;
  let bestTier2: BarnabyPointLike | null = null;
  let bestTier2Key = Infinity;
  for (const cand of candidates) {
    const dist = Math.hypot(cand.x - current.x, cand.y - current.y);
    const score = obstructionScore(cand, size, obstacles);
    if (score === 0) {
      if (dist < bestTier1Dist) {
        bestTier1Dist = dist;
        bestTier1 = cand;
      }
      continue;
    }
    if (!isInteractiveObstructed(cand, size, obstacles)) {
      const key = score + dist * 4;
      if (key < bestTier2Key) {
        bestTier2Key = key;
        bestTier2 = cand;
      }
    }
  }
  return bestTier1 ?? bestTier2;
}

/** Total overlap area with critical (interactive) rects only. */
export function criticalOverlapArea(
  pos: BarnabyPointLike,
  size: BarnabySizeLike,
  obstacles: BarnabyRect[]
): number {
  const rect = rectAt(pos, size);
  return obstacles.reduce(
    (sum, obs) => sum + (obs.priority === 'critical' ? overlapArea(rect, obs) : 0),
    0
  );
}

/**
 * Docked-badge parking: tier 1/2 as pickSafeParkSpot, else the
 * least-occluding grid spot when it strictly improves on the current
 * corner. On dense dashboards every 72px spot touches some heading or
 * control, so zero-overlap-or-stay left the badge sitting on the
 * UI-sounds toggle; least-occlusion at least moves it off controls.
 * Returns null when nothing beats the current spot.
 */
export function pickDockSpot(params: {
  current: BarnabyPointLike;
  size: BarnabySizeLike;
  viewport: BarnabyViewportLike;
  insets?: Partial<BarnabyInsets>;
  edgeMargin?: number;
  minTop?: number;
  bottomClearance?: number;
  obstacles: BarnabyRect[];
}): BarnabyPointLike | null {
  const safe = pickSafeParkSpot(params);
  if (safe) return safe;
  const clampOpts = {
    size: params.size,
    viewport: params.viewport,
    insets: params.insets,
    edgeMargin: params.edgeMargin ?? 10,
    minTop: params.minTop,
    bottomClearance: params.bottomClearance,
  };
  const origin = clampPosition({ x: -1e9, y: -1e9 }, clampOpts);
  const corner = clampPosition({ x: 1e9, y: 1e9 }, clampOpts);
  const currentArea = criticalOverlapArea(params.current, params.size, params.obstacles);
  let best: BarnabyPointLike | null = null;
  let bestKey = Infinity;
  const cols = 13;
  const rows = 13;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const cand = clampPosition(
        {
          x: origin.x + ((corner.x - origin.x) * c) / (cols - 1),
          y: origin.y + ((corner.y - origin.y) * r) / (rows - 1),
        },
        clampOpts
      );
      const area = criticalOverlapArea(cand, params.size, params.obstacles);
      if (area >= currentArea) continue;
      const key = area + Math.hypot(cand.x - params.current.x, cand.y - params.current.y) * 4;
      if (key < bestKey) {
        bestKey = key;
        best = cand;
      }
    }
  }
  return best;
}

/** A bubble is only valid on the route it was created for. */
export function bubbleMatchesRoute(
  bubbleRoute: string | null,
  currentPath: string
): boolean {
  if (!bubbleRoute) return false;
  const norm = (p: string) => (p || '/').replace(/\/+$/, '') || '/';
  return norm(bubbleRoute) === norm(currentPath);
}

/**
 * Route-correct ambient bubble tips. Skill-specific advice only appears
 * on that skill's pages; account/settings pages get neutral account
 * guidance; exam routes get nothing.
 */
export function getRouteBubbleTips(path: string): readonly string[] {
  const p = (path || '/').replace(/\/+$/, '') || '/';
  if (isCdExamPath(p)) return [];
  if (p === '/' || p === '/dashboard' || p === '/home') {
    return [
      'Start with today’s priority block, then review one recent mistake.',
      'Steady daily accuracy beats one long rushed session.',
      'Tap me anytime for guidance on this screen.',
    ];
  }
  if (p.startsWith('/practice/listening')) {
    return [
      'In Listening, stay attentive through self-corrections before locking in an answer.',
      'Watch for signpost words that signal a new section or speaker change.',
    ];
  }
  if (p.startsWith('/practice/reading')) {
    return [
      'IELTS Reading tests meaning through paraphrase rather than exact word matches.',
      'False means the passage contradicts the claim; Not Given means it is absent.',
    ];
  }
  if (p.startsWith('/practice/writing')) {
    return [
      'A clear Task 1 overview summarizing key trends protects your Task Achievement band.',
      'Check subject-verb agreement and clause punctuation in your final two minutes.',
    ];
  }
  if (p.startsWith('/practice/speaking')) {
    return [
      'During Speaking Part 2, structure your response chronologically to sustain coherence.',
      'Extend each answer with a reason and a short example.',
    ];
  }
  if (p.startsWith('/practice')) {
    return [
      'Pick one skill and finish a focused set before switching.',
      'Reviewing each mistake pattern prevents repeat band drops.',
    ];
  }
  if (p.startsWith('/learn/vocabulary') || p.startsWith('/learn/collocations')) {
    return ['Learn each word inside a collocation, not on its own.'];
  }
  if (p.startsWith('/learn/grammar')) {
    return ['One accurate complex sentence beats three risky ones.'];
  }
  if (p.startsWith('/learn')) {
    return [
      'Work through one lesson, then apply it in a short practice set.',
      'Note the example sentence, not just the rule.',
    ];
  }
  if (p.startsWith('/progress')) {
    return ['Look for the recurring pattern, not just the latest score.'];
  }
  if (p.startsWith('/profile')) {
    return [
      'Your account and study preferences live here — tap me if you need guidance.',
      'Keep your target band and exam date current so your plan stays accurate.',
    ];
  }
  return ['Tap me anytime for focused guidance on this screen.'];
}


/**
 * True while an app modal/dialog is open. Barnaby (dock, character,
 * bubble, quick menu) yields completely instead of sitting beside or
 * under a modal. His own tutor drawer is excluded — it is his surface,
 * and the dock legitimately stays mounted behind it.
 */
export function hasOpenAppModal(doc?: Document): boolean {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc || typeof targetDoc.querySelectorAll !== 'function') return false;
  try {
    const nodes = targetDoc.querySelectorAll('[aria-modal="true"]');
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i] as HTMLElement;
      if (el.closest?.('[data-testid="barnaby-tutor-drawer"]')) continue;
      if (el.closest?.('[data-barnaby-overlay="true"]')) continue;
      if (el.getAttribute?.('aria-hidden') === 'true') continue;
      const rect =
        typeof el.getBoundingClientRect === 'function'
          ? el.getBoundingClientRect()
          : null;
      if (rect && rect.width <= 0 && rect.height <= 0) continue;
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Bubble obstruction is interactive controls only. Body text (main p/li,
 * headings) must never suppress a tip — on text-dense pages that made
 * the bubble permanently invisible. Dialogs/menus/nav still count:
 * covering them would block real interaction.
 */
export const BUBBLE_OBSTRUCTION_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="dialog"]',
  '[aria-modal="true"]',
  'header',
  'nav',
  '[data-barnaby-protect]',
].join(', ');
