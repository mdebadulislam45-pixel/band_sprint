import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_COMBINED_VOCAB, normalizeVocabTerm } from '../../components/VocabDeck';
import { ACADEMIC_COLLOCATIONS } from '../../data/collocationsData';
import { IELTS_SPELLING_TRAPS, LISTENING_SPELLING_COUNT } from '../../data/ieltsSpellingData';
import { IELTS_GRAMMAR_DATA } from '../../data/grammarData';
import { BAND_9_MODEL_ANSWERS } from '../../data/band9ModelAnswers';
import { buildAllIdioms } from '../../components/pages/IdiomLabPage';
import { buildCombinedUsefulPhrases } from '../../components/pages/UsefulPhrasesPage';
import {
  ACADEMIC_COLLOCATION_COUNT,
  IDIOM_LAB_COUNT,
  USEFUL_PHRASE_COUNT
} from '../../data/contentCounts';
import {
  VOCAB_ITEM_COUNT,
  SPELLING_TRAP_COUNT,
  LISTENING_SPELLING_COUNT as LISTENING_COUNT_CONST
} from '../../utils/contentCounts';
import {
  allocateMinutes,
  estimateWeeksForBandGap,
  HOURS_PER_BAND_POINT,
  SURVEY_DAILY_MINUTES
} from '../../data/studyPlanNumbers';
import { buildPersonalizedSkillAllocation, PAIN_POINT_META } from '../../services/onboardingSurveyStore';
import { generatePersonalizedStudyPlan } from '../../services/aiStudyPlanService';
import { COACHING_COMPARISON_ROWS, SPEAKING_SAMPLE_PARTS } from '../../components/landing/landingData';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('phase2: headline counts equal the real deduped lists', () => {
  assert.equal(VOCAB_ITEM_COUNT, ALL_COMBINED_VOCAB.length);
  assert.equal(ACADEMIC_COLLOCATION_COUNT, ACADEMIC_COLLOCATIONS.length);
  assert.equal(SPELLING_TRAP_COUNT, IELTS_SPELLING_TRAPS.length);
  assert.equal(LISTENING_COUNT_CONST, LISTENING_SPELLING_COUNT);
  assert.equal(LISTENING_SPELLING_COUNT, IELTS_SPELLING_TRAPS.filter((w) => w.isListening1200).length);
  assert.equal(IDIOM_LAB_COUNT, buildAllIdioms().length);
  assert.equal(USEFUL_PHRASE_COUNT, buildCombinedUsefulPhrases().length);
});

test('phase2: deck has no exact or alias duplicates, no duplicated gloss', () => {
  const keys = ALL_COMBINED_VOCAB.map((c) => normalizeVocabTerm(c.item));
  assert.equal(new Set(keys).size, keys.length);
  const ids = ALL_COMBINED_VOCAB.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of ALL_COMBINED_VOCAB) {
    assert.ok(c.item.trim() && c.banglaMeaning.trim() && c.exampleSentence.trim(), c.id);
    // Bangla explanation must not repeat the meaning shown above it.
    if (c.banglaExplanation) assert.ok(!c.banglaExplanation.startsWith(c.banglaMeaning), c.item);
  }
  // Alias variants ship once.
  for (const [a, b] of [
    ['meet someone halfway', 'meet halfway'],
    ['get along like a house on fire', 'get on like a house on fire'],
    ['in comparison with', 'in comparison to']
  ]) {
    const kept = [a, b].filter((v) => ALL_COMBINED_VOCAB.some((c) => c.item.toLowerCase() === v));
    assert.equal(kept.length, 1, `${a} / ${b}`);
  }
});

test('phase2: collocations deduped incl. plurals, noun+noun labelled honestly', () => {
  const phrases = ACADEMIC_COLLOCATIONS.map((c) => c.phrase.toLowerCase());
  assert.ok(!(phrases.includes('ethnic minorities') && phrases.includes('ethnic minority')));
  assert.ok(!(phrases.includes('automated systems') && phrases.includes('automated system')));
  const byPhrase = new Map(ACADEMIC_COLLOCATIONS.map((c) => [c.phrase.toLowerCase(), c]));
  for (const p of ['carbon emissions', 'data privacy', 'unemployment rate', 'tuition fees']) {
    assert.equal(byPhrase.get(p)?.type, 'Noun + Noun', p);
  }
  for (const c of ACADEMIC_COLLOCATIONS) {
    assert.ok(c.definition.trim() && c.ieltsExample.trim() && c.meaning_bn.trim(), c.phrase);
  }
});

test('phase2: spelling bank has no synonym/antonym template cards', () => {
  for (const w of IELTS_SPELLING_TRAPS) {
    assert.doesNotMatch(w.dictationSentence, /can serve as an academic equivalent|Strong Band 8 essays vary|Examiners reward lexical contrast/, w.word);
    assert.doesNotMatch(w.meaning_bn, /সমার্থক\)|বিপরীত শব্দ$/, w.word);
    // Only hand-authored core traps may be called "common" errors.
    if (w.commonErrorIsAuthored) assert.ok(w.isCoreTrap, w.word);
  }
  assert.equal(IELTS_SPELLING_TRAPS.filter((w) => w.commonErrorIsAuthored).length, 30);
  const words = IELTS_SPELLING_TRAPS.map((w) => w.word.toLowerCase());
  assert.equal(new Set(words).size, words.length);
});

