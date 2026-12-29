import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  deriveBarnabyTip,
  deriveNextBestAction,
  deriveSecondarySignals,
  examUrgency,
  timeOfDayBucket,
  type SmartDashboardInput
} from '../../utils/smartDashboard';
import {
  parseUiSoundPreference,
  shouldPlayUiSound
} from '../../utils/uiSoundGate';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const base: SmartDashboardInput = {
  hasBaseline: true,
  weakestSkill: 'writing',
  weakestBand: 6.0,
  dueVaultCount: 0,
  dueDailyReviewCount: 0,
  streakDays: 0,
  activeToday: true,
  todayMinutes: 30,
  dailyGoalMinutes: 30,
  examDaysRemaining: null,
  examDateLabel: null,
  activeSession: null
};

describe('Part A — smart dashboard next best action', () => {
  it('resume beats everything; due reviews beat weakest skill', () => {
    const resume = deriveNextBestAction({
      ...base,
      dueVaultCount: 5,
      activeSession: { title: 'Reading Test 3', route: '/practice/reading' }
    });
    assert.equal(resume.kind, 'resume');

    const due = deriveNextBestAction({ ...base, dueVaultCount: 2, dueDailyReviewCount: 3 });
    assert.equal(due.kind, 'due-reviews');
    assert.match(due.label, /Clear 5 due reviews/);
    assert.match(due.reason, /3 Daily Sprint/);
    assert.match(due.reason, /2 Mistake Vault/);
    assert.equal(due.route, '/learn/daily-sprint');

    const vaultOnly = deriveNextBestAction({ ...base, dueVaultCount: 1 });
    assert.equal(vaultOnly.route, '/progress/mistakes');
    assert.match(vaultOnly.label, /Clear 1 due review$/);
  });

  it('no baseline routes to diagnostic and never invents a band', () => {
    const action = deriveNextBestAction({
      ...base,
      hasBaseline: false,
      weakestSkill: null,
      weakestBand: null
    });
    assert.equal(action.kind, 'diagnostic');
    assert.doesNotMatch(action.reason, /Band \d/);
    const signals = deriveSecondarySignals({
      ...base,
      hasBaseline: false,
      weakestSkill: null,
      weakestBand: null
    });
    assert.equal(signals[0].value, 'Not assessed');
    assert.equal(signals[3].value, 'Not set');
  });

  it('weakest skill cites the measured band and exam countdown', () => {
    const action = deriveNextBestAction({ ...base, examDaysRemaining: 10, examDateLabel: '7 Jan' });
    assert.equal(action.kind, 'weakest-skill');
    assert.match(action.reason, /Writing is your lowest measured skill at Band 6\.0/);
    assert.match(action.reason, /10 days to your exam/);
    assert.equal(action.route, '/practice/writing');
  });

  it('streak-at-risk and daily-goal only when no weaker signal leads', () => {
    const streak = deriveNextBestAction({
      ...base,
      weakestSkill: null,
      weakestBand: null,
      streakDays: 4,
      activeToday: false,
      todayMinutes: 0
    });
    assert.equal(streak.kind, 'streak');
    assert.match(streak.label, /4-day streak/);

    const goal = deriveNextBestAction({
      ...base,
      weakestSkill: null,
      weakestBand: null,
      todayMinutes: 10,
      dailyGoalMinutes: 30
    });
    assert.equal(goal.kind, 'daily-goal');
    assert.match(goal.reason, /10 of 30 minutes/);
    assert.match(goal.reason, /20 to go/);
  });

  it('exam urgency buckets are honest about unset and passed dates', () => {
    assert.equal(examUrgency(null), 'unset');
    assert.equal(examUrgency(-1), 'passed');
    assert.equal(examUrgency(0), 'imminent');
    assert.equal(examUrgency(7), 'imminent');
    assert.equal(examUrgency(30), 'soon');
    assert.equal(examUrgency(31), 'planned');
    const passed = deriveSecondarySignals({ ...base, examDaysRemaining: -1, examDateLabel: '1 Dec' });
    assert.equal(passed[3].value, 'Date passed');
  });
});

describe('Part E — adaptive Barnaby tip', () => {
  it('adapts to due items, weakest skill, streak risk and exam proximity', () => {
    assert.equal(deriveBarnabyTip({ ...base, dueDailyReviewCount: 2 }, 10).id, 'due-reviews');
    assert.equal(
      deriveBarnabyTip({ ...base, hasBaseline: false, weakestSkill: null, weakestBand: null }, 10).id,
      'diagnostic'
    );
    assert.equal(deriveBarnabyTip({ ...base, examDaysRemaining: 3 }, 10).id, 'exam-imminent-weakest');
    assert.equal(
      deriveBarnabyTip({ ...base, streakDays: 5, activeToday: false }, 10).id,
      'streak-risk'
    );
    const weakest = deriveBarnabyTip(base, 10);
    assert.equal(weakest.id, 'weakest-writing');
    assert.match(weakest.body, /Band 6\.0/);
  });

  it('falls back to time of day, with a rest tip late at night', () => {
    const calm: SmartDashboardInput = { ...base, weakestSkill: null, weakestBand: null, activeToday: false, todayMinutes: 0 };
    assert.equal(deriveBarnabyTip(calm, 8).id, 'morning');
    assert.equal(deriveBarnabyTip(calm, 14).id, 'afternoon');
    assert.equal(deriveBarnabyTip(calm, 20).id, 'evening');
    const night = deriveBarnabyTip(calm, 2);
    assert.equal(night.id, 'late-night');
    assert.equal(night.actionLabel, null);
    assert.equal(night.avatarState, 'sleeping');
    assert.equal(timeOfDayBucket(23), 'late-night');
    assert.equal(timeOfDayBucket(5), 'morning');
  });

  it('tip card is dismissible, exam-hidden and keeps Barnaby identity', () => {
    const card = read('src/components/home/SmartNextActionCard.tsx');
    assert.match(card, /barnaby-tip-dismiss/);
    assert.match(card, /TIP_DISMISSED_KEY/);
    assert.match(card, /!examActive && !tipDismissed/);
    assert.match(card, /__BANDSPRINT_ACTIVE_EXAM__/);
    // Existing purple fox/cat avatar, lazy-loaded — no new mascot art.
    assert.match(card, /import\('\.\.\/common\/BarnabyAvatar'\)/);
    assert.doesNotMatch(card, /owl|dragon/i);
  });
});

