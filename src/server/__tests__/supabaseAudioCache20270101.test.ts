import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import { buildListeningAudioPlans } from '../../listeningAudio/pipeline.ts';
import { MOCK_EXAM_SETS } from '../../data/mockExams.ts';
import { ListeningAudioLibrary } from '../listeningAudioLibrary.ts';
import {
  audioCacheCategory, createSupabaseAudioStorage, isRemoteCacheableClip,
  isServableRemoteClipMeta, remoteClipKey, remoteClipMetaKey,
  remoteListeningKey, supabaseAudioStorageFromEnv,
  type RemoteAudioObjectStore,
} from '../supabaseAudioStorage.ts';

/** In-memory stand-in for the private Supabase bucket. */
function mockStore() {
  const objects = new Map<string, Buffer>();
  const store: RemoteAudioObjectStore = {
    bucket: 'bandsprint-audio',
    async get(key) { return objects.get(key) || null; },
    async put(key, buffer) { objects.set(key, Buffer.from(buffer)); return true; },
    async list(prefix) {
      return [...objects.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((k) => k.slice(prefix.length).replace(/^\//, ''));
    },
    async ensureBucket() { return true; },
    snapshot() {
      return {
        configured: true, bucket: 'bandsprint-audio', reachable: true,
        lastError: null, hits: 0, misses: 0, uploads: objects.size, uploadFailures: 0,
      };
    },
  };
  return { store, objects };
}

const testOpts = { env: {}, log: () => {}, ffmpegVersion: null, sleep: async () => {} };
const plan = () => buildListeningAudioPlans(MOCK_EXAM_SETS as any)[0];

describe('supabase audio cache: listening sections', () => {
  it('miss generates once + uploads; fresh instance (cold disk) hits remote, zero synthesis', async () => {
    const { store, objects } = mockStore();
    let calls = 0;
    const synth = async (_t: string, speakerId: string) => {
      calls++;
      return { buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural', actualVoiceId: `edge:${speakerId}` };
    };
    const stitch = async (turns: Array<{ buffer: Buffer }>) =>
      Buffer.concat(turns.map((t) => t.buffer));
    const p = plan();
    const lib1 = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-remote1-')), synth, stitch,
      undefined, { ...testOpts, remoteStore: store });
    const first = await lib1.readAudio(p);
    assert.ok(first);
    const key = remoteListeningKey(p.setId, p.section, p.planHash);
    assert.ok(objects.has(key), 'section MP3 uploaded under plan-hash key');
    assert.ok(objects.has(`${key}.meta.json`), 'section meta uploaded');
    const callsAfterFirst = calls;
    assert.ok(callsAfterFirst > 0);

    // Simulated redeploy: brand-new empty disk, same bucket.
    const lib2 = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-remote2-')),
      async () => { throw new Error('must not synthesize on remote hit'); },
      stitch, undefined, { ...testOpts, remoteStore: store });
    const manifest = await lib2.manifest();
    assert.equal(manifest.readyClean, 1, 'remote section counts readyClean on cold disk');
    const second = await lib2.readAudio(p);
    assert.ok(second);
    assert.equal(second!.meta.audioSha256, first!.meta.audioSha256);
    assert.equal(calls, callsAfterFirst, 'no re-synthesis after restart');
    const snap = await lib2.audioStorageSnapshot();
    assert.equal(snap.remoteReadyClean, 1);
    assert.equal(snap.remoteTotal, 24);
  });

  it('degraded section never uploads and never counts remote-clean', async () => {
    const { store, objects } = mockStore();
    const p = plan();
    // Seed a degraded remote meta directly (planted/legacy): refused.
    const degradedMeta = {
      planHash: p.planHash, audioSha256: 'x'.repeat(64), bytes: 8192,
      providers: ['translate-tts-fallback'], voices: ['v'],
      generatedAt: new Date().toISOString(), segmentCount: p.segments.length,
    };
    objects.set(`${remoteListeningKey(p.setId, p.section, p.planHash)}.meta.json`,
      Buffer.from(JSON.stringify(degradedMeta)));
    objects.set(remoteListeningKey(p.setId, p.section, p.planHash), Buffer.alloc(8192, 2));
    const lib = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-remote3-')),
      async () => null, async () => Buffer.alloc(8192),
      undefined, { ...testOpts, remoteStore: store });
    assert.equal(await lib.remoteMeta(p), null, 'degraded remote meta refused');
    assert.equal((await lib.manifest()).readyClean, 0);
  });

  it('env absent = local-only fallback, no remote calls', async () => {
    assert.equal(supabaseAudioStorageFromEnv({}), null);
    assert.equal(supabaseAudioStorageFromEnv({ SUPABASE_AUDIO_CACHE: '0', SUPABASE_SECRET_KEY: 'x' }), null);
    const lib = new ListeningAudioLibrary(
      fs.mkdtempSync(path.join(os.tmpdir(), 'bs-remote4-')),
      async (_t: string, speakerId: string) => ({
        buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural', actualVoiceId: speakerId,
      }),
      async (turns: Array<{ buffer: Buffer }>) => Buffer.concat(turns.map((t) => t.buffer)),
      undefined, testOpts);
    assert.ok(await lib.readAudio(plan()), 'local generation still works');
    const snap = await lib.audioStorageSnapshot();
    assert.equal(snap.configured, false);
  });

  it('plan-hash change invalidates the remote key', () => {
    const a = remoteListeningKey('set1', 1, 'hashaaaa');
    const b = remoteListeningKey('set1', 1, 'hashbbbb');
    assert.notEqual(a, b);
    assert.match(a, /listening\/listening_set1_s1_hashaaaa\.mp3/);
  });
});

describe('supabase audio cache: lexical clips (vocab/idiom/others)', () => {
  it('categories: explicit wins, profile derives, unknown falls back', () => {
    assert.equal(audioCacheCategory('vocabulary_example'), 'vocab');
    assert.equal(audioCacheCategory('pronunciation_model', 'idiom'), 'idiom');
    assert.equal(audioCacheCategory('pronunciation_model', 'collocation'), 'collocation');
    assert.equal(audioCacheCategory('pronunciation_model'), 'lexical');
    assert.equal(audioCacheCategory('partner_conversation'), 'partner');
    assert.equal(audioCacheCategory('barnaby_companion'), 'barnaby');
    assert.equal(audioCacheCategory('examiner_question'), 'question');
    assert.equal(audioCacheCategory('natural_conversation'), 'preview');
    assert.equal(audioCacheCategory('whatever', 'not-a-category'), 'general');
  });

  it('vocab + idiom clip keys are deterministic and category-scoped', async () => {
    const { store, objects } = mockStore();
    const vocabKey = remoteClipKey(audioCacheCategory('vocabulary_example'), 'abc123');
    const idiomKey = remoteClipKey(audioCacheCategory('pronunciation_model', 'idiom'), 'def456');
    assert.equal(vocabKey, 'clips/vocab/abc123.mp3');
    assert.equal(idiomKey, 'clips/idiom/def456.mp3');
    // Miss -> generate -> upload -> hit round-trip per category.
    for (const [category, hash] of [['vocab', 'abc123'], ['idiom', 'def456']] as const) {
      assert.equal(await store.get(remoteClipKey(category, hash)), null, 'first play is a miss');
      await store.put(remoteClipKey(category, hash), Buffer.alloc(2048, 3), 'audio/mpeg');
      await store.put(remoteClipMetaKey(category, hash), Buffer.from(JSON.stringify({
        providerUsed: 'edge-neural', actualVoiceId: 'en-GB-SoniaNeural',
        fallbackStatus: 'edge-fallback', failureCategory: 'provider_unavailable',
        vocalCalibrationVersion: 'v28_natural_voice', category, createdAt: Date.now(),
      })), 'application/json');
      const hit = await store.get(remoteClipKey(category, hash));
      assert.equal(hit!.length, 2048, 'second play is a remote hit');
    }
    assert.equal(objects.size, 4);
    const vocabList = await store.list('clips/vocab');
    assert.equal(vocabList!.filter((n) => n.endsWith('.meta.json')).length, 1);
  });

  it('degraded clips are not cacheable and never servable as clean', () => {
    assert.equal(isRemoteCacheableClip({
      deliveryProfile: 'vocabulary_example', textLength: 40,
      providerUsed: 'translate-tts-fallback',
    }), false);
    assert.equal(isRemoteCacheableClip({
      deliveryProfile: 'listening_dialogue', textLength: 40, providerUsed: 'edge-neural',
    }), false, 'listening segments stay out of the clip cache');
    assert.equal(isRemoteCacheableClip({
      deliveryProfile: 'vocabulary_example', textLength: 40, providerUsed: 'edge-neural',
    }), true);
    const clean = {
      providerUsed: 'edge-neural', actualVoiceId: 'v', fallbackStatus: 'edge-fallback',
      failureCategory: 'none', vocalCalibrationVersion: 'v28_natural_voice',
      category: 'vocab', createdAt: Date.now(),
    };
    assert.equal(isServableRemoteClipMeta(clean, 'v28_natural_voice'), true);
    assert.equal(isServableRemoteClipMeta(
      { ...clean, providerUsed: 'translate-tts-fallback' }, 'v28_natural_voice'), false);
    assert.equal(isServableRemoteClipMeta(clean, 'v99_future'), false,
      'mastering bump invalidates remote clips');
  });
});

describe('supabase audio storage REST client', () => {
  it('creates private bucket, uploads with upsert, downloads, lists; 404 is a miss', async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
    const fetchImpl = (async (url: string, init: any = {}) => {
      calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {} });
      if (String(url).endsWith('/storage/v1/bucket')) {
        assert.equal(JSON.parse(init.body).public, false, 'bucket is private');
        return new Response('{}', { status: 200 });
      }
      if (String(url).includes('/object/list/')) {
        return new Response(JSON.stringify([{ name: 'a.meta.json' }, { name: 'a.mp3' }]), { status: 200 });
      }
      if ((init.method || 'GET') === 'POST') return new Response('{}', { status: 200 });
      if (String(url).includes('missing')) return new Response('{}', { status: 404 });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    }) as typeof fetch;
    const store = createSupabaseAudioStorage({
      url: 'https://example.supabase.co', key: 'sb_secret_test',
      bucket: 'bandsprint-audio', fetchImpl, log: () => {},
    });
    assert.equal(await store.put('clips/vocab/abc.mp3', Buffer.alloc(10), 'audio/mpeg'), true);
    const upload = calls.find((c) => c.url.includes('/object/bandsprint-audio/clips/vocab/abc.mp3'));
    assert.ok(upload);
    assert.equal(upload!.headers['x-upsert'], 'true');
    assert.equal(upload!.headers.apikey, 'sb_secret_test');
    assert.equal(upload!.headers.Authorization, 'Bearer sb_secret_test',
      'Storage API requires Authorization even for sb_secret keys (verified live)');
    assert.equal((await store.get('clips/vocab/abc.mp3'))!.length, 3);
    assert.equal(await store.get('clips/vocab/missing.mp3'), null);
    assert.deepEqual(await store.list('clips/vocab'), ['a.meta.json', 'a.mp3']);
    const snap = store.snapshot();
    assert.equal(snap.configured, true);
    assert.equal(snap.uploads, 1);
    assert.equal(snap.misses, 1);
  });

  it('storage failure never throws into Play', async () => {
    const store = createSupabaseAudioStorage({
      url: 'https://example.supabase.co', key: 'sb_secret_test',
      bucket: 'bandsprint-audio',
      fetchImpl: (async () => { throw new Error('network down'); }) as typeof fetch,
      log: () => {},
    });
    assert.equal(await store.get('clips/vocab/abc.mp3'), null);
    assert.equal(await store.put('clips/vocab/abc.mp3', Buffer.alloc(10), 'audio/mpeg'), false);
    assert.equal(await store.list('clips/vocab'), null);
    assert.equal(store.snapshot().reachable, false);
  });
});
