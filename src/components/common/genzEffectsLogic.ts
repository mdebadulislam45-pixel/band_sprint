/** Pure math for the Gen-Z premium motion layer (unit-tested caps). */
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Card tilt: max 1.4deg — felt, not seen. Spotlight % for the wash. */
export function tiltFromPointer(
  rect: { left: number; top: number; width: number; height: number },
  x: number, y: number, maxDeg = 1.4
) {
  const px = rect.width ? clamp((x - rect.left) / rect.width, 0, 1) : 0.5;
  const py = rect.height ? clamp((y - rect.top) / rect.height, 0, 1) : 0.5;
  return {
    rotateY: +((px - 0.5) * 2 * maxDeg).toFixed(3),
    rotateX: +((0.5 - py) * 2 * maxDeg).toFixed(3),
    spotX: +(px * 100).toFixed(1),
    spotY: +(py * 100).toFixed(1)
  };
}

/** Magnetic CTA pull: at most 4px toward the cursor. */
export function magneticOffset(
  rect: { left: number; top: number; width: number; height: number },
  x: number, y: number, maxPx = 4
) {
  const dx = x - (rect.left + rect.width / 2);
  const dy = y - (rect.top + rect.height / 2);
  return {
    x: +clamp(dx * 0.12, -maxPx, maxPx).toFixed(2),
    y: +clamp(dy * 0.18, -maxPx, maxPx).toFixed(2)
  };
}

export function scrollProgress(scrollY: number, docHeight: number, winHeight: number): number {
  const range = docHeight - winHeight;
  if (range <= 24) return 0;
  return +clamp(scrollY / range, 0, 1).toFixed(4);
}

/** Reveal choreography cycles so a page never moves in lockstep. */
export const REVEAL_VARIANTS = ['up', 'left', 'pop', 'right'] as const;
export const revealVariant = (i: number) => REVEAL_VARIANTS[Math.abs(i) % REVEAL_VARIANTS.length];

/** Ripple diameter covers the button diagonal, capped for perf. */
export const rippleSize = (w: number, h: number) => Math.min(560, Math.ceil(Math.hypot(w, h) * 2));
