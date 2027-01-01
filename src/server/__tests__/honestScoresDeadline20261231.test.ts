import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Server } from 'node:http';
import {
  anchoredEvidenceQualityScore,
  clampAuditQualityScore,
  repairedQualityScore,
} from '../routes/questionRoutes.ts';
import { derivePipelineValidation } from '../contentPipeline/pipelineService.ts';
import {
  adoptGrantDeadline,
  deadlineSourceLabel,
  mergeDeadlineGrant,
  requestStageDeadline,
  verifyStageSubmission,
  type ExamDeadlineGrant,
} from '../../services/examDeadlineClient.ts';
import {
  createCdExamSession,
  loadCdExamSession,
  saveCdExamSession,
  type KeyValueStorage,
} from '../../lib/cdExamSession.ts';
import {
  createExamSessionRouter,
  createMemoryExamDeadlineStore,
} from '../routes/examSessionRoutes.ts';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');
const noAuth = async () => ({});

/* ---------------- (1) honest qualityScore ---------------- */

test('qualityScore: unaudited/invalid is 0, audit clamped 0-99 without floor', () => {
  assert.equal(clampAuditQualityScore(undefined), 0);
  assert.equal(clampAuditQualityScore(null), 0);
  assert.equal(clampAuditQualityScore('not-a-number'), 0);
  assert.equal(clampAuditQualityScore(Number.NaN), 0);
  assert.equal(clampAuditQualityScore(-20), 0);
  assert.equal(clampAuditQualityScore(12), 12, 'a low audit score stays low (no 60/70/75 floor)');
  assert.equal(clampAuditQualityScore(150), 99);
});

test('qualityScore: repairs deduct without a floor; anchored score is proportional', () => {
  assert.equal(repairedQualityScore(50, 2), 44);
  assert.equal(repairedQualityScore(5, 3), 0, 'no 78 floor after repairs');
  assert.equal(anchoredEvidenceQualityScore(0, 10), 0, '0 anchored = 0, not 80');
  assert.equal(anchoredEvidenceQualityScore(1, 10), 9);
  assert.equal(anchoredEvidenceQualityScore(5, 10), 47);
  assert.equal(anchoredEvidenceQualityScore(10, 10), 94);
  assert.equal(anchoredEvidenceQualityScore(3, 0), 0);
});

