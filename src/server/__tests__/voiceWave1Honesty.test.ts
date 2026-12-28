import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import { app } from '../../../server.ts';
import { serverDb } from '../db.ts';
import { setGeminiGenerateOverrideForTesting } from '../ai/geminiModelPolicy.ts';
import {
  validateRecordedAudioEvidence,
  checkTranscriptBinding,
  transcriptSimilarity,
} from '../../utils/speakingAudioEvidence.ts';
import {
  sliceDialogueFromElapsed,
  sliceScriptFromElapsed,
  resolveExamDeadline,
} from '../../utils/examIntegrity.ts';
import { resolveListeningResumeState } from '../../utils/cdieltsEvaluationEngine.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function makeWavBase64(seconds: number, amplitude: number, sampleRate = 16000): string {
  const frames = Math.floor(seconds * sampleRate);
  const dataBytes = frames * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < frames; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * amplitude * 32767);
    buf.writeInt16LE(v, 44 + i * 2);
  }
  return buf.toString('base64');
}

function variedBytes(n: number): Buffer {
  return Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + ((i >> 3) * 11)) % 256));
}

function makeMp4Base64(durationSec: number): string {
  const body = variedBytes(16384);
  body.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70], 0); // ftyp
  // mvhd v0 at offset 32: size, 'mvhd', version/flags, created, modified, timescale, duration
  body.writeUInt32BE(108, 32);
  body.write('mvhd', 36);
  body.writeUInt32BE(0, 40);
  body.writeUInt32BE(0, 44);
  body.writeUInt32BE(0, 48);
  body.writeUInt32BE(1000, 52); // timescale
  body.writeUInt32BE(Math.round(durationSec * 1000), 56);
  return body.toString('base64');
}

const SPEECH_WAV = makeWavBase64(3, 0.4);
const SILENT_WAV = makeWavBase64(3, 0);

describe('VOICE WAVE1 — acoustic speaking evidence', () => {
  it('rejects silent WAV and accepts non-silent WAV with RMS/duration metrics', () => {
    const silent = validateRecordedAudioEvidence({ audioBase64: SILENT_WAV, mimeType: 'audio/wav' });
    assert.equal(silent.valid, false);
    assert.match(silent.reason, /silent/i);
    const speech = validateRecordedAudioEvidence({ audioBase64: SPEECH_WAV, mimeType: 'audio/wav' });
    assert.equal(speech.valid, true);
    assert.ok((speech.acoustic.rms ?? 0) > 0.1);
    assert.ok(Math.abs((speech.acoustic.durationSec ?? 0) - 3) < 0.05);
    assert.match(speech.evidenceLimitation, /cannot prove the voice is the candidate/);
  });

  it('rejects mime vs detected-format mismatch instead of relabelling', () => {
    const res = validateRecordedAudioEvidence({ audioBase64: SPEECH_WAV, mimeType: 'audio/webm' });
    assert.equal(res.valid, false);
    assert.match(res.reason, /does not match/);
  });

  it('rejects padded/repeated-byte compressed fakes and tiny metadata duration', () => {
    const padded = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(8192, 0x2a)]);
    assert.equal(
      validateRecordedAudioEvidence({ audioBase64: padded.toString('base64'), mimeType: 'audio/webm' }).valid,
      false
    );
    const tinyMp4 = validateRecordedAudioEvidence({ audioBase64: makeMp4Base64(0.2), mimeType: 'audio/mp4' });
    assert.equal(tinyMp4.valid, false);
    const okMp4 = validateRecordedAudioEvidence({ audioBase64: makeMp4Base64(20), mimeType: 'audio/x-m4a' });
    assert.equal(okMp4.valid, true);
    assert.equal(okMp4.acoustic.durationSec, 20);
  });

  it('transcript binding requires heard-transcript ASR match', () => {
    const supplied = 'Public parks are essential because families need quiet green spaces.';
    assert.equal(
      checkTranscriptBinding({ suppliedTranscript: supplied, heardTranscript: supplied, transcriptMatchesAudio: true }).bound,
      true
    );
    assert.equal(
      checkTranscriptBinding({
        suppliedTranscript: supplied,
        heardTranscript: 'The train to the airport leaves at six in the morning.',
        transcriptMatchesAudio: true,
      }).bound,
      false
    );
    assert.equal(checkTranscriptBinding({ suppliedTranscript: supplied }).bound, false);
    assert.ok(transcriptSimilarity(supplied, supplied) > 0.99);
  });
});

