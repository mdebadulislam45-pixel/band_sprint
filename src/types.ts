import type { DistractorRootCauseId } from './utils/distractorRootCause';
import type { WritingLineCorrection } from './utils/writingFeedbackIntegrity';

export type { WritingLineCorrection };

export interface MistakeItem {
  id: string;
  timestamp: number;
  module: 'listening' | 'reading' | 'writing' | 'speaking' | 'vocab';
  title: string;
  prompt?: string;
  questionType?: string;
  rootCauseTag?: DistractorRootCauseId;
  userAnswer: string;
  userWrongAnswer?: string;
  correctAnswer: string;
  explanation: string;
  trapExplanationEn?: string;
  trapExplanationBn?: string;
  sourceContext?: string;
  status?: 'unresolved' | 'mastered';
  mastered: boolean;
  /** Seeded demo item: labelled Sample, excluded from counts/due. */
  isSample?: boolean;
  // SM-2 Spaced Repetition telemetry
  repetition?: number;
  intervalDays?: number;
  easeFactor?: number;
  nextReviewAt?: number;
  lastReviewedAt?: number;
  /** Last local mutation (epoch ms); per-record sync conflict key.
   *  Absent on legacy records — merge falls back to lastReviewedAt/timestamp. */
  updatedAt?: number;
}

export interface VocabCard {
  id: string;
  topic: string;
  category: 'word' | 'phrase' | 'idiom';
  item: string;
  beginnerPhrase?: string;
  advancedCollocation?: string;
  banglaMeaning: string;
  banglaExplanation?: string;
  banglaPronunciation?: string;
  partOfSpeech?: string;
  ieltsSkill?: string;
  cefr: 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  definition: string;
  synonyms?: string[];
  antonyms?: string[];
  collocations?: string[];
  commonMistakes?: string;
  ieltsUsage?: string;
  exampleSentence: string;
  mastered: boolean;
}

export interface RichPhrase {
  id: string;
  phrase: string;
  banglaMeaning: string;
  explanation: string;
  exampleSentence: string;
  situation: string;
  formality: 'Formal' | 'Informal' | 'Neutral';
  ieltsSpeakingUsefulness: string;
  ieltsWritingUsefulness?: string;
  category:
    | 'Everyday'
    | 'Fillers'
    | 'Opinions'
    | 'Agreement/Disagreement'
    | 'Giving Examples'
    | 'Comparing'
    | 'Clarification'
    | 'Part 1'
    | 'Part 2'
    | 'Part 3';
  mastered?: boolean;
}

export interface RichIdiom {
  id: string;
  idiom: string;
  banglaMeaning: string;
  englishMeaning: string;
  exampleSentence: string;
  context: string;
  formality: 'Formal' | 'Informal' | 'Neutral';
  ieltsSpeakingSuitability: string;
  warning?: string;
  difficulty: 'B1' | 'B2' | 'C1' | 'C2';
  mastered?: boolean;
}

export interface CefrTerm {
  word: string;
  level: 'B2' | 'C1' | 'C2';
  phonetic: string;
  banglaMeaning: string;
  definition: string;
  collocations: string[];
  sample: string;
}

export interface ExamEvaluation {
  isValidAttempt?: boolean;
  assessmentStatus?: 'evaluated' | 'insufficient_evidence' | 'unavailable';
  overallBand: number | null;
  proficiencyTitle: string;
  trScore: number | null;
  trComment: string;
  ccScore: number | null;
  ccComment: string;
  lrScore: number | null;
  lrComment: string;
  graScore: number | null;
  graComment: string;
  strengths: string[];
  weaknesses: string[];
  vocabUpgrades: { original: string; upgraded: string; explanation: string }[];
  grammaticalErrors?: { observed: string; corrected: string; explanation: string; ruleCategory?: string; severity?: string }[];
  lineByLineCorrections?: WritingLineCorrection[];
  betterAnswerBand8?: string;
  modelAnswerBand9?: string | null;
  verdict: string;
  error?: string;
  canRetry?: boolean;
  disclaimer?: string;
}

export interface ExamHistoryRecord {
  id: string;
  timestamp: number;
  examType?: 'full_mock' | 'incomplete_mock' | 'listening_only' | 'partial_lrw' | 'reading_only' | 'writing_only' | 'speaking_only';
  overallBand?: number | null;
  listeningBand?: number | null;
  readingBand?: number | null;
  writingBand?: number | null;
  speakingBand?: number | null;
  wordCount: number;
  submissionType: 'timer' | 'manual';
  correctCount: number;
  totalQuestions: number;
  completedSkills?: {
    listening?: boolean;
    reading?: boolean;
    writing?: boolean;
    speaking?: boolean;
  };
  speakingAssessmentStatus?: 'evaluated' | 'partial_transcript_only' | 'insufficient_evidence' | 'unavailable';
  speakingPronunciationObservable?: boolean;
  incompleteSkills?: Array<'listening' | 'reading' | 'writing' | 'speaking'>;
  writingTasksCompleted?: number;
  /** IELTS format this attempt was taken in (stamped at record time). */
  format?: 'Academic' | 'General Training';
  /** Test paper (mock set) this attempt used; absent on older records. */
  setId?: string;
  /** Where this attempt was produced. Absent = legacy/unprovenanced;
   *  practice attempts must never aggregate as strict CD results. */
  provenance?: {
    mode: 'cd_exam' | 'practice';
    source: string;
    setId?: string;
  };
  /** Sample/model text was detected and excluded from scoring. */
  sampleTextExcluded?: boolean;
  /**
   * Strict CD deadline enforcement (absent on legacy/Practice
   * records): stages the server judged past deadline (excluded from
   * scoring) and stages scored under the labelled offline fallback
   * (not server-verified).
   */
  deadlineLateSkills?: Array<'listening' | 'reading' | 'writing' | 'speaking'>;
  deadlineUnverifiedSkills?: Array<'listening' | 'reading' | 'writing' | 'speaking'>;
  /** Actual measured elapsed seconds, when the flow timed the attempt. */
  elapsedSeconds?: number;
}

export interface UserProgress {
  completedModules: string[];
  targetBand: number;
  currentBandEstimate?: number | null;
  examDate?: string;
  targetCountry: string;
  intendedFormat: 'Academic' | 'General Training';
  weakestSkill?: 'listening' | 'reading' | 'writing' | 'speaking';
  dailyMinutes?: number;
  studyGoal?: string;
  coachingPainPoint?: string;
  examHistory: ExamHistoryRecord[];
  streakDays: number;
  lastActiveDate: string;
  wordsWrittenTotal: number;
  credits?: number;
  activeSession?: {
    module: string;
    title: string;
    subtitle: string;
    progressLabel: string;
    percent: number;
    timeLeftMins?: number;
  };
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  phone?: string;
  isPhoneVerified?: boolean;
  password?: string;
  createdAt: number;
  hasCompletedDiagnostic?: boolean;
  tokens?: number;
  progress: UserProgress;
}
