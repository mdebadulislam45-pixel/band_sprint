import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CAMBRIDGE_VOLUMES,
  convertRawToIeltsBand,
  parseAnswerKeyText,
} from '../../utils/cambridgeScoreBands';
import {
  recordTypeWiseAttempt,
  summarizeTypeWiseStats,
  loadTypeWiseStats,
} from '../../utils/typeWiseStatsStore';
import { TYPE_WISE_DRILL_QUESTIONS, TYPE_WISE_META } from '../../data/typeWiseDrillsData';
import { TRANSCRIPT_TRAP_REVIEW_SETS } from '../../data/transcriptTrapReviewData';
import { generateGuidedRoadmap } from '../../data/studyRoadmapEngine';
import { BringYourOwnBookSheet } from '../../components/practice/BringYourOwnBookSheet';
import { TypeWiseDrillHub } from '../../components/practice/TypeWiseDrillHub';
import { ClickableTranscriptTrapReview } from '../../components/practice/ClickableTranscriptTrapReview';
import { GuidedStudyRoadmapPanel } from '../../components/progress/GuidedStudyRoadmapPanel';
import { BandCalibrationLadderCard } from '../../components/writing/BandCalibrationLadderCard';
import { CDExamToolkitBar } from '../../components/cdielts/CDExamToolkitBar';

function installMemoryLocalStorage() {
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
      setItem: (k: string, v: string) => map.set(k, String(v)),
      removeItem: (k: string) => map.delete(k),
      clear: () => map.clear(),
    },
    configurable: true,
    writable: true,
  });
}

test('convertRawToIeltsBand handles Listening, Academic Reading, and GT Reading accurately', () => {
  assert.equal(CAMBRIDGE_VOLUMES.length, 12);
  assert.equal(CAMBRIDGE_VOLUMES[0], 21);
  assert.equal(CAMBRIDGE_VOLUMES[CAMBRIDGE_VOLUMES.length - 1], 10);

  assert.equal(convertRawToIeltsBand(39, 'listening'), 9.0);
  assert.equal(convertRawToIeltsBand(30, 'listening'), 7.0);
  assert.equal(convertRawToIeltsBand(35, 'reading_academic'), 8.0);
  assert.equal(convertRawToIeltsBand(34, 'reading_gt'), 7.0);
  assert.equal(convertRawToIeltsBand(0, 'listening'), 0);
});

test('parseAnswerKeyText parses numbered lines and comma-separated keys', () => {
  const numbered = parseAnswerKeyText('1. library\n2) B7\n3: TRUE');
  assert.equal(numbered[1], 'library');
  assert.equal(numbered[2], 'B7');
  assert.equal(numbered[3], 'TRUE');

  const csv = parseAnswerKeyText('apple, TRUE, £22');
  assert.equal(csv[1], 'apple');
  assert.equal(csv[2], 'TRUE');
  assert.equal(csv[3], '£22');
});

test('typeWiseStatsStore tracks lifetime accuracy and identifies weakest type', () => {
  installMemoryLocalStorage();
  recordTypeWiseAttempt({ typeId: 'tfng', isCorrect: false, elapsedSeconds: 18 });
  recordTypeWiseAttempt({ typeId: 'tfng', isCorrect: false, elapsedSeconds: 22 });
  recordTypeWiseAttempt({ typeId: 'multiple_choice', isCorrect: true, elapsedSeconds: 12 });

  const summary = summarizeTypeWiseStats(loadTypeWiseStats());
  assert.equal(summary.totalAttempts, 3);
  assert.equal(summary.overallAccuracy, 33);
  assert.equal(summary.weakestType, 'tfng');
  assert.equal(summary.strongestType, 'multiple_choice');
});

test('type-wise bank covers all 10 IELTS types and transcript links resolve cleanly', () => {
  assert.equal(TYPE_WISE_META.length, 10);
  for (const meta of TYPE_WISE_META) {
    assert.ok(
      TYPE_WISE_DRILL_QUESTIONS.some((q) => q.typeId === meta.id),
      `Missing drill question for ${meta.id}`
    );
  }
  for (const set of TRANSCRIPT_TRAP_REVIEW_SETS) {
    const turnIds = new Set(set.turns.map((t) => t.id));
    for (const q of set.questions) {
      assert.ok(turnIds.has(q.linkedTurnId), `Broken turn link ${q.linkedTurnId}`);
    }
  }
});

test('generateGuidedRoadmap creates 7/14/30/60 day tracks with final readiness day', () => {
  for (const days of [7, 14, 30, 60] as const) {
    const plan = generateGuidedRoadmap(days, 6.0, 7.5);
    assert.equal(plan.length, days);
    assert.ok(plan[days - 1].title.includes('Final Exam Readiness'));
  }
});

test('SSR smoke render succeeds for all new exam, roadmap, and calibration components', () => {
  const noop = () => {};
  assert.ok(renderToStaticMarkup(React.createElement(BringYourOwnBookSheet)).includes('Books 10–21'));
  assert.ok(renderToStaticMarkup(React.createElement(TypeWiseDrillHub)).includes('TFNG'));
  assert.ok(
    renderToStaticMarkup(React.createElement(ClickableTranscriptTrapReview)).includes(
      'Clickable Transcript Trap Review'
    )
  );
  assert.ok(
    renderToStaticMarkup(
      React.createElement(GuidedStudyRoadmapPanel, { currentBand: 6.0, targetBand: 7.5 })
    ).includes('Path to Band 7.5')
  );
  assert.ok(
    renderToStaticMarkup(React.createElement(BandCalibrationLadderCard)).includes(
      'Band 6 → Band 7 → Band 8'
    )
  );
  assert.ok(
    renderToStaticMarkup(
      React.createElement(CDExamToolkitBar, {
        theme: 'standard',
        onThemeChange: noop,
        textScale: 'base',
        onTextScaleChange: noop,
      })
    ).includes('Contrast')
  );
});
