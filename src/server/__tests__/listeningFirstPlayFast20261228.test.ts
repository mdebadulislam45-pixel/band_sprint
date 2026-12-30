import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  ListeningAudioLibrary, SECTION_GENERATION_WAIT_MS, chooseSubstituteSpeaker,
} from '../listeningAudioLibrary.ts';
import { edgeStreamTimeoutMs } from '../studioAudioFastPath.ts';

/**
 * Audit 6.7: Set 16/17 first Play died at ~33s synthesis-failed while
 * Edge itself was healthy (12/12) and Gemini was in quota backoff;
 * unsupported_voice en-GB-LibbyNeural. One bad segment/voice must not
 * fail the whole section, finished segments must be cached for
 * resume, and the Play deadline must trigger labelled fallback early.
 */
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bs-first-play-'));
const stitch = async (turns: Array<{ buffer: Buffer }>) =>
  Buffer.concat(turns.map((t) => Buffer.concat([t.buffer, Buffer.alloc(1024, 9)])));
const plan = (setId: string, speakers: string[] = ['speaker_17', 'speaker_05', 'speaker_02']) => ({
  setId, setTitle: setId, section: 1, title: 'S1', questionRange: '1-10',
  speakers: [], spokenChars: 100, estimatedSeconds: 60,
  planHash: `${setId}hash`.padEnd(8, '0'), audioUrl: `/x/${setId}/1`,
  segments: speakers.map((speakerId, i) => ({
    index: i, kind: 'dialogue', speaker: 'A', speakerId,
    gender: speakerId === 'speaker_17' ? 'male' : 'female',
    text: `line ${i} for ${setId}`, pauseAfterMs: 380,
    deliveryProfile: 'listening_dialogue',
  })),
}) as any;
const ok = (speakerId: string, providerUsed = 'edge-neural') => ({
  buffer: Buffer.alloc(1024, 1), providerUsed, actualVoiceId: `${providerUsed}:${speakerId}`,
});

