import type {
  BarnabyEmoteId,
  BarnabyFelineBehavior,
} from '../../types/barnaby';
import type { BarnabyBadgeCssClass } from '../../utils/barnabyBadgeAnimations';
import { placeBubble, readSafeAreaInsets } from '../../utils/barnabyPosition';
import { BUILD_VERSION } from '../../config/buildVersion';

export const MINIMIZED_STORAGE_KEY = 'bandsprint_barnaby_float_minimized_v4';
export const SESSION_DISMISSED_STORAGE_KEY = 'bandsprint_barnaby_session_dismissed_v1';
export const BUBBLE_COLLAPSED_STORAGE_KEY = 'bandsprint_barnaby_bubble_collapsed_v1';
export const BUBBLE_POS_STORAGE_KEY = 'barnaby_bubble_pos_v1';
export const DOCKED_POS_STORAGE_KEY = 'barnaby_docked_pos_v1';
export const EXPANDED_SESSION_KEY = 'bandsprint_barnaby_expanded_session_v1';
export const BARNABY_AUTO_DOCK_IDLE_MS = 60_000;

/**
 * Build stamp injected by Vite define at build time (see vite.config.ts).
 * Rendered into the DOM (data-build-version) so a stale PWA shell is
 * identifiable, and used to reset the bubble-collapsed preference once
 * per deploy instead of silencing Barnaby forever.
 */
export const BARNABY_BUILD_VERSION: string = BUILD_VERSION;

/**
 * Legacy persisted positions are dead: the docked badge and expanded
 * character are pure-CSS corner anchored. Clear the old keys so a stale
 * drag offset can never detach Barnaby from his corner again.
 */
export function clearLegacyBarnabyPositionKeys(): void {
  try {
    localStorage.removeItem(DOCKED_POS_STORAGE_KEY);
    localStorage.removeItem(BUBBLE_POS_STORAGE_KEY);
    localStorage.removeItem(MINIMIZED_STORAGE_KEY);
  } catch {}
}
export const MICRO_BUBBLE_DURATION_MS = 3800;
export const ENERGETIC_DURATION_MS = 2800;
export const SETTLING_DURATION_MS = 18000;
export const PAW_LICK_DURATION_MS = 4800;
export const BORED_PHASE_DURATION_MS = 6500;
export const SLEEP_PHASE_DURATION_MS = 9000;
export const DEEP_SLEEP_IDLE_MS = 60000;
export const WRITING_TYPING_IDLE_WAKE_MS = 4500;
export const STUDY_FATIGUE_INTERVAL_MS = 35 * 60 * 1000;
export const IDLE_INITIAL_REST_MIN_MS = 2800;
export const IDLE_INITIAL_REST_MAX_MS = 5600;
export const IDLE_REST_MIN_MS = 4500;
export const IDLE_REST_MAX_MS = 10500;

export type AutonomousPhase =
  | 'settling'
  | 'walking_out'
  | 'paw_licking'
  | 'walking_back'
  | 'bored'
  | 'sleeping';

/** Sleep/bored flags that together decide whether Barnaby looks asleep. */
export interface BarnabySleepSnapshot {
  autonomousPhase: AutonomousPhase;
  isDeepSleeping: boolean;
  isSessionBored: boolean;
}

export function isBarnabyResting(s: BarnabySleepSnapshot): boolean {
  return (
    s.isDeepSleeping ||
    s.isSessionBored ||
    s.autonomousPhase === 'bored' ||
    s.autonomousPhase === 'sleeping'
  );
}

/**
 * Any real interaction (tap, hover, petting, typing, scrolling, returning
 * to the tab) wakes Barnaby from bored/sleeping/deep-sleep. Focus Mode is
 * the one exception: it is an explicit user choice (or a timed room), so
 * ambient interaction must not silently cancel it — tapping him does.
 */
export function shouldWakeOnInteraction(
  s: BarnabySleepSnapshot,
  isFocusModeActive: boolean
): boolean {
  return !isFocusModeActive && isBarnabyResting(s);
}

