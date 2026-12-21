import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import ReactDOMServer from 'react-dom/server';

import {
  computeDashboardScorePredictor,
  normalizeCompletedDiagnosticScores,
  SCORE_PREDICTOR_DISCLAIMER
} from '../../utils/scorePredictor';
import {
  DIAGNOSTIC_STORAGE_KEY,
  DiagnosticResult
} from '../../services/diagnosticResultStore';
import { ExamHistoryRecord, UserProfile } from '../../types';
import { HomeDashboard } from '../../components/HomeDashboard';
import { ScorePredictorCard } from '../../components/home/ScorePredictorCard';
import { HomeExtendedBlocks } from '../../components/home/HomeExtendedBlocks';

function installWindowStorageShim(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const listeners = new Map<string, Set<EventListener>>();

  const localStorageShim = {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };

  const windowShim = {
    localStorage: localStorageShim,
    addEventListener(type: string, fn: EventListener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt: Event) {
      listeners.get(evt.type)?.forEach((fn) => fn(evt));
      return true;
    }
  };

  (globalThis as any).localStorage = localStorageShim;
  (globalThis as any).window = windowShim;
  return { store };
}

function uninstallWindowStorageShim() {
  delete (globalThis as any).window;
  delete (globalThis as any).localStorage;
}

function makeDiagnostic(overrides: Partial<DiagnosticResult> = {}): DiagnosticResult {
  return {
    id: 'diag_1',
    createdAt: 1_700_000_000_000,
    targetBand: 7.5,
    examDate: '2027-02-01',
    dailyMinutes: 45,
    examType: 'Academic',
    scores: {
      listening: 6.5,
      reading: 6.0,
      writing: 5.0,
      speaking: 5.5,
      overall: 6.0
    },
    correct: { listening: 4, reading: 3 },
    weakest: 'writing',
    writingWords: 185,
    speakingRecorded: true,
    ...overrides
  };
}

function makeFullMock(
  id: string,
  timestamp: number,
  bands: { l: number; r: number; w: number; s: number; overall: number }
): ExamHistoryRecord {
  return {
    id,
    timestamp,
    examType: 'full_mock',
    overallBand: bands.overall,
    listeningBand: bands.l,
    readingBand: bands.r,
    writingBand: bands.w,
    speakingBand: bands.s,
    correctCount: 30,
    totalQuestions: 40,
    wordCount: 430,
    writingTasksCompleted: 2,
    speakingPronunciationObservable: true,
    speakingAssessmentStatus: 'evaluated',
    completedSkills: {
      listening: true,
      reading: true,
      writing: true,
      speaking: true
    }
  } as ExamHistoryRecord;
}

