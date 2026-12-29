/**
 * Pure math for the 8-reel effects layer: segmented progress,
 * kinetic captions, easing graph, submit morph, sliding tabs,
 * swipe-to-delete, 3D flip, comparison panels, flow diagram,
 * progress rings, sparkle bursts and the cursor follower.
 * Framework-free so every threshold/cap is unit-testable; the
 * components gate animation through premiumEffectsAllowed
 * (reduced motion / in-app toggle / touch / active exam = off,
 * information still renders statically).
 */

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));

/** Segmented progress: per-segment fill 0..1 for value/max. */
export function segmentFills(value: number, max: number, segments = 10): number[] {
  const count = Math.max(1, Math.min(24, Math.round(segments) || 10));
  const ratio = max > 0 ? clamp(value / max, 0, 1) : 0;
  return Array.from({ length: count }, (_, i) => clamp(ratio * count - i, 0, 1));
}

export type StepState = 'done' | 'active' | 'upcoming';
export function stepStates(total: number, activeIndex: number): StepState[] {
  const count = Math.max(0, Math.round(total) || 0);
  const active = clamp(Math.round(activeIndex) || 0, 0, Math.max(0, count - 1));
  return Array.from({ length: count }, (_, i) =>
    i < active ? 'done' : i === active ? 'active' : 'upcoming'
  );
}

/**
 * Kinetic captions: word index highlighted at a playback ratio.
 * Returns -1 before start; last word holds to the end.
 */
export function kineticActiveWord(wordCount: number, ratio: number): number {
  if (wordCount <= 0 || ratio <= 0) return -1;
  return Math.min(wordCount - 1, Math.floor(clamp(ratio, 0, 1) * wordCount));
}

/** Cubic-bezier easing sampled to an SVG polyline path (viewBox 0 0 100 100, y flipped). */
export function easingPath(x1: number, y1: number, x2: number, y2: number, samples = 24): string {
  const n = Math.max(4, Math.min(64, Math.round(samples) || 24));
  const pts: string[] = [];
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    const mt = 1 - t;
    const x = 3 * mt * mt * t * clamp(x1, 0, 1) + 3 * mt * t * t * clamp(x2, 0, 1) + t * t * t;
    const y = 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t;
    pts.push(`${i === 0 ? 'M' : 'L'}${(x * 100).toFixed(2)},${(100 - y * 100).toFixed(2)}`);
  }
  return pts.join(' ');
}

/** Named easings shown in the graph; values are the real CSS curves used site-wide. */
export const REEL_EASINGS = [
  { id: 'editorial', label: 'Editorial', bezier: [0.22, 1, 0.36, 1] as const },
  { id: 'spring', label: 'Spring', bezier: [0.34, 1.56, 0.64, 1] as const },
  { id: 'snap', label: 'Snap', bezier: [0.85, 0, 0.15, 1] as const }
] as const;

export type SubmitMorphState = 'idle' | 'busy' | 'done';
/** Submit morph: label/check visibility per state; done auto-resets handled by caller timer. */
export function submitMorphLayout(state: SubmitMorphState): { widthScale: number; showCheck: boolean; showSpinner: boolean } {
  if (state === 'busy') return { widthScale: 0.72, showCheck: false, showSpinner: true };
  if (state === 'done') return { widthScale: 0.72, showCheck: true, showSpinner: false };
  return { widthScale: 1, showCheck: false, showSpinner: false };
}

/** Sliding tab indicator: left/width % for equal-width tabs. */
export function slidingTabIndicator(count: number, activeIndex: number): { leftPct: number; widthPct: number } {
  const n = Math.max(1, Math.round(count) || 1);
  const active = clamp(Math.round(activeIndex) || 0, 0, n - 1);
  return { leftPct: (active / n) * 100, widthPct: 100 / n };
}

/**
 * Swipe-to-delete decision: commit past 38% of row width or a fast
 * flick (velocity px/ms) past 24px; otherwise spring back. Only
 * leftward (negative) offsets count.
 */
export function swipeDeleteDecision(offsetX: number, velocityX: number, rowWidth: number): 'delete' | 'reset' {
  const width = Math.max(1, rowWidth || 1);
  if (offsetX >= 0) return 'reset';
  if (-offsetX >= width * 0.38) return 'delete';
  if (velocityX <= -0.55 && -offsetX >= 24) return 'delete';
  return 'reset';
}

/** Revealed delete-action width while swiping, capped. */
export function swipeRevealWidth(offsetX: number, rowWidth: number): number {
  return clamp(-offsetX, 0, Math.max(0, rowWidth) * 0.6);
}

/** 3D flip: rotateY degrees + which face is readable. */
export function flipTransform(flipped: boolean): { rotateY: number; frontVisible: boolean } {
  return { rotateY: flipped ? 180 : 0, frontVisible: !flipped };
}

/** Comparison panels: signed delta label data (never invents a winner on ties). */
export function comparisonDelta(left: number, right: number): { delta: number; leader: 'left' | 'right' | 'tie' } {
  const delta = Math.round((right - left) * 10) / 10;
  return { delta, leader: delta > 0 ? 'right' : delta < 0 ? 'left' : 'tie' };
}

/** Flow diagram node centres (%) along a gentle S-curve. */
export function flowNodePositions(count: number): Array<{ xPct: number; yPct: number }> {
  const n = Math.max(1, Math.round(count) || 1);
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1);
    return { xPct: 8 + t * 84, yPct: 50 + Math.sin(t * Math.PI * 2) * 26 };
  });
}

/** Progress ring stroke dash for an SVG circle. */
export function ringDash(value: number, max: number, radius: number): { circumference: number; dashOffset: number } {
  const circumference = 2 * Math.PI * Math.max(0, radius);
  const ratio = max > 0 ? clamp(value / max, 0, 1) : 0;
  return { circumference, dashOffset: circumference * (1 - ratio) };
}

/** Deterministic sparkle burst particles (seeded; same burst every render). */
export function sparkleParticles(seed: number, count = 10): Array<{ angleDeg: number; distance: number; size: number; delayMs: number }> {
  const n = Math.max(0, Math.min(24, Math.round(count) || 0));
  let s = (Math.abs(Math.round(seed) || 1) % 2147483646) + 1;
  const next = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
  return Array.from({ length: n }, (_, i) => ({
    angleDeg: (360 / Math.max(1, n)) * i + next() * 24,
    distance: 26 + next() * 34,
    size: 3 + next() * 4,
    delayMs: Math.round(next() * 90)
  }));
}

/** Cursor follower smoothing: exponential approach, capped step so it never teleports. */
export function cursorFollowStep(
  current: { x: number; y: number },
  target: { x: number; y: number },
  factor = 0.18
): { x: number; y: number } {
  const f = clamp(factor, 0.02, 0.6);
  const step = (from: number, to: number) => {
    const delta = (to - from) * f;
    return from + clamp(delta, -48, 48);
  };
  return { x: step(current.x, target.x), y: step(current.y, target.y) };
}
