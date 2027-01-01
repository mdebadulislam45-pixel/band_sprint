import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deriveDailyMinutes } from '../../utils/studentNumbers';
import {
  isPathClear,
  pickNextRoamTarget,
  scorePathObstruction,
  getSafeViewportBounds
} from '../../services/barnabyRoamEngine';
import { BARNABY_MIN_TOP } from '../../utils/barnabyPosition';
import {
  readCachedSmartCoachBrief,
  writeCachedSmartCoachBrief,
  type SmartCoachBrief
} from '../../services/smartCoachService';
import { computeExamRunwayPlan } from '../../components/progress/ExamReadinessCurveCard';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Phase E — numbers single source of truth', () => {
  it('deriveDailyMinutes prefers profile, then diagnostic, then survey, else 30', () => {
    assert.equal(deriveDailyMinutes({ diagnosticDailyMinutes: 60, profileDailyMinutes: 45 }), 45);
    assert.equal(deriveDailyMinutes({ profileDailyMinutes: 45, surveyDailyMinutes: 90 }), 45);
    assert.equal(deriveDailyMinutes({ surveyDailyMinutes: 90 }), 90);
    assert.equal(deriveDailyMinutes({}), 30);
    assert.equal(deriveDailyMinutes({ diagnosticDailyMinutes: 0 }), 30);
  });

  it('Progress daily target uses the learner target, not the phase constant', () => {
    const plan = computeExamRunwayPlan({
      examDate: null,
      currentBand: 6.5,
      targetBand: 7.5,
      streakDays: 6,
      dailyMinutes: 60
    });
    assert.equal(plan.dailyFocusMinutes, 60);
    assert.equal(plan.suggestedLoadMinutes, 45);
  });

  it('forecast depends on time available: 9 days closes less gap than 59', () => {
    const soon = new Date(Date.now() + 9 * 86400_000).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 59 * 86400_000).toISOString().slice(0, 10);
    const a = computeExamRunwayPlan({ examDate: soon, currentBand: 6.5, targetBand: 7.5, streakDays: 6 });
    const b = computeExamRunwayPlan({ examDate: later, currentBand: 6.5, targetBand: 7.5, streakDays: 6 });
    const fa = a.trajectoryPoints[a.trajectoryPoints.length - 1].projectedBand;
    const fb = b.trajectoryPoints[b.trajectoryPoints.length - 1].projectedBand;
    assert.ok(fa < fb, `9-day forecast ${fa} must be below 59-day forecast ${fb}`);
  });

  it('readiness label is not mislabelled as modules explored', () => {
    assert.doesNotMatch(read('src/components/home/AIBandScorecard.tsx'), /modules explored/);
  });

  it('exactly one learning-path frontier can be in progress', () => {
    const src = read('src/components/learn/InteractiveLearningPath.tsx');
    assert.doesNotMatch(src, /!frontierAssigned \|\| def\.progressPct > 0/);
  });

  it('vault and drill queues are labelled distinctly', () => {
    assert.match(read('src/components/home/MistakeVaultWidget.tsx'), /Vault cards due/);
    assert.match(read('src/components/daily/WeakSpotWarmupPanel.tsx'), /Drill reviews due/);
    assert.match(read('src/components/daily/WeakSpotWarmupPanel.tsx'), /Most mistakes in/);
  });
});

describe('Phase E — coach cache invalidation', () => {
  it('cached brief is rejected when the streak changed', () => {
    const store = new Map<string, string>();
    (globalThis as any).sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k)
    };
    const brief = { headline: 'Lock in your streak', microSteps: [] } as unknown as SmartCoachBrief;
    writeCachedSmartCoachBrief('daily_plan', brief, 5);
    assert.equal(readCachedSmartCoachBrief('daily_plan', 5)?.headline, 'Lock in your streak');
    assert.equal(readCachedSmartCoachBrief('daily_plan', 6), null);
    delete (globalThis as any).sessionStorage;
  });
});

