import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  AudioPrewarmYieldError,
  AudioQueueFullError,
  EdgeVoiceCircuitRegistry,
  PriorityAudioScheduler,
} from '../audioScheduling.ts';
import {
  PreviewClipCache,
  isPreviewClipRequest,
} from '../previewAudioCache.ts';
import { ListeningAudioLibrary } from '../listeningAudioLibrary.ts';
import { createConcurrencyLimiter } from '../quota.ts';

/**
 * Audit 6.4 (2026-12-29): 21 studio previews 0, partners 0/9,
 * listening first Play 0/3; Gemini quota backoff everServed=false,
 * Edge success132/failure47 (13 rate_limited, 32 circuit_open, Libby
 * unsupported), background listening prewarm running and starving
 * interactive TTS. Root causes proven here: the old Edge queue's
 * reserved slot eroded on slot transfer, queues were unbounded,
 * 429 retries slept inside the slot, unsupported Libby was re-probed
 * after a 10-minute cooldown, circuit-open skips were recorded as
 * provider failures, and preview clips were memory-only short-TTL
 * in a cache prewarm flooded.
 */
const tick = () => new Promise((r) => setTimeout(r, 5));
function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

describe('PriorityAudioScheduler: reserved capacity + pause', () => {
  it('prewarm never occupies the reserved slot, at arrival or promotion', async () => {
    const sched = new PriorityAudioScheduler({ concurrency: 3 });
    const gates = [deferred(), deferred(), deferred()];
    const started: string[] = [];
    const run = (name: string, priority: 'ondemand' | 'prewarm', gate: number) =>
      sched.run(async () => { started.push(name); await gates[gate].promise; }, { priority });

    const p1 = run('prewarm-1', 'prewarm', 0);
    const p2 = run('prewarm-2', 'prewarm', 1);
    const p3 = run('prewarm-3', 'prewarm', 2);
    await tick();
    // Reserve: only 2 of 3 streams may be prewarm.
    assert.deepEqual(started, ['prewarm-1', 'prewarm-2']);
    assert.equal(sched.snapshot().queued.prewarm, 1);

    // Interactive preview takes the reserved slot immediately.
    const previewGate = deferred();
    const preview = sched.run(async () => {
      started.push('preview');
      await previewGate.promise;
    }, { priority: 'ondemand' });
    await tick();
    assert.deepEqual(started, ['prewarm-1', 'prewarm-2', 'preview']);

    // Reserve erosion regression: when the preview finishes, queued
    // prewarm must NOT be promoted into the reserved slot while two
    // prewarm streams are still active.
    previewGate.resolve();
    await preview;
    await tick();
    assert.ok(!started.includes('prewarm-3'), `started=${started}`);
    assert.equal(sched.snapshot().active.prewarm, 2);

    gates[0].resolve();
    await p1;
    await tick();
    assert.ok(started.includes('prewarm-3'), 'prewarm resumes once a prewarm slot frees');
    gates[1].resolve();
    gates[2].resolve();
    await Promise.all([p2, p3]);
  });

  it('prewarm admission pauses while interactive work is active or queued', async () => {
    const sched = new PriorityAudioScheduler({ concurrency: 3 });
    const partnerGate = deferred();
    const started: string[] = [];
    const partner = sched.run(async () => {
      started.push('partner');
      await partnerGate.promise;
    }, { priority: 'ondemand' });
    const prewarm = sched.run(async () => { started.push('prewarm'); }, { priority: 'prewarm' });
    await tick();
    assert.deepEqual(started, ['partner'], 'no new prewarm starts during interactive work');
    partnerGate.resolve();
    await Promise.all([partner, prewarm]);
    assert.deepEqual(started, ['partner', 'prewarm']);
  });

  it('interactive work jumps queued prewarm when a stream frees', async () => {
    const sched = new PriorityAudioScheduler({ concurrency: 1, reservedForOndemand: 0 });
    const gate = deferred();
    const started: string[] = [];
    const first = sched.run(async () => { started.push('prewarm-1'); await gate.promise; },
      { priority: 'prewarm' });
    const queuedPrewarm = sched.run(async () => { started.push('prewarm-2'); },
      { priority: 'prewarm' });
    const barnaby = sched.run(async () => { started.push('barnaby'); },
      { priority: 'ondemand' });
    await tick();
    gate.resolve();
    await Promise.all([first, queuedPrewarm, barnaby]);
    assert.deepEqual(started, ['prewarm-1', 'barnaby', 'prewarm-2']);
  });

  it('queues are bounded: excess work fails fast, never piles up', async () => {
    const sched = new PriorityAudioScheduler({
      concurrency: 1, reservedForOndemand: 0,
      maxQueuedPrewarm: 2, maxQueuedOndemand: 1,
    });
    const gate = deferred();
    const first = sched.run(async () => { await gate.promise; }, { priority: 'prewarm' });
    const q1 = sched.run(async () => {}, { priority: 'prewarm' });
    const q2 = sched.run(async () => {}, { priority: 'prewarm' });
    await assert.rejects(
      sched.run(async () => {}, { priority: 'prewarm' }),
      (err: unknown) => err instanceof AudioQueueFullError,
    );
    const interactive = sched.run(async () => {}, { priority: 'ondemand' });
    await assert.rejects(
      sched.run(async () => {}, { priority: 'ondemand' }),
      (err: unknown) => err instanceof AudioQueueFullError,
    );
    gate.resolve();
    await Promise.all([first, q1, q2, interactive]);
  });

  it('keyed dedupe shares one task; interactive joiner promotes queued prewarm', async () => {
    const sched = new PriorityAudioScheduler({ concurrency: 1, reservedForOndemand: 0 });
    const gate = deferred();
    let syntheses = 0;
    const blocker = sched.run(async () => { await gate.promise; }, { priority: 'prewarm' });
    const prewarmJoin = sched.run(async () => { syntheses += 1; return 'audio'; },
      { priority: 'prewarm', key: 'hash1:edge:en-GB-SoniaNeural:abc' });
    const interactiveJoin = sched.run(async () => { syntheses += 1; return 'other'; },
      { priority: 'ondemand', key: 'hash1:edge:en-GB-SoniaNeural:abc' });
    const queuedPrewarm = sched.run(async () => 'later', { priority: 'prewarm' });
    await tick();
    assert.equal(sched.snapshot().queued.ondemand, 1, 'promoted to interactive');
    gate.resolve();
    assert.equal(await prewarmJoin, 'audio');
    assert.equal(await interactiveJoin, 'audio');
    assert.equal(syntheses, 1, 'identical synthesis ran once');
    await Promise.all([blocker, queuedPrewarm]);
  });
});

