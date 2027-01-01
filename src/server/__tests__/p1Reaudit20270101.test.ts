import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Server } from 'node:http';
import {
  applyVaultTombstones,
  mergeMistakeItems,
  mergeVaultTombstones,
  mistakeTombstoneKey,
} from '../../utils/vaultStorage';
import type { MistakeItem } from '../../types';
import {
  mergeActiveLabDrafts,
  sanitizeActiveLabDrafts,
} from '../../services/adaptivePreferencesStore';
import {
  applyPaperDraftTombstones,
  mergePaperDraftTombstones,
  sanitizePaperDraftTombstones,
} from '../../utils/smartTestProgress';
import {
  mergeSmartPracticeState,
  sanitizeSmartPracticeState,
} from '../../utils/smartPracticeSyncStore';
import { mergeAchievementsState } from '../../services/achievementService';
import { mergeStudyStatePayload } from '../../utils/studyStateMerge';
import { VERIFIED_PUBLIC_DRILLS_SEED } from '../../data/verifiedPublicDrillsSeed';
import {
  deadlineEnforcement,
  summarizeDeadlineEnforcement,
  type ExamDeadlineVerdict,
} from '../../services/examDeadlineClient.ts';
import {
  createExamSessionRouter,
  createMemoryExamDeadlineStore,
} from '../routes/examSessionRoutes.ts';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

function mistake(overrides: Partial<MistakeItem>): MistakeItem {
  return {
    id: 'm1',
    timestamp: 1000,
    module: 'reading',
    title: 'TFNG trap',
    prompt: 'Statement about rewilding projects.',
    questionType: 'True / False / Not Given',
    userAnswer: 'TRUE',
    correctAnswer: 'FALSE',
    explanation: 'Contradicts the passage.',
    mastered: false,
    status: 'unresolved',
    repetition: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    nextReviewAt: 1000,
    updatedAt: 1000,
    ...overrides,
  } as MistakeItem;
}

/* ---------------- P1-2 vault tombstones ---------------- */

test('vault tombstone: deleted record does not resurrect from a stale device', () => {
  const item = mistake({ id: 'gone', updatedAt: 1000 });
  const tombstones = [{ id: 'gone', deletedAt: 5000, dedupeKey: mistakeTombstoneKey(item) }];
  // Stale device still holds it; cloud merge must drop it.
  assert.equal(mergeMistakeItems([item], [], tombstones).length, 0);
  assert.equal(mergeMistakeItems([], [item], tombstones).length, 0);
  assert.equal(applyVaultTombstones([item], tombstones).length, 0);
});

test('vault tombstone: stale copy under a different id dies by dedupe key', () => {
  const original = mistake({ id: 'a', updatedAt: 1000 });
  const staleCopy = mistake({ id: 'b', updatedAt: 2000 });
  const merged = mergeMistakeItems([staleCopy], [], [
    { id: 'a', deletedAt: 5000, dedupeKey: mistakeTombstoneKey(original) },
  ]);
  assert.equal(merged.length, 0);
});