describe('VOICE WAVE1 — listening resume and deadlines', () => {
  it('mid-play resume slices only the remaining dialogue/script', () => {
    const lines = [
      { text: 'one two three four five six seven eight nine ten', pauseAfterMs: 0 },
      { text: 'alpha beta gamma delta epsilon zeta eta theta iota kappa', pauseAfterMs: 0 },
      { text: 'red orange yellow green blue indigo violet black white grey', pauseAfterMs: 0 },
    ];
    // Each line ~4s; elapsed 5s is inside line 2.
    const sliced = sliceDialogueFromElapsed(lines, 5);
    assert.equal(sliced.startIndex, 1);
    assert.equal(sliced.lines.length, 2);
    assert.equal(sliceDialogueFromElapsed(lines, 0).lines.length, 3);
    const script = 'First sentence here now. Second sentence follows here. Third sentence ends it.';
    const remaining = sliceScriptFromElapsed(script, 100, 12);
    assert.equal(remaining, '');
  });

  it('CD listening absence counts through phases and deadline expiry locks', () => {
    const durations = { 1: 300, 2: 300, 3: 300, 4: 300 } as const;
    const now = 1_700_000_000_000;
    // Saved in pre-read with 35s left, away 20s -> 15s pre-read left.
    const preRead = resolveListeningResumeState(
      {
        partIndex: 1,
        phase: 'pre_read',
        phaseRemainingSeconds: 35,
        audioPlaybackPositionSec: 0,
        completedParts: {},
        updatedAt: now - 20_000,
        deadlineAt: now + 1_800_000,
      },
      now,
      durations
    );
    assert.equal(preRead.phase, 'pre_read');
    assert.equal(preRead.phaseCountdownSec, 15);
    assert.equal(preRead.expired, false);

    // Away past the absolute deadline -> completed/locked.
    const expired = resolveListeningResumeState(
      {
        partIndex: 2,
        phase: 'section_check',
        phaseRemainingSeconds: 60,
        audioPlaybackPositionSec: 0,
        completedParts: { 1: now - 900_000 },
        updatedAt: now - 900_000,
        deadlineAt: now - 1_000,
      },
      now,
      durations
    );
    assert.equal(expired.phase, 'completed');
    assert.equal(expired.expired, true);
    assert.equal(expired.remainingSec, 0);

    // Interrupted mid-play: section consumed, never replayed.
    const midPlay = resolveListeningResumeState(
      {
        partIndex: 1,
        phase: 'playing',
        phaseRemainingSeconds: 200,
        audioPlaybackPositionSec: 100,
        completedParts: {},
        updatedAt: now - 5_000,
        deadlineAt: now + 1_800_000,
      },
      now,
      durations
    );
    assert.equal(midPlay.phase, 'section_check');
    assert.ok(midPlay.completedParts[1]);
  });

  it('absolute deadline resolution deducts absence', () => {
    const now = 1_700_000_000_000;
    const resolved = resolveExamDeadline({
      deadlineAt: now + 60_000,
      remainingSec: 3600,
      savedAt: now - 3600_000,
      durationSec: 3600,
      now,
    });
    assert.equal(resolved.remainingSec, 60);
    assert.equal(resolved.expired, false);
  });
});

