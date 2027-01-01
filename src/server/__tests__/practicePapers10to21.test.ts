import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildPracticePaper,
  isPracticePaperAnswerCorrect,
  PRACTICE_VOLUME_LIST,
} from '../../data/practicePapers10to21';
import { PracticePapers10to21Runner } from '../../components/practice/PracticePapers10to21Runner';

test('PRACTICE_VOLUME_LIST covers Volumes 10 through 21 inclusive', () => {
  assert.equal(PRACTICE_VOLUME_LIST.length, 12);
  assert.equal(Math.min(...PRACTICE_VOLUME_LIST), 10);
  assert.equal(Math.max(...PRACTICE_VOLUME_LIST), 21);
});

test('buildPracticePaper builds valid Listening & Reading papers across Volumes 10-21', () => {
  for (const vol of [10, 15, 20, 21]) {
    for (const edition of ['Academic', 'General Training'] as const) {
      for (const skill of ['listening', 'reading'] as const) {
        const paper = buildPracticePaper(vol, edition, 1, skill);
        assert.equal(paper.volume, vol);
        assert.equal(paper.edition, edition);
        assert.equal(paper.sections.length, 3);
        assert.equal(paper.totalQuestions, 12);
        assert.equal(paper.recommendedMinutes, skill === 'listening' ? 30 : 60);
      }
    }
  }
});

test('isPracticePaperAnswerCorrect normalizes currency, whitespace, and accepted variants', () => {
  const paper = buildPracticePaper(21, 'Academic', 1, 'listening');
  const q = paper.sections.flatMap((s) => s.questions).find((x) => x.acceptVariants?.length);
  assert.ok(q, 'Expected at least one question with acceptVariants');
  assert.equal(isPracticePaperAnswerCorrect(q.answer, q), true);
  assert.equal(isPracticePaperAnswerCorrect(q.acceptVariants![0], q), true);
  assert.equal(isPracticePaperAnswerCorrect('WRONG_VALUE_XYZ', q), false);
});

test('SSR smoke render succeeds for PracticePapers10to21Runner (Listening & Reading)', () => {
  const lHtml = renderToStaticMarkup(
    React.createElement(PracticePapers10to21Runner, { skill: 'listening' })
  );
  assert.ok(lHtml.includes('BandSprint Practice Library'));
  assert.ok(lHtml.includes('30:00'));
  assert.ok(lHtml.includes('Play Part Audio'));

  const rHtml = renderToStaticMarkup(
    React.createElement(PracticePapers10to21Runner, { skill: 'reading' })
  );
  assert.ok(rHtml.includes('BandSprint Practice Library'));
  assert.ok(rHtml.includes('60:00'));
  assert.ok(rHtml.includes('Check answers')); // current check-all label
});
