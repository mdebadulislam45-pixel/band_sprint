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

test('lexical expansion: unique terms across resources (plural variants deduped)', () => {
  const all = new Set([
    ...EXPANSION_DECK_ENTRIES.map((e) => normalizeLexicalTerm(e.word)),
    ...EXPANSION_COLLOCATIONS.map((c) => normalizeLexicalTerm(c.phrase)),
  ]);
  assert.equal(all.size, 1995);
  assert.equal(EXPANSION_DECK_ENTRIES.length, 1697);
  assert.equal(EXPANSION_COLLOCATIONS.length, 298);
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
    assert.ok(['Verb + Noun', 'Adjective + Noun', 'Adverb + Adjective', 'Noun + Noun'].includes(c.type), c.phrase);
  }
  // Examples are not one repeated template
  const examples = EXPANSION_DECK_ENTRIES.map((e) => e.example.toLowerCase());
  assert.ok(new Set(examples).size / examples.length > 0.98, 'examples must be near-unique');
});

test('lexical expansion: deck unique after alias dedupe, counts derived', () => {
  assert.equal(ALL_COMBINED_VOCAB.length, 2768);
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

test('lexical expansion: collocation lab count, useful phrases include expansion', () => {
  assert.equal(ACADEMIC_COLLOCATIONS.length, 313);
  const keys = ACADEMIC_COLLOCATIONS.map((c) => normalizeLexicalTerm(c.phrase));
  assert.equal(new Set(keys).size, keys.length);
  const phrases = buildCombinedUsefulPhrases();
  // Floor lowered 350 -> 340: idiom recategorization moved several
  // phrase entries to the idiom deck (same total content).
  assert.ok(phrases.length >= 340, `useful phrases ${phrases.length}`);
  const pkeys = phrases.map((p) => p.phrase.toLowerCase());
  assert.equal(new Set(pkeys).size, pkeys.length);
});

test('lexical expansion: vocabulary data contains expansion, no normalized dupes', () => {
  const keys = VOCABULARY_DATA.map((e) => normalizeLexicalTerm(e.word));
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(VOCABULARY_DATA.length >= 1900, `${VOCABULARY_DATA.length}`);
});

// --- Vocab data-quality integrity (2026-12-27) ---
import { MASTER_1000_VOCAB_DATABASE } from '../../data/masterVocabDatabase';
import { resolveLexicalTopicMeta } from '../../components/vocab/LexicalTopicPackGrid';
import { IELTS_LISTENING_1200_CATEGORY_NAMES } from '../../data/ieltsListening1200Words';
import { readFileSync } from 'node:fs';

test('vocab quality: no trailing-preposition/pronoun duplicate cards', () => {
  const items = ALL_COMBINED_VOCAB.map((c) => c.item.toLowerCase());
  // One card each: the variant forms were duplicates of the kept entry.
  assert.equal(items.filter((i) => i.startsWith('strike a chord')).length, 1);
  assert.equal(items.filter((i) => i.startsWith('see eye to eye')).length, 1);
  assert.equal(items.filter((i) => i.startsWith('splash out on')).length, 1);
  assert.equal(items.filter((i) => i.startsWith('fall out with')).length, 1);
  assert.equal(items.filter((i) => i.startsWith('make up with')).length, 1);
});

test('vocab quality: no template-generated example sentences', () => {
  const templates = [
    /understanding how to .+ issues is paramount/i,
    /routinely .+ critical data when investigating/i,
    /emphasize that .+ dynamics require/i,
    /modern society faces multifaceted challenges/i,
    /digital automation is .+ for employment stability/i,
    /\b(\w+) \1\b/i, // doubled word, e.g. "pave the way for for"
  ];
  for (const card of [...MASTER_1000_VOCAB_DATABASE, ...ALL_COMBINED_VOCAB]) {
    for (const re of templates) {
      assert.ok(!re.test(card.exampleSentence || ''), `${card.item}: ${card.exampleSentence}`);
    }
    assert.ok((card.exampleSentence || '').trim().length > 15, `${card.item}: example missing`);
  }
  // Master examples are authored per item, not one repeated template.
  const masterExamples = MASTER_1000_VOCAB_DATABASE.map((c) => c.exampleSentence);
  assert.equal(new Set(masterExamples).size, masterExamples.length);
});

test('vocab quality: no filler glosses or fake pronunciations in deck', () => {
  for (const card of ALL_COMBINED_VOCAB) {
    assert.ok(
      !/natural british conversational idiom used in|lexical resource keyword|high-frequency academic word list term indispensable/i.test(
        `${card.definition || ''} ${card.ieltsUsage || ''}`,
      ),
      card.item,
    );
    if (card.banglaPronunciation) {
      assert.ok(BANGLA.test(card.banglaPronunciation), `${card.item}: pronunciation repeats the term`);
    }
  }
});

test('vocab quality: collocations are 5 topic packs + All; spelling pack descriptions unique', () => {
  const topics = new Set(ACADEMIC_COLLOCATIONS.map((c) => c.topic));
  assert.equal(topics.size, 5);
  const page = readFileSync(new URL('../../components/pages/CollocationLabPage.tsx', import.meta.url), 'utf8');
  assert.match(page, /topic packs \+ All/);
  assert.doesNotMatch(page, /\$\{packs\.length\} Packs/);

  const descriptions = IELTS_LISTENING_1200_CATEGORY_NAMES.map(
    (name) => resolveLexicalTopicMeta(name).description,
  );
  assert.equal(new Set(descriptions).size, descriptions.length, 'spelling pack descriptions must not repeat');
  assert.doesNotMatch(resolveLexicalTopicMeta('Transportations').description, /sports/i);
});
