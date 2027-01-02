import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  filterSynonymGroups,
  IELTS_SYNONYM_GROUPS,
  SYNONYM_GROUP_COUNT
} from '../../data/synonymBank';
import { getRotatedDailySprintPools } from '../../utils/smartSprintEngine';
import {
  DAILY_QUOTA_COUNTS,
  deriveDailySprintTodayCounts,
  sanitizeDailySprintProgress,
  toggleMasteredSynonym
} from '../../utils/dailySprintProgressStore';
import { audioCacheCategory, remoteClipKey } from '../supabaseAudioStorage';
import { SYNONYM_GROUP_COUNT as HEADLINE_COUNT } from '../../utils/contentCounts';
import { synonymQuizOptions } from '../../components/pages/SynonymLabPage';

const read = (path: string) => readFileSync(path, 'utf8');

describe('synonym bank integrity', () => {
  it('ships 600+ quality groups with unique headwords and full fields', () => {
    assert.ok(SYNONYM_GROUP_COUNT >= 600, `count ${SYNONYM_GROUP_COUNT}`);
    assert.equal(SYNONYM_GROUP_COUNT, IELTS_SYNONYM_GROUPS.length);
    assert.equal(HEADLINE_COUNT, SYNONYM_GROUP_COUNT);
    const headwords = new Set(IELTS_SYNONYM_GROUPS.map((g) => g.headword.toLowerCase()));
    assert.equal(headwords.size, IELTS_SYNONYM_GROUPS.length);
    const ids = new Set(IELTS_SYNONYM_GROUPS.map((g) => g.id));
    assert.equal(ids.size, IELTS_SYNONYM_GROUPS.length);
    for (const group of IELTS_SYNONYM_GROUPS) {
      assert.ok(group.synonyms.length >= 3, group.headword);
      assert.ok(/[\u0980-\u09FF]/.test(group.banglaMeaning), group.headword);
      assert.ok(group.example.trim().length >= 20, group.headword);
      assert.ok(group.trap.trim().length >= 15, group.headword);
      assert.ok(['B2', 'C1', 'C2'].includes(group.cefr), group.headword);
      assert.ok(group.skills.length >= 1, group.headword);
      assert.ok(group.topic.trim(), group.headword);
      for (const alt of group.synonyms) {
        assert.ok(alt.word.trim() && alt.nuance.trim() && alt.register.trim(), group.headword);
        assert.notEqual(alt.word.toLowerCase(), group.headword.toLowerCase());
      }
    }
  });

  it('never claims official Cambridge material', () => {
    const page = read('src/components/pages/SynonymLabPage.tsx');
    assert.match(page, /not official Cambridge material/);
    assert.doesNotMatch(page, /official Cambridge (synonyms|thesaurus|content)/i);
  });

  it('search and skill/topic/CEFR filters work', () => {
    const first = IELTS_SYNONYM_GROUPS[0];
    const byHeadword = filterSynonymGroups({ query: first.headword });
    assert.ok(byHeadword.some((g) => g.id === first.id));
    const bySynonym = filterSynonymGroups({ query: first.synonyms[0].word });
    assert.ok(bySynonym.some((g) => g.id === first.id));
    const writing = filterSynonymGroups({ skill: 'Writing' });
    assert.ok(writing.length > 100 && writing.every((g) => g.skills.includes('Writing')));
    const topic = filterSynonymGroups({ topic: first.topic });
    assert.ok(topic.length > 0 && topic.every((g) => g.topic === first.topic));
    const c1 = filterSynonymGroups({ cefr: 'C1' });
    assert.ok(c1.length > 0 && c1.every((g) => g.cefr === 'C1'));
  });

  it('quiz options contain the correct alternative exactly once', () => {
    for (const group of IELTS_SYNONYM_GROUPS.slice(0, 25)) {
      const options = synonymQuizOptions(group, IELTS_SYNONYM_GROUPS);
      assert.equal(options.length, 3);
      assert.equal(options.filter((o) => o === group.synonyms[0].word).length, 1);
      assert.equal(new Set(options).size, 3);
    }
  });
});

describe('daily sprint synonyms: exactly 10 every day', () => {
  it('quota is 10 in both tiers and totals include it', () => {
    assert.equal(DAILY_QUOTA_COUNTS.standard.synonyms, 10);
    assert.equal(DAILY_QUOTA_COUNTS.light.synonyms, 10);
    assert.equal(DAILY_QUOTA_COUNTS.standard.total, 106);
    assert.equal(DAILY_QUOTA_COUNTS.light.total, 64);
  });

  it('pool is exactly 10, consecutive days differ, no repeat until exhausted', () => {
    const seen = new Set<string>();
    const cycleDays = Math.ceil(SYNONYM_GROUP_COUNT / 10);
    let previous: string[] = [];
    for (let day = 0; day < cycleDays; day++) {
      // Start on a rotation-cycle boundary (dayNumber % 62 === 0 for 620/10).
      const date = new Date(Date.UTC(2027, 0, 14 + day));
      const dateKey = date.toISOString().slice(0, 10);
      const pools = getRotatedDailySprintPools('standard', dateKey, 0, { userId: 'syn-test' });
      const ids = pools.synonyms.map((g) => g.id);
      if (day < cycleDays - 1) assert.equal(ids.length, 10, dateKey);
      assert.equal(new Set(ids).size, ids.length, dateKey);
      for (const id of ids) {
        assert.ok(!seen.has(id), `repeat before exhaustion: ${id} on ${dateKey}`);
        seen.add(id);
      }
      assert.ok(ids.every((id) => !previous.includes(id)), `consecutive overlap ${dateKey}`);
      previous = ids;
    }
    assert.equal(seen.size, SYNONYM_GROUP_COUNT);
    const light = getRotatedDailySprintPools('light', '2027-01-02', 0, { userId: 'syn-test' });
    assert.equal(light.synonyms.length, 10);
  });

  it('mastery counts honestly, capped at 10, no compensation', () => {
    let state = sanitizeDailySprintProgress({});
    const pools = getRotatedDailySprintPools('standard', '2027-01-02', 0, { userId: 'syn-test' });
    for (const group of pools.synonyms.slice(0, 4)) {
      state = toggleMasteredSynonym(state, group.id);
    }
    const counts = deriveDailySprintTodayCounts(state, 30);
    assert.equal(counts.synonyms, 4);
    assert.equal(counts.quotaTotal, 106);
    assert.ok(counts.planParts.some((part) => part.done === 4 && part.total === 10));
    // Surplus ids cannot exceed the quota or compensate other categories.
    const surplus = sanitizeDailySprintProgress({
      ...state,
      masteredSynonymIds: Array.from({ length: 30 }, (_, i) => `syn_fake_${i}`)
    });
    const capped = deriveDailySprintTodayCounts(surplus, 30);
    assert.equal(capped.synonyms, 10);
    assert.equal(capped.vocabulary, 0);
  });
});

describe('synonym audio cache category', () => {
  it('maps to its own Supabase clip category', () => {
    assert.equal(audioCacheCategory('vocabulary_example', 'synonym'), 'synonym');
    assert.equal(remoteClipKey('synonym', 'abc123'), 'clips/synonym/abc123.mp3');
    const page = read('src/components/pages/SynonymLabPage.tsx');
    assert.match(page, /audioCategory: 'synonym'/);
  });
});
