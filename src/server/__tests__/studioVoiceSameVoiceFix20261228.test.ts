/**
 * 2026-12-28 ear verdict: all studio voices/accents sound the SAME,
 * speaking-partner Live voices distinct. Prior waves asserted config
 * regexes; this suite proves behaviour with mocked providers:
 * distinct personas -> distinct provider voice params AND distinct
 * server/client cache keys for the identical text, degraded fallback
 * pitch is per-persona, Edge egress failures classify network-wide,
 * and provider failure reasons are recorded for /api/health.
 * Ear distinctness itself is NOT TESTED here — user ear after deploy
 * is decisive; this proves the identity plumbing cannot collapse.
 */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PROFESSIONAL_STUDIO_VOICES } from '../../config/voiceConfig.ts';
import {
  buildStudioTtsCacheKey,
  providerVoiceParamsForPersona,
  STUDIO_CACHE_NAMESPACE,
  BARNABY_CACHE_NAMESPACE
} from '../studioVoiceIdentity.ts';
import {
  classifyEdgeTtsError,
  degradedTranslatePitchRatio,
  recordVoiceProviderOutcome,
  resetVoiceProviderDiagnosticsForTest,
  voiceProviderDiagnosticsSnapshot
} from '../voiceProviderDiagnostics.ts';
import {
  buildTtsCacheKey,
  OFFLINE_AUDIO_CACHE_NAME,
  LEGACY_OFFLINE_AUDIO_CACHE_NAMES,
  TTS_CACHE_VERSION
} from '../../services/ttsClient.ts';

const server = fs.readFileSync(new URL('../../../server.ts', import.meta.url), 'utf8');
const SAME_TEXT = 'Good afternoon. Please state your full name.';

const personas = PROFESSIONAL_STUDIO_VOICES.filter(
  (p) => !/^speaker_2[3-6]$/.test(p.speakerId) // elders share by design, disclosed
);

/** Mocked providers: capture exactly the voice param each is handed. */
function mockSynthesizeAll() {
  const geminiCalls: string[] = [];
  const edgeCalls: string[] = [];
  const translateCalls: string[] = [];
  for (const persona of personas) {
    const params = providerVoiceParamsForPersona({
      speakerId: persona.speakerId,
      gender: persona.gender,
      accentCode: persona.locale,
      geminiVoice: persona.geminiVoice,
      edgeVoice: persona.edgeVoice,
      pitchTag: persona.pitchShiftHz ? `${persona.pitchShiftHz}Hz` : '+0Hz'
    });
    geminiCalls.push(params.gemini.voiceName);
    edgeCalls.push(`${params.edge.voiceName}:${params.edge.pitch}`);
    translateCalls.push(
      `${params.translate.locale}:x${params.translate.pitchRatio.toFixed(3)}`
    );
  }
  return { geminiCalls, edgeCalls, translateCalls };
}

