import { classifyGeminiError } from './geminiModelPolicy.ts';
import type { VoiceFailureReason } from '../voiceProviderDiagnostics.ts';

/**
 * Gemini native TTS request contract (AI Studio / Gemini API).
 *
 * Root cause of the studio-voice 400s: the @google/genai SDK defaults
 * to apiVersion 'v1', but preview TTS models and the
 * generationConfig.speechConfig field only exist on 'v1beta'
 * (POST /v1beta/models/{model}:generateContent). On v1 every persona
 * failed with 400 INVALID_ARGUMENT and silently degraded to the
 * single-voice fallback — all studio voices sounded the same.
 * The payload shape itself was already correct; the version was not.
 */
export const GEMINI_TTS_API_VERSION = 'v1beta' as const;
/** Live (BidiGenerateContent) is likewise v1beta-only. */
export const GEMINI_LIVE_API_VERSION = 'v1beta' as const;

export interface GeminiTtsRequest {
  model: string;
  contents: Array<{ role: 'user'; parts: Array<{ text: string }> }>;
  config: {
    responseModalities: ['AUDIO'];
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: { voiceName: string };
      };
    };
  };
}

/** Exact SDK request shape for single-speaker Gemini TTS. */
export function buildGeminiTtsRequest(params: {
  model: string;
  voiceName: string;
  text: string;
}): GeminiTtsRequest {
  return {
    model: params.model,
    contents: [{ role: 'user', parts: [{ text: params.text }] }],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: params.voiceName }
        }
      }
    }
  };
}

export const GEMINI_TTS_MIN_INTERVAL_DEFAULT_MS = 250;
export const GEMINI_TTS_MIN_INTERVAL_MIN_MS = 100;
export const GEMINI_TTS_MIN_INTERVAL_MAX_MS = 5000;
/** Daily-quota retry delays are honoured but never beyond this cap. */
export const GEMINI_TTS_RETRY_DELAY_CAP_MS = 6 * 60 * 60 * 1000;

/**
 * Pacing between Gemini TTS requests. Free-tier TTS is RPM-capped
 * (flash-preview-tts ~3 RPM locally), so bursts burn quota on 429s;
 * 250ms default, env-tunable within 100-5000ms. Invalid values fall
 * back to the default rather than disabling pacing.
 */
export function resolveGeminiTtsMinIntervalMs(
  env: Record<string, string | undefined> = {}
): number {
  const raw = env.GEMINI_TTS_MIN_INTERVAL_MS ?? env.MIN_GEMINI_TTS_INTERVAL_MS;
  const parsed = raw === undefined ? NaN : Number(raw);
  if (!Number.isFinite(parsed)) return GEMINI_TTS_MIN_INTERVAL_DEFAULT_MS;
  return Math.min(
    GEMINI_TTS_MIN_INTERVAL_MAX_MS,
    Math.max(GEMINI_TTS_MIN_INTERVAL_MIN_MS, Math.round(parsed))
  );
}

/** Parse a Google duration string: "22s", "4h44m25s", "1m30s", "1.5s". */
export function parseGoogleDurationMs(value: string): number | null {
  const m = value.trim().match(/^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/i);
  if (!m || (m[1] === undefined && m[2] === undefined && m[3] === undefined)) return null;
  const ms =
    Number(m[1] || 0) * 3_600_000 + Number(m[2] || 0) * 60_000 + Number(m[3] || 0) * 1000;
  return ms > 0 ? Math.round(ms) : null;
}

/**
 * Extract the server-asked retry delay from a Gemini 429, in either
 * shape Google sends: JSON `"retryDelay": "22s"` (or "4h44m25s" on
 * daily caps) and prose "Please retry in 4h44m25s". Capped at 6h so
 * a daily cap backs off cleanly instead of retrying every 30s, and
 * never negative/absurd. Returns null when no delay was stated.
 */
export function parseGeminiRetryDelayMs(message: string): number | null {
  const duration = '((?:\\d+(?:\\.\\d+)?h)?(?:\\d+(?:\\.\\d+)?m)?(?:\\d+(?:\\.\\d+)?s))';
  const json = message.match(new RegExp(`"retryDelay"\\s*:\\s*"${duration}"`, 'i'));
  const prose = message.match(new RegExp(`please retry in\\s+${duration}`, 'i'));
  const raw = json?.[1] || prose?.[1];
  if (!raw) return null;
  const ms = parseGoogleDurationMs(raw);
  if (ms === null) return null;
  return Math.min(ms, GEMINI_TTS_RETRY_DELAY_CAP_MS);
}

export interface GeminiTtsFailureDecision {
  /** Diagnostics slug recorded in /api/health. */
  reason: VoiceFailureReason;
  /**
   * Per-model backoff to apply, or 0 for none. Config errors
   * (bad_request) must NEVER poison the model/voice backoff map:
   * the model and voice are fine, the request shape was wrong, and a
   * quota-style backoff would keep every persona on the same-voice
   * fallback long after the config is fixed.
   */
  modelBackoffMs: number;
  /**
   * True when retrying the sibling TTS model with the identical
   * payload cannot succeed (config/auth errors) — fail fast to the
   * labelled fallback instead of burning a second doomed request.
   */
  stopTryingModels: boolean;
}

/**
 * Classify a Gemini TTS failure into backoff behaviour, distinguishing
 * config errors (400 INVALID_ARGUMENT: speechConfig/apiVersion/voice)
 * from quota exhaustion (429: back the model off) and auth (401/403).
 */
export function classifyGeminiTtsFailure(err: unknown): GeminiTtsFailureDecision {
  const classified = classifyGeminiError(err);
  const msg = String((err as any)?.message || err || '');

  switch (classified.category) {
    case 'bad_request':
      return { reason: 'bad_request', modelBackoffMs: 0, stopTryingModels: true };
    case 'auth_invalid':
      // Key/permission is global, not per-model: one short backoff on
      // the attempted model (health visibility) and no sibling retry.
      return { reason: 'auth_invalid', modelBackoffMs: 5 * 60 * 1000, stopTryingModels: true };
    case 'quota_exhausted': {
      // Honour Google's own retry delay (JSON or prose, daily caps
      // included, capped at 6h) instead of hammering a capped model
      // every 30s and burning the sibling model's quota too.
      const retryDelayMs = parseGeminiRetryDelayMs(msg);
      const isDailyQuota =
        msg.includes('GenerateRequestsPerDay') || msg.includes('requests per day');
      return {
        reason: 'quota_exhausted',
        modelBackoffMs: retryDelayMs ?? (isDailyQuota ? 20 * 60 * 1000 : 30_000),
        stopTryingModels: false
      };
    }
    case 'model_unavailable':
      return { reason: 'model_unavailable', modelBackoffMs: 10 * 60 * 1000, stopTryingModels: false };
    case 'timeout':
      return { reason: 'timeout', modelBackoffMs: 0, stopTryingModels: false };
    case 'transient_service':
      return { reason: 'network_error', modelBackoffMs: 0, stopTryingModels: false };
    default:
      return { reason: 'unknown_error', modelBackoffMs: 0, stopTryingModels: false };
  }
}
