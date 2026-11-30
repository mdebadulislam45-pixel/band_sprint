import type {
  BarnabyEmoteId,
  BarnabyFelineBehavior,
} from '../../types/barnaby';
import type { BarnabyBadgeCssClass } from '../../utils/barnabyBadgeAnimations';

export const MINIMIZED_STORAGE_KEY = 'bandsprint_barnaby_float_minimized_v1';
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
  | 'barnaby-rig-wing-left'
  | 'barnaby-rig-wing-right';

export type BarnabyNaturalMotion = 'breathe' | 'ear_twitch' | 'head_tilt';

export interface NaturalMotionSpec {
  id: Exclude<BarnabyNaturalMotion, 'breathe'>;
  cssClass: 'barnaby-natural-ear-twitch' | 'barnaby-natural-head-tilt';
  durationMs: number;
  weight: number;
}

export const NATURAL_MOTION_POOL: readonly NaturalMotionSpec[] = [
  { id: 'ear_twitch', cssClass: 'barnaby-natural-ear-twitch', durationMs: 460, weight: 52 },
  { id: 'head_tilt', cssClass: 'barnaby-natural-head-tilt', durationMs: 1680, weight: 48 },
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
  { id: 'eye_blink', cssClass: '', durationMs: 1850, weight: 28 },
  { id: 'gentle_breathe', cssClass: 'barnaby-rig-breathe-slow', durationMs: 2600, weight: 22 },
  { id: 'wing_tap', cssClass: 'animate-barnaby-wiggle', durationMs: 700, weight: 16 },
  { id: 'curious_nod', cssClass: 'barnaby-rig-nod', durationMs: 2100, weight: 14 },
  { id: 'wing_shift_left', cssClass: 'barnaby-rig-wing-left', durationMs: 1700, weight: 7 },
  { id: 'wing_shift_right', cssClass: 'barnaby-rig-wing-right', durationMs: 1700, weight: 7 },
  { id: 'soft_float', cssClass: 'animate-barnaby-float', durationMs: 3600, weight: 6 },
];

export const IDLE_MICRO_ACTION_MAP: Record<BarnabyIdleMicroAction, BarnabyCssAnimationClass> = {
  rest: '',
  eye_blink: '',
  gentle_breathe: 'barnaby-rig-breathe-slow',
  wing_tap: 'animate-barnaby-wiggle',
  curious_nod: 'barnaby-rig-nod',
  wing_shift_left: 'barnaby-rig-wing-left',
  wing_shift_right: 'barnaby-rig-wing-right',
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
  'Ooh, spotted a sneaky distractor pattern!',
  'Band 8.5 collocation alert—let’s crush it! ✨',
  'Psst! Listen for the speaker changing their mind!',
  'Pro tip: IELTS Reading loves clever paraphrases!',
  'Strong Task 2 overview = instant Band boost! ✍️',
  'Steady precision always beats rushing 🎯',
  '2-minute Speaking sprint? You’ve totally got this!',
  'Polishing complex clauses—Band 8 energy! 🌟',
  'False vs Not Given: never guess beyond the text!',
  'Tap me anytime for a quick strategy hint!',
];

export function isGlobalExamRunning(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__);
}

export function readMinimizedPreference(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(MINIMIZED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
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
  const effWidth = isMobile ? 104 : 126;
  const effHeight = isMobile ? 104 : 126;
  const rightInset = isMobile ? 12 : 16;
  const bottomInset = isMobile ? 76 : 16;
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
