import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPANSION_VOCAB_WORDS,
  EXPANSION_IDIOMS,
  EXPANSION_PHRASES,
  EXPANSION_PHRASAL_VERBS,
  EXPANSION_COLLOCATIONS,
  EXPANSION_DECK_ENTRIES,
  normalizeLexicalTerm,
} from '../../data/lexicalExpansion';
import { VOCABULARY_DATA } from '../../data/vocabularyData';
import { ACADEMIC_COLLOCATIONS } from '../../data/collocationsData';
import { ALL_COMBINED_VOCAB, normalizeVocabTerm } from '../../components/VocabDeck';
import { buildCombinedUsefulPhrases } from '../../components/pages/UsefulPhrasesPage';

const BANGLA = /[\u0980-\u09FF]/;

test('lexical expansion: exactly 2000 new unique terms across resources', () => {
  const all = new Set([
    ...EXPANSION_DECK_ENTRIES.map((e) => normalizeLexicalTerm(e.word)),
    ...EXPANSION_COLLOCATIONS.map((c) => normalizeLexicalTerm(c.phrase)),
  ]);
  assert.equal(all.size, 2000);
  assert.equal(EXPANSION_DECK_ENTRIES.length, 1700);
  assert.equal(EXPANSION_COLLOCATIONS.length, 300);
  // Per-category authored counts (after within-category dedupe)
  assert.ok(EXPANSION_VOCAB_WORDS.length >= 1000, `vocab words ${EXPANSION_VOCAB_WORDS.length}`);
  assert.ok(EXPANSION_IDIOMS.length >= 280, `idioms ${EXPANSION_IDIOMS.length}`);
  assert.equal(EXPANSION_PHRASES.length, 200);
  assert.equal(EXPANSION_PHRASAL_VERBS.length, 200);
});

test('lexical expansion: schema quality — Bangla, definition, example, level, topic', () => {
  for (const e of EXPANSION_DECK_ENTRIES) {
    assert.ok(e.word.trim().length > 1, e.id);
    assert.ok(BANGLA.test(e.meaning_bn), `${e.word}: Bangla meaning missing`);
    assert.ok(e.definition.trim().length > 5, `${e.word}: definition too thin`);
    assert.ok(e.example.trim().length > 20, `${e.word}: example too thin`);
    assert.ok(['A2', 'B1', 'B2', 'C1', 'C2'].includes(e.level), e.word);
    assert.ok(e.topic.trim().length > 2, e.word);
    assert.ok(!/\(Application \d+\)|Scenario \d+|Perspective \d+/.test(e.word), e.word);
  }
  for (const c of EXPANSION_COLLOCATIONS) {
    assert.ok(BANGLA.test(c.meaning_bn), c.phrase);
    assert.ok(c.definition.trim().length > 5, c.phrase);
    assert.ok(c.ieltsExample.trim().length > 20, c.phrase);
    assert.ok(['Verb + Noun', 'Adjective + Noun', 'Adverb + Adjective'].includes(c.type), c.phrase);
  }
  // Examples are not one repeated template
  const examples = EXPANSION_DECK_ENTRIES.map((e) => e.example.toLowerCase());
  assert.ok(new Set(examples).size / examples.length > 0.98, 'examples must be near-unique');
});

test('lexical expansion: deck grew 797 -> 2797 unique, counts derived', () => {
  assert.equal(ALL_COMBINED_VOCAB.length, 2797);
  const terms = ALL_COMBINED_VOCAB.map((c) => normalizeVocabTerm(c.item));
  assert.equal(new Set(terms).size, terms.length);
  const byCategory = ALL_COMBINED_VOCAB.reduce<Record<string, number>>((m, c) => {
    m[c.category] = (m[c.category] || 0) + 1;
    return m;
  }, {});
  assert.ok(byCategory.word >= 1200, JSON.stringify(byCategory));
  assert.ok(byCategory.idiom >= 480, JSON.stringify(byCategory));
  assert.ok(byCategory.phrase >= 950, JSON.stringify(byCategory));
});

test('lexical expansion: collocation lab 15 -> 315, useful phrases include expansion', () => {
  assert.equal(ACADEMIC_COLLOCATIONS.length, 315);
  const keys = ACADEMIC_COLLOCATIONS.map((c) => normalizeLexicalTerm(c.phrase));
  assert.equal(new Set(keys).size, keys.length);
  const phrases = buildCombinedUsefulPhrases();
  assert.ok(phrases.length >= 350, `useful phrases ${phrases.length}`);
  const pkeys = phrases.map((p) => p.phrase.toLowerCase());
  assert.equal(new Set(pkeys).size, pkeys.length);
});

test('lexical expansion: vocabulary data contains expansion, no normalized dupes', () => {
  const keys = VOCABULARY_DATA.map((e) => normalizeLexicalTerm(e.word));
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(VOCABULARY_DATA.length >= 1900, `${VOCABULARY_DATA.length}`);
});
