import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, before, after } from 'node:test';
import type { Server } from 'node:http';
import express from 'express';
import {
  audioOutcomeMiddleware,
  audioReliabilitySnapshot,
  classifyAudioHttpOutcome,
  recordAudioOutcome,
  resetAudioReliabilityCountersForTest
} from '../reliabilityCounters.ts';
import { consumeQuota, refundQuota, resetQuotaCountersForTests } from '../quota.ts';
import {
  decideStudioProviderOrder,
  geminiBackoffPersistenceEnabled,
  parsePersistedGeminiBackoff,
  resetGeminiBackoffPersistenceForTest,
  syncGeminiBackoffPersistence
} from '../studioAudioFastPath.ts';
import { ListeningAudioLibrary, orderPrewarmPlans } from '../listeningAudioLibrary.ts';
import { createTtsRouter } from '../routes/ttsRoutes.ts';
import {
  BARNABY_CACHE_NAMESPACE,
  STUDIO_CACHE_NAMESPACE,
  buildStudioTtsCacheKey,
  providerVoiceParamsForPersona
} from '../studioVoiceIdentity.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bs-audit69-'));

describe('audit 6.9 — audio reliability counters cover every serving path', () => {
  it('classifies fallback-200 as error, revalidation/auth as skip, quota as error', () => {
    // Dialogue incomplete -> 200 JSON device-speech fallback: NOT success.
    assert.equal(classifyAudioHttpOutcome({ statusCode: 200, audioComplete: 'false' }), 'error');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 200, audioComplete: 'true' }), 'success');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 206 }), 'success');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 304 }), 'skip');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 416 }), 'skip');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 401 }), 'skip');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 400 }), 'skip');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 202 }), 'skip');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 429 }), 'error');
    assert.equal(classifyAudioHttpOutcome({ statusCode: 503 }), 'error');
  });

  it('middleware counts cache hits + Edge fast path with dimensions, skips /speakers', () => {
    resetAudioReliabilityCountersForTest();
    const run = (
      mw: ReturnType<typeof audioOutcomeMiddleware>,
      reqPath: string,
      statusCode: number,
      headers: Record<string, string>
    ) => {
      let finish: (() => void) | null = null;
      const res: any = {
        statusCode,
        on: (_e: string, cb: () => void) => { finish = cb; },
        getHeader: (n: string) => headers[n]
      };
      mw({ path: reqPath } as any, res, () => {});
      (finish as (() => void) | null)?.();
    };
    const tts = audioOutcomeMiddleware('tts', { skipPaths: ['/speakers'] });
    run(tts, '/', 200, { 'X-Audio-Provider': 'edge-neural', 'X-Cache-Status': 'HIT-MEMORY', 'X-Audio-Complete': 'true' });
    run(tts, '/dialogue', 200, { 'X-Cache-Status': 'HIT-DISK', 'X-Audio-Provider': 'gemini-neural-tts', 'X-Audio-Complete': 'true' });
    run(tts, '/dialogue', 200, { 'X-Audio-Complete': 'false' }); // device-speech fallback
    run(tts, '/', 401, {});
    run(tts, '/speakers', 200, {});
    const listening = audioOutcomeMiddleware('listeningAudio', { providerHeader: 'X-Listening-Providers' });
    run(listening, '/x/1.mp3', 206, { 'X-Listening-Providers': 'edge-neural,gemini-neural-tts' });
    run(listening, '/x/1.mp3', 304, { 'X-Listening-Providers': 'edge-neural' });

    const snap = audioReliabilitySnapshot();
    assert.equal(snap.tts.success, 2);
    assert.equal(snap.tts.error, 1);
    assert.equal(snap.tts.skipped, 1);
    assert.deepEqual(snap.tts.byProvider, { 'edge-neural': 1, 'gemini-neural-tts': 1 });
    assert.deepEqual(snap.tts.byCache, { 'hit-memory': 1, 'hit-disk': 1 });
    assert.equal(snap.listeningAudio.success, 1);
    assert.equal(snap.listeningAudio.skipped, 1); // 304 is not a serve
    assert.deepEqual(snap.listeningAudio.byProvider, { 'edge-neural': 1 });
    assert.deepEqual(snap.listeningAudio.byCache, { range: 1 });
  });

  it('live/avatar/generation buckets exist; unknown providers collapse to other', () => {
    resetAudioReliabilityCountersForTest();
    recordAudioOutcome('liveVoice', true, 'gemini-live');
    recordAudioOutcome('liveVoice', false);
    recordAudioOutcome('avatarTalk', true, 'd-id');
    recordAudioOutcome('listeningGeneration', true, 'edge-neural');
    recordAudioOutcome('tts', true, 'not-a-provider');
    const snap = audioReliabilitySnapshot();
    assert.equal(snap.liveVoice.successRate, 0.5);
    assert.deepEqual(snap.avatarTalk.byProvider, { 'd-id': 1 });
    assert.deepEqual(snap.listeningGeneration.byProvider, { 'edge-neural': 1 });
    assert.deepEqual(snap.tts.byProvider, { other: 1 });
  });
});

