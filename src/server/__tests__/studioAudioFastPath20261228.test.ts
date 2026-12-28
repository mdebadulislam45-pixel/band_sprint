import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  buildStudioPreflightStatus,
  clampConcurrency,
  decideStudioProviderOrder,
  geminiBackoffState,
  mapWithConcurrency,
} from '../studioAudioFastPath.ts';
import { ListeningAudioLibrary } from '../listeningAudioLibrary.ts';
import { buildListeningAudioPlans } from '../../listeningAudio/pipeline.ts';
import { MOCK_EXAM_SETS } from '../../data/mockExams.ts';
import { shouldToastVoiceFallback } from '../../services/ttsClient.ts';

const MODELS = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'] as const;
const NOW = Date.parse('2026-12-28T03:56:00Z');

describe('studio fast path: Edge-primary during Gemini backoff', () => {
  it('all models backed off -> Edge primary, skip Gemini, retryAfter = earliest expiry', () => {
    const d = decideStudioProviderOrder({
      models: MODELS,
      backoffUntilByModel: {
        [MODELS[0]]: NOW + 4 * 3600_000,
        [MODELS[1]]: NOW + 2 * 3600_000,
      },
      geminiKeyConfigured: true,
      edgeCircuitOpen: false,
      now: NOW,
    });
    assert.equal(d.edgePrimary, true);
    assert.equal(d.serving, 'edge');
    assert.equal(d.reason, 'gemini-backoff');
    assert.equal(d.geminiRetryAfterMs, 2 * 3600_000);
  });

  it('one model still available -> Gemini stays primary', () => {
    const d = decideStudioProviderOrder({
      models: MODELS,
      backoffUntilByModel: { [MODELS[0]]: NOW + 60_000 },
      geminiKeyConfigured: true,
      edgeCircuitOpen: false,
      now: NOW,
    });
    assert.equal(d.edgePrimary, false);
    assert.equal(d.serving, 'gemini');
  });

  it('no key -> Edge primary; Edge circuit open too -> unavailable, no false serving claim', () => {
    const noKey = decideStudioProviderOrder({
      models: MODELS, backoffUntilByModel: {}, geminiKeyConfigured: false,
      edgeCircuitOpen: false, now: NOW,
    });
    assert.equal(noKey.edgePrimary, true);
    assert.equal(noKey.reason, 'gemini-no-key');
    const both = decideStudioProviderOrder({
      models: MODELS,
      backoffUntilByModel: { [MODELS[0]]: NOW + 1000, [MODELS[1]]: NOW + 1000 },
      geminiKeyConfigured: true, edgeCircuitOpen: true, now: NOW,
    });
    assert.equal(both.serving, 'unavailable');
    assert.equal(both.edgePrimary, false);
  });

  it('forced provider is never reordered', () => {
    const d = decideStudioProviderOrder({
      models: MODELS,
      backoffUntilByModel: { [MODELS[0]]: NOW + 1000, [MODELS[1]]: NOW + 1000 },
      geminiKeyConfigured: true, edgeCircuitOpen: false,
      forceProvider: 'gemini-neural-tts', now: NOW,
    });
    assert.equal(d.edgePrimary, false);
  });

  it('preflight status reports serving provider + backoff expiry', () => {
    const st = buildStudioPreflightStatus({
      models: MODELS,
      backoffUntilByModel: { [MODELS[0]]: NOW + 3600_000, [MODELS[1]]: NOW + 3600_000 },
      geminiKeyConfigured: true, edgeCircuitBrokenUntil: 0, now: NOW,
    });
    assert.equal(st.serving, 'edge');
    assert.equal(st.edgePrimary, true);
    assert.equal(st.gemini.state, 'backoff');
    assert.equal(st.gemini.backoffUntil, new Date(NOW + 3600_000).toISOString());
    assert.equal(st.edge.state, 'available');
    const backoff = geminiBackoffState(MODELS, {}, NOW);
    assert.equal(backoff.allBackedOff, false);
    assert.equal(backoff.retryAfterMs, 0);
  });

  it('clampConcurrency bounds env knobs', () => {
    assert.equal(clampConcurrency(undefined, 4, 6), 4);
    assert.equal(clampConcurrency('1', 4, 6), 1);
    assert.equal(clampConcurrency('99', 4, 6), 6);
    assert.equal(clampConcurrency('junk', 4, 6), 4);
  });
});

describe('mapWithConcurrency', () => {
  it('preserves order, bounds parallelism, actually overlaps', async () => {
    let active = 0; let peak = 0;
    const out = await mapWithConcurrency([30, 5, 20, 5, 5, 5], 3, async (ms, i) => {
      active++; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, ms));
      active--;
      return i;
    });
    assert.deepEqual(out, [0, 1, 2, 3, 4, 5]);
    assert.equal(peak, 3);
  });

  it('stops starting new work after first failure', async () => {
    const started: number[] = [];
    await assert.rejects(
      mapWithConcurrency([0, 1, 2, 3, 4], 2, async (n) => {
        started.push(n);
        if (n === 0) throw new Error('boom');
        await new Promise((r) => setTimeout(r, 10));
        return n;
      }),
      /boom/,
    );
    assert.ok(!started.includes(4), `started=${started}`);
  });
});

