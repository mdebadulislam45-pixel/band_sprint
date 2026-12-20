import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  checkSingleReadingQuestion,
  clearReadingExamDraft,
  evaluateReadingExam,
  getReadingModeSets,
  loadReadingExamDraft,
  READING_EXAM_DURATION_SEC,
  saveReadingExamDraft
} from '../../utils/readingModeContent';
import { ReadingModeSelector } from '../../components/reading/ReadingModeSelector';
import { ReadingExamMockMode } from '../../components/reading/ReadingExamMockMode';
import { ReadingPracticeMode } from '../../components/reading/ReadingPracticeMode';
import { PracticePage } from '../../components/pages/PracticePage';
import { resolvePath } from '../../router/useAppRouter';

test('Shared Reading content serves all 5 sets with 3 passages and 40 ordered questions with explanations', () => {
  const sets = getReadingModeSets();
  assert.ok(sets.length >= 5, `Expected at least 5 Reading sets, got ${sets.length}`);

  for (const s of sets) {
    assert.equal(s.allQuestions.length, 40, `Expected 40 reading questions in ${s.id}`);
    assert.equal(s.parts[1].questions.length, 13, `Expected 13 questions in ${s.id} Part 1`);
    assert.equal(s.parts[2].questions.length, 13, `Expected 13 questions in ${s.id} Part 2`);
    assert.equal(s.parts[3].questions.length, 14, `Expected 14 questions in ${s.id} Part 3`);

    for (const partNum of [1, 2, 3] as const) {
      const part = s.parts[partNum];
      assert.ok(part.title.trim().length > 0, `Expected passage title in ${s.id} Part ${partNum}`);
      assert.ok(part.paragraphs.length >= 3, `Expected multiple paragraphs in ${s.id} Part ${partNum}`);
      for (const q of part.questions) {
        assert.ok(q.explanation.trim().length > 0, `Expected explanation on Q${q.id} in ${s.id}`);
      }
    }
  }

  const firstQ = sets[0].allQuestions[0];
  assert.equal(checkSingleReadingQuestion(firstQ, firstQ.correctAnswer), true);

  const evalSummary = evaluateReadingExam(
    sets[0].allQuestions,
    { [firstQ.id]: firstQ.correctAnswer },
    sets[0].format
  );
  assert.equal(evalSummary.totalQuestions, 40);
  assert.equal(evalSummary.answeredCount, 1);
  assert.equal(evalSummary.correctCount, 1);
  assert.ok(evalSummary.bandScore >= 0);
  assert.equal(READING_EXAM_DURATION_SEC, 3600);
});

test('PracticePage, ReadingModeSelector, and router keep Reading CD Exam Mock Test and Practice clearly separate', () => {
  assert.equal(resolvePath('/practice/reading'), '/practice/reading');
  assert.equal(resolvePath('/practice/reading/exam'), '/practice/reading/exam');
  assert.equal(resolvePath('/practice/reading/practice'), '/practice/reading/practice');

  const practiceHtml = renderToStaticMarkup(
    React.createElement(PracticePage, {
      onNavigate: () => {},
      onShowToast: () => {}
    })
  );
  assert.ok(practiceHtml.includes('data-testid="practice-reading-card"'));
  assert.ok(practiceHtml.includes('data-testid="practice-open-reading-exam"'));
  assert.ok(practiceHtml.includes('data-testid="practice-open-reading-practice"'));
  // Ensure Listening card remains untouched
  assert.ok(practiceHtml.includes('data-testid="practice-listening-card"'));
  assert.ok(practiceHtml.includes('data-testid="practice-open-cd-exam-mock"'));

  const selectorHtml = renderToStaticMarkup(
    React.createElement(ReadingModeSelector, {
      onSelectExamMock: () => {},
      onSelectPractice: () => {}
    })
  );
  assert.ok(selectorHtml.includes('CD Exam Mock Test'));
  assert.ok(selectorHtml.includes('Open CD Exam Mock Test'));
  assert.ok(selectorHtml.includes('Open Practice'));
});

