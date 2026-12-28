/**
 * Voice provider diagnostics — why studio voices fell back, in the open.
 *
 * Ear verdict 2026-12-28: every studio persona/accent sounded the same
 * while speaking-partner Live voices were distinct. The roster, cache
 * keys and client request path all carry distinct persona/voice/accent
 * identity, so a same-voice result means the distinct providers did not
 * serve: Gemini TTS and/or Edge failed and the single-voice degraded
 * fallback (or device voice) spoke for everyone. Those failures were
 * silent — synthesizeWithGeminiNeuralTts returned null with no log for
 * no-key, quota-gate, model-backoff, model-unavailable and generic
 * errors, and /api/health could not say whether Gemini had EVER
 * succeeded. This module records whitelisted reason slugs + counts per
 * provider (never keys, text, user ids or IPs) for /api/health.
 */

export type VoiceProviderSlug =
  | 'gemini-neural-tts'
  | 'edge-neural'
  | 'translate-tts-fallback';

export type VoiceFailureReason =
  | 'ok'
  | 'no_api_key'
  | 'internal_quota_gate'
  | 'model_backoff'
  | 'auth_invalid'
  | 'bad_request'
  | 'quota_exhausted'
  | 'model_unavailable'
  | 'timeout'
  | 'network_error'
  | 'rate_limited'
  | 'circuit_open'
  | 'unsupported_voice'
  | 'empty_audio'
  // Translate same-voice fallback deliberately not opted in.
  | 'fallback_disabled'
  | 'unknown_error';

interface ProviderBucket {
  success: number;
  failure: number;
  failuresByReason: Partial<Record<VoiceFailureReason, number>>;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  lastFailureReason: VoiceFailureReason | null;
  /** Model/voice slug of the last failure (never a secret or text). */
  lastFailureDetail: string | null;
}

const buckets: Record<VoiceProviderSlug, ProviderBucket> = {
  'gemini-neural-tts': emptyBucket(),
  'edge-neural': emptyBucket(),
  'translate-tts-fallback': emptyBucket()
};

function emptyBucket(): ProviderBucket {
  return {
    success: 0,
    failure: 0,
    failuresByReason: {},
    lastSuccessAt: null,
    lastFailureAt: null,
    lastFailureReason: null,
    lastFailureDetail: null
  };
}

export function recordVoiceProviderOutcome(
  provider: VoiceProviderSlug,
  ok: boolean,
  reason: VoiceFailureReason = ok ? 'ok' : 'unknown_error',
  detail?: string,
  now: number = Date.now()
): void {
  const bucket = buckets[provider];
  if (ok) {
    bucket.success += 1;
    bucket.lastSuccessAt = now;
    return;
  }
  bucket.failure += 1;
  bucket.failuresByReason[reason] = (bucket.failuresByReason[reason] || 0) + 1;
  bucket.lastFailureAt = now;
  bucket.lastFailureReason = reason;
  // Detail is a model/voice slug only; hard-cap and strip anything
  // that is not slug-shaped so a stray error message can never leak.
  bucket.lastFailureDetail = detail
    ? detail.replace(/[^A-Za-z0-9._:\/-]/g, '').slice(0, 80) || null
    : null;
}

export function voiceProviderDiagnosticsSnapshot() {
  const snap = (b: ProviderBucket) => ({
    success: b.success,
    failure: b.failure,
    failuresByReason: { ...b.failuresByReason },
    lastSuccessAt: b.lastSuccessAt ? new Date(b.lastSuccessAt).toISOString() : null,
    lastFailureAt: b.lastFailureAt ? new Date(b.lastFailureAt).toISOString() : null,
    lastFailureReason: b.lastFailureReason,
    lastFailureDetail: b.lastFailureDetail,
    /** True once this provider has actually served audio this process. */
    everServed: b.success > 0
  });
  return {
    gemini: snap(buckets['gemini-neural-tts']),
    edge: snap(buckets['edge-neural']),
    translate: snap(buckets['translate-tts-fallback'])
  };
}

/** Test-only reset so assertions are order-independent. */
export function resetVoiceProviderDiagnosticsForTest(): void {
  (Object.keys(buckets) as VoiceProviderSlug[]).forEach((k) => {
    buckets[k] = emptyBucket();
  });
}

/**
 * Edge TTS failure classification. The old inline check treated only
 * ECONNREFUSED/ENOTFOUND/EHOSTUNREACH/503 as network-wide, so the
 * failures a blocked datacenter egress actually produces — TLS
 * EPROTO, ECONNRESET, ETIMEDOUT, and Microsoft's 401/403 websocket
 * rejection — were retried against every sibling voice for every
 * persona before landing on the single-voice Translate fallback.
 * Those are endpoint/egress failures, not voice failures: circuit-break
 * them so Edge is skipped fast and the reason is visible in health.
 */
export type EdgeFailureKind = 'rate_limited' | 'network_wide' | 'voice_specific';

export function classifyEdgeTtsError(message: string): {
  kind: EdgeFailureKind;
  reason: VoiceFailureReason;
} {
  const msg = String(message || '');
  if (/\b429\b|too many requests|rate.?limit/i.test(msg)) {
    return { kind: 'rate_limited', reason: 'rate_limited' };
  }
  if (/timeout after|timed out|ETIMEDOUT/i.test(msg)) {
    // A synthesis timeout can be one wedged voice socket; the caller
    // still tries siblings, but it is recorded as a timeout either way.
    return { kind: 'voice_specific', reason: 'timeout' };
  }
  if (
    /EPROTO|ECONNRESET|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|EPIPE|socket hang up|websocket error|unexpected server response|\b401\b|\b403\b|\b503\b/i.test(
      msg
    )
  ) {
    return { kind: 'network_wide', reason: 'network_error' };
  }
  return { kind: 'voice_specific', reason: 'unsupported_voice' };
}

/**
 * Degraded Translate fallback pitch: one female base voice per locale
 * is the "all personas sound the same" failure. When Gemini AND Edge
 * are both down this is still only a disclosed approximation — never
 * an accent — but each persona gets a deterministic, audibly distinct
 * pitch ratio (male personas below the female base, female personas
 * spread around it) instead of one flat x0.78/x1.0 for everyone.
 * Ratios keep |ratio - 1| >= 0.04 so the ffmpeg pitch stage actually
 * engages; if it cannot, the caller must fail closed to the labelled
 * device voice rather than serve the identical base voice.
 */
export function degradedTranslatePitchRatio(
  speakerId: string,
  gender: 'male' | 'female'
): number {
  let hash = 0;
  const id = String(speakerId || 'speaker_04');
  for (let i = 0; i < id.length; i++) {
    hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0;
  }
  // 13 deterministic steps across the persona's gender band.
  const step = hash % 13;
  const ratio =
    gender === 'male'
      ? 0.7 + step * 0.012 // 0.700 .. 0.844
      : step < 6
        ? 0.92 + step * 0.008 // 0.920 .. 0.960
        : 1.04 + (step - 6) * 0.01; // 1.040 .. 1.100
  return Math.round(ratio * 1000) / 1000;
}
