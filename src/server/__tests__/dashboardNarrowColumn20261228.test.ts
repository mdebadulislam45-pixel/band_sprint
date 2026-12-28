import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { deriveDailyMinutes } from '../../utils/studentNumbers';

const read = (path: string) => readFileSync(path, 'utf8');

describe('dashboard narrow-column screenshot fix', () => {
  const home = read('src/components/HomeDashboard.tsx');
  const blocks = read('src/components/home/HomeExtendedBlocks.tsx');

  it('Daily Sprint launcher stacks: text full width, buttons below', () => {
    assert.match(home, /home-daily-sprint-launcher/);
    assert.doesNotMatch(home, /sm:flex-row sm:items-center justify-between gap-4/);
    assert.match(home, /space-y-1 min-w-0 flex-1/);
    assert.match(home, /flex items-center gap-2 flex-wrap w-full sm:justify-end/);
  });

  it('heading is short with the quota-pool line as a subtitle', () => {
    assert.match(home, />\s*Daily IELTS Sprint\s*</);
    assert.match(home, /4 daily ring tasks fed by 5 Bangla quota pools/);
    assert.doesNotMatch(home, /Daily IELTS Sprint — 4 daily ring tasks/);
  });

  it('Pomodoro meta has no orphan separator dots', () => {
    assert.doesNotMatch(home, /<span aria-hidden="true">·<\/span>/);
    assert.match(home, /blocks · \{sprintProgress\.pomodoroFocusMinutesLogged\}m today/);
  });

  it('one daily goal: stored 60 wins everywhere, default is 30', () => {
    assert.equal(deriveDailyMinutes({ profileDailyMinutes: 60 }), 60);
    assert.equal(deriveDailyMinutes({}), 30);
    // HomeDashboard derives once and passes it down; sidebar never re-derives.
    assert.equal((home.match(/dailyGoalMinutes=\{dailyGoalMinutes\}/g) || []).length, 2);
    assert.match(blocks, /dailyGoalMinutesProp/);
    // Budget follows the goal until explicitly chosen.
    assert.match(home, /budgetExplicitlyChosen/);
    assert.match(home, /if \(!budgetExplicitlyChosen\) setSprintBudget\(dailyGoalMinutes\)/);
  });

  it('goal row value cannot fragment into stacked pieces', () => {
    assert.match(blocks, /today-goal-minutes/);
    assert.match(blocks, /tabular-nums whitespace-nowrap/);
  });
});
