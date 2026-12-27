/**
 * Lexical expansion (2026-12-24): unique lexical items authored in
 * src/data/lexical/*.ts as compact tuples, mapped here into the existing
 * schemas. Every term was deduped against all pre-existing resources and
 * across waves (first occurrence wins); counts are derived in
 * LEXICAL_EXPANSION_COUNTS, never hardcoded in prose.
 * (Three idiom entries that duplicated phrasal verbs — splash out on
 * something / fall out with someone / make up with someone — were removed
 * 2026-12-27; the phrasal-verb entries are the ones kept.)
 */
import type { VocabularyEntry } from './vocabularyData';
import type { CollocationItem } from './collocationsData';
import { VOCAB_A } from './lexical/vocabA';
import { VOCAB_B } from './lexical/vocabB';
import { VOCAB_C } from './lexical/vocabC';
import { VOCAB_D } from './lexical/vocabD';
import { VOCAB_TOPUP } from './lexical/topup';
import { IDIOMS_A } from './lexical/idiomsA';
import { IDIOMS_B } from './lexical/idiomsB';
import { COLLOCATIONS_A } from './lexical/collocationsA';
import { COLLOCATIONS_B } from './lexical/collocationsB';
import { PHRASES_NEW } from './lexical/phrases';
import { PHRASAL_VERBS } from './lexical/phrasalVerbs';

export const normalizeLexicalTerm = (t: string) =>
  t
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    // Placeholder-object variants are the same item: "splash out on
    // something" = "splash out on", "fall out with someone" = "fall out
    // with". Without this, idiom and phrasal-verb lists shipped both.
    .replace(/ (?:someone|something|oneself)$/, '');

type VocabTuple = readonly string[];
const splitCsv = (s: string) =>
  (s || '').split(',').map((x) => x.trim()).filter((x) => x && x !== '—' && x !== '-');

function vocabTupleToEntry(t: VocabTuple, category: VocabularyEntry['category'], prefix: string, i: number): VocabularyEntry {
  const [word, pos, bangla, definition, example, level, topic, synonyms, antonyms] = t;
  return {
    id: `${prefix}_${i + 1}`,
    word,
    category,
    part_of_speech: pos,
    meaning_bn: bangla,
    definition,
    synonyms: splitCsv(synonyms),
    antonyms: splitCsv(antonyms),
    example,
    level: (['A2', 'B1', 'B2', 'C1', 'C2'].includes(level) ? level : 'B2') as VocabularyEntry['level'],
    topic,
  };
}

/** Dedupe by normalized term across the whole expansion, first wins. */
function dedupeEntries(entries: VocabularyEntry[]): VocabularyEntry[] {
  const seen = new Set<string>();
  return entries.filter((e) => {
    const key = normalizeLexicalTerm(e.word);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const EXPANSION_VOCAB_WORDS: VocabularyEntry[] = dedupeEntries(
  [...VOCAB_A, ...VOCAB_B, ...VOCAB_C, ...VOCAB_D, ...VOCAB_TOPUP].map((t, i) =>
    vocabTupleToEntry(t, 'word', 'lxw', i),
  ),
);

export const EXPANSION_IDIOMS: VocabularyEntry[] = dedupeEntries(
  [...IDIOMS_A, ...IDIOMS_B].map((t, i) => {
    const [phrase, bangla, englishMeaning, example, level, category] = t;
    return {
      id: `lxi_${i + 1}`,
      word: phrase,
      category: 'idiom' as const,
      part_of_speech: 'Idiom',
      meaning_bn: bangla,
      definition: englishMeaning,
      synonyms: [] as string[],
      antonyms: [] as string[],
      example,
      level: (['A2', 'B1', 'B2', 'C1', 'C2'].includes(level) ? level : 'B2') as VocabularyEntry['level'],
      topic: category,
      ielts_usage: 'IELTS Speaking — use naturally, not in formal Writing Task 2.',
    };
  }),
);

export const EXPANSION_PHRASES: VocabularyEntry[] = dedupeEntries(
  PHRASES_NEW.map((t, i) => vocabTupleToEntry(t, 'phrase', 'lxp', i)),
);

export const EXPANSION_PHRASAL_VERBS: VocabularyEntry[] = dedupeEntries(
  PHRASAL_VERBS.map((t, i) => vocabTupleToEntry(t, 'phrase', 'lxv', i)),
);

/**
 * Phrases authored as "Adjective + Noun" whose first element is a noun
 * (carbon emissions, data privacy, unemployment rate…). The type enum
 * previously had no Noun + Noun, so they were mislabelled in the lab.
 */
const NOUN_NOUN_COLLOCATIONS = new Set([
  'job satisfaction', 'labour market', 'income inequality', 'trade deficit',
  'carbon emissions', 'greenhouse gases', 'air pollution', 'water scarcity',
  'soil erosion', 'habitat loss', 'species extinction', 'waste disposal',
  'energy consumption', 'machine learning', 'data privacy',
  'information overload', 'space exploration', 'school attendance',
  'distance learning', 'tuition fees', 'curriculum reform',
  'teacher shortage', 'work-life balance', 'budget surplus', 'tax revenue',
  'export market', 'inflation rate', 'unemployment rate', 'voter turnout',
  'government intervention', 'government regulation', 'household income',
  'climate resilience', 'coastal flooding'
]);

export const EXPANSION_COLLOCATIONS: CollocationItem[] = (() => {
  const seen = new Set<string>();
  const out: CollocationItem[] = [];
  [...COLLOCATIONS_A, ...COLLOCATIONS_B].forEach((t, i) => {
    const [phrase, type, bangla, definition, example, topic, alternatives] = t;
    // Plural variants are one pairing ("ethnic minorities"/"minority").
    const key = normalizeLexicalTerm(phrase)
      .split(' ')
      .map((w) => (w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !/(?:ss|us|is|ics)$/.test(w) ? w.slice(0, -1) : w))
      .join(' ');
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({
      id: `lxc_${i + 1}`,
      phrase,
      type: (NOUN_NOUN_COLLOCATIONS.has(phrase.toLowerCase())
        ? 'Noun + Noun'
        : type) as CollocationItem['type'],
      meaning_bn: bangla,
      definition,
      ieltsExample: example,
      synonymAlternatives: splitCsv(alternatives),
      topic: topic as CollocationItem['topic'],
    });
  });
  return out;
})();

/** All expansion entries that join the vocabulary deck (collocations join via Collocation Lab + deck cards). */
export const EXPANSION_DECK_ENTRIES: VocabularyEntry[] = dedupeEntries([
  ...EXPANSION_VOCAB_WORDS,
  ...EXPANSION_IDIOMS,
  ...EXPANSION_PHRASES,
  ...EXPANSION_PHRASAL_VERBS,
]);

export const LEXICAL_EXPANSION_COUNTS = {
  vocabWords: EXPANSION_VOCAB_WORDS.length,
  idioms: EXPANSION_IDIOMS.length,
  collocations: EXPANSION_COLLOCATIONS.length,
  phrases: EXPANSION_PHRASES.length,
  phrasalVerbs: EXPANSION_PHRASAL_VERBS.length,
  deckEntries: EXPANSION_DECK_ENTRIES.length,
};
