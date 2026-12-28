import { useEffect, useState } from 'react';

/**
 * Landing count pills, wired to GET /api/public/stats.
 *
 * The endpoint derives exact counts from the shipped content banks.
 * Until it answers (or if it is unreachable / returns a malformed
 * payload) the landing keeps the shared static counts — which the
 * test suite asserts equal the real banks — and labels them as the
 * shipped-library counts rather than pretending they are live.
 * A partial or non-integer payload is rejected whole: live and
 * static numbers are never silently mixed.
 */

export interface LandingCounts {
  fullMockSets: number;
  vocabularyItems: number;
  idioms: number;
  academicCollocations: number;
  spellingEntries: number;
  grammarRules: number;
}

export type LandingCountsSource = 'live' | 'fallback';

function isPositiveCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function parsePublicStatsPayload(data: unknown): LandingCounts | null {
  if (!data || typeof data !== 'object') return null;
  const counts = (data as { counts?: unknown }).counts;
  if (!counts || typeof counts !== 'object') return null;
  const c = counts as Record<string, unknown>;
  const parsed: LandingCounts = {
    fullMockSets: c.fullMockSets as number,
    vocabularyItems: c.vocabularyItems as number,
    idioms: c.idioms as number,
    academicCollocations: c.academicCollocations as number,
    spellingEntries: c.spellingEntries as number,
    grammarRules: c.grammarRules as number
  };
  return Object.values(parsed).every(isPositiveCount) ? parsed : null;
}

export async function fetchLandingCounts(
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<LandingCounts | null> {
  try {
    const res = await fetchFn('/api/public/stats', { signal });
    if (!res.ok) return null;
    return parsePublicStatsPayload(await res.json());
  } catch {
    return null;
  }
}

export function useLandingCounts(): {
  counts: LandingCounts | null;
  source: LandingCountsSource;
} {
  const [counts, setCounts] = useState<LandingCounts | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchLandingCounts(fetch, controller.signal).then((live) => {
      if (live && !controller.signal.aborted) setCounts(live);
    });
    return () => controller.abort();
  }, []);

  return { counts, source: counts ? 'live' : 'fallback' };
}
