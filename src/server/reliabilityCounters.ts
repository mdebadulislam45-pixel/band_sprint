/**
 * Aggregate audio reliability counters (Phase 4 instrumentation,
 * audit-6.9 serving-path completion).
 *
 * Privacy contract: counts only, since process start. No user ids,
 * emails, IPs, text, speaker ids or timestamps per request are ever
 * recorded, so the snapshot is safe to expose on /api/health next to
 * the existing session-mint counters. Provider/cache labels are
 * whitelisted slugs — anything unexpected collapses to 'other' /
 * 'unknown'.
 *
 * Every server audio serving path counts here, not just POST /api/tts:
 *  - 'tts'                 single/stream/dialogue HTTP serves, INCLUDING
 *                          memory/disk cache hits and the Edge-primary
 *                          fast path (provider + cache dimensions say
 *                          which), partner Hear and Barnaby (both ride
 *                          POST /api/tts).
 *  - 'listeningAudio'      section MP3 HTTP serves (200/206; a 304
 *                          revalidation or 416 range probe is 'skipped',
 *                          never a served-audio success).
 *  - 'listeningGeneration' whole-section synthesis attempts inside the
 *                          listening library (prewarm + on-demand), so a
 *                          cold-cache generation failure is visible even
 *                          when no learner was waiting on it. Distinct
 *                          from serves: never double-counted with them.
 *  - 'liveVoice'           Gemini Live partner/Barnaby + live-translate
 *                          sessions: success = first audio frame actually
 *                          forwarded, error = connect/config failure.
 *  - 'avatarTalk'          D-ID avatar speech dispatch.
 *
 * A 200 JSON fallback body (dialogue incomplete -> device speech) is an
 * ERROR here, not a success: classification keys off the
 * X-Audio-Complete header the router stamps, not the status alone.
 * Client-side rejections that never attempted synthesis (400/401/403/
 * 404/416, 202 prewarm-accepted, 304) are 'skipped' so they cannot
 * dilute or inflate the provider success rate; 429 (quota/rate: the
 * learner got no audio) and 5xx are errors.
 */

const KNOWN_PROVIDERS = new Set([
  'gemini-neural-tts',
  'edge-neural',
  'neural-vocal-tract-studio',
  'translate-tts-fallback',
  'gemini-live',
  'd-id'
]);

export type AudioCounterKind =
  | 'tts'
  | 'listeningAudio'
  | 'listeningGeneration'
  | 'liveVoice'
  | 'avatarTalk';

const KINDS: AudioCounterKind[] = [
  'tts',
  'listeningAudio',
  'listeningGeneration',
  'liveVoice',
  'avatarTalk'
];

export interface AudioCounterBucket {
  success: number;
  error: number;
  /** Requests that never attempted/served audio (auth, bad request,
   *  304 revalidation, 202 accepted). Excluded from successRate. */
  skipped: number;
  byProvider: Record<string, number>;
  /** Successes by cache dimension: hit-memory | hit-disk | miss |
   *  miss-ephemeral | range | unknown. */
  byCache: Record<string, number>;
}

function emptyBucket(): AudioCounterBucket {
  return { success: 0, error: 0, skipped: 0, byProvider: {}, byCache: {} };
}

const startedAt = Date.now();
const buckets = Object.fromEntries(
  KINDS.map((k) => [k, emptyBucket()])
) as Record<AudioCounterKind, AudioCounterBucket>;

/** First whitelisted slug of a possibly comma-joined provider header. */
export function normalizeAudioProvider(provider?: string | null): string {
  const first = String(provider || '').split(',')[0].trim();
  return KNOWN_PROVIDERS.has(first) ? first : 'other';
}

/** Whitelisted cache slug from an X-Cache-Status value. Pure. */
export function normalizeAudioCacheStatus(cacheStatus?: string | null): string {
  const v = String(cacheStatus || '').trim().toUpperCase();
  if (v === 'HIT-MEMORY') return 'hit-memory';
  if (v === 'HIT-DISK') return 'hit-disk';
  if (v === 'MISS-EPHEMERAL') return 'miss-ephemeral';
  if (v === 'MISS') return 'miss';
  if (v.startsWith('HIT')) return 'hit';
  if (v === 'RANGE') return 'range';
  return 'unknown';
}

