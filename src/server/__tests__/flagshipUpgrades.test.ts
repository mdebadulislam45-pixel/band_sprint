import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPracticePaper } from '../../data/practicePapers10to21';
import { getSpeakerProfile, parseDialogueTurns } from '../../utils/multiSpeakerAudio';
import {
  mergeSmartPracticeState,
  sanitizeSmartPracticeState,
} from '../../utils/smartPracticeSyncStore';

test('Volume 21 Tests 1-4 cover 12 completely distinct Listening & Reading sections with zero duplicates', () => {
  for (const skill of ['listening', 'reading'] as const) {
    const titles: string[] = [];
    for (const testNum of [1, 2, 3, 4] as const) {
      const paper = buildPracticePaper(21, 'Academic', testNum, skill);
      assert.equal(paper.sections.length, 3);
      for (const sec of paper.sections) {
        const cleanTitle = sec.title.replace(/^(Part|Passage)\s+\d+:\s*/i, '');
        titles.push(cleanTitle);
      }
    }
    assert.equal(titles.length, 12);
    assert.equal(
      new Set(titles).size,
      12,
      `Expected 12 unique ${skill} titles in Vol 21 Tests 1-4, got: ${titles.join(', ')}`
    );
  }
});

test('parseDialogueTurns splits multi-speaker lines and assigns contrasting speaker profiles', () => {
  const sample = buildPracticePaper(21, 'Academic', 1, 'listening').sections[0].contentText;
  const turns = parseDialogueTurns(sample);
  assert.ok(turns.length >= 3, 'Expected multi-turn dialogue script');

  const speakers = Array.from(new Set(turns.map((t) => t.speaker)));
  if (speakers.length >= 2) {
    const p0 = getSpeakerProfile(speakers[0], speakers);
    const p1 = getSpeakerProfile(speakers[1], speakers);
    assert.notEqual(p0.pitch, p1.pitch, 'Speakers should have distinct pitch profiles');
    assert.notEqual(p0.voiceOffset, p1.voiceOffset, 'Speakers should use distinct voice slots');
  }
});

test('sanitizeSmartPracticeState strictly enforces Firestore payload bounds', () => {
  const bigSm2: Record<string, unknown> = {};
  for (let i = 0; i < 150; i++) {
    bigSm2[`spelling:w${i}`] = {
      id: `w${i}`,
      kind: 'spelling',
      label: `word${i}`,
      repetitions: 2,
      intervalDays: 3,
      easeFactor: 2.5,
      dueAt: 1000,
      lastReviewedAt: 900,
      lapses: 0,
    };
  }
  const cleaned = sanitizeSmartPracticeState({
    practiceAttempts: Array.from({ length: 60 }, (_, i) => ({
      paperId: `p_${i}`,
      label: `L ${i}`,
      correct: 8,
      total: 12,
      band: 6.5,
      completedAt: 1000 + i,
    })),
    byobAttempts: Array.from({ length: 45 }, (_, i) => ({
      id: `b_${i}`,
      volume: 20,
      testNumber: 1,
      module: 'listening',
      answeredCount: 40,
      correctCount: 30,
      bandScore: 7,
      durationSeconds: 1800,
      flaggedCount: 2,
      completedAt: 2000 + i,
    })),
    typeWiseStats: {
      tfng: { typeId: 'tfng', attempts: 5, correct: 4, totalSeconds: 120, lastPracticedAt: 100 },
      invalid_type: { typeId: 'invalid_type', attempts: 99, correct: 99, totalSeconds: 1, lastPracticedAt: 1 },
    },
    sm2Records: bigSm2,
    updatedAt: 5000,
  });

  assert.equal(cleaned.practiceAttempts.length, 40);
  assert.equal(cleaned.byobAttempts.length, 30);
  assert.equal(Object.keys(cleaned.typeWiseStats).length, 1);
  assert.equal(Object.keys(cleaned.sm2Records).length, 120);
});

test('mergeSmartPracticeState deduplicates attempts and keeps newest SM-2 & max Type-Wise stats', () => {
  const local = sanitizeSmartPracticeState({
    practiceAttempts: [
      { paperId: 'p1', label: 'Vol 21', correct: 9, total: 12, band: 7.0, completedAt: 100 },
    ],
    byobAttempts: [
      {
        id: 'b1',
        volume: 20,
        testNumber: 1,
        module: 'listening',
        answeredCount: 40,
        correctCount: 30,
        bandScore: 7,
        durationSeconds: 1500,
        flaggedCount: 1,
        completedAt: 100,
      },
    ],
    typeWiseStats: {
      tfng: { typeId: 'tfng', attempts: 4, correct: 2, totalSeconds: 60, lastPracticedAt: 100 },
    },
    sm2Records: {
      'spelling:necessary': {
        id: 'necessary',
        kind: 'spelling',
        label: 'necessary',
        repetitions: 1,
        intervalDays: 1,
        easeFactor: 2.5,
        dueAt: 500,
        lastReviewedAt: 200,
        lapses: 0,
      },
    },
    updatedAt: 200,
  });

  const merged = mergeSmartPracticeState(local, {
    practiceAttempts: [
      { paperId: 'p1', label: 'Vol 21', correct: 9, total: 12, band: 7.0, completedAt: 100 },
      { paperId: 'p2', label: 'Vol 20', correct: 10, total: 12, band: 7.5, completedAt: 300 },
    ],
    byobAttempts: [
      {
        id: 'b1',
        volume: 20,
        testNumber: 1,
        module: 'listening',
        answeredCount: 40,
        correctCount: 30,
        bandScore: 7,
        durationSeconds: 1500,
        flaggedCount: 1,
        completedAt: 100,
      },
    ],
    typeWiseStats: {
      tfng: { typeId: 'tfng', attempts: 6, correct: 5, totalSeconds: 90, lastPracticedAt: 300 },
    },
    sm2Records: {
      'spelling:necessary': {
        id: 'necessary',
        kind: 'spelling',
        label: 'necessary',
        repetitions: 3,
        intervalDays: 7,
        easeFactor: 2.6,
        dueAt: 900,
        lastReviewedAt: 400,
        lapses: 0,
      },
    },
    updatedAt: 400,
  });

  assert.equal(merged.practiceAttempts.length, 2);
  assert.equal(merged.practiceAttempts[0].paperId, 'p2');
  assert.equal(merged.byobAttempts.length, 1);
  assert.equal(merged.typeWiseStats.tfng?.attempts, 6);
  assert.equal(merged.typeWiseStats.tfng?.correct, 5);
  assert.equal(merged.sm2Records['spelling:necessary']?.intervalDays, 7);
});