describe('audit 6.9 — cache hits do not burn TTS quota', () => {
  it('refundQuota returns units and never mints quota below zero', () => {
    resetQuotaCountersForTests();
    process.env.TTS_USER_DAILY_CAP = '2';
    try {
      const id = { ip: '203.0.113.9', userId: 'audit69-user' };
      assert.equal(consumeQuota('tts', id).allowed, true);
      assert.equal(consumeQuota('tts', id).allowed, true);
      assert.equal(consumeQuota('tts', id).allowed, false);
      refundQuota('tts', id, { units: 1 }); // the cache hit
      assert.equal(consumeQuota('tts', id).allowed, true);
      refundQuota('tts', id, { units: 99 }); // floor at zero
      assert.equal(consumeQuota('tts', id, { units: 2 }).allowed, true);
      assert.equal(consumeQuota('tts', id).allowed, false);
    } finally {
      delete process.env.TTS_USER_DAILY_CAP;
      resetQuotaCountersForTests();
    }
  });
});

describe('audit 6.9 — Gemini quota backoff survives restart', () => {
  it('persists, hydrates a fresh map, and decision goes Edge-primary immediately', () => {
    const file = path.join(tmp(), 'backoff.json');
    const now = Date.now();
    const models = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
    const live: Record<string, number> = {
      [models[0]]: now + 4 * 3600_000,
      [models[1]]: now + 2 * 3600_000
    };
    resetGeminiBackoffPersistenceForTest();
    assert.equal(syncGeminiBackoffPersistence(live, { file, now }).persisted, true);

    // Simulated restart: empty in-memory map, fresh sync state.
    resetGeminiBackoffPersistenceForTest();
    const afterRestart: Record<string, number> = {};
    const decision = decideStudioProviderOrder({
      models,
      backoffUntilByModel: afterRestart,
      geminiKeyConfigured: true,
      edgeCircuitOpen: false,
      now: now + 60_000,
      persistBackoff: { file }
    });
    assert.equal(decision.edgePrimary, true);
    assert.equal(decision.reason, 'gemini-backoff');
    assert.equal(afterRestart[models[0]], live[models[0]]);
  });

  it('parse drops expired, absurd-horizon and junk entries; persistence is prod/env gated', () => {
    const now = Date.now();
    const raw = JSON.stringify({
      backoffUntilByModel: {
        'gemini-ok': now + 3600_000,
        'gemini-expired': now - 1,
        'gemini-absurd': now + 365 * 24 * 3600_000,
        'bad model!': now + 3600_000,
        'gemini-junk': 'tomorrow'
      }
    });
    assert.deepEqual(parsePersistedGeminiBackoff(raw, now), { 'gemini-ok': now + 3600_000 });
    assert.deepEqual(parsePersistedGeminiBackoff('not json', now), {});
    assert.equal(geminiBackoffPersistenceEnabled({}), false);
    assert.equal(geminiBackoffPersistenceEnabled({ NODE_ENV: 'production' }), true);
    assert.equal(
      geminiBackoffPersistenceEnabled({ NODE_ENV: 'production', GEMINI_TTS_BACKOFF_PERSIST: '0' }),
      false
    );
    assert.equal(geminiBackoffPersistenceEnabled({ GEMINI_TTS_BACKOFF_PERSIST: '1' }), true);
  });
});

