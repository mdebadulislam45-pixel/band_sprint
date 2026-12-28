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
  /**
   * Estimated seconds of that MP3 from the one calibrated estimator
   * (estimateSectionFileSeconds): studio speech pace plus the
   * silence the stitcher actually bakes in. This is the duration
   * surfaces display before load; it must not jump on load.
   */
  fileEstimatedDurationSec: number;
  /**
   * Dialogue-only table value for the full-mock exam-clock model
   * (pauses are separate phases there). Never display this as a
   * part's audio duration — that was the 05:42 -> 06:59 jump.
   */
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
  /**
   * Estimated seconds of the four pre-rendered section files summed
   * (stitched reading/group pauses included; the trailing check
   * pause is not in the files — the stitcher drops it — so the
   * final check is added separately in listeningTimingForSet).
   * This — not the dialogue-only table — is what a file-playing
   * exam clock must cover.
   */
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
    return parsed.map((line) => {
      // parseMultiSpeakerScript returns DialogueLine[] whose name lives
      // in speakerName; reading line.speaker here dropped every name,
      // so transcripts/captions showed generic "Narrator" for all turns.
      const name = line.speakerName || line.speaker || 'Narrator';
      return {
        speakerId: line.speakerId || 'speaker_04',
        speakerName: name,
        speaker: name,
        gender: line.gender,
        text: line.text,
        pauseAfterMs: line.pauseAfterMs
      };
    });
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
    sections[1].fileEstimatedDurationSec +
    sections[2].fileEstimatedDurationSec +
    sections[3].fileEstimatedDurationSec +
    sections[4].fileEstimatedDurationSec;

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

/** Final 2-minute answer check after Part 4 (computer IELTS). */
export const LISTENING_FINAL_CHECK_SECONDS = 120;
/**
 * Pre-read + section-review + final-check buffers in the full-mock
 * (CDIELTSExamMode) listening model, where pauses are explicit
 * phases around dialogue audio instead of baked into section files.
 * Mirrors CDIELTS_TOTAL_BUFFER_SECONDS (4x35 + 4x60 + 120).
 */
export const LISTENING_MOCK_BUFFER_SECONDS = 500;

export interface ListeningTiming {
  /** Estimated section-file audio, baked reading/check pauses included. */
  audioSeconds: number;
  /** Dialogue-only estimate (full-mock model, pauses are separate phases). */
  dialogueSeconds: number;
  finalCheckSeconds: number;
  /**
   * THE exam clock every surface must show for this paper. The two
   * playback models estimate the same scripts differently (Set 16:
   * 27:35 of section files + 2:00 check = 29:35 standalone, vs
   * 22:10 dialogue + 8:20 buffers = 30:31 full mock), so the clock
   * is the larger of the two model totals — it always covers the
   * audio actually played, and card / standalone exam / mock agree
   * on one number instead of three.
   */
  examClockSeconds: number;
  sectionAudioSeconds: Record<1 | 2 | 3 | 4, number>;
}

/** Canonical timing for a set; the single source for all duration labels. */
export function listeningTimingForSet(set: ListeningModeTestSet): ListeningTiming {
  const dialogue = getExamSectionAudioDurations(set.id);
  const dialogueSeconds = dialogue[1] + dialogue[2] + dialogue[3] + dialogue[4];
  const audioSeconds = Math.ceil(set.totalAudioSeconds);
  return {
    audioSeconds,
    dialogueSeconds: Math.round(dialogueSeconds),
    finalCheckSeconds: LISTENING_FINAL_CHECK_SECONDS,
    examClockSeconds: Math.max(
      audioSeconds + LISTENING_FINAL_CHECK_SECONDS,
      Math.ceil(dialogueSeconds) + LISTENING_MOCK_BUFFER_SECONDS
    ),
    sectionAudioSeconds: {
      1: Math.ceil(set.sections[1].fileEstimatedDurationSec),
      2: Math.ceil(set.sections[2].fileEstimatedDurationSec),
      3: Math.ceil(set.sections[3].fileEstimatedDurationSec),
      4: Math.ceil(set.sections[4].fileEstimatedDurationSec)
    }
  };
}

export function getListeningTimingForSetId(setId: string | undefined): ListeningTiming | null {
  const set = getListeningModeSets().find((s) => s.id === setId);
  return set ? listeningTimingForSet(set) : null;
}

/** m:ss for a duration in seconds (exam clocks / honest labels). */
export function formatListeningClock(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/**
 * A restored standalone CD-listening session whose deadline already
 * passed before the candidate re-entered. Such a session must never
 * auto-submit on entry and present a pre-existing "COMPLETED 0/40
 * Band 1.0" result (and record it) before the candidate does
 * anything — the UI offers submit-or-discard explicitly instead.
 */
export function isRestoredListeningSessionExpired(
  session: { deadlineAt?: number; finalCheckDeadlineAt?: number | null } | null | undefined,
  now: number
): boolean {
  if (!session || typeof session.deadlineAt !== 'number') return false;
  const finalCheck = session.finalCheckDeadlineAt;
  const effectiveDeadline =
    typeof finalCheck === 'number' && finalCheck > session.deadlineAt
      ? finalCheck
      : session.deadlineAt;
  return effectiveDeadline <= now;
}
