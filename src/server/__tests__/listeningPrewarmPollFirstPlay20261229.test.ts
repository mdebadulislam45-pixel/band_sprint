import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  ListeningAudioLibrary, orderPrewarmPlans,
} from '../listeningAudioLibrary.ts';
import { waitForListeningSectionReady } from '../../services/listeningAudioClient.ts';

/**
 * Audit 6.6: first Play synthesis-failed 3/3 Sets 16-18, studio 0/3,
 * Edge success134/fail22 rate_limited, Gemini quota backoff
 * everServed=false, ephemeral cache, prewarmBudget100. Root cause:
 * 7.5s server wait + 7s client fallback fired before any cold
 * 20-32 segment file could exist; boot prewarm was sequential,
 * stopped after 2 failures, never re-ran. Play must wait/poll for
 * the pre-generated file; background prewarm must run until ready.
 */
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bs-prewarm-poll-'));
// 3072 pad: >=4096 mastered minimum even for a 1-segment plan.
const stitch = async (turns: Array<{ buffer: Buffer }>) =>
  Buffer.concat(turns.map((t) => Buffer.concat([t.buffer, Buffer.alloc(3072, 9)])));
const plan = (setId: string, section = 1, segments = 2) => ({
  setId, setTitle: setId, section, title: `S${section}`, questionRange: '1-10',
  speakers: [], spokenChars: 100, estimatedSeconds: 60,
  planHash: `${setId}s${section}hash`.padEnd(12, '0'), audioUrl: `/x/${setId}/${section}`,
  segments: Array.from({ length: segments }, (_, i) => ({
    index: i, kind: 'dialogue', speaker: 'A', speakerId: 'speaker_04',
    gender: 'male', text: `line ${i} ${setId} ${section}`, pauseAfterMs: 380,
    deliveryProfile: 'listening_dialogue',
  })),
}) as any;
const ok = (speakerId: string) => ({
  buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural',
  actualVoiceId: `edge-neural:${speakerId}`,
});
const instantSleep = async () => {};

describe('audit 6.6 — prewarm priority + background loop', () => {
  it('Sets 16-18 Section 1 warm first, then all Section 1, then 2/3/4', () => {
    const plans = [
      plan('gt-test-1', 1, 10), plan('practice-16', 2, 10),
      plan('practice-17', 1, 30), plan('practice-16', 1, 20),
      plan('bc-practice-3', 1, 5), plan('practice-18', 1, 25),
    ];
    assert.deepEqual(
      orderPrewarmPlans(plans).map((p: any) => `${p.setId}:${p.section}`),
      ['practice-16:1', 'practice-18:1', 'practice-17:1',
       'bc-practice-3:1', 'gt-test-1:1', 'practice-16:2'],
    );
  });

  it('background prewarm retries with backoff until every section is ready', async () => {
    let calls = 0;
    const lib = new ListeningAudioLibrary(tmp(), async (_t, speakerId) => {
      calls += 1;
      return calls <= 5 ? null : ok(speakerId); // first pass fails whole
    }, stitch, [plan('practice-16', 1, 1)], {
      env: {}, log: () => {}, ffmpegVersion: null, sleep: instantSleep,
      providerHint: () => 'edge-neural',
    });
    lib.startBackgroundPrewarm(0);
    for (let i = 0; i < 200 && lib.backgroundPrewarmStatus().running; i++) {
      await new Promise((r) => setTimeout(r, 5));
    }
    const status = lib.backgroundPrewarmStatus();
    assert.equal(status.running, false, 'loop stops when library ready');
    assert.ok(status.passes >= 2, `retried after failure, passes=${status.passes}`);
    assert.equal(status.lastResult?.ready, 1);
    assert.ok(await lib.readAudio(plan('practice-16', 1, 1)), 'file ready for Play');
  });

  it('Edge-served prewarm is charged against the segment budget', async () => {
    const lib = new ListeningAudioLibrary(tmp(), async (_t, s) => ok(s),
      stitch, [plan('practice-16'), plan('practice-17')], {
        env: { LISTENING_AUDIO_PREWARM_BUDGET: '100' },
        log: () => {}, ffmpegVersion: null, sleep: instantSleep,
        providerHint: () => 'edge-neural',
      });
    const result = await lib.prewarm();
    assert.equal(result.ready, 2);
    assert.equal(result.budgetUsedToday, 4);
  });

  it('prewarm generates one section at a time (hard cap 1, anti-429)', async () => {
    let active = 0; let maxActive = 0;
    const lib = new ListeningAudioLibrary(tmp(), async (_t, s) => {
      active += 1; maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 30));
      active -= 1;
      return ok(s);
    }, stitch,
    [plan('a'), plan('b'), plan('c'), plan('d')], {
      env: {}, log: () => {}, ffmpegVersion: null, sleep: instantSleep,
      segmentConcurrency: 1, sectionConcurrency: 2,
      providerHint: () => 'edge-neural',
    });
    assert.equal((await lib.prewarm()).ready, 4);
    assert.equal(maxActive, 1, 'sectionConcurrency 2 is hard-capped to 1');
  });
});