describe('Part D — UI sound gating', () => {
  const on = { enabled: true, pathname: '/home', examActive: false, audioPlaying: false };

  it('off by default: only an explicit stored true opts in', () => {
    assert.equal(parseUiSoundPreference(null), false);
    assert.equal(parseUiSoundPreference(undefined), false);
    assert.equal(parseUiSoundPreference('false'), false);
    assert.equal(parseUiSoundPreference('true'), true);
    assert.deepEqual(shouldPlayUiSound({ ...on, enabled: false }), {
      play: false,
      reason: 'disabled'
    });
  });

  it('never during CD exam, listening route, partner call or playing audio', () => {
    assert.equal(shouldPlayUiSound(on).play, true);
    assert.equal(shouldPlayUiSound({ ...on, examActive: true }).reason, 'exam-active');
    assert.equal(
      shouldPlayUiSound({ ...on, pathname: '/practice/listening/exam' }).reason,
      'exam-route'
    );
    assert.equal(
      shouldPlayUiSound({ ...on, pathname: '/practice/listening' }).reason,
      'listening-route'
    );
    assert.equal(
      shouldPlayUiSound({ ...on, pathname: '/practice/listening/lab' }).reason,
      'listening-route'
    );
    assert.equal(
      shouldPlayUiSound({ ...on, pathname: '/learn/coaches/partners/call' }).reason,
      'partner-call'
    );
    assert.equal(shouldPlayUiSound({ ...on, audioPlaying: true }).reason, 'audio-playing');
    // Mock-test hub (selection) is not an exam; the overlay flag gates it.
    assert.equal(shouldPlayUiSound({ ...on, pathname: '/practice/mock-tests' }).play, true);
  });

  it('AudioManager routes every UI sound through the gate, default off', () => {
    const mgr = read('src/services/AudioManager.ts');
    assert.match(mgr, /private uiSoundsEnabled: boolean = false/);
    assert.match(mgr, /parseUiSoundPreference\(raw\)/);
    assert.match(mgr, /shouldPlayUiSound\(\{/);
    assert.doesNotMatch(mgr, /if \(!this\.uiSoundsEnabled\) return;/);
    assert.equal((mgr.match(/if \(!this\.canPlayUiSound\(\)\) return;/g) || []).length, 5);
    const toggle = read('src/components/common/UiSoundToggle.tsx');
    assert.match(toggle, /role="switch"/);
    assert.match(toggle, /Never in exams or listening/);
  });
});

describe('Parts B & C — design tokens and transitions', () => {
  it('route entrance never starts invisible and respects reduced motion', () => {
    const css = read('src/index.css');
    assert.match(css, /@keyframes bs-route-enter \{\s*from \{\s*opacity: 0\.35;/);
    assert.match(css, /\.bs-route-enter \{\s*animation: bs-route-enter 0\.22s/);
    assert.match(
      css,
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.bs-route-enter,\s*\.bs-skeleton \{\s*animation: none !important;/
    );
    const app = read('src/App.tsx');
    // Premium layer: routeTransitionClass gives non-exam routes the
    // bs-route-enter entrance and strict exam routes bs-exam-quiet.
    assert.match(app, /className=\{routeTransitionClass\(hideExamChrome\)\}/);
    assert.match(app, /key=\{`\$\{currentPath\}:\$\{user\?\.id \|\| 'guest'\}`\}/);
  });

  it('skeleton continuity: loader and card share the shimmer token', () => {
    const loader = read('src/components/common/LoadingStates.tsx');
    assert.match(loader, /bs-skeleton/);
    assert.doesNotMatch(loader, /animate-pulse/);
    const primitives = read('src/components/common/DesignPrimitives.tsx');
    assert.match(primitives, /export const SectionCard/);
    assert.match(primitives, /export const EmptyState/);
    assert.match(primitives, /export const CardSkeleton/);
  });

  it('dashboard wiring reads existing derivations read-only', () => {
    const home = read('src/components/HomeDashboard.tsx');
    assert.match(home, /deriveActivitySummary\(\{/);
    assert.match(home, /deriveVaultCounts\(mistakes\)\.due/);
    assert.match(home, /<SmartNextActionCard/);
    // studentNumbers is imported, never reimplemented here.
    assert.doesNotMatch(home, /function deriveVaultCounts|function deriveActivitySummary/);
  });
});
