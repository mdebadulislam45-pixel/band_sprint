import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GEMINI_TTS_RETRY_DELAY_CAP_MS,
  classifyGeminiTtsFailure,
  parseGeminiRetryDelayMs,
  parseGoogleDurationMs,
  resolveGeminiTtsMinIntervalMs
} from '../ai/geminiTtsRequest.ts';
import { isTranslateTtsFallbackEnabled } from '../../config/voiceTruth.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('AI Studio quota/cache hardening (2026-12-28)', () => {
  it('Gemini TTS interval defaults to 250ms and clamps env 100-5000', () => {
    assert.equal(resolveGeminiTtsMinIntervalMs({}), 250);
    assert.equal(resolveGeminiTtsMinIntervalMs({ GEMINI_TTS_MIN_INTERVAL_MS: '1000' }), 1000);
    assert.equal(resolveGeminiTtsMinIntervalMs({ GEMINI_TTS_MIN_INTERVAL_MS: '10' }), 100);
    assert.equal(resolveGeminiTtsMinIntervalMs({ GEMINI_TTS_MIN_INTERVAL_MS: '99999' }), 5000);
    assert.equal(resolveGeminiTtsMinIntervalMs({ GEMINI_TTS_MIN_INTERVAL_MS: 'junk' }), 250);
    assert.equal(resolveGeminiTtsMinIntervalMs({ MIN_GEMINI_TTS_INTERVAL_MS: '400' }), 400);
    const server = read('server.ts');
    assert.match(server, /MIN_GEMINI_TTS_INTERVAL_MS = resolveGeminiTtsMinIntervalMs\(process\.env\)/);
    assert.doesNotMatch(server, /MIN_GEMINI_TTS_INTERVAL_MS = 120/);
  });

  it('retryDelay parses JSON, prose, and daily-cap durations, capped at 6h', () => {
    assert.equal(parseGoogleDurationMs('22s'), 22_000);
    assert.equal(parseGoogleDurationMs('4h44m25s'), (4 * 3600 + 44 * 60 + 25) * 1000);
    assert.equal(parseGoogleDurationMs('1m30s'), 90_000);
    assert.equal(parseGoogleDurationMs(''), null);
    assert.equal(parseGoogleDurationMs('soon'), null);
    assert.equal(parseGeminiRetryDelayMs('429 "retryDelay": "22s"'), 22_000);
    assert.equal(
      parseGeminiRetryDelayMs('429 RESOURCE_EXHAUSTED. Please retry in 4h44m25s.'),
      (4 * 3600 + 44 * 60 + 25) * 1000
    );
    assert.equal(parseGeminiRetryDelayMs('Please retry in 48h0m0s'), GEMINI_TTS_RETRY_DELAY_CAP_MS);
    assert.equal(parseGeminiRetryDelayMs('429 no delay stated'), null);

    const daily = classifyGeminiTtsFailure(
      new Error('429 RESOURCE_EXHAUSTED GenerateRequestsPerDay. Please retry in 4h44m25s.')
    );
    assert.equal(daily.reason, 'quota_exhausted');
    assert.equal(daily.modelBackoffMs, (4 * 3600 + 44 * 60 + 25) * 1000);
    const json = classifyGeminiTtsFailure(new Error('429 RESOURCE_EXHAUSTED "retryDelay": "22s"'));
    assert.equal(json.modelBackoffMs, 22_000);
  });

  it('Translate formant fallback on by default, explicit false disables', () => {
    assert.equal(isTranslateTtsFallbackEnabled({}), true);
    assert.equal(isTranslateTtsFallbackEnabled({ ENABLE_TRANSLATE_TTS_FALLBACK: 'false' }), false);
    assert.equal(isTranslateTtsFallbackEnabled({ ENABLE_TRANSLATE_TTS_FALLBACK: '1' }), true);
    assert.equal(isTranslateTtsFallbackEnabled({ ENABLE_TRANSLATE_TTS_FALLBACK: 'true' }), true);

    const server = read('server.ts');
    assert.match(server, /if \(!isTranslateTtsFallbackEnabled\(process\.env\)\) \{[\s\S]*?'fallback_disabled'/);
    // No silent accent-erasing en-GB retry endpoint.
    assert.doesNotMatch(server, /translate_tts\?client=gtx&ie=UTF-8&tl=en-GB/);
    // Cached Translate audio is never served while opted out.
    assert.match(server, /translateOptedOut/);
  });

  it('POST /api/tts failure is an honest 503 + Retry, not 200 fallback', () => {
    const routes = read('src/server/routes/ttsRoutes.ts');
    assert.match(routes, /res\.setHeader\('Retry-After', '5'\);\s*\n\s*return res\.status\(503\)\.json\(\{\s*\n\s*error: 'Studio voices are temporarily unavailable/);
    assert.doesNotMatch(routes, /Using client-side native speech fallback/);
  });

  it('Edge rate-limit recovery records success and uses a per-voice circuit cooldown', () => {
    const server = read('server.ts');
    // Per-voice registry (audioScheduling.ts): one persona's 429 must
    // not circuit-break every persona into the single device voice.
    assert.match(server, /edgeVoiceCircuits\.markRateLimited\(voiceName\)/);
    assert.match(server, /edgeAudioScheduler\.noteRateLimited\(\)/);
    const scheduling = read('src/server/audioScheduling.ts');
    assert.match(scheduling, /markRateLimited\(voice: string, cooldownMs = 45_000\)/);
    assert.doesNotMatch(server, /edgeVoiceRateLimitedUntil/);
    assert.doesNotMatch(server, /edgeTtsCircuitBrokenUntil = Date\.now\(\) \+ 8_000/);
    // Success is recorded and clears that voice's circuit.
    assert.match(
      server,
      /recordVoiceProviderOutcome\('edge-neural', true, 'ok', voiceName\);\s*\n\s*edgeVoiceCircuits\.markSuccess\(voiceName\);/
    );
  });

  it('health exposes interval, translate flag, and listeningLibrary truth', () => {
    const server = read('server.ts');
    assert.match(server, /geminiTtsMinIntervalMs: MIN_GEMINI_TTS_INTERVAL_MS/);
    assert.match(server, /translateTtsFallbackEnabled: isTranslateTtsFallbackEnabled\(process\.env\)/);
    assert.match(server, /listeningLibrary: \{\s*\n\s*cacheDirSource: listeningAudioLibrary\.cacheDirSource/);
    assert.match(server, /prewarmBudget:/);
  });

  it('env docs cover quota, translate fallback on by default, and listening prewarm/cache', () => {
    const env = read('.env.example');
    for (const key of [
      'GEMINI_TTS_MODEL=',
      'GEMINI_TTS_MIN_INTERVAL_MS=250',
      'ENABLE_TRANSLATE_TTS_FALLBACK=true',
      'LISTENING_AUDIO_PREWARM=1',
      'LISTENING_AUDIO_PREWARM_BUDGET=100',
      'LISTENING_AUDIO_CACHE_DIR='
    ]) {
      assert.ok(env.includes(key), `.env.example missing ${key}`);
    }
    const yaml = read('render.yaml');
    assert.match(yaml, /- key: GEMINI_TTS_MIN_INTERVAL_MS\s*\n\s*value: "250"/);
    // Intentional: labelled degraded last resort is ON in production
    // (voiceTruth.ts default); explicit false is the opt-out.
    assert.match(yaml, /- key: ENABLE_TRANSLATE_TTS_FALLBACK\s*\n\s*value: "true"/);
    assert.match(yaml, /- key: LISTENING_AUDIO_PREWARM\s*\n\s*value: "1"/);
    const docs = read('docs/LISTENING-AUDIO-CACHE.md');
    assert.match(docs, /ENABLE_TRANSLATE_TTS_FALLBACK/);
    assert.match(docs, /GEMINI_TTS_MIN_INTERVAL_MS/);
  });
});
