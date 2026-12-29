import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOCK_EXAM_SETS } from '../../data/mockExams';
import {
  buildTestPaperCards, filterCardsByTrack, paperHistory,
  resumeTargetFromSession, LIBRARY_SKILLS,
} from '../../lib/testPaperLibrary';
import type { ExamHistoryRecord } from '../../types';

const rec = (p: Partial<ExamHistoryRecord>): ExamHistoryRecord => ({
  id: Math.random().toString(), timestamp: 1, wordCount: 0,
  submissionType: 'manual', correctCount: 0, totalQuestions: 80, ...p,
});

test('library cards: honest counts from the 6 real original sets, no Cambridge book labels', () => {
  const cards = buildTestPaperCards(MOCK_EXAM_SETS, []);
  assert.equal(cards.length, MOCK_EXAM_SETS.length);
  assert.equal(cards.length, 6);
  for (const c of cards) {
    assert.ok(!/cambridge\s*(ielts\s*)?\d/i.test(c.label + c.title), c.label);
    assert.ok(c.listeningQuestions > 0 && c.readingQuestions > 0);
    assert.equal(c.done, false);
    assert.equal(c.bestOverallBand, null);
  }
  assert.equal(filterCardsByTrack(cards, 'Academic').length, 5);
  assert.equal(filterCardsByTrack(cards, 'General Training').length, 1);
  assert.equal(filterCardsByTrack(cards, 'All').length, 6);
});

test('done/best only from records stamped with that paper', () => {
  const id = MOCK_EXAM_SETS[0].id;
  const h = [
    rec({ setId: id, overallBand: 6.5, timestamp: 10 }),
    rec({ setId: id, overallBand: 7.0, timestamp: 20 }),
    rec({ overallBand: 9.0, timestamp: 30 }), // legacy, no setId — never guessed
    rec({ setId: 'other', overallBand: 8.5, timestamp: 40 }),
  ];
  assert.deepEqual(paperHistory(h, id), { attempts: 2, bestOverallBand: 7.0, lastAttemptAt: 20 });
});

test('resume target from persisted CD session; finished/garbage = null', () => {
  const live = JSON.stringify({
    mode: 'cd_exam', stage: 'reading', setId: 'practice-16',
    standaloneSkill: false, sectionOrder: ['listening', 'reading', 'writing', 'speaking'],
    completedSections: ['listening'], unassessedSkills: [],
  });
  assert.deepEqual(resumeTargetFromSession(live),
    { setId: 'practice-16', stage: 'reading', standaloneSkill: false });
  const done = JSON.stringify({
    mode: 'cd_exam', stage: 'speaking', sectionOrder: ['listening'],
    completedSections: ['listening'], unassessedSkills: [],
  });
  assert.equal(resumeTargetFromSession(done), null);
  assert.equal(resumeTargetFromSession('nope'), null);
  assert.equal(resumeTargetFromSession(null), null);
});

test('practice help routes exist and exam/practice stay separate in UI wiring', () => {
  for (const s of LIBRARY_SKILLS) assert.match(s.practicePath, /^\/practice\/\w+\/practice$/);
  const page = readFileSync('src/components/pages/MockTestPage.tsx', 'utf8');
  assert.match(page, /TestPaperLibrary/);
  assert.match(page, /onStartExam=\{\(mode, setId\)/);
  const lib = readFileSync('src/components/practice/TestPaperLibrary.tsx', 'utf8');
  assert.match(lib, /CD Exam Mock Test/);
  assert.match(lib, /Practice \(with help\)/);
  assert.match(lib, /Not copied Cambridge/);
  const exam = readFileSync('src/components/cdielts/CDIELTSExamMode.tsx', 'utf8');
  assert.match(exam, /setId: currentSet\?\.id/);
});
