import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CD_STAGE_ORDER,
  completeStage,
  computeOverallFromAssessed,
  createCdExamSession,
  ensureStageDeadline,
  loadCdExamSession,
  parseCdExamSession,
  remainingSecFromAbsoluteDeadline,
  resolveRestoredSession,
  saveCdExamSession,
  skipSpeakingStage,
  untouchedSkills,
  type CdExamSessionState,
  type KeyValueStorage,
} from '../../lib/cdExamSession.ts';
import {
  issueExamSessionToken,
  resolveExamSessionSecret,
  verifyExamSessionToken,
  verifySubmissionDeadline,
} from '../routes/examSessionRoutes.ts';

const NOW = 1_800_000_000_000;

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function freshSession(): CdExamSessionState {
  return createCdExamSession({
    sessionId: 'cd_test_1',
    standaloneSkill: false,
    selectedSetIdx: 2,
    setId: 'set-3',
    now: NOW,
    firstStageDurationSec: 1800,
  });
}

test('session persists full sequencing state and restores it exactly', () => {
  const storage = memoryStorage();
  let s = freshSession();
  s = {
    ...s,
    answers: { '1': 'library', '41': 'True' },
    task1Essay: 'The chart shows…',
    flaggedQuestions: [3, 44],
  };
  s = completeStage(s, 'listening', { now: NOW + 60_000 });
  s = ensureStageDeadline(s, 'reading', 3600, NOW + 60_000);
  assert.equal(saveCdExamSession(storage, 'k', s), true);

  const restored = loadCdExamSession(storage, 'k');
  assert.ok(restored);
  assert.equal(restored.stage, 'reading');
  assert.deepEqual(restored.sectionOrder, [...CD_STAGE_ORDER]);
  assert.deepEqual(restored.completedSections, ['listening']);
  assert.deepEqual(restored.lockedSections, ['listening']);
  assert.equal(restored.answers['1'], 'library');
  assert.equal(restored.task1Essay, 'The chart shows…');
  assert.equal(restored.startedAt, NOW);
  assert.equal(restored.deadlines.listening, NOW + 1800_000);
  assert.equal(restored.deadlines.reading, NOW + 60_000 + 3600_000);
});

test('refresh into a completed section is repaired to the first open stage', () => {
  // The audit bug: stored stage Listening although Listening is finished
  // and locked — it must never become editable again.
  const raw = {
    ...freshSession(),
    stage: 'listening',
    completedSections: ['listening'],
    lockedSections: ['listening'],
  };
  const parsed = parseCdExamSession(JSON.parse(JSON.stringify(raw)));
  assert.ok(parsed);
  assert.equal(parsed.stage, 'reading');
  assert.deepEqual(parsed.lockedSections, ['listening']);
});

test('malformed persisted sessions are rejected, junk fields sanitised', () => {
  assert.equal(parseCdExamSession(null), null);
  assert.equal(parseCdExamSession({ version: 2, mode: 'cd_exam' }), null);
  assert.equal(parseCdExamSession('nope'), null);
  const parsed = parseCdExamSession({
    ...freshSession(),
    deadlines: { listening: 'soon', reading: -5, writing: NOW + 1000 },
    answers: { '1': 'ok', '2': 42 },
    speakingBand: 42,
  });
  assert.ok(parsed);
  assert.deepEqual(parsed.deadlines, { writing: NOW + 1000 });
  assert.deepEqual(parsed.answers, { '1': 'ok' });
  assert.equal(parsed.speakingBand, null);
});

test('deadlines are absolute: re-entry/refresh/tab-sleep never extends them', () => {
  let s = freshSession();
  const deadline = s.deadlines.listening;
  // Re-entering an hour later returns the same deadline, not now+duration.
  s = ensureStageDeadline(s, 'listening', 1800, NOW + 3600_000);
  assert.equal(s.deadlines.listening, deadline);
  assert.equal(remainingSecFromAbsoluteDeadline(deadline, NOW + 600_000), 1200);
  assert.equal(remainingSecFromAbsoluteDeadline(deadline, NOW + 9999_000), 0);
});

