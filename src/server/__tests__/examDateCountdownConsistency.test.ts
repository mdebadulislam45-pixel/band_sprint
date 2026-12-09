import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import ReactDOMServer from 'react-dom/server';

import {
  EXAM_SETUP_STORAGE_KEY,
  calculateDaysUntilExam,
  formatExamDateLabel,
  getExamDateSnapshot,
  setSavedExamDate,
} from '../../services/examDateStore';
import { loadExamSetup, saveExamSetup } from '../../services/examSetupService';
import { DIAGNOSTIC_STORAGE_KEY } from '../../services/diagnosticResultStore';
import {
  ONBOARDING_SURVEY_STORAGE_KEY,
  loadOnboardingSurvey,
} from '../../services/onboardingSurveyStore';
import { HomeDashboard } from '../../components/HomeDashboard';
import { PracticePage } from '../../components/pages/PracticePage';
import { ProgressPage } from '../../components/pages/ProgressPage';
import type { UserProfile } from '../../types';

function installBrowserShims(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const listeners = new Map<string, Set<EventListener>>();

  class MockCustomEvent<T = unknown> {
    type: string;
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail as T;
    }
  }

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
    },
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
    },
  };

  (globalThis as any).localStorage = localStorageShim;
  (globalThis as any).window = windowShim;
  (globalThis as any).CustomEvent = MockCustomEvent;
  return { store };
}

function uninstallBrowserShims() {
  delete (globalThis as any).window;
  delete (globalThis as any).localStorage;
  delete (globalThis as any).CustomEvent;
}

function formatIsoDaysFromNow(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function makeTestUser(overrides: Partial<UserProfile['progress']> = {}): UserProfile {
  return {
    id: 'usr_exam_date_sync_1',
    name: 'Tariq Ahmed',
    email: 'tariq@example.com',
    createdAt: Date.now() - 86400_000,
    progress: {
      completedModules: [],
      quizScores: {},
      vocabMastered: [],
      writingDrafts: [],
      streakDays: 3,
      lastActiveDate: formatIsoDaysFromNow(0),
      targetBand: 7.5,
      intendedFormat: 'Academic',
      examHistory: [],
      ...overrides,
    },
  };
}

describe('Unified Exam Date & Countdown Consistency', () => {
  afterEach(() => {
    uninstallBrowserShims();
  });

  it('1. Displays "Not scheduled" consistently across Home, Practice hub, and Progress when no exam date is saved (never invents 42d)', () => {
    installBrowserShims({
      [EXAM_SETUP_STORAGE_KEY]: JSON.stringify({
        targetBand: 7.5,
        examDate: null,
        examMode: 'Academic',
        mockSetId: 'practice-16',
        scope: 'full',
      }),
    });

    const snapshot = getExamDateSnapshot();
    assert.equal(snapshot.examDate, null);
    assert.equal(snapshot.daysRemaining, null);
    assert.equal(snapshot.formattedDate, 'Not scheduled');
    assert.equal(snapshot.statusLabel, 'Not scheduled');

    const user = makeTestUser();
    const homeHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(HomeDashboard, {
        user,
        onNavigate: () => {},
        onShowToast: () => {},
        onOpenBandModal: () => {},
      })
    );
    const practiceHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(PracticePage, {
        onNavigate: () => {},
      })
    );
    const progressHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ProgressPage, {
        user,
        onNavigate: () => {},
        onShowToast: () => {},
        onOpenBandModal: () => {},
      })
    );

    assert.match(homeHtml, /Not scheduled/);
    assert.doesNotMatch(homeHtml, /42d/);
    assert.match(practiceHtml, /Not scheduled/);
    assert.match(progressHtml, /Not scheduled/);
  });

  it('2. Respects explicit null in saved exam setup even when stale diagnostic or onboarding dates exist', () => {
    const staleDate = formatIsoDaysFromNow(35);
    installBrowserShims({
      [EXAM_SETUP_STORAGE_KEY]: JSON.stringify({
        targetBand: 7.5,
        examDate: null,
        examMode: 'Academic',
        mockSetId: 'practice-16',
        scope: 'full',
      }),
      [DIAGNOSTIC_STORAGE_KEY]: JSON.stringify({
        id: 'diag_stale',
        createdAt: Date.now() - 86400_000,
        targetBand: 7.5,
        examDate: staleDate,
        dailyMinutes: 30,
        examType: 'Academic',
        scores: { listening: 6.5, reading: 6.5, writing: 6.0, speaking: 6.5, overall: 6.5 },
        correct: { listening: 26, reading: 26 },
        weakest: 'writing',
        writingWords: 200,
        speakingRecorded: true,
      }),
      [ONBOARDING_SURVEY_STORAGE_KEY]: JSON.stringify({
        targetBand: 7.5,
        examTimeline: 'undecided',
        examDate: null,
      }),
    });

    assert.equal(loadOnboardingSurvey()?.examDate, null);
    assert.equal(loadExamSetup().examDate, null);
    assert.equal(getExamDateSnapshot().examDate, null);
    assert.equal(getExamDateSnapshot().statusLabel, 'Not scheduled');
  });

  it('3. Displays the identical exam date and days-remaining count across Home, Practice hub, and Progress when set in saved exam setup', () => {
    const scheduledIso = formatIsoDaysFromNow(18);
    installBrowserShims();

    saveExamSetup({
      targetBand: 8.0,
      examDate: scheduledIso,
      examMode: 'Academic',
      mockSetId: 'practice-16',
      scope: 'full',
    });

    const snapshot = getExamDateSnapshot();
    const expectedFormatted = formatExamDateLabel(scheduledIso);
    const expectedDays = calculateDaysUntilExam(scheduledIso);
    assert.equal(snapshot.examDate, scheduledIso);
    assert.equal(snapshot.daysRemaining, 18);
    assert.equal(expectedDays, 18);
    assert.equal(snapshot.formattedDate, expectedFormatted);

    const user = makeTestUser({ examDate: scheduledIso, targetBand: 8.0 });
    const homeHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(HomeDashboard, {
        user,
        onNavigate: () => {},
        onShowToast: () => {},
        onOpenBandModal: () => {},
      })
    );
    const practiceHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(PracticePage, {
        onNavigate: () => {},
      })
    );
    const progressHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ProgressPage, {
        user,
        onNavigate: () => {},
        onShowToast: () => {},
        onOpenBandModal: () => {},
      })
    );

    assert.ok(homeHtml.includes(expectedFormatted), `Home missing formatted date ${expectedFormatted}`);
    assert.match(homeHtml, /18.*d|18d/);

    assert.ok(practiceHtml.includes(`${expectedFormatted} (18d)`), `Practice missing "${expectedFormatted} (18d)"`);

    assert.ok(progressHtml.includes(`${expectedFormatted} (18d)`), `Progress header missing "${expectedFormatted} (18d)"`);
    assert.ok(progressHtml.includes(`${expectedFormatted} (18d left)`), `Progress curve card missing "${expectedFormatted} (18d left)"`);

    // Clearing the exam date updates the store immediately back to Not scheduled
    setSavedExamDate(null);
    assert.equal(getExamDateSnapshot().statusLabel, 'Not scheduled');
  });
});
