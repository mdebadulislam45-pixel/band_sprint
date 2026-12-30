import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  ListeningAudioLibrary, isDegradedSectionMeta, resolveAudioCacheDir,
  sectionNeedsUpgrade,
} from '../listeningAudioLibrary.ts';
import {
  PreviewClipCache, previewClipTtlMs, PREVIEW_DEGRADED_CLIP_CACHE_TTL_MS,
} from '../previewAudioCache.ts';

const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const plan = (setId: string, segments = 2) => ({
  setId, setTitle: setId, section: 1, title: 'S1', questionRange: '1-10',
  speakers: [], spokenChars: 100, estimatedSeconds: 60,
  planHash: `${setId}hash`.padEnd(12, '0'), audioUrl: `/x/${setId}/1`,
  segments: Array.from({ length: segments }, (_, i) => ({
    index: i, kind: 'dialogue', speaker: i ? 'B' : 'A',
    speakerId: i ? 'speaker_05' : 'speaker_04',
    gender: i ? 'female' : 'male', text: `line ${setId} ${i}`, pauseAfterMs: 380,
    deliveryProfile: 'listening_dialogue',
  })),
}) as any;
const stitch = async (turns: Array<{ buffer: Buffer }>) =>
  Buffer.concat(turns.map((t) => Buffer.concat([t.buffer, Buffer.alloc(3072, 9)])));
const noSleep = async () => {};

describe('resolveAudioCacheDir: general audio cache persistence', () => {
  it('precedence: explicit > listening sibling > DATA_DIR > RENDER_DISK_PATH > fallback', () => {
    assert.deepEqual(
      resolveAudioCacheDir({ AUDIO_CACHE_DIR: '/var/data/audio', DATA_DIR: '/var/data' }, '/app'),
      { dir: '/var/data/audio', source: 'AUDIO_CACHE_DIR' });
    assert.deepEqual(
      resolveAudioCacheDir({ LISTENING_AUDIO_CACHE_DIR: '/var/data/listening-library' }, '/app'),
      { dir: '/var/data/audio-cache', source: 'LISTENING_AUDIO_CACHE_DIR' });
    assert.deepEqual(
      resolveAudioCacheDir({ DATA_DIR: '/var/data' }, '/app'),
      { dir: '/var/data/audio-cache', source: 'DATA_DIR' });
    assert.deepEqual(
      resolveAudioCacheDir({ RENDER_DISK_PATH: '/var/data' }, '/app'),
      { dir: '/var/data/audio-cache', source: 'RENDER_DISK_PATH' });
    assert.deepEqual(
      resolveAudioCacheDir({ AUDIO_CACHE_DIR: '  ', DATA_DIR: '' }, '/app'),
      { dir: '/app/.audio_cache', source: 'fallback' });
  });
});

describe('listening degraded rescue: delayed, Edge rate-limited + Gemini quota', () => {
  it('first pass pending, delayed pass falls through to labelled formant rescue', async () => {
    let forcedCalls = 0; let rescueCalls = 0;
    let now = new Date('2026-12-30T00:00:00Z');
    const lib = new ListeningAudioLibrary(tmp('bs-rescue-'),
      async (_t, speakerId, _g, _d, opts) => {
        if (opts?.forceProvider === 'edge-neural') { forcedCalls++; return null; }
        rescueCalls++;
        return {
          buffer: Buffer.alloc(1024, 3), providerUsed: 'translate-tts-fallback',
          actualVoiceId: `translate-tts:en-GB:${speakerId}:pitch-shifted`,
        };
      },
      stitch, [plan('rescue')],
      { env: {}, log: () => {}, ffmpegVersion: null, sleep: noSleep,
        providerHint: () => 'edge-neural', now: () => now });
    // First-pass 429s: pending, never degraded-published.
    assert.equal(await lib.generate(plan('rescue'), 'prewarm'), null);
    assert.equal(rescueCalls, 0);
    now = new Date(now.getTime() + 46_000);
    const meta = await lib.generate(plan('rescue'), 'prewarm');
    assert.ok(meta, 'section completes instead of staying 0/20');
    assert.deepEqual(meta!.providers, ['translate-tts-fallback']);
    assert.equal(new Set(meta!.voices).size, 2, 'distinct formant voice per speaker');
    assert.ok(forcedCalls > 0 && rescueCalls === 2);
    assert.equal(isDegradedSectionMeta(meta), true);
    const readiness = await lib.readinessCounts();
    assert.deepEqual(readiness, { ready: 1, playable: 1, readyClean: 0, degraded: 1, total: 1, pending: 0 });
    // Play serves the cached degraded file, no re-synthesis.
    const before = forcedCalls + rescueCalls;
    assert.ok(await lib.readAudio(plan('rescue')));
    assert.equal(forcedCalls + rescueCalls, before);
  });

  it('mixed Edge+degraded section does not re-probe Edge for degraded segments', async () => {
    let edgeProbesForDegraded = 0;
    let now = new Date('2026-12-30T00:00:00Z');
    const lib = new ListeningAudioLibrary(tmp('bs-mixed-'),
      async (text, speakerId, _g, _d, opts) => {
        const isSecond = text.endsWith(' 1');
        if (opts?.forceProvider === 'edge-neural') {
          if (isSecond) { edgeProbesForDegraded++; return null; }
          return { buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural',
            actualVoiceId: `edge:${speakerId}` };
        }
        return { buffer: Buffer.alloc(1024, 3), providerUsed: 'translate-tts-fallback',
          actualVoiceId: `translate:${speakerId}` };
      },
      stitch, [plan('mixed')],
      { env: {}, log: () => {}, ffmpegVersion: null, sleep: noSleep,
        providerHint: () => 'edge-neural', segmentConcurrency: 1, now: () => now });
    assert.equal(await lib.generate(plan('mixed'), 'ondemand'), null,
      'first pass: clean segment cached, section pending');
    now = new Date(now.getTime() + 46_000);
    const meta = await lib.generate(plan('mixed'), 'ondemand');
    assert.ok(meta);
    assert.deepEqual(new Set(meta!.providers),
      new Set(['edge-neural', 'translate-tts-fallback']));
    // Recovery attempts for segment 1 per pass: own, retry,
    // substitute = 3 forced probes x 2 passes; convert-to-Edge
    // must add none for the degraded segment.
    assert.equal(edgeProbesForDegraded, 6);
  });

  it('prewarm upgrades a stale degraded section; failed upgrade keeps it ready', async () => {
    let mode: 'degraded' | 'edge' | 'down' = 'degraded';
    let now = new Date('2026-12-29T00:00:00Z');
    const lib = new ListeningAudioLibrary(tmp('bs-upgrade-'),
      async (_t, speakerId, _g, _d, opts) => {
        if (mode === 'down') return null;
        if (mode === 'degraded' && opts?.forceProvider === 'edge-neural') return null;
        return mode === 'edge'
          ? { buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural',
              actualVoiceId: `edge:${speakerId}` }
          : { buffer: Buffer.alloc(1024, 3), providerUsed: 'translate-tts-fallback',
              actualVoiceId: `translate:${speakerId}` };
      },
      stitch, [plan('upgrade')],
      { env: {}, log: () => {}, ffmpegVersion: null, sleep: noSleep,
        providerHint: () => 'edge-neural', now: () => now });
    const pending = await lib.prewarm();
    assert.deepEqual([pending.ready, pending.degraded], [0, 0],
      'first pass never publishes degraded');
    now = new Date(now.getTime() + 46_000);
    const first = await lib.prewarm();
    assert.deepEqual([first.ready, first.degraded], [1, 1]);
    // Fresh degraded: no upgrade churn.
    const fresh = await lib.prewarm();
    assert.deepEqual([fresh.ready, fresh.degraded], [1, 1]);
    // Stale + Edge recovered: upgraded, degraded cleared.
    now = new Date(now.getTime() + 31 * 60 * 1000);
    mode = 'edge';
    const upgraded = await lib.prewarm();
    assert.deepEqual([upgraded.ready, upgraded.degraded], [1, 0]);
    assert.equal(sectionNeedsUpgrade(
      { providers: ['edge-neural'], generatedAt: now.toISOString() } as any,
      now.getTime() + 99 * 60 * 60 * 1000), false);
  });
});

