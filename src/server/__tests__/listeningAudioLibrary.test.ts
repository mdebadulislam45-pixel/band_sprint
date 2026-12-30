import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import { buildListeningAudioManifest, buildListeningAudioPlans, planListeningSection } from '../../listeningAudio/pipeline.ts';
import { MOCK_EXAM_SETS } from '../../data/mockExams.ts';
import { ListeningAudioLibrary } from '../listeningAudioLibrary.ts';

describe('listening audio library pipeline', () => {
  it('plans every complete set: 6 sets x 4 sections with instructions and pauses', () => {
    const plans = buildListeningAudioPlans(MOCK_EXAM_SETS as any);
    assert.equal(plans.length, 24);
    for (const p of plans) {
      assert.equal(p.segments[0].kind, 'instruction');
      assert.equal(p.segments[0].pauseAfterMs, 20000); // CD reading time
      if (p.section === 4) {
        assert.match(p.segments.at(-1)!.text, /two minutes to check/);
        assert.equal(p.segments.at(-1)!.pauseAfterMs, 120000);
      } else {
        assert.match(p.segments.at(-1)!.text, /half a minute to check/);
        assert.equal(p.segments.at(-1)!.pauseAfterMs, 30000);
      }
      assert.ok(p.segments.some((s) => s.kind === 'dialogue'));
      assert.ok(p.planHash.length === 8 && p.audioUrl.includes(p.planHash));
    }
    const manifest = buildListeningAudioManifest(plans);
    assert.equal(manifest.totals.sections, 24);
    assert.ok(manifest.sections.every((s) => s.status === 'pending-generation'));
  });
  it('assigns distinct voices per speaker and narrator separately', () => {
    const plan = planListeningSection('x', 'X', 3, 'Tutorial',
      'Section 3. You will hear a discussion.\nTutor: Welcome.\nChloe: Thanks.\nEthan: Hello.\nNow look at questions 26 to 30.\nTutor: Continue.');
    const ids = plan.speakers.map((s) => s.speakerId);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(plan.segments.filter((s) => s.kind === 'instruction').every((s) => s.speakerId === 'speaker_17'));
    assert.ok(plan.segments.some((s) => s.pauseAfterMs === 15000)); // CD group break
  });
  it('generates, hash-caches and reuses mastered section; partial synth fails honestly', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-listening-'));
    let calls = 0;
    // Instant sleep: segment-recovery backoffs are real timers, and
    // the failing-synth half below otherwise exceeds the 30s test
    // timeout on backoff alone (pre-existing timeout at HEAD).
    const testOpts = { env: {}, log: () => {}, ffmpegVersion: null, sleep: async () => {} };
    const lib = new ListeningAudioLibrary(dir,
      async (_t, speakerId) => { calls++; return { buffer: Buffer.alloc(1024, 1), providerUsed: 'gemini-neural-tts', actualVoiceId: `gemini:${speakerId}` }; },
      async (turns) => Buffer.concat(turns.map((t) => t.buffer)),
      undefined, testOpts);
    const plan = buildListeningAudioPlans(MOCK_EXAM_SETS as any)[0];
    const first = await lib.readAudio(plan);
    assert.ok(first && first.meta.audioSha256.length === 64 && first.meta.providers[0] === 'gemini-neural-tts');
    const callsAfterFirst = calls;
    const second = await lib.readAudio(plan);
    assert.equal(second!.meta.audioSha256, first!.meta.audioSha256);
    assert.equal(calls, callsAfterFirst); // cache hit, no regeneration
    const manifest = await lib.manifest();
    assert.equal(manifest.ready, 1);

    const failing = new ListeningAudioLibrary(fs.mkdtempSync(path.join(os.tmpdir(), 'bs-listening-fail-')),
      async () => null, async () => Buffer.alloc(8192), undefined, testOpts);
    assert.equal(await failing.readAudio(plan), null);
    assert.equal((await failing.manifest()).ready, 0);
  });
});
