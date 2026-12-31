import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeSmartNextPaper,
  getVolumeDifficultyTier,
  getVolumeTopicPreview,
  getVolumeYear,
  indexProgressByPaperId,
  makeDraftStorageKey,
  makePaperId,
  sanitizeDraftMap,
  sanitizeLastPaperSelection,
  sanitizePracticePaperDraft,
  SmartPaperAttempt,
} from '../../utils/smartTestProgress';
import { SmartTestLibrarySelector } from '../../components/practice/SmartTestLibrarySelector';

test('indexProgressByPaperId tracks bestBand, attempts count, and clears needsRetry at >= 6.5', () => {
  const id = makePaperId(21, 'Academic', 1, 'listening');
  const attempts: SmartPaperAttempt[] = [
    {
      paperId: id,
      label: 'Vol 21 Ac T1 (L)',
      correct: 20,
      total: 40,
      band: 5.5,
      completedAt: 1000,
    },
    {
      paperId: id,
      label: 'Vol 21 Ac T1 (L)',
      correct: 30,
      total: 40,
      band: 7.0,
      completedAt: 2000,
    },
  ];

  const indexed = indexProgressByPaperId(attempts);
  assert.equal(indexed[id].attempts, 2);
  assert.equal(indexed[id].bestCorrect, 30);
  assert.equal(indexed[id].bestBand, 7.0);
  assert.equal(indexed[id].lastAttemptAt, 2000);
  assert.equal(indexed[id].needsRetry, false);

  const lowOnly = indexProgressByPaperId([attempts[0]]);
  assert.equal(lowOnly[id].needsRetry, true);
  assert.equal(lowOnly[id].bestBand, 5.5);
});

test('computeSmartNextPaper prioritizes weakest retry (< 6.5) before unattempted tests', () => {
  const attempts: SmartPaperAttempt[] = [
    {
      paperId: makePaperId(19, 'Academic', 2, 'reading'),
      label: 'Vol 19 Ac T2 (R)',
      correct: 18,
      total: 40,
      band: 5.0,
      completedAt: 100,
    },
    {
      paperId: makePaperId(20, 'Academic', 1, 'reading'),
      label: 'Vol 20 Ac T1 (R)',
      correct: 23,
      total: 40,
      band: 6.0,
      completedAt: 200,
    },
  ];

  const rec = computeSmartNextPaper(attempts, 'reading', 'Academic');
  assert.equal(rec.mode, 'retry');
  assert.equal(rec.volume, 19);
  assert.equal(rec.testNumber, 2);
  assert.equal(rec.bestBand, 5.0);
});

test('computeSmartNextPaper picks newest unattempted paper from Vol 21 -> 10 when no retries remain', () => {
  const attempts: SmartPaperAttempt[] = [
    {
      paperId: makePaperId(21, 'Academic', 1, 'listening'),
      label: 'Vol 21 Ac T1 (L)',
      correct: 32,
      total: 40,
      band: 7.5,
      completedAt: 500,
    },
  ];

  const rec = computeSmartNextPaper(attempts, 'listening', 'Academic');
  assert.equal(rec.mode, 'next');
  assert.equal(rec.volume, 21);
  assert.equal(rec.testNumber, 2);
});

test('volume metadata helpers return consistent tiers, years, and topic previews', () => {
  assert.equal(getVolumeDifficultyTier(21), 'contemporary');
  assert.equal(getVolumeDifficultyTier(19), 'contemporary');
  assert.equal(getVolumeDifficultyTier(18), 'standard');
  assert.equal(getVolumeDifficultyTier(15), 'standard');
  assert.equal(getVolumeDifficultyTier(14), 'foundation');
  assert.equal(getVolumeDifficultyTier(10), 'foundation');

  assert.equal(getVolumeYear(21), 2026);
  assert.equal(getVolumeYear(10), 2015);

  const preview = getVolumeTopicPreview(21, 'Academic', 1, 'reading');
  assert.ok(preview.length > 5, 'Expected non-empty topic preview');
});

test('PracticePaperDraft and LastPaperSelection helpers sanitize, sort, and cap at 8 drafts', () => {
  const paperId = makePaperId(20, 'General Training', 3, 'reading');
  assert.equal(makeDraftStorageKey(paperId, true), 'paper_20_gt_t3_reading_40');
  assert.equal(makeDraftStorageKey(paperId, false), 'paper_20_gt_t3_reading_12');

  const clean = sanitizePracticePaperDraft({
    paperId,
    volume: 99,
    edition: 'General Training',
    testNumber: 3,
    skill: 'reading',
    fullLength: true,
    answers: { q1: 'TRUE', q2: '' },
    checkedMap: { q1: true },
    flaggedMap: { q2: true },
    activeSectionIdx: 9,
    secondsLeft: 2500,
    notes: 'Paragraph B contrast cue',
    totalQuestions: 40,
    updatedAt: 5000,
  });
  assert.ok(clean);
  assert.equal(clean.volume, 21);
  assert.equal(clean.activeSectionIdx, 3);
  assert.equal(clean.answeredCount, 1);

  const rawMap: Record<string, unknown> = {};
  for (let i = 1; i <= 12; i++) {
    const pid = makePaperId(10 + (i % 10), 'Academic', ((i % 4) + 1) as 1 | 2 | 3 | 4, 'listening');
    rawMap[makeDraftStorageKey(pid, false) + `_${i}`] = {
      paperId: pid,
      volume: 10 + (i % 10),
      edition: 'Academic',
      testNumber: ((i % 4) + 1) as 1 | 2 | 3 | 4,
      skill: 'listening',
      fullLength: false,
      answers: { q1: `ans_${i}` },
      updatedAt: i * 1000,
    };
  }
  const capped = sanitizeDraftMap(rawMap);
  const keys = Object.keys(capped);
  assert.equal(keys.length, 8);
  assert.equal(capped[keys[0]].updatedAt, 12000);
  assert.equal(capped[keys[7]].updatedAt, 5000);

  const cleanSel = sanitizeLastPaperSelection({
    volume: 17,
    edition: 'General Training',
    testNumber: 4,
    skill: 'reading',
    fullLength: true,
    updatedAt: 777,
  });
  assert.deepEqual(cleanSel, {
    volume: 17,
    edition: 'General Training',
    testNumber: 4,
    skill: 'reading',
    fullLength: true,
    updatedAt: 777,
  });
});

test('SmartTestLibrarySelector renders full smart shelf, format toggle, In Progress filter, and optional back button in SSR', () => {
  const html = renderToStaticMarkup(
    React.createElement(SmartTestLibrarySelector, {
      skill: 'listening',
      selectedVolume: 21,
      selectedEdition: 'Academic',
      selectedTestNumber: 1,
      selectedFullLength: true,
      onFullLengthChange: () => {},
      onBack: () => {},
      backLabel: 'Back to Listening Practice',
      onSelectPaper: () => {},
    })
  );

  assert.match(html, /Smart Test Library/);
  assert.match(html, /Recommended Next Test/);
  assert.match(html, /Rotation set 21/);
  assert.match(html, /Rotation set 10/);
  assert.match(html, /Test 1/);
  assert.match(html, /smart-test-library-selector/);
  assert.match(html, /12-Q Sprint/);
  assert.match(html, /Full set \(distinct Qs\)/);
  assert.match(html, /In Progress/);
  assert.match(html, /smart-selector-back-btn/);
  assert.match(html, /Back to Listening Practice/);
});
