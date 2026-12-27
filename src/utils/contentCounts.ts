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
  GRAMMAR_RULE_COUNT
} from '../data/contentCounts';

/** Combined vocab deck items shipped (ALL_COMBINED_VOCAB in VocabDeck). */
export const VOCAB_ITEM_COUNT = 2787;

/** Spelling traps shipped (IELTS_SPELLING_TRAPS in ieltsSpellingData). */
export const SPELLING_TRAP_COUNT = 3660;