test('Full 40-Q mode generates 40 unique sequential questions for Listening (4x10) and Reading (13+13+14)', () => {
  const fullL = buildPracticePaper(21, 'Academic', 1, 'listening', { fullLength: true });
  assert.equal(fullL.sections.length, 4);
  assert.equal(fullL.totalQuestions, 40);
  assert.deepEqual(
    fullL.sections.map((s) => s.questions.length),
    [10, 10, 10, 10]
  );
  const allLIds = fullL.sections.flatMap((s) => s.questions.map((q) => q.id));
  assert.equal(new Set(allLIds).size, 40);

  const fullR = buildPracticePaper(21, 'Academic', 1, 'reading', { fullLength: true });
  assert.equal(fullR.sections.length, 3);
  assert.equal(fullR.totalQuestions, 40);
  assert.deepEqual(
    fullR.sections.map((s) => s.questions.length),
    [13, 13, 14]
  );
  const allRIds = fullR.sections.flatMap((s) => s.questions.map((q) => q.id));
  assert.equal(new Set(allRIds).size, 40);
});

test('General Training Reading serves distinct GT notices/workplace passages separate from Academic Reading', () => {
  const ac = buildPracticePaper(20, 'Academic', 1, 'reading');
  const gt = buildPracticePaper(20, 'General Training', 1, 'reading');
  assert.notEqual(ac.sections[0].title, gt.sections[0].title);
  assert.match(gt.sections[0].title, /^Section 1:/);
  assert.match(ac.sections[0].title, /^Passage 1:/);
});

test('getVolumeCompanionPrompts provides Writing Task 1/2 and Speaking cue cards for Volumes 10-21', async () => {
  const { getVolumeCompanionPrompts } = await import('../../data/volumePrompts10to21');
  for (let vol = 10; vol <= 21; vol++) {
    const p = getVolumeCompanionPrompts(vol);
    assert.equal(p.volume, vol);
    assert.ok(p.writingTask1Academic.length > 20);
    assert.ok(p.writingTask1General.length > 20);
    assert.ok(p.writingTask2.length > 20);
    assert.ok(p.speakingPart2CueCard.length > 15);
    assert.equal(p.speakingPart2Bullets.length, 4);
  }
});

test('sanitizeSmartPracticeState & mergeSmartPracticeState cap paperDrafts at 8 and keep newest drafts + lastSelection', () => {
  const manyDrafts: Record<string, unknown> = {};
  for (let i = 1; i <= 11; i++) {
    const key = `paper_${10 + i}_ac_t1_listening_40`;
    manyDrafts[key] = {
      paperId: `paper_${10 + i}_ac_t1_listening`,
      volume: 10 + i,
      edition: 'Academic',
      testNumber: 1,
      skill: 'listening',
      fullLength: true,
      answers: { q1: `v${i}` },
      updatedAt: i * 100,
    };
  }

  const local = sanitizeSmartPracticeState({
    paperDrafts: manyDrafts,
    lastSelection: {
      volume: 19,
      edition: 'Academic',
      testNumber: 2,
      skill: 'listening',
      fullLength: true,
      updatedAt: 500,
    },
    updatedAt: 1000,
  });

  assert.equal(Object.keys(local.paperDrafts).length, 8);
  assert.equal(local.lastSelection?.volume, 19);

  const merged = mergeSmartPracticeState(local, {
    paperDrafts: {
      paper_21_ac_t1_listening_40: {
        paperId: 'paper_21_ac_t1_listening',
        volume: 21,
        edition: 'Academic',
        testNumber: 1,
        skill: 'listening',
        fullLength: true,
        answers: { q1: 'remote_newer', q2: 'second' },
        updatedAt: 99999,
      },
    },
    lastSelection: {
      volume: 21,
      edition: 'Academic',
      testNumber: 1,
      skill: 'listening',
      fullLength: true,
      updatedAt: 99999,
    },
    updatedAt: 99999,
  });

  assert.equal(merged.paperDrafts.paper_21_ac_t1_listening_40.answers.q1, 'remote_newer');
  assert.equal(merged.paperDrafts.paper_21_ac_t1_listening_40.answeredCount, 2);
  assert.equal(merged.lastSelection?.volume, 21);
  assert.ok(Object.keys(merged.paperDrafts).length <= 8);
});