describe('PriorityAudioScheduler: 429 yield', () => {
  it('rate limit pauses prewarm with backoff; interactive keeps serving', async () => {
    const sched = new PriorityAudioScheduler({
      concurrency: 3,
      prewarmRateLimitBackoffMs: [60, 120],
    });
    const gate = deferred();
    const running = sched.run(async () => { await gate.promise; }, { priority: 'prewarm' });
    const running2 = sched.run(async () => { await gate.promise; }, { priority: 'prewarm' });
    const queued = sched.run(async () => 'queued', { priority: 'prewarm' });
    const queuedAssertion = assert.rejects(
      queued, (err: unknown) => err instanceof AudioPrewarmYieldError);
    await tick();

    const pauseMs = sched.noteRateLimited();
    assert.equal(pauseMs, 60);
    await queuedAssertion;

    // New prewarm fails fast during the pause (no queue pile-up)...
    await assert.rejects(
      sched.run(async () => {}, { priority: 'prewarm' }),
      (err: unknown) => err instanceof AudioPrewarmYieldError,
    );
    // ...while interactive preview work is admitted immediately.
    assert.equal(await sched.run(async () => 'preview-ok', { priority: 'ondemand' }),
      'preview-ok');

    // After the pause, prewarm admission resumes.
    gate.resolve();
    await Promise.all([running, running2]);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(await sched.run(async () => 'prewarm-ok', { priority: 'prewarm' }),
      'prewarm-ok');
  });

  it('repeated 429s escalate the prewarm pause; prewarm success resets it', async () => {
    const sched = new PriorityAudioScheduler({
      concurrency: 2, prewarmRateLimitBackoffMs: [10, 20, 40],
    });
    assert.equal(sched.noteRateLimited(), 10);
    assert.equal(sched.noteRateLimited(), 20);
    sched.notePrewarmSuccess();
    assert.equal(sched.noteRateLimited(), 10);
  });
});

