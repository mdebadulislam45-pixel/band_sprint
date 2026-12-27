/**
 * Global-search → lexical-page handoff.
 *
 * A vocabulary/phrase/idiom result used to navigate to the generic page
 * and drop the tapped item on the floor — the student landed on a pack
 * browser and had to search again (a dead end, and for some items the
 * generic page does not even contain them). The tapped term now travels
 * in sessionStorage (same pattern as the spelling → shadowing sentence)
 * and the destination page consumes it exactly once as its initial
 * search query, so the result the student tapped is the result shown.
 */
export const GLOBAL_SEARCH_HANDOFF_KEY = 'bandsprint_global_search_term_v1';

export type GlobalSearchTarget = 'vocabulary' | 'phrases' | 'idioms';

interface HandoffPayload {
  target: GlobalSearchTarget;
  term: string;
  ts: number;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

/** Route + handoff target for a lexical search result category. */
export function globalSearchDestination(category: string): {
  target: GlobalSearchTarget;
  path: string;
} {
  if (category === 'phrase') return { target: 'phrases', path: '/learn/phrases' };
  if (category === 'idiom') return { target: 'idioms', path: '/learn/idioms' };
  return { target: 'vocabulary', path: '/learn/vocabulary' };
}

export function stashGlobalSearchTerm(
  target: GlobalSearchTarget,
  term: string,
  storage: StorageLike | null = defaultStorage()
): void {
  const clean = term.trim();
  if (!clean || !storage) return;
  try {
    const payload: HandoffPayload = { target, term: clean, ts: Date.now() };
    storage.setItem(GLOBAL_SEARCH_HANDOFF_KEY, JSON.stringify(payload));
  } catch {
    // Storage unavailable: navigation still happens, just without the term.
  }
}

/**
 * Read-and-clear the handoff for `target`. A payload for a different
 * page is left in place (that page may still be navigated to); a stale
 * payload (>5 min, e.g. an abandoned tab restore) is dropped so an old
 * search never hijacks a later visit.
 */
export function consumeGlobalSearchTerm(
  target: GlobalSearchTarget,
  storage: StorageLike | null = defaultStorage(),
  now: number = Date.now()
): string {
  if (!storage) return '';
  try {
    const raw = storage.getItem(GLOBAL_SEARCH_HANDOFF_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw) as Partial<HandoffPayload>;
    if (parsed.target !== target || typeof parsed.term !== 'string') return '';
    storage.removeItem(GLOBAL_SEARCH_HANDOFF_KEY);
    if (typeof parsed.ts === 'number' && now - parsed.ts > 5 * 60_000) return '';
    return parsed.term.trim();
  } catch {
    return '';
  }
}
