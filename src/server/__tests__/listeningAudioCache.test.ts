import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY, ListeningAudioLibrary,
  budgetDayKey, detectFfmpegVersion, parsePrewarmBudget,
  planPrewarmBudget, planPrewarmCharge, resolveListeningCacheDir,
} from '../listeningAudioLibrary.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bs-listening-cache-'));
const silent = () => {};
const synth = async (_t: string, speakerId: string) => ({
  buffer: Buffer.alloc(1024, 1), providerUsed: 'gemini-neural-tts',
  actualVoiceId: `gemini:${speakerId}`,
});
const stitch = async () => Buffer.alloc(8192, 2);
const plan = (setId: string, section: number, segments: number) => ({
  setId, setTitle: setId, section, title: `S${section}`, questionRange: '1-10',
  speakers: [], spokenChars: segments * 10, estimatedSeconds: 60,
  planHash: `${setId}${section}`.padEnd(8, '0'), audioUrl: `/x/${setId}/${section}`,
  segments: Array.from({ length: segments }, (_, i) => ({
    index: i, kind: 'dialogue', speaker: 'A', speakerId: 'speaker_04',
    gender: 'male', text: `line ${i}`, pauseAfterMs: 380,
    deliveryProfile: 'listening_dialogue',
  })),
}) as any;

describe('listening audio cache dir resolution', () => {
  it('env var wins over DATA_DIR and fallback; blank counts as unset', () => {
    assert.deepEqual(
      resolveListeningCacheDir(
        { LISTENING_AUDIO_CACHE_DIR: '/var/data/listening-library', DATA_DIR: '/var/data' },
        '/app/.audio_cache/listening-library'),
      { dir: '/var/data/listening-library', source: 'LISTENING_AUDIO_CACHE_DIR' });
    assert.deepEqual(
      resolveListeningCacheDir({ LISTENING_AUDIO_CACHE_DIR: '  ', DATA_DIR: '/var/data' }, '/fb'),
      { dir: '/var/data/listening-library', source: 'DATA_DIR' });
    assert.deepEqual(
      resolveListeningCacheDir({}, '/fb'), { dir: '/fb', source: 'fallback' });
    assert.deepEqual(
      resolveListeningCacheDir({ DATA_DIR: '' }, '/fb'), { dir: '/fb', source: 'fallback' });
  });

  it('library uses env cache dir, logs it + ffmpeg state at startup', () => {
    const envDir = path.join(tmp(), 'persistent');
    const logs: string[] = [];
    const lib = new ListeningAudioLibrary(tmp(), synth, stitch, [plan('a', 1, 2)], {
      env: { LISTENING_AUDIO_CACHE_DIR: envDir },
      log: (m) => logs.push(m), ffmpegVersion: 'ffmpeg version 7.1',
    });
    assert.equal(lib.cacheDir, envDir);
    assert.equal(lib.cacheDirSource, 'LISTENING_AUDIO_CACHE_DIR');
    assert.ok(fs.existsSync(envDir));
    assert.match(logs.join('\n'), /cacheDir=.*persistent source=LISTENING_AUDIO_CACHE_DIR/);
    assert.match(logs.join('\n'), /ffmpeg=available \(ffmpeg version 7\.1\)/);
    assert.match(logs.join('\n'), /prewarmBudget=100 segments\/day/);
  });

  it('missing ffmpeg is logged honestly as unmastered fallback', () => {
    const logs: string[] = [];
    new ListeningAudioLibrary(tmp(), synth, stitch, [plan('a', 1, 1)], {
      env: {}, log: (m) => logs.push(m), ffmpegVersion: null,
    });
    assert.match(logs.join('\n'), /ffmpeg=MISSING.*UNMASTERED/);
  });

  it('unwritable env cache dir falls back instead of crashing', () => {
    const blocker = path.join(tmp(), 'a-file');
    fs.writeFileSync(blocker, 'x');
    const fallback = tmp(); const logs: string[] = [];
    const lib = new ListeningAudioLibrary(fallback, synth, stitch, [plan('a', 1, 1)], {
      env: { LISTENING_AUDIO_CACHE_DIR: path.join(blocker, 'sub') },
      log: (m) => logs.push(m), ffmpegVersion: null,
    });
    assert.equal(lib.cacheDir, fallback);
    assert.match(logs.join('\n'), /WARNING.*not writable.*falling back/);
  });

  it('detectFfmpegVersion parses version line and nulls on failure', () => {
    assert.equal(
      detectFfmpegVersion(() => ({ status: 0, stdout: 'ffmpeg version 7.1.1\nbuilt with gcc' })),
      'ffmpeg version 7.1.1');
    assert.equal(detectFfmpegVersion(() => ({ status: 127, stderr: 'not found' })), null);
    assert.equal(detectFfmpegVersion(() => { throw new Error('ENOENT'); }), null);
    // Bundled-binary candidate is probed before PATH: a missing
    // system ffmpeg must not log MISSING when ffmpeg-static works.
    assert.equal(
      detectFfmpegVersion(
        (cmd) => cmd === '/bundled/ffmpeg'
          ? { status: 0, stdout: 'ffmpeg version 6.1 bundled' }
          : { status: 127, stderr: 'not found' },
        ['/bundled/ffmpeg', 'ffmpeg']),
      'ffmpeg version 6.1 bundled');
  });
});