/** Cleared snapshot after a wake: every sleep flag off, phase settling. */
export function wakeBarnabySleep(s: BarnabySleepSnapshot): BarnabySleepSnapshot {
  return {
    autonomousPhase:
      s.autonomousPhase === 'bored' || s.autonomousPhase === 'sleeping'
        ? 'settling'
        : s.autonomousPhase,
    isDeepSleeping: false,
    isSessionBored: false,
  };
}

/**
 * Strictly mapped CSS animation classes guaranteed to exist in `src/index.css`.
 * Empty string `''` represents calm stillness between randomized idle micro-movements.
 * Only ONE class is ever applied to the isolated animation stage so CSS keyframes
 * and Framer Motion transforms can never conflict or flicker.
 */
export type BarnabyCssAnimationClass =
  | ''
  | 'animate-barnaby-float'
  | 'animate-barnaby-hop'
  | 'animate-barnaby-wiggle'
  | 'animate-barnaby-nap'
  | 'animate-barnaby-hover'
  | 'animate-barnaby-land'
  | 'animate-barnaby-walk-body'
  | 'animate-barnaby-drag'
  | 'animate-barnaby-bored'
  | 'animate-barnaby-proud'
  | 'animate-barnaby-encouraging'
  | 'animate-barnaby-celebratory'
  | Exclude<BarnabyBadgeCssClass, ''>
  | 'barnaby-rig-breathe-slow'
  | 'barnaby-rig-nod'
  | 'barnaby-rig-paw-left'
  | 'barnaby-rig-paw-right'
  | 'barnaby-natural-ear-twitch'
  | 'barnaby-natural-head-tilt';

export type BarnabyNaturalMotion = 'breathe' | 'ear_twitch' | 'head_tilt';

export interface NaturalMotionSpec {
  id: Exclude<BarnabyNaturalMotion, 'breathe'>;
  cssClass: 'barnaby-natural-ear-twitch' | 'barnaby-natural-head-tilt';
  durationMs: number;
  weight: number;
}

export const NATURAL_MOTION_POOL: readonly NaturalMotionSpec[] = [
  { id: 'ear_twitch', cssClass: 'barnaby-natural-ear-twitch', durationMs: 900, weight: 52 },
  { id: 'head_tilt', cssClass: 'barnaby-natural-head-tilt', durationMs: 2200, weight: 48 },
];

export const NATURAL_MOTION_CLASS_MAP: Record<BarnabyNaturalMotion, string> = {
  breathe: 'barnaby-rig-breathe',
  ear_twitch: 'barnaby-natural-ear-twitch',
  head_tilt: 'barnaby-natural-head-tilt',
};

export function pickNextNaturalMotion(previous: BarnabyNaturalMotion | null): NaturalMotionSpec {
  const candidates = NATURAL_MOTION_POOL.filter((item) => item.id !== previous);
  const pool = candidates.length > 0 ? candidates : NATURAL_MOTION_POOL;
  const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0);
  let cursor = Math.random() * totalWeight;
  for (const candidate of pool) {
    cursor -= candidate.weight;
    if (cursor <= 0) return candidate;
  }
  return pool[0];
}

export type BarnabyIdleMicroAction =
  | 'rest'
  | 'wing_tap'
  | 'wing_shift_left'
  | 'wing_shift_right'
  | 'eye_blink'
  | 'curious_nod'
  | 'gentle_breathe'
  | 'soft_float';

export interface IdleMicroActionSpec {
  id: Exclude<BarnabyIdleMicroAction, 'rest'>;
  cssClass: BarnabyCssAnimationClass;
  durationMs: number;
  weight: number;
}

