import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMomentumDays,
  buildOfflinePackSnapshot,
  buildSprintPlan,
  buildWeeklyReport,
  cacheOfflinePackSnapshot,
  decodeHighlight,
  deriveSkillReadinessBars,
  deriveWeeklyMomentum,
  DRAFT_AUTOSAVE_INTERVAL_MS,
  encodeHighlight,
  formatDraftSavedLabel,
  groupDueMistakesByTrap,
  loadOfflinePackSnapshot,
  SKILL_TREND_COLORS,
  summarizeOfflinePack
} from '../../utils/dashboardBlueprint';
import type { MistakeItem } from '../../types';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const mistake = (over: Partial<MistakeItem>): MistakeItem => ({
  id: 'm1',
  timestamp: 1,
  module: 'reading',
  title: 'TFNG trap',
  userAnswer: 'TRUE',
  correctAnswer: 'NOT GIVEN',
  explanation: 'Not stated in passage.',
  mastered: false,
  nextReviewAt: 0,
  ...over
});

describe('dashboard blueprint — readiness bars + trend colours', () => {
  it('bars are % of target, weakest flagged, unassessed stays honest', () => {
    const rows = deriveSkillReadinessBars({
      skillBands: { listening: 7.5, reading: 6.0, writing: null, speaking: 6.5 },
      targetBand: 7.5
    });
    assert.equal(rows.length, 4);
    assert.equal(rows[0].pctOfTarget, 100);
    assert.equal(rows[1].isWeakest, true);
    assert.equal(rows[1].gap, 1.5);
    assert.equal(rows[2].band, null);
    assert.equal(rows[2].pctOfTarget, null);
    assert.match(rows[2].statusLabel, /Not assessed/);
  });

  it('skill colours match the trend chart lines and are used by bars', () => {
    const trend = read('src/components/progress/DailyBandTrendChart.tsx');
    for (const [skill, color] of Object.entries(SKILL_TREND_COLORS)) {
      assert.ok(trend.includes(color), `${skill} trend colour ${color}`);
    }
    const cards = read('src/components/home/DashboardBlueprintCards.tsx');
    assert.match(cards, /backgroundColor: row\.color/);
    assert.match(read('src/components/home/ScorePredictorCard.tsx'), /SKILL_TREND_COLORS\[item\.skill\]/);
    assert.match(read('src/components/home/HomeExtendedBlocks.tsx'), /SKILL_TREND_COLORS\[skill\.id\]/);
  });
});

describe('dashboard blueprint — sprint selector filters', () => {
  const base = {
    dueVaultCount: 4,
    dueDailyReviewCount: 6,
    weakestSkill: 'writing' as const,
    weakestLabel: 'Writing',
    recommendedTabLabel: 'grammar',
    hasBaseline: true
  };
  it('never exceeds budget; bigger budget is a superset in priority order', () => {
    const p10 = buildSprintPlan({ ...base, budget: 10 });
    const p25 = buildSprintPlan({ ...base, budget: 25 });
    const p60 = buildSprintPlan({ ...base, budget: 60 });
    for (const plan of [p10, p25, p60]) {
      assert.ok(plan.totalMinutes <= plan.budget);
      assert.ok(plan.items.length > 0);
    }
    assert.ok(p10.items.length < p60.items.length);
    assert.equal(p10.items[0].id, 'due-daily');
    assert.ok(p60.items.some((i) => i.id === 'timed-section'));
    assert.ok(!p10.items.some((i) => i.id === 'timed-section'));
    assert.ok(p10.deferredCount > 0);
  });
  it('no baseline + nothing due starts with the diagnostic', () => {
    const plan = buildSprintPlan({
      budget: 10,
      dueVaultCount: 0,
      dueDailyReviewCount: 0,
      weakestSkill: null,
      hasBaseline: false
    });
    assert.equal(plan.items[0].id, 'diagnostic');
    assert.equal(plan.totalMinutes, 10);
  });
});

describe('dashboard blueprint — vault due grouped by trap', () => {
  it('groups due only, biggest trap first, samples/mastered excluded', () => {
    const now = 1_000_000;
    const groups = groupDueMistakesByTrap(
      [
        mistake({ id: 'a', rootCauseTag: 'extreme_qualifier' }),
        mistake({ id: 'b', rootCauseTag: 'extreme_qualifier' }),
        mistake({ id: 'c', rootCauseTag: 'paraphrase_miss' }),
        mistake({ id: 'd', rootCauseTag: 'paraphrase_miss', nextReviewAt: now + 99999 }),
        mistake({ id: 'e', rootCauseTag: 'paraphrase_miss', mastered: true }),
        mistake({ id: 'sample_x', rootCauseTag: 'paraphrase_miss', isSample: true })
      ],
      now
    );
    assert.equal(groups[0].trapId, 'extreme_qualifier');
    assert.equal(groups[0].count, 2);
    assert.equal(groups[0].sharePct, 67);
    assert.equal(groups.length, 2);
  });
  it('vault UI wires grouped due + global Bangla vocab toggle', () => {
    const vault = read('src/components/MistakeVault.tsx');
    assert.match(vault, /vault-due-by-trap/);
    assert.match(vault, /vault-vocab-bangla-toggle/);
    assert.match(vault, /groupDueMistakesByTrap/);
  });
});

