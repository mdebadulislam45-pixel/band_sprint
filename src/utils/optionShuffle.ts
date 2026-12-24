/**
 * Seeded option shuffling for MCQ rendering.
 *
 * Authored banks skew the correct answer toward A/B. Shuffling the display
 * order with a seed derived from the question id spreads the correct
 * position evenly while staying stable across re-renders and sessions
 * (same question -> same order, so saved answers remain meaningful).
 * Scoring in this app compares option *values*, so display order can change
 * without touching answer keys; where a key is a letter, use
 * `shuffleLetterKeyedOptions` to remap it.
 */

export function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic Fisher-Yates permutation of [0..n). */
export function seededPermutation(n: number, seed: string): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  let state = hashSeed(seed) || 1;
  const rand = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

const ORDER_SENSITIVE = new Set([
  'TRUE', 'FALSE', 'NOT GIVEN', 'YES', 'NO',
]);

/** True/False/Not Given and Yes/No/Not Given keep their canonical order. */
export function isOrderSensitiveOptions(options: string[]): boolean {
  return options.length > 0 && options.every((o) => ORDER_SENSITIVE.has(o.trim().toUpperCase()));
}

/** Display-order options for a question; value-based scoring is unaffected. */
export function shuffleOptionsForDisplay<T>(options: T[], seedKey: string): T[] {
  if (options.length < 3) return options;
  if (options.every((o) => typeof o === 'string') && isOrderSensitiveOptions(options as string[])) {
    return options;
  }
  return seededPermutation(options.length, seedKey).map((i) => options[i]);
}

const LETTER_PREFIX = /^([A-D])[).]\s*/;

/**
 * Shuffle letter-prefixed options ("A) ...") and remap a letter answer key.
 * Returns null when the shape is not letter-keyed MCQ (map labelling,
 * TFNG, value-keyed), so callers leave those untouched.
 */
export function shuffleLetterKeyedOptions(
  options: string[],
  correctAnswer: string,
  seedKey: string,
): { options: string[]; correctAnswer: string } | null {
  if (options.length < 3 || options.length > 4) return null;
  if (!/^[A-D]$/.test(correctAnswer.trim())) return null;
  const bodies: string[] = [];
  for (let i = 0; i < options.length; i++) {
    const m = options[i].match(LETTER_PREFIX);
    if (!m || m[1] !== 'ABCD'[i]) return null;
    bodies.push(options[i].replace(LETTER_PREFIX, ''));
  }
  const correctIdx = 'ABCD'.indexOf(correctAnswer.trim());
  if (correctIdx >= options.length) return null;
  const perm = seededPermutation(options.length, seedKey);
  const newOptions = perm.map((origIdx, newIdx) => `${'ABCD'[newIdx]}) ${bodies[origIdx]}`);
  const newCorrectIdx = perm.indexOf(correctIdx);
  return { options: newOptions, correctAnswer: 'ABCD'[newCorrectIdx] };
}

export interface ShuffledOption {
  /** Option text relabelled for display position (A/B/C/D prefix rewritten). */
  display: string;
  /** Original authored option text (value-based scoring stores this). */
  original: string;
  /** Index in the authored options array (index-based scoring stores this). */
  originalIndex: number;
  /** Position shown to the student (0 = A). */
  displayIndex: number;
  /** Original letter prefix ('A'..'D') or null when not letter-keyed. */
  originalLetter: string | null;
  /** Display letter for this position. */
  displayLetter: string;
}

/**
 * Shuffle MCQ options for display while preserving every scoring key:
 * index-keyed surfaces store `originalIndex`, letter-keyed surfaces store
 * `originalLetter`, value-keyed surfaces store `original`. Letter prefixes
 * are rewritten to the display position so students never see C/A/D/B.
 * TRUE/FALSE/NOT GIVEN and YES/NO/NOT GIVEN keep canonical order, with or
 * without letter prefixes. Two-option questions shuffle too (position bias).
 */
export function shuffleOptionsWithKeys(options: string[], seedKey: string): ShuffledOption[] {
  const bodies = options.map((o) => o.replace(LETTER_PREFIX, ''));
  const letterKeyed =
    options.length <= 4 &&
    options.every((o, i) => {
      const m = o.match(LETTER_PREFIX);
      return Boolean(m) && m![1] === 'ABCD'[i];
    });
  // Roman-numeral lists (matching headings) are a reference list, not MCQ.
  const romanList = options.some((o) => /^(i|ii|iii|iv|v|vi|vii|viii|ix|x)[).]\s/i.test(o));
  const orderSensitive = isOrderSensitiveOptions(bodies) || romanList;
  const perm =
    options.length < 2 || orderSensitive
      ? options.map((_, i) => i)
      : seededPermutation(options.length, seedKey);
  return perm.map((originalIndex, displayIndex) => ({
    display: letterKeyed ? `${'ABCD'[displayIndex]}) ${bodies[originalIndex]}` : options[originalIndex],
    original: options[originalIndex],
    originalIndex,
    displayIndex,
    originalLetter: letterKeyed ? 'ABCD'[originalIndex] : null,
    displayLetter: 'ABCD'[displayIndex] || String(displayIndex + 1),
  }));
}
