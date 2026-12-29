/**
 * Pure gates/math for the premium effects layer (magnetic hover,
 * spotlight glow, parallax, confetti). Kept framework-free so the
 * safety rules are unit-testable: effects are decoration, so every
 * doubt resolves to OFF — reduced motion (OS or in-app), coarse
 * pointers (touch), and any active exam all disable them outright.
 */

export interface PremiumEffectsGate {
  /** OS prefers-reduced-motion. */
  reducedMotion?: boolean;
  /** In-app reduce-motion toggle (bandsprint-reduce-motion class). */
  inAppReduceMotion?: boolean;
  /** Touch / coarse pointer — hover effects have no meaning there. */
  coarsePointer?: boolean;
  /** A CD exam / timed room is active: zero distraction. */
  examActive?: boolean;
}

export function premiumEffectsAllowed(gate: PremiumEffectsGate): boolean {
  return !gate.reducedMotion && !gate.inAppReduceMotion && !gate.coarsePointer && !gate.examActive;
}

/** Confetti additionally never fires into a hidden tab. */
export function confettiAllowed(gate: PremiumEffectsGate & { documentHidden?: boolean }): boolean {
  return premiumEffectsAllowed(gate) && !gate.documentHidden;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Magnetic pull: offset toward the cursor from the element centre,
 * scaled by strength and hard-capped so a CTA never drifts far
 * enough to feel unstable or overlap neighbours.
 */
export function magneticOffset(
  rect: RectLike,
  point: { x: number; y: number },
  strength = 0.28,
  maxPx = 7
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const dx = point.x - (rect.left + rect.width / 2);
  const dy = point.y - (rect.top + rect.height / 2);
  const cap = clamp(maxPx, 0, 12);
  return {
    x: clamp(dx * strength, -cap, cap),
    y: clamp(dy * strength, -cap, cap)
  };
}

/** Spotlight centre as clamped percentages for CSS custom properties. */
export function spotlightPosition(
  rect: RectLike,
  point: { x: number; y: number }
): { xPct: number; yPct: number } {
  if (rect.width <= 0 || rect.height <= 0) return { xPct: 50, yPct: 50 };
  return {
    xPct: clamp(((point.x - rect.left) / rect.width) * 100, 0, 100),
    yPct: clamp(((point.y - rect.top) / rect.height) * 100, 0, 100)
  };
}

/**
 * Subtle parallax: progress 0 (entering) → +depth, 1 (leaving) →
 * -depth. Depth is capped at 16px — premium means barely-there,
 * never seasick, and text layers should use far less.
 */
export function parallaxOffset(progress: number, depthPx = 12): number {
  const depth = clamp(depthPx, 0, 16);
  return (0.5 - clamp(progress, 0, 1)) * 2 * depth;
}

/**
 * Route entrance classes. Exam routes get NO entrance animation at
 * all (plus the bs-exam-quiet scope that stills every premium
 * effect inside the room); other routes get the fade-slide-blur.
 */
export function routeTransitionClass(examActive: boolean): string {
  return examActive
    ? 'page-shell bs-exam-quiet'
    : 'page-shell bs-route-enter bs-route-enter--premium';
}