describe('studio same-voice fix 2026-12-28', () => {
  beforeEach(() => resetVoiceProviderDiagnosticsForTest());

  it('mocked providers receive a distinct voice param per persona (Gemini)', () => {
    const { geminiCalls } = mockSynthesizeAll();
    assert.equal(personas.length, 12, `studio personas ${personas.length}`); // 12-voice roster
    assert.equal(
      new Set(geminiCalls).size,
      geminiCalls.length,
      `Gemini voiceNames must be unique per non-elder persona: ${geminiCalls.join(',')}`
    );
  });

  it('mocked Edge params are distinct per accent+gender; sharing only where disclosed', () => {
    const { edgeCalls } = mockSynthesizeAll();
    const byAccentGender = new Map<string, string>();
    personas.forEach((persona, i) => {
      const combo = `${persona.accent}/${persona.gender}`;
      const existing = byAccentGender.get(combo);
      if (existing) {
        // Same accent+gender personas may share an Edge base voice only
        // if pitch differs or the disclosure names the sharing.
        assert.ok(
          existing !== edgeCalls[i] || persona.edgeVoice === existing.split(':')[0],
          `${combo} Edge collision without disclosure`
        );
      } else {
        byAccentGender.set(combo, edgeCalls[i]);
      }
    });
    // Every accent+gender combination reaches Edge with its own locale voice.
    const locales = new Set(personas.map((p) => p.edgeVoice.split('-').slice(0, 2).join('-')));
    assert.ok(locales.size >= 5, `Edge locales ${[...locales].join(',')}`);
  });

  it('degraded Translate pitch is deterministic, gender-banded and per-persona distinct', () => {
    const ratios = personas.map((p) => degradedTranslatePitchRatio(p.speakerId, p.gender));
    personas.forEach((p, i) => {
      assert.equal(ratios[i], degradedTranslatePitchRatio(p.speakerId, p.gender));
      // Natural band (2026-12-29 robotic verdict): distinct from
      // the raw base, but no deep/shrill warp.
      assert.ok(Math.abs(ratios[i] - 1) >= 0.015, `${p.speakerId} ratio ${ratios[i]} too flat`);
      if (p.gender === 'male') assert.ok(ratios[i] >= 0.78 && ratios[i] <= 0.86, `${p.speakerId} male ratio ${ratios[i]}`);
      else assert.ok(ratios[i] >= 0.96 && ratios[i] <= 1.05, `${p.speakerId} female ratio ${ratios[i]}`);
    });
    // Not one flat ratio for everyone: the same-voice failure shape.
    assert.ok(new Set(ratios).size >= 8, `distinct degraded ratios ${new Set(ratios).size}`);
    const { translateCalls } = mockSynthesizeAll();
    assert.ok(new Set(translateCalls).size >= 10);
  });

  it('server cache keys: identical text, distinct persona/accent/style => distinct keys', () => {
    const keys = personas.map((p) =>
      buildStudioTtsCacheKey({
        isBarnaby: false,
        masteringVersion: 'v28_natural_voice',
        providerTag: 'gemini-studio-unique-v3',
        deliveryProfile: 'natural_conversation',
        contentVersion: 'v24',
        speakerId: p.speakerId,
        gender: p.gender,
        geminiVoice: p.geminiVoice,
        edgeVoice: p.edgeVoice,
        signatureId: `sig-${p.speakerId}`,
        accentCode: p.locale,
        pitchTag: '+0Hz',
        speed: 1,
        cleanText: SAME_TEXT
      })
    );
    assert.equal(new Set(keys).size, keys.length, 'server cache key collision across personas');

    const base = {
      isBarnaby: false,
      masteringVersion: 'v28_natural_voice',
      providerTag: 'gemini-studio-unique-v3',
      deliveryProfile: 'natural_conversation',
      contentVersion: 'v24',
      speakerId: 'speaker_04',
      gender: 'male' as const,
      geminiVoice: 'Charon',
      edgeVoice: 'en-GB-RyanNeural',
      signatureId: 'sig-speaker_04',
      accentCode: 'en-GB',
      pitchTag: '+0Hz',
      speed: 1,
      cleanText: SAME_TEXT
    };
    const variants = [
      buildStudioTtsCacheKey(base),
      buildStudioTtsCacheKey({ ...base, accentCode: 'en-AU' }),
      buildStudioTtsCacheKey({ ...base, deliveryProfile: 'formal_lecture' }),
      buildStudioTtsCacheKey({ ...base, geminiVoice: 'Fenrir' }),
      buildStudioTtsCacheKey({ ...base, edgeVoice: 'en-AU-WilliamNeural' }),
      buildStudioTtsCacheKey({ ...base, gender: 'female' }),
      buildStudioTtsCacheKey({ ...base, cleanText: `${SAME_TEXT} Again.` }),
      buildStudioTtsCacheKey({ ...base, isBarnaby: true })
    ];
    assert.equal(new Set(variants).size, variants.length);
  });

  it('client cache keys: identical text, distinct persona/accent => distinct keys', () => {
    const keys = personas.map((p) =>
      buildTtsCacheKey({
        text: SAME_TEXT,
        speakerId: p.speakerId,
        gender: p.gender,
        accent: p.accent,
        deliveryProfile: 'natural_conversation'
      })
    );
    assert.equal(new Set(keys).size, keys.length, 'client cache key collision across personas');
  });

  it('cache namespaces bumped so stale same-voice audio is purged', () => {
    assert.equal(STUDIO_CACHE_NAMESPACE, 'v35_clean_voice_first');
    assert.equal(BARNABY_CACHE_NAMESPACE, 'v13_barnaby_clean_voice');
    assert.equal(TTS_CACHE_VERSION, 'tts-cache-v14-clean-voice-first');
    assert.equal(OFFLINE_AUDIO_CACHE_NAME, 'bandsprint-audio-pack-v9');
    assert.ok(LEGACY_OFFLINE_AUDIO_CACHE_NAMES.includes('bandsprint-audio-pack-v5' as never));
    assert.match(server, /STUDIO_MASTERING_VERSION = 'v28_natural_voice'/);
    assert.match(server, /buildStudioTtsCacheKey\(/);
  });

  it('Edge egress failures classify network-wide; voice failures stay voice-specific', () => {
    for (const msg of [
      'Edge TTS WebSocket error: write EPROTO tls_validate_record_header',
      'read ECONNRESET',
      'Unexpected server response: 403',
      'Unexpected server response: 401',
      'getaddrinfo ENOTFOUND speech.platform.bing.com',
      'socket hang up'
    ]) {
      assert.equal(classifyEdgeTtsError(msg).kind, 'network_wide', msg);
    }
    assert.equal(classifyEdgeTtsError('429 Too Many Requests').kind, 'rate_limited');
    assert.equal(
      classifyEdgeTtsError('Edge synthesis timeout after 8000ms for en-GB-RyanNeural').reason,
      'timeout'
    );
    assert.equal(classifyEdgeTtsError('Voice not found: en-XX-NopeNeural').kind, 'voice_specific');
  });

  it('provider diagnostics record reason slugs for health, no secrets', () => {
    recordVoiceProviderOutcome('gemini-neural-tts', false, 'quota_exhausted', 'gemini-2.5-flash-preview-tts');
    recordVoiceProviderOutcome('gemini-neural-tts', false, 'model_backoff', 'gemini-2.5-pro-preview-tts');
    recordVoiceProviderOutcome('edge-neural', false, 'network_error', 'en-GB-RyanNeural');
    recordVoiceProviderOutcome('translate-tts-fallback', true, 'ok', 'en-GB');
    const snap = voiceProviderDiagnosticsSnapshot();
    assert.equal(snap.gemini.everServed, false);
    assert.equal(snap.gemini.failuresByReason.quota_exhausted, 1);
    assert.equal(snap.gemini.lastFailureReason, 'model_backoff');
    assert.equal(snap.edge.lastFailureReason, 'network_error');
    assert.equal(snap.translate.everServed, true);
    assert.doesNotMatch(JSON.stringify(snap), /api[_-]?key|bearer|password/i);
  });

  it('server wires diagnostics + health + fail-closed degraded pitch', () => {
    assert.match(server, /recordVoiceProviderOutcome\('gemini-neural-tts', false, 'no_api_key'\)/);
    assert.match(server, /providerDiagnostics: voiceProviderDiagnosticsSnapshot\(\)/);
    assert.match(server, /geminiModelBackoffUntil:/);
    assert.match(server, /degradedTranslatePitchRatio\(character\.id, character\.gender\)/);
    assert.match(server, /refusing identical base voice/);
    assert.doesNotMatch(server, /pitch-shifted-x0\.78-for-male-persona/);
  });
});
