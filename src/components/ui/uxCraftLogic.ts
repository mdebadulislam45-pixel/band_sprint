/**
 * Pure UX-craft logic (blueprint pass): keyboard mapping for the
 * listening player + MCQ choices, tab-pill roving focus, the 40ms
 * audio fade ramp, and loudness-normalisation gain maths.
 *
 * Everything here is side-effect free so it is unit-testable without a
 * browser. Components own the DOM/audio side effects and must still
 * respect mode locks (mock/CD exam) before acting on a mapped action.
 */

/** Fade length for practice pause/resume. Short enough to feel instant,
 *  long enough to kill the click/pop of a hard cut. */
export const AUDIO_FADE_MS = 40;

/** Volume steps for a fade from `from` to `to` over AUDIO_FADE_MS.
 *  Returns intermediate values (excluding `from`, including `to`). */
export function fadeSteps(from: number, to: number, steps = 4): number[] {
  const clamp = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  const a = clamp(from);
  const b = clamp(to);
  const n = Math.max(1, Math.floor(steps));
  if (a === b) return [b];
  return Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n);
}

export type PlayerKeyAction =
  | 'toggle-play'
  | 'seek-back'
  | 'seek-forward'
  | 'volume-up'
  | 'volume-down'
  | 'toggle-mute'
  | null;

/**
 * Map a key pressed while focus is inside the listening player.
 * Space/arrows are the blueprint contract; `m` mutes. Callers must
 * ignore events from editable/interactive descendants (buttons keep
 * their native Space/Enter behaviour) and must no-op seek/pause in
 * mock/CD mode — this mapper deliberately does not know the mode.
 */
export function playerKeyAction(key: string): PlayerKeyAction {
  switch (key) {
    case ' ':
    case 'Spacebar':
      return 'toggle-play';
    case 'ArrowLeft':
      return 'seek-back';
    case 'ArrowRight':
      return 'seek-forward';
    case 'ArrowUp':
      return 'volume-up';
    case 'ArrowDown':
      return 'volume-down';
    case 'm':
    case 'M':
      return 'toggle-mute';
    default:
      return null;
  }
}

/**
 * MCQ number keys: '1'..'4' (blueprint) — extended to the actual
 * option count so 3-option TFNG and 5-option sets behave the same.
 * Returns the zero-based option index, or null when out of range.
 */
export function mcqOptionIndexForKey(key: string, optionCount: number): number | null {
  if (!/^[1-9]$/.test(key)) return null;
  const idx = Number(key) - 1;
  return idx >= 0 && idx < optionCount ? idx : null;
}

/** Next tab index for Arrow/Home/End keys in a tablist (wraps). */
export function nextTabIndex(
  key: string,
  current: number,
  count: number,
  orientation: 'horizontal' | 'vertical' = 'horizontal'
): number | null {
  if (count <= 0) return null;
  const nextKey = orientation === 'horizontal' ? 'ArrowRight' : 'ArrowDown';
  const prevKey = orientation === 'horizontal' ? 'ArrowLeft' : 'ArrowUp';
  if (key === nextKey) return (current + 1) % count;
  if (key === prevKey) return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/**
 * Loudness-normalisation gain (linear) to bring a measured integrated
 * loudness toward a target, clamped so a quiet clip is never boosted
 * into clipping and a loud clip is never buried. NOTE: the playback
 * engine (audioService) has no analyser/compressor chain today, so
 * this is the tested maths for that future wiring — it does not by
 * itself normalise anything. See report: loudness NOT TESTED by ear.
 */
export function normalizationGain(
  measuredLufs: number,
  targetLufs = -16,
  maxBoostDb = 6,
  maxCutDb = -12
): number {
  if (!Number.isFinite(measuredLufs)) return 1;
  const deltaDb = Math.max(maxCutDb, Math.min(maxBoostDb, targetLufs - measuredLufs));
  return Math.pow(10, deltaDb / 20);
}

/** True when a keyboard event target should keep its native behaviour:
 *  typing fields, selects, buttons/links (native Space/Enter), and
 *  contentEditable regions. Accepts a structural minimum for tests. */
export function isNativeKeyTarget(target: {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
} | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (typeof target.closest === 'function') {
    return Boolean(
      target.closest('button, a, input, textarea, select, [contenteditable="true"], [role="button"], [role="tab"]')
    );
  }
  return tag === 'BUTTON' || tag === 'A';
}
