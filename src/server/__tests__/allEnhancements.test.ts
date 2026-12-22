import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeNextSm2State,
  getDueSm2Items,
  getSm2Summary,
  recordSm2Review,
  SM2_STORAGE_KEY,
} from '../../utils/sm2Scheduler';
import {
  CONTEXTUAL_SENTENCE_DICTATION,
  PHONETIC_CONFUSION_PAIRS,
  SECTION1_SPEED_SPRINT_ITEMS,
} from '../../data/dictationAndConfusionData';
import { Section1SpeedSprintPanel } from '../../components/daily/Section1SpeedSprintPanel';
import { PhoneticConfusionDrillPanel } from '../../components/daily/PhoneticConfusionDrillPanel';
import { SentenceDictationReplayPanel } from '../../components/daily/SentenceDictationReplayPanel';
import { SmartDailyCardTrainer } from '../../components/daily/SmartDailyCardTrainer';
import { WeakSpotWarmupPanel } from '../../components/daily/WeakSpotWarmupPanel';

function installMemoryLocalStorage() {
  const map = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return map;
}

test('SM-2 scheduler advances 1 -> 3 -> 7 -> 14 days and resets on lapse', () => {
  const t0 = 1_700_000_000_000;
  const r1 = computeNextSm2State(undefined, {
    id: 'w1',
    kind: 'spelling',
    label: 'accommodation',
    quality: 4,
    now: t0,
  });
  assert.equal(r1.repetitions, 1);
  assert.equal(r1.intervalDays, 1);
  assert.equal(r1.lapses, 0);

  const r2 = computeNextSm2State(r1, {
    id: 'w1',
    kind: 'spelling',
    label: 'accommodation',
    quality: 4,
    now: t0 + 1000,
  });
  assert.equal(r2.repetitions, 2);
  assert.equal(r2.intervalDays, 3);

  const r3 = computeNextSm2State(r2, {
    id: 'w1',
    kind: 'spelling',
    label: 'accommodation',
    quality: 4,
    now: t0 + 2000,
  });
  assert.equal(r3.repetitions, 3);
  assert.equal(r3.intervalDays, 7);

  const r4 = computeNextSm2State(r3, {
    id: 'w1',
    kind: 'spelling',
    label: 'accommodation',
    quality: 5,
    now: t0 + 3000,
  });
  assert.equal(r4.repetitions, 4);
  assert.equal(r4.intervalDays, 14);

  const lapsed = computeNextSm2State(r4, {
    id: 'w1',
    kind: 'spelling',
    label: 'accommodation',
    quality: 1,
    now: t0 + 4000,
  });
  assert.equal(lapsed.repetitions, 0);
  assert.equal(lapsed.intervalDays, 0);
  assert.equal(lapsed.lapses, 1);
  assert.ok(lapsed.dueAt <= t0 + 4000);
});

test('SM-2 storage returns due items and summary counts accurately', () => {
  const store = installMemoryLocalStorage();
  const now = 1_750_000_000_000;

  recordSm2Review({
    id: 'sp_1',
    kind: 'spelling',
    label: 'definitely',
    isCorrect: false,
    now,
  });
  recordSm2Review({
    id: 'vb_1',
    kind: 'vocab',
    label: 'mitigate',
    isCorrect: true,
    now,
  });

  assert.ok(store.has(SM2_STORAGE_KEY));
  const due = getDueSm2Items(now);
  assert.equal(due.length, 1);
  assert.equal(due[0].id, 'sp_1');

  const summary = getSm2Summary(now);
  assert.equal(summary.totalTracked, 2);
  assert.equal(summary.dueNow, 1);
  assert.equal(summary.masteredLongTerm, 0);
});

test('dictation and phonetic confusion banks are populated with unique IDs', () => {
  assert.ok(SECTION1_SPEED_SPRINT_ITEMS.length >= 8);
  assert.equal(
    new Set(SECTION1_SPEED_SPRINT_ITEMS.map((i) => i.id)).size,
    SECTION1_SPEED_SPRINT_ITEMS.length
  );

  assert.ok(PHONETIC_CONFUSION_PAIRS.length >= 6);
  assert.equal(
    new Set(PHONETIC_CONFUSION_PAIRS.map((i) => i.id)).size,
    PHONETIC_CONFUSION_PAIRS.length
  );

  assert.ok(CONTEXTUAL_SENTENCE_DICTATION.length >= 5);
  assert.equal(
    new Set(CONTEXTUAL_SENTENCE_DICTATION.map((i) => i.id)).size,
    CONTEXTUAL_SENTENCE_DICTATION.length
  );
});

test('SSR smoke render succeeds for all new daily learning panels', () => {
  const noop = () => {};

  const s1Html = renderToStaticMarkup(React.createElement(Section1SpeedSprintPanel));
  assert.ok(s1Html.includes('60s') || s1Html.includes('Section 1'));

  const confHtml = renderToStaticMarkup(React.createElement(PhoneticConfusionDrillPanel));
  assert.ok(confHtml.length > 100);

  const sentHtml = renderToStaticMarkup(React.createElement(SentenceDictationReplayPanel));
  assert.ok(sentHtml.length > 100);

  const cardHtml = renderToStaticMarkup(
    React.createElement(SmartDailyCardTrainer, {
      testId: 'test-card-trainer',
      kind: 'vocab',
      headingLabel: 'Vocabulary',
      emptyLabel: 'Empty',
      items: [
        {
          id: 'v1',
          term: 'mitigate',
          metaLabel: 'verb · Band 8',
          banglaMeaning: 'প্রশমিত করা',
          definition: 'Make less severe, serious, or painful.',
          exampleSentence: 'Trees help mitigate urban heat.',
          kind: 'vocab',
        },
        {
          id: 'v2',
          term: 'ubiquitous',
          metaLabel: 'adj · Band 8',
          banglaMeaning: 'সর্বব্যাপী',
          definition: 'Present or found everywhere.',
          exampleSentence: 'Smartphones are ubiquitous today.',
          kind: 'vocab',
        },
      ],
      masteredIds: [],
      onToggleMastered: noop,
      onMarkMastered: noop,
      onSpeakEnglish: noop,
      onSpeakBangla: noop,
    })
  );
  assert.ok(cardHtml.includes('mitigate'));
  assert.ok(cardHtml.includes('Meaning Match'));
  assert.ok(cardHtml.includes('Audio Recall'));
  assert.ok(cardHtml.includes('Fill-in-Blank'));

  const warmupHtml = renderToStaticMarkup(React.createElement(WeakSpotWarmupPanel));
  assert.ok(warmupHtml.includes('Personal Weak-Spot Focus'));
  assert.ok(warmupHtml.includes('Drill reviews due (spelling/vocab)'));
});
