/**
 * Cmd-K vocabulary search — English and Bangla, ranked.
 *
 * The old filter was a single substring test in database order, so a
 * common Bangla word returned whichever 8 cards happened to come
 * first and a multi-word Bangla query matched nothing. This matcher
 * normalizes both sides (NFC, zero-width joiners, Bengali digits),
 * requires every query token to appear somewhere on the card, and
 * ranks exact/prefix term and Bangla-meaning hits above loose
 * definition matches. Null-safe: a card with a missing field never
 * crashes the search.
 */

export interface SearchableVocabItem {
  item?: string | null;
  banglaMeaning?: string | null;
  definition?: string | null;
  category?: string | null;
  synonyms?: readonly string[] | null;
}

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';

export function normalizeSearchText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFC')
    // ZWJ/ZWNJ differences in typed Bangla conjuncts must not hide hits.
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[০-৯]/g, (d) => String(BENGALI_DIGITS.indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Word-boundary token match (audit 6.6): substring matching made
 * "art" hit partner/partly/heart and "cat" hit Notification.
 * Latin tokens must start a word; short tokens (<=3) must be a whole
 * word, so "cat" no longer matches Category. Bangla/non-Latin tokens
 * keep substring matching (no word-boundary convention to rely on).
 */
export function searchTokenMatches(haystack: string, token: string): boolean {
  const h = normalizeSearchText(haystack);
  const t = normalizeSearchText(token);
  if (!t) return true;
  if (!/^[a-z0-9][a-z0-9'-]*$/.test(t)) return h.includes(t);
  const words = h.split(/[^a-z0-9'-]+/).filter(Boolean);
  return t.length <= 3 ? words.includes(t) : words.some((w) => w.startsWith(t));
}
export function searchTokensMatch(haystack: string, tokens: string[]): boolean {
  return tokens.every((t) => searchTokenMatches(haystack, t));
}

function scoreItem(item: SearchableVocabItem, query: string, tokens: string[]): number | null {
  const term = normalizeSearchText(item.item);
  const bangla = normalizeSearchText(item.banglaMeaning);
  const definition = normalizeSearchText(item.definition);
  const category = normalizeSearchText(item.category);
  const synonyms = (item.synonyms ?? []).map(normalizeSearchText).join(' ');
  const haystack = [term, bangla, definition, category, synonyms].join(' ');
  if (!searchTokensMatch(haystack, tokens) && term !== query && !(query.length > 3 && term.startsWith(query))) return null;

  let score = 0;
  if (term === query) score += 100;
  else if (term.startsWith(query)) score += 80;
  else if (term.includes(query)) score += 60;
  if (bangla === query) score += 90;
  else if (bangla.startsWith(query)) score += 70;
  else if (bangla.includes(query)) score += 55;
  // Every token landing in the term/Bangla meaning beats definition-only.
  for (const token of tokens) {
    if (term.includes(token)) score += 8;
    if (bangla.includes(token)) score += 8;
    if (synonyms.includes(token)) score += 3;
    if (definition.includes(token)) score += 1;
  }
  // Shorter terms are usually the headword, not a long phrase match.
  score -= Math.min(10, term.length / 10);
  return score;
}

export function searchVocabItems<T extends SearchableVocabItem>(
  items: readonly T[] | null | undefined,
  rawQuery: string,
  limit = 8
): T[] {
  const query = normalizeSearchText(rawQuery);
  if (!query || !Array.isArray(items)) return [];
  const tokens = query.split(' ').filter(Boolean);
  return items
    .map((item, index) => ({ item, index, score: item ? scoreItem(item, query, tokens) : null }))
    .filter((entry): entry is { item: T; index: number; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map((entry) => entry.item);
}