test('deadline expired while away locks + auto-advances the section', () => {
  let s = freshSession();
  s = { ...s, answers: { '1': 'x' } };
  const { state, expiredStage, sequenceComplete } = resolveRestoredSession(
    s,
    NOW + 1801_000
  );
  assert.equal(expiredStage, 'listening');
  assert.equal(sequenceComplete, false);
  assert.equal(state.stage, 'reading');
  assert.deepEqual(state.completedSections, ['listening']);
  assert.deepEqual(state.expiredSections, ['listening']);
  assert.deepEqual(state.lockedSections, ['listening']);
});

test('final stage expiry while away completes the sequence for auto-submit', () => {
  let s = freshSession();
  s = completeStage(s, 'listening', { now: NOW });
  s = completeStage(s, 'reading', { now: NOW });
  s = completeStage(s, 'writing', { now: NOW });
  s = ensureStageDeadline(s, 'speaking', 1200, NOW);
  const { state, expiredStage, sequenceComplete } = resolveRestoredSession(
    s,
    NOW + 1201_000
  );
  assert.equal(expiredStage, 'speaking');
  assert.equal(sequenceComplete, true);
  assert.equal(state.speakingOutcome, 'expired');
});

test('early Finish: untouched skills are Unassessed, expired/current are assessed', () => {
  // Candidate still in Listening, nothing else touched.
  let s = freshSession();
  assert.deepEqual(
    untouchedSkills(s, { listeningAnswered: 5, readingAnswered: 0, writingHasText: false }),
    ['reading', 'writing', 'speaking']
  );
  // Listening expired blank, now in Reading: Listening was presented,
  // so it is assessed even with zero answers — never "untouched".
  s = completeStage(s, 'listening', { expired: true, now: NOW + 1800_000 });
  assert.deepEqual(
    untouchedSkills(s, { listeningAnswered: 0, readingAnswered: 0, writingHasText: false }),
    ['writing', 'speaking']
  );
  // Writing text exists (restored draft): Writing is not untouched.
  assert.deepEqual(
    untouchedSkills(s, { listeningAnswered: 0, readingAnswered: 0, writingHasText: true }),
    ['speaking']
  );
});

test('overall averages assessed skills only and labels partial', () => {
  const partial = computeOverallFromAssessed({
    bands: { listening: 7, reading: null, writing: null, speaking: null },
    expected: CD_STAGE_ORDER,
    unassessed: ['reading', 'writing', 'speaking'],
  });
  assert.equal(partial.overallBand, 7); // not dragged toward 0
  assert.equal(partial.isPartial, true);
  assert.deepEqual(partial.unassessedSkills, ['reading', 'writing', 'speaking']);

  const lrw = computeOverallFromAssessed({
    bands: { listening: 6.5, reading: 7, writing: 6, speaking: null },
    expected: CD_STAGE_ORDER,
    unassessed: ['speaking'],
  });
  assert.equal(lrw.overallBand, 6.5); // 19.5/3
  assert.equal(lrw.isPartial, true);

  const full = computeOverallFromAssessed({
    bands: { listening: 7, reading: 7, writing: 6.5, speaking: 7.5 },
    expected: CD_STAGE_ORDER,
    unassessed: [],
  });
  assert.equal(full.overallBand, 7);
  assert.equal(full.isPartial, false);

  const none = computeOverallFromAssessed({
    bands: {},
    expected: CD_STAGE_ORDER,
    unassessed: [...CD_STAGE_ORDER],
  });
  assert.equal(none.overallBand, null);
});

test('skipping Speaking marks it unassessed and returns to results', () => {
  let s = freshSession();
  s = completeStage(s, 'listening', { now: NOW });
  s = completeStage(s, 'reading', { now: NOW });
  s = completeStage(s, 'writing', { now: NOW });
  assert.equal(s.stage, 'speaking');
  s = skipSpeakingStage(s, NOW + 1000);
  assert.equal(s.speakingOutcome, 'skipped');
  assert.deepEqual(s.unassessedSkills, ['speaking']);
});