test('phase2: grammar and model interiors are internally consistent', () => {
  for (const g of IELTS_GRAMMAR_DATA) {
    const q = g.practiceQuestion;
    assert.equal(q.options.length, 4, g.id);
    assert.equal(new Set(q.options).size, 4, g.id);
    assert.ok(q.correctIndex >= 0 && q.correctIndex < 4, g.id);
  }
  // The semicolon rule must have exactly one punctuationally valid option.
  const semi = IELTS_GRAMMAR_DATA.find((g) => g.id === 'gr_14');
  assert.ok(semi);
  assert.ok(!semi.practiceQuestion.options.some((o) => o === 'Electric vehicles emit zero fumes; therefore urban noise declines.'));
  for (const m of BAND_9_MODEL_ANSWERS) {
    assert.equal(m.wordCount, m.fullText.trim().split(/\s+/).filter(Boolean).length, m.id);
    assert.equal(m.isShortened, m.wordCount < m.minWords, m.id);
    assert.match(m.examinerCommentary.overall, /not examiner-marked/, m.id);
    assert.doesNotMatch(JSON.stringify(m.examinerCommentary), /100% error-free|masterclass|zero grammatical errors/i, m.id);
  }
});

test('phase2: planner, survey and study plan share one arithmetic', async () => {
  for (const mins of SURVEY_DAILY_MINUTES) {
    assert.equal(allocateMinutes(mins, [32, 26, 22, 20]).reduce((a, b) => a + b, 0), mins);
    assert.equal(allocateMinutes(mins, [30, 28, 22, 20]).reduce((a, b) => a + b, 0), mins);
    for (const weak of ['speaking', 'writing', 'reading', 'listening'] as const) {
      const alloc = buildPersonalizedSkillAllocation(weak, mins);
      assert.equal(alloc.reduce((a, r) => a + r.minsPerDay, 0), mins, `${weak} ${mins}`);
      assert.equal(alloc.reduce((a, r) => a + r.pct, 0), 100);
    }
  }
  // No silent 24-week cap on a large gap at a slow pace.
  assert.ok(estimateWeeksForBandGap(4, 15) > 24);
  assert.equal(estimateWeeksForBandGap(1, 60), Math.ceil(HOURS_PER_BAND_POINT / 6));

  const plan = await generatePersonalizedStudyPlan({
    targetBand: 7.5, currentBand: 6.5,
    examDate: new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0],
    dailyMinutes: 60, weakness: 'writing', examType: 'academic'
  });
  assert.equal(plan.customDailyTasks.length, plan.daysRemaining);
  assert.ok(plan.customDailyTasks.every((t) => t.estimatedMinutes === 60));
  assert.equal(plan.weeklyThemes.length, plan.weeksRemaining);
  assert.doesNotMatch(JSON.stringify(plan.weeklyThemes), /Reduce unforced errors.*80%|Secure Band/);
});

test('phase2: coaching/demo/homepage claims carry no unverified numbers', () => {
  const surfaces = [
    ...COACHING_COMPARISON_ROWS.flatMap((r) => [r.coaching, r.bandsprint]),
    ...Object.values(PAIN_POINT_META).flatMap((r) => [r.label, r.coachingProblem, r.bandSprintFix]),
    ...SPEAKING_SAMPLE_PARTS.map((p) => p.rubricNote)
  ].join('\n');
  assert.doesNotMatch(surfaces, /15,000|25,000|35 classmates|30–50 students|3–7 days|24\/7|Band 8\+ rewrites|Band 8\.0 est|without hesitation/);
  const landing = readSrc('src/components/landing/PreLoginLanding.tsx');
  assert.doesNotMatch(landing, /20,000 fee|5-day wait|5 Full Mock Sets|B2–C2 vocabulary|article fixes/);
  // Hero mock count: live /api/public/stats value with the shared
  // static count as labelled fallback — never a hard-coded number.
  assert.match(landing, /liveCounts\?\.fullMockSets \?\? FULL_MOCK_SET_COUNT/);
  assert.match(landing, /\$\{mockSetCount\} full mock sets/); // derived count, current copy
  assert.match(landing, /SURVEY_DAILY_MINUTES\.map/);
  const sandbox = readSrc('src/components/landing/LandingInteractiveSandbox.tsx');
  assert.doesNotMatch(sandbox, /Band 6\.0 Draft|Band 8\.0 Revision|Sample Band 8\.0\+|Test all four IELTS modules/);
  const phrases = buildCombinedUsefulPhrases();
  assert.ok(phrases.every((p) => p.category !== 'IELTS Part 3' || !/Writing|Academic/.test(p.situation || '')));
  assert.ok(phrases.some((p) => p.category === 'Writing'));
  // No identical template guidance stamped on every phrase.
  const writingNotes = phrases.map((p) => p.ielts_writing).filter(Boolean);
  assert.ok(new Set(writingNotes).size >= Math.min(5, writingNotes.length));
});