describe('VOICE WAVE1 — client honesty wiring (source contracts)', () => {
  it('hub checks isAiPowered/error and never success-toasts failure', () => {
    const hub = read('src/components/ai/GeminiLiveAndTranscribeHub.tsx');
    assert.match(hub, /data\.isAiPowered !== true/);
    assert.match(hub, /No examiner response was generated/);
    assert.equal(hub.includes("onShowToast('Live voice turn completed"), false);
    assert.equal(hub.includes("onShowToast('Audio transcription completed.')"), false);
    assert.equal(hub.includes("'Spoken response'"), false);
    assert.match(hub, /Practice Prompt · Not AI \/ Not an Assessment/);
  });

  it('audio player locks mock controls and labels Practice controls', () => {
    const player = read('src/components/audio/IELTSAudioPlayer.tsx');
    assert.match(player, /audio-mode-mock-locked/);
    assert.match(player, /Practice controls · pause, scrub, replay and seek available/);
    assert.match(player, /const canSeek = !isMockLocked &&/);
    assert.match(player, /Resume from interruption/);
    assert.match(player, /if \(isMockLocked\) return; \/\/ pause is locked/);
    assert.match(player, /if \(isMockLocked\) return; \/\/ no file attach/);
  });

  it('CD Speaking submits each locked turn transcript scope only', () => {
    const cd = read('src/components/cdielts/CDIELTSSpeakingSuite.tsx');
    // Every part assessed from its own locked turns; never a combined
    // transcript blob across parts/questions.
    assert.equal(cd.includes('combinedText'), false);
    assert.match(cd, /Evidence comes only from locked turns/);
    assert.match(cd, /transcript: job\.transcript/);
    assert.match(cd, /questionId: job\.questionId/);
  });

  it('LiveMock persists absolute deadlines and locks Listening on expiry', () => {
    const mock = read('src/components/LiveMockTest.tsx');
    assert.match(mock, /listeningDeadlineAt/);
    assert.match(mock, /deadlineAt: deadlineAtRef\.current/);
    assert.match(mock, /listening-expired-lock/);
    assert.match(mock, /allowReplay: false/);
    assert.equal(mock.includes('allowReplay: true'), false);
  });

  it('server has no canned transcript or invented candidate line', () => {
    const server = read('server.ts');
    assert.equal(server.includes('consistent deliberate practice with authentic Sprint materials'), false);
    assert.equal(server.includes('Good afternoon examiner, I am ready to begin'), false);
    assert.match(server, /modelUsed: 'local-fallback'/);
  });
});

