import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMomentumDays,
  buildMomentumSparkline,
  buildSprintPlan,
  deriveWeeklyMomentum
} from '../../utils/dashboardBlueprint';
import { normalizeSearchText, searchVocabItems } from '../../utils/globalSearchVocab';
import { getRotatedDailySprintPools } from '../../utils/smartSprintEngine';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('phase3 dashboard — Up Next 10/25/60 budget', () => {
  it('a divisible top item is started partially instead of skipped for lower priority', () => {
    const plan = buildSprintPlan({
      budget: 10,
      dueVaultCount: 2,
      dueDailyReviewCount: 30,
      weakestSkill: 'writing',
      hasBaseline: true
    });
    assert.equal(plan.items[0].id, 'due-daily');
    assert.equal(plan.items[0].minutes, 10);
    assert.equal(plan.items[0].isPartial, true);
    assert.match(plan.items[0].detail, /rest stays due/);
    assert.ok(plan.totalMinutes <= 10);
    assert.ok(plan.deferredCount > 0);
  });

  it('Up Next hero and sprint plan share one budget state', () => {
    const home = read('src/components/HomeDashboard.tsx');
    assert.match(home, /budget=\{sprintBudget\}/);
    assert.match(home, /onBudgetChange=\{handleSprintBudgetChange\}/);
    const card = read('src/components/home/SmartNextActionCard.tsx');
    assert.match(card, /up-next-budget-\$\{minutes\}/);
    assert.match(card, /up-next-budget-fit/);
    assert.match(card, /Longer than your \$\{budget\}-minute budget/);
    const selector = read('src/components/home/DashboardBlueprintCards.tsx');
    assert.match(selector, /time estimates/);
    assert.match(selector, /estimated bands from your diagnostic\/mocks/);
    assert.doesNotMatch(selector, /measured bands only/);
  });
});

describe('phase3 dashboard — weekly momentum sparkline', () => {
  it('sparkline dots are the last 7 logged days, flat and honest when empty', () => {
    const days = buildMomentumDays({
      todayKey: '2026-12-28',
      count: 14,
      minutesByDate: { '2026-12-28': 30, '2026-12-26': 15, '2026-12-20': 99 }
    });
    const spark = buildMomentumSparkline(days);
    assert.equal(spark.dots.length, 7);
    assert.equal(spark.maxMinutes, 30);
    assert.equal(spark.hasData, true);
    assert.equal(spark.dots[6].minutes, 30);
    assert.ok(spark.dots[6].y < spark.dots[5].y);

    const empty = buildMomentumSparkline(
      buildMomentumDays({ todayKey: '2026-12-28', count: 14 })
    );
    assert.equal(empty.hasData, false);
    assert.ok(empty.dots.every((d) => d.y === empty.dots[0].y));

    const behind = deriveWeeklyMomentum(
      buildMomentumDays({
        todayKey: '2026-12-28',
        count: 14,
        minutesByDate: { '2026-12-28': 5, '2026-12-20': 200 }
      })
    );
    assert.doesNotMatch(behind.headline, /closes the gap/);
  });

  it('dashboard surfaces sparkline, trap grouping and printable snapshot', () => {
    const blocks = read('src/components/home/HomeExtendedBlocks.tsx');
    assert.match(blocks, /weekly-momentum-sparkline/);
    assert.match(blocks, /No forecast|no forecast/);
    assert.match(blocks, /dashboard-due-by-trap/);
    assert.match(blocks, /groupDueMistakesByTrap/);
    assert.match(blocks, /open-printable-snapshot-btn/);
    assert.match(blocks, /PrintablePracticeReportModal/);
  });
});