describe('Dashboard Score Predictor & Post-Diagnostic Integrity', () => {
  afterEach(() => {
    uninstallWindowStorageShim();
  });

  it('1. Computes 4-skill and overall estimates after 10-min diagnostic with weakest skill first and disclaimer', () => {
    const diagnostic = makeDiagnostic({
      scores: {
        listening: 7.0,
        reading: 5.0,
        writing: 6.0,
        speaking: 6.5,
        overall: 6.0
      },
      weakest: 'reading'
    });

    const pred = computeDashboardScorePredictor({
      diagnostic,
      examHistory: [],
      targetBand: 7.5
    });

    assert.equal(pred.status, 'ready');
    assert.equal(pred.hasDiagnostic, true);
    assert.equal(pred.hasFullMock, false);
    assert.equal(pred.overallEstimate, 6.0);
    assert.equal(pred.disclaimer, SCORE_PREDICTOR_DISCLAIMER);
    assert.match(pred.disclaimer, /estimate/i);
    assert.match(pred.disclaimer, /not a guaranteed IELTS result/i);

    assert.equal(pred.orderedSkills.length, 4);
    // Weakest skill must be strictly index 0
    assert.equal(pred.orderedSkills[0].skill, 'reading');
    assert.equal(pred.orderedSkills[0].isWeakest, true);
    assert.equal(pred.orderedSkills[0].estimatedBand, 5.0);
    assert.equal(pred.weakestSkill?.skill, 'reading');
    assert.equal(pred.weakestSkill?.nextDrill.route, '/practice/reading/practice');

    // Ascending order of remaining skills: 5.0 -> 6.0 -> 6.5 -> 7.0
    assert.deepEqual(
      pred.orderedSkills.map((s) => s.skill),
      ['reading', 'writing', 'speaking', 'listening']
    );
  });

  it('2. Updates estimates chronologically after every Full Mock Test and reorders weakest skill first', () => {
    const olderDiagnostic = makeDiagnostic({
      createdAt: 1_700_000_000_000,
      scores: {
        listening: 6.5,
        reading: 6.0,
        writing: 5.0,
        speaking: 5.5,
        overall: 6.0
      },
      weakest: 'writing'
    });

    const newerFullMock = makeFullMock('mock_1', 1_700_100_000_000, {
      l: 7.5,
      r: 7.0,
      w: 6.5,
      s: 5.5,
      overall: 6.5
    });

    const pred = computeDashboardScorePredictor({
      diagnostic: olderDiagnostic,
      examHistory: [newerFullMock],
      targetBand: 7.5
    });

    assert.equal(pred.status, 'ready');
    assert.equal(pred.hasFullMock, true);
    assert.equal(pred.overallEstimate, 6.5);
    assert.match(pred.basisLabel, /Full Mock/i);
    // Speaking is now weakest (5.5) instead of Writing (6.5)
    assert.equal(pred.orderedSkills[0].skill, 'speaking');
    assert.equal(pred.orderedSkills[0].estimatedBand, 5.5);
    assert.equal(pred.orderedSkills[0].isWeakest, true);
    assert.equal(pred.weakestSkill?.nextDrill.route, '/practice/speaking/practice');
  });

  it('3. Normalizes completed diagnostic even when diagnostic writing score was saved as 0.0', () => {
    const legacyZeroWritingDiag = makeDiagnostic({
      scores: {
        listening: 5.5,
        reading: 5.5,
        writing: 0.0,
        speaking: 4.5,
        overall: 4.0
      },
      weakest: 'writing'
    });

    const normalized = normalizeCompletedDiagnosticScores(legacyZeroWritingDiag);
    assert.ok(normalized);
    assert.equal(normalized.scores.writing, 1.0);
    assert.ok(normalized.scores.overall >= 1.0);

    const pred = computeDashboardScorePredictor({
      diagnostic: legacyZeroWritingDiag,
      examHistory: [],
      targetBand: 7.5
    });

    assert.equal(pred.status, 'ready');
    assert.ok(pred.overallEstimate !== null && pred.overallEstimate >= 1.0);
    for (const entry of pred.orderedSkills) {
      assert.equal(typeof entry.estimatedBand, 'number');
      assert.ok(entry.estimatedBand >= 1.0);
    }
    assert.equal(pred.orderedSkills[0].skill, 'writing');
    assert.equal(pred.orderedSkills[0].nextDrill.route, '/practice/writing');
  });

  it('4. Works cleanly after a Full Mock Test even when no 10-min diagnostic was taken', () => {
    const fullMockOnly = makeFullMock('mock_only_1', 1_700_200_000_000, {
      l: 5.5,
      r: 7.0,
      w: 6.5,
      s: 6.5,
      overall: 6.5
    });

    const pred = computeDashboardScorePredictor({
      diagnostic: null,
      examHistory: [fullMockOnly],
      targetBand: 7.5
    });

    assert.equal(pred.status, 'ready');
    assert.equal(pred.hasDiagnostic, false);
    assert.equal(pred.hasFullMock, true);
    assert.equal(pred.overallEstimate, 6.5);
    assert.equal(pred.orderedSkills[0].skill, 'listening');
    assert.equal(pred.orderedSkills[0].nextDrill.route, '/practice/listening/practice');
  });

  it('5. Dashboard never renders "Not assessed" once a diagnostic has been completed (including edge case 0.0 writing)', () => {
    const diag = makeDiagnostic({
      scores: {
        listening: 6.5,
        reading: 6.0,
        writing: 0.0,
        speaking: 5.5,
        overall: 4.5
      },
      weakest: 'writing'
    });

    installWindowStorageShim({
      [DIAGNOSTIC_STORAGE_KEY]: JSON.stringify(diag)
    });

    const user = {
      id: 'user_diag_test',
      name: 'Nadia Rahman',
      email: 'nadia@example.com',
      tier: 'free',
      progress: {
        targetBand: 7.5,
        intendedFormat: 'Academic',
        examHistory: [],
        streakDays: 2
      }
    } as unknown as UserProfile;

    const dashboardHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(HomeDashboard, {
        user,
        onNavigate: () => {},
        onShowToast: () => {},
        onOpenBandModal: () => {}
      })
    );

    assert.ok(
      !/not assessed/i.test(dashboardHtml),
      'Dashboard must NEVER render "Not assessed" once a diagnostic has been completed'
    );
    assert.match(dashboardHtml, /Score Predictor/);
    assert.match(dashboardHtml, /Weakest Skill First/);
    assert.match(dashboardHtml, /not a guaranteed IELTS result/i);
    assert.match(dashboardHtml, /Start Writing Drill/);

    const extendedHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(HomeExtendedBlocks, {
        section: 'all',
        user,
        diagnostic: diag,
        targetBand: 7.5,
        onNavigate: () => {},
        onShowToast: () => {}
      })
    );
    assert.ok(
      !/not assessed/i.test(extendedHtml),
      'HomeExtendedBlocks must NEVER render "Not assessed" once diagnostic is completed'
    );
  });

  it('6. ScorePredictorCard renders awaiting_baseline prompt cleanly before diagnostic or mock without showing Not assessed', () => {
    const awaiting = computeDashboardScorePredictor({
      diagnostic: null,
      examHistory: [],
      targetBand: 7.5
    });
    assert.equal(awaiting.status, 'awaiting_baseline');

    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ScorePredictorCard, {
        predictor: awaiting,
        onNavigate: () => {}
      })
    );
    assert.match(html, /Start 10-Minute Diagnostic/);
    assert.match(html, /not a guaranteed IELTS result/i);
    assert.ok(!/not assessed/i.test(html));
  });
});