test('vault tombstone: genuine re-add after deletion survives', () => {
  const readded = mistake({ id: 'new', updatedAt: 9000, timestamp: 9000 });
  const merged = mergeMistakeItems([readded], [], [
    { id: 'old', deletedAt: 5000, dedupeKey: mistakeTombstoneKey(readded) },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'new');
});

test('vault tombstone: union keeps newest deletion; legacy merge without tombstones unchanged', () => {
  const merged = mergeVaultTombstones(
    [{ id: 'x', deletedAt: 100 }],
    [{ id: 'x', deletedAt: 300 }, { id: 'y', deletedAt: 200 }]
  );
  assert.equal(merged.find((t) => t.id === 'x')?.deletedAt, 300);
  assert.equal(merged.length, 2);
  // Backward compatible: no tombstones = old union behaviour.
  assert.equal(mergeMistakeItems([mistake({ id: 'a' })], [mistake({ id: 'b', prompt: 'Other.' })]).length, 2);
});

/* ---------------- P1-2 draft tombstones ---------------- */

test('active lab drafts: cleared draft stays cleared against stale copy', () => {
  const cleared = sanitizeActiveLabDrafts({
    writingTask1Draft: '',
    writingTask2Draft: 'kept essay',
    updatedAt: 5000,
    draftUpdatedAt: { writingTask1Draft: 5000, writingTask2Draft: 1000 },
  });
  const stale = sanitizeActiveLabDrafts({
    writingTask1Draft: 'old essay that was deleted',
    writingTask2Draft: 'kept essay',
    // Unrelated later edit bumped whole-state updatedAt on stale device.
    updatedAt: 9000,
    draftUpdatedAt: { writingTask1Draft: 1000, writingTask2Draft: 1000 },
  });
  const merged = mergeActiveLabDrafts(cleared, stale);
  assert.equal(merged.writingTask1Draft, '', 'deletion tombstone wins');
  assert.equal(merged.writingTask2Draft, 'kept essay');
  // Symmetric direction (transaction merge) agrees.
  assert.equal(mergeActiveLabDrafts(stale, cleared).writingTask1Draft, '');
});

test('active lab drafts: newer edit after a clear wins; legacy payloads keep old merge', () => {
  const cleared = sanitizeActiveLabDrafts({
    writingTask2Draft: '',
    updatedAt: 5000,
    draftUpdatedAt: { writingTask2Draft: 5000 },
  });
  const rewritten = sanitizeActiveLabDrafts({
    writingTask2Draft: 'brand new essay',
    updatedAt: 8000,
    draftUpdatedAt: { writingTask2Draft: 8000 },
  });
  assert.equal(mergeActiveLabDrafts(cleared, rewritten).writingTask2Draft, 'brand new essay');

  // Legacy (no stamps anywhere): empty side still falls back to the
  // non-empty copy, exactly as before tombstones existed.
  const legacyEmpty = sanitizeActiveLabDrafts({ writingTask1Draft: '', updatedAt: 5000 });
  const legacyFull = sanitizeActiveLabDrafts({ writingTask1Draft: 'legacy essay', updatedAt: 1000 });
  assert.equal(mergeActiveLabDrafts(legacyEmpty, legacyFull).writingTask1Draft, 'legacy essay');
});

test('paper draft tombstones: cleared draft does not resurrect in smart-practice merge', () => {
  const draft = {
    paperId: 'paper_21_ac_t1_reading',
    volume: 21,
    edition: 'Academic',
    testNumber: 1,
    skill: 'reading',
    fullLength: true,
    answers: { '1': 'TRUE' },
    checkedMap: {},
    flaggedMap: {},
    activeSectionIdx: 0,
    secondsLeft: 3000,
    notes: '',
    answeredCount: 1,
    totalQuestions: 40,
    updatedAt: 1000,
  };
  const key = 'paper_21_ac_t1_reading_40';
  const local = sanitizeSmartPracticeState({
    paperDrafts: {},
    paperDraftTombstones: { [key]: 5000 },
    updatedAt: 5000,
  });
  const merged = mergeSmartPracticeState(local, {
    paperDrafts: { [key]: draft },
    updatedAt: 9000,
  });
  assert.equal(merged.paperDrafts[key], undefined, 'tombstoned draft dropped');
  assert.equal(merged.paperDraftTombstones?.[key], 5000, 'tombstone retained for other devices');

  // Re-drafting after the clear (newer updatedAt) survives.
  const redrafted = mergeSmartPracticeState(local, {
    paperDrafts: { [key]: { ...draft, updatedAt: 9000 } },
    updatedAt: 9000,
  });
  assert.ok(redrafted.paperDrafts[key], 'newer draft survives its tombstone');

  assert.deepEqual(
    applyPaperDraftTombstones({ [key]: draft as never }, { [key]: 5000 }),
    {}
  );
  assert.equal(
    mergePaperDraftTombstones({ [key]: 100 }, { [key]: 300 })[key],
    300
  );
  assert.deepEqual(sanitizePaperDraftTombstones({ bad: 'x', [key]: 42 }), { [key]: 42 });
});

test('study-state merge: draft tombstones survive the transactional payload merge', () => {
  const incoming = {
    writingTask1Draft: '',
    writingTask2Draft: '',
    readingPassageId: '',
    updatedAt: 5000,
    draftUpdatedAt: { writingTask1Draft: 5000 },
  };
  const cloud = {
    writingTask1Draft: 'stale essay',
    writingTask2Draft: '',
    readingPassageId: '',
    updatedAt: 9000,
    draftUpdatedAt: { writingTask1Draft: 1000 },
  };
  const merged = mergeStudyStatePayload('activeLabDrafts', incoming, cloud) as {
    writingTask1Draft: string;
  };
  assert.equal(merged.writingTask1Draft, '');
});

test('achievements: unpin-all (newer empty list) does not resurrect pins', () => {
  const local = {
    unlockedAtById: { a: 100 },
    pinnedBadgeIds: [] as string[],
    updatedAt: 5000,
  };
  const remote = {
    unlockedAtById: { a: 100, b: 200 },
    pinnedBadgeIds: ['a'],
    updatedAt: 1000,
  };
  const merged = mergeAchievementsState(local as never, remote);
  assert.deepEqual(merged.pinnedBadgeIds, []);
  assert.equal(merged.unlockedAtById.b, 200, 'unlocks still union');
});

/* ---------------- P1-4 seed honesty ---------------- */

test('seed drills: no manufactured scores, blind-verified claims, or Editorial Board', () => {
  assert.ok(VERIFIED_PUBLIC_DRILLS_SEED.length > 0);
  for (const drill of VERIFIED_PUBLIC_DRILLS_SEED) {
    assert.equal(drill.qualityScore, 0, `${drill.id} unassessed score`);
    assert.notEqual(drill.verificationStatus, 'blind-verified', drill.id);
    assert.doesNotMatch(drill.createdBy, /Editorial Board/, drill.id);
    assert.match(drill.verificationNotes ?? '', /not independently assessed/, drill.id);
  }
  const player = read('src/components/questions/VerifiedDrillPlayer.tsx');
  assert.ok(!player.includes('Blind-Verified {drill?.qualityScore}/100'));
  assert.ok(player.includes('drillQualityLabel(drill)'));
  const bank = read('src/components/pages/QuestionBankPage.tsx');
  assert.ok(!bank.includes('{drill.qualityScore}/100'));
  const service = read('src/services/verifiedQuestionBankService.ts');
  assert.match(service, /Unassessed — no quality score/);
});

/* ---------------- P1-3 deadline enforcement decision ---------------- */

function verdict(overrides: Partial<ExamDeadlineVerdict>): ExamDeadlineVerdict {
  return {
    stage: 'reading',
    ok: true,
    reason: 'on_time',
    lateBySec: 0,
    source: 'server',
    ...overrides,
  };
}

test('deadline enforcement: late/invalid rejects, offline fallback preserved unverified', () => {
  assert.equal(deadlineEnforcement(verdict({})), 'verified');
  assert.equal(
    deadlineEnforcement(verdict({ ok: true, reason: 'within_grace', lateBySec: 30 })),
    'verified'
  );
  assert.equal(
    deadlineEnforcement(verdict({ ok: false, reason: 'past_deadline', lateBySec: 600 })),
    'rejected-late'
  );
  assert.equal(
    deadlineEnforcement(verdict({ ok: false, reason: 'invalid_token' })),
    'rejected-late'
  );
  assert.equal(
    deadlineEnforcement(
      verdict({ ok: null, reason: 'offline_unverified', source: 'offline-fallback' })
    ),
    'unverified-offline'
  );
  assert.equal(
    deadlineEnforcement(verdict({ ok: null, reason: 'no_token', source: 'offline-fallback' })),
    'unverified-offline'
  );
  assert.equal(deadlineEnforcement(null), 'unverified-offline');

  const summary = summarizeDeadlineEnforcement({
    listening: verdict({ stage: 'listening' }),
    reading: verdict({ ok: false, reason: 'past_deadline', lateBySec: 10 }),
    writing: verdict({ stage: 'writing', ok: null, reason: 'no_token', source: 'offline-fallback' }),
  });
  assert.deepEqual(summary.verifiedStages, ['listening']);
  assert.deepEqual(summary.rejectedStages, ['reading']);
  assert.deepEqual(summary.unverifiedStages, ['writing']);
});

test('deadline enforcement is wired into final submit; Practice path untouched', () => {
  const src = read('src/components/cdielts/CDIELTSExamMode.tsx');
  assert.match(src, /const handleFinalSubmit = async/);
  assert.match(src, /await Promise\.all\(\s*enteredStages\.map/);
  assert.match(src, /summarizeDeadlineEnforcement\(/);
  assert.match(src, /deadlineRejectedStages\.includes\(s\)/);
  assert.match(src, /deadlineLateSkills: deadlineRejectedStages/);
  // Strict-only gate around the await; Practice never verifies.
  assert.match(src, /if \(isStrictExam\) \{\s*const enteredStages/);
});

/* ---------------- P1-5 issuance flood + idempotency identity ---------------- */

async function withServer(
  app: express.Express,
  fn: (base: string) => Promise<void>
): Promise<void> {
  const server: Server = app.listen(0);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function postJson(base: string, pathName: string, body: unknown, user = 'alice') {
  return fetch(`${base}${pathName}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-test-user': user },
    body: JSON.stringify(body),
  });
}

function examApp(nowRef: { now: number }, rateMax = 30) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createExamSessionRouter({
      extractAuthUser: (req: any) => {
        const id = req.get('x-test-user');
        return id ? { user: { id } } : null;
      },
      now: () => nowRef.now,
      store: createMemoryExamDeadlineStore(),
      issuanceRateLimit: { max: rateMax, windowMs: 10 * 60_000 },
    })
  );
  return app;
}

test('exam issuance: 1s-token flood is rate-limited; re-issues do not count', async () => {
  const NOW = 1_800_000_000_000;
  const nowRef = { now: NOW };
  await withServer(examApp(nowRef, 3), async (base) => {
    for (let i = 0; i < 3; i += 1) {
      const res = await postJson(base, '/api/exam-session', {
        stage: 'speaking',
        sessionId: `flood-${i}`,
        durationSec: 1,
      });
      assert.equal(res.status, 200, `issuance ${i} allowed`);
    }
    // Fourth NEW issuance inside the window: flood bound.
    nowRef.now = NOW + 2000; // first tokens already expired
    const blocked = await postJson(base, '/api/exam-session', {
      stage: 'speaking',
      sessionId: 'flood-3',
      durationSec: 1,
    });
    assert.equal(blocked.status, 429);
    const blockedBody = await blocked.json();
    assert.equal(blockedBody.code, 'EXAM_SESSION_RATE_LIMIT');
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);

    // Idempotent re-issue of an existing session still works (refresh).
    const reissue = await postJson(base, '/api/exam-session', {
      stage: 'speaking',
      sessionId: 'flood-0',
      durationSec: 1,
    });
    assert.equal(reissue.status, 200);
    assert.equal((await reissue.json()).reused, true);

    // Another user has their own window.
    const other = await postJson(
      base,
      '/api/exam-session',
      { stage: 'speaking', sessionId: 'other-1', durationSec: 60 },
      'bob'
    );
    assert.equal(other.status, 200);

    // After the window passes, issuance works again.
    nowRef.now = NOW + 10 * 60_000 + 1000;
    const later = await postJson(base, '/api/exam-session', {
      stage: 'speaking',
      sessionId: 'flood-4',
      durationSec: 60,
    });
    assert.equal(later.status, 200);
  });
});

test('exam issuance: idempotency identity includes setId and duration', async () => {
  const NOW = 1_800_000_000_000;
  const nowRef = { now: NOW };
  await withServer(examApp(nowRef), async (base) => {
    const first = await (
      await postJson(base, '/api/exam-session', {
        stage: 'reading',
        sessionId: 'exam-1',
        setId: 'set-a',
        durationSec: 3600,
      })
    ).json();
    assert.equal(first.conflict, false);
    assert.equal(first.setId, 'set-a');
    assert.equal(first.durationSec, 3600);

    nowRef.now = NOW + 10 * 60_000;
    // Same identity: plain reuse, same token/deadline.
    const same = await (
      await postJson(base, '/api/exam-session', {
        stage: 'reading',
        sessionId: 'exam-1',
        setId: 'set-a',
        durationSec: 3600,
      })
    ).json();
    assert.equal(same.token, first.token);
    assert.equal(same.conflict, false);

    // Different set: conflict flagged, ORIGINAL token/deadline kept.
    const diffSet = await (
      await postJson(base, '/api/exam-session', {
        stage: 'reading',
        sessionId: 'exam-1',
        setId: 'set-b',
        durationSec: 3600,
      })
    ).json();
    assert.equal(diffSet.token, first.token, 'no new deadline minted');
    assert.equal(diffSet.deadlineAt, first.deadlineAt);
    assert.equal(diffSet.conflict, true);
    assert.equal(diffSet.code, 'EXAM_SESSION_CONFLICT');
    assert.equal(diffSet.setId, 'set-a');
    assert.equal(diffSet.requestedSetId, 'set-b');

    // Different duration: also a conflict, never an extension.
    const diffDuration = await (
      await postJson(base, '/api/exam-session', {
        stage: 'reading',
        sessionId: 'exam-1',
        setId: 'set-a',
        durationSec: 60,
      })
    ).json();
    assert.equal(diffDuration.token, first.token);
    assert.equal(diffDuration.deadlineAt, first.deadlineAt);
    assert.equal(diffDuration.conflict, true);
    assert.equal(diffDuration.durationSec, 3600);
  });
});

test('firestore rules allow optional tombstone fields, legacy docs stay valid', () => {
  const rules = read('firestore.rules');
  assert.match(rules, /'deletedAt', 'dedupeKey'/);
  assert.match(rules, /'draftUpdatedAt'/);
  assert.match(rules, /'paperDraftTombstones'/);
  const sync = read('src/services/firebaseSyncService.ts');
  assert.match(sync, /mergeMistakeItems\(local, remoteMistakes, tombstones\)/);
  assert.match(sync, /deletedAt: effectiveDeletedAt/);
});