describe('Phase E — Barnaby roaming path avoidance', () => {
  const size = { width: 104, height: 132 };
  const wall = [{ left: 400, top: 0, right: 520, bottom: 900, priority: 'high' as const }];

  it('scorePathObstruction detects crossing a card between clear endpoints', () => {
    assert.ok(scorePathObstruction({ x: 100, y: 300 }, { x: 800, y: 300 }, size, wall) > 0);
    assert.equal(isPathClear({ x: 100, y: 300 }, { x: 800, y: 300 }, size, wall), false);
    assert.equal(isPathClear({ x: 100, y: 300 }, { x: 200, y: 300 }, size, wall), true);
  });

  it('pickNextRoamTarget prefers a path-clear destination and reports clear', () => {
    const pick = pickNextRoamTarget({
      current: { x: 100, y: 300 },
      viewportWidth: 1280,
      viewportHeight: 800,
      obstacles: wall,
      rng: () => 0.5
    });
    assert.equal(pick.clear, true);
    assert.equal(isPathClear({ x: 100, y: 300 }, pick.point, size, wall), true);
  });

  it('roam bounds respect the shared header clearance', () => {
    assert.ok(getSafeViewportBounds(1280, 800).minY >= BARNABY_MIN_TOP);
    assert.ok(getSafeViewportBounds(390, 700).minY >= BARNABY_MIN_TOP);
  });

  it('bubble obstruction is interactive controls only, never body text', () => {
    assert.match(read('src/components/FloatingBarnaby.tsx'), /autonomousPhase !== 'walking_out'/);
    assert.doesNotMatch(read('src/components/barnaby/BarnabyMicroBubble.tsx'), /main p/);
    assert.match(read('src/components/barnaby/barnabyGuard.ts'), /BUBBLE_OBSTRUCTION_SELECTOR/);
  });
});

describe('Phase E — privacy, subscription, dead code', () => {
  it('legal modal has a visible loading fallback and sidebar preloads it', () => {
    assert.match(read('src/App.tsx'), /Loading…/);
    assert.match(
      read('src/components/navigation/DesktopSidebar.tsx'),
      /import\('\.\.\/commercial\/TermsAndPrivacyModal'\)/
    );
  });

  it('subscription page is free-for-now with no tier sales or guaranteed band', () => {
    const src = read('src/components/pages/ProfilePage.tsx');
    assert.match(src, /Everything is free right now — all features unlocked/);
    assert.doesNotMatch(src, /fetchPlans/);
    assert.doesNotMatch(src, /৳150|৳300/);
    assert.doesNotMatch(src, /Sprint Master & Intensive Access/);
    assert.doesNotMatch(read('src/services/billingService.ts'), /Guaranteed Band/);
    assert.doesNotMatch(read('src/server/billing.ts'), /Guaranteed Band/);
  });

  it('dead SprintLibraryPage and duplicate FloatingBarnaby are gone', () => {
    assert.equal(fs.existsSync(path.join(root, 'src/server/components/sprint/SprintLibraryPage.tsx')), false);
    assert.equal(fs.existsSync(path.join(root, 'src/components/common/FloatingBarnaby.tsx')), false);
  });

  it('manifest and footer no longer say labs', () => {
    // Manifest generated from vite.config.ts; public duplicate gone.
    assert.equal(fs.existsSync(path.join(root, 'public/manifest.webmanifest')), false);
    assert.doesNotMatch(read('vite.config.ts'), /Writing labs/);
    assert.doesNotMatch(read('vite.config.ts'), /description:\s*\n?\s*'[^']*labs/);
  });

  it('only one primary Open Daily Sprint CTA on Home', () => {
    const home = read('src/components/HomeDashboard.tsx');
    assert.equal((home.match(/Open Daily Sprint/g) || []).length, 1);
    assert.doesNotMatch(read('src/components/home/DailySprintProgressRingCard.tsx'), /Open Daily Sprint/);
  });
});