describe('VOICE WAVE1 — HTTP honesty paths', () => {
  const storePath = path.join(process.cwd(), '.data', 'sprint_store.json');
  let storeBackup: string | null = null;
  let server: Server | null = null;
  let baseUrl = '';
  const testUserId = 'voice_wave1_test_user';
  let token = '';
  let origKey: string | undefined;
  let origApiKey: string | undefined;

  before(async () => {
    origKey = process.env.GEMINI_API_KEY;
    origApiKey = process.env.API_KEY;
    if (fs.existsSync(storePath)) storeBackup = fs.readFileSync(storePath, 'utf-8');
    const now = Date.now();
    serverDb.data.users[testUserId] = {
      id: testUserId,
      email: 'voice.wave1@example.com',
      name: 'Voice Wave1 Candidate',
      role: 'user',
      createdAt: now,
      updatedAt: now,
    };
    serverDb.saveSubscription({
      userId: testUserId,
      planId: 'master',
      status: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodStart: now - 86_400_000,
      currentPeriodEnd: now + 29 * 86_400_000,
      updatedAt: now,
    });
    token = serverDb.createSession(testUserId, 'voice-wave1-agent', '127.0.0.1').token;
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server?.address();
        if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  beforeEach(() => {
    setGeminiGenerateOverrideForTesting(null);
    process.env.GEMINI_API_KEY = 'test-key-voice-wave1';
    delete process.env.API_KEY;
  });

  after(async () => {
    setGeminiGenerateOverrideForTesting(null);
    if (origKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origKey;
    if (origApiKey === undefined) delete process.env.API_KEY;
    else process.env.API_KEY = origApiKey;
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    const dbAny = serverDb as any;
    if (dbAny.saveTimeout) {
      clearTimeout(dbAny.saveTimeout);
      dbAny.saveTimeout = null;
    }
    if (storeBackup !== null) {
      serverDb.data = JSON.parse(storeBackup);
      fs.writeFileSync(storePath, storeBackup, 'utf-8');
    }
  });

  const post = (route: string, body: Record<string, unknown>) =>
    fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });

  it('transcribe: silent audio is 422 with no canned transcript/upgrade', async () => {
    let called = false;
    setGeminiGenerateOverrideForTesting(async () => {
      called = true;
      return { text: 'should not be used' };
    });
    const res = await post('/api/ai/transcribe', { audioBase64: SILENT_WAV, mimeType: 'audio/wav' });
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.equal(body.isAiPowered, false);
    assert.equal(body.transcript, '');
    assert.equal(body.band9Upgrade, '');
    assert.equal(called, false);
  });

  it('transcribe: missing API key is 502, empty ASR is 422', async () => {
    delete process.env.GEMINI_API_KEY;
    const noKey = await post('/api/ai/transcribe', { audioBase64: SPEECH_WAV, mimeType: 'audio/wav' });
    assert.equal(noKey.status, 502);
    assert.equal((await noKey.json()).isAiPowered, false);

    process.env.GEMINI_API_KEY = 'test-key-voice-wave1';
    setGeminiGenerateOverrideForTesting(async () => ({ text: 'NO_SPEECH_DETECTED' }));
    const empty = await post('/api/ai/transcribe', { audioBase64: SPEECH_WAV, mimeType: 'audio/wav' });
    assert.equal(empty.status, 422);
    assert.equal((await empty.json()).transcript, '');
  });

  it('transcribe: success returns real transcript; failed coaching invents no upgrade', async () => {
    setGeminiGenerateOverrideForTesting(async ({ contents }: any) => {
      const text = typeof contents === 'string' ? contents : '';
      if (text.includes('Band 8.5-9.0')) throw new Error('503 UNAVAILABLE');
      return { text: 'I practise speaking every morning before class.' };
    });
    const res = await post('/api/ai/transcribe', { audioBase64: SPEECH_WAV, mimeType: 'audio/wav' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.isAiPowered, true);
    assert.equal(body.transcript, 'I practise speaking every morning before class.');
    assert.equal(body.band9Upgrade, '');
    assert.equal(body.pronunciationTip, '');
    assert.ok(body.modelUsed && body.modelUsed !== 'gemini-3.5-transcribe');
  });

  it('live-voice: no input and silent audio are 422, never an invented candidate line', async () => {
    const none = await post('/api/ai/live-voice', { part: 1 });
    assert.equal(none.status, 422);
    const noneBody = await none.json();
    assert.equal(noneBody.candidateTranscript, '');
    assert.equal(noneBody.examinerReply, '');

    const silent = await post('/api/ai/live-voice', {
      audioBase64: SILENT_WAV,
      mimeType: 'audio/wav',
      part: 1,
    });
    assert.equal(silent.status, 422);
    assert.equal((await silent.json()).candidateTranscript, '');
  });

  it('live-voice: fallback is labelled local practice prompt with no assessment fields', async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await post('/api/ai/live-voice', {
      candidateText: 'I usually study in the evening after dinner.',
      part: 1,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.isAiPowered, false);
    assert.equal(body.modelUsed, 'local-fallback');
    assert.equal(body.bandNote, '');
    assert.equal(body.c2Upgrade, '');
    assert.match(body.examinerReply, /Practice prompt \(not an AI assessment\)/);
    assert.equal(body.candidateTranscript, 'I usually study in the evening after dinner.');
  });

  it('speaking evaluation rejects transcript that does not match heard audio', async () => {
    const transcript =
      'In my city, public parks are genuinely essential because they provide quiet green spaces where families and students can unwind after busy weekdays.';
    setGeminiGenerateOverrideForTesting(async () => ({
      text: JSON.stringify({
        heardTranscript: 'The airport bus departs from platform nine every twenty minutes.',
        transcriptMatchesAudio: false,
        estimatedBands: { fluency: 7.5, lexical: 7.5, grammar: 7.0, pronunciation: 7.5, overall: 7.5 },
        evidenceSummary: 'Mismatch.',
        grammaticalErrors: [],
        pronunciation: { clarityBand: 7.5, cadenceWpm: 130, trickyWords: [], connectedSpeechTips: [], intonationPattern: 'x', rhythmVerdict: 'y' },
        band8Answer: { bandScore: 8.5, modelAnswer: 'x', highlightedCollocations: [], keyDiscourseMarkers: [], examinerRationale: 'x' },
        actionableTips: [],
      }),
    }));
    const evidence = {
      audioBase64: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), variedBytes(16384)]).toString('base64'),
      mimeType: 'audio/webm',
    };
    const res = await post('/api/evaluate-speaking-turn', {
      transcript,
      question: 'Do you think public parks are important?',
      part: 1,
      topic: 'Parks',
      durationSec: 25,
      evidence,
    });
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.equal(body.overallBand, null);
    assert.match(body.error, /does not match|re-record/i);
    assert.match(body.evidenceLimitation, /cannot prove/);
  });
});
