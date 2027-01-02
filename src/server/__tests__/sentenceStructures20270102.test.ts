import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  SENTENCE_STRUCTURE_BANK,
  SENTENCE_STRUCTURE_COUNT
} from '../../data/sentenceStructureBank';
import { SENTENCE_STRUCTURE_COUNT as HEADLINE_COUNT } from '../../utils/contentCounts';
import { getRotatedDailySprintPools } from '../../utils/smartSprintEngine';
import { getDhakaDateKey } from '../../utils/dailySprintRotation';
import {
  DAILY_QUOTA_COUNTS,
  DAILY_SENTENCE_STRUCTURE_POOL_SIZE,
  dailyQuotaCounts,
  dailyQuotaLabel,
  deriveDailySprintTodayCounts,
  legacySentenceStructureRotationAnchor,
  mergeDailySprintProgress,
  sanitizeDailySprintProgress,
  SENTENCE_STRUCTURE_DAILY_COUNT_CHOICES,
  sentenceStructureRotationAnchorOf,
  setSentenceStructureDailyCount,
  toggleMasteredSentenceStructure
} from '../../utils/dailySprintProgressStore';
import {
  breakPunctuation,
  buildChooseStructureQuestion,
  buildFillStructureQuestion,
  buildSentenceQuestion,
  chunkSentence,
  filterSentenceStructures,
  isBuildOrderCorrect,
  scorePunctuationFix,
  scoreTypingDrill
} from '../../utils/sentenceStructurePractice';
import { audioCacheCategory, remoteClipKey } from '../supabaseAudioStorage';

