/**
 * Headline content counts for light surfaces (landing, home cards) that
 * must not import the full question/lexical banks just to print a number.
 *
 * These are NOT free-standing marketing numbers: mockCountsHonesty.test.ts
 * asserts each one equals the length of the real data array it names
 * (MOCK_EXAM_SETS, ACADEMIC_COLLOCATIONS). If content grows or shrinks,
 * that test fails until this file is updated — the count can never
 * silently inflate past the content that actually ships.
 */

/** Full original mock exam sets shipped (src/data/mockExams.ts). */
export const FULL_MOCK_SET_COUNT = 6;

/** Academic collocations shipped (src/data/collocationsData.ts). */
export const ACADEMIC_COLLOCATION_COUNT = 313;

/** Annotated model answers shipped (BAND_9_MODEL_ANSWERS, Task 1/2 only —
 *  there are no Speaking samples in that bank). */
export const MODEL_ANSWER_COUNT = 4;

/** Of those, how many meet the task word minimum (rest are shortened). */
export const MODEL_ANSWER_FULL_LENGTH_COUNT = 1;

/** Grammar rules shipped (IELTS_GRAMMAR_DATA in src/data/grammarData.ts). */
export const GRAMMAR_RULE_COUNT = 16;

/** Idiom Lab entries after cross-bank dedupe (IdiomLabPage allIdioms).
 *  Overlaps the Vocabulary deck's idiom cards — never add the two. */
export const IDIOM_LAB_COUNT = 486;

/** Useful-phrase entries after cross-bank dedupe
 *  (buildCombinedUsefulPhrases in UsefulPhrasesPage). */
export const USEFUL_PHRASE_COUNT = 347;

/**
 * CEFR range labels — single source for every surface that prints a
 * level range (landing hero/library/FAQ/comparison previously mixed
 * "mostly B2–C1", "B1–C2" and "B2–C2" for overlapping decks).
 * VOCAB: B2+C1 is 2,562 of the 2,768 ALL_COMBINED_VOCAB items
 * (92.6%), so "mostly B2–C1" is the honest label; the deck also
 * holds a few A2/B1/C2 items. IDIOMS: the Idiom Lab bank spans
 * B1–C2. week1RoutingTrust.test.ts re-derives the vocab majority
 * from the real deck so the label cannot drift from the content.
 */
export const VOCAB_CEFR_RANGE_LABEL = 'mostly B2–C1';
export const IDIOM_CEFR_RANGE_LABEL = 'B1–C2';
