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
      const retryMatch = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
      const retrySec = retryMatch ? parseInt(retryMatch[1], 10) : 0;
      const isDailyQuota =
        msg.includes('GenerateRequestsPerDay') || msg.includes('requests per day');
      return {
        reason: 'quota_exhausted',
        modelBackoffMs: retrySec > 0 ? retrySec * 1000 : isDailyQuota ? 20 * 60 * 1000 : 30_000,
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