describe('listening library fast generation', () => {
  const plan = () => buildListeningAudioPlans(MOCK_EXAM_SETS as any)[0];
  const stitch = async (turns: Array<{ buffer: Buffer }>) =>
    Buffer.concat(turns.map((t) => t.buffer));

  it('segments synthesize in parallel, not one-by-one', async () => {
    let active = 0; let peak = 0;
    const lib = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-fast-')),
      async (_t, speakerId) => {
        active++; peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 15));
        active--;
        return { buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural', actualVoiceId: `edge:${speakerId}` };
      },
      stitch,
      undefined,
      { log: () => {} },
    );
    const p = plan();
    const meta = await lib.generate(p);
    assert.ok(meta);
    assert.ok(peak > 1, `peak segment concurrency ${peak}`);
    assert.deepEqual(meta.providers, ['edge-neural']);
    // Cached read: no regeneration, served from memory/disk.
    const again = await lib.readAudio(p);
    assert.equal(again!.meta.audioSha256, meta.audioSha256);
    const status = await lib.sectionStatus(p);
    assert.equal(status.ready, true);
    assert.equal(status.generating, false);
  });

  it('provider hint forces Edge for every segment (no mixed section)', async () => {
    const forced: Array<string | undefined> = [];
    const lib = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-hint-')),
      async (_t, speakerId, _g, _d, opts) => {
        forced.push(opts?.forceProvider);
        return {
          buffer: Buffer.alloc(1024, 2),
          providerUsed: opts?.forceProvider === 'edge-neural' ? 'edge-neural' : 'gemini-neural-tts',
          actualVoiceId: `v:${speakerId}`,
        };
      },
      stitch,
      undefined,
      { log: () => {}, providerHint: () => 'edge-neural' },
    );
    const meta = await lib.generate(plan());
    assert.ok(meta);
    assert.ok(forced.length > 0 && forced.every((f) => f === 'edge-neural'));
    assert.deepEqual(meta.providers, ['edge-neural']);
  });

  it('mixed-provider section retries whole section on Edge instead of failing', async () => {
    let call = 0;
    const lib = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-mixed-')),
      async (_t, speakerId, _g, _d, opts) => {
        call++;
        // First attempt: Gemini dies mid-section -> mixed families.
        const providerUsed = opts?.forceProvider === 'edge-neural'
          ? 'edge-neural'
          : call % 2 === 0 ? 'edge-neural' : 'gemini-neural-tts';
        return { buffer: Buffer.alloc(1024, 3), providerUsed, actualVoiceId: `v:${speakerId}` };
      },
      stitch,
      undefined,
      { log: () => {} },
    );
    const meta = await lib.generate(plan());
    assert.ok(meta, 'mixed section must recover on Edge, not return null');
    assert.deepEqual(meta.providers, ['edge-neural']);
  });

  it('on-demand generation is not blocked behind a prewarm section', async () => {
    const plans = buildListeningAudioPlans(MOCK_EXAM_SETS as any);
    let releaseFirst: () => void = () => {};
    const gate = new Promise<void>((r) => { releaseFirst = r; });
    let firstSectionStarted = false;
    const lib = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-prio-')),
      async (text, speakerId) => {
        if (text.includes(plans[0].segments[0].text.slice(0, 24))) {
          firstSectionStarted = true;
          await gate; // prewarm section hangs
        }
        return { buffer: Buffer.alloc(1024, 4), providerUsed: 'edge-neural', actualVoiceId: `v:${speakerId}` };
      },
      stitch,
      plans,
      { log: () => {}, sectionConcurrency: 2 },
    );
    const prewarmRun = lib.generate(plans[0], 'prewarm');
    // Wait until prewarm is actually synthesizing, then Play another part.
    for (let i = 0; i < 100 && !firstSectionStarted; i++) {
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.ok(firstSectionStarted);
    const onDemand = await Promise.race([
      lib.generate(plans[1], 'ondemand'),
      new Promise<null>((r) => setTimeout(() => r(null), 2000)),
    ]);
    assert.ok(onDemand, 'on-demand section must complete while prewarm is stuck');
    releaseFirst();
    assert.ok(await prewarmRun);
  });
});

describe('no false unavailable toast while Edge studio serves', () => {
  it('Edge providers never toast; degraded does', () => {
    assert.equal(shouldToastVoiceFallback('edge-neural'), false);
    assert.equal(shouldToastVoiceFallback('edge-tts'), false);
    assert.equal(shouldToastVoiceFallback('gemini-neural-tts'), false);
    assert.equal(shouldToastVoiceFallback(undefined), false);
    assert.equal(shouldToastVoiceFallback('translate-tts-fallback'), true);
  });

  it('server wiring: edge-primary fast path, preflight + section prewarm routes', () => {
    const server = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    assert.match(server, /providerDecision\.edgePrimary/);
    assert.match(server, /\/api\/listening-audio\/status/);
    assert.match(server, /\/api\/listening-audio\/:setId\/:section\/status/);
    assert.match(server, /\/api\/listening-audio\/:setId\/:section\/prewarm/);
    assert.match(server, /providerHint:/);
    assert.match(server, /EDGE_TTS_CONCURRENCY/);
    const practice = fs.readFileSync(
      path.join(process.cwd(), 'src/components/listening/ListeningPracticeMode.tsx'), 'utf8');
    assert.match(practice, /prewarmListeningSection\(activeSet\.id, activePart\)/);
    // Play Line caption moves on audible start, overrides frozen clock.
    assert.match(practice, /setPlayLineCaption\(\{ index, line \}\)/);
    assert.match(practice, /playLineCaption\?\.line \|\|/);
  });
});
