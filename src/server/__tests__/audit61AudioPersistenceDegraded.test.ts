/**
 * Audit 6.1 AUDIO: persistent cache roots, degraded counted separately
 * from studio-ready in health/manifest/UI, and auto-upgrade that
 * actually replaces degraded audio (server + client offline pack).
 */
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  ListeningAudioLibrary, ensureWritableDir, resolveListeningCacheDir,
} from '../listeningAudioLibrary.ts';
import { PreviewClipCache } from '../previewAudioCache.ts';
import {
  offlineEntryNeedsUpgrade, waitForListeningSectionReady,
  DEGRADED_SECTION_CLIENT_TTL_MS,
} from '../../services/listeningAudioClient.ts';

const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const plan = (setId: string) => ({
  setId, setTitle: setId, section: 1, title: 'S1', questionRange: '1-10',
  speakers: [], spokenChars: 100, estimatedSeconds: 60,
  planHash: `${setId}hash`.padEnd(12, '0'), audioUrl: `/x/${setId}/1`,
  segments: [0, 1].map((i) => ({
    index: i, kind: 'dialogue', speaker: i ? 'B' : 'A',
    speakerId: i ? 'speaker_05' : 'speaker_04',
    gender: i ? 'female' : 'male', text: `line ${setId} ${i}`, pauseAfterMs: 380,
    deliveryProfile: 'listening_dialogue',
  })),
}) as any;
const stitch = async (turns: Array<{ buffer: Buffer }>) =>
  Buffer.concat(turns.map((t) => Buffer.concat([t.buffer, Buffer.alloc(3072, 9)])));
const noSleep = async () => {};
const degradedSynth = async (_t: string, speakerId: string, _g?: any, _d?: any, opts?: any) =>
  opts?.allowDegraded
    ? {
        buffer: Buffer.alloc(1024, 3), providerUsed: 'translate-tts-fallback',
        actualVoiceId: `translate:${speakerId}`,
      }
    : null; // clean chain down; degraded only on delayed rescue
const edgeSynth = async (_t: string, speakerId: string) => ({
  buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural',
  actualVoiceId: `edge:${speakerId}`,
});
const libOpts = (now: () => Date) => ({
  env: {}, log: () => {}, ffmpegVersion: null, sleep: noSleep, now,
});

describe('persistent cache roots (audit 6.1)', () => {
  it('listening dir honours every persistent root the server honours', () => {
    assert.deepEqual(
      resolveListeningCacheDir({ LISTENING_AUDIO_CACHE_DIR: '/var/data/ll', AUDIO_CACHE_DIR: '/x/a', DATA_DIR: '/d', RENDER_DISK_PATH: '/r' }, '/fb'),
      { dir: '/var/data/ll', source: 'LISTENING_AUDIO_CACHE_DIR' });
    assert.deepEqual(
      resolveListeningCacheDir({ AUDIO_CACHE_DIR: '/var/data/audio-cache' }, '/fb'),
      { dir: '/var/data/listening-library', source: 'AUDIO_CACHE_DIR' });
    assert.deepEqual(
      resolveListeningCacheDir({ DATA_DIR: '/var/data' }, '/fb'),
      { dir: '/var/data/listening-library', source: 'DATA_DIR' });
    // Regression: RENDER_DISK_PATH alone used to persist preview clips
    // but leave the listening library ephemeral.
    assert.deepEqual(
      resolveListeningCacheDir({ RENDER_DISK_PATH: '/var/data' }, '/fb'),
      { dir: '/var/data/listening-library', source: 'RENDER_DISK_PATH' });
    assert.deepEqual(
      resolveListeningCacheDir({ RENDER_DISK_PATH: '  ' }, '/fb'),
      { dir: '/fb', source: 'fallback' });
  });

  it('writability is probe-written, unwritable env dir falls back', () => {
    const dir = tmp('bs-writable-');
    assert.equal(ensureWritableDir(path.join(dir, 'sub')), true);
    const blocker = path.join(dir, 'file');
    fs.writeFileSync(blocker, 'x');
    assert.equal(ensureWritableDir(path.join(blocker, 'sub')), false);
    const fallback = tmp('bs-fallback-');
    const lib = new ListeningAudioLibrary(fallback, edgeSynth, stitch, [plan('w')],
      { env: { RENDER_DISK_PATH: blocker }, log: () => {}, ffmpegVersion: null });
    assert.equal(lib.cacheDir, fallback);
    assert.equal(lib.cacheDirSource, 'fallback');
  });

  it('cached section survives a restart on the same env dir', async () => {
    const root = tmp('bs-persist-');
    const env = { RENDER_DISK_PATH: root };
    const first = new ListeningAudioLibrary(tmp('bs-eph-'), edgeSynth, stitch,
      [plan('persist')], { env, log: () => {}, ffmpegVersion: null, sleep: noSleep });
    assert.equal(first.cacheDirSource, 'RENDER_DISK_PATH');
    await first.generate(plan('persist'), 'prewarm');
    let synthCalls = 0;
    const restarted = new ListeningAudioLibrary(tmp('bs-eph2-'),
      async (...a: any[]) => { synthCalls++; return (edgeSynth as any)(...a); },
      stitch, [plan('persist')],
      { env, log: () => {}, ffmpegVersion: null, sleep: noSleep });
    assert.ok(await restarted.readAudio(plan('persist')));
    assert.equal(synthCalls, 0, 'no re-synthesis after restart');
  });
});

