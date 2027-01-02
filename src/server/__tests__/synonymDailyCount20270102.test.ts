import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { SYNONYM_GROUP_COUNT } from '../../data/synonymBank';
import { getRotatedDailySprintPools } from '../../utils/smartSprintEngine';
import { getDhakaDateKey } from '../../utils/dailySprintRotation';
import {
  DAILY_SYNONYM_POOL_SIZE,
  dailyQuotaCounts,
  dailyQuotaLabel,
  deriveDailySprintTodayCounts,
  legacySynonymRotationAnchor,
  mergeDailySprintProgress,
  sanitizeDailySprintProgress,
  setSynonymDailyCount,
  SYNONYM_DAILY_COUNT_CHOICES,
  synonymRotationAnchorOf,
  toggleMasteredSynonym
} from '../../utils/dailySprintProgressStore';

const read = (path: string) => readFileSync(path, 'utf8');
const addDays = (dateKey: string, days: number) => {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const poolIds = (dateKey: string, count: number, anchor = legacySynonymRotationAnchor('2027-01-14')) =>
  getRotatedDailySprintPools('standard', dateKey, 0, {
    userId: 'syn-count-test',
    synonymDailyCount: count as never,
    synonymRotationAnchor: anchor
  }).synonyms.map((g) => g.id);

describe('synonym daily count choice', () => {
  it('defaults to 10, accepts only 5/10/15/20/30, pool size matches bank', () => {
    assert.equal(DAILY_SYNONYM_POOL_SIZE, SYNONYM_GROUP_COUNT);
    assert.equal(sanitizeDailySprintProgress({}).synonymDailyCount, 10);
    assert.equal(sanitizeDailySprintProgress({ synonymDailyCount: 7 }).synonymDailyCount, 10);
    for (const choice of SYNONYM_DAILY_COUNT_CHOICES) {
      assert.equal(
        sanitizeDailySprintProgress({ synonymDailyCount: choice }).synonymDailyCount,
        choice
      );
    }
  });

  it('every choice gives exactly that many per day, no repeat until 620 streamed', () => {
    for (const choice of SYNONYM_DAILY_COUNT_CHOICES) {
      const streamed: string[] = [];
      const days = Math.ceil(SYNONYM_GROUP_COUNT / choice);
      for (let day = 0; day < days; day++) {
        const ids = poolIds(addDays('2027-01-14', day), choice);
        assert.equal(ids.length, choice, `${choice}/day on day ${day}`);
        assert.equal(new Set(ids).size, choice, `${choice}/day duplicate in one day`);
        streamed.push(...ids);
      }
      assert.equal(
        new Set(streamed.slice(0, SYNONYM_GROUP_COUNT)).size,
        SYNONYM_GROUP_COUNT,
        `${choice}/day repeated before exhaustion`
      );
    }
  });

  it('changing count mid-cycle keeps the stream: no repeats, no skips', () => {
    const streamed: string[] = [];
    let anchor = legacySynonymRotationAnchor('2027-01-14');
    let count = 10;
    // 5 days at 10, then 20/day, then 5/day, then 30/day until exhausted.
    const plan: Array<{ days: number; count: number }> = [
      { days: 5, count: 10 },
      { days: 10, count: 20 },
      { days: 10, count: 5 },
      { days: 20, count: 30 }
    ];
    let day = 0;
    for (const step of plan) {
      if (step.count !== count) {
        // Re-base exactly like setSynonymDailyCount: anchor to today's
        // stream start under the old count.
        const consumed = streamed.length;
        anchor = {
          dateKey: addDays('2027-01-14', day),
          offset: consumed % SYNONYM_GROUP_COUNT,
          cycle: anchor.cycle + Math.floor(consumed / SYNONYM_GROUP_COUNT),
          legacyCycle: anchor.legacyCycle
        };
        count = step.count;
      }
      for (let i = 0; i < step.days && streamed.length < SYNONYM_GROUP_COUNT; i++, day++) {
        const ids = poolIds(addDays('2027-01-14', day), count, anchor);
        assert.equal(ids.length, count);
        streamed.push(...ids.slice(0, SYNONYM_GROUP_COUNT - streamed.length));
      }
    }
    assert.equal(streamed.length, SYNONYM_GROUP_COUNT);
    assert.equal(new Set(streamed).size, SYNONYM_GROUP_COUNT);
  });

  it('changing count today resizes from the same start; surplus mastered kept, capped', () => {
    const today = getDhakaDateKey();
    const base = sanitizeDailySprintProgress({});
    const defaultIds = getRotatedDailySprintPools('standard', today, 0, {
      userId: 'syn-count-test',
      synonymDailyCount: base.synonymDailyCount,
      synonymRotationAnchor: synonymRotationAnchorOf(base)
    }).synonyms.map((g) => g.id);
    assert.equal(defaultIds.length, 10);

    const expanded = setSynonymDailyCount(base, 20, 1000);
    const expandedIds = getRotatedDailySprintPools('standard', today, 0, {
      userId: 'syn-count-test',
      synonymDailyCount: expanded.synonymDailyCount,
      synonymRotationAnchor: synonymRotationAnchorOf(expanded)
    }).synonyms.map((g) => g.id);
    assert.equal(expandedIds.length, 20);
    assert.deepEqual(expandedIds.slice(0, 10), defaultIds);

    // Practise 8, then shrink to 5: ids retained, today count caps at 5.
    let practised = base;
    for (const id of defaultIds.slice(0, 8)) practised = toggleMasteredSynonym(practised, id);
    const shrunk = setSynonymDailyCount(practised, 5, 2000);
    assert.equal(shrunk.masteredSynonymIds.length, 8);
    const counts = deriveDailySprintTodayCounts(shrunk, 30);
    assert.equal(counts.synonyms, 5);
    assert.equal(counts.quotaTotal, dailyQuotaCounts('standard', 5).total);
    assert.ok(counts.planParts.some((part) => part.done === 5 && part.total === 5));
    // Expanding again counts the retained work again — no data loss.
    const reExpanded = setSynonymDailyCount(shrunk, 10, 3000);
    assert.equal(deriveDailySprintTodayCounts(reExpanded, 30).synonyms, 8);
  });

  it('totals move with the choice in both tiers', () => {
    assert.equal(dailyQuotaCounts('standard', 5).total, 101);
    assert.equal(dailyQuotaCounts('standard', 10).total, 106);
    assert.equal(dailyQuotaCounts('standard', 30).total, 126);
    assert.equal(dailyQuotaCounts('light', 5).total, 59);
    assert.equal(dailyQuotaCounts('light', 30).total, 84);
    assert.equal(dailyQuotaLabel('standard', 20), '20/10/10/40/6/20/10');
    assert.equal(dailyQuotaLabel('light'), '10/5/5/20/4/10/10');
  });

  it('persists across rollover and merges newest-change-wins', () => {
    const chosen = setSynonymDailyCount(sanitizeDailySprintProgress({}), 30, 5000);
    const roundTripped = sanitizeDailySprintProgress(JSON.parse(JSON.stringify(chosen)));
    assert.equal(roundTripped.synonymDailyCount, 30);
    assert.equal(roundTripped.synonymDailyCountUpdatedAt, 5000);

    const rolled = sanitizeDailySprintProgress({ ...chosen, dateKey: '2020-01-01' });
    assert.equal(rolled.synonymDailyCount, 30);
    assert.equal(rolled.masteredSynonymIds.length, 0);

    const older = setSynonymDailyCount(sanitizeDailySprintProgress({}), 20, 1000);
    const newer = setSynonymDailyCount(sanitizeDailySprintProgress({}), 5, 2000);
    assert.equal(mergeDailySprintProgress(older, newer).synonymDailyCount, 5);
    assert.equal(mergeDailySprintProgress(newer, older).synonymDailyCount, 5);
    // Anchor travels with the winning count.
    const merged = mergeDailySprintProgress(older, newer);
    assert.equal(merged.synonymRotationAnchorOffset, newer.synonymRotationAnchorOffset);
  });

  it('selector is in hub + synonyms page with Bangla label; sync carries the fields', () => {
    const selector = read('src/components/daily/SynonymDailyCountSelector.tsx');
    assert.match(selector, /প্রতিদিন সমার্থক শব্দ/);
    assert.match(selector, /SYNONYM_DAILY_COUNT_CHOICES/);
    assert.match(read('src/components/daily/PomodoroDailySprintHub.tsx'), /SynonymDailyCountSelector/);
    assert.match(read('src/components/pages/SynonymLabPage.tsx'), /SynonymDailyCountSelector/);
    const sync = read('src/services/firebaseSyncService.ts');
    for (const field of ['masteredSynonymIds', 'synonymDailyCount', 'synonymRotationAnchorOffset']) {
      assert.ok(sync.includes(field), `sync payload missing ${field}`);
      assert.ok(read('firestore.rules').includes(field), `rules missing ${field}`);
    }
  });
});
