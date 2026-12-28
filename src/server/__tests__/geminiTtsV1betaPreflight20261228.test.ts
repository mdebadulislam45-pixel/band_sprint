import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GEMINI_LIVE_API_VERSION,
  GEMINI_TTS_API_VERSION,
  buildGeminiTtsRequest,
  classifyGeminiTtsFailure
} from '../ai/geminiTtsRequest.ts';
import {
  LISTENING_PREFLIGHT_BOUND_MS,
  listeningPreflightBoundMs,
  withListeningPreflightBound
} from '../../utils/listeningPreflight.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('gemini TTS root cause: v1beta + exact speechConfig payload', () => {
  it('apiVersion is v1beta for TTS and Live (SDK default v1 400s)', () => {
    assert.equal(GEMINI_TTS_API_VERSION, 'v1beta');
    assert.equal(GEMINI_LIVE_API_VERSION, 'v1beta');
  });

  it('request payload matches the Gemini TTS API shape exactly', () => {
    assert.deepEqual(
      buildGeminiTtsRequest({
        model: 'gemini-2.5-flash-preview-tts',
        voiceName: 'Kore',
        text: 'Say exactly: Hello.'
      }),
      {
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ role: 'user', parts: [{ text: 'Say exactly: Hello.' }] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }
          }
        }
      }
    );
  });

  it('server TTS + Live clients pin apiVersion and use the builder', () => {
    const server = read('server.ts');
    assert.match(server, /apiVersion: GEMINI_TTS_API_VERSION/);
    assert.match(server, /apiVersion: GEMINI_LIVE_API_VERSION/);
    assert.match(server, /buildGeminiTtsRequest\(\{/);
    assert.match(server, /geminiTtsApiVersion: GEMINI_TTS_API_VERSION/);
  });
});

describe('gemini TTS backoff: config error never poisons voices', () => {
  it('400 INVALID_ARGUMENT speechConfig: bad_request, no backoff, fail fast', () => {
    const d = classifyGeminiTtsFailure(
      Object.assign(
        new Error('400 INVALID_ARGUMENT: Unknown name "speechConfig" at generation_config'),
        { status: 400 }
      )
    );
    assert.deepEqual(d, { reason: 'bad_request', modelBackoffMs: 0, stopTryingModels: true });
  });

  it('400 invalid voice is also config, not quota', () => {
    const d = classifyGeminiTtsFailure(
      Object.assign(new Error('INVALID_ARGUMENT: voiceName not supported'), { status: 400 })
    );
    assert.equal(d.reason, 'bad_request');
    assert.equal(d.modelBackoffMs, 0);
  });

  it('429 quota backs the model off and still tries the sibling', () => {
    const d = classifyGeminiTtsFailure(
      Object.assign(new Error('429 RESOURCE_EXHAUSTED quota'), { status: 429 })
    );
    assert.equal(d.reason, 'quota_exhausted');
    assert.equal(d.modelBackoffMs, 30_000);
    assert.equal(d.stopTryingModels, false);
    const daily = classifyGeminiTtsFailure(
      new Error('429 RESOURCE_EXHAUSTED GenerateRequestsPerDay')
    );
    assert.equal(daily.modelBackoffMs, 20 * 60 * 1000);
    const retry = classifyGeminiTtsFailure(
      new Error('429 RESOURCE_EXHAUSTED "retryDelay": "17s"')
    );
    assert.equal(retry.modelBackoffMs, 17_000);
  });

  it('auth fails fast; model-unavailable backs off; timeout does not', () => {
    const auth = classifyGeminiTtsFailure(
      Object.assign(new Error('API_KEY_INVALID'), { status: 400 })
    );
    assert.equal(auth.reason, 'auth_invalid');
    assert.equal(auth.stopTryingModels, true);
    const gone = classifyGeminiTtsFailure(
      Object.assign(new Error('404 NOT_FOUND model'), { status: 404 })
    );
    assert.deepEqual(gone, {
      reason: 'model_unavailable',
      modelBackoffMs: 10 * 60 * 1000,
      stopTryingModels: false
    });
    const timeout = classifyGeminiTtsFailure(new Error('Gemini TTS timeout after 30s'));
    assert.equal(timeout.reason, 'timeout');
    assert.equal(timeout.modelBackoffMs, 0);
  });

  it('server applies backoff only from the decision, breaks on stopTryingModels', () => {
    const server = read('server.ts');
    assert.match(server, /classifyGeminiTtsFailure\(err\)/);
    assert.match(server, /if \(decision\.modelBackoffMs > 0\)/);
    assert.match(server, /if \(stopTryingModels\) break;/);
    assert.match(read('src/server/voiceProviderDiagnostics.ts'), /\| 'bad_request'/);
  });
});

describe('listening status preflight never blocks/dead-ends Play', () => {
  it('bound is 4s, shrunk only by a shorter load watchdog', () => {
    assert.equal(LISTENING_PREFLIGHT_BOUND_MS, 4000);
    assert.equal(listeningPreflightBoundMs(25_000), 4000);
    assert.equal(listeningPreflightBoundMs(1500), 1500);
    assert.equal(listeningPreflightBoundMs(undefined), 4000);
    assert.equal(listeningPreflightBoundMs(0), 4000);
  });

  it('hung preflight resolves not-completed at the bound', async () => {
    const started = Date.now();
    const outcome = await withListeningPreflightBound(
      () => new Promise(() => {}),
      30
    );
    assert.equal(outcome.completed, false);
    if (!outcome.completed) assert.equal(outcome.timedOut, true);
    assert.ok(Date.now() - started < 1000);
  });

  it('failed preflight resolves not-completed, never rejects', async () => {
    const outcome = await withListeningPreflightBound(async () => {
      throw new Error('chunk load failed');
    }, 1000);
    assert.equal(outcome.completed, false);
    if (!outcome.completed) assert.equal(outcome.timedOut, false);
  });

  it('completed preflight passes its value through', async () => {
    const outcome = await withListeningPreflightBound(async () => ({ ok: true }), 1000);
    assert.deepEqual(outcome, { completed: true, value: { ok: true } });
  });

  it('audioService bounds import+ensure and plays anyway; resume skips re-preflight', () => {
    const svc = read('src/services/audioService.ts');
    assert.match(svc, /withListeningPreflightBound\(async \(\) => \{\s*const auth = await import\('\.\/authService'\);/);
    assert.match(svc, /timed out; playing anyway/);
    assert.match(svc, /void this\.startAuthorizedAudioUrl\(pending\.url, pending\.options\)/);
    const client = read('src/services/listeningAudioClient.ts');
    assert.match(client, /withListeningPreflightBound/);
  });
});