describe('dashboard blueprint — weekly momentum + printable report', () => {
  it('compares this week with the previous seven days', () => {
    const days = buildMomentumDays({
      todayKey: '2026-12-28',
      count: 14,
      minutesByDate: { '2026-12-28': 30, '2026-12-27': 20, '2026-12-20': 10 },
      xpByDate: { '2026-12-28': 50 }
    });
    const momentum = deriveWeeklyMomentum(days);
    assert.equal(momentum.activeDays, 2);
    assert.equal(momentum.totalMinutes, 50);
    assert.equal(momentum.minutesDelta, 40);
    assert.match(momentum.headline, /Momentum up/);
    const report = buildWeeklyReport({
      momentum,
      streakDays: 2,
      skillBands: { listening: 7, reading: 6, writing: null, speaking: 6.5 },
      targetBand: 7.5,
      vaultDueCount: 3,
      vaultMasteredCount: 5,
      spellingMasteredCount: 100,
      spellingTotal: 2109
    });
    assert.ok(report.rows.some((r) => r.label === 'Weekly Report' || r.label.includes('Active days')));
    assert.ok(report.rows.some((r) => /Writing readiness/.test(r.label) && r.value === 'Not assessed'));
    assert.match(report.nextFocus, /due Mistake Vault/);
    assert.match(read('src/components/reports/PrintablePracticeReportModal.tsx'), /printable-weekly-report/);
  });
});

describe('dashboard blueprint — offline packs cache', () => {
  it('snapshots vault due + spelling wrong + today vocab and round-trips', () => {
    const store = new Map<string, string>();
    const fake = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v)
    };
    const snapshot = buildOfflinePackSnapshot({
      mistakes: [mistake({ id: 'due1' }), mistake({ id: 'later', nextReviewAt: Date.now() + 1e9 })],
      spellingWrongWords: ['accommodation', 'accommodation', 'separate'],
      todayVocab: [{ word: 'mitigate', bangla: 'কমানো', meaning: 'reduce' }],
      now: 5_000
    });
    assert.equal(snapshot.vaultDue.length, 1);
    assert.equal(snapshot.spellingWords.length, 2);
    assert.equal(cacheOfflinePackSnapshot(snapshot, fake), true);
    const loaded = loadOfflinePackSnapshot(fake);
    const summary = summarizeOfflinePack(loaded, 5_000 + 1000);
    assert.equal(summary.totalCount, 4);
    assert.equal(summary.isStale, false);
    assert.equal(summarizeOfflinePack(loaded, 5_000 + 25 * 3600 * 1000).isStale, true);
    assert.match(read('src/components/home/HomeExtendedBlocks.tsx'), /OfflinePacksCard/);
  });
});

describe('dashboard blueprint — CD highlighters, divider, draft safety', () => {
  it('highlight colour encoding is backward compatible with legacy drafts', () => {
    assert.deepEqual(decodeHighlight('plain legacy text'), {
      text: 'plain legacy text',
      color: 'yellow'
    });
    assert.deepEqual(decodeHighlight(encodeHighlight('key date', 'pink')), {
      text: 'key date',
      color: 'pink'
    });
    assert.deepEqual(decodeHighlight('note::not a colour'), {
      text: 'note::not a colour',
      color: 'yellow'
    });
  });
  it('writing autosave is 2s with a visible timestamp; dividers are touch+reset', () => {
    assert.equal(DRAFT_AUTOSAVE_INTERVAL_MS, 2000);
    assert.match(formatDraftSavedLabel(null), /saves every 2s/);
    assert.match(formatDraftSavedLabel(1_700_000_000_000, 1_700_000_005_000), /5s ago/);
    const writing = read('src/components/cdielts/CDIELTSWritingExamRoom.tsx');
    assert.match(writing, /DRAFT_AUTOSAVE_INTERVAL_MS/);
    assert.match(writing, /writing-draft-saved-at/);
    assert.match(writing, /writing-split-divider/);
    assert.match(writing, /onTouchStart/);
    assert.match(writing, /onDoubleClick/);
    const reading = read('src/components/reading/ReadingExamMockMode.tsx');
    assert.match(reading, /reading-split-divider/);
    assert.match(reading, /HIGHLIGHTER_COLORS\.map/);
    assert.match(reading, /context-highlight-\$\{color\.id\}-btn/);
  });
});

describe('dashboard blueprint — up next hero + Barnaby stale chip', () => {
  it('up next is labelled with an estimate; Barnaby chip self-refreshes', () => {
    const card = read('src/components/home/SmartNextActionCard.tsx');
    assert.match(card, /up-next-hero/);
    assert.match(card, /Up next · about \$\{estMinutes\} min/);
    assert.match(card, /barnaby-tip-freshness-chip/);
    assert.match(card, /5 \* 60 \* 1000/);
    assert.match(card, /visibilitychange/);
    const home = read('src/components/HomeDashboard.tsx');
    assert.match(home, /SkillReadinessBar/);
    assert.match(home, /SprintBudgetSelector/);
  });
});

it('reaudit 6.8: Continue resume attempt wins before diagnostic', () => {
  const src = fs.readFileSync(path.join(process.cwd(),'src/components/HomeDashboard.tsx'),'utf8');
  // Canonical next action (smartSprintBrief) puts resume first; Home
  // renders that same derivation as the hero primary action.
  assert.match(src, /canonicalAction\.kind === 'resume'/);
  assert.match(src, /resume beats diagnostic\/sprint/);
});
