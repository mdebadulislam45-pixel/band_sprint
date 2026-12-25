import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY, ListeningAudioLibrary,
  budgetDayKey, detectFfmpegVersion, parsePrewarmBudget,
  planPrewarmBudget, resolveListeningCacheDir,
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