describe('audit 6.9 — listening cold-cache prewarm', () => {
  const plan = (setId: string, section: number, segments: number) => ({
    setId, setTitle: setId, section, title: `S${section}`, questionRange: '1-10',
    speakers: [], spokenChars: segments * 10, estimatedSeconds: 60,
    planHash: `${setId}${section}`.padEnd(8, '0'), audioUrl: `/x/${setId}/${section}`,
    segments: Array.from({ length: segments }, (_, i) => ({
      index: i, kind: 'dialogue', speaker: 'A', speakerId: 'speaker_04',
      gender: 'male', text: `line ${i}`, pauseAfterMs: 380,
      deliveryProfile: 'listening_dialogue'
    }))
  }) as any;

  it('orders breadth-first: Section 1 of every set before Section 2', () => {
    const plans = [plan('a', 1, 20), plan('a', 2, 20), plan('a', 3, 20), plan('b', 1, 10), plan('b', 2, 30)];
    assert.deepEqual(
      orderPrewarmPlans(plans).map((p: any) => `${p.setId}${p.section}`),
      ['b1', 'a1', 'a2', 'b2', 'a3']
    );
  });

  it('stops after consecutive failures, preserving budget, and counts generation errors', async () => {
    resetAudioReliabilityCountersForTest();
    const failingSynth = async () => null;
    const stitch = async () => Buffer.alloc(8192, 2);
    const plans = [plan('a', 1, 2), plan('b', 1, 2), plan('c', 1, 2), plan('d', 1, 2)];
    const lib = new ListeningAudioLibrary(tmp(), failingSynth as any, stitch, plans, {
      env: { LISTENING_AUDIO_PREWARM_BUDGET: 'unlimited' },
      log: () => {}, ffmpegVersion: null
    });
    const result = await lib.prewarm();
    assert.equal(result.failed, 2);
    assert.equal(result.stoppedEarly, true);
    assert.equal(result.skipped, 2);
    assert.equal(audioReliabilitySnapshot().listeningGeneration.error, 2);
  });
});

describe('audit 6.9 — Edge distinct identity (v31) verified', () => {
  it('cache key separates personas differing only in Edge voice/pitch; Barnaby namespace separate', () => {
    assert.equal(STUDIO_CACHE_NAMESPACE, 'v35_clean_voice_first');
    const base = {
      isBarnaby: false, masteringVersion: 'v26', providerTag: 'edge-neural',
      deliveryProfile: 'partner_conversation', contentVersion: 'v15',
      speakerId: 'speaker_01', gender: 'male' as const, geminiVoice: 'Orus',
      edgeVoice: 'en-GB-RyanNeural', signatureId: 'sig-a', accentCode: 'en-GB',
      pitchTag: '+0Hz', speed: 1, cleanText: 'Hello there.'
    };
    const a = buildStudioTtsCacheKey(base);
    assert.notEqual(a, buildStudioTtsCacheKey({ ...base, edgeVoice: 'en-GB-ThomasNeural' }));
    assert.notEqual(a, buildStudioTtsCacheKey({ ...base, pitchTag: '-12Hz' }));
    assert.notEqual(a, buildStudioTtsCacheKey({ ...base, isBarnaby: true }));
    assert.notEqual(STUDIO_CACHE_NAMESPACE, BARNABY_CACHE_NAMESPACE);
    const params = providerVoiceParamsForPersona({
      speakerId: 'speaker_01', gender: 'male', accentCode: 'en-GB',
      geminiVoice: 'Orus', edgeVoice: 'en-GB-RyanNeural', pitchTag: '-12Hz'
    });
    assert.equal(params.edge.voiceName, 'en-GB-RyanNeural');
    assert.equal(params.edge.pitch, '-12Hz');
    assert.equal(params.gemini.voiceName, 'Orus');
  });
});

