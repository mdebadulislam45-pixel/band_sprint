/**
 * Studio voice identity — the ONE server cache-key composition and the
 * per-provider voice parameters for a persona.
 *
 * Ear verdict 2026-12-28 (all studio voices sound the same) required
 * proving, not assuming, that distinct personas cannot collide: the
 * cache key must carry persona + gender + Gemini voice + Edge voice +
 * acoustic signature + accent + pitch + delivery style + speed + text,
 * and each provider must be handed its own distinct voice parameter.
 * Extracted pure so tests can prove distinctness with mocked providers
 * instead of regex-matching server.ts.
 */
import crypto from 'crypto';
import { degradedTranslatePitchRatio } from './voiceProviderDiagnostics.ts';

export {
  personaVoiceConfigHash,
  geminiConfigHash,
  edgeBaseVoiceHash,
  edgeConfigHash,
  distinctVoiceCounts,
  type PersonaVoiceConfig,
  type DistinctVoiceCounts
} from '../config/voiceTruth.ts';

/**
 * Cache namespaces. Bumped 2026-12-29 (v33 -> v34, Barnaby
 * v11 -> v12) for the robotic-audio verdict: clips synthesized
 * under the old extreme prosody / asetrate formant chain can never
 * be replayed under the natural-voice identity.
 */
export const STUDIO_CACHE_NAMESPACE = 'v34_natural_voice';
export const BARNABY_CACHE_NAMESPACE = 'v12_barnaby_natural_voice';

export interface StudioCacheKeyInput {
  isBarnaby: boolean;
  masteringVersion: string;
  /** Forced provider, or the default provider-order tag. */
  providerTag: string;
  deliveryProfile: string;
  contentVersion: string;
  speakerId: string;
  gender: 'male' | 'female';
  geminiVoice: string;
  edgeVoice: string;
  signatureId: string;
  accentCode: string;
  pitchTag: string;
  speed: number;
  cleanText: string;
}

export function buildStudioTtsCacheKey(input: StudioCacheKeyInput): string {
  const cacheNamespace = input.isBarnaby
    ? BARNABY_CACHE_NAMESPACE
    : STUDIO_CACHE_NAMESPACE;
  const identity = [
    cacheNamespace,
    input.masteringVersion,
    `model:${input.providerTag}`,
    `style:${input.deliveryProfile}`,
    input.contentVersion,
    input.speakerId,
    input.gender,
    input.geminiVoice,
    input.edgeVoice,
    input.signatureId,
    input.accentCode,
    input.pitchTag,
    input.speed.toFixed(2),
    input.cleanText
  ].join('_');
  return crypto.createHash('sha256').update(identity).digest('hex');
}

export interface PersonaVoiceParamsInput {
  speakerId: string;
  gender: 'male' | 'female';
  accentCode: string;
  geminiVoice: string;
  edgeVoice: string;
  pitchTag?: string;
}

/**
 * The exact voice parameter each provider is handed for this persona.
 * Gemini: prebuilt voiceName. Edge: locale neural voice + pitch.
 * Translate (degraded): locale + deterministic per-persona pitch ratio
 * over its single female base voice — disclosed, never an accent claim.
 */
export function providerVoiceParamsForPersona(persona: PersonaVoiceParamsInput) {
  return {
    gemini: { voiceName: persona.geminiVoice },
    edge: { voiceName: persona.edgeVoice, pitch: persona.pitchTag || '+0Hz' },
    translate: {
      locale: persona.accentCode,
      baseVoice: 'female' as const,
      pitchRatio: degradedTranslatePitchRatio(persona.speakerId, persona.gender)
    }
  };
}