test('Mode A (ReadingExamMockMode) enforces IELTS on Computer layout, controls, auto-save/expiry, and zero beeps/toasts/gamification', () => {
  const infoHtml = renderToStaticMarkup(
    React.createElement(ReadingExamMockMode, {
      onShowToast: () => {}
    })
  );
  assert.ok(infoHtml.includes('data-testid="reading-exam-info-screen"'), 'Must start on Info screen');
  assert.ok(infoHtml.includes('data-testid="reading-start-test-btn"'), 'Info screen must have Start Test button');
  assert.ok(infoHtml.includes('Start Test'));
  assert.ok(infoHtml.includes('CD Exam Mock Test'));

  const src = fs.readFileSync(
    path.resolve('src/components/reading/ReadingExamMockMode.tsx'),
    'utf-8'
  );

  // Required official CD-IELTS features
  assert.ok(src.includes('data-testid="reading-left-passage"'));
  assert.ok(src.includes('data-testid="reading-right-questions"'));
  assert.ok(src.includes('CDIELTSReadingSheet'));
  assert.ok(src.includes('overflow-y-auto'));
  assert.ok(src.includes('data-testid="reading-bottom-bar"'));
  assert.ok(src.includes('bottom-q-btn-${displayNum}'));
  assert.ok(src.includes('data-testid="reading-prev-q-btn"'));
  assert.ok(src.includes('data-testid="reading-next-q-btn"'));
  assert.ok(src.includes("isFlagged ? 'rounded-full border-2' : 'rounded-[2px] border'"), 'Review flag must change square to circle');
  assert.ok(src.includes('onContextMenu={handleExamContextMenu}'), 'Must handle right-click context menu');
  assert.ok(src.includes('data-testid="reading-context-menu"'));
  assert.ok(src.includes('data-testid="reading-exam-timer"'));
  assert.ok(src.includes('reading-timer-flash'), 'Top-centre timer must flash at 10m and 5m');
  assert.ok(src.includes('diffSec <= 600') && src.includes('diffSec <= 300'), 'Must trigger alerts at 10m (600s) and 5m (300s)');
  assert.ok(src.includes('data-testid="reading-settings-btn"'));
  assert.ok(src.includes('Font Size') && src.includes('Background'), 'Settings must include Font Size and Background');
  assert.ok(src.includes('data-testid="reading-help-btn"'));
  assert.ok(src.includes('data-testid="reading-hide-timer-btn"'));
  assert.ok(src.includes("submitExamRef.current('timer')"), 'Must auto-submit and close at expiry');
  assert.ok(src.includes("setStage(reason === 'timer' ? 'closed' : 'submitted')"));
  assert.ok(src.includes('saveReadingExamDraft'));

  // Strict prohibitions: zero beeps, zero toasts, zero gamification, zero mid-exam module/set switching
  assert.ok(!src.includes('soundManager'), 'Reading Exam Mock must have zero audio beeps');
  assert.ok(!src.includes('audioManager'), 'Reading Exam Mock must have zero UI click sounds');
  assert.ok(!src.includes('onShowToast('), 'Reading Exam Mock must never emit toast notifications');
  assert.ok(!src.includes('triggerBarnaby'), 'Reading Exam Mock must have zero gamification/Barnaby reactions');
  assert.ok(!src.includes('1. Listening'), 'Must not show Listening/Writing/Speaking module switcher');

  // Auto-save helper round-trip
  saveReadingExamDraft({
    setId: 'practice-16',
    activePart: 2,
    activeQuestionIdx: 15,
    timeRemainingSec: 2400,
    userAnswers: { 41: 'TRUE' },
    flaggedQuestions: [42],
    highlights: ['grid-balancing'],
    notes: [],
    updatedAt: Date.now()
  });
  // In Node environment without window, load returns null cleanly without throwing
  assert.equal(loadReadingExamDraft('practice-16'), null);
  clearReadingExamDraft();
});

test('Mode B (ReadingPracticeMode) uses same Reading content, untimed, free navigation, and explanations after each question', () => {
  const practiceHtml = renderToStaticMarkup(
    React.createElement(ReadingPracticeMode, {
      onShowToast: () => {},
      initialSetId: 'gt-test-1'
    })
  );

  assert.ok(practiceHtml.includes('data-testid="reading-practice-mode-screen"'));
  assert.ok(practiceHtml.includes('>Practice<'), 'Practice screen must display Practice badge');
  assert.ok(practiceHtml.includes('Untimed learning mode'), 'Must clarify untimed learning mode');
  assert.ok(practiceHtml.includes('not a timed exam'), 'Practice mode must never pretend to be the real exam');
  assert.ok(practiceHtml.includes('Check Answer &amp; Explain'), 'Practice mode must offer per-question explanation check');
  assert.ok(practiceHtml.includes('Part 1 (Q1–13)') && practiceHtml.includes('Part 2 (Q14–26)') && practiceHtml.includes('Part 3 (Q27–40)'));

  const examInfoHtml = renderToStaticMarkup(
    React.createElement(ReadingExamMockMode, {
      onShowToast: () => {}
    })
  );
  assert.ok(examInfoHtml.includes('role="radiogroup"'), 'Reading Exam Info must render smart card selector');
  assert.ok(!examInfoHtml.includes('<select'), 'Reading Exam Info must replace raw <select> with cards');

  const practiceSrc = fs.readFileSync(
    path.resolve('src/components/reading/ReadingPracticeMode.tsx'),
    'utf-8'
  );
  assert.ok(practiceSrc.includes('MockSetCardsPicker'), 'ReadingPracticeMode must use MockSetCardsPicker');
  assert.ok(!practiceSrc.includes('<select'), 'ReadingPracticeMode must not use raw <select> dropdown');
  assert.ok(practiceSrc.includes('SmartTestLibrarySelector'), 'Volumes 10–21 (Timed) must open SmartTestLibrarySelector first');
});
