import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  evaluateListeningExam,
  getListeningModeSets
} from '../../utils/listeningModeContent';
import { ListeningModeSelector } from '../../components/listening/ListeningModeSelector';
import { ListeningExamMockMode } from '../../components/listening/ListeningExamMockMode';
import { ListeningPracticeMode } from '../../components/listening/ListeningPracticeMode';
import { PracticePage } from '../../components/pages/PracticePage';
import { resolvePath } from '../../router/useAppRouter';

test('Shared Listening content serves all 5 sets with Parts 1-4 and 40 ordered questions with explanations', () => {
  const sets = getListeningModeSets();
  assert.ok(sets.length >= 5, `Expected 5 Listening sets, got ${sets.length}`);

  for (const s of sets) {
    assert.equal(s.allQuestions.length, 40, `Expected 40 listening questions in ${s.id}`);
    for (const partNum of [1, 2, 3, 4] as const) {
      const part = s.sections[partNum];
      assert.equal(part.questions.length, 10, `Expected 10 questions in ${s.id} Part ${partNum}`);
      assert.ok(part.script.trim().length > 100, `Expected full script in ${s.id} Part ${partNum}`);
      assert.ok(part.dialogueLines.length > 0, `Expected dialogue lines in ${s.id} Part ${partNum}`);
      for (const q of part.questions) {
        assert.ok(q.explanation.trim().length > 0, `Expected explanation on Q${q.id} in ${s.id}`);
      }
    }
  }

  const evalSummary = evaluateListeningExam(sets[0].allQuestions, {
    [sets[0].allQuestions[0].id]: sets[0].allQuestions[0].correctAnswer
  });
  assert.equal(evalSummary.totalQuestions, 40);
  assert.equal(evalSummary.correctCount, 1);
  assert.ok(evalSummary.bandScore >= 0);
});

test('PracticePage and router expose both CD Exam Mock Test and Practice as clearly labelled separate options', () => {
  assert.equal(resolvePath('/practice/listening/exam'), '/practice/listening/exam');
  assert.equal(resolvePath('/practice/listening/practice'), '/practice/listening/practice');

  const practiceHtml = renderToStaticMarkup(
    React.createElement(PracticePage, {
      onNavigate: () => {},
      onShowToast: () => {}
    })
  );
  assert.ok(practiceHtml.includes('CD Exam Mock Test'), 'PracticePage must include CD Exam Mock Test option');
  assert.ok(practiceHtml.includes('>Practice<'), 'PracticePage must include Practice option');

  const selectorHtml = renderToStaticMarkup(
    React.createElement(ListeningModeSelector, {
      onSelectExamMock: () => {},
      onSelectPractice: () => {}
    })
  );
  assert.ok(selectorHtml.includes('CD Exam Mock Test'));
  assert.ok(selectorHtml.includes('Open CD Exam Mock Test'));
  assert.ok(selectorHtml.includes('Open Practice'));
});

test('Mode A (CD Exam Mock Test) renders mode label, single play rules, no transcript, no captions, no 10-minute transfer time', () => {
  const lobbyHtml = renderToStaticMarkup(
    React.createElement(ListeningExamMockMode, {
      onShowToast: () => {}
    })
  );
  assert.ok(lobbyHtml.includes('CD Exam Mock Test'), 'Mock lobby must show CD Exam Mock Test label');
  assert.ok(lobbyHtml.includes('no 10-minute transfer time'), 'Must clarify no 10-minute transfer time');

  const src = fs.readFileSync(
    path.resolve('src/components/listening/ListeningExamMockMode.tsx'),
    'utf-8'
  );
  // Ensure Mode A has single play, progressbar under player, top timer, ordered part tabs, and zero practice aids
  assert.ok(src.includes('data-testid="mock-single-play-btn"'));
  assert.ok(src.includes('role="progressbar"'));
  assert.ok(src.includes('data-testid="mock-exam-timer"'));
  assert.ok(src.includes('disabled={!isCurrentPart}'), 'Part tabs must lock to active part order');
  assert.ok(src.includes('disabled={currentPartStatus !== \'ready\'}'), 'Play button must lock after first play');
  assert.ok(!src.includes('audioService.pause('), 'CD Exam Mock Test must never allow pause-and-resume');
  assert.ok(!src.includes('audioService.seek('), 'CD Exam Mock Test must never allow audio scrubbing');
  assert.ok(!src.includes('live-captions'), 'CD Exam Mock Test must never include live captions');
  assert.ok(!src.includes('transcript-toggle'), 'CD Exam Mock Test must never include a transcript button');
});

test('Mode B (Practice) renders Practice label, replay/pause, live captions, hideable timer, gated transcript, and per-question explanations', () => {
  const practiceHtml = renderToStaticMarkup(
    React.createElement(ListeningPracticeMode, {
      onShowToast: () => {},
      initialSetId: 'gt-test-1'
    })
  );
  assert.ok(practiceHtml.includes('>Practice<'), 'Practice screen must display Practice badge');
  assert.ok(practiceHtml.includes('Play'), 'Practice mode must have Play/Pause controls');
  assert.ok(practiceHtml.includes('Replay'), 'Practice mode must allow replay');
  assert.ok(practiceHtml.includes('Live Captions'), 'Practice mode must display Live Captions');
  assert.ok(practiceHtml.includes('Hide Timer'), 'Practice mode must show an optional hideable timer');
  assert.ok(practiceHtml.includes('Check Answer &amp; Explain'), 'Practice mode must offer per-question explanation check');
  assert.ok(
    practiceHtml.includes('Transcript unlocks after answering'),
    'Transcript must be locked until answering in Practice mode'
  );
  assert.ok(practiceHtml.includes('not a timed exam'), 'Practice mode must never pretend to be the real exam');

  const lobbyHtml = renderToStaticMarkup(
    React.createElement(ListeningExamMockMode, {
      onShowToast: () => {}
    })
  );
  assert.ok(lobbyHtml.includes('role="radiogroup"'), 'CD Exam Mock Lobby must render smart card selector');
  assert.ok(!lobbyHtml.includes('<select'), 'CD Exam Mock Lobby must replace raw <select> with cards');

  const practiceSrc = fs.readFileSync(
    path.resolve('src/components/listening/ListeningPracticeMode.tsx'),
    'utf-8'
  );
  assert.ok(practiceSrc.includes('MockSetCardsPicker'), 'ListeningPracticeMode must use MockSetCardsPicker');
  assert.ok(!practiceSrc.includes('<select'), 'ListeningPracticeMode must not use raw <select> dropdown');
  assert.ok(practiceSrc.includes('SmartTestLibrarySelector'), 'Volumes 10–21 (Timed) must open SmartTestLibrarySelector first');
});