describe('listening first Play resilience (audit 6.7)', () => {
  it('Play wait covers cold generation (audit 6.6 supersedes 7.5s)', () => {
    // 7.5s fired before any cold 20-32 segment file could exist:
    // studio 0/3 on Sets 16-18 while Edge segments succeeded.
    assert.ok(SECTION_GENERATION_WAIT_MS >= 45_000, `${SECTION_GENERATION_WAIT_MS}`);
  });

  it('substitute speaker is same-gender, distinct from section speakers', () => {
    assert.equal(chooseSubstituteSpeaker('speaker_02', 'female', ['speaker_17', 'speaker_05', 'speaker_02']), 'speaker_16');
    assert.equal(chooseSubstituteSpeaker('speaker_04', 'male', ['speaker_04']), 'speaker_01');
  });

  it('one unsupported voice (Libby speaker_02) is substituted, section still serves on Edge', async () => {
    const lib = new ListeningAudioLibrary(tmp(), async (_t, speakerId, _g, _d, opts) => {
      assert.equal(opts?.forceProvider, 'edge-neural'); // Gemini backoff hint
      if (speakerId === 'speaker_02') return null; // en-GB-LibbyNeural unsupported_voice
      return ok(speakerId);
    }, stitch, [plan('libby')], {
      env: {}, log: () => {}, ffmpegVersion: null, providerHint: () => 'edge-neural',
    });
    const audio = await lib.readAudio(plan('libby'));
    assert.ok(audio, 'section must serve despite one dead voice');
    assert.deepEqual(audio!.meta.providers, ['edge-neural']);
    assert.ok(audio!.meta.voices.some((v) => v.includes('speaker_16')), audio!.meta.voices.join(','));
  });

  it('transient segment failure is retried in place', async () => {
    let failedOnce = false;
    const lib = new ListeningAudioLibrary(tmp(), async (text, speakerId) => {
      if (text.includes('line 1') && !failedOnce) { failedOnce = true; return null; }
      return ok(speakerId);
    }, stitch, [plan('retry')], { env: {}, log: () => {}, ffmpegVersion: null });
    assert.ok(await lib.readAudio(plan('retry')));
  });

  it('finished segments are disk-cached: failed section resumes without re-synthesizing them', async () => {
    const dir = tmp();
    let failLast = true;
    const calls: string[] = [];
    const synth = async (text: string, speakerId: string) => {
      calls.push(text);
      if (failLast && text.includes('line 2')) return null;
      return ok(speakerId);
    };
    const opts = { env: {}, log: () => {}, ffmpegVersion: null };
    const first = new ListeningAudioLibrary(dir, synth, stitch, [plan('resume')], opts);
    assert.equal(await first.readAudio(plan('resume')), null); // still honest, never partial-as-complete
    assert.equal(await first.cachedSegmentCount(plan('resume')), 2);
    const status = await first.sectionStatus(plan('resume'));
    assert.equal(status.cachedSegments, 2);
    assert.equal(status.ready, false);

    failLast = false;
    calls.length = 0;
    // New instance = restart: resume must come from the disk segment cache.
    const restarted = new ListeningAudioLibrary(dir, synth, stitch, [plan('resume')], opts);
    const audio = await restarted.readAudio(plan('resume'));
    assert.ok(audio, 'resumed section must complete');
    assert.deepEqual(calls, ['line 2 for resume'], `only the failed segment re-synthesized, got ${calls}`);
    assert.equal(await restarted.cachedSegmentCount(plan('resume')), 0, 'segment cache cleared after publish');
  });

  it('mixed providers convert only non-Edge segments, keeping finished Edge work', async () => {
    const calls: Array<{ text: string; forced?: string }> = [];
    const lib = new ListeningAudioLibrary(tmp(), async (text, speakerId, _g, _d, opts) => {
      calls.push({ text, forced: opts?.forceProvider });
      if (opts?.forceProvider === 'edge-neural') return ok(speakerId, 'edge-neural');
      // Gemini serves line 0, then quota dies: the rest come back Edge.
      return ok(speakerId, text.includes('line 0') ? 'gemini-neural-tts' : 'edge-neural');
    }, stitch, [plan('mixed')], { env: {}, log: () => {}, ffmpegVersion: null });
    const audio = await lib.readAudio(plan('mixed'));
    assert.ok(audio);
    assert.deepEqual(audio!.meta.providers, ['edge-neural']);
    const forced = calls.filter((c) => c.forced === 'edge-neural');
    assert.deepEqual(forced.map((c) => c.text), ['line 0 for mixed'],
      'only the Gemini segment is converted, Edge segments are not redone');
  });

  it('Edge-serving prewarm is capped by the segment budget (no Infinity bypass); budget 0 disables', async () => {
    const plans = [plan('pw1'), plan('pw2')];
    const lib = new ListeningAudioLibrary(tmp(), async (_t, speakerId) => ok(speakerId),
      stitch, plans, {
        env: { LISTENING_AUDIO_PREWARM_BUDGET: '3' }, log: () => {}, ffmpegVersion: null,
        providerHint: () => 'edge-neural',
      });
    const warmed = await lib.prewarm();
    assert.deepEqual(
      { ready: warmed.ready, skipped: warmed.skipped }, { ready: 1, skipped: 1 },
      'Edge prewarm charges the budget: 3 segments warms one 2-segment section, never starves interactive');

    const disabled = new ListeningAudioLibrary(tmp(), async (_t, speakerId) => ok(speakerId),
      stitch, [plan('pw3')], {
        env: { LISTENING_AUDIO_PREWARM_BUDGET: '0' }, log: () => {}, ffmpegVersion: null,
        providerHint: () => 'edge-neural',
      });
    assert.equal((await disabled.prewarm()).skipped, 1, 'explicit 0 still disables prewarm');
  });

  it('Edge stream timeout scales with chunk length (monologue chunks are not killed at 8s)', () => {
    assert.equal(edgeStreamTimeoutMs(50), 8_000);
    assert.ok(edgeStreamTimeoutMs(500) > 8_000);
    assert.equal(edgeStreamTimeoutMs(100_000), 20_000);
  });

  it('server wiring: unsupported-voice cooldown, sibling chain, parallel chunks, labelled 503', () => {
    const server = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    // Audit 6.4: unsupported voices live in EdgeVoiceCircuitRegistry
    // (Libby seeded, never re-probed); cooldown const still bounds
    // a first voice-specific strike.
    assert.match(server, /edgeVoiceCircuits\.recordVoiceSpecificFailure\(voiceName/);
    assert.match(server, /EDGE_UNSUPPORTED_VOICE_COOLDOWN_MS/);
    const scheduling = fs.readFileSync(
      path.join(process.cwd(), 'src/server/audioScheduling.ts'), 'utf8');
    assert.match(scheduling, /KNOWN_UNSUPPORTED_EDGE_VOICES = \['en-GB-LibbyNeural'\]/);
    const policy = fs.readFileSync(
      path.join(process.cwd(), 'src/server/edgeVoicePolicy.ts'), 'utf8');
    // Audit 6.9 expanded chain (verified against edgeVoicePolicy.ts
    // server truth): Libby personas always serve via a sibling, and
    // 2-3 cooling voices must not exhaust the chain into degraded.
    assert.match(policy, /'en-GB-LibbyNeural': \['en-GB-SoniaNeural', 'en-GB-HollieNeural', 'en-IE-EmilyNeural', 'en-AU-NatashaNeural', 'en-NZ-MollyNeural', 'en-CA-ClaraNeural', 'en-US-JennyNeural'\]/);
    assert.match(server, /mapWithConcurrency\(segments, 2/);
    assert.match(server, /edgeStreamTimeoutMs\(segment\.length\)/);
    assert.match(server, /X-Listening-Fallback', 'labelled-device-voice'/);
    assert.match(server, /synthesisPriority: opts\?\.priority/);
  });
});
