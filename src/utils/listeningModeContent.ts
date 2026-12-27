import {
  MOCK_EXAM_SETS,
  getExamListeningSection,
  type MockExamSet,
  type QuestionItem
} from '../data/mockExams';
import { audioManager } from '../services/AudioManager';
import type { DialogueLine } from '../services/audioService';
import {
  isListeningAnswerCorrect,
  calculateOfficialListeningBand
} from './listeningAnswerEvaluator';
import { getExamSectionAudioDurations } from './cdieltsEvaluationEngine';
import type { IELTSQuestion } from '../services/QuestionEngine';
import { planListeningSection } from '../listeningAudio/pipeline';
import { buildFileCaptionLines, type CaptionLine } from './listeningCaptions';

export interface ListeningSectionBundle {
  sectionNumber: 1 | 2 | 3 | 4;
  title: string;
  script: string;
  dialogueLines: DialogueLine[];
  /** Captions for the pre-rendered MP3: same segment plan (intro,
   *  baked reading/group/check pauses, outro) the file was made from. */
  fileCaptionLines: CaptionLine[];
  /** Estimated seconds of that MP3, pauses included. */
  fileEstimatedDurationSec: number;
  estimatedDurationSec: number;
  questions: QuestionItem[];
}

export interface ListeningModeTestSet {
  id: string;
  title: string;
  badge: string;
  format: 'Academic' | 'General Training';
  level: string;
  listeningTitle: string;
  sections: Record<1 | 2 | 3 | 4, ListeningSectionBundle>;
  allQuestions: QuestionItem[];
  totalAudioSeconds: number;
}

export interface ListeningQuestionEvaluation {
  questionId: number;
  questionNumber: number;
  sectionNumber: 1 | 2 | 3 | 4;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  acceptableAnswers?: string[];
  explanation: string;
  isCorrect: boolean;
}

export interface ListeningExamEvaluationSummary {
  correctCount: number;
  totalQuestions: number;
  bandScore: number;
  perPart: Record<1 | 2 | 3 | 4, { correct: number; total: number }>;
  details: ListeningQuestionEvaluation[];
}

export function stripListeningQuestionPrefix(prompt: string, displayNum: number): string {
  const regex = new RegExp(`^\\s*${displayNum}\\s*[\\.)\\-:]\\s*`);
  return (prompt || '').replace(regex, '').trim();
}

function buildSectionDialogueLines(script: string): DialogueLine[] {
  const trimmed = (script || '').trim();
  if (!trimmed) return [];
  const parsed = audioManager.parseMultiSpeakerScript(trimmed);
  if (parsed && parsed.length > 0) {
    return parsed.map((line) => ({
      speakerId: line.speakerId || 'speaker_04',
      speakerName: line.speaker,
      speaker: line.speaker,
      gender: line.gender,
      text: line.text
    }));
  }
  return [
    {
      speakerId: 'speaker_04',
      speakerName: 'Narrator',
      speaker: 'Narrator',
      gender: 'male',
      text: trimmed
    }
  ];
}

function buildTestSetBundle(examSet: MockExamSet): ListeningModeTestSet {
  const allListening = examSet.questions
    .filter((q) => q.section === 'listening')
    .slice(0, 40);
  const durations = getExamSectionAudioDurations(examSet.id);

  const buildPart = (num: 1 | 2 | 3 | 4): ListeningSectionBundle => {
    const secDetail = getExamListeningSection(examSet, num);
    const script = (secDetail.script || (num === 1 ? examSet.listeningScript : '') || '').trim();
    const startIdx = (num - 1) * 10;
    const partQuestions = allListening.slice(startIdx, startIdx + 10);
    // The mastered file is planned from this exact script; caption and
    // duration estimates for file playback must come from that plan,
    // not from dialogue-only lines / the exam-clock table (which omit
    // the intro and 20s+15s+30s/120s baked pauses).
    const filePlan = script
      ? planListeningSection(examSet.id, examSet.title, num, secDetail.title || `Part ${num}`, script)
      : null;
    return {
      sectionNumber: num,
      title: secDetail.title || `Part ${num}`,
      script,
      dialogueLines: buildSectionDialogueLines(script),
      fileCaptionLines: filePlan ? buildFileCaptionLines(filePlan.segments) : [],
      fileEstimatedDurationSec: filePlan?.estimatedSeconds || durations[num] || 420,
      estimatedDurationSec: durations[num] || 420,
      questions: partQuestions
    };
  };

  const sections: Record<1 | 2 | 3 | 4, ListeningSectionBundle> = {
    1: buildPart(1),
    2: buildPart(2),
    3: buildPart(3),
    4: buildPart(4)
  };

  const totalAudioSeconds =
    sections[1].estimatedDurationSec +
    sections[2].estimatedDurationSec +
    sections[3].estimatedDurationSec +
    sections[4].estimatedDurationSec;

  return {
    id: examSet.id,
    title: examSet.title,
    badge: examSet.badge,
    format: examSet.format,
    level: examSet.level,
    listeningTitle: examSet.listeningTitle,
    sections,
    allQuestions: allListening,
    totalAudioSeconds
  };
}

let cachedSets: ListeningModeTestSet[] | null = null;

/**
 * Returns the canonical Listening test sets shared identically by BOTH Mode A ("CD Exam Mock Test")
 * and Mode B ("Practice").
 */
export function getListeningModeSets(): ListeningModeTestSet[] {
  if (!cachedSets) {
    cachedSets = MOCK_EXAM_SETS.map(buildTestSetBundle);
  }
  return cachedSets;
}

export function checkSingleListeningQuestion(
  question: QuestionItem,
  userAnswer: string
): boolean {
  const adaptedQuestion: IELTSQuestion = {
    id: String(question.id),
    module: 'listening',
    questionType: question.type || 'completion',
    difficulty: 'medium',
    topic: 'Listening',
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

export function evaluateListeningExam(
  allQuestions: QuestionItem[],
  userAnswers: Record<number, string>
): ListeningExamEvaluationSummary {
  const perPart: Record<1 | 2 | 3 | 4, { correct: number; total: number }> = {
    1: { correct: 0, total: 0 },
    2: { correct: 0, total: 0 },
    3: { correct: 0, total: 0 },
    4: { correct: 0, total: 0 }
  };

  const details: ListeningQuestionEvaluation[] = allQuestions.map((q, idx) => {
    const questionNumber = idx + 1;
    const sectionNumber = Math.min(4, Math.max(1, Math.floor(idx / 10) + 1)) as 1 | 2 | 3 | 4;
    const rawUserAnswer = (userAnswers[q.id] || '').trim();
    const isCorrect = checkSingleListeningQuestion(q, rawUserAnswer);

    perPart[sectionNumber].total += 1;
    if (isCorrect) {
      perPart[sectionNumber].correct += 1;
    }

    return {
      questionId: q.id,
      questionNumber,
      sectionNumber,
      prompt: stripListeningQuestionPrefix(q.prompt, questionNumber),
      userAnswer: rawUserAnswer,
      correctAnswer: q.correctAnswer,
      acceptableAnswers: q.acceptableAnswers,
      explanation: q.explanation || '',
      isCorrect
    };
  });

  const correctCount = details.filter((d) => d.isCorrect).length;
  const bandScore = calculateOfficialListeningBand(correctCount, details.length);

  return {
    correctCount,
    totalQuestions: details.length,
    bandScore,
    perPart,
    details
  };
}
