/**
 * Pure smart-spelling utilities for Daily Sprint:
 * - Realistic IELTS confusable generator (Trap Spotter multiple choice)
 * - Smart missing-letter mask targeting vowels & double consonants
 * - Deterministic/shuffled letter tile builder (Scramble mode)
 * - Masked preview for unspoiled Word Bank cards
 */

function simpleHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Generates 3 plausible IELTS misspelling distractors + 1 exact word (4 shuffled choices).
 * Targets classic examiner traps: double-letter collapse, doubled single consonant,
 * common vowel swaps (a/e, i/e, ei/ie, o/u), and suffix confusions (-able/-ible, -ance/-ence).
 */
export function buildTrapSpotterChoices(wordRaw: string): string[] {
  const word = String(wordRaw ?? '').trim();
  const lower = word.toLowerCase();
  if (lower.length < 3) return [word];

  const candidates = new Set<string>();
  const addVariant = (v: string) => {
    const clean = v.trim();
    if (clean && clean.toLowerCase() !== lower && clean.length >= 2) {
      candidates.add(clean);
    }
  };

  // 1. Classic IELTS exact-trap swaps
  const trapRules: Array<[RegExp, string]> = [
    [/inite/, 'inate'],
    [/eable/, 'able'],
    [/able$/, 'ible'],
    [/ible$/, 'able'],
    [/ance$/, 'ence'],
    [/ence$/, 'ance'],
    [/ei/, 'ie'],
    [/ie/, 'ei'],
    [/au/, 'ua'],
    [/uu/, 'u'],
    [/sc/, 's'],
    [/gh/, 'h'],
    [/ph/, 'f'],
    [/tion$/, 'sion'],
    [/ment$/, 'mant'],
    [/ary$/, 'ery'],
    [/ery$/, 'ary'],
  ];

  for (const [pattern, replacement] of trapRules) {
    if (pattern.test(lower)) {
      addVariant(lower.replace(pattern, replacement));
    }
  }

  // 2. Collapse a double letter (e.g., necessary -> necesary, embarrass -> embarass)
  const doubleMatch = lower.match(/([a-z])\1/);
  if (doubleMatch && doubleMatch.index !== undefined) {
    const idx = doubleMatch.index;
    addVariant(lower.slice(0, idx) + lower.slice(idx + 1));
  }

  // 3. Accidentally double a middle consonant (e.g., necessary -> neccessary)
  const midConsonants = ['c', 's', 'm', 'n', 'r', 'l', 't', 'p'];
  for (let i = 1; i < lower.length - 1; i++) {
    const ch = lower[i];
    if (midConsonants.includes(ch) && lower[i - 1] !== ch && lower[i + 1] !== ch) {
      addVariant(lower.slice(0, i) + ch + lower.slice(i));
      if (candidates.size >= 5) break;
    }
  }

  // 4. Vowel swap fallback (e <-> a, i <-> e, o <-> u)
  const vowelSwap: Record<string, string> = { a: 'e', e: 'a', i: 'e', o: 'u', u: 'o' };
  for (let i = 1; i < lower.length - 1; i++) {
    const ch = lower[i];
    if (vowelSwap[ch]) {
      addVariant(lower.slice(0, i) + vowelSwap[ch] + lower.slice(i + 1));
      if (candidates.size >= 6) break;
    }
  }

  // 5. Adjacent letter transpose fallback
  if (candidates.size < 3 && lower.length >= 4) {
    const mid = Math.floor(lower.length / 2);
    addVariant(lower.slice(0, mid - 1) + lower[mid] + lower[mid - 1] + lower.slice(mid + 1));
  }

  const distractors = Array.from(candidates).slice(0, 3);
  const all = [word, ...distractors];

  // Deterministic shuffle seeded by the word so SSR & hydration match cleanly
  const seed = simpleHash(lower);
  return all
    .map((val, idx) => ({ val, sortKey: simpleHash(`${seed}_${idx}_${val}`) }))
    .sort((a, b) => a.sortKey - b.sortKey)
    .map((entry) => entry.val);
}

export interface ScrambleTile {
  id: string;
  char: string;
}

/**
 * Splits a word into deterministically shuffled clickable tiles (spaces omitted or kept clear).
 */
export function buildScrambleTiles(wordRaw: string, attemptSeed = 0): ScrambleTile[] {
  const letters = Array.from(String(wordRaw ?? '').trim().replace(/\s+/g, ''));
  if (letters.length <= 1) {
    return letters.map((char, i) => ({ id: `t_${i}_${char}`, char }));
  }

  const baseSeed = simpleHash(`${wordRaw.toLowerCase()}#${attemptSeed}`);
  let tiles = letters.map((char, idx) => ({
    id: `t_${idx}_${char}`,
    char,
    key: simpleHash(`${baseSeed}_${idx}_${char}`),
  }));

  tiles.sort((a, b) => a.key - b.key);

  // Ensure it's not accidentally in the exact unshuffled order
  const joined = tiles.map((t) => t.char).join('').toLowerCase();
  if (joined === letters.join('').toLowerCase()) {
    tiles = [...tiles.slice(1), tiles[0]];
  }

  return tiles.map(({ id, char }) => ({ id, char }));
}

export interface MissingLetterSlot {
  index: number;
  target: string;
  isBlank: boolean;
}

/**
 * Blanks out high-risk letters (double letters, interior vowels, silent-prone consonants)
 * for focused Missing Letters cloze spelling practice.
 */
export function buildMissingLetterSlots(wordRaw: string): MissingLetterSlot[] {
  const chars = Array.from(String(wordRaw ?? '').trim());
  const lower = chars.map((c) => c.toLowerCase());
  const blankSet = new Set<number>();

  // Prioritize double letters first
  for (let i = 1; i < lower.length; i++) {
    if (/[a-z]/.test(lower[i]) && lower[i] === lower[i - 1]) {
      blankSet.add(i);
    }
  }

  // Add interior vowels & tricky consonants until ~35-45% of letters are blanked
  const targetBlanks = Math.max(2, Math.min(5, Math.round(chars.filter((c) => /[a-z]/i.test(c)).length * 0.4)));
  const tricky = new Set(['a', 'e', 'i', 'o', 'u', 'c', 'g', 'h', 's', 'r']);

  for (let i = 1; i < lower.length - 1; i++) {
    if (blankSet.size >= targetBlanks) break;
    if (tricky.has(lower[i]) && !blankSet.has(i)) {
      blankSet.add(i);
    }
  }

  // Guarantee at least 1 blank on short words
  if (blankSet.size === 0 && chars.length >= 2) {
    blankSet.add(Math.floor(chars.length / 2));
  }

  return chars.map((target, index) => ({
    index,
    target,
    isBlank: /[a-z]/i.test(target) && blankSet.has(index),
  }));
}

/**
 * Returns an unspoiled masked preview for the Word Bank while drilling (e.g. "d • • • • • • • • y").
 */
export function maskWordPreview(wordRaw: string): string {
  const trimmed = String(wordRaw ?? '').trim();
  return trimmed
    .split(/\s+/)
    .map((segment) => {
      if (segment.length <= 2) return '•'.repeat(segment.length);
      return `${segment[0]}${' •'.repeat(segment.length - 2)} ${segment[segment.length - 1]}`;
    })
    .join('   ');
}