describe('EdgeVoiceCircuitRegistry: per-voice circuits', () => {
  it('en-GB-LibbyNeural is seeded unsupported and never re-probed', () => {
    const registry = new EdgeVoiceCircuitRegistry();
    assert.equal(registry.isUnsupported('en-GB-LibbyNeural'), true);
    assert.equal(registry.circuitOpen('en-GB-LibbyNeural'), true);
    assert.equal(registry.circuitOpen('en-GB-SoniaNeural'), false);
    assert.deepEqual(registry.snapshot().unsupportedVoices, ['en-GB-LibbyNeural']);
  });

  it('rate limit / timeout cool down only that voice', () => {
    let now = 1_000_000;
    const registry = new EdgeVoiceCircuitRegistry({ now: () => now });
    registry.markRateLimited('en-GB-SoniaNeural', 45_000);
    assert.equal(registry.circuitOpen('en-GB-SoniaNeural'), true);
    assert.equal(registry.circuitOpen('en-AU-NatashaNeural'), false);
    now += 46_000;
    assert.equal(registry.circuitOpen('en-GB-SoniaNeural'), false);
    registry.markTimeout('en-GB-RyanNeural', 90_000);
    assert.equal(registry.circuitOpen('en-GB-RyanNeural'), true);
    assert.equal(registry.isUnsupported('en-GB-RyanNeural'), false);
  });

  it('repeated voice-specific failures mark unsupported permanently + persist', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-edge-circuit-'));
    const file = path.join(dir, 'unsupported.json');
    const registry = new EdgeVoiceCircuitRegistry({ persistFile: file });
    const first = registry.recordVoiceSpecificFailure('en-NZ-MollyNeural',
      { cooldownMs: 600_000 });
    assert.equal(first.unsupported, false, 'one glitch does not ban a voice');
    assert.equal(registry.circuitOpen('en-NZ-MollyNeural'), true);
    const second = registry.recordVoiceSpecificFailure('en-NZ-MollyNeural',
      { cooldownMs: 600_000 });
    assert.equal(second.unsupported, true);
    // A fresh process (new registry) still never probes it.
    const restarted = new EdgeVoiceCircuitRegistry({ persistFile: file });
    assert.equal(restarted.isUnsupported('en-NZ-MollyNeural'), true);
    assert.equal(restarted.isUnsupported('en-GB-LibbyNeural'), true);
  });

  it('success clears strikes; network-wide failure opens only a brief global circuit', () => {
    let now = 5_000_000;
    const registry = new EdgeVoiceCircuitRegistry({ now: () => now });
    registry.recordVoiceSpecificFailure('en-US-JennyNeural', { cooldownMs: 1000 });
    registry.markSuccess('en-US-JennyNeural');
    const again = registry.recordVoiceSpecificFailure('en-US-JennyNeural',
      { cooldownMs: 1000 });
    assert.equal(again.unsupported, false);
    registry.markNetworkWide(30_000);
    assert.equal(registry.globalCircuitOpen(), true);
    assert.equal(registry.circuitOpen('en-AU-WilliamNeural'), true);
    now += 31_000;
    assert.equal(registry.globalCircuitOpen(), false);
  });
});