describe('degraded separated from ready (audit 6.1)', () => {
  it('readiness, manifest and section status never count degraded as clean', async () => {
    let nowMs = new Date('2026-12-30T00:00:00Z').getTime();
    const lib = new ListeningAudioLibrary(tmp('bs-sep-'), degradedSynth, stitch,
      [plan('sep')], libOpts(() => new Date(nowMs)));
    assert.equal((await lib.prewarm()).ready, 0, 'first pass pending, not degraded');
    nowMs += 46_000;
    const prewarm = await lib.prewarm();
    assert.deepEqual(
      [prewarm.ready, prewarm.readyClean, prewarm.degraded], [1, 0, 1]);
    assert.deepEqual(await lib.readinessCounts(),
      { ready: 1, playable: 1, readyClean: 0, degraded: 1, total: 1, pending: 0 });
    const manifest = await lib.manifest();
    assert.deepEqual(
      [manifest.ready, manifest.readyClean, manifest.degraded], [1, 0, 1]);
    assert.equal(manifest.sections[0].status, 'ready');
    assert.equal(manifest.sections[0].degraded, true);
    assert.equal(manifest.sections[0].quality, 'degraded-fallback');
    const status = await lib.sectionStatus(plan('sep'));
    assert.deepEqual(
      [status.ready, status.readyClean, status.degraded, status.quality, status.upgradeDue],
      [true, false, true, 'degraded-fallback', false]);
  });

  it('preview snapshot counts degraded served from disk after restart', async () => {
    const dir = tmp('bs-preview61-');
    const entry = {
      buffer: Buffer.alloc(2048, 7), providerUsed: 'translate-tts-fallback',
      actualVoiceId: 'translate:speaker_04', fallbackStatus: 'degraded-translate-fallback',
      failureCategory: 'provider_unavailable', storedAt: Date.now(),
    } as any;
    await new PreviewClipCache(dir, 'v61').put('h61', entry);
    const restarted = new PreviewClipCache(dir, 'v61');
    assert.equal(restarted.snapshot().degradedEntries, 0, 'unknown until accessed');
    assert.ok(await restarted.get('h61'));
    assert.equal(restarted.snapshot().degradedEntries, 1, 'disk degraded now counted');
  });
});

