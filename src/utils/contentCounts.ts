/**
 * Headline content counts for light surfaces that must not import the
 * full vocab/spelling banks just to print a number (LearnPage used to
 * dynamic-import VocabDeck + collocationsData and statically import the
 * spelling bank only for `.length`).
 *
 * These are NOT free-standing marketing numbers:
 * src/server/__tests__/otherProblemsFix.test.ts asserts each one equals
 * the length of the real data array it names (ALL_COMBINED_VOCAB,
 * IELTS_SPELLING_TRAPS). If content grows or shrinks, that test fails
 * until this file is updated.
 *
 * The mock-set and collocation counts already live in
 * src/data/contentCounts.ts; they are re-exported here so light
 * surfaces have one import site, not a second copy of the numbers.
 */
export {
  FULL_MOCK_SET_COUNT,
  ACADEMIC_COLLOCATION_COUNT,
  MODEL_ANSWER_COUNT,
  MODEL_ANSWER_FULL_LENGTH_COUNT,
  GRAMMAR_RULE_COUNT,
  IDIOM_LAB_COUNT,
  USEFUL_PHRASE_COUNT
} from '../data/contentCounts';

/** Combined vocab deck items shipped (ALL_COMBINED_VOCAB in VocabDeck). */
export const VOCAB_ITEM_COUNT = 2768;

/** Spelling entries shipped (IELTS_SPELLING_TRAPS in ieltsSpellingData):
 *  30 hand-authored core traps + 918 listening words + vocabulary-bank
 *  words. Synonym/antonym template cards were removed 2026-12-27. */
export const SPELLING_TRAP_COUNT = 2109;

/** Listening-words spelling entries shipped (918, not 1,200). */
export const LISTENING_SPELLING_COUNT = 918;

/** Synonym groups shipped (IELTS_SYNONYM_GROUPS in data/synonymBank,
 *  asserted equal in synonymBank20270102.test.ts). */
export const SYNONYM_GROUP_COUNT = 620;

/** Sentence-structure patterns shipped (SENTENCE_STRUCTURE_BANK in
 *  data/sentenceStructureBank, asserted equal in
 *  sentenceStructures20270102.test.ts). */
export const SENTENCE_STRUCTURE_COUNT = 440;