describe('prewarm budget', () => {
  it('parses budget env: default, zero, unlimited, invalid', () => {
    assert.equal(parsePrewarmBudget(undefined), DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY);
    assert.equal(parsePrewarmBudget(''), DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY);
    assert.equal(parsePrewarmBudget('60'), 60);
    assert.equal(parsePrewarmBudget('60.9'), 60);
    assert.equal(parsePrewarmBudget('0'), 0);
    assert.equal(parsePrewarmBudget('unlimited'), Infinity);
    assert.equal(parsePrewarmBudget('-5'), DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY);
    assert.equal(parsePrewarmBudget('lots'), DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY);
  });

  it('budget decision charges whole sections or skips whole', () => {
    assert.deepEqual(planPrewarmBudget(90, 100, 10),
      { allowed: true, remainingBefore: 10, remainingAfter: 0 });
    assert.deepEqual(planPrewarmBudget(90, 100, 11),
      { allowed: false, remainingBefore: 10, remainingAfter: 10 });
    assert.equal(planPrewarmBudget(0, 0, 1).allowed, false);
    // Section larger than the whole budget: allowed once on a fresh day
    // (progress guarantee), never after anything else was charged.
    assert.deepEqual(planPrewarmBudget(0, 30, 32),
      { allowed: true, remainingBefore: 30, remainingAfter: 0 });
    assert.equal(planPrewarmBudget(1, 30, 32).allowed, false);
    assert.equal(planPrewarmBudget(9999, Infinity, 287).allowed, true);
    assert.equal(budgetDayKey(new Date('2026-12-25T23:59:00Z')), '2026-12-25');
  });

  it('prewarm skips sections beyond budget, cached sections are free, counter persists', async () => {
    const dir = tmp(); const logs: string[] = [];
    const plans = [plan('a', 1, 6), plan('a', 2, 6), plan('a', 3, 3)];
    const opts = {
      env: { LISTENING_AUDIO_PREWARM_BUDGET: '9' },
      log: (m: string) => logs.push(m), ffmpegVersion: 'ffmpeg version 7.1',
    };
    const lib = new ListeningAudioLibrary(dir, synth, stitch, plans, opts);
    const first = await lib.prewarm();
    // 6 charged (a1), a2 (6) exceeds remaining 3 -> skipped, a3 (3) fits.
    assert.deepEqual(
      { ready: first.ready, failed: first.failed, skipped: first.skipped, total: first.total },
      { ready: 2, failed: 0, skipped: 1, total: 3 });
    assert.equal(first.budgetUsedToday, 9);
    assert.equal(first.budgetRemainingToday, 0);
    assert.match(logs.join('\n'), /prewarm SKIP a section 2.*budget exhausted/);

    const manifest = await lib.manifest();
    assert.equal(manifest.ready, 2);
    assert.equal(manifest.pending, 1);
    assert.equal(manifest.sections.filter((s) => s.status === 'ready').length, 2);
    assert.equal(manifest.sections.filter((s) => s.status === 'pending-generation').length, 1);
    assert.equal(manifest.prewarmBudget.usedToday, 9);

    // New instance, same dir/day: persisted counter still blocks a2,
    // cached a1/a3 cost nothing.
    const restarted = new ListeningAudioLibrary(dir, synth, stitch, plans, opts);
    const second = await restarted.prewarm();
    assert.deepEqual(
      { ready: second.ready, skipped: second.skipped, used: second.budgetUsedToday },
      { ready: 2, skipped: 1, used: 9 });

    // Next UTC day: budget resets and the pending section warms.
    const tomorrow = new ListeningAudioLibrary(dir, synth, stitch, plans, {
      ...opts, now: () => new Date(Date.now() + 24 * 3600 * 1000),
    });
    const third = await tomorrow.prewarm();
    assert.deepEqual(
      { ready: third.ready, skipped: third.skipped, used: third.budgetUsedToday },
      { ready: 3, skipped: 0, used: 6 });
  });

  it('charge is progress-based: new clean segments + failure toll only (audit 6.9)', () => {
    // Clean publish of a fully-missing section charges its segments.
    assert.equal(planPrewarmCharge(
      { newlySynthesizedCleanSegments: 27, failedSegments: 0, missingSegments: 27 }), 27);
    // Failed pass with no progress: 1 toll, not the whole section
    // (the 97/100-used, 1/24-ready burn).
    assert.equal(planPrewarmCharge(
      { newlySynthesizedCleanSegments: 0, failedSegments: 27, missingSegments: 27 }), 1);
    // Partial progress charges the cached clean segments + toll.
    assert.equal(planPrewarmCharge(
      { newlySynthesizedCleanSegments: 20, failedSegments: 7, missingSegments: 27 }), 21);
    // Degraded publish (0 new clean) charges nothing scarce, leaving
    // budget for its clean upgrade; degraded is never readyClean.
    assert.equal(planPrewarmCharge(
      { newlySynthesizedCleanSegments: 0, failedSegments: 0, missingSegments: 27 }), 0);
    // Resume: only the missing remainder can ever charge.
    assert.equal(planPrewarmCharge(
      { newlySynthesizedCleanSegments: 2, failedSegments: 0, missingSegments: 2 }), 2);
  });

  it('failed prewarm pass charges the toll, resume charges only missing segments', async () => {
    let mode: 'partial' | 'ok' = 'partial';
    const flaky = async (text: string, speakerId: string) => {
      if (mode === 'partial' && (text === 'line 4' || text === 'line 5')) return null;
      return {
        buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural',
        actualVoiceId: `edge:${speakerId}`,
      };
    };
    const plans = [plan('a', 1, 6)];
    const lib = new ListeningAudioLibrary(tmp(), flaky as any, stitch, plans, {
      env: { LISTENING_AUDIO_PREWARM_BUDGET: '7' },
      log: silent, ffmpegVersion: null, sleep: async () => {},
      providerHint: () => 'edge-neural',
    });
    const first = await lib.prewarm();
    assert.equal(first.failed, 1);
    // 4 clean segments cached + 1 toll = 5, NOT the full 6 up front
    // and not 6 again on the retry.
    assert.equal(first.budgetUsedToday, 5);
    mode = 'ok';
    const second = await lib.prewarm();
    assert.equal(second.ready, 1);
    assert.equal(second.readyClean, 1);
    // Resume synthesized only the 2 missing segments: 5 + 2 = 7.
    assert.equal(second.budgetUsedToday, 7);
  });

  it('prewarm segment recovery skips the duplicate same-voice retry', async () => {
    const calls: string[] = [];
    const failing = async (_t: string, speakerId: string) => {
      calls.push(speakerId);
      return null;
    };
    const plans = [plan('a', 1, 1)];
    const lib = new ListeningAudioLibrary(tmp(), failing as any, stitch, plans, {
      env: {}, log: silent, ffmpegVersion: null, sleep: async () => {},
      providerHint: () => 'edge-neural',
    });
    await lib.prewarm();
    // Own voice + substitute speaker; no 300ms same-voice re-probe
    // inside a 429/cooldown window during background work.
    assert.deepEqual(calls, ['speaker_04', 'speaker_01']);
    calls.length = 0;
    await lib.generate(plans[0], 'ondemand');
    // A waiting learner keeps the plain transient retry.
    assert.deepEqual(calls, ['speaker_04', 'speaker_04', 'speaker_01']);
  });

  it('budget 0 disables prewarm synthesis but on-demand still generates', async () => {
    const plans = [plan('b', 1, 2)];
    const lib = new ListeningAudioLibrary(tmp(), synth, stitch, plans, {
      env: { LISTENING_AUDIO_PREWARM_BUDGET: '0' }, log: silent, ffmpegVersion: null,
    });
    const warmed = await lib.prewarm();
    assert.deepEqual({ ready: warmed.ready, skipped: warmed.skipped }, { ready: 0, skipped: 1 });
    assert.ok(await lib.readAudio(plans[0])); // learner pressing play is not capped
    assert.equal((await lib.manifest()).ready, 1);
  });
});