export const IDLE_MICRO_ACTION_POOL: readonly IdleMicroActionSpec[] = [
  { id: 'eye_blink', cssClass: '', durationMs: 1850, weight: 26 },
  { id: 'gentle_breathe', cssClass: 'barnaby-rig-breathe-slow', durationMs: 5200, weight: 22 },
  { id: 'curious_nod', cssClass: 'barnaby-rig-nod', durationMs: 2400, weight: 16 },
  { id: 'soft_float', cssClass: 'animate-barnaby-float', durationMs: 3600, weight: 16 },
  { id: 'wing_shift_left', cssClass: 'barnaby-natural-ear-twitch', durationMs: 900, weight: 10 },
  { id: 'wing_shift_right', cssClass: 'barnaby-natural-head-tilt', durationMs: 2200, weight: 10 },
];

export const IDLE_MICRO_ACTION_MAP: Record<BarnabyIdleMicroAction, BarnabyCssAnimationClass> = {
  rest: '',
  eye_blink: '',
  gentle_breathe: 'barnaby-rig-breathe-slow',
  wing_tap: '',
  curious_nod: 'barnaby-rig-nod',
  wing_shift_left: 'barnaby-natural-ear-twitch',
  wing_shift_right: 'barnaby-natural-head-tilt',
  soft_float: 'animate-barnaby-float',
};

export function pickNextIdleMicroAction(
  previous: BarnabyIdleMicroAction | null
): IdleMicroActionSpec {
  const candidates = IDLE_MICRO_ACTION_POOL.filter((item) => item.id !== previous);
  const totalWeight = candidates.reduce((sum, item) => sum + item.weight, 0);
  let cursor = Math.random() * totalWeight;
  for (const candidate of candidates) {
    cursor -= candidate.weight;
    if (cursor <= 0) return candidate;
  }
  return candidates[0];
}

export function resolveBarnabyCssAnimationClass(params: {
  isDragging: boolean;
  shouldPlayHappySpin: boolean;
  isSevenDayStreakCelebration: boolean;
  previewBadgeCssClass: BarnabyBadgeCssClass;
  equippedBadgeCssClass: BarnabyBadgeCssClass;
  activeEmote: BarnabyEmoteId | null;
  isEnergetic: boolean;
  isPurring: boolean;
  isLandingToIdle: boolean;
  activeFelineBehavior: BarnabyFelineBehavior;
  isSleepActive: boolean;
  shouldPlayEncouragingIdle: boolean;
  shouldPlayProud: boolean;
  shouldPlayBored: boolean;
  idleMicroAction: BarnabyIdleMicroAction;
}): BarnabyCssAnimationClass {
  const {
    isDragging,
    shouldPlayHappySpin,
    isSevenDayStreakCelebration,
    previewBadgeCssClass,
    equippedBadgeCssClass,
    activeEmote,
    isEnergetic,
    isPurring,
    isLandingToIdle,
    activeFelineBehavior,
    isSleepActive,
    shouldPlayEncouragingIdle,
    shouldPlayProud,
    shouldPlayBored,
    idleMicroAction,
  } = params;

  if (isDragging) return 'animate-barnaby-drag';
  if (previewBadgeCssClass) return previewBadgeCssClass;
  if (shouldPlayHappySpin || activeEmote === 'celebrating' || isEnergetic) {
    return 'animate-barnaby-hop';
  }
  if (isSevenDayStreakCelebration && !isSleepActive) {
    return 'animate-barnaby-celebratory';
  }
  if (isPurring || activeEmote === 'surprised') {
    return 'animate-barnaby-wiggle';
  }
  if (isLandingToIdle) return 'animate-barnaby-land';
  if (activeFelineBehavior === 'walking') return 'animate-barnaby-walk-body';
  if (isSleepActive) return 'animate-barnaby-nap';
  if (
    equippedBadgeCssClass &&
    activeFelineBehavior !== 'bored' &&
    activeFelineBehavior !== 'thinking'
  ) {
    return equippedBadgeCssClass;
  }
  if (activeFelineBehavior === 'proud' || activeEmote === 'proud' || shouldPlayProud) {
    return 'animate-barnaby-proud';
  }
  if (
    activeFelineBehavior === 'encouraging' ||
    shouldPlayEncouragingIdle ||
    activeEmote === 'encouraging'
  ) {
    return 'animate-barnaby-encouraging';
  }
  if (activeFelineBehavior === 'bored' || shouldPlayBored) {
    return 'animate-barnaby-bored';
  }
  if (activeFelineBehavior === 'idle') {
    return IDLE_MICRO_ACTION_MAP[idleMicroAction];
  }
  return '';
}

