import {
  MOCK_EXAM_SETS,
  type MockExamSet,
  type QuestionItem
} from '../data/mockExams';
import { getUserScopedKey } from './userStorage';
import {
  isListeningAnswerCorrect,
  calculateOfficialAcademicReadingBand,
  calculateOfficialGeneralTrainingReadingBand
} from './listeningAnswerEvaluator';
import { extractActiveReadingPassage } from './mockExamScoring';
import type { IELTSQuestion } from '../services/QuestionEngine';

export interface ReadingPassageBundle {
  partNumber: 1 | 2 | 3;
  badge: string;
  title: string;
  paragraphs: string[];
  startQuestionNum: number;
  endQuestionNum: number;
  questions: QuestionItem[];
}

export interface ReadingModeTestSet {
  id: string;
  title: string;
  badge: string;
  format: 'Academic' | 'General Training';
  level: string;
  readingTitle: string;
  parts: Record<1 | 2 | 3, ReadingPassageBundle>;
  allQuestions: QuestionItem[];
}

export interface ReadingQuestionEvaluation {
  questionId: number;
  questionNumber: number;
  partNumber: 1 | 2 | 3;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  acceptableAnswers?: string[];
  explanation: string;
  isCorrect: boolean;
}

export interface ReadingExamEvaluationSummary {
  correctCount: number;
  totalQuestions: number;
  answeredCount: number;
  bandScore: number;
  perPart: Record<1 | 2 | 3, { correct: number; total: number }>;
  details: ReadingQuestionEvaluation[];
}

export interface ReadingNoteItem {
  id: string;
  partNumber: 1 | 2 | 3;
  selectedQuote: string;
  text: string;
  createdAt: string;
}

export interface ReadingExamDraft {
  setId: string;
  activePart: 1 | 2 | 3;
  activeQuestionIdx: number;
  timeRemainingSec: number;
  /** Absolute epoch-ms deadline; refresh/exit never pauses the clock. */
  deadlineAt?: number;
  userAnswers: Record<number, string>;
  flaggedQuestions: number[];
  highlights: string[];
  notes: ReadingNoteItem[];
  updatedAt: number;
}

export const READING_EXAM_DURATION_SEC = 60 * 60; // Official 60-minute Reading test
const getReadingDraftKey = () => getUserScopedKey('bandsprint_cd_reading_exam_draft_v1');

export function getReadingPartForQuestionIndex(q: QuestionItem | undefined, globalIdx: number): 1 | 2 | 3 {
  if (q?.passage === 1 || q?.passage === 2 || q?.passage === 3) {
    return q.passage;
  }
  if (globalIdx < 13) return 1;
  if (globalIdx < 26) return 2;
  return 3;
}

export function stripReadingQuestionPrefix(prompt: string, displayNum: number): string {
  const exactRegex = new RegExp(`^\\s*${displayNum}\\s*[\\.)\\-:]\\s*`);
  return (prompt || '').replace(exactRegex, '').replace(/^\s*\d+\s*[\.\)\-:]\s*/, '').trim();
}

