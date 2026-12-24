/**
 * VOICE WAVE3 — TTS synthesis client.
 *
 * - Utterance text travels in a POST body, never in a GET URL (URLs leak
 *   into logs, history, SW caches and referrers).
 * - Every synthesis has a timeout + AbortSignal, so a hung request can
 *   never leave the UI in a permanent "loading" state.
 * - HTTP 401 is a typed error: callers surface a sign-in prompt and use
 *   the labelled device-voice fallback. They must not retry the same
 *   request (double quota / prompt spam); the prompt itself is deduped.
 * - Degraded fallback audio is identified from response headers so
 *   caches can exclude it or expire it quickly.
 */

export interface TtsSynthesisRequest {
  text: string;
  speakerId: string;
  gender?: 'male' | 'female';
  speed?: number;
  accent?: string;
  examId?: string;
  recId?: string;
  contentVersion?: string;
  deliveryProfile?: string;
}

export interface TtsSynthesisResult {
  blob: Blob;
  headers: Headers;
  degraded: boolean;
  provider?: string;
  fallbackStatus?: string;
  actualVoice?: string;
}

export class TtsAuthRequiredError extends Error {
  readonly status = 401;
  readonly authRequired = true;
  constructor(message = 'Please sign in to use studio audio. It is free for signed-in accounts.') {
    super(message);
    this.name = 'TtsAuthRequiredError';
  }
}