export const DASHBOARD_PATHS = new Set(['/', '/dashboard', '/home']);
export const TIMED_EXAM_PATHS = new Set(['/practice/listening', '/practice/speaking']);

export const AMBIENT_TIPS: readonly string[] = [
  'Watch for qualifier words that narrow a statement before choosing True or False.',
  'Replace repeated simple verbs with precise academic collocations.',
  'In Listening, stay attentive through self-corrections before locking in an answer.',
  'IELTS Reading tests meaning through paraphrase rather than exact word matches.',
  'A clear Task 1 overview summarizing key trends protects your Task Achievement band.',
  'Steady, deliberate accuracy outperforms rushing through timed sections.',
  'During Speaking Part 2, structure your response chronologically to sustain coherence.',
  'Check subject-verb agreement and complex clause punctuation in your final two minutes.',
  'False means the passage contradicts the claim; Not Given means it is absent.',
  'Open my mentor drawer anytime for targeted feedback on your current section.',
];

export function isGlobalExamRunning(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__);
}

export function readMinimizedPreference(): boolean {
  // Expanded is per-session only and never persisted across sessions:
  // every fresh session starts docked. Only an explicit expand earlier
  // in THIS session (sessionStorage) restores the expanded character.
  if (typeof sessionStorage === 'undefined') return true;
  try {
    return sessionStorage.getItem(EXPANDED_SESSION_KEY) !== 'true';
  } catch {
    return true;
  }
}

export function saveExpandedSessionPreference(expanded: boolean): void {
  try {
    if (expanded) sessionStorage.setItem(EXPANDED_SESSION_KEY, 'true');
    else sessionStorage.removeItem(EXPANDED_SESSION_KEY);
  } catch {}
  // Never persist expanded/minimized in localStorage again.
  try {
    localStorage.removeItem(MINIMIZED_STORAGE_KEY);
  } catch {}
}

export function readSessionDismissedPreference(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(SESSION_DISMISSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveSessionDismissedPreference(dismissed: boolean): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (dismissed) sessionStorage.setItem(SESSION_DISMISSED_STORAGE_KEY, 'true');
    else sessionStorage.removeItem(SESSION_DISMISSED_STORAGE_KEY);
  } catch {}
}

export function readBubbleCollapsedPreference(): boolean {
  // Collapsed is scoped to the build version: a new deploy resets it
  // once, so an old collapse can never silence tips forever. Legacy
  // plain 'true' values are from an older build and reset too.
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(BUBBLE_COLLAPSED_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { version?: unknown; collapsed?: unknown };
    return parsed.version === BARNABY_BUILD_VERSION && parsed.collapsed === true;
  } catch {
    return false;
  }
}

export function saveBubbleCollapsedPreference(collapsed: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      BUBBLE_COLLAPSED_STORAGE_KEY,
      JSON.stringify({ version: BARNABY_BUILD_VERSION, collapsed })
    );
  } catch {}
}

export function readBubbleOffsetPreference(): { dx: number; dy: number } {
  if (typeof localStorage === 'undefined') return { dx: 0, dy: 0 };
  try {
    const raw = localStorage.getItem(BUBBLE_POS_STORAGE_KEY);
    if (!raw) return { dx: 0, dy: 0 };
    const parsed = JSON.parse(raw) as { dx?: unknown; dy?: unknown };
    if (
      typeof parsed.dx === 'number' &&
      typeof parsed.dy === 'number' &&
      Number.isFinite(parsed.dx) &&
      Number.isFinite(parsed.dy)
    ) {
      return {
        dx: Math.max(-480, Math.min(480, Math.round(parsed.dx))),
        dy: Math.max(-480, Math.min(480, Math.round(parsed.dy))),
      };
    }
    return { dx: 0, dy: 0 };
  } catch {
    return { dx: 0, dy: 0 };
  }
}

