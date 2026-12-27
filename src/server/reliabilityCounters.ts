/**
 * Aggregate audio reliability counters (Phase 4 instrumentation).
 *
 * Privacy contract: counts only, since process start. No user ids,
 * emails, IPs, text, speaker ids or timestamps per request are ever
 * recorded, so the snapshot is safe to expose on /api/health next to
 * the existing session-mint counters. Provider labels are whitelisted
 * slugs — anything unexpected collapses to 'other'.
 */

const KNOWN_PROVIDERS = new Set([
  'gemini-neural-tts',
  'edge-neural',
  'neural-vocal-tract-studio',
  'translate-tts-fallback'
]);

export interface AudioCounterBucket {
  success: number;
  error: number;
  byProvider: Record<string, number>;
}

function emptyBucket(): AudioCounterBucket {
  return { success: 0, error: 0, byProvider: {} };
}

const startedAt = Date.now();
const buckets: Record<'tts' | 'listeningAudio', AudioCounterBucket> = {
  tts: emptyBucket(),
  listeningAudio: emptyBucket()
};

export function recordAudioOutcome(
  kind: 'tts' | 'listeningAudio',
  ok: boolean,
  provider?: string | null
): void {
  const bucket = buckets[kind];
  if (ok) {
    bucket.success += 1;
    const slug = provider && KNOWN_PROVIDERS.has(provider) ? provider : 'other';
    bucket.byProvider[slug] = (bucket.byProvider[slug] || 0) + 1;
  } else {
    bucket.error += 1;
  }
}

export function audioReliabilitySnapshot() {
  const snap = (b: AudioCounterBucket) => {
    const total = b.success + b.error;
    return {
      success: b.success,
      error: b.error,
      // null until the first request: never invent a 100% rate.
      successRate: total > 0 ? Number((b.success / total).toFixed(4)) : null,
      byProvider: { ...b.byProvider }
    };
  };
  return {
    sinceProcessStart: new Date(startedAt).toISOString(),
    tts: snap(buckets.tts),
    listeningAudio: snap(buckets.listeningAudio)
  };
}

/** Test-only reset so counter assertions are order-independent. */
export function resetAudioReliabilityCountersForTest(): void {
  buckets.tts = emptyBucket();
  buckets.listeningAudio = emptyBucket();
}