test('server token: issue + verify round-trip carries absolute deadline', () => {
  const secret = 'test-secret-at-least-32-characters-long';
  const { token, claims } = issueExamSessionToken({
    secret,
    now: NOW,
    durationSec: 3600,
    stage: 'reading',
    sessionId: 'cd_test_1',
    subject: 'user-1',
    setId: 'set-3',
  });
  assert.equal(claims.deadlineAt, NOW + 3600_000);
  const verified = verifyExamSessionToken(token, { secret, now: NOW + 1000 });
  assert.deepEqual(verified, claims);
});

test('server token: forged/extended deadline and wrong secret are rejected', () => {
  const secret = 'test-secret-at-least-32-characters-long';
  const { token } = issueExamSessionToken({
    secret,
    now: NOW,
    durationSec: 60,
    stage: 'listening',
    sessionId: 'cd_test_1',
  });
  assert.equal(verifyExamSessionToken(token, { secret: 'wrong-secret-wrong-secret-wrong', now: NOW }), null);
  // Candidate edits the payload to extend the deadline: signature breaks.
  const [prefix, payloadB64, sig] = token.split('.');
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  payload.deadlineAt += 3600_000;
  const forged = `${prefix}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
  assert.equal(verifyExamSessionToken(forged, { secret, now: NOW }), null);
  assert.equal(verifyExamSessionToken('cde1.junk.junk', { secret, now: NOW }), null);
  assert.equal(verifyExamSessionToken(null, { secret, now: NOW }), null);
});

test('submission deadline: on time, within grace, and past deadline+grace', () => {
  const secret = 'test-secret-at-least-32-characters-long';
  const { token, claims } = issueExamSessionToken({
    secret,
    now: NOW,
    durationSec: 1800,
    stage: 'writing',
    sessionId: 'cd_test_1',
  });
  const onTime = verifySubmissionDeadline(token, { secret, now: claims.deadlineAt - 1000 });
  assert.deepEqual([onTime.ok, onTime.reason], [true, 'on_time']);
  const grace = verifySubmissionDeadline(token, {
    secret,
    now: claims.deadlineAt + 60_000,
    graceSec: 120,
  });
  assert.deepEqual([grace.ok, grace.reason, grace.lateBySec], [true, 'within_grace', 60]);
  const late = verifySubmissionDeadline(token, {
    secret,
    now: claims.deadlineAt + 121_000,
    graceSec: 120,
  });
  assert.deepEqual([late.ok, late.reason], [false, 'past_deadline']);
  const invalid = verifySubmissionDeadline('garbage', { secret, now: NOW });
  assert.deepEqual([invalid.ok, invalid.reason], [false, 'invalid_token']);
});

test('exam-session secret resolution follows the env fallback pattern', () => {
  const explicit = resolveExamSessionSecret({
    EXAM_SESSION_SECRET: 'e'.repeat(40),
  } as NodeJS.ProcessEnv);
  assert.equal(explicit, 'e'.repeat(40));
  const derivedA = resolveExamSessionSecret({
    SESSION_SECRET: 's'.repeat(40),
  } as NodeJS.ProcessEnv);
  const derivedB = resolveExamSessionSecret({
    SESSION_SECRET: 's'.repeat(40),
  } as NodeJS.ProcessEnv);
  assert.equal(derivedA, derivedB); // deterministic across restarts
  assert.notEqual(derivedA, 's'.repeat(40)); // domain-separated
  const fromProvider = resolveExamSessionSecret({
    GEMINI_API_KEY: 'g'.repeat(24),
  } as NodeJS.ProcessEnv);
  assert.ok(fromProvider.length >= 32);
});

test('component wiring: Speaking tab cannot abandon a strict mock', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/components/cdielts/CDIELTSExamMode.tsx'),
    'utf-8'
  );
  // Strict Speaking tab is sequence-gated, not a navigation away.
  assert.match(src, /Speaking is stage 4 of this mock/);
  assert.match(src, /cd-speaking-stage/);
  assert.match(src, /saveCdExamSession\(/);
  assert.match(src, /cd-untouched-warning/);
  assert.match(src, /Unassessed — not scored/);
});
