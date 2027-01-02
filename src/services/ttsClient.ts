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
 * - Non-primary audio (Edge/community/Translate fallback, Gemini is
 *   primary) is identified from response headers so caches expire it
 *   quickly and never persist it as the canonical voice.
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
  /** Supabase audio-cache category (e.g. 'synonym'); server allowlists. */
  audioCategory?: string;
  /**
   * 'edge-primary': partner Hear/reply + studio preview fast path —
   * same Edge-first serving listening uses during Gemini quota
   * backoff, requested up front so a one-line clip never waits on a
   * Gemini quota probe first. Server allowlists this exact value;
   * the clip is labelled fallback (non-primary) in telemetry/cache.
   */
  providerHint?: 'edge-primary';
  /** Synthesis model + style identity; part of the cache key. */
  model?: string;
  style?: string;
}

export interface TtsSynthesisResult {
  blob: Blob;
  headers: Headers;
  /** Degraded Translate fallback only (label semantics). */
  degraded: boolean;
  /** Any non-primary provider (cache semantics: short TTL, never persisted). */
  nonPrimary: boolean;
  provider?: string;
  fallbackStatus?: string;
  actualVoice?: string;
}

export class TtsAuthRequiredError extends Error {
  readonly status = 401;
  readonly authRequired = true;
  /** User explicitly chose "Not now — use device voice" in reauth modal. */
  readonly reauthCancelled: boolean;
  /** Server x-session-mint diagnostic (exact mint outcome, never a token). */
  readonly mintDiagnostic?: string;
  constructor(
    message = 'Please sign in to use studio audio. It is free for signed-in accounts.',
    reauthCancelled = false,
    mintDiagnostic?: string
  ) {
    super(mintDiagnostic ? `${message} (session mint: ${mintDiagnostic})` : message);
    this.reauthCancelled = reauthCancelled;
    this.mintDiagnostic = mintDiagnostic;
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
 * Non-primary = served by anything other than the Gemini primary
 * (Edge fallback, sibling voice, community studio, degraded Translate).
 * Unknown provider is treated as non-primary: unproven audio must not
 * become canonical cache.
 */
export function isNonPrimaryTtsHeaders(headers: {
  get(name: string): string | null;
}): boolean {
  return headers.get('x-audio-provider') !== 'gemini-neural-tts';
}

export function isNonPrimaryTtsTelemetry(telemetry?: {
  provider?: string;
  fallbackStatus?: string;
} | null): boolean {
  if (!telemetry) return true;
  return telemetry.provider !== 'gemini-neural-tts';
}

/**
 * In-memory cache TTLs. Clean Edge clips keep 2h (discarding good
 * audio after 10min while degraded persisted was backwards);
 * degraded Translate clips expire in 30min so recovery replaces
 * them. Primary audio is session-scoped, never permanent.
 */
/** Synthesis deadline for partner Hear/reply + voice preview +
 *  Barnaby: just above the 15s server fast bound, so a cooldown
 *  wait + sibling chain can land a clean clip and auth recovery /
 *  cold start can finish before the labelled device voice wins.
 *  The old 8s deadline fired first on mobile (OPPO verdict). */
export const FAST_VOICE_SYNTHESIS_DEADLINE_MS = 17_000;

export const TTS_DEGRADED_CACHE_TTL_MS = 30 * 60 * 1000;
export const TTS_NON_PRIMARY_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
export const TTS_AUDIO_CACHE_TTL_MS = 2 * 60 * 60 * 1000;

export function ttsCacheTtlMs(
  shortTtl: boolean | { degraded?: boolean; nonPrimary?: boolean }
): number {
  if (typeof shortTtl === 'object') {
    if (shortTtl.degraded) return TTS_DEGRADED_CACHE_TTL_MS;
    if (shortTtl.nonPrimary) return TTS_NON_PRIMARY_CACHE_TTL_MS;
    return TTS_AUDIO_CACHE_TTL_MS;
  }
  // Legacy boolean = "degraded or non-primary, unknown which":
  // use the shorter degraded bound, never over-keep unknown audio.
  return shortTtl ? TTS_DEGRADED_CACHE_TTL_MS : TTS_AUDIO_CACHE_TTL_MS;
}

export function isTtsCacheEntryFresh(
  storedAt: number,
  shortTtl: boolean | { degraded?: boolean; nonPrimary?: boolean },
  now: number = Date.now()
): boolean {
  return now - storedAt < ttsCacheTtlMs(shortTtl);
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
// v14 (2026-12-30 mobile-voice verdict): purge degraded clips
// cached under the old fast chain; one-liners are clean-only now.
export const TTS_CACHE_VERSION = 'tts-cache-v14-clean-voice-first';
export const TTS_DEFAULT_MODEL = 'gemini-neural-tts';
export function buildTtsCacheKey(request: TtsSynthesisRequest): string {
  const identity = JSON.stringify([
    TTS_CACHE_VERSION,
    request.model || TTS_DEFAULT_MODEL,
    request.style || request.deliveryProfile || 'default-style',
    request.text.trim().replace(/\s+/g, ' '),
    request.speakerId,
    request.gender || 'auto',
    String(request.speed ?? 1),
    request.accent || '',
    request.examId || '',
    request.recId || '',
    request.contentVersion || '',
    request.deliveryProfile || '',
    // Fast-path (Edge) clips never share a cache entry with the
    // canonical Gemini-primary request for the same line.
    request.providerHint || ''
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
// v4: v3 entries carry no provider stamp, so Edge-fallback clips cached
// during a Gemini outage are indistinguishable from primary audio.
// v6 (2026-12-28): same-voice purge. v8 (2026-12-29 robotic
// verdict): purge clips mastered under the old prosody/formant chain.
export const OFFLINE_AUDIO_CACHE_NAME = 'bandsprint-audio-pack-v9';
export const LEGACY_OFFLINE_AUDIO_CACHE_NAMES = [
  'bandsprint-audio-pack-v8',
  'bandsprint-audio-pack-v7',
  'bandsprint-audio-pack-v6',
  'bandsprint-audio-pack-v5',
  'bandsprint-audio-pack-v4',
  'bandsprint-audio-pack-v3',
  'bandsprint-audio-pack-v2',
  'bandsprint-audio-pack-v1',
  'bandsprint-offline-study-audio-v2',
] as const;
export const OFFLINE_AUDIO_CACHED_AT_HEADER = 'x-bandsprint-cached-at';
export const OFFLINE_AUDIO_PROVIDER_HEADER = 'x-audio-provider';
export const OFFLINE_AUDIO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_READABLE_AUDIO_CLIP_BYTES = 256;

/**
 * A cached clip counts only when present, fresh, stamped as Gemini
 * primary (non-primary audio is never persisted) and actually readable
 * as audio bytes — a key alone proves nothing.
 */
export async function isReadableCachedAudioClip(
  response: Response | undefined | null,
  now: number = Date.now()
): Promise<boolean> {
  if (!response) return false;
  if (isNonPrimaryTtsHeaders(response.headers)) return false;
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
export const SESSION_RESTORED_EVENT = 'bandsprint_session_restored';
export const SESSION_REAUTH_CANCELLED_EVENT = 'bandsprint_session_reauth_cancelled';

let lastAuthPromptAt = 0;
const AUTH_PROMPT_DEDUPE_MS = 60_000;

/**
 * Surface the sign-in prompt for a 401, deduped so a dialogue of many
 * lines prompts once, not per line. App listens and opens sign-in.
 */
export function promptSignInForTts(owner?: string, force = false): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (!force && now - lastAuthPromptAt < AUTH_PROMPT_DEDUPE_MS) return;
  lastAuthPromptAt = now;
  // A locally signed-in profile whose server session could not be restored
  // must not be told to "sign in if you have not already" — say what
  // actually happened and that one sign-in tap restores studio voices.
  let locallySignedIn = false;
  try {
    const activeId = window.localStorage?.getItem('ielts_active_user_id_v1');
    locallySignedIn = Boolean(activeId && activeId !== 'default_candidate');
  } catch {}
  // UI logged in = never prompt. Session renews silently (sliding
  // cookie / Supabase refresh / Firebase bridge); if that fails the
  // device voice plays. Login is only for explicit sign-out.
  if (locallySignedIn) return;
  try {
    window.dispatchEvent(
      new CustomEvent(TTS_AUTH_REQUIRED_EVENT, {
        detail: {
          owner: owner || 'practice',
          locallySignedIn,
          message: 'Studio voices need a signed-in session — using your device voice for now. Sign in if you have not already.'
        }
      })
    );
  } catch {}
}

export const VOICE_FALLBACK_EVENT = 'bandsprint_voice_fallback';

let lastVoiceFallbackNoticeAt = 0;
const VOICE_FALLBACK_NOTICE_DEDUPE_MS = 60_000;

/**
 * Fallback audio must never pass as the studio persona voice
 * (2026-12-28 ear verdict: every persona sounded the same because a
 * fallback was serving). When non-primary audio is what will actually
 * play, surface WHY once a minute; App listens and toasts it. The
 * message is the truthful voice label, never a persona claim.
 */
/**
 * Edge neural IS studio audio serving (distinct locale voices,
 * server-generated) — during Gemini quota backoff it is the primary
 * path, not an outage. Toasting "fallback/unavailable" for it was a
 * false alarm; the honest fallback label still shows in the player.
 * Only genuinely degraded providers (Translate single-voice etc.)
 * earn a toast.
 */
export function shouldToastVoiceFallback(provider: string | undefined): boolean {
  if (!provider || provider === 'gemini-neural-tts') return false;
  if (provider === 'edge-neural' || provider.startsWith('edge')) return false;
  return true;
}

export function notifyVoiceFallbackOnce(provider: string | undefined, message: string): void {
  if (typeof window === 'undefined' || !shouldToastVoiceFallback(provider)) return;
  const now = Date.now();
  if (now - lastVoiceFallbackNoticeAt < VOICE_FALLBACK_NOTICE_DEDUPE_MS) return;
  lastVoiceFallbackNoticeAt = now;
  try {
    window.dispatchEvent(
      new CustomEvent(VOICE_FALLBACK_EVENT, { detail: { provider, message } })
    );
  } catch {}
}

export function resetVoiceFallbackNoticeForTesting(): void {
  lastVoiceFallbackNoticeAt = 0;
}

export function isLocallySignedInForStudio(): boolean {
  try { const id=window.localStorage?.getItem('ielts_active_user_id_v1'); return Boolean(id && id!=='default_candidate'); } catch { return false; }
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
  /** Test hook: skip the 401 session-recovery retry. */
  disableAuthRecovery?: boolean;
  /** Test hook: injected session recovery (true / {ok} if server session restored). */
  recoverSession?: () => Promise<boolean | { ok: boolean; mintDiagnostic?: string; reason?: string; providerTokens?: { firebaseIdToken?: string; supabaseAccessToken?: string } }>;
  /** Test hook: injected Bearer token provider. */
  getBearerToken?: () => string | null | Promise<string | null>;
}

/**
 * Signed-in UI state can outlive the server session (Render restart /
 * redeploy wipes the session store; the app keeps the local profile so
 * progress is never lost). A TTS 401 therefore does NOT prove the user
 * is signed out: first restore the server session via the unified
 * deduped ensureServerSessionOnce (cookie/Bearer check, parallel
 * provider tokens, provider mint, bridge-validate fallback, one 20s
 * budget — shared with Call preflight and Listening, so a dialogue of
 * many lines mints once), then retry once. Only a 401 after failed
 * recovery is a real sign-in prompt / device-voice fallback.
 */
async function recoverServerSession(): Promise<{ ok: boolean; mintDiagnostic?: string; reason?: string; providerTokens?: { firebaseIdToken?: string; supabaseAccessToken?: string } }> {
  try {
    const auth = await import('./authService');
    const res = await auth.ensureServerSessionOnce();
    return { ok: res.ok, mintDiagnostic: res.mintDiagnostic, reason: res.reason, providerTokens: res.providerTokens };
  } catch (err: any) {
    return { ok: false, reason: err?.message };
  }
}

async function currentBearerToken(options: FetchTtsOptions): Promise<string | null> {
  try {
    if (options.getBearerToken) return await options.getBearerToken();
    if (typeof window === 'undefined') return null;
    const auth = await import('./authService');
    return auth.getStoredSessionToken();
  } catch {
    return null;
  }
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
  let timedOut = false;
  let activeController: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const onExternalAbort = () => { try { activeController?.abort(); } catch {} };
  if (options.signal) {
    if (options.signal.aborted) onExternalAbort();
    else options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  // Fresh controller + timer per attempt: session recovery may take
  // longer than a short clip's synthesis timeout (cold start), and the
  // retry must not inherit an aborted signal.
  const beginAttempt = (): AbortSignal => {
    if (timer) clearTimeout(timer);
    timedOut = false;
    activeController = new AbortController();
    if (options.signal?.aborted) activeController.abort();
    timer = setTimeout(() => { timedOut = true; try { activeController?.abort(); } catch {} }, timeoutMs);
    return activeController.signal;
  };

  const attemptOnce = async (
    includeBearer = true,
    providerTokens?: { firebaseIdToken?: string; supabaseAccessToken?: string },
  ): Promise<Response> => {
    const url = options.origin ? `${options.origin}/api/tts` : '/api/tts';
    const bearer = includeBearer ? await currentBearerToken(options) : null;
    return fetchImpl(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        // Provider-token mint directly on this request: the minted
        // session cookie may never return (OPPO PWA live evidence),
        // so a cookie-only retry 401s again into device voice.
        ...(providerTokens?.firebaseIdToken ? { 'x-firebase-id-token': providerTokens.firebaseIdToken } : {}),
        ...(providerTokens?.supabaseAccessToken ? { 'x-supabase-access-token': providerTokens.supabaseAccessToken } : {}),
      },
      body: JSON.stringify({
        text: request.text,
        speakerId: request.speakerId,
        gender: request.gender,
        speed: request.speed ?? 1,
        accent: request.accent,
        examId: request.examId,
        recId: request.recId,
        contentVersion: request.contentVersion,
        deliveryProfile: request.deliveryProfile,
        audioCategory: request.audioCategory,
        providerHint: request.providerHint
      }),
      signal: beginAttempt()
    });
  };

  // One transient retry (timeout / network / 502-504): a Render cold
  // start or a dropped connection must not end as "Could not stream"
  // when the very next request would succeed — the server dedupes
  // in-flight synthesis by hash, so this does not double provider cost.
  // Never retries a 401 (auth recovery below owns that) or an external
  // abort (the caller stopped playback on purpose).
  let transientRetryUsed = false;
  const attempt = async (): Promise<Response> => {
    try {
      const res = await attemptOnce();
      if (!transientRetryUsed && [502, 503, 504].includes(res.status) && !options.signal?.aborted) {
        transientRetryUsed = true;
        await new Promise((r) => setTimeout(r, 700));
        if (!options.signal?.aborted) return attemptOnce();
      }
      // 200 + JSON fallback payload = every provider momentarily failed;
      // one retry often lands on a warm provider instead of device voice.
      if (!transientRetryUsed && res.ok && !options.signal?.aborted &&
          (res.headers.get('content-type') || '').includes('application/json')) {
        const body = await res.clone().json().catch((): null => null);
        if (body?.fallback === true) {
          transientRetryUsed = true;
          await new Promise((r) => setTimeout(r, 700));
          if (!options.signal?.aborted) return attemptOnce();
        }
      }
      return res;
    } catch (err) {
      const externalAbort = Boolean(options.signal?.aborted);
      const isTimeoutAbort = timedOut && !externalAbort;
      const isNetworkError = err instanceof TypeError && !externalAbort;
      if (!transientRetryUsed && (isTimeoutAbort || isNetworkError)) {
        transientRetryUsed = true;
        await new Promise((r) => setTimeout(r, 700));
        if (!options.signal?.aborted) return attemptOnce();
      }
      throw err;
    }
  };

  let reauthCancelled = false;
  let mintDiagnostic: string | undefined;
  try {
    let res = await attempt();
    mintDiagnostic = res.headers.get('x-session-mint') || mintDiagnostic;
    // Stale in-memory Bearer must never shadow a valid HttpOnly cookie:
    // retry cookie-only before session recovery (British/Barnaby unified).
    if (res.status === 401 && await currentBearerToken(options)) {
      const cookieOnly = await attemptOnce(false);
      mintDiagnostic = cookieOnly.headers.get('x-session-mint') || mintDiagnostic;
      if (cookieOnly.status !== 401) res = cookieOnly;
    }
    if (res.status === 401 && !options.disableAuthRecovery && (options.recoverSession || !options.fetchImpl)) {
      // Full unified recovery (deduped ensureServerSessionOnce:
      // cookie/Bearer, parallel provider tokens, provider mint,
      // bridge-validate fallback, 20s). Concurrent lines/callers join
      // the same in-flight ensure instead of racing mints. One ensure
      // already tries every path, so no second recovery round here.
      const recovery = options.recoverSession
        ? await options.recoverSession().catch((): boolean => false)
        : typeof window !== 'undefined'
          ? await recoverServerSession()
          : false;
      const recovered = typeof recovery === 'boolean' ? recovery : recovery.ok;
      if (typeof recovery !== 'boolean' && recovery.mintDiagnostic) {
        mintDiagnostic = recovery.mintDiagnostic;
      }
      if (recovered && !options.signal?.aborted) {
        const providerTokens = typeof recovery !== 'boolean' ? recovery.providerTokens : undefined;
        res = providerTokens && (providerTokens.firebaseIdToken || providerTokens.supabaseAccessToken)
          ? await attemptOnce(false, providerTokens)
          : await attempt();
        mintDiagnostic = res.headers.get('x-session-mint') || mintDiagnostic;
        // Still 401 with provider headers: surface exact mint reason.
        if (res.status === 401 && mintDiagnostic) {
          mintDiagnostic = `${mintDiagnostic}`;
        }
      }
    }

    if (res.status === 401 && typeof window !== 'undefined' && !options.fetchImpl && !options.disableAuthRecovery && isLocallySignedInForStudio()) {
      // Silent auto-renew only (ensureServerSessionOnce above). Never
      // block audio waiting for a confirm modal: fall back to device
      // voice with an optional toast; next boot re-validates silently.
      promptSignInForTts('practice', true);
      reauthCancelled = true;
    }
    if (res.status === 401) {
      let message: string | undefined;
      try {
        const body = await res.clone().json();
        if (body && typeof body.error === 'string') message = body.error;
      } catch {}
      throw new TtsAuthRequiredError(message, reauthCancelled, mintDiagnostic);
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
      nonPrimary: isNonPrimaryTtsHeaders(res.headers),
      provider: res.headers.get('x-audio-provider') || undefined,
      fallbackStatus: res.headers.get('x-fallback-status') || undefined,
      actualVoice: res.headers.get('x-actual-voice') || undefined
    };
  } catch (err) {
    if (timedOut) throw new TtsSynthesisTimeoutError(timeoutMs);
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (options.signal) {
      try {
        options.signal.removeEventListener('abort', onExternalAbort);
      } catch {}
    }
  }
}