function parsePassageBlock(
  examSet: MockExamSet,
  rawBlock: string,
  partNumber: 1 | 2 | 3,
  partQuestions: QuestionItem[],
  startNum: number,
  endNum: number
): ReadingPassageBundle {
  const isGT = examSet.format === 'General Training';
  const trimmed = (rawBlock || '').trim();
  const splitBlocks = trimmed
    .split('\n\n')
    .map((p) => p.trim())
    .filter(Boolean);

  const headerMatch = splitBlocks[0]?.match(
    /^(?:#{1,3}\s*)?(?:PASSAGE|SECTION)\s*[123]\s*[:\-–]?\s*(.*)$/i
  );

  const fallbackTitle =
    examSet.readingTitle ||
    (isGT ? `Section ${partNumber} Text` : `Passage ${partNumber}`);

  const title =
    headerMatch && headerMatch[1]?.trim()
      ? headerMatch[1].trim()
      : fallbackTitle;

  const paragraphs = headerMatch ? splitBlocks.slice(1) : splitBlocks;
  const badge = isGT
    ? `General Training Reading · Section ${partNumber}`
    : `Academic Reading · Passage ${partNumber}`;

  return {
    partNumber,
    badge,
    title,
    paragraphs,
    startQuestionNum: startNum,
    endQuestionNum: endNum,
    questions: partQuestions
  };
}

function buildReadingTestSetBundle(examSet: MockExamSet): ReadingModeTestSet {
  const allReading = examSet.questions
    .filter((q) => q.section === 'reading')
    .slice(0, 40);

  const extracted = extractActiveReadingPassage(examSet, allReading[0]);
  const blocks = extracted.allPassageBlocks;

  const grouped: Record<1 | 2 | 3, { globalIndices: number[]; questions: QuestionItem[] }> = {
    1: { globalIndices: [], questions: [] },
    2: { globalIndices: [], questions: [] },
    3: { globalIndices: [], questions: [] }
  };

  allReading.forEach((q, idx) => {
    const part = getReadingPartForQuestionIndex(q, idx);
    grouped[part].globalIndices.push(idx);
    grouped[part].questions.push(q);
  });

  const buildPart = (num: 1 | 2 | 3): ReadingPassageBundle => {
    const g = grouped[num];
    const startNum = (g.globalIndices[0] ?? 0) + 1;
    const endNum = (g.globalIndices[g.globalIndices.length - 1] ?? startNum - 1) + 1;
    const rawBlock = blocks[num - 1] || examSet.readingPassage || '';
    return parsePassageBlock(examSet, rawBlock, num, g.questions, startNum, endNum);
  };

  return {
    id: examSet.id,
    title: examSet.title,
    badge: examSet.badge,
    format: examSet.format,
    level: examSet.level,
    readingTitle: examSet.readingTitle,
    parts: {
      1: buildPart(1),
      2: buildPart(2),
      3: buildPart(3)
    },
    allQuestions: allReading
  };
}

let cachedReadingSets: ReadingModeTestSet[] | null = null;

/**
 * Returns the canonical Reading test sets shared identically by BOTH Mode A ("CD Exam Mock Test")
 * and Mode B ("Practice").
 */
export function getReadingModeSets(): ReadingModeTestSet[] {
  if (!cachedReadingSets) {
    cachedReadingSets = MOCK_EXAM_SETS.map(buildReadingTestSetBundle);
  }
  return cachedReadingSets;
}

export function checkSingleReadingQuestion(
  question: QuestionItem,
  userAnswer: string
): boolean {
  const adaptedQuestion: IELTSQuestion = {
    id: String(question.id),
    module: 'reading',
    questionType: question.type || 'completion',
    difficulty: 'medium',
    topic: 'Reading',
    skillTags: [],
    prompt: question.prompt,
    options: question.options,
    correctAnswer: question.correctAnswer,
    acceptableAnswers: question.acceptableAnswers,
    explanation: question.explanation,
    source: 'sprint_standard',
    version: 1,
    createdAt: 0
  };
  return isListeningAnswerCorrect(adaptedQuestion, userAnswer || '');
}

export function evaluateReadingExam(
  allQuestions: QuestionItem[],
  userAnswers: Record<number, string>,
  format: 'Academic' | 'General Training' = 'Academic'
): ReadingExamEvaluationSummary {
  const perPart: Record<1 | 2 | 3, { correct: number; total: number }> = {
    1: { correct: 0, total: 0 },
    2: { correct: 0, total: 0 },
    3: { correct: 0, total: 0 }
  };

  let answeredCount = 0;

  const details: ReadingQuestionEvaluation[] = allQuestions.map((q, idx) => {
    const questionNumber = idx + 1;
    const partNumber = getReadingPartForQuestionIndex(q, idx);
    const rawUserAnswer = (userAnswers[q.id] || '').trim();
    if (rawUserAnswer.length > 0) answeredCount += 1;
    const isCorrect = checkSingleReadingQuestion(q, rawUserAnswer);

    perPart[partNumber].total += 1;
    if (isCorrect) {
      perPart[partNumber].correct += 1;
    }

    return {
      questionId: q.id,
      questionNumber,
      partNumber,
      prompt: stripReadingQuestionPrefix(q.prompt, questionNumber),
      userAnswer: rawUserAnswer,
      correctAnswer: q.correctAnswer,
      acceptableAnswers: q.acceptableAnswers,
      explanation: q.explanation || '',
      isCorrect
    };
  });

  const correctCount = details.filter((d) => d.isCorrect).length;
  const bandScore =
    format === 'General Training'
      ? calculateOfficialGeneralTrainingReadingBand(correctCount, details.length)
      : calculateOfficialAcademicReadingBand(correctCount, details.length);

  return {
    correctCount,
    totalQuestions: details.length,
    answeredCount,
    bandScore,
    perPart,
    details
  };
}

export function saveReadingExamDraft(draft: ReadingExamDraft): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getReadingDraftKey(), JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors silently in exam mode
  }
}

export function loadReadingExamDraft(setId?: string): ReadingExamDraft | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(getReadingDraftKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReadingExamDraft;
    if (!parsed || typeof parsed !== 'object') return null;
    if (setId && parsed.setId !== setId) return null;
    if (typeof parsed.timeRemainingSec !== 'number' || parsed.timeRemainingSec <= 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearReadingExamDraft(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getReadingDraftKey());
  } catch {
    // Ignore storage errors silently
  }
}