describe('audit 6.6 — Play waits/polls for the file', () => {
  it('first Play success path: poll reports progress, then file auto-starts ready', async () => {
    // Slow-ish Edge segments: file does not exist at tap time.
    const lib = new ListeningAudioLibrary(tmp(), async (_t, s) => {
      await new Promise((r) => setTimeout(r, 40));
      return ok(s);
    }, stitch, [plan('practice-16', 1, 4)], {
      env: {}, log: () => {}, ffmpegVersion: null, sleep: instantSleep,
      providerHint: () => 'edge-neural',
    });
    const p = plan('practice-16', 1, 4);
    void lib.generate(p, 'ondemand'); // status route kick equivalent
    const progress: Array<[number, number]> = [];
    const outcome = await waitForListeningSectionReady('practice-16', 1, {
      timeoutMs: 5_000, pollMs: 10,
      onProgress: ({ cachedSegments, segmentCount }) =>
        progress.push([cachedSegments, segmentCount]),
    }, {
      fetchStatus: async () => lib.sectionStatus(p),
      triggerPrewarm: () => { void lib.generate(p, 'ondemand'); },
    });
    assert.equal(outcome, 'ready');
    assert.ok(progress.length >= 1, 'Preparing progress was reported');
    const audio = await lib.readAudio(p);
    assert.ok(audio && audio.buffer.length > 4096, 'mastered file plays, no fallback');
    assert.deepEqual(audio!.meta.providers, ['edge-neural']);
  });

  it('cached file: first poll ready, no waiting', async () => {
    let polls = 0;
    const outcome = await waitForListeningSectionReady('practice-16', 1, {}, {
      fetchStatus: async () => { polls += 1; return { ready: true, generating: false }; },
      sleep: instantSleep,
    });
    assert.equal(outcome, 'ready');
    assert.equal(polls, 1);
  });

  it('not generating re-triggers generation (resume), throttled', async () => {
    let triggers = 0; let polls = 0; let clock = 0;
    const outcome = await waitForListeningSectionReady('practice-16', 1, {
      timeoutMs: 60_000, pollMs: 2_000,
    }, {
      fetchStatus: async () => {
        polls += 1;
        return polls >= 8
          ? { ready: true, generating: false }
          : { ready: false, generating: false, cachedSegments: 3, segmentCount: 24 };
      },
      triggerPrewarm: () => { triggers += 1; },
      sleep: async (ms) => { clock += ms; },
      now: () => clock,
    });
    assert.equal(outcome, 'ready');
    assert.ok(triggers >= 1 && triggers <= 2, `throttled retrigger, got ${triggers}`);
  });

  it('generous bound then timeout; repeated status failure is unavailable; cancel wins', async () => {
    let clock = 0;
    const timeout = await waitForListeningSectionReady('x', 1, {
      timeoutMs: 10_000, pollMs: 2_000,
    }, {
      fetchStatus: async () => ({ ready: false, generating: true, cachedSegments: 1, segmentCount: 24 }),
      sleep: async (ms) => { clock += ms; }, now: () => clock,
    });
    assert.equal(timeout, 'timeout');

    const unavailable = await waitForListeningSectionReady('x', 1, {}, {
      fetchStatus: async () => null, sleep: instantSleep,
    });
    assert.equal(unavailable, 'unavailable');

    const cancelled = await waitForListeningSectionReady('x', 1, {
      isCancelled: () => true,
    }, { fetchStatus: async () => ({ ready: true }), sleep: instantSleep });
    assert.equal(cancelled, 'cancelled');
  });
});
