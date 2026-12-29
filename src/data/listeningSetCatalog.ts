/**
 * Lightweight Listening set catalog for list surfaces (audit 6.4).
 *
 * The practice list only needs id/title/format/question-count, but it
 * used to render inside ListeningPracticeMode, whose static imports
 * pull the full mock-exam banks (~380KB chunk), the Practice Papers
 * 10–21 bank and the paper runner before a single card could paint —
 * first load timed out (>30s, ~90s with chunk retries + reload).
 * This module imports nothing heavy, so the list renders immediately
 * and the full paper chunk loads only after a set is chosen.
 *
 * Parity with MOCK_EXAM_SETS / PRACTICE_*_COUNTS is locked by
 * audit64Secondary20261229.test.ts — update both together.
 */
export interface ListeningSetCatalogItem {
  id: string;
  title: string;
  badge: string;
  format: 'Academic' | 'General Training';
  level: string;
  listeningTitle: string;
  questionCount: number;
}

export const LISTENING_SET_CATALOG: ListeningSetCatalogItem[] = [
  {
    id: 'gt-test-1',
    title: 'General Training Practice Mock 1 · Complete GT Test',
    badge: 'Complete Mock Exam · GT',
    format: 'General Training',
    level: 'B1-B2',
    listeningTitle: 'Community Lifelong Learning Hub & Public Library Enquiries',
    questionCount: 40,
  },
  {
    id: 'practice-16',
    title: 'Academic Practice Set 16 · Complete Examination',
    badge: 'Complete Mock Exam · Academic',
    format: 'Academic',
    level: 'B2-C1',
    listeningTitle: 'Booking a Community Hall for a Family Party',
    questionCount: 40,
  },
  {
    id: 'practice-17',
    title: 'Academic Practice Set 17 · Complete Examination',
    badge: 'Complete Mock Exam · Academic',
    format: 'Academic',
    level: 'B2-C1',
    listeningTitle: 'Cotswold Heritage Arts Centre & Festival Registration',
    questionCount: 40,
  },
  {
    id: 'practice-18',
    title: 'Academic Practice Set 18 · Full Pilot Test',
    badge: 'Complete Pilot Test · Academic',
    format: 'Academic',
    level: 'B2-C1',
    listeningTitle: 'BandSprint Full 4-Section Listening Simulation',
    questionCount: 40,
  },
  {
    id: 'bc-practice-3',
    title: 'Advanced Academic Practice Exam 3 · Complete C1 Test',
    badge: 'Complete Mock Exam · C1',
    format: 'Academic',
    level: 'C1',
    listeningTitle: 'Greenfield Eco-Resort Booking & Transport Logistics',
    questionCount: 40,
  },
  {
    id: 'original-academic-6',
    title: 'BandSprint Original Academic Mock 6 · Complete Examination',
    badge: 'Complete Mock Exam · Academic',
    format: 'Academic',
    level: 'B2-C1',
    listeningTitle: 'Joining Northfield Rowing Club',
    questionCount: 40,
  },
];

/** Mirrors PRACTICE_LIBRARY_COUNTS (practicePapers10to21) for list copy. */
export const LISTENING_LIBRARY_COUNTS = {
  combinationsPerSkill: 96,
} as const;

/** Mirrors PRACTICE_UNIQUE_QUESTION_COUNTS for list copy. */
export const LISTENING_UNIQUE_QUESTION_COUNTS = {
  listening: 48,
  scenarioSets: 12,
} as const;