export function saveBubbleOffsetPreference(dx: number, dy: number): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      BUBBLE_POS_STORAGE_KEY,
      JSON.stringify({ dx: Math.round(dx), dy: Math.round(dy) })
    );
  } catch {}
}

export function computeSafeOverlayScreenPosition(params: {
  anchorX: number;
  anchorY: number;
  anchorSize: number;
  overlayWidth: number;
  overlayHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  dragDx?: number;
  dragDy?: number;
  minTop?: number;
}): { x: number; y: number } {
  const {
    anchorX,
    anchorY,
    anchorSize,
    overlayWidth,
    overlayHeight,
    viewportWidth,
    viewportHeight,
    dragDx = 0,
    dragDy = 0,
    minTop = 72,
  } = params;
  const placed = placeBubble({
    anchor: {
      left: anchorX,
      top: anchorY,
      right: anchorX + anchorSize,
      bottom: anchorY + anchorSize,
    },
    bubble: { width: overlayWidth, height: overlayHeight },
    viewport: { width: viewportWidth, height: viewportHeight },
    insets: readSafeAreaInsets(),
    dragOffset: { x: dragDx, y: dragDy },
    minTop,
    preferredMaxWidth: overlayWidth,
    bottomClearance: viewportWidth < 768 ? 96 : 12,
  });
  return { x: placed.x, y: placed.y };
}

export function computeSafePatrolBounds(dragDx: number, dragDy: number): {
  isMobile: boolean;
  availableSpan: number;
  minRelDx: number;
} {
  if (typeof window === 'undefined') {
    return { isMobile: true, availableSpan: 0, minRelDx: 0 };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isMobile = vw < 768;
  const effWidth = isMobile ? 60 : 84;
  const effHeight = isMobile ? 60 : 84;
  const rightInset = 20;
  const bottomInset = isMobile ? 76 : 12;
  const baseAnchorX = vw - effWidth - rightInset + dragDx;
  const barnabyTopY = vh - bottomInset - effHeight + dragDy;
  const barnabyBottomY = barnabyTopY + effHeight;

  let minLeftX = 16;
  if (typeof document !== 'undefined') {
    const protectedNodes = document.querySelectorAll<HTMLElement>(
      '[data-testid="daily-command-center-hero"], main .max-w-6xl, main .max-w-5xl, main .max-w-4xl, main .max-w-3xl, main section, main article'
    );
    protectedNodes.forEach((node) => {
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const overlapsVertically =
        barnabyTopY < rect.bottom + 16 && barnabyBottomY > rect.top - 16;
      if (overlapsVertically) {
        minLeftX = Math.max(minLeftX, Math.ceil(rect.right + 16));
      }
    });
  }

  const maxRightX = vw - effWidth - rightInset;
  const safeMinLeftX = Math.min(maxRightX, minLeftX);
  const minRelDx = Math.min(0, safeMinLeftX - baseAnchorX);
  const maxRelDx = Math.min(0, maxRightX - baseAnchorX);
  const availableSpan =
    baseAnchorX >= minLeftX ? Math.max(0, maxRelDx - minRelDx) : 0;

  return { isMobile, availableSpan, minRelDx };
}

/**
 * Routes where Barnaby's tip bubble would sit over the work itself —
 * the writing editor, speaking/reading practice answer areas, the
 * mock-test picker and timed sprint drills. The docked badge stays
 * (small, corner-anchored, obstacle-avoiding); only the unsolicited
 * bubble is suppressed. Exam/listening/partner-call routes hide
 * Barnaby entirely elsewhere. Pure + exported for tests.
 */
const BARNABY_OCCLUDING_PREFIXES = [
  '/practice/writing',
  '/practice/speaking/practice',
  '/practice/reading/practice',
  '/practice/mock-tests',
  '/practice/sprint',
  '/learn/daily-sprint',
] as const;

export function isBarnabyOccludingPath(path: string): boolean {
  const clean = (path || '/').split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  return BARNABY_OCCLUDING_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}
