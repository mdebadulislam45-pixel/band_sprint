export type SpellingDiffKind = 'match' | 'missing' | 'extra' | 'wrong';

export interface SpellingDiffToken {
  char: string;
  kind: SpellingDiffKind;
  expected?: string;
}

/**
 * Computes a character-by-character alignment diff between a user's spelling
 * attempt and the target British spelling using Levenshtein dynamic programming.
 * Highlights exact matches, missing letters, extra letters, and substitutions.
 */
export function computeSpellingCharDiff(inputRaw: string, targetRaw: string): SpellingDiffToken[] {
  const input = String(inputRaw ?? '').trim().replace(/\s+/g, ' ');
  const target = String(targetRaw ?? '').trim().replace(/\s+/g, ' ');

  const a = input.toLowerCase();
  const b = target.toLowerCase();
  const m = a.length;
  const n = b.length;

  if (m === 0) {
    return Array.from(target).map((ch) => ({ char: ch, kind: 'missing', expected: ch }));
  }
  if (n === 0) {
    return Array.from(input).map((ch) => ({ char: ch, kind: 'extra' }));
  }

  // DP edit-distance matrix
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  // Backtrack to construct aligned tokens
  const tokens: SpellingDiffToken[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      tokens.push({ char: target[j - 1], kind: 'match', expected: target[j - 1] });
      i -= 1;
      j -= 1;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      tokens.push({ char: input[i - 1], kind: 'wrong', expected: target[j - 1] });
      i -= 1;
      j -= 1;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      tokens.push({ char: target[j - 1], kind: 'missing', expected: target[j - 1] });
      j -= 1;
    } else if (i > 0) {
      tokens.push({ char: input[i - 1], kind: 'extra' });
      i -= 1;
    }
  }

  return tokens.reverse();
}

export function formatSpellOutLetters(word: string): string {
  return String(word ?? '')
    .trim()
    .split(/\s+/)
    .map((segment) =>
      Array.from(segment)
        .map((ch) => ch.toUpperCase())
        .join(', ')
    )
    .join('. Next word: ');
}

export function summarizeSpellingDiff(tokens: SpellingDiffToken[]): {
  matches: number;
  missing: number;
  extra: number;
  wrong: number;
} {
  let matches = 0;
  let missing = 0;
  let extra = 0;
  let wrong = 0;
  for (const t of tokens) {
    if (t.kind === 'match') matches += 1;
    else if (t.kind === 'missing') missing += 1;
    else if (t.kind === 'extra') extra += 1;
    else if (t.kind === 'wrong') wrong += 1;
  }
  return { matches, missing, extra, wrong };
}
