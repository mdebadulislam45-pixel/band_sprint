import test from 'node:test';
import assert from 'node:assert/strict';
import { MASTER_1000_VOCAB_DATABASE } from '../../data/masterVocabDatabase';
import { ALL_COMBINED_VOCAB, normalizeVocabTerm } from '../../components/VocabDeck';
import {
  PART_1_SPEAKING_BANK,
  PART_2_CUE_CARD_BANK,
  PART_3_DISCUSSION_BANK,
} from '../../data/speakingComprehensiveBank';
import { BAND_9_MODEL_ANSWERS } from '../../data/band9ModelAnswers';
import { IELTS_QUESTION_BANK } from '../../data/ieltsQuestionBankData';
import { ALL_INITIAL_QUESTIONS } from '../../data/comprehensiveQuestionBank';
import { buildPracticePaper, PRACTICE_UNIQUE_QUESTION_COUNTS } from '../../data/practicePapers10to21';
import { C1_IDIOMS_AND_PHRASES } from '../../data/c1IdiomsAndPhrasesData';
import { B2_IDIOMS_AND_WORDS } from '../../data/b2IdiomsWords';
import { IELTS_SPELLING_TRAPS } from '../../data/ieltsSpellingData';
import { SPEED_READING_DRILLS, countWords } from '../../data/speedReadingData';
import { shuffleLetterKeyedOptions, shuffleOptionsForDisplay } from '../../utils/optionShuffle';
import { generateGuidedRoadmap } from '../../data/studyRoadmapEngine';

test('vocab: no Application filler or derivative fake words; deck terms unique', () => {
  for (const card of [...MASTER_1000_VOCAB_DATABASE, ...ALL_COMBINED_VOCAB]) {
    assert.ok(!/\(Application \d+\)/.test(card.item), card.item);
    assert.ok(!/ment \/ .*ation/.test(card.item), card.item);
    assert.ok(!/^l1200_/.test(card.id), `category-meaning listening item in deck: ${card.id}`);
  }
  const terms = ALL_COMBINED_VOCAB.map((c) => normalizeVocabTerm(c.item));
  assert.equal(new Set(terms).size, terms.length, 'deck must dedupe by normalized term');
});

test('speaking banks: no Scenario/Perspective repeats, questions unique', () => {
  for (const bank of [PART_1_SPEAKING_BANK, PART_2_CUE_CARD_BANK, PART_3_DISCUSSION_BANK]) {
    const texts = bank.map((q) => q.questionText);
    assert.equal(new Set(texts).size, texts.length);
    for (const q of bank) {
      assert.ok(!/\(Scenario \d+\)|\(Perspective \d+\)/.test(q.topic + q.questionText), q.topic);
    }
  }
});

test('model answers: wordCount computed, shortened/needs-chart flagged', () => {
  for (const m of BAND_9_MODEL_ANSWERS) {
    assert.equal(m.wordCount, countWords(m.fullText), m.id);
    assert.equal(m.isShortened, m.wordCount < m.minWords, m.id);
    if (m.taskType === 'Task 1') assert.equal(m.needsChart, true, m.id);
  }
});

test('question bank: no Recent Real Exam, computed model counts, chart flags', () => {
  for (const q of IELTS_QUESTION_BANK) {
    assert.notEqual(q.frequency as string, 'Recent Real Exam', q.id);
    assert.equal(q.modelWordCount, countWords(q.modelAnswer), q.id);
    if (q.module === 'Writing Task 1' && !/letter/i.test(q.subType)) {
      assert.equal(q.needsChart, true, q.id);
    }
    if (q.modelShortened) assert.match(q.modelBand, /Shortened model/);
  }
});