const read = (path: string) => readFileSync(path, 'utf8');
const addDays = (dateKey: string, days: number) => {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const poolIds = (
  dateKey: string,
  count: number,
  // 2027-02-07 is a rotation-cycle boundary (dayNumber % 44 === 0 for 440/10),
  // so the stream below starts at offset 0 of a fresh cycle.
  anchor = legacySentenceStructureRotationAnchor('2027-02-07')
) =>
  getRotatedDailySprintPools('standard', dateKey, 0, {
    userId: 'sentence-count-test',
    sentenceStructureDailyCount: count as never,
    sentenceStructureRotationAnchor: anchor
  }).sentenceStructures.map((p) => p.id);

describe('sentence structure bank + daily quota', () => {
  it('bank is 440, pool-size constant and headline count agree', () => {
    assert.equal(SENTENCE_STRUCTURE_COUNT, 440);
    assert.equal(DAILY_SENTENCE_STRUCTURE_POOL_SIZE, SENTENCE_STRUCTURE_COUNT);
    assert.equal(HEADLINE_COUNT, SENTENCE_STRUCTURE_COUNT);
    assert.equal(new Set(SENTENCE_STRUCTURE_BANK.map((p) => p.id)).size, 440);
    for (const pattern of SENTENCE_STRUCTURE_BANK) {
      assert.ok(/[\u0980-\u09FF]/.test(pattern.bangla), pattern.id);
      assert.equal(pattern.examples.length, 2, pattern.id);
      assert.ok(pattern.formula && pattern.whenToUse && pattern.trap && pattern.punctuation, pattern.id);
    }
  });

  it('quota is a learner-chosen 10 by default in both tiers; totals include it', () => {
    assert.equal(DAILY_QUOTA_COUNTS.standard.sentenceStructures, 10);
    assert.equal(DAILY_QUOTA_COUNTS.light.sentenceStructures, 10);
    assert.equal(DAILY_QUOTA_COUNTS.standard.total, 106);
    assert.equal(DAILY_QUOTA_COUNTS.light.total, 64);
    assert.equal(sanitizeDailySprintProgress({}).sentenceStructureDailyCount, 10);
    assert.equal(sanitizeDailySprintProgress({ sentenceStructureDailyCount: 7 }).sentenceStructureDailyCount, 10);
    for (const choice of SENTENCE_STRUCTURE_DAILY_COUNT_CHOICES) {
      assert.equal(
        sanitizeDailySprintProgress({ sentenceStructureDailyCount: choice }).sentenceStructureDailyCount,
        choice
      );
    }
    // Totals move with either choice, independently.
    assert.equal(dailyQuotaCounts('standard', 10, 5).total, 101);
    assert.equal(dailyQuotaCounts('standard', 10, 30).total, 126);
    assert.equal(dailyQuotaCounts('standard', 30, 30).total, 146);
    assert.equal(dailyQuotaCounts('light', 5, 5).total, 54);
    assert.equal(dailyQuotaLabel('standard', 10, 20), '20/10/10/40/6/10/20');
    assert.equal(dailyQuotaLabel('light'), '10/5/5/20/4/10/10');
  });

  it('every choice gives exactly that many per day, no repeat until 440 streamed', () => {
    for (const choice of SENTENCE_STRUCTURE_DAILY_COUNT_CHOICES) {
      const streamed: string[] = [];
      const days = Math.ceil(SENTENCE_STRUCTURE_COUNT / choice);
      for (let day = 0; day < days; day++) {
        const ids = poolIds(addDays('2027-02-07', day), choice);
        assert.equal(ids.length, choice, `${choice}/day on day ${day}`);
        assert.equal(new Set(ids).size, choice, `${choice}/day duplicate in one day`);
        streamed.push(...ids);
      }
      assert.equal(
        new Set(streamed.slice(0, SENTENCE_STRUCTURE_COUNT)).size,
        SENTENCE_STRUCTURE_COUNT,
        `${choice}/day repeated before exhaustion`
      );
    }
  });

  it('changing count today resizes from the same start; surplus practised kept, capped', () => {
    const today = getDhakaDateKey();
    const base = sanitizeDailySprintProgress({});
    const defaultIds = getRotatedDailySprintPools('standard', today, 0, {
      userId: 'sentence-count-test',
      sentenceStructureDailyCount: base.sentenceStructureDailyCount,
      sentenceStructureRotationAnchor: sentenceStructureRotationAnchorOf(base)
    }).sentenceStructures.map((p) => p.id);
    assert.equal(defaultIds.length, 10);

    const expanded = setSentenceStructureDailyCount(base, 20, 1000);
    const expandedIds = getRotatedDailySprintPools('standard', today, 0, {
      userId: 'sentence-count-test',
      sentenceStructureDailyCount: expanded.sentenceStructureDailyCount,
      sentenceStructureRotationAnchor: sentenceStructureRotationAnchorOf(expanded)
    }).sentenceStructures.map((p) => p.id);
    assert.equal(expandedIds.length, 20);
    assert.deepEqual(expandedIds.slice(0, 10), defaultIds);

    let practised = base;
    for (const id of defaultIds.slice(0, 8)) practised = toggleMasteredSentenceStructure(practised, id);
    const shrunk = setSentenceStructureDailyCount(practised, 5, 2000);
    assert.equal(shrunk.masteredSentenceStructureIds.length, 8);
    const counts = deriveDailySprintTodayCounts(shrunk, 30);
    assert.equal(counts.sentenceStructures, 5);
    assert.equal(counts.quotaTotal, dailyQuotaCounts('standard', 10, 5).total);
    assert.ok(counts.planParts.some((part) => part.done === 5 && part.total === 5));
    const reExpanded = setSentenceStructureDailyCount(shrunk, 10, 3000);
    assert.equal(deriveDailySprintTodayCounts(reExpanded, 30).sentenceStructures, 8);
    // Surplus fake ids cap at quota and never compensate other categories.
    const surplus = sanitizeDailySprintProgress({
      ...base,
      masteredSentenceStructureIds: Array.from({ length: 40 }, (_, i) => `fake_${i}`)
    });
    const capped = deriveDailySprintTodayCounts(surplus, 30);
    assert.equal(capped.sentenceStructures, 10);
    assert.equal(capped.vocabulary, 0);
  });

  it('selector persistence: rollover keeps choice, merge is newest-change-wins', () => {
    const chosen = setSentenceStructureDailyCount(sanitizeDailySprintProgress({}), 30, 5000);
    const roundTripped = sanitizeDailySprintProgress(JSON.parse(JSON.stringify(chosen)));
    assert.equal(roundTripped.sentenceStructureDailyCount, 30);
    assert.equal(roundTripped.sentenceStructureDailyCountUpdatedAt, 5000);

    const rolled = sanitizeDailySprintProgress({
      ...chosen,
      dateKey: '2020-01-01',
      masteredSentenceStructureIds: ['x']
    });
    assert.equal(rolled.sentenceStructureDailyCount, 30);
    assert.equal(rolled.masteredSentenceStructureIds.length, 0);

    const older = setSentenceStructureDailyCount(sanitizeDailySprintProgress({}), 20, 1000);
    const newer = setSentenceStructureDailyCount(sanitizeDailySprintProgress({}), 5, 2000);
    assert.equal(mergeDailySprintProgress(older, newer).sentenceStructureDailyCount, 5);
    assert.equal(mergeDailySprintProgress(newer, older).sentenceStructureDailyCount, 5);
    const merged = mergeDailySprintProgress(older, newer);
    assert.equal(merged.sentenceStructureRotationAnchorOffset, newer.sentenceStructureRotationAnchorOffset);
    // Practised ids union across devices; synonym choice is independent.
    const a = toggleMasteredSentenceStructure(sanitizeDailySprintProgress({}), 'pattern-a');
    const b = toggleMasteredSentenceStructure(sanitizeDailySprintProgress({}), 'pattern-b');
    assert.deepEqual(
      [...mergeDailySprintProgress(a, b).masteredSentenceStructureIds].sort(),
      ['pattern-a', 'pattern-b']
    );
  });

  it('selector + tab are wired in hub and lab page; sync + rules carry bounded fields', () => {
    const selector = read('src/components/daily/SentenceStructureDailyCountSelector.tsx');
    assert.match(selector, /প্রতিদিন বাক্যের গঠন/);
    assert.match(selector, /SENTENCE_STRUCTURE_DAILY_COUNT_CHOICES/);
    const hub = read('src/components/daily/PomodoroDailySprintHub.tsx');
    assert.match(hub, /SentenceStructureDailyCountSelector/);
    assert.match(hub, /SentenceStructureDailyPanel/);
    assert.match(hub, /'sentence-structures'/);
    assert.match(read('src/components/pages/SentenceStructureLabPage.tsx'), /SentenceStructureDailyCountSelector/);
    const sync = read('src/services/firebaseSyncService.ts');
    const rules = read('firestore.rules');
    for (const field of [
      'masteredSentenceStructureIds',
      'sentenceStructureDailyCount',
      'sentenceStructureDailyCountUpdatedAt',
      'sentenceStructureRotationAnchorDateKey',
      'sentenceStructureRotationAnchorOffset',
      'sentenceStructureRotationAnchorCycle',
      'sentenceStructureRotationLegacyCycle'
    ]) {
      assert.ok(sync.includes(field), `sync payload missing ${field}`);
      assert.ok(rules.includes(field), `rules missing ${field}`);
    }
    assert.match(rules, /sentenceStructureRotationAnchorOffset < 440/);
    assert.match(rules, /isBoundedStringList\(payload\.masteredSentenceStructureIds, 100\)/);
  });
});

describe('sentence structure search/filter helpers', () => {
  it('search matches name, formula and Bangla; filters compose', () => {
    const first = SENTENCE_STRUCTURE_BANK[0];
    assert.ok(filterSentenceStructures(SENTENCE_STRUCTURE_BANK, { query: first.name.slice(0, 12) }).some((p) => p.id === first.id));
    assert.ok(filterSentenceStructures(SENTENCE_STRUCTURE_BANK, { query: first.formula.slice(0, 14) }).some((p) => p.id === first.id));
    const banglaWord = first.bangla.split(/\s+/)[0];
    assert.ok(filterSentenceStructures(SENTENCE_STRUCTURE_BANK, { query: banglaWord }).some((p) => p.id === first.id));

    const writing = filterSentenceStructures(SENTENCE_STRUCTURE_BANK, { skill: 'Writing' });
    assert.ok(writing.length > 0 && writing.every((p) => p.skills.includes('Writing')));
    const conditionals = filterSentenceStructures(SENTENCE_STRUCTURE_BANK, { category: 'conditional' });
    assert.ok(conditionals.length > 0 && conditionals.every((p) => p.category === 'conditional'));
    const b2 = filterSentenceStructures(SENTENCE_STRUCTURE_BANK, { cefr: 'B2', category: 'conditional', skill: 'Writing' });
    assert.ok(b2.every((p) => p.cefr === 'B2' && p.category === 'conditional' && p.skills.includes('Writing')));
    assert.equal(filterSentenceStructures(SENTENCE_STRUCTURE_BANK, { query: 'zzz-no-such-pattern' }).length, 0);
    assert.equal(filterSentenceStructures(SENTENCE_STRUCTURE_BANK, {}).length, 440);
  });
});

describe('sentence structure practice helpers', () => {
  it('build-the-sentence chunks reassemble exactly and order check is strict', () => {
    for (const pattern of SENTENCE_STRUCTURE_BANK.slice(0, 60)) {
      const q = buildSentenceQuestion(pattern, 0);
      assert.equal(q.chunks.join(' '), pattern.examples[0], pattern.id);
      assert.deepEqual([...q.shuffled].sort(), [...q.chunks].sort(), pattern.id);
      assert.equal(isBuildOrderCorrect(q.chunks, q.chunks), true);
      if (q.chunks.length > 1) {
        assert.equal(isBuildOrderCorrect([...q.chunks].reverse(), q.chunks), false, pattern.id);
      }
    }
    assert.deepEqual(chunkSentence(''), []);
  });

  it('fill-the-structure blanks a real token with same-class options', () => {
    for (const pattern of SENTENCE_STRUCTURE_BANK.slice(0, 80)) {
      const q = buildFillStructureQuestion(pattern, 1);
      assert.ok(q.prompt.includes('_____'), pattern.id);
      assert.ok(pattern.examples[1].toLowerCase().includes(q.answer.toLowerCase()), pattern.id);
      assert.equal(q.options.filter((o) => o.toLowerCase() === q.answer.toLowerCase()).length, 1, pattern.id);
      assert.equal(new Set(q.options.map((o) => o.toLowerCase())).size, q.options.length, pattern.id);
    }
  });

  it('choose-the-structure offers the pattern plus distinct distractors', () => {
    const pattern = SENTENCE_STRUCTURE_BANK[10];
    const q = buildChooseStructureQuestion(pattern, SENTENCE_STRUCTURE_BANK, 0);
    assert.equal(q.answerId, pattern.id);
    assert.equal(q.options.filter((o) => o.id === pattern.id).length, 1);
    assert.equal(new Set(q.options.map((o) => o.id)).size, q.options.length);
    assert.ok(q.options.length >= 3);
  });

  it('punctuation drill: broken form loses capital/commas/apostrophe/full stop', () => {
    const target = "Although the city's buses are crowded, they remain cheap.";
    const broken = breakPunctuation(target);
    assert.equal(broken, 'although the citys buses are crowded they remain cheap');

    const exact = scorePunctuationFix(target, target);
    assert.equal(exact.correct, true);
    assert.equal(exact.score, 100);

    const untouched = scorePunctuationFix(broken, target);
    assert.equal(untouched.correct, false);
    assert.equal(untouched.checks.startsCapital, false);
    assert.equal(untouched.checks.endsFullStop, false);
    assert.equal(untouched.checks.commasMatch, false);
    assert.equal(untouched.checks.apostrophesMatch, false);
    assert.ok(untouched.feedback.some((f) => /Shift/.test(f)));
    assert.ok(untouched.feedback.some((f) => /full stop/i.test(f)));
    assert.ok(untouched.feedback.some((f) => /[Cc]omma/.test(f)));
    assert.ok(untouched.feedback.some((f) => /[Aa]postrophe/.test(f)));

    // Capital + full stop fixed but comma/apostrophe missing: still not a pass.
    const partial = scorePunctuationFix('Although the citys buses are crowded they remain cheap.', target);
    assert.equal(partial.correct, false);
    assert.equal(partial.checks.startsCapital, true);
    assert.equal(partial.checks.endsFullStop, true);
    assert.ok(partial.score < 100 && partial.score > untouched.score);

    // Extra comma where none belongs is also caught.
    const simple = 'The library opens at nine.';
    assert.equal(scorePunctuationFix('The library, opens at nine.', simple).correct, false);
    assert.equal(scorePunctuationFix(simple, simple).correct, true);
  });

  it('typing drill: exact punctuation/capital only, with diff feedback', () => {
    const target = "Because rents have risen, many workers can't afford the city centre.";
    const exact = scoreTypingDrill(target, target);
    assert.equal(exact.correct, true);
    assert.equal(exact.accuracy, 100);
    assert.equal(exact.firstDifference, -1);

    const lower = scoreTypingDrill(target.toLowerCase(), target);
    assert.equal(lower.correct, false);
    assert.equal(lower.checks.startsCapital, false);
    assert.equal(lower.firstDifference, 0);
    assert.ok(lower.accuracy < 100 && lower.accuracy > 80);

    const noStop = scoreTypingDrill(target.slice(0, -1), target);
    assert.equal(noStop.correct, false);
    assert.equal(noStop.checks.endsFullStop, false);
    assert.ok(noStop.feedback.some((f) => /full stop/i.test(f)));

    const empty = scoreTypingDrill('', target);
    assert.equal(empty.correct, false);
    assert.equal(empty.accuracy, 0);
  });

  it('every bank example survives break -> exact-fix round trip', () => {
    for (const pattern of SENTENCE_STRUCTURE_BANK) {
      for (const example of pattern.examples) {
        assert.equal(scorePunctuationFix(example, example).correct, true, pattern.id);
        const broken = breakPunctuation(example);
        if (broken !== example) {
          assert.equal(scorePunctuationFix(broken, example).correct, false, pattern.id);
        }
      }
    }
  });
});

describe('sentence structure audio + routing wiring', () => {
  it('audio category sentence_structure is allowlisted client -> server', () => {
    assert.equal(audioCacheCategory('vocabulary_example', 'sentence_structure'), 'sentence_structure');
    assert.equal(remoteClipKey('sentence_structure', 'abc123'), 'clips/sentence_structure/abc123.mp3');
    assert.match(read('src/components/pages/SentenceStructureLabPage.tsx'), /audioCategory: 'sentence_structure'/);
    assert.match(read('src/components/daily/SentenceStructureDailyPanel.tsx'), /audioCategory: 'sentence_structure'/);
    // Unknown categories still fall back, never invent a bucket.
    assert.equal(audioCacheCategory('vocabulary_example', 'sentence-structures'), 'vocab');
  });

  it('route, Learn card and SEO shell are registered', () => {
    assert.match(read('src/router/useAppRouter.ts'), /'\/learn\/sentence-structures'/);
    assert.match(read('src/App.tsx'), /case '\/learn\/sentence-structures'/);
    assert.match(read('src/components/pages/LearnPage.tsx'), /path: '\/learn\/sentence-structures'/);
    const seo = read('src/server/seoShell.ts');
    assert.match(seo, /path: '\/learn\/sentence-structures'/);
    assert.ok(seo.includes("'/learn/sentence-structures',"));
  });
});