describe('PreviewClipCache: preview clips as cached files', () => {
  const entry = (over: Partial<Parameters<PreviewClipCache['put']>[1]> = {}) => ({
    buffer: Buffer.alloc(2048, 7),
    providerUsed: 'edge-neural',
    actualVoiceId: 'en-GB-SoniaNeural:pitch0Hz:rate0%',
    fallbackStatus: 'edge-fallback',
    failureCategory: 'provider_unavailable',
    storedAt: Date.now(),
    ...over,
  });

  it('serves from memory, then from disk in a fresh process, labels intact', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-preview-cache-'));
    const cache = new PreviewClipCache(dir, 'v-test');
    assert.equal(await cache.put('hash-preview-1', entry()), true);
    const memoryHit = await cache.get('hash-preview-1');
    assert.equal(memoryHit?.source, 'memory');
    assert.equal(memoryHit?.entry.providerUsed, 'edge-neural');
    assert.equal(memoryHit?.entry.fallbackStatus, 'edge-fallback');

    const restarted = new PreviewClipCache(dir, 'v-test');
    const diskHit = await restarted.get('hash-preview-1');
    assert.equal(diskHit?.source, 'disk', 'preview clip is a cached file');
    assert.equal(diskHit?.entry.buffer.length, 2048);
    assert.equal(diskHit?.entry.actualVoiceId, 'en-GB-SoniaNeural:pitch0Hz:rate0%');
    assert.ok(fs.existsSync(path.join(dir, 'hash-preview-1.mp3')));
  });

  it('caches labelled degraded audio short-TTL, never primary; expired/stale dropped', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-preview-cache-'));
    let now = Date.now();
    const cache = new PreviewClipCache(dir, 'v-test', { ttlMs: 1000, now: () => now });
    // Formant-degraded clips cache as labelled files (audio
    // reliability 2026-12-29) so Play Sample is a file hit during
    // an Edge rate-limit; detail in audioReliability20261229.test.ts.
    assert.equal(await cache.put('hash-degraded',
      entry({ providerUsed: 'translate-tts-fallback',
        fallbackStatus: 'degraded-translate-fallback', storedAt: now })), true);
    assert.equal((await cache.get('hash-degraded'))?.entry.providerUsed,
      'translate-tts-fallback');
    assert.equal(await cache.put('hash-primary',
      entry({ providerUsed: 'gemini-neural-tts' })), false);

    await cache.put('hash-expiring', entry({ storedAt: now }));
    now += 2000;
    assert.equal(await cache.get('hash-expiring'), null, 'TTL expiry');

    await cache.put('hash-stale', entry({ storedAt: now }));
    const newMastering = new PreviewClipCache(dir, 'v-next', { now: () => now });
    assert.equal(await newMastering.get('hash-stale'), null, 'mastering bump invalidates');
  });

  it('isPreviewClipRequest: preview/partner/Barnaby yes, listening segments no', () => {
    assert.equal(isPreviewClipRequest({ previewClipHint: true, textLength: 80 }), true);
    assert.equal(isPreviewClipRequest({ isBarnaby: true, textLength: 200 }), true);
    assert.equal(isPreviewClipRequest(
      { deliveryProfile: 'partner_conversation', textLength: 120 }), true);
    assert.equal(isPreviewClipRequest(
      { previewClipHint: true, deliveryProfile: 'listening_dialogue', textLength: 80 }),
    false);
    assert.equal(isPreviewClipRequest({ previewClipHint: true, textLength: 5000 }), false);
    assert.equal(isPreviewClipRequest({ textLength: 80 }), false);
  });
});