export class TtsSynthesisTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Audio synthesis timed out after ${Math.round(timeoutMs / 1000)}s.`);
    this.name = 'TtsSynthesisTimeoutError';
  }
}

export class TtsHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'TtsHttpError';
    this.status = status;
  }
}

export function isTtsAuthRequiredError(err: unknown): err is TtsAuthRequiredError {
  return (
    err instanceof TtsAuthRequiredError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { name?: string }).name === 'TtsAuthRequiredError')
  );
}

/** Degraded = Translate-TTS fallback, from headers or telemetry fields. */
export function isDegradedTtsHeaders(headers: {
  get(name: string): string | null;
}): boolean {
  const provider = headers.get('x-audio-provider') || '';
  const fallback = headers.get('x-fallback-status') || '';
  return (
    provider === 'translate-tts-fallback' ||
    fallback === 'degraded-translate-fallback' ||
    Boolean(headers.get('x-degraded-fallback'))
  );
}

export function isDegradedTtsTelemetry(telemetry?: {
  provider?: string;
  fallbackStatus?: string;
} | null): boolean {
  if (!telemetry) return false;
  return (
    telemetry.provider === 'translate-tts-fallback' ||
    telemetry.fallbackStatus === 'degraded-translate-fallback'
  );
}

/**
 * In-memory cache TTLs. Degraded audio expires quickly so the preferred
 * voice can recover; normal audio is session-scoped, never permanent.
 */
export const TTS_DEGRADED_CACHE_TTL_MS = 10 * 60 * 1000;
export const TTS_AUDIO_CACHE_TTL_MS = 60 * 60 * 1000;

export function ttsCacheTtlMs(degraded: boolean): number {
  return degraded ? TTS_DEGRADED_CACHE_TTL_MS : TTS_AUDIO_CACHE_TTL_MS;
}

export function isTtsCacheEntryFresh(
  storedAt: number,
  degraded: boolean,
  now: number = Date.now()
): boolean {
  return now - storedAt < ttsCacheTtlMs(degraded);
}

/**
 * Synthesis timeout scaled by text length: short pronunciation clips
 * fail fast, long Barnaby/examiner passages get room to generate.
 */
export function estimateSynthesisTimeoutMs(text: string): number {
  const chars = text.trim().length;
  return Math.min(60_000, Math.max(12_000, 10_000 + chars * 35));
}

/**
 * Deterministic cache key for a synthesis request. The key is an
 * in-memory / Cache-Storage identifier only — it is never sent to the
 * server, and it contains a hash, not the utterance text.
 */
export function buildTtsCacheKey(request: TtsSynthesisRequest): string {
  const identity = JSON.stringify([
    request.text.trim().replace(/\s+/g, ' '),
    request.speakerId,
    request.gender || 'auto',
    String(request.speed ?? 1),
    request.accent || '',
    request.examId || '',
    request.recId || '',
    request.contentVersion || '',
    request.deliveryProfile || ''
  ]);
  // cyrb53 double-hash: stable, synchronous, no text in the key.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < identity.length; i++) {
    const ch = identity.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  return `tts_${request.speakerId}_${hash}_${identity.length}`;
}

/** THE offline audio Cache Storage name — every writer/reader must use it. */
export const OFFLINE_AUDIO_CACHE_NAME = 'bandsprint-audio-pack-v3';
export const LEGACY_OFFLINE_AUDIO_CACHE_NAMES = [
  'bandsprint-audio-pack-v2',
  'bandsprint-audio-pack-v1',
  'bandsprint-offline-study-audio-v2',
] as const;
export const OFFLINE_AUDIO_CACHED_AT_HEADER = 'x-bandsprint-cached-at';
export const OFFLINE_AUDIO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_READABLE_AUDIO_CLIP_BYTES = 256;

/**
 * A cached clip counts only when present, fresh, non-degraded and
 * actually readable as audio bytes — a key alone proves nothing.
 */
export async function isReadableCachedAudioClip(
  response: Response | undefined | null,
  now: number = Date.now()
): Promise<boolean> {
  if (!response) return false;
  if (isDegradedTtsHeaders(response.headers)) return false;
  const cachedAt = Number(response.headers.get(OFFLINE_AUDIO_CACHED_AT_HEADER) || 0);
  if (!cachedAt || now - cachedAt > OFFLINE_AUDIO_TTL_MS) return false;
  try {
    const blob = await response.clone().blob();
    return blob.size >= MIN_READABLE_AUDIO_CLIP_BYTES;
  } catch {
    return false;
  }
}

/** Synthetic same-origin Cache Storage key (hash only, no utterance text). */
export function buildTtsPersistentCacheUrl(request: TtsSynthesisRequest): string {
  return `/api/tts/cache/${buildTtsCacheKey(request)}`;
}

export const TTS_AUTH_REQUIRED_EVENT = 'bandsprint_tts_auth_required';

let lastAuthPromptAt = 0;
const AUTH_PROMPT_DEDUPE_MS = 60_000;

/**
 * Surface the sign-in prompt for a 401, deduped so a dialogue of many
 * lines prompts once, not per line. App listens and opens sign-in.
 */
export function promptSignInForTts(owner?: string): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastAuthPromptAt < AUTH_PROMPT_DEDUPE_MS) return;
  lastAuthPromptAt = now;
  try {
    window.dispatchEvent(
      new CustomEvent(TTS_AUTH_REQUIRED_EVENT, {
        detail: {
          owner: owner || 'practice',
          message:
            'Sign in for studio voices — using your device voice for now. Studio audio is free for signed-in accounts.'
        }
      })
    );
  } catch {}
}

export function resetTtsAuthPromptForTesting(): void {
  lastAuthPromptAt = 0;
}

export interface FetchTtsOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Absolute origin for Node/tests; defaults to same-origin relative. */
  origin?: string;
}

/**
 * POST /api/tts with timeout/abort. Throws TtsAuthRequiredError on 401
 * (never retries), TtsSynthesisTimeoutError on timeout, TtsHttpError
 * for other failures / non-audio responses.
 */
export async function fetchTtsAudio(
  request: TtsSynthesisRequest,
  options: FetchTtsOptions = {}
): Promise<TtsSynthesisResult> {
  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchImpl) {
    throw new TtsHttpError(0, 'Audio synthesis is unavailable in this browser.');
  }
  const timeoutMs = options.timeoutMs ?? estimateSynthesisTimeoutMs(request.text);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      controller.abort();
    } catch {}
  }, timeoutMs);
  const onExternalAbort = () => {
    try {
      controller.abort();
    } catch {}
  };
  if (options.signal) {
    if (options.signal.aborted) onExternalAbort();
    else options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const url = options.origin ? `${options.origin}/api/tts` : '/api/tts';
    const res = await fetchImpl(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: request.text,
        speakerId: request.speakerId,
        gender: request.gender,
        speed: request.speed ?? 1,
        accent: request.accent,
        examId: request.examId,
        recId: request.recId,
        contentVersion: request.contentVersion,
        deliveryProfile: request.deliveryProfile
      }),
      signal: controller.signal
    });

    if (res.status === 401) {
      let message: string | undefined;
      try {
        const body = await res.clone().json();
        if (body && typeof body.error === 'string') message = body.error;
      } catch {}
      throw new TtsAuthRequiredError(message);
    }
    if (!res.ok) {
      throw new TtsHttpError(res.status, `Audio synthesis failed (HTTP ${res.status}).`);
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('audio') && !contentType.includes('octet-stream')) {
      // Server JSON fallback payload: studio voice unavailable.
      throw new TtsHttpError(503, 'Studio audio is temporarily unavailable.');
    }
    const blob = await res.blob();
    if (!blob || blob.size < 256) {
      throw new TtsHttpError(503, 'Studio audio returned an empty clip.');
    }
    return {
      blob,
      headers: res.headers,
      degraded: isDegradedTtsHeaders(res.headers),
      provider: res.headers.get('x-audio-provider') || undefined,
      fallbackStatus: res.headers.get('x-fallback-status') || undefined,
      actualVoice: res.headers.get('x-actual-voice') || undefined
    };
  } catch (err) {
    if (timedOut) throw new TtsSynthesisTimeoutError(timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      try {
        options.signal.removeEventListener('abort', onExternalAbort);
      } catch {}
    }
  }
}
