import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import { app } from '../../../server.ts';
import { serverDb } from '../db.ts';
import { setGeminiGenerateOverrideForTesting } from '../ai/geminiModelPolicy.ts';
import { validateRecordedAudioEvidence } from '../../utils/speakingAudioEvidence.ts';

const TRANSCRIPT =
  'In my city, public parks are genuinely essential because they provide quiet green spaces where families and students can unwind after busy weekdays. Personally, I visit a riverside park near my university twice a week to jog and clear my mind.';

const RECORDED_AUDIO_EVIDENCE = {
  audioBase64: Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.from(Array.from({ length: 16384 }, (_, i) => (i * 37 + ((i >> 3) * 11)) % 256)),
  ]).toString('base64'),
  mimeType: 'audio/webm',
};

function makeValidSpeakingEvalJson() {
  return JSON.stringify({
    heardTranscript: TRANSCRIPT,
    transcriptMatchesAudio: true,
    estimatedBands: { fluency: 7.5, lexical: 7.5, grammar: 7.0, pronunciation: 7.5, overall: 7.5 },
    evidenceSummary: 'Coherent recorded response with natural linking.',
    grammaticalErrors: [],
    pronunciation: {
      clarityBand: 7.5,
      cadenceWpm: 132,
      trickyWords: [],
      connectedSpeechTips: [],
      intonationPattern: 'Natural intonation heard in recording.',
      rhythmVerdict: 'Steady rhythm heard in the recorded audio.',
    },
    band8Answer: {
      bandScore: 8.5,
      modelAnswer: 'Urban parks serve as indispensable sanctuaries.',
      highlightedCollocations: [],
      keyDiscourseMarkers: [],
      examinerRationale: 'Natural spoken cadence.',
    },
    actionableTips: ['Vary complex subordinate clauses.'],
  });
}

describe('Prompt 10 — Speaking band only from recorded audio', () => {
  it('validator accepts real recorded-audio containers and rejects text/claims', () => {
    assert.equal(validateRecordedAudioEvidence(RECORDED_AUDIO_EVIDENCE).valid, true);
    assert.equal(validateRecordedAudioEvidence({}).valid, false);
    assert.equal(
      validateRecordedAudioEvidence({
        audioBase64: Buffer.from(TRANSCRIPT.repeat(20)).toString('base64'),
        mimeType: 'audio/webm',
      }).valid,
      false
    );
    assert.equal(
      validateRecordedAudioEvidence({
        audioBase64: Buffer.concat([
          Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
          Buffer.alloc(100, 0x2a),
        ]).toString('base64'),
        mimeType: 'audio/webm',
      }).valid,
      false
    );
  });

  const storePath = path.join(process.cwd(), '.data', 'sprint_store.json');
  let storeBackup: string | null = null;
  let server: Server | null = null;
  let baseUrl = '';
  const testUserId = 'prompt10_test_user';
  let testUserToken = '';
  let origGeminiKey: string | undefined;

  before(async () => {
    origGeminiKey = process.env.GEMINI_API_KEY;
    if (fs.existsSync(storePath)) storeBackup = fs.readFileSync(storePath, 'utf-8');
    const now = Date.now();
    serverDb.data.users[testUserId] = {
      id: testUserId,
      email: 'prompt10.candidate@example.com',
      name: 'Prompt10 Candidate',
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
    testUserToken = serverDb.createSession(testUserId, 'prompt10-test-agent', '127.0.0.1').token;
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
    process.env.GEMINI_API_KEY = 'prompt10-test-key';
  });

  after(async () => {
    setGeminiGenerateOverrideForTesting(null);
    if (origGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origGeminiKey;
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

  const postSpeaking = (body: Record<string, unknown>) =>
    fetch(`${baseUrl}/api/evaluate-speaking-turn`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${testUserToken}`,
      },
      body: JSON.stringify(body),
    });

  it('typed-only direct API call gets Unassessed and no band, even with client claims', async () => {
    let geminiCalled = false;
    setGeminiGenerateOverrideForTesting(async () => {
      geminiCalled = true;
      return { text: makeValidSpeakingEvalJson() };
    });
    const res = await postSpeaking({
      transcript: TRANSCRIPT,
      question: 'Do you think public parks are important in cities?',
      part: 1,
      topic: 'Parks',
      durationSec: 25,
      // Client claims must never unlock scoring:
      hasAudioEvidence: true,
      evidence: { source: 'recording', hasAudioEvidence: true },
    });
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.equal(body.isValidAttempt, false);
    assert.equal(body.assessmentStatus, 'unassessed_no_audio_evidence');
    assert.equal(body.overallBand, null);
    assert.equal(body.partialThreeCriterionIndex, null);
    assert.deepEqual(body.criteria, { fc: null, lr: null, gra: null, pr: null });
    assert.deepEqual(body.estimatedBands, {
      fluency: null,
      lexical: null,
      grammar: null,
      pronunciation: null,
      overall: null,
    });
    assert.equal(geminiCalled, false);
  });

  it('recorded-audio flow still evaluates and awards a band', async () => {
    let sawAudioPart = false;
    setGeminiGenerateOverrideForTesting(async ({ contents }: any) => {
      const parts = contents?.[0]?.parts || [];
      sawAudioPart = parts.some((part: any) => part?.inlineData?.data);
      return { text: makeValidSpeakingEvalJson() };
    });
    const res = await postSpeaking({
      transcript: TRANSCRIPT,
      question: 'Do you think public parks are important in cities?',
      part: 1,
      topic: 'Parks',
      durationSec: 25,
      evidence: RECORDED_AUDIO_EVIDENCE,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.isValidAttempt, true);
    assert.equal(body.overallBand, 7.5);
    assert.equal(body.criteria.pr, 7.5);
    assert.equal(sawAudioPart, true);
  });
});