test('qualityScore: no artificial floors/defaults remain in questionRoutes', () => {
  const src = read('src/server/routes/questionRoutes.ts');
  assert.ok(!src.includes('qualityScore = 88'), 'no default 88');
  assert.ok(!/Math\.max\((60|70|75|78|80),/.test(src), 'no quality floors');
  assert.ok(!src.includes('70–98'), 'prompt range updated');
  assert.ok(src.includes('0–99, honest'), 'prompt asks for honest 0-99');
  assert.ok(src.includes('let qualityScore = 0'), 'unaudited starts unrated');
});

/* ---------------- (2) pipeline validationStatus ---------------- */

test('pipeline validation is derived: solver/structural/answer failures are FAILED', () => {
  const ok = derivePipelineValidation({
    structuralErrors: [], answersOk: true, evidenceOk: true, solverPassed: true,
  });
  assert.equal(ok.validationStatus, 'PASSED');
  assert.equal(ok.validationFindings.passed, true);

  const solverFail = derivePipelineValidation({
    structuralErrors: [], answersOk: true, evidenceOk: true,
    solverPassed: false, solverSummary: 'Solver mismatch on Q3',
  });
  assert.equal(solverFail.validationStatus, 'FAILED');
  assert.equal(solverFail.validationFindings.qualityOk, false);
  assert.ok(solverFail.validationFindings.errors.includes('Solver mismatch on Q3'));

  const structuralFail = derivePipelineValidation({
    structuralErrors: ['Speaking Part 1 requires 10 questions; generated 4.'],
    answersOk: true, evidenceOk: true, solverPassed: true,
  });
  assert.equal(structuralFail.validationStatus, 'FAILED');
  assert.equal(structuralFail.validationFindings.structuralOk, false);

  const noModel = derivePipelineValidation({
    structuralErrors: [], answersOk: false, evidenceOk: false, solverPassed: true,
  });
  assert.equal(noModel.validationStatus, 'FAILED');
  assert.equal(noModel.validationFindings.answersOk, false);
  assert.equal(noModel.validationFindings.evidenceOk, false);
});

test('pipeline: no hardcoded PASSED remains', () => {
  const src = read('src/server/contentPipeline/pipelineService.ts');
  assert.ok(!src.includes("validationStatus: 'PASSED',"), 'all three hardcoded PASSED removed');
  assert.ok(src.includes('t1Validation.validationStatus'));
  assert.ok(src.includes('t2Validation.validationStatus'));
  assert.ok(src.includes('speakingValidation.validationStatus'));
});

/* ---------------- (3) vocab honest labels ---------------- */

test('vocab: beginner/empty is not assessed, never Band 6.0', () => {
  const board = read('src/components/vocab/VocabLearnerBoard.tsx');
  assert.ok(!board.includes('Band 6.0+'));
  assert.ok(board.includes('Not assessed yet — building'));
  const quiz = read('src/components/vocab/SavedVocabBanglaQuiz.tsx');
  assert.ok(!quiz.includes("return 'Band 6.0'"));
  assert.ok(quiz.includes("if (quizPool.length === 0) return 'Not assessed yet';"));
});

/* ---------------- (4) client deadline adoption ---------------- */

async function withExamServer(
  nowRef: { now: number },
  run: (fetchImpl: typeof fetch) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/api', createExamSessionRouter({
    now: () => nowRef.now,
    store: createMemoryExamDeadlineStore(),
  }));
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;
  const fetchImpl = ((input: any, init?: any) =>
    fetch(`${base}${String(input)}`, init)) as typeof fetch;
  try {
    await run(fetchImpl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('deadline client: stage entry requests token; refresh re-request cannot extend', async () => {
  const clock = { now: 1_800_000_000_000 };
  await withExamServer(clock, async (fetchImpl) => {
    const first = await requestStageDeadline({
      sessionId: 'cd_test_1', stage: 'reading', setId: 'set-1',
      durationSec: 3600, localDeadlineAt: clock.now + 3600_000,
      fetchImpl, authHeaders: noAuth, now: () => clock.now,
    });
    assert.equal(first.source, 'server');
    assert.ok(first.token);
    assert.equal(first.deadlineAt, clock.now + 3600_000);
    assert.equal(first.reused, false);

    // Refresh 10 minutes later: same sessionId+stage => same deadline.
    clock.now += 10 * 60_000;
    const refreshed = await requestStageDeadline({
      sessionId: 'cd_test_1', stage: 'reading', setId: 'set-1',
      durationSec: 3600, localDeadlineAt: first.clientDeadlineAt,
      fetchImpl, authHeaders: noAuth, now: () => clock.now,
    });
    assert.equal(refreshed.reused, true);
    assert.equal(refreshed.token, first.token);
    assert.equal(refreshed.deadlineAt, first.deadlineAt, 'refresh must not extend');
    assert.equal(
      adoptGrantDeadline(clock.now + 3600_000, refreshed),
      first.clientDeadlineAt,
      'adoption takes the earlier (server) deadline over a tampered local one'
    );

    // On-time submission presents the token and verifies.
    const verdict = await verifyStageSubmission({ grant: refreshed, fetchImpl, authHeaders: noAuth });
    assert.equal(verdict.ok, true);
    assert.equal(verdict.reason, 'on_time');

    // Past deadline + grace, judged by the server clock.
    clock.now = first.deadlineAt + 121_000;
    const late = await verifyStageSubmission({ grant: refreshed, fetchImpl, authHeaders: noAuth });
    assert.equal(late.ok, false);
    assert.equal(late.reason, 'past_deadline');
    assert.ok((late.lateBySec ?? 0) >= 121);
  });
});

test('deadline client: offline/401 fallback is labelled and never extends the persisted deadline', async () => {
  const localDeadlineAt = 1_800_000_000_000;
  const offline = await requestStageDeadline({
    sessionId: 'cd_test_2', stage: 'writing', durationSec: 3600,
    localDeadlineAt,
    fetchImpl: (async () => { throw new Error('offline'); }) as typeof fetch,
    authHeaders: noAuth, now: () => localDeadlineAt - 1000,
  });
  assert.equal(offline.source, 'offline-fallback');
  assert.equal(offline.token, null);
  assert.equal(offline.clientDeadlineAt, localDeadlineAt, 'fallback reuses persisted deadline');
  assert.match(deadlineSourceLabel(offline), /offline fallback.*not server-verified/);

  const unauth = await requestStageDeadline({
    sessionId: 'cd_test_2', stage: 'writing', durationSec: 3600,
    localDeadlineAt,
    fetchImpl: (async () => new Response('{}', { status: 401 })) as typeof fetch,
    authHeaders: noAuth, now: () => localDeadlineAt - 1000,
  });
  assert.equal(unauth.source, 'offline-fallback');
  assert.equal(unauth.clientDeadlineAt, localDeadlineAt);

  const verdict = await verifyStageSubmission({ grant: offline, authHeaders: noAuth });
  assert.equal(verdict.ok, null, 'no token = unverified, never on-time');
  assert.equal(verdict.reason, 'no_token');
});

test('deadline client: merge keeps earliest server grant; server supersedes fallback', () => {
  const base: ExamDeadlineGrant = {
    stage: 'listening', sessionId: 's1', token: 't1', source: 'server',
    deadlineAt: 1000, clientDeadlineAt: 1000, issuedAt: 0, reused: false,
  };
  const later = { ...base, token: 't2', deadlineAt: 2000, clientDeadlineAt: 2000 };
  assert.equal(mergeDeadlineGrant(base, later).token, 't1');
  const fallback: ExamDeadlineGrant = {
    ...base, token: null, source: 'offline-fallback', deadlineAt: 500, clientDeadlineAt: 500,
  };
  assert.equal(mergeDeadlineGrant(fallback, base).source, 'server');
  assert.equal(mergeDeadlineGrant(base, fallback).source, 'server');
  assert.equal(adoptGrantDeadline(null, base), 1000);
  assert.equal(adoptGrantDeadline(800, base), 800, 'late grant never grants extra time');
});

test('deadline grants persist with the CD session; foreign/tokenless grants are not trusted', () => {
  const map = new Map<string, string>();
  const storage: KeyValueStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
  const session = createCdExamSession({
    sessionId: 'cd_persist_1', standaloneSkill: false, selectedSetIdx: 0,
    setId: 'set-1', now: 1_800_000_000_000, firstStageDurationSec: 1800,
  });
  session.deadlineGrants = {
    listening: {
      stage: 'listening', sessionId: 'cd_persist_1', token: 'cde1.x.y',
      source: 'server', deadlineAt: 1_800_001_800_000,
      clientDeadlineAt: 1_800_001_800_000, issuedAt: 1_800_000_000_000, reused: false,
    },
    reading: {
      stage: 'reading', sessionId: 'someone-else', token: 'cde1.x.y',
      source: 'server', deadlineAt: 1_800_001_800_000,
      clientDeadlineAt: 1_800_001_800_000, issuedAt: 1_800_000_000_000, reused: false,
    },
    writing: {
      stage: 'writing', sessionId: 'cd_persist_1', token: null,
      source: 'server', deadlineAt: 1_800_001_800_000,
      clientDeadlineAt: 1_800_001_800_000, issuedAt: null, reused: false,
    },
  };
  assert.equal(saveCdExamSession(storage, 'k', session), true);
  const loaded = loadCdExamSession(storage, 'k');
  assert.equal(loaded?.deadlineGrants?.listening?.source, 'server');
  assert.equal(loaded?.deadlineGrants?.reading, undefined, 'foreign-session grant dropped');
  assert.equal(loaded?.deadlineGrants?.writing?.source, 'offline-fallback', 'tokenless server claim downgraded');
});

test('CD exam component adopts server deadlines in strict mode only (Practice separate)', () => {
  const src = read('src/components/cdielts/CDIELTSExamMode.tsx');
  assert.ok(src.includes('requestStageDeadline({'), 'requests on stage entry');
  assert.ok(src.includes("verifyStageDeadline('listening')"));
  assert.ok(src.includes("verifyStageDeadline('reading')"));
  assert.ok(src.includes("verifyStageDeadline('writing')"));
  assert.ok(src.includes('stage === examStageRef.current'), 'final submit includes current stage');
  assert.ok(src.includes('await verifyStageDeadline(stage)'), 'final submit awaits verdicts before scoring');
  assert.ok(
    src.includes('if (!isStrictExam || hasSubmittedRef.current) return;'),
    'stage-entry request gated to strict CD'
  );
  assert.ok(src.includes('if (!isStrictExam) return Promise.resolve(null);'), 'verify gated to strict CD');
  assert.ok(src.includes('deadlineSourceLabel(deadlineGrants[examStage])'), 'source labelled in header');
  assert.ok(src.includes('data-testid="cd-deadline-verification"'), 'verdict labelled in results');
  const client = read('src/services/examDeadlineClient.ts');
  assert.ok(client.includes("fetchImpl('/api/exam-session'"));
  assert.ok(client.includes("fetchImpl('/api/exam-session/verify-submission'"));
});
