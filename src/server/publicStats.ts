import crypto from 'crypto';
import type express from 'express';
import { MOCK_EXAM_SETS } from '../data/mockExams.ts';
import { ACADEMIC_COLLOCATIONS } from '../data/collocationsData.ts';
import { IELTS_SPELLING_TRAPS } from '../data/ieltsSpellingData.ts';
import { IELTS_GRAMMAR_DATA } from '../data/grammarData.ts';
import { PRACTICE_UNIQUE_QUESTION_COUNTS } from '../data/practicePapers10to21.ts';
import { IDIOM_LAB_COUNT } from '../data/contentCounts.ts';
import { VOCAB_ITEM_COUNT } from '../utils/contentCounts.ts';

/**
 * Public content counts for the landing page (GET /api/public/stats).
 *
 * Honesty rules:
 * - Every number is the length of the shipped content bank it names,
 *   derived here from the same data modules the app renders — never a
 *   marketing round-up, and never a user/learner count (there is no
 *   Supabase/user figure in this payload at all).
 * - Vocabulary and idioms are the two exceptions to direct derivation:
 *   their deduped banks are assembled inside React components
 *   (ALL_COMBINED_VOCAB in VocabDeck, buildAllIdioms in IdiomLabPage),
 *   which the server must not import. Their counts come from the shared
 *   counts modules instead, which the test suite asserts equal the real
 *   assembled lists (phase2VocabNumbersHonesty / otherProblemsFix, and
 *   publicStatsHonesty re-asserts both against the components).
 * - Practice Listening/Reading figures are DISTINCT questions in the
 *   shared bank (PRACTICE_UNIQUE_QUESTION_COUNTS), not the larger
 *   volume x edition x test combination count that rotates them.
 * - Idiom Lab entries overlap the Vocabulary deck's idiom cards; the
 *   two counts must never be added together (noted in the payload).
 */

export interface PublicStats {
  /** Full original mock exam sets shipped (MOCK_EXAM_SETS). */
  fullMockSets: number;
  /** Deduped vocabulary deck items (ALL_COMBINED_VOCAB, via shared count). */
  vocabularyItems: number;
  /** Idiom Lab entries after cross-bank dedupe (via shared count). */
  idioms: number;
  /** Academic collocations shipped (ACADEMIC_COLLOCATIONS). */
  academicCollocations: number;
  /** Spelling entries shipped (IELTS_SPELLING_TRAPS). */
  spellingEntries: number;
  /** Grammar rules shipped (IELTS_GRAMMAR_DATA). */
  grammarRules: number;
  /** Distinct questions in the shared practice banks — not combinations. */
  practiceUniqueQuestions: {
    listening: number;
    readingAcademic: number;
    readingGeneral: number;
  };
}

export interface PublicStatsPayload {
  success: true;
  /** When this process derived the counts from the shipped banks. */
  generatedAt: string;
  source: 'derived-from-shipped-content';
  counts: PublicStats;
  notes: string[];
}

export function buildPublicStats(): PublicStats {
  return {
    fullMockSets: MOCK_EXAM_SETS.length,
    vocabularyItems: VOCAB_ITEM_COUNT,
    idioms: IDIOM_LAB_COUNT,
    academicCollocations: ACADEMIC_COLLOCATIONS.length,
    spellingEntries: IELTS_SPELLING_TRAPS.length,
    grammarRules: IELTS_GRAMMAR_DATA.length,
    practiceUniqueQuestions: {
      listening: PRACTICE_UNIQUE_QUESTION_COUNTS.listening,
      readingAcademic: PRACTICE_UNIQUE_QUESTION_COUNTS.readingAcademic,
      readingGeneral: PRACTICE_UNIQUE_QUESTION_COUNTS.readingGeneral
    }
  };
}

// Derived once per process: the banks are static shipped content, so
// recomputing per request would only re-measure the same arrays.
let cachedPayload: PublicStatsPayload | null = null;
let cachedEtag: string | null = null;

export function getPublicStatsPayload(): { payload: PublicStatsPayload; etag: string } {
  if (!cachedPayload || !cachedEtag) {
    const counts = buildPublicStats();
    cachedPayload = {
      success: true,
      generatedAt: new Date().toISOString(),
      source: 'derived-from-shipped-content',
      counts,
      notes: [
        'Counts are exact lengths of the shipped content banks, not rounded marketing figures.',
        'Idiom Lab entries overlap the Vocabulary deck idiom cards; do not add the two counts together.',
        'Practice Listening/Reading figures are distinct questions in the shared bank, not selectable combinations.',
        'No user, learner or Supabase counts are included.'
      ]
    };
    cachedEtag = `"${crypto.createHash('sha256').update(JSON.stringify(counts)).digest('hex').slice(0, 32)}"`;
  }
  return { payload: cachedPayload, etag: cachedEtag };
}

export const PUBLIC_STATS_CACHE_CONTROL =
  'public, max-age=3600, stale-while-revalidate=86400';

export function handleGetPublicStats(req: express.Request, res: express.Response): void {
  const { payload, etag } = getPublicStatsPayload();
  res.setHeader('Cache-Control', PUBLIC_STATS_CACHE_CONTROL);
  res.setHeader('ETag', etag);
  const ifNoneMatch = req.headers['if-none-match'];
  if (typeof ifNoneMatch === 'string' && ifNoneMatch.split(',').map((v) => v.trim()).includes(etag)) {
    res.status(304).end();
    return;
  }
  res.status(200).json(payload);
}