describe('audit 6.9 — TTS router integration (fake synthesis)', () => {
  let server: Server;
  let base = '';
  const mastering = 'test-mastering';
  const memoryCache = new Map<string, any>();
  const artifact = (cacheStatus: string, providerUsed = 'edge-neural') => ({
    buffer: Buffer.alloc(2048, 3), mimeType: 'audio/mpeg', cacheHash: 'abcdef0123456789',
    character: { id: 'speaker_04', name: 'Test', gender: 'male', accent: 'British', edgeVoice: 'en-GB-RyanNeural' },
    providerUsed, actualVoiceId: 'en-GB-RyanNeural', fallbackStatus: 'edge-fallback',
    failureCategory: 'none', deliveryProfile: 'partner_conversation', cacheStatus,
    audioSha256: 'x'.repeat(64), estimatedDurationMs: 1000
  });

  before(async () => {
    resetAudioReliabilityCountersForTest();
    resetQuotaCountersForTests();
    process.env.TTS_USER_DAILY_CAP = '1';
    const app = express();
    app.use(express.json());
    app.use('/api/tts', createTtsRouter({
      enforceTtsGuard: () => true,
      getOrGenerateAudio: async (text: string) =>
        text.includes('FAIL') ? null : artifact('HIT-MEMORY'),
      getCharacterGeminiVoiceName: () => 'Charon',
      extractAuthUser: () => ({ user: { id: 'audit69-router-user' }, session: {} }) as any,
      checkRateLimit: () => true,
      ttsRateLimitMap: new Map(),
      ttsMaxDialogueTurns: 40,
      ttsMaxDialogueChars: 20000,
      studioMasteringVersion: mastering,
      audioMemoryCache: memoryCache,
      setAudioMemoryCache: (k: string, e: any) => memoryCache.set(k, e),
      deleteAudioMemoryCache: (k: string) => memoryCache.delete(k),
      cacheDir: tmp(),
      stitchDialogueMp3Segments: async () => Buffer.alloc(4096, 4),
      ieltsCharacters: {}
    } as any));
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    delete process.env.TTS_USER_DAILY_CAP;
    resetQuotaCountersForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('cache-hit single serves are counted (Edge + hit-memory) and quota-refunded', async () => {
    // User daily cap is 1: without the cache-hit refund the 2nd replay 429s.
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`${base}/api/tts`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'Hello partner.', speakerId: 'speaker_04' })
      });
      assert.equal(res.status, 200);
      await res.arrayBuffer();
    }
    const snap = audioReliabilitySnapshot();
    assert.equal(snap.tts.success, 2);
    assert.deepEqual(snap.tts.byProvider, { 'edge-neural': 2 });
    assert.deepEqual(snap.tts.byCache, { 'hit-memory': 2 });
  });

  it('dialogue memory-cache hit serves even with user quota exhausted', async () => {
    const dialogue = [{ speakerId: 'speaker_04', text: 'Cached line.' }];
    const compositeHash = crypto.createHash('sha256').update(
      `${mastering}_${STUDIO_CACHE_NAMESPACE}_${BARNABY_CACHE_NAMESPACE}` +
      `_dialogue_gender_distinct_v6_clean_first_v24_test1_auto_` + JSON.stringify(dialogue)
    ).digest('hex');
    memoryCache.set(compositeHash, {
      buffer: Buffer.alloc(4096, 5), mimeType: 'audio/mpeg',
      providerUsed: 'gemini-neural-tts', fallbackStatus: 'primary',
      actualVoiceId: 'speaker_04', vocalCalibrationVersion: mastering,
      storedAt: Date.now()
    });
    // Exhaust the user's daily TTS quota first.
    assert.equal(consumeQuota('tts', { userId: 'audit69-router-user' }).allowed, true);
    const res = await fetch(`${base}/api/tts/dialogue`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dialogue, testId: 'test1', contentVersion: 'v24' })
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-cache-status'), 'HIT-MEMORY');
    await res.arrayBuffer();
    const snap = audioReliabilitySnapshot();
    assert.equal(snap.tts.byProvider['gemini-neural-tts'], 1);
  });

  it('dialogue synthesis failure (200 fallback JSON) counts as error, not success', async () => {
    resetQuotaCountersForTests();
    const beforeSnap = audioReliabilitySnapshot().tts;
    const res = await fetch(`${base}/api/tts/dialogue`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        dialogue: [{ speakerId: 'speaker_04', text: 'FAIL this line.' }],
        testId: 'test2', contentVersion: 'v24'
      })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.fallback, true);
    const afterSnap = audioReliabilitySnapshot().tts;
    assert.equal(afterSnap.success, beforeSnap.success);
    assert.equal(afterSnap.error, beforeSnap.error + 1);
  });
});