describe('phase3 daily — targets 20/10/10/30-50 with Bangla', () => {
  it('standard pools are 20 vocab / 10 idioms / 10 phrases / 40 spelling, all Bangla-bearing', () => {
    const pools = getRotatedDailySprintPools('standard', '2026-12-28', 0, { userId: null });
    assert.equal(pools.vocabulary.length, 20);
    assert.equal(pools.idioms.length, 10);
    assert.equal(pools.phrases.length, 10);
    assert.ok(pools.spelling.length >= 30 && pools.spelling.length <= 50);
    for (const item of pools.vocabulary) assert.ok(item.banglaMeaning.trim(), item.word);
    for (const item of pools.idioms) assert.ok(item.banglaMeaning.trim(), item.idiom);
    for (const item of pools.phrases) assert.ok(item.banglaMeaning.trim(), item.phrase);
    for (const item of pools.spelling) assert.ok(item.banglaMeaning.trim(), item.word);
    for (const rule of pools.grammar) assert.ok(rule.banglaExplanation.trim(), rule.title);
    const hub = read('src/components/daily/PomodoroDailySprintHub.tsx');
    assert.match(hub, /daily-targets-summary/);
    assert.match(hub, /Standard \(\{dailyQuotaLabel\('standard', sprintState\.synonymDailyCount, sprintState\.sentenceStructureDailyCount\)\}\)/);
  });

  it('post-sprint exam never floors a low score at Band 6.5 and labels the estimate', () => {
    const exam = read('src/components/daily/DailyMasteryExamModal.tsx');
    assert.match(exam, /scorePct >= 18/);
    assert.match(exam, /not an IELTS band score/);
    assert.match(exam, /Section split not saved/);
    assert.doesNotMatch(exam, /total: 4, pct: cloudSummary\.scorePct/);
  });
});

describe('phase3 search — Cmd-K Bangla vocab search', () => {
  const items = [
    { item: 'Abundant', banglaMeaning: 'প্রচুর', definition: 'plentiful', category: 'vocab' },
    { item: 'Mitigate', banglaMeaning: 'কমানো / প্রশমিত করা', definition: 'make less severe', category: 'vocab' },
    { item: 'Severe', banglaMeaning: 'গুরুতর', definition: 'very great; mitigate in passing', category: 'vocab' },
    { item: 'Broken', banglaMeaning: null, definition: null, category: 'vocab' }
  ];

  it('Bangla meaning hits rank above definition-only hits; multi-token Bangla matches', () => {
    assert.equal(searchVocabItems(items, 'কমানো')[0].item, 'Mitigate');
    assert.equal(searchVocabItems(items, 'প্রশমিত করা')[0].item, 'Mitigate');
    assert.equal(searchVocabItems(items, 'mitigate')[0].item, 'Mitigate');
    assert.deepEqual(searchVocabItems(items, 'কমানো nonexistenttoken'), []);
    assert.deepEqual(searchVocabItems(items, '   '), []);
    assert.equal(normalizeSearchText('  ৫০  '), '50');
  });

  it('modal uses ranked search and advertises Bangla', () => {
    const modal = read('src/components/modals/GlobalSearchModal.tsx');
    assert.match(modal, /searchVocabItems\(vocabItems, query, 8\)/);
    assert.match(modal, /বাংলা অর্থ/);
    assert.doesNotMatch(modal, /leaderboard/);
  });
});

describe('phase3 honesty — no velocity predictions in dashboard/daily scope', () => {
  it('overlay, home velocity card/gauge and daily trigger show recorded pace only', () => {
    for (const rel of [
      'src/components/daily/SmartSprintIntelligenceOverlay.tsx',
      'src/components/home/SprintVelocityCard.tsx',
      'src/components/home/SprintVelocityGauge.tsx'
    ]) {
      const src = read(rel);
      assert.doesNotMatch(src, /projectedSevenDayReadiness|predictedVelocity|5-Day Forecast|Daily Forecast|Predicted today/, rel);
      assert.match(src, /not forecast|no forecast|Recorded/, rel);
    }
    assert.doesNotMatch(read('src/components/pages/DailySprintPage.tsx'), /Velocity \{/);
    const printable = read('src/components/reports/PrintablePracticeReportModal.tsx');
    assert.match(printable, /Weekly snapshot:/);
    assert.match(printable, /No vault items yet/);
  });
});