describe('listening library: reserved on-demand section slot', () => {
  const plan = (setId: string) => ({
    setId, setTitle: setId, section: 1, title: 'S1', questionRange: '1-10',
    speakers: [], spokenChars: 100, estimatedSeconds: 60,
    planHash: `${setId}hash`.padEnd(12, '0'), audioUrl: `/x/${setId}/1`,
    segments: [{
      index: 0, kind: 'dialogue', speaker: 'A', speakerId: 'speaker_04',
      gender: 'male', text: `line ${setId}`, pauseAfterMs: 380,
      deliveryProfile: 'listening_dialogue',
    }],
  }) as any;
  const stitch = async (turns: Array<{ buffer: Buffer }>) =>
    Buffer.concat(turns.map((t) => Buffer.concat([t.buffer, Buffer.alloc(3072, 9)])));

  it('Play is admitted into the reserved slot while the prewarm section is stuck', async () => {
    const gate = deferred();
    const stitchPriorities: Array<string | undefined> = [];
    const lib = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-section-reserve-')),
      async (text, speakerId, _g, _d, opts) => {
        if (opts?.priority === 'prewarm') await gate.promise;
        return {
          buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural',
          actualVoiceId: `edge:${speakerId}`,
        };
      },
      async (turns, priority) => { stitchPriorities.push(priority); return stitch(turns); },
      [plan('a'), plan('b'), plan('c')],
      {
        env: {}, log: () => {}, ffmpegVersion: null,
        sectionConcurrency: 1, segmentConcurrency: 1,
        providerHint: () => 'edge-neural',
      },
    );
    const prewarmA = lib.generate(plan('a'), 'prewarm');
    const prewarmB = lib.generate(plan('b'), 'prewarm');
    await tick();
    assert.deepEqual(lib.sectionSlotSnapshot().active, { ondemand: 0, prewarm: 1 });
    assert.equal(lib.sectionSlotSnapshot().queued.prewarm, 1, 'second prewarm section queues (cap 1)');

    const played = await Promise.race([
      lib.generate(plan('c'), 'ondemand'),
      new Promise<null>((r) => setTimeout(() => r(null), 2000)),
    ]);
    assert.ok(played, 'on-demand Play section must not queue behind prewarm sections');
    assert.ok(stitchPriorities.includes('ondemand'));
    gate.resolve();
    assert.ok(await prewarmA);
    assert.ok(await prewarmB);
  });
});

describe('ffmpeg limiter: interactive encodes preempt prewarm', () => {
  it('reserves a slot and jumps queued prewarm encodes', async () => {
    const limiter = createConcurrencyLimiter(2, 8);
    const gate = deferred();
    const started: string[] = [];
    const encode = (name: string, priority: 'ondemand' | 'prewarm', wait = false) =>
      limiter.run(async () => {
        started.push(name);
        if (wait) await gate.promise;
        return name;
      }, { priority });
    const p1 = encode('prewarm-1', 'prewarm', true);
    const p2 = encode('prewarm-2', 'prewarm');
    const preview = encode('preview', 'ondemand');
    await tick();
    assert.deepEqual(started, ['prewarm-1', 'preview'],
      'prewarm holds at most one of two encode slots');
    gate.resolve();
    await Promise.all([p1, p2, preview]);
    assert.deepEqual(started, ['prewarm-1', 'preview', 'prewarm-2']);
  });
});

describe('server wiring (audit 6.4)', () => {
  const server = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  it('interactive synthesis uses the priority schedulers + voice registry', () => {
    assert.match(server, /new PriorityAudioScheduler\(/);
    assert.match(server, /edgeAudioScheduler\.run\(runAttempt/);
    assert.match(server, /geminiAudioScheduler\.run\(task/);
    assert.match(server, /edgeAudioScheduler\.noteRateLimited\(\)/);
    assert.match(server, /geminiAudioScheduler\.noteRateLimited\(\)/);
    assert.match(server, /new EdgeVoiceCircuitRegistry\(/);
    assert.match(server, /edgeVoiceCircuits\.markRateLimited\(voiceName\)/);
    assert.doesNotMatch(server, /recordVoiceProviderOutcome\('edge-neural', false, 'circuit_open'/);
    assert.doesNotMatch(server, /edgeWaiters/);
  });
  it('preview clips are file-cached; prewarm does not flood shared memory cache', () => {
    assert.match(server, /new PreviewClipCache\(/);
    assert.match(server, /previewClipCache\.get\(hash\)/);
    assert.match(server, /previewClipCache\.put\(hash/);
    assert.match(server, /synthesisPriority !== 'prewarm'/);
    assert.match(server, /Only Gemini-primary audio enters the canonical disk cache/);
  });
  it('health exposes scheduling truth', () => {
    assert.match(server, /audioScheduling: \{/);
    assert.match(server, /sectionSlots: listeningAudioLibrary\.sectionSlotSnapshot\(\)/);
  });
});