test('scored pool: L/R items carry source; acceptableAnswers contains correct', () => {
  for (const q of ALL_INITIAL_QUESTIONS) {
    if (q.module === 'listening') assert.ok(q.dialogue?.length, q.id);
    if (q.module === 'reading') assert.ok(q.passage?.trim(), q.id);
    if (typeof q.correctAnswer === 'string' && q.acceptableAnswers) {
      assert.ok(
        q.acceptableAnswers.some((a) => a.toLowerCase() === (q.correctAnswer as string).toLowerCase()),
        q.id,
      );
    }
  }
});

test('MCQ answer positions are not skewed to A/B after seeded shuffle', () => {
  const mcq = ALL_INITIAL_QUESTIONS.filter(
    (q) => q.questionType === 'multiple_choice' && q.options && typeof q.correctAnswer === 'string',
  );
  const dist: Record<string, number> = {};
  for (const q of mcq) dist[q.correctAnswer as string] = (dist[q.correctAnswer as string] || 0) + 1;
  const total = mcq.length;
  assert.ok(total >= 30, `expected a meaningful MCQ pool, got ${total}`);
  for (const letter of ['A', 'B', 'C']) {
    assert.ok((dist[letter] || 0) / total >= 0.15, `${letter} share too low: ${JSON.stringify(dist)}`);
    assert.ok((dist[letter] || 0) / total <= 0.55, `${letter} share too high: ${JSON.stringify(dist)}`);
  }
  // Shuffle is stable and key remap points at the same option body.
  const shuffled = shuffleLetterKeyedOptions(['A) one', 'B) two', 'C) three'], 'B', 'seed-1');
  assert.ok(shuffled);
  assert.match(shuffled.options['ABC'.indexOf(shuffled.correctAnswer)], /two$/);
  assert.deepEqual(
    shuffleOptionsForDisplay(['TRUE', 'FALSE', 'NOT GIVEN'], 'x'),
    ['TRUE', 'FALSE', 'NOT GIVEN'],
  );
});

test('practice papers: distinct questions only, capped at bank size, honest title', () => {
  assert.ok(PRACTICE_UNIQUE_QUESTION_COUNTS.listening > 0);
  for (const edition of ['Academic', 'General Training'] as const) {
    for (const skill of ['listening', 'reading'] as const) {
      const paper = buildPracticePaper(21, edition, 1, skill, { fullLength: true });
      const prompts = paper.sections.flatMap((s) => s.questions.map((q) => q.prompt));
      assert.equal(new Set(prompts).size, prompts.length, `${edition} ${skill} repeats a question`);
      assert.equal(paper.totalQuestions, prompts.length);
      assert.match(paper.title, /not a Cambridge paper/);
      if (edition === 'General Training' && skill === 'reading') {
        assert.ok(paper.totalQuestions <= PRACTICE_UNIQUE_QUESTION_COUNTS.readingGeneral);
      }
    }
  }
});

test('idioms deduped with suffixes stripped; spelling has no fake phonetic', () => {
  for (const bank of [C1_IDIOMS_AND_PHRASES, B2_IDIOMS_AND_WORDS]) {
    const keys = bank.map((e) => e.phrase.toLowerCase());
    assert.equal(new Set(keys).size, keys.length);
    for (const e of bank) assert.ok(!/\([ABC][12] Vocabulary\)$/.test(e.phrase), e.phrase);
  }
  for (const w of IELTS_SPELLING_TRAPS) {
    assert.notEqual(w.phonetic, `/${w.word.toLowerCase()}/`, w.word);
  }
});

test('speed reading word counts computed from passage text', () => {
  for (const d of SPEED_READING_DRILLS) {
    assert.equal(d.wordCount, d.paragraphs.reduce((n, p) => n + countWords(p.text), 0), d.id);
  }
});

test('study roadmap routes are live routes', () => {
  const routes = generateGuidedRoadmap(30, 6, 7.5).flatMap((d) => d.tasks.map((t) => t.route));
  assert.ok(!routes.includes('/learn/speed-reading'));
  assert.ok(!routes.includes('/learn/voice-studio'));
});
