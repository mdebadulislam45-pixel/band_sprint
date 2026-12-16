import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { StreakCounterBadge } from '../../components/common/StreakCounterBadge';
import { recordActivity, toggleMissionProgress } from '../../services/streakService';

test('StreakCounterBadge renders cleanly across all variants in SSR', () => {
  const inlineHtml = renderToString(
    React.createElement(StreakCounterBadge, { streakDays: 5, variant: 'inline', unit: 'd streak' })
  );
  const heroHtml = renderToString(
    React.createElement(StreakCounterBadge, { streakDays: 12, variant: 'hero', unit: 'd streak' })
  );
  const statHtml = renderToString(
    React.createElement(StreakCounterBadge, { streakDays: 7, variant: 'stat', unit: 'Days', showFlame: false })
  );
  const lightHtml = renderToString(
    React.createElement(StreakCounterBadge, { streakDays: 1, variant: 'light-text', unit: 'day', showFlame: false })
  );

  assert.match(inlineHtml, />5</);
  assert.match(inlineHtml, /d streak/);
  assert.match(inlineHtml, /data-streak-celebrating="false"/);
  assert.match(heroHtml, />12</);
  assert.match(statHtml, />7</);
  assert.match(statHtml, /Days/);
  assert.match(lightHtml, />1</);
  assert.match(lightHtml, /day/);
});

test('streakService emits celebratory detail on streak activation and mission progression', () => {
  const events: Array<{ currentStreak?: number; streakIncremented?: boolean; celebratedUpdate?: boolean }> = [];
  const origWindow = (globalThis as any).window;
  const origCustomEvent = (globalThis as any).CustomEvent;

  class MockCustomEvent {
    type: string;
    detail: any;
    constructor(type: string, init?: { detail?: any }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }

  (globalThis as any).CustomEvent = MockCustomEvent;
  (globalThis as any).window = {
    dispatchEvent: (ev: any) => {
      if (ev?.type === 'bandsprint_streak_updated') {
        events.push(ev.detail || {});
      }
      return true;
    },
  };

  try {
    const state1 = recordActivity('mission', 10, 'test_key_1', 5);
    assert.equal(state1.currentStreak >= 1, true);
    assert.equal(events.length >= 1, true);
    assert.equal(events[0].celebratedUpdate, true);

    const toggled = toggleMissionProgress('sprint_vocab_idioms', 10, ['sprint_vocab_idioms']);
    assert.equal(toggled.isNowCompleted, true);
    assert.equal(events[events.length - 1].celebratedUpdate, true);
  } finally {
    (globalThis as any).window = origWindow;
    (globalThis as any).CustomEvent = origCustomEvent;
  }
});