describe('auto-upgrade (audit 6.1)', () => {
  it('stale degraded section upgrades on learner access, no prewarm loop needed', async () => {
    let now = new Date('2026-12-30T00:00:00Z');
    let mode: 'degraded' | 'edge' = 'degraded';
    const lib = new ListeningAudioLibrary(tmp('bs-access-up-'),
      async (...a: any[]) => (mode === 'edge' ? edgeSynth : degradedSynth)(...(a as any)),
      stitch, [plan('access')], libOpts(() => now));
    await lib.prewarm();
    now = new Date(now.getTime() + 46_000);
    await lib.prewarm();
    assert.equal((await lib.readinessCounts()).degraded, 1);
    now = new Date(now.getTime() + 31 * 60 * 1000);
    mode = 'edge';
    const status = await lib.sectionStatus(plan('access'));
    assert.equal(status.upgradeDue, true);
    // Background upgrade kicked by the status access itself.
    for (let i = 0; i < 50 && (await lib.readinessCounts()).degraded > 0; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const counts = await lib.readinessCounts();
    assert.deepEqual([counts.readyClean, counts.degraded], [1, 0]);
  });

  it('upgrade never reuses a cached degraded segment', async () => {
    const dir = tmp('bs-seg-up-');
    const p = plan('segup');
    const stale = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    // Existing stale degraded section file + meta.
    fs.writeFileSync(path.join(dir, `listening_segup_s1_${p.planHash}.mp3`), Buffer.alloc(8192, 3));
    fs.writeFileSync(path.join(dir, `listening_segup_s1_${p.planHash}.mp3.meta.json`), JSON.stringify({
      planHash: p.planHash, audioSha256: 'x', bytes: 8192,
      providers: ['translate-tts-fallback'], voices: ['translate:speaker_04'],
      generatedAt: stale, segmentCount: 2,
    }));
    // Leftover degraded segment cache from a failed earlier attempt.
    const segDir = path.join(dir, 'segments', p.planHash);
    fs.mkdirSync(segDir, { recursive: true });
    for (const seg of p.segments) {
      const key = crypto.createHash('sha256')
        .update(`${seg.speakerId}|${seg.gender}|${seg.deliveryProfile}|${seg.text}`)
        .digest('hex').slice(0, 16);
      fs.writeFileSync(path.join(segDir, `${seg.index}-${key}.mp3`), Buffer.alloc(1024, 3));
      fs.writeFileSync(path.join(segDir, `${seg.index}-${key}.json`), JSON.stringify({
        providerUsed: 'translate-tts-fallback', actualVoiceId: `translate:${seg.speakerId}`,
      }));
    }
    const lib = new ListeningAudioLibrary(dir, edgeSynth, stitch, [p],
      { env: {}, log: () => {}, ffmpegVersion: null, sleep: noSleep });
    const result = await lib.prewarm();
    assert.deepEqual([result.readyClean, result.degraded], [1, 0],
      'cached degraded segments must not short-circuit the upgrade');
  });

  it('still-degraded upgrade keeps the stale timestamp so it retries', async () => {
    let now = new Date('2026-12-30T00:00:00Z');
    const lib = new ListeningAudioLibrary(tmp('bs-still-'), degradedSynth, stitch,
      [plan('still')], libOpts(() => now));
    await lib.prewarm();
    now = new Date(now.getTime() + 46_000);
    await lib.prewarm();
    const generatedAt = (await lib.readyMeta(plan('still')))?.generatedAt;
    now = new Date(now.getTime() + 31 * 60 * 1000);
    const retry = await lib.prewarm();
    assert.deepEqual([retry.readyClean, retry.degraded], [0, 1]);
    assert.equal((await lib.readyMeta(plan('still')))?.generatedAt, generatedAt,
      'failed upgrade must not restart the 30min clock');
    assert.equal((await lib.sectionStatus(plan('still'))).upgradeDue, true);
  });
});

describe('client offline pack + UI quality (audit 6.1)', () => {
  it('offline entry upgrade decision: clean never churns, degraded refreshes', () => {
    const now = 10 * DEGRADED_SECTION_CLIENT_TTL_MS;
    assert.equal(offlineEntryNeedsUpgrade({ degraded: false, storedAt: 0 }, false, now), false);
    assert.equal(offlineEntryNeedsUpgrade({ degraded: true, storedAt: now }, false, now), true,
      'server upgraded -> re-download');
    assert.equal(offlineEntryNeedsUpgrade(null, false, now), true, 'legacy unlabelled + clean server');
    assert.equal(offlineEntryNeedsUpgrade({ degraded: true, storedAt: now }, true, now), false,
      'fresh degraded, server still degraded: keep');
    assert.equal(offlineEntryNeedsUpgrade(
      { degraded: true, storedAt: now - DEGRADED_SECTION_CLIENT_TTL_MS }, true, now), true,
      'stale degraded revalidates');
    assert.equal(offlineEntryNeedsUpgrade(null, null, now), false);
  });

  it('wait reports degraded quality separately from readiness', async () => {
    let reported: boolean | null = null;
    const outcome = await waitForListeningSectionReady('set-16', 1, {
      onReadyQuality: (d) => { reported = d; },
    }, {
      fetchStatus: async () => ({
        ready: true, readyClean: false, degraded: true,
        quality: 'degraded-fallback', providers: ['translate-tts-fallback'],
      }),
      sleep: async () => {},
    });
    assert.equal(outcome, 'ready');
    assert.equal(reported, true);
  });

  it('wiring: health, no-store degraded, SW refusal, UI labels', () => {
    const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');
    const server = read('server.ts');
    assert.match(server, /cachePersistent: listeningAudioLibrary\.cacheDirSource !== 'fallback'/);
    assert.match(server, /X-Listening-Degraded[\s\S]{0,400}Cache-Control', 'private, no-store'/);
    assert.match(read('vite.config.ts'), /cacheWillUpdate[\s\S]{0,200}x-listening-degraded/);
    assert.match(read('src/components/common/OfflineAudioSettingsPanel.tsx'),
      /downloadedClean.*studio-ready.*degraded fallback/s);
    for (const mode of ['ListeningPracticeMode', 'ListeningExamMockMode']) {
      assert.match(read(`src/components/listening/${mode}.tsx`),
        /onReadyQuality[\s\S]{0,300}degraded fallback audio/);
    }
    const client = read('src/services/listeningAudioClient.ts');
    assert.match(client, /navigator\.storage\?\.persist/);
    assert.match(client, /x-listening-degraded/);
    // render.yaml keeps the disk commented (free plan) but documents
    // every persistent root; enabling it stays an owner action.
    const render = read('render.yaml');
    assert.match(render, /# disk:/);
    assert.match(render, /RENDER_DISK_PATH/);
  });
});