describe('PreviewClipCache: formant-degraded clips cached short-TTL', () => {
  const entry = (over: Record<string, unknown> = {}) => ({
    buffer: Buffer.alloc(2048, 7),
    providerUsed: 'translate-tts-fallback',
    actualVoiceId: 'translate-tts:en-GB:speaker_04:pitch-shifted',
    fallbackStatus: 'degraded-translate-fallback',
    failureCategory: 'provider_unavailable',
    storedAt: Date.now(),
    ...over,
  }) as any;

  it('serves degraded clip from disk labelled, expires on short TTL', async () => {
    const dir = tmp('bs-preview-degraded-');
    let now = Date.now();
    const cache = new PreviewClipCache(dir, 'v-test', { now: () => now });
    assert.equal(await cache.put('hash-degraded', entry({ storedAt: now })), true);
    const restarted = new PreviewClipCache(dir, 'v-test', { now: () => now });
    const hit = await restarted.get('hash-degraded');
    assert.equal(hit?.source, 'disk');
    assert.equal(hit?.entry.providerUsed, 'translate-tts-fallback');
    assert.equal(hit?.entry.fallbackStatus, 'degraded-translate-fallback');
    assert.equal(cache.snapshot().degradedEntries, 1);
    now += PREVIEW_DEGRADED_CLIP_CACHE_TTL_MS + 1;
    assert.equal(await restarted.get('hash-degraded'), null, 'degraded TTL expiry');
    assert.equal(previewClipTtlMs('edge-neural', 7 * 24 * 3600e3), 7 * 24 * 3600e3);
    // Primary still never enters the preview cache.
    assert.equal(await cache.put('hash-primary',
      entry({ providerUsed: 'gemini-neural-tts' })), false);
  });
});

describe('server wiring (audio reliability)', () => {
  const server = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  const routes = fs.readFileSync(
    path.join(process.cwd(), 'src/server/routes/ttsRoutes.ts'), 'utf8');
  it('persistent audio cache dir, truthful health, sample retry', () => {
    assert.match(server, /resolveAudioCacheDir\(process\.env, process\.cwd\(\)\)/);
    assert.match(server, /readiness: await listeningAudioLibrary\.readinessCounts\(\)/);
    assert.match(server, /audioCachePersistent/);
    assert.match(server, /voiceSamplePrewarm: \{ \.\.\.voiceSamplePrewarmStatus \}/);
    assert.match(server, /synthesisPriority: 'prewarm',\s*\n\s*previewClip: true/);
    assert.match(server, /X-Listening-Degraded/);
  });
  it('stream route serves real ranges', () => {
    assert.match(routes, /parseByteRangeHeader\(req\.headers\.range/);
    assert.match(routes, /status\(206\)/);
    assert.match(routes, /status\(416\)/);
  });
});