export function recordAudioOutcome(
  kind: AudioCounterKind,
  ok: boolean,
  provider?: string | null,
  opts: { cacheStatus?: string | null } = {}
): void {
  const bucket = buckets[kind];
  if (!bucket) return;
  if (ok) {
    bucket.success += 1;
    const slug = normalizeAudioProvider(provider);
    bucket.byProvider[slug] = (bucket.byProvider[slug] || 0) + 1;
    const cache = normalizeAudioCacheStatus(opts.cacheStatus);
    bucket.byCache[cache] = (bucket.byCache[cache] || 0) + 1;
  } else {
    bucket.error += 1;
  }
}

export function recordAudioSkipped(kind: AudioCounterKind): void {
  const bucket = buckets[kind];
  if (bucket) bucket.skipped += 1;
}

export type AudioHttpVerdict = 'success' | 'error' | 'skip';

/**
 * Classify one finished audio HTTP response. Pure.
 * `audioComplete` is the X-Audio-Complete header: 'false' means the
 * router deliberately served NO audio (200 JSON device-speech
 * fallback) — an error however green the status looks.
 */
export function classifyAudioHttpOutcome(input: {
  statusCode: number;
  audioComplete?: string | string[] | number | null;
}): AudioHttpVerdict {
  if (String(input.audioComplete ?? '').toLowerCase() === 'false') return 'error';
  const s = input.statusCode;
  if (s === 200 || s === 206) return 'success';
  // Never attempted/served audio: bad request, auth, unknown section,
  // range probe, revalidation, prewarm accepted.
  if (s === 202 || s === 304 || s === 400 || s === 401 || s === 403 || s === 404 || s === 416) {
    return 'skip';
  }
  // 429 quota/rate (learner got no audio), 5xx, anything else.
  return 'error';
}

interface MinimalAudioRequest {
  path?: string;
  url?: string;
}
interface MinimalAudioResponse {
  statusCode: number;
  on(event: 'finish', listener: () => void): unknown;
  getHeader(name: string): string | string[] | number | undefined;
}

/**
 * Express-shaped finish-counter for an audio route. Mount it BEFORE
 * auth/rate-limit so every outcome is classified exactly once
 * (auth/429 included, as skip/error respectively), and stamp
 * X-Audio-Provider / X-Cache-Status (or the listening equivalents)
 * on the response before sending.
 */
export function audioOutcomeMiddleware(
  kind: AudioCounterKind,
  opts: {
    skipPaths?: readonly string[];
    providerHeader?: string;
    cacheHeader?: string;
  } = {}
) {
  const providerHeader = opts.providerHeader || 'X-Audio-Provider';
  const cacheHeader = opts.cacheHeader || 'X-Cache-Status';
  const skip = new Set(opts.skipPaths || []);
  return (req: MinimalAudioRequest, res: MinimalAudioResponse, next: () => void): void => {
    const reqPath = req.path || String(req.url || '').split('?')[0];
    if (!skip.has(reqPath)) {
      res.on('finish', () => {
        const verdict = classifyAudioHttpOutcome({
          statusCode: res.statusCode,
          audioComplete: res.getHeader('X-Audio-Complete')
        });
        if (verdict === 'skip') {
          recordAudioSkipped(kind);
        } else if (verdict === 'success') {
          const cacheHeaderValue = res.getHeader(cacheHeader);
          recordAudioOutcome(kind, true, String(res.getHeader(providerHeader) || '') || null, {
            // A 206 with no cache header is a range serve of an
            // already-counted file, labelled as such, not a fresh miss.
            cacheStatus:
              cacheHeaderValue !== undefined
                ? String(cacheHeaderValue)
                : res.statusCode === 206
                  ? 'RANGE'
                  : null
          });
        } else {
          recordAudioOutcome(kind, false);
        }
      });
    }
    next();
  };
}

export function audioReliabilitySnapshot() {
  const snap = (b: AudioCounterBucket) => {
    const total = b.success + b.error;
    return {
      success: b.success,
      error: b.error,
      skipped: b.skipped,
      // null until the first attempted request: never invent 100%.
      successRate: total > 0 ? Number((b.success / total).toFixed(4)) : null,
      byProvider: { ...b.byProvider },
      byCache: { ...b.byCache }
    };
  };
  return {
    sinceProcessStart: new Date(startedAt).toISOString(),
    tts: snap(buckets.tts),
    listeningAudio: snap(buckets.listeningAudio),
    listeningGeneration: snap(buckets.listeningGeneration),
    liveVoice: snap(buckets.liveVoice),
    avatarTalk: snap(buckets.avatarTalk)
  };
}

/** Test-only reset so counter assertions are order-independent. */
export function resetAudioReliabilityCountersForTest(): void {
  for (const kind of KINDS) buckets[kind] = emptyBucket();
}
