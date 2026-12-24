import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  dayNumberFromDateKey,
  getDailyRotationMeta,
  getDailyRotationSlice,
  getDhakaDateKey,
  rotationCycleDays
} from '../../utils/dailySprintRotation';
import {
  getFullIdiomPool,
  getFullPhrasePool,
  getFullVocabPool,
  getRotatedDailySprintPools
} from '../../utils/smartSprintEngine';

const addDays = (dateKey: string, days: number): string => {
  const base = new Date(`${dateKey}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
};

const overlap = (a: string[], b: string[]): string[] => a.filter((x) => b.includes(x));

describe('daily sprint rotation (pure module)', () => {
  const pool = Array.from({ length: 100 }, (_, i) => `item-${i}`);

  it('consecutive days are disjoint, including across cycle boundaries', () => {
    // 100 items / 10 per day = 10-day cycles; span 3 full cycles.
    let prev: string[] | null = null;
    for (let d = 0; d < 31; d++) {
      const slice = getDailyRotationSlice(pool, 10, {
        dateKey: addDays('2026-12-24', d),
        userId: 'user-a',
        poolId: 'vocabulary'
      });
      assert.equal(slice.length, 10);
      assert.equal(new Set(slice).size, 10, 'no duplicates within a day');
      if (prev) {
        assert.deepEqual(overlap(slice, prev), [], `day ${d} repeats yesterday`);
      }
      prev = slice;
    }
  });

  it('no repeat until the pool is exhausted; next cycle reshuffles', () => {
    const cycleDays = rotationCycleDays(pool.length, 10);
    const meta = getDailyRotationMeta(pool.length, 10, {
      dateKey: '2026-12-24',
      poolId: 'vocabulary'
    });
    const cycleStart = addDays('2026-12-24', -meta.dayInCycle);
    const seen: string[] = [];
    for (let d = 0; d < cycleDays; d++) {
      seen.push(
        ...getDailyRotationSlice(pool, 10, {
          dateKey: addDays(cycleStart, d),
          userId: 'user-a',
          poolId: 'vocabulary'
        })
      );
    }
    assert.equal(seen.length, pool.length);
    assert.equal(new Set(seen).size, pool.length, 'every item exactly once per cycle');

    const firstDayThisCycle = getDailyRotationSlice(pool, 10, {
      dateKey: cycleStart,
      userId: 'user-a',
      poolId: 'vocabulary'
    });
    const firstDayNextCycle = getDailyRotationSlice(pool, 10, {
      dateKey: addDays(cycleStart, cycleDays),
      userId: 'user-a',
      poolId: 'vocabulary'
    });
    assert.notDeepEqual(firstDayNextCycle, firstDayThisCycle, 'next cycle is reshuffled');
  });

  it('same date + user is deterministic; different user differs', () => {
    const opts = { dateKey: '2026-12-24', poolId: 'vocabulary' };
    const a1 = getDailyRotationSlice(pool, 10, { ...opts, userId: 'user-a' });
    const a2 = getDailyRotationSlice(pool, 10, { ...opts, userId: 'user-a' });
    const b = getDailyRotationSlice(pool, 10, { ...opts, userId: 'user-b' });
    assert.deepEqual(a1, a2);
    assert.notDeepEqual(a1, b);
    assert.ok(overlap(a1, b).length < 10, 'different users get different sets');
  });

  it('partial last day of a cycle still completes the pool without repeats', () => {
    const small = Array.from({ length: 22 }, (_, i) => `g-${i}`); // grammar-sized
    const meta = getDailyRotationMeta(small.length, 6, { dateKey: '2026-12-24', poolId: 'grammar' });
    assert.equal(meta.cycleDays, 4);
    const cycleStart = addDays('2026-12-24', -meta.dayInCycle);
    const sizes: number[] = [];
    const seen: string[] = [];
    let prev: string[] | null = null;
    // Include the first day of the next cycle for the boundary check.
    for (let d = 0; d <= meta.cycleDays; d++) {
      const slice = getDailyRotationSlice(small, 6, {
        dateKey: addDays(cycleStart, d),
        userId: 'user-a',
        poolId: 'grammar'
      });
      if (prev) assert.deepEqual(overlap(slice, prev), [], `day ${d} repeats yesterday`);
      if (d < meta.cycleDays) {
        sizes.push(slice.length);
        seen.push(...slice);
      }
      prev = slice;
    }
    assert.deepEqual(sizes, [6, 6, 6, 4]);
    assert.equal(new Set(seen).size, 22);
  });

  it('dayOffset (Fresh Set / retry) advances to a disjoint set', () => {
    const base = getDailyRotationSlice(pool, 10, {
      dateKey: '2026-12-24',
      userId: 'user-a',
      poolId: 'vocabulary'
    });
    const bonus = getDailyRotationSlice(pool, 10, {
      dateKey: '2026-12-24',
      userId: 'user-a',
      poolId: 'vocabulary',
      dayOffset: 1
    });
    assert.deepEqual(overlap(base, bonus), []);
  });

  it('Dhaka date key rolls over at Dhaka midnight, not UTC/device midnight', () => {
    // 2026-12-24T17:59:59Z = 23:59:59 in Dhaka (UTC+6)
    assert.equal(getDhakaDateKey(new Date('2026-12-24T17:59:59Z')), '2026-12-24');
    // 2026-12-24T18:00:00Z = 00:00:00 on 25 Dec in Dhaka
    assert.equal(getDhakaDateKey(new Date('2026-12-24T18:00:00Z')), '2026-12-25');
    // Still 24 Dec in UTC and in US timezones at that instant.
    assert.equal(getDhakaDateKey(new Date('2026-12-24T20:00:00Z')), '2026-12-25');
    assert.equal(dayNumberFromDateKey('2026-12-25') - dayNumberFromDateKey('2026-12-24'), 1);
  });
});

describe('daily sprint pools (wired)', () => {
  it('lexical pools use the expanded pool, not the old capped subsets', () => {
    assert.ok(getFullVocabPool().length > 1000, `vocab pool ${getFullVocabPool().length}`);
    assert.ok(getFullIdiomPool().length > 300, `idiom pool ${getFullIdiomPool().length}`);
    assert.ok(getFullPhrasePool().length > 700, `phrase pool ${getFullPhrasePool().length}`);
    // No duplicate ids in any expanded pool.
    for (const ids of [
      getFullVocabPool().map((v) => v.id),
      getFullIdiomPool().map((i) => i.id),
      getFullPhrasePool().map((p) => p.id)
    ]) {
      assert.equal(new Set(ids).size, ids.length);
    }
  });

  it('every pool is fresh and disjoint day after day (no 7-day repeat)', () => {
    const idsOf = (dateKey: string, userId = 'user-a') => {
      const pools = getRotatedDailySprintPools('standard', dateKey, 0, { userId });
      return [
        pools.vocabulary.map((v) => v.id),
        pools.idioms.map((i) => i.id),
        pools.phrases.map((p) => p.id),
        pools.spelling.map((s) => s.id),
        pools.grammar.map((g) => g.id),
        pools.speakingCards.map((c) => c.id)
      ];
    };
    let prev: string[][] | null = null;
    const weekAgo = idsOf('2026-12-24');
    for (let d = 0; d < 14; d++) {
      const cur = idsOf(addDays('2026-12-24', d));
      if (prev) {
        cur.forEach((ids, i) =>
          assert.deepEqual(overlap(ids, prev![i]), [], `pool ${i} repeats on day ${d}`)
        );
      }
      prev = cur;
    }
    // The old rotation repeated exactly after 7 days. Large pools must
    // still be disjoint a week later; small pools (grammar 22, speaking 4)
    // exhaust sooner, so they only must not return the identical set.
    const plus7 = idsOf('2026-12-31');
    weekAgo.forEach((ids, i) => {
      if (i < 4) {
        assert.deepEqual(overlap(ids, plus7[i]), [], `pool ${i} repeats after 7 days`);
      } else {
        assert.notDeepEqual([...ids].sort(), [...plus7[i]].sort(), `pool ${i} identical after 7 days`);
      }
    });
  });

  it('deterministic per date+user, different across users, full quotas', () => {
    const a = getRotatedDailySprintPools('standard', '2026-12-24', 0, { userId: 'user-a' });
    const aAgain = getRotatedDailySprintPools('standard', '2026-12-24', 0, { userId: 'user-a' });
    const b = getRotatedDailySprintPools('standard', '2026-12-24', 0, { userId: 'user-b' });
    assert.deepEqual(
      a.vocabulary.map((v) => v.id),
      aAgain.vocabulary.map((v) => v.id)
    );
    assert.notDeepEqual(
      a.vocabulary.map((v) => v.id),
      b.vocabulary.map((v) => v.id)
    );
    assert.equal(a.vocabulary.length, 20);
    assert.equal(a.idioms.length, 10);
    assert.equal(a.phrases.length, 10);
    assert.equal(a.spelling.length, 40);
    assert.equal(a.speakingCards.length, 1);
  });
});
