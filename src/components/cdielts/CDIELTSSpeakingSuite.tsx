import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  RecognitionRestartGuard,
  TranscriptAccumulator,
  micStreamConstraints,
  recognitionResultsFromEvent
} from '../../utils/micCapture';
import {
  startSpeakingAcousticMonitor,
  type SpeakingAcousticMonitor
} from '../../utils/speakingAudioAnalyzer';
import { useExamDialogFocusTrap } from '../../hooks/useExamDialogFocusTrap';
import {
  Mic,
  Volume2,
  Clock,
  Play,
  RotateCcw,
  CheckCircle2,
  Award,
  AlertCircle,
  FileText,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  X,
  ArrowRight,
  Loader2,
  UserCheck,
  ShieldCheck,
  Settings,
  HelpCircle
} from 'lucide-react';
import { soundManager } from '../../utils/audioEffects';
import { speakBritish, stopSpeech } from '../../utils/britishVoice';
import { getPreferredVoiceGender, setPreferredVoiceGender } from '../../config/voiceConfig';
import { firebaseSyncService } from '../../services/firebaseSyncService';
import { getStoredSessionToken } from '../../services/authService';
import { SpeakingAssessmentStatus } from '../../types/speakingTypes';
import { roundOfficialIELTSBand } from '../../utils/scoringIntegrity';
import { resolveTargetBand } from '../../utils/studentNumbers';
import { loadDiagnosticResult } from '../../services/diagnosticResultStore';
import { loadOnboardingSurvey } from '../../services/onboardingSurveyStore';
import { setBarnabyAnalyzing } from '../../utils/getBarnabyState';
import {
  getCurrentUser,
  setTopWeakness,
  detectLowestSpeakingCriterion
} from '../../utils/userStorage';
import type {
  SpeakingCriterionNotes,
  SpeakingTopicVocabUpgrade
} from '../../services/geminiService';
import {
  CDIELTSColorScheme,
  CDIELTSZoomLevel,
  getCDIELTSThemeClasses,
  getCDIELTSFontSizeClass
} from './CDIELTSThemeContainer';
import { SprintTRFModal } from './SprintTRFModal';
import { ExaminerHumanoidCanvas } from '../speaking/ExaminerHumanoidCanvas';
import { SpeakingResultsBreakdown } from '../speaking/SpeakingResultsBreakdown';
import { buildEnrichedSpeakingResults } from '../../utils/speakingResultsFeedback';
import { evaluateSpeakingSession } from '../../services/SpeakingEvaluationService';
import { audioBlobToEvidence } from '../../utils/speakingAudioEvidence';
import {
  assessRecordedAudioBlob,
  createSpeakingMediaRecorder,
  mapSpeakingMicError,
  mapSpeechRecognitionError
} from '../../utils/speakingRecorder';
import { buildSpeakingAnswerRecord } from '../../utils/speakingModeContent';
import {
  SPEAKING_PART_WALL_SEC,
  canFinishSpeakingInterview,
  canRepeatSpeakingQuestion,
  canStartSpeakingCapture,
  remainingSecFromDeadline,
  shouldShowLiveSpeakingTranscript,
  shouldShowSpeakingQuestionText,
  speakingTurnKey,
  validateSpeakingTurnEvidence,
  type SpeakingTurnEvidence
} from '../../utils/examIntegrity';
import {
  LOCAL_HEURISTIC_ESTIMATE_LABEL,
  aggregateSpeakingParts,
  buildSpeakingPartResult,
  speakingQuestionId,
  validateCaptureQuestionBinding,
  type SpeakingAggregation,
  type SpeakingCaptureMetadata,
  type SpeakingPartNumber,
  type SpeakingTurnResult
} from '../../lib/speakingAggregation';

interface CDIELTSSpeakingSuiteProps {
  onExit: () => void;
  onShowToast: (msg: string) => void;
  candidateName?: string;
  onOpenPracticeLabs?: () => void;
}

type SpeakingStage = 'intro' | 'part1' | 'part2_prep' | 'part2_speak' | 'part3' | 'result';

export interface CDIELTSSpeakingEvaluation {
  assessmentStatus: SpeakingAssessmentStatus;
  evidenceMode: 'audio_and_transcript' | 'transcript_only' | 'unavailable';
  pronunciationObservable: boolean;
  isPartialAssessment: boolean;
  unassessedCriteria: string[];
  overallBand: number | null;
  partialThreeCriterionIndex: number | null;
  fluencyBand: number | null;
  lexicalBand: number | null;
  grammarBand: number | null;
  pronunciationBand: number | null;
  examinerFeedback: string;
  barnabySummary?: string;
  criterionNotes?: SpeakingCriterionNotes;
  topicVocabularyUpgrades?: SpeakingTopicVocabUpgrade[];
  disclaimer?: string;
  error?: string;
  canRetry?: boolean;
  authRequired?: boolean;
  wordCount: number;
}

function parseOptionalBand(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 1.0 || value > 9.0) return null;
  if (Math.abs(value * 2 - Math.round(value * 2)) > 1e-6) return null;
  return Math.round(value * 2) / 2;
}

export function buildCDIELTSAuthHeaders(token?: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (cleanToken) {
    headers['Authorization'] = `Bearer ${cleanToken}`;
  }
  return headers;
}

export function buildCDIELTSInsufficientEvaluation(wordCount: number): CDIELTSSpeakingEvaluation {
  return {
    assessmentStatus: 'insufficient_evidence',
    evidenceMode: 'transcript_only',
    pronunciationObservable: false,
    isPartialAssessment: true,
    unassessedCriteria: [
      'Fluency & Coherence',
      'Lexical Resource',
      'Grammatical Range & Accuracy',
      'Pronunciation'
    ],
    overallBand: null,
    partialThreeCriterionIndex: null,
    fluencyBand: null,
    lexicalBand: null,
    grammarBand: null,
    pronunciationBand: null,
    examinerFeedback:
      'No sufficient spoken response was recorded during this session (minimum 5 spoken words required). No synthetic band score was generated.',
    canRetry: false,
    authRequired: false,
    wordCount
  };
}

export function buildCDIELTSUnavailableEvaluation(params: {
  wordCount: number;
  message: string;
  authRequired?: boolean;
  canRetry?: boolean;
}): CDIELTSSpeakingEvaluation {
  return {
    assessmentStatus: 'unavailable',
    evidenceMode: 'unavailable',
    pronunciationObservable: false,
    isPartialAssessment: true,
    unassessedCriteria: [
      'Fluency & Coherence',
      'Lexical Resource',
      'Grammatical Range & Accuracy',
      'Pronunciation'
    ],
    overallBand: null,
    partialThreeCriterionIndex: null,
    fluencyBand: null,
    lexicalBand: null,
    grammarBand: null,
    pronunciationBand: null,
    examinerFeedback: params.message,
    error: params.message,
    authRequired: Boolean(params.authRequired),
    canRetry: Boolean(params.canRetry),
    wordCount: params.wordCount
  };
}

/**
 * Maps a `/api/evaluate-speaking-turn` Phase 3B.1 response into a null-safe CDIELTSSpeakingEvaluation.
 * Never fabricates fallback bands or copies overall scores into unassessed Pronunciation.
 */
export function mapSpeakingTurnApiResponseToCDIELTS(
  data: Record<string, any> | null | undefined,
  wordCount: number
): CDIELTSSpeakingEvaluation {
  if (!data || typeof data !== 'object') {
    return buildCDIELTSUnavailableEvaluation({
      wordCount,
      message: 'AI speaking evaluation returned an empty response. No band score was generated.',
      canRetry: true
    });
  }

  if (data.assessmentStatus === 'insufficient_evidence') {
    return {
      ...buildCDIELTSInsufficientEvaluation(
        typeof data.wordCount === 'number' && Number.isFinite(data.wordCount) ? data.wordCount : wordCount
      ),
      examinerFeedback:
        data.feedbackEn ||
        data.error ||
        'Insufficient speech sample recorded. Speak at least 5 words to receive an evaluation.'
    };
  }

  if (data.assessmentStatus === 'unavailable' || data.isValidAttempt === false) {
    return buildCDIELTSUnavailableEvaluation({
      wordCount,
      message:
        data.feedbackEn ||
        data.error ||
        'AI speaking evaluation is currently unavailable. No fallback score was generated.',
      authRequired: Boolean(data.authRequired),
      canRetry: data.canRetry !== false && !data.authRequired
    });
  }

  const fc = parseOptionalBand(data.criteria?.fc ?? data.estimatedBands?.fluency);
  const lr = parseOptionalBand(data.criteria?.lr ?? data.estimatedBands?.lexical);
  const gra = parseOptionalBand(data.criteria?.gra ?? data.estimatedBands?.grammar);
  const pr = parseOptionalBand(data.criteria?.pr ?? data.estimatedBands?.pronunciation);

  if (fc === null || lr === null || gra === null) {
    return buildCDIELTSUnavailableEvaluation({
      wordCount,
      message:
        'AI speaking response was missing required criterion scores. No fallback score was fabricated.',
      canRetry: true
    });
  }

  const pronunciationObservable =
    data.pronunciationObservable === true &&
    data.evidenceMode === 'audio_and_transcript' &&
    pr !== null;

  const feedbackParts: string[] = [];
  if (typeof data.feedbackEn === 'string' && data.feedbackEn.trim()) {
    feedbackParts.push(data.feedbackEn.trim());
  } else if (typeof data.examinerFeedback === 'string' && data.examinerFeedback.trim()) {
    feedbackParts.push(data.examinerFeedback.trim());
  }
  if (Array.isArray(data.actionableTips) && data.actionableTips.length > 0) {
    const cleanTips = data.actionableTips
      .filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
      .slice(0, 3);
    if (cleanTips.length > 0) {
      feedbackParts.push(cleanTips.join(' '));
    }
  }
  const examinerFeedback =
    feedbackParts.join(' ') ||
    (pronunciationObservable
      ? 'Evaluated across Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, and Pronunciation.'
      : 'Evaluated on transcript evidence across Fluency & Coherence, Lexical Resource, and Grammatical Range & Accuracy. Pronunciation requires audio evidence and remains unassessed.');

  const unassessedCriteria: string[] = Array.isArray(data.unassessedCriteria)
    ? data.unassessedCriteria.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
    : pronunciationObservable
    ? []
    : ['Pronunciation'];

  const resolvedWordCount =
    typeof data.wordCount === 'number' && Number.isFinite(data.wordCount) ? data.wordCount : wordCount;

  const rawNotes = data.criterionNotes && typeof data.criterionNotes === 'object' ? data.criterionNotes : {};
  const criterionNotes: SpeakingCriterionNotes = {
    fluency:
      typeof rawNotes.fluency === 'string' && rawNotes.fluency.trim()
        ? rawNotes.fluency.trim()
        : `Fluency & Coherence assessed at Band ${fc.toFixed(1)}. Maintain steady pacing and link ideas naturally without stalling.`,
    lexical:
      typeof rawNotes.lexical === 'string' && rawNotes.lexical.trim()
        ? rawNotes.lexical.trim()
        : `Lexical Resource assessed at Band ${lr.toFixed(1)}. Replace general adjectives with topic-specific collocations.`,
    grammar:
      typeof rawNotes.grammar === 'string' && rawNotes.grammar.trim()
        ? rawNotes.grammar.trim()
        : `Grammatical Range & Accuracy assessed at Band ${gra.toFixed(1)}. Combine complex clauses with consistent tense control.`,
    pronunciation:
      pronunciationObservable && typeof rawNotes.pronunciation === 'string' && rawNotes.pronunciation.trim()
        ? rawNotes.pronunciation.trim()
        : pronunciationObservable && pr !== null
        ? `Pronunciation & Delivery assessed at Band ${pr.toFixed(1)} from recorded audio.`
        : 'Pronunciation & Delivery cannot be scored from text transcripts alone; record microphone audio for intonation and stress feedback.'
  };

  const parsedTopicUpgrades: SpeakingTopicVocabUpgrade[] = (() => {
    const rawList = Array.isArray(data.topicVocabularyUpgrades)
      ? data.topicVocabularyUpgrades
      : Array.isArray(data.band8Answer?.highlightedCollocations)
      ? data.band8Answer.highlightedCollocations.map((c: any) => ({
          phrase: c?.phrase,
          bandLevel: c?.bandLevel || 'Band 8.5+',
          meaning: c?.meaning,
          topicContext: 'Your spoken topic'
        }))
      : [];
    return rawList
      .filter((item: any) => item && typeof item.phrase === 'string' && item.phrase.trim())
      .slice(0, 3)
      .map((item: any) => ({
        phrase: item.phrase.trim(),
        bandLevel:
          typeof item.bandLevel === 'string' && item.bandLevel.trim()
            ? item.bandLevel.trim()
            : 'Band 8.5+',
        topicContext:
          typeof item.topicContext === 'string' && item.topicContext.trim()
            ? item.topicContext.trim()
            : undefined,
        meaning:
          typeof item.meaning === 'string' && item.meaning.trim()
            ? item.meaning.trim()
            : 'Natural idiomatic expression suited to your speaking topic.',
        exampleInContext:
          typeof item.exampleInContext === 'string' && item.exampleInContext.trim()
            ? item.exampleInContext.trim()
            : undefined
      }));
  })();

  const barnabySummary =
    typeof data.barnabySummary === 'string' && data.barnabySummary.trim()
      ? data.barnabySummary.trim()
      : examinerFeedback;

  if (pronunciationObservable && pr !== null) {
    const rawOverall = parseOptionalBand(data.overallBand ?? data.estimatedBands?.overall);
    const computedOverall = rawOverall ?? roundOfficialIELTSBand((fc + lr + gra + pr) / 4);
    return {
      assessmentStatus: 'evaluated',
      evidenceMode: 'audio_and_transcript',
      pronunciationObservable: true,
      isPartialAssessment: false,
      unassessedCriteria: [],
      overallBand: computedOverall,
      partialThreeCriterionIndex: null,
      fluencyBand: fc,
      lexicalBand: lr,
      grammarBand: gra,
      pronunciationBand: pr,
      examinerFeedback,
      barnabySummary,
      criterionNotes,
      topicVocabularyUpgrades: parsedTopicUpgrades,
      disclaimer: typeof data.disclaimer === 'string' ? data.disclaimer : undefined,
      canRetry: false,
      authRequired: false,
      wordCount: resolvedWordCount
    };
  }

  // Transcript-only partial assessment: preserve overallBand: null and partialThreeCriterionIndex separately
  const parsedPartial = parseOptionalBand(data.partialThreeCriterionIndex);
  const partialThreeCriterionIndex = parsedPartial ?? roundOfficialIELTSBand((fc + lr + gra) / 3);

  return {
    assessmentStatus: 'partial_transcript_only',
    evidenceMode: 'transcript_only',
    pronunciationObservable: false,
    isPartialAssessment: true,
    unassessedCriteria: unassessedCriteria.length > 0 ? unassessedCriteria : ['Pronunciation'],
    overallBand: null,
    partialThreeCriterionIndex,
    fluencyBand: fc,
    lexicalBand: lr,
    grammarBand: gra,
    pronunciationBand: null,
    examinerFeedback,
    barnabySummary,
    criterionNotes,
    topicVocabularyUpgrades: parsedTopicUpgrades,
    disclaimer:
      typeof data.disclaimer === 'string' && data.disclaimer.trim()
        ? data.disclaimer
        : 'Transcript-only assessment: Pronunciation cannot be evaluated without audio. Overall Speaking Band is omitted; 3-criterion transcript index is shown separately.',
    canRetry: false,
    authRequired: false,
    wordCount: resolvedWordCount
  };
}

/**
 * Only complete 4-criterion Speaking assessments with observable Pronunciation and a valid
 * numeric overallBand may be persisted to Firestore /users/{uid}/submissions.
 */
export function shouldPersistCDIELTSSpeakingToFirestore(
  evaluation: CDIELTSSpeakingEvaluation | null
): boolean {
  if (!evaluation) return false;
  return (
    evaluation.assessmentStatus === 'evaluated' &&
    evaluation.evidenceMode === 'audio_and_transcript' &&
    evaluation.pronunciationObservable === true &&
    evaluation.isPartialAssessment === false &&
    typeof evaluation.overallBand === 'number' &&
    Number.isFinite(evaluation.overallBand) &&
    evaluation.overallBand >= 1.0 &&
    evaluation.overallBand <= 9.0 &&
    typeof evaluation.pronunciationBand === 'number'
  );
}

interface SpeakingTestSet {
  id: string;
  title: string;
  topicArea: string;
  part1Questions: string[];
  part2CueCard: {
    title: string;
    cues: string[];
  };
  part3Questions: string[];
  practiceGuide: {
    part1Model: string;
    part2Model: string;
    part3Model: string;
    keyVocabulary: string[];
    examinerTip: string;
  };
}

const SPEAKING_TEST_SETS: SpeakingTestSet[] = [
  {
    id: 'set-environment',
    title: 'Practice Set 1 · Environment & Sustainability',
    topicArea: 'Hometown, Work/Study & Environmental Initiatives',
    part1Questions: [
      'Good afternoon. Can you tell me your full name, please?',
      'Where are you from, and what do you like most about your hometown?',
      'Do you work, or are you currently a student?',
      'How do you usually like to relax after a busy day or week?'
    ],
    part2CueCard: {
      title: 'Describe a significant environmental project or initiative you know about.',
      cues: [
        'What the project or initiative is',
        'Where and when it was implemented',
        'How it addresses specific environmental challenges',
        'And explain why you think this initiative is important or successful.'
      ]
    },
    part3Questions: [
      'To what extent do you believe individuals are responsible for environmental conservation compared to governments?',
      'How has public awareness of climate change shifted over the last decade in your country?',
      'Do you think technology will solve our environmental crises or create new ones?'
    ],
    practiceGuide: {
      part1Model:
        '"I come from a lively coastal city that has undergone rapid modernisation over the past decade. What I appreciate most about it is the blend of historic neighbourhoods and green public waterfronts where residents gather in the evening."',
      part2Model:
        '"One environmental initiative that stands out to me is an urban mangrove restoration programme launched along our southern coastline about five years ago. Local environmental agencies collaborated with university researchers and coastal communities to replant native mangrove saplings across degraded tidal zones. It directly addresses two urgent challenges: coastal erosion caused by rising sea levels and the loss of marine biodiversity. Beyond acting as a natural storm barrier, mangroves sequester far more carbon per hectare than terrestrial forests. I consider the project genuinely successful because it combined ecological science with local livelihoods—fishermen now serve as paid stewards of the reserve, ensuring long-term protection rather than a short-lived campaign."',
      part3Model:
        '"While individual habits such as reducing single-use plastics certainly help cultivate environmental responsibility, systemic change rests predominantly with governments and industry. Policy instruments—like carbon pricing, renewable grid subsidies, and strict manufacturing regulations—operate at a scale that personal consumer choices alone cannot match."',
      keyVocabulary: [
        'carbon sequestration',
        'mitigate coastal erosion',
        'systemic policy reform',
        'long-term ecological stewardship',
        'grassroots participation',
        'viable sustainable alternative'
      ],
      examinerTip:
        'In Part 2, spend ~15 seconds on each of the first three bullets and ~60 seconds expanding on the final "explain why" bullet for natural depth and coherence.'
    }
  },
  {
    id: 'set-transport',
    title: 'Practice Set 2 · Travel & Urban Mobility',
    topicArea: 'Daily Commute, Memorable Journeys & Public Transit',
    part1Questions: [
      'Good afternoon. Could you tell me your full name, please?',
      'How do you usually travel to work or university each day?',
      'Do you prefer travelling alone or with family and friends?',
      'Is there a place in your country you would like to visit in the future?'
    ],
    part2CueCard: {
      title: 'Describe a memorable journey you made using public transport.',
      cues: [
        'Where you were going and why',
        'What type of public transport you used',
        'What happened during the journey',
        'And explain why this journey remains memorable to you.'
      ]
    },
    part3Questions: [
      'What are the main factors that discourage people from using public transport in large cities?',
      'Should governments subsidise public transit heavily even if it increases public spending?',
      'How might autonomous vehicles and high-speed rail reshape long-distance travel over the next twenty years?'
    ],
    practiceGuide: {
      part1Model:
        '"On weekdays I rely primarily on the suburban rail network because driving during peak hours is both unpredictable and exhausting. The thirty-minute commute actually gives me uninterrupted time to catch up on podcasts or read."',
      part2Model:
        '"A public transport journey I still remember vividly was an overnight sleeper train I took across the northern highlands two winters ago to attend a close friend’s graduation. Rather than taking a short domestic flight, I chose the rail route specifically to experience the mountain scenery. Halfway through the night, heavy snowfall forced a brief unscheduled stop at a tiny rural station, and passengers from several carriages gathered in the dining car over hot tea while engineers cleared the line. By sunrise, the train was gliding past snow-covered valleys under a clear sky. What made the trip unforgettable was not just the dramatic landscape, but the unexpected sense of camaraderie among complete strangers."',
      part3Model:
        '"Reliability and last-mile connectivity are usually the decisive barriers. Commuters are rarely reluctant to leave their cars behind if trains and buses arrive punctually, remain affordable, and connect smoothly to residential neighbourhoods."',
      keyVocabulary: [
        'last-mile connectivity',
        'congestion alleviation',
        'punctual and dependable',
        'publicly subsidised infrastructure',
        'sense of camaraderie',
        'modal shift away from private cars'
      ],
      examinerTip:
        'Use natural narrative signposts in Part 2 ("Initially...", "Halfway through...", "Looking back...") to demonstrate effortless Fluency & Coherence.'
    }
  },
  {
    id: 'set-education',
    title: 'Practice Set 3 · Technology & Modern Learning',
    topicArea: 'Reading Habits, Learning Skills & Digital Education',
    part1Questions: [
      'Good afternoon. Can you confirm your full name, please?',
      'What kind of things do you enjoy reading or watching in your spare time?',
      'Do you find it easy to concentrate when studying or working on a screen?',
      'What new skill would you like to learn over the next year?'
    ],
    part2CueCard: {
      title: 'Describe a useful skill you learned with the help of technology or the internet.',
      cues: [
        'What the skill is',
        'How you learned it online or using digital tools',
        'What difficulties you encountered while learning',
        'And explain how this skill has benefited you.'
      ]
    },
    part3Questions: [
      'In what ways has online education broadened access to learning, and what limitations remain?',
      'Do you think traditional university lectures will eventually be replaced by self-paced digital courses?',
      'How should schools teach students to evaluate the reliability of information they find online?'
    ],
    practiceGuide: {
      part1Model:
        '"I genuinely enjoy long-form essays and science documentaries because they unpack complex topics at a measured pace rather than compressing everything into thirty-second clips."',
      part2Model:
        '"Two years ago I taught myself statistical data visualisation using interactive online tutorials and open-source software. Initially I struggled to grasp how to clean messy datasets and write reproducible scripts without getting overwhelmed by technical jargon. To overcome that hurdle, I stopped passively watching videos and started rebuilding real public datasets—such as municipal energy reports—from scratch each weekend. Whenever I hit a snag, community forums helped me debug my approach. That skill has transformed my academic and professional work: I can now turn raw spreadsheets into clear visual arguments in a fraction of the time."',
      part3Model:
        '"Digital platforms have undeniably democratised access to world-class instruction for learners outside major urban centres. Nevertheless, self-paced courses still struggle to replicate the spontaneous debate, mentorship, and peer accountability of an in-person seminar."',
      keyVocabulary: [
        'democratise access to education',
        'critical information literacy',
        'peer accountability',
        'self-directed learning',
        'bridge the digital divide',
        'overcome an initial learning curve'
      ],
      examinerTip:
        'In Part 3, avoid repeating the question verbatim—open with a nuanced stance ("That depends largely on...", "While it is true that...") and support it with one concrete example.'
    }
  }
];

export const CDIELTSSpeakingSuite: React.FC<CDIELTSSpeakingSuiteProps> = ({
  onExit,
  onShowToast,
  candidateName = 'Candidate',
  onOpenPracticeLabs
}) => {
  // Theme & Contrast state
  const [colorScheme, setColorScheme] = useState<CDIELTSColorScheme>('standard');
  const [zoomLevel, setZoomLevel] = useState<CDIELTSZoomLevel>('100%');

  // Examiner persona state
  const [examinerGender, setExaminerGender] = useState<'female' | 'male'>(() => getPreferredVoiceGender());
  const [isExaminerSpeaking, setIsExaminerSpeaking] = useState<boolean>(false);
  const [activeSpokenPrompt, setActiveSpokenPrompt] = useState<string>('');

  const [stage, setStage] = useState<SpeakingStage>('intro');
  const [prepSecondsLeft, setPrepSecondsLeft] = useState<number>(60);
  const [speakSecondsLeft, setSpeakSecondsLeft] = useState<number>(120);
  const [isPrepTimerRunning, setIsPrepTimerRunning] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [candidateNotes, setCandidateNotes] = useState<string>('');
  const [spokenTranscript, setSpokenTranscript] = useState<string>('');
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [evaluation, setEvaluation] = useState<CDIELTSSpeakingEvaluation | null>(null);
  const [showTRFModal, setShowTRFModal] = useState<boolean>(false);
  const [showExitConfirmModal, setShowExitConfirmModal] = useState<boolean>(false);

  // Inspera Options Menu, Practice Mode Guides & Exam Clock State
  const [selectedTopicSetIdx, setSelectedTopicSetIdx] = useState<number>(0);
  const [showOptionsMenu, setShowOptionsMenu] = useState<boolean>(false);
  const [showHelpModal, setShowHelpModal] = useState<boolean>(false);
  useExamDialogFocusTrap(Boolean(showHelpModal || showExitConfirmModal));
  const [isTimeHidden, setIsTimeHidden] = useState<boolean>(false);
  const [elapsedSessionSec, setElapsedSessionSec] = useState<number>(0);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);

  const activeSet = SPEAKING_TEST_SETS[selectedTopicSetIdx] || SPEAKING_TEST_SETS[0];
  const candidateId = React.useMemo(() => {
    const clean = (candidateName || 'CANDIDATE').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return `SPK-${(clean.slice(0, 4) || 'USER').padEnd(4, '0')}`;
  }, [candidateName]);

  // Part 1 index
  const [part1QuestionIdx, setPart1QuestionIdx] = useState<number>(0);
  // Part 3 index
  const [part3QuestionIdx, setPart3QuestionIdx] = useState<number>(0);

  // Strict CD Exam Mock rules (same as SpeakingExamMockMode): Part 1/3
  // questions are spoken only with no toggle to reveal text, the
  // examiner repeats a question at most once, and no live own-transcript
  // or live metrics are shown mid-exam. Those helps belong to labelled
  // untimed Practice. Part 2 cue card stays visible, as on test day.
  const [questionRepeatsUsed, setQuestionRepeatsUsed] = useState<Record<string, number>>({});
  const currentQuestionKey =
    stage === 'part1' ? `part1-${part1QuestionIdx}` : stage === 'part3' ? `part3-${part3QuestionIdx}` : '';
  const repeatsUsedForCurrent = questionRepeatsUsed[currentQuestionKey] || 0;
  const canRepeatCurrentQuestion = canRepeatSpeakingQuestion(repeatsUsedForCurrent);
  const showLiveTranscript = shouldShowLiveSpeakingTranscript('cd_exam');
  const handleRepeatQuestion = (questionText: string) => {
    // Disabled while recording: the repeat would bleed into the capture.
    if (isRecording || isExaminerSpeaking) return;
    if (!canRepeatSpeakingQuestion(repeatsUsedForCurrent)) return;
    setQuestionRepeatsUsed((prev) => ({
      ...prev,
      [currentQuestionKey]: (prev[currentQuestionKey] || 0) + 1
    }));
    speakPrompt(questionText);
  };

  // Audio recording & speech recognition refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const micStartingRef = useRef<boolean>(false);
  const captureFailedRef = useRef<boolean>(false);
  const stopRecordingPromiseRef = useRef<Promise<Blob | null> | null>(null);
  const recognitionRef = useRef<any>(null);
  const transcriptAccumulatorRef = useRef(new TranscriptAccumulator());
  const recognitionGuardRef = useRef(new RecognitionRestartGuard());
  const acousticMonitorRef = useRef<SpeakingAcousticMonitor | null>(null);
  const micGenerationRef = useRef(0);
  const [micLevelRms, setMicLevelRms] = useState(0);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordedBlobRef = useRef<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [capturedAudioBytes, setCapturedAudioBytes] = useState<number>(0);
  const [capturedAudioStage, setCapturedAudioStage] = useState<SpeakingStage | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  // One locked capture per question: blob/transcript/duration are
  // recorded together per turn and can never be re-recorded or mixed.
  const [lockedTurns, setLockedTurns] = useState<Record<string, SpeakingTurnEvidence>>({});
  const lockedTurnBlobsRef = useRef<Record<string, Blob>>({});
  const lockedTurnsRef = useRef<Record<string, SpeakingTurnEvidence>>({});
  // Capture/question binding: every locked recording carries the
  // questionId/part/session it was captured for. Mismatched or stale
  // captures are rejected at stop time and again before assessment.
  const lockedCaptureMetaRef = useRef<Record<string, SpeakingCaptureMetadata>>({});
  const sessionIdRef = useRef<string>('');
  if (!sessionIdRef.current) {
    sessionIdRef.current = `spk-session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
  const questionPresentedAtRef = useRef<number>(Date.now());
  const [aggregation, setAggregation] = useState<SpeakingAggregation | null>(null);
  const captureRef = useRef<{
    turnKey: string;
    stage: SpeakingStage;
    startedAt: number;
    transcriptStart: number;
    questionId: string;
    part: SpeakingPartNumber;
    sessionId: string;
    questionPresentedAt: number;
  } | null>(null);
  const spokenTranscriptRef = useRef('');
  spokenTranscriptRef.current = spokenTranscript;
  const partDeadlineRef = useRef<number | null>(null);
  const prepDeadlineRef = useRef<number | null>(null);
  const speakDeadlineRef = useRef<number | null>(null);
  const [partSecondsLeft, setPartSecondsLeft] = useState<number>(0);
  const [part3Expired, setPart3Expired] = useState<boolean>(false);
  const currentTurnKey = speakingTurnKey(
    stage,
    stage === 'part1' ? part1QuestionIdx : part3QuestionIdx
  );
  const currentTurnLocked = Boolean(lockedTurns[currentTurnKey]);
  const currentPart: SpeakingPartNumber | null =
    stage === 'part1' ? 1 : stage === 'part2_speak' ? 2 : stage === 'part3' ? 3 : null;
  const currentQuestionId = currentPart
    ? speakingQuestionId(
        activeSet.id,
        currentPart,
        currentPart === 1 ? part1QuestionIdx : currentPart === 3 ? part3QuestionIdx : 0
      )
    : '';
  const currentQuestionIdRef = useRef('');
  currentQuestionIdRef.current = currentQuestionId;
  useEffect(() => {
    if (currentQuestionId) questionPresentedAtRef.current = Date.now();
  }, [currentQuestionId]);
  const canFinish = canFinishSpeakingInterview({
    stage,
    part3QuestionIdx,
    part3QuestionCount: activeSet.part3Questions.length,
    part3Expired,
  });

  const formatClock = (totalSeconds: number): string => {
    const safe = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const clearStageAudio = useCallback(() => {
    setAudioUrl((prev) => {
      if (prev) {
        try {
          URL.revokeObjectURL(prev);
        } catch {}
      }
      return null;
    });
    setCapturedAudioBytes(0);
    setCapturedAudioStage(null);
    setMicError(null);
    recordedBlobRef.current = null;
  }, []);

  const part1Questions = activeSet.part1Questions;
  const part2CueCard = activeSet.part2CueCard;
  const part3Questions = activeSet.part3Questions;

  // Close Options dropdown on outside click or Escape
  useEffect(() => {
    if (!showOptionsMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (optionsMenuRef.current && !optionsMenuRef.current.contains(e.target as Node)) {
        setShowOptionsMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowOptionsMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showOptionsMenu]);

  // Elapsed speaking interview session clock (active during Part 1, Part 2, Part 3)
  useEffect(() => {
    if (stage === 'intro' || stage === 'result') return;
    const id = setInterval(() => {
      setElapsedSessionSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [stage]);

  // Strict Role Separation: Barnaby stays completely hidden (`isHiddenForExam = true`)
  // during Parts 1, 2, and 3 test simulation while formal Cambridge examiner (Arthur/Clara) runs.
  // Once the session ends (`stage === 'result'`), unmount the examiner and hand off to Barnaby.
  const isHiddenForExam = stage !== 'result';

  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = isHiddenForExam;
      window.dispatchEvent(new Event(isHiddenForExam ? 'barnaby-float-hide' : 'barnaby-float-show'));
    }
  }, [isHiddenForExam]);

  useEffect(() => {
    const handleGenderSync = (e: Event) => {
      const custom = e as CustomEvent<{ gender?: 'male' | 'female' }>;
      if (custom.detail?.gender === 'male' || custom.detail?.gender === 'female') {
        setExaminerGender(custom.detail.gender);
      } else {
        setExaminerGender(getPreferredVoiceGender());
      }
    };
    window.addEventListener('ielts_voice_gender_changed', handleGenderSync);
    return () => {
      window.removeEventListener('ielts_voice_gender_changed', handleGenderSync);
      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = false;
        window.dispatchEvent(new Event('barnaby-float-show'));
      }
      stopSpeech();
      micGenerationRef.current += 1;
      recognitionGuardRef.current.cancelPending();
      acousticMonitorRef.current?.stop();
      acousticMonitorRef.current = null;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    };
  }, []);

  // Per-part wall timers are absolute deadlines: backgrounding or a
  // slow tick never grants extra time. Part 1 = 5m, Part 3 = 5m;
  // expiry advances (Part 1) or unlocks+auto-finishes (Part 3).
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const handleCompleteInterviewRef = useRef<() => void>(() => {});
  const handleStopRecordingRef = useRef<() => Promise<Blob | null>>(() =>
    Promise.resolve(null)
  );
  useEffect(() => {
    if (stage === 'part1') {
      partDeadlineRef.current = Date.now() + SPEAKING_PART_WALL_SEC.part1 * 1000;
      setPartSecondsLeft(SPEAKING_PART_WALL_SEC.part1);
    } else if (stage === 'part3') {
      partDeadlineRef.current = Date.now() + SPEAKING_PART_WALL_SEC.part3 * 1000;
      setPartSecondsLeft(SPEAKING_PART_WALL_SEC.part3);
      setPart3Expired(false);
    } else {
      partDeadlineRef.current = null;
    }
  }, [stage]);

  useEffect(() => {
    if (stage !== 'part1' && stage !== 'part3') return;
    const tick = () => {
      if (!partDeadlineRef.current) return;
      const remaining = remainingSecFromDeadline(partDeadlineRef.current, Date.now());
      setPartSecondsLeft(remaining);
      if (remaining > 0) return;
      if (stageRef.current === 'part1') {
        void handleStopRecordingRef.current();
        clearStageAudio();
        stopSpeech();
        setIsExaminerSpeaking(false);
        setPrepSecondsLeft(60);
        setIsPrepTimerRunning(false);
        onShowToast('Part 1 time complete. Moving to Part 2 cue card.');
        setStage('part2_prep');
      } else if (stageRef.current === 'part3') {
        setPart3Expired(true);
        onShowToast('Part 3 time complete. Finishing the interview.');
        handleCompleteInterviewRef.current();
      }
    };
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  // Part 2 prep (60s) and long turn (120s) are absolute deadlines.
  useEffect(() => {
    if (stage !== 'part2_prep' || !isPrepTimerRunning) return;
    const tick = () => {
      if (!prepDeadlineRef.current) return;
      const remaining = remainingSecFromDeadline(prepDeadlineRef.current, Date.now());
      setPrepSecondsLeft(remaining);
      if (remaining <= 0) {
        setIsPrepTimerRunning(false);
        soundManager.playBeep(600, 0.3);
        onShowToast('Preparation time has ended. Please begin speaking.');
        setStage('part2_speak');
      }
    };
    tick();
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
  }, [stage, isPrepTimerRunning, onShowToast]);

  useEffect(() => {
    if (stage !== 'part2_speak') return;
    const tick = () => {
      if (!speakDeadlineRef.current) return;
      const remaining = remainingSecFromDeadline(speakDeadlineRef.current, Date.now());
      setSpeakSecondsLeft(remaining);
      if (remaining <= 0) {
        void handleStopRecordingRef.current();
        onShowToast('2-minute long turn completed. Moving to Part 3 discussion.');
        setStage('part3');
      }
    };
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
  }, [stage, onShowToast]);

  const speakPrompt = (text: string) => {
    stopSpeech();
    setActiveSpokenPrompt(text);
    setIsExaminerSpeaking(true);
    speakBritish(text, {
      owner: 'examiner',
      rate: 0.96,
      gender: examinerGender,
      onStart: () => setIsExaminerSpeaking(true),
      onEnd: () => setIsExaminerSpeaking(false),
      onError: () => setIsExaminerSpeaking(false)
    });
  };

  const handleStartPrep = () => {
    prepDeadlineRef.current = Date.now() + SPEAKING_PART_WALL_SEC.part2_prep * 1000;
    setPrepSecondsLeft(60);
    setIsPrepTimerRunning(true);
    soundManager.playBeep(520, 0.05);
    speakPrompt('You now have one minute to prepare your notes on the topic shown on the screen.');
  };

  const handleStartRecording = async () => {
    if (micStartingRef.current || mediaRecorderRef.current) return;
    // One capture per question, locked: re-recording is impossible.
    const turnKey = speakingTurnKey(
      stage,
      stage === 'part1' ? part1QuestionIdx : part3QuestionIdx
    );
    if (!canStartSpeakingCapture(Object.keys(lockedTurns), turnKey)) {
      onShowToast('This answer is locked — one capture per question in the CD Exam Mock.');
      return;
    }
    // Bind this capture to the question on screen right now: a recording
    // can only ever be assessed as the answer to its bound questionId.
    const boundPart: SpeakingPartNumber | null =
      stage === 'part1' ? 1 : stage === 'part2_speak' ? 2 : stage === 'part3' ? 3 : null;
    if (!boundPart || !currentQuestionId) {
      onShowToast('Recording is only available while a question is current.');
      return;
    }
    const boundQuestionId = currentQuestionId;
    const boundSessionId = sessionIdRef.current;
    const boundPresentedAt = questionPresentedAtRef.current;
    micStartingRef.current = true;
    const micGeneration = ++micGenerationRef.current;
    transcriptAccumulatorRef.current.seed(spokenTranscriptRef.current);
    recognitionGuardRef.current.reset();
    captureFailedRef.current = false;
    stopRecordingPromiseRef.current = null;
    stopSpeech();
    setIsExaminerSpeaking(false);
    setMicError(null);
    recordedChunksRef.current = [];
    // A new recording replaces the old evidence immediately: if this
    // capture fails or is too short, no stale blob may be submitted.
    recordedBlobRef.current = null;
    const activeCaptureStage = stage;

    if (audioUrl) {
      try {
        URL.revokeObjectURL(audioUrl);
      } catch {}
      setAudioUrl(null);
      setCapturedAudioBytes(0);
      setCapturedAudioStage(null);
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      micStartingRef.current = false;
      setIsRecording(false);
      setMicError(
        'Microphone recording is not supported in this browser. Typed text is unscored and cannot substitute for recorded speech.'
      );
      onShowToast('Microphone recording unavailable in this browser.');
      return;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia(micStreamConstraints());
      if (currentQuestionIdRef.current !== boundQuestionId) {
        // Question changed while mic permission was pending: this capture
        // would answer a different question than it is bound to. Reject.
        stream.getTracks().forEach((t) => t.stop());
        micStartingRef.current = false;
        onShowToast('Question changed before recording started — capture rejected, please retry.');
        return;
      }
      if (micGeneration !== micGenerationRef.current) {
        // Unmounted/stopped while permission was pending: release mic.
        stream.getTracks().forEach((t) => t.stop());
        micStartingRef.current = false;
        return;
      }
      mediaStreamRef.current = stream;
      acousticMonitorRef.current = startSpeakingAcousticMonitor(stream, {
        onLevel: (level) => setMicLevelRms(level)
      });
      const recorder = createSpeakingMediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      const chunks = recordedChunksRef.current;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onerror = () => {
        acousticMonitorRef.current?.stop();
        acousticMonitorRef.current = null;
        setMicLevelRms(0);
        captureFailedRef.current = true;
        setIsRecording(false);
        setMicError(
          'Audio recording was interrupted. Check your microphone and click Start Recording to retry.'
        );
        stream?.getTracks().forEach((t) => t.stop());
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;
      };

      recorder.onstop = () => {
        acousticMonitorRef.current?.stop();
        acousticMonitorRef.current = null;
        setMicLevelRms(0);
        const type = recorder.mimeType || chunks[0]?.type || '';
        const blob = new Blob(chunks, type ? { type } : undefined);
        const assessment = assessRecordedAudioBlob(
          captureFailedRef.current ? null : blob
        );
        if (assessment.usable) {
          recordedBlobRef.current = blob;
          const url = URL.createObjectURL(blob);
          setAudioUrl(url);
          setCapturedAudioBytes(blob.size);
          setCapturedAudioStage(activeCaptureStage);
        } else {
          recordedBlobRef.current = null;
          if (!captureFailedRef.current) {
            setMicError(
              `${assessment.message} Typed text is unscored and cannot substitute for recorded speech.`
            );
          }
        }
        stream?.getTracks().forEach((t) => t.stop());
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;
      };

      // Start Web Speech API live transcription only after mic access succeeds
      if (typeof window !== 'undefined') {
        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (SpeechRec) {
          try {
            const rec = new SpeechRec();
            rec.continuous = true;
            rec.interimResults = true;
            rec.lang = 'en-GB';
            rec.onresult = (event: any) => {
              // Accumulator survives Chrome restarts without wiping or
              // duplicating finals; strict exam stays en-GB.
              const { fullText } = transcriptAccumulatorRef.current.ingest(
                recognitionResultsFromEvent(event)
              );
              recognitionGuardRef.current.noteResult();
              if (fullText) setSpokenTranscript(fullText);
            };
            rec.onerror = (event: any) => {
              const info = mapSpeechRecognitionError(event?.error);
              if (info.message) setMicError(info.message);
              if (info.fatal) {
                recognitionGuardRef.current.markFatal();
                rec.onend = null;
              }
            };
            // Browsers end recognition on pauses: bounded restart with
            // backoff while this capture is still recording.
            rec.onend = () => {
              transcriptAccumulatorRef.current.commitSession();
              if (captureRef.current && mediaRecorderRef.current) {
                recognitionGuardRef.current.scheduleRestart(() => {
                  if (captureRef.current && mediaRecorderRef.current) {
                    try {
                      rec.start();
                    } catch {}
                  }
                });
              }
            };
            rec.start();
            recognitionRef.current = rec;
          } catch {}
        }
      }

      recorder.start(250);
      setIsRecording(true);
      captureRef.current = {
        turnKey,
        stage: activeCaptureStage,
        startedAt: Date.now(),
        transcriptStart: spokenTranscriptRef.current.length,
        questionId: boundQuestionId,
        part: boundPart,
        sessionId: boundSessionId,
        questionPresentedAt: boundPresentedAt,
      };
      if (activeCaptureStage === 'part2_speak' && !speakDeadlineRef.current) {
        // Long-turn wall clock starts at first capture, never resets.
        speakDeadlineRef.current =
          Date.now() + SPEAKING_PART_WALL_SEC.part2_speak * 1000;
        setSpeakSecondsLeft(SPEAKING_PART_WALL_SEC.part2_speak);
      }
    } catch (err: any) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      recognitionRef.current = null;
      mediaRecorderRef.current = null;
      stream?.getTracks().forEach((t) => t.stop());
      if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
      setIsRecording(false);
      const mapped = mapSpeakingMicError(err, {
        secureContext:
          typeof window !== 'undefined' ? window.isSecureContext : undefined
      });
      setMicError(
        `${mapped.message} Typed text is unscored and cannot substitute for recorded speech.`
      );
      soundManager.playBeep(340, 0.12);
      onShowToast('Microphone unavailable — check permissions and retry recording.');
    } finally {
      micStartingRef.current = false;
    }
  };

  // Typed/edited transcript text was never spoken: it invalidates the
  // recorded-audio evidence so it can never ride a recording to a band.
  // No typed-transcript edit path in strict exam: spokenTranscript state
  // is captured from speech recognition only and never rendered/editable
  // mid-exam (status box only). Scoring/audio-evidence flow unchanged.

  const stopRecordingRaw = (): Promise<Blob | null> => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    recognitionGuardRef.current.cancelPending();
    setIsRecording(false);
    setMicLevelRms(0);
    if (!recorder || recorder.state === 'inactive') {
      return Promise.resolve(recordedBlobRef.current);
    }
    if (stopRecordingPromiseRef.current) return stopRecordingPromiseRef.current;
    // Await onstop (600 ms fallback) so callers completing the interview
    // read the finalised blob, not a stale/null ref.
    stopRecordingPromiseRef.current = new Promise<Blob | null>((resolve) => {
      const origOnStop = recorder.onstop;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(recordedBlobRef.current);
      };
      const timer = window.setTimeout(() => {
        try {
          origOnStop?.call(recorder, new Event('stop'));
        } catch {}
        finish();
      }, 600);
      recorder.onstop = (ev: Event) => {
        window.clearTimeout(timer);
        try {
          origOnStop?.call(recorder, ev);
        } catch {}
        finish();
      };
      try {
        recorder.stop();
      } catch {
        window.clearTimeout(timer);
        finish();
      }
    });
    return stopRecordingPromiseRef.current;
  };

  // Stopping finalises and locks the turn: its own blob, transcript
  // slice and duration are stored together and cannot be re-recorded.
  // An accidental <2s stop with no usable audio may be retried.
  const handleStopRecording = async (): Promise<Blob | null> => {
    const capture = captureRef.current;
    captureRef.current = null;
    const blob = await stopRecordingRaw();
    if (capture) {
      const durationSec = Math.max(0, (Date.now() - capture.startedAt) / 1000);
      const transcript = spokenTranscriptRef.current
        .slice(capture.transcriptStart)
        .trim();
      const usable = Boolean(blob && blob.size > 0);
      const captureMeta: SpeakingCaptureMetadata = {
        questionId: capture.questionId,
        part: capture.part,
        turnKey: capture.turnKey,
        sessionId: capture.sessionId,
        capturedAt: capture.startedAt,
        blobBytes: blob?.size ?? 0,
        durationSec: Math.round(durationSec * 10) / 10,
      };
      const binding = validateCaptureQuestionBinding(captureMeta, {
        questionId: capture.questionId,
        part: capture.part,
        sessionId: sessionIdRef.current,
        questionPresentedAt: capture.questionPresentedAt,
      });
      if (!binding.ok && binding.reason !== 'no_audio') {
        // Mismatched/stale capture: never lock it as this question's answer.
        onShowToast(binding.message || 'Recording rejected: not bound to this question.');
        return null;
      }
      if (usable || durationSec >= 2) {
        lockedCaptureMetaRef.current = {
          ...lockedCaptureMetaRef.current,
          [capture.turnKey]: captureMeta,
        };
        const windowSec =
          capture.stage === 'part2_speak'
            ? SPEAKING_PART_WALL_SEC.part2_speak
            : capture.stage === 'part1'
              ? SPEAKING_PART_WALL_SEC.part1
              : SPEAKING_PART_WALL_SEC.part3;
        if (blob) lockedTurnBlobsRef.current[capture.turnKey] = blob;
        if (!lockedTurnsRef.current[capture.turnKey]) {
          lockedTurnsRef.current = {
            ...lockedTurnsRef.current,
            [capture.turnKey]: {
              turnKey: capture.turnKey,
              blobBytes: blob?.size ?? 0,
              transcript,
              durationSec: Math.round(durationSec * 10) / 10,
              captureWindowSec: windowSec,
            },
          };
          setLockedTurns(lockedTurnsRef.current);
        }
      }
    }
    return blob;
  };
  handleStopRecordingRef.current = handleStopRecording;

  const handleCompleteInterview = async () => {
    // Finish only at Part 3 end/expiry (result-stage retry excepted).
    if (
      stage !== 'result' &&
      !canFinishSpeakingInterview({
        stage,
        part3QuestionIdx,
        part3QuestionCount: part3Questions.length,
        part3Expired,
      })
    ) {
      onShowToast('Finish is available at the end of Part 3, as on test day.');
      return;
    }
    await handleStopRecording();
    setIsPrepTimerRunning(false);
    stopSpeech();
    setIsExaminerSpeaking(false);
    setStage('result');

    // Evidence comes only from locked turns: each turn's own blob,
    // transcript slice, duration and bound questionId. Typed notes never
    // count. Every part (1, 2 and 3) is assessed from its own recorded
    // turns; the overall band exists only when all three parts were
    // assessed from recorded audio (see speakingAggregation). A Part 2
    // result alone is a labelled partial/diagnostic, never an overall.
    interface TurnJob {
      part: SpeakingPartNumber;
      questionId: string;
      turnKey: string;
      question: string;
      transcript: string;
      words: number;
      durationSec: number;
    }
    const questionLists: Record<SpeakingPartNumber, string[]> = {
      1: part1Questions,
      2: [part2CueCard.title],
      3: part3Questions,
    };
    const jobs: TurnJob[] = [];
    let totalRecordedWords = 0;
    for (const part of [1, 2, 3] as SpeakingPartNumber[]) {
      const stageForPart = part === 1 ? 'part1' : part === 2 ? 'part2_speak' : 'part3';
      questionLists[part].forEach((question, idx) => {
        const turnKey = speakingTurnKey(stageForPart, idx);
        const questionId = speakingQuestionId(activeSet.id, part, idx);
        const turn = lockedTurnsRef.current[turnKey];
        if (!turn) return;
        const transcript = (turn.transcript || '').trim();
        const words = transcript ? transcript.split(/\s+/).filter(Boolean).length : 0;
        totalRecordedWords += words;
        if (words < 5) return;
        // Reject mismatched/stale/unbound captures before assessment.
        const binding = validateCaptureQuestionBinding(
          lockedCaptureMetaRef.current[turnKey],
          { questionId, part, sessionId: sessionIdRef.current }
        );
        if (!binding.ok) return;
        if (!validateSpeakingTurnEvidence(turn).matched) return;
        jobs.push({
          part,
          questionId,
          turnKey,
          question,
          transcript,
          words,
          durationSec: Math.max(1, Math.round(turn.durationSec || 0)),
        });
      });
    }

    if (jobs.length === 0) {
      setAggregation(
        aggregateSpeakingParts(
          ([1, 2, 3] as SpeakingPartNumber[]).map((part) =>
            buildSpeakingPartResult(
              part,
              [],
              questionLists[part].map((_, idx) => speakingQuestionId(activeSet.id, part, idx))
            )
          )
        )
      );
      setEvaluation(buildCDIELTSInsufficientEvaluation(totalRecordedWords));
      return;
    }

    setIsEvaluating(true);
    setBarnabyAnalyzing(true, 'Grading Speaking Parts 1, 2 and 3 against IELTS descriptors...');
    try {
      const token = getStoredSessionToken();
      const headers = buildCDIELTSAuthHeaders(token);
      const turnResults: SpeakingTurnResult[] = [];
      const turnEvaluations = new Map<string, CDIELTSSpeakingEvaluation>();
      let firstFailure: { status: number; message: string } | null = null;

      const assessJob = async (job: TurnJob): Promise<void> => {
        const audioEvidence = await audioBlobToEvidence(
          lockedTurnBlobsRef.current[job.turnKey] ?? null
        );
        const unavailable = (message: string, status: number) => {
          if (!firstFailure) firstFailure = { status, message };
          turnResults.push({
            part: job.part,
            questionId: job.questionId,
            status: 'unavailable',
            evidence: 'none',
            criteria: { fluency: null, lexical: null, grammar: null, pronunciation: null },
            band: null,
            wordCount: job.words,
          });
        };
        try {
          const res = await fetch('/api/evaluate-speaking-turn', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              part: job.part,
              questionId: job.questionId,
              question: job.question,
              cueCardBulletPoints: job.part === 2 ? part2CueCard.cues : undefined,
              transcript: job.transcript,
              durationSec: job.durationSec,
              wordsPerMinute: Math.round((job.words / job.durationSec) * 60),
              evidence: audioEvidence || undefined
            })
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            unavailable(
              errData?.error ||
                `AI Speaking evaluation is temporarily unavailable (HTTP ${res.status}). No fallback score was generated.`,
              res.status
            );
            return;
          }
          const data = await res.json();
          const resultObj = mapSpeakingTurnApiResponseToCDIELTS(data, job.words);
          turnEvaluations.set(job.questionId, resultObj);
          const fullyAssessed =
            resultObj.assessmentStatus === 'evaluated' &&
            Boolean(audioEvidence) &&
            resultObj.pronunciationBand !== null;
          turnResults.push({
            part: job.part,
            questionId: job.questionId,
            status: fullyAssessed
              ? 'assessed'
              : resultObj.assessmentStatus === 'partial_transcript_only'
                ? 'partial'
                : 'unavailable',
            evidence: fullyAssessed
              ? 'recorded_audio'
              : resultObj.assessmentStatus === 'partial_transcript_only'
                ? 'transcript_only'
                : 'none',
            criteria: {
              fluency: resultObj.fluencyBand,
              lexical: resultObj.lexicalBand,
              grammar: resultObj.grammarBand,
              pronunciation: resultObj.pronunciationBand,
            },
            band: fullyAssessed ? resultObj.overallBand : null,
            wordCount: job.words,
          });
        } catch {
          unavailable(
            'Unable to reach the AI Speaking evaluation service. Please check your connection and retry. No fallback band score was generated.',
            0
          );
        }
      };

      // Bounded concurrency: assess every recorded turn, 3 at a time.
      const queue = [...jobs];
      await Promise.all(
        Array.from({ length: Math.min(3, queue.length) }, async () => {
          while (queue.length > 0) {
            const job = queue.shift();
            if (job) await assessJob(job);
          }
        })
      );

      const partResults = ([1, 2, 3] as SpeakingPartNumber[]).map((part) =>
        buildSpeakingPartResult(
          part,
          turnResults,
          questionLists[part].map((_, idx) => speakingQuestionId(activeSet.id, part, idx))
        )
      );
      const aggregated = aggregateSpeakingParts(partResults);
      setAggregation(aggregated);

      // Detailed feedback shown is the Part 2 long turn when available,
      // otherwise the first assessed turn; it is labelled per-part in
      // the UI and never stands in for the overall band.
      const detailJob =
        jobs.find(
          (job) =>
            job.part === 2 &&
            turnEvaluations.get(job.questionId)?.assessmentStatus === 'evaluated'
        ) ||
        jobs.find(
          (job) => turnEvaluations.get(job.questionId)?.assessmentStatus === 'evaluated'
        ) ||
        jobs.find((job) => turnEvaluations.has(job.questionId));
      const detail = detailJob ? turnEvaluations.get(detailJob.questionId) : undefined;

      if (!detail) {
        const failure = firstFailure as { status: number; message: string } | null;
        setEvaluation(
          buildCDIELTSUnavailableEvaluation({
            wordCount: totalRecordedWords,
            message:
              failure?.message ||
              'AI Speaking evaluation unavailable — no score fabricated.',
            authRequired: failure?.status === 401,
            canRetry: failure?.status !== 401 && failure?.status !== 403
          })
        );
        onShowToast('AI Speaking evaluation unavailable — no score fabricated.');
        return;
      }
      setEvaluation({ ...detail, wordCount: totalRecordedWords });

      if (aggregated.assessedParts.length > 0) {
        const lowestSpeaking = detectLowestSpeakingCriterion({
          fc: aggregated.criteria.fluency,
          lr: aggregated.criteria.lexical,
          gra: aggregated.criteria.grammar,
          pr: aggregated.criteria.pronunciation
        });
        if (lowestSpeaking) {
          setTopWeakness(lowestSpeaking, 'speaking');
        }
      }

      // Persist / summary only for a complete Parts 1+2+3 aggregation.
      // A partial result is diagnostic only and is never saved as a
      // Speaking band.
      if (aggregated.status === 'complete' && aggregated.overallBand !== null) {
        firebaseSyncService
          .recordTestSubmission(
            'speaking',
            'cd-ielts-speaking',
            aggregated.overallBand,
            1,
            1,
            elapsedSessionSec,
            {
              assessmentStatus: 'evaluated',
              isPartialAssessment: false,
              pronunciationObservable: true
            }
          )
          .catch(() => {});
        soundManager.playSuccess();
      } else {
        soundManager.playSuccess();
        onShowToast(aggregated.label);
      }
    } finally {
      setIsEvaluating(false);
      setBarnabyAnalyzing(false);
    }
  };


  handleCompleteInterviewRef.current = () => void handleCompleteInterview();
  const theme = getCDIELTSThemeClasses(colorScheme);
  const fontSizeClass = getCDIELTSFontSizeClass(zoomLevel);
  const isStandard = colorScheme === 'standard';
  const stageSteps: Array<{ id: SpeakingStage; label: string }> = [
    { id: 'part1', label: 'Part 1 · Intro' },
    { id: 'part2_prep', label: 'Part 2 · Prep (1m)' },
    { id: 'part2_speak', label: 'Part 2 · Long Turn (2m)' },
    { id: 'part3', label: 'Part 3 · Discussion' },
    { id: 'result', label: 'Assessment' }
  ];
  const activeStepIdx = stageSteps.findIndex((s) => s.id === stage);

  const handleRequestExit = () => {
    const hasProgress =
      stage !== 'intro' &&
      stage !== 'result' &&
      (spokenTranscript.trim().length > 0 || candidateNotes.trim().length > 0 || isRecording);
    if (hasProgress) {
      setShowExitConfirmModal(true);
      return;
    }
    stopSpeech();
    handleStopRecording();
    onExit();
  };

  const handleConfirmExit = () => {
    setShowExitConfirmModal(false);
    stopSpeech();
    handleStopRecording();
    onExit();
  };

  const handleSwitchTopicSet = (idx: number) => {
    stopSpeech();
    handleStopRecording();
    clearStageAudio();
    setIsPrepTimerRunning(false);
    setSelectedTopicSetIdx(idx);
    setPart1QuestionIdx(0);
    setPart3QuestionIdx(0);
    setQuestionRepeatsUsed({});
    lockedTurnsRef.current = {};
    lockedTurnBlobsRef.current = {};
    lockedCaptureMetaRef.current = {};
    sessionIdRef.current = `spk-session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setAggregation(null);
    setLockedTurns({});
    speakDeadlineRef.current = null;
    prepDeadlineRef.current = null;
    partDeadlineRef.current = null;
    setPart3Expired(false);
    setPrepSecondsLeft(60);
    setSpeakSecondsLeft(120);
    setCandidateNotes('');
    setSpokenTranscript('');
    setElapsedSessionSec(0);
    setEvaluation(null);
    setStage('intro');
    setShowOptionsMenu(false);
    soundManager.playBeep(550, 0.04);
    onShowToast(`Loaded ${SPEAKING_TEST_SETS[idx]?.title}`);
  };

  const examinerDisplayName = examinerGender === 'female' ? 'Dr. Clara Sterling' : 'Prof. Arthur Pendelton';
  const headerTimerLabel =
    stage === 'part2_prep'
      ? `Prep ${formatClock(prepSecondsLeft)}`
      : stage === 'part2_speak'
      ? `Long Turn ${formatClock(speakSecondsLeft)}`
      : stage === 'part1' || stage === 'part3'
      ? `${stage === 'part1' ? 'Part 1' : 'Part 3'} ${formatClock(partSecondsLeft)}`
      : stage === 'intro'
      ? '11–14 min'
      : formatClock(elapsedSessionSec);

  const stageBannerText =
    stage === 'intro'
      ? 'Identity Check & Room Setup · Complete Parts 1, 2 & 3 (11–14 minutes)'
      : stage === 'part1'
      ? `Part 1 · Introduction and Interview (4–5 minutes) · Question ${part1QuestionIdx + 1} of ${part1Questions.length}`
      : stage === 'part2_prep'
      ? 'Part 2 · Individual Long Turn — Preparation (1 minute)'
      : stage === 'part2_speak'
      ? 'Part 2 · Individual Long Turn — Speaking (1–2 minutes)'
      : stage === 'part3'
      ? `Part 3 · Two-Way Discussion (4–5 minutes) · Question ${part3QuestionIdx + 1} of ${part3Questions.length}`
      : 'Speaking Assessment Summary';

  return (
    <div
      className={`h-dvh max-h-dvh w-full flex flex-col font-sans select-none overflow-hidden transition-colors duration-150 ${
        isStandard ? 'bg-[#EAEEF2] text-[#111827]' : theme.bg
      } ${fontSizeClass}`}
    >
      {/* ================= 1. TOP WORKSTATION HEADER (UNIFIED INSPERA EXAM INTERFACE) ================= */}
      <header
        className={`flex min-h-12 w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b px-2.5 py-1 shrink-0 z-20 sm:px-5 ${
          isStandard
            ? 'bg-white text-[#111827] border-[#CBD5E1]'
            : `${theme.headerBg} ${theme.border}`
        }`}
      >
        {/* Left: Exit + Candidate Identifier + CD-IELTS SPEAKING Tag */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleRequestExit}
            className={`min-h-11 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1 ${
              isStandard
                ? 'border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#334155]'
                : 'border-white/25 bg-white/10 hover:bg-white/20 text-current'
            }`}
            title="Exit Speaking Session"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>

          <div className="hidden min-w-0 truncate text-xs font-semibold min-[560px]:block sm:text-sm">
            <span>{candidateName}</span>
            <span className="hidden md:inline font-normal opacity-65 ml-2 tabular-nums">
              ID {candidateId}
            </span>
          </div>

          <span
            className={`hidden lg:inline-flex px-2 py-0.5 rounded border text-[10px] font-semibold tracking-wider uppercase whitespace-nowrap shrink-0 ${
              isStandard
                ? 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]'
                : 'border-current/30 opacity-90'
            }`}
          >
            CD-IELTS SPEAKING
          </span>
        </div>

        {/* Center: Clean Inspera Session / Stage Clock */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            data-testid="speaking-header-clock"
            className={`flex items-center gap-2 px-3 py-1 rounded border text-xs sm:text-sm font-semibold tabular-nums whitespace-nowrap ${
              stage === 'part2_speak' && speakSecondsLeft < 30
                ? 'bg-rose-50 text-rose-700 border-rose-400'
                : stage === 'part2_prep' && prepSecondsLeft <= 15
                ? 'bg-amber-50 text-amber-800 border-amber-400'
                : isStandard
                ? 'bg-[#F8FAFC] text-[#0F172A] border-[#CBD5E1]'
                : 'bg-black/30 text-current border-white/30'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0 opacity-75" />
            <span>{isTimeHidden ? '••:••' : headerTimerLabel}</span>
            <button
              type="button"
              onClick={() => setIsTimeHidden((v) => !v)}
              className="min-h-11 text-[11px] font-medium underline opacity-75 hover:opacity-100 cursor-pointer ml-1"
              aria-label={isTimeHidden ? 'Show timer' : 'Hide timer'}
            >
              {isTimeHidden ? 'Show' : 'Hide'}
            </button>
          </div>
        </div>

        {/* Right: Help + Options Dropdown + Finish Test */}
        <div className="flex items-center gap-2 shrink-0 relative">
          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            className={`min-h-11 hidden sm:inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
              isStandard
                ? 'border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#334155]'
                : 'border-white/25 hover:bg-white/10'
            }`}
            title="Speaking Test Instructions"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Help</span>
          </button>

          {/* Options Dropdown (Accessibility + Practice Resources tucked cleanly out of exam screen) */}
          <div className="relative" ref={optionsMenuRef}>
            <button
              type="button"
              onClick={() => setShowOptionsMenu((v) => !v)}
              className={`min-h-11 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                showOptionsMenu
                  ? 'bg-[#1E293B] text-white border-[#1E293B]'
                  : isStandard
                  ? 'border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#334155]'
                  : 'border-white/25 hover:bg-white/10'
              }`}
              aria-expanded={showOptionsMenu}
              title="Display & Exam Options"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Options</span>
            </button>

            {showOptionsMenu && (
              <div className="absolute right-0 mt-1.5 w-72 bg-white text-[#111827] border border-[#CBD5E1] rounded-lg shadow-xl p-3.5 space-y-3.5 z-50 text-xs font-sans">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                  <span className="font-bold text-xs text-[#0F172A]">Display &amp; Exam Options</span>
                  <button
                    type="button"
                    onClick={() => setShowOptionsMenu(false)}
                    className="min-h-11 p-0.5 hover:bg-slate-100 rounded cursor-pointer"
                    aria-label="Close options"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Text Size */}
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#475569]">Text Size</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['100%', '125%', '150%'] as CDIELTSZoomLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setZoomLevel(lvl)}
                        className={`min-h-11 py-1.5 rounded border text-xs font-medium cursor-pointer ${
                          zoomLevel === lvl
                            ? 'bg-[#0066CC] text-white border-[#0066CC]'
                            : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-slate-50'
                        }`}
                      >
                        {lvl === '100%' ? 'Standard' : lvl === '125%' ? 'Large' : 'XL'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Colour Contrast */}
                <div className="space-y-1.5">
                  <label className="block font-semibold text-[#475569]" htmlFor="speaking-contrast-select">
                    Colour Contrast
                  </label>
                  <select
                    id="speaking-contrast-select"
                    aria-label="Speaking Display Contrast"
                    value={colorScheme}
                    onChange={(e) => setColorScheme(e.target.value as CDIELTSColorScheme)}
                    className="min-h-11 w-full min-w-0 max-w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-white text-[#111827] text-base sm:text-xs outline-none cursor-pointer"
                  >
                    <option value="standard">Black on white (Standard)</option>
                    <option value="black-on-yellow">Black on yellow</option>
                    <option value="yellow-on-black">Yellow on black</option>
                    <option value="white-on-black">White on black</option>
                  </select>
                </div>

                {/* Examiner Voice Switcher */}
                <div className="space-y-1.5 pt-2 border-t border-[#E2E8F0]">
                  <div className="font-semibold text-[#475569]">Examiner Voice</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setExaminerGender('female');
                        setPreferredVoiceGender('female');
                        soundManager.playBeep(520, 0.03);
                      }}
                      className={`min-h-11 py-1.5 px-2 rounded border text-xs font-medium cursor-pointer ${
                        examinerGender === 'female'
                          ? 'bg-[#1E293B] text-white border-[#1E293B]'
                          : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-slate-50'
                      }`}
                    >
                      Dr. Clara Sterling
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExaminerGender('male');
                        setPreferredVoiceGender('male');
                        soundManager.playBeep(520, 0.03);
                      }}
                      className={`min-h-11 py-1.5 px-2 rounded border text-xs font-medium cursor-pointer ${
                        examinerGender === 'male'
                          ? 'bg-[#1E293B] text-white border-[#1E293B]'
                          : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-slate-50'
                      }`}
                    >
                      Prof. Arthur Pendelton
                    </button>
                  </div>
                </div>

                {/* Strict CD Exam Mock: no sample answers, live metrics,
                    or question-text toggle mid-exam. Those helps belong
                    to labelled untimed Practice. */}
                <div className="pt-2 border-t border-[#E2E8F0] space-y-2">
                  <div className="font-semibold text-[#475569]">Exam Options</div>
                  <p className="text-[11px] leading-relaxed text-[#475569]">
                    Part 1 &amp; 3 questions are spoken only, the examiner repeats a question at
                    most once, and no live transcript or metrics are shown — as on test day.
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {onOpenPracticeLabs && (stage === 'intro' || stage === 'result') && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowOptionsMenu(false);
                          stopSpeech();
                          handleStopRecording();
                          onOpenPracticeLabs();
                        }}
                        className="min-h-11 w-full px-3 py-1.5 rounded border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-left font-medium cursor-pointer"
                      >
                        Switch to Auxiliary Speakings
                      </button>
                    )}
                  </div>

                  {/* Speaking Topic Set: locked once the interview starts */}
                  <div className="pt-1 space-y-1">
                    <label className="block font-semibold text-[#475569]" htmlFor="speaking-topic-set-select">
                      Speaking Topic Set
                    </label>
                    {stage === 'intro' || stage === 'result' ? (
                      <select
                        id="speaking-topic-set-select"
                        value={selectedTopicSetIdx}
                        onChange={(e) => handleSwitchTopicSet(parseInt(e.target.value, 10))}
                        className="min-h-11 w-full min-w-0 max-w-full px-2.5 py-1.5 border border-[#CBD5E1] rounded bg-white text-[#111827] text-base sm:text-xs outline-none cursor-pointer"
                      >
                        {SPEAKING_TEST_SETS.map((s, idx) => (
                          <option key={s.id} value={idx}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-[11px] leading-relaxed text-[#475569]" data-testid="speaking-topic-set-locked">
                        {activeSet.title} — locked for this CD Exam Mock attempt. Exit and start a
                        new attempt to change set; abandoning records no strict attempt.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {canFinish && (
            <button
              type="button"
              data-testid="speaking-finish-btn"
              onClick={handleCompleteInterview}
              className="min-h-11 px-3.5 py-1 bg-[#1E293B] hover:bg-[#0F172A] text-white font-semibold text-xs rounded cursor-pointer transition whitespace-nowrap shrink-0"
            >
              Finish Test
            </button>
          )}
        </div>
      </header>

      {/* ================= 2. SUB-HEADER EXAM PART BANNER (PURE INSPERA STRIP) ================= */}
      <div
        data-testid="speaking-part-bar"
        className={`w-full px-3 sm:px-5 py-1.5 border-b shrink-0 font-sans text-xs ${
          isStandard
            ? 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]'
            : `${theme.cardBg} ${theme.border}`
        }`}
      >
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-2">
          <div className="font-medium truncate">{stageBannerText}</div>
          <span className="hidden sm:inline text-[11px] opacity-75 shrink-0">
            {isHiddenForExam ? `Examiner: ${examinerDisplayName}` : 'Post-Test Coaching: Barnaby'}
          </span>
        </div>
      </div>

      {/* ================= 3. MAIN WORKSPACE VIEWPORT ================= */}
      <main className="flex-1 w-full overflow-y-auto min-h-0">
        <div className="max-w-[1280px] w-full mx-auto p-4 sm:p-6">
          {/* ================= INTRO / WAITING ROOM STAGE ================= */}
          {stage === 'intro' && (
            <div
              className={`max-w-3xl mx-auto border shadow-2xs p-5 sm:p-7 space-y-5 font-sans ${
                isStandard
                  ? 'bg-white text-[#111827] border-[#CBD5E1]'
                  : `${theme.cardBg} ${theme.border}`
              }`}
            >
              <div className={`border-b pb-4 space-y-1.5 ${isStandard ? 'border-[#E2E8F0]' : theme.border}`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold uppercase tracking-wide opacity-70 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Video-Call Speaking Workstation</span>
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded border border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] lg:hidden">
                    CD-IELTS SPEAKING
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                  IELTS Speaking Interview (Parts 1, 2 &amp; 3)
                </h1>
                <p className="text-xs sm:text-sm opacity-80 leading-relaxed">
                  Complete all three parts of the timed Video-Call Speaking test with spoken examiner prompts, microphone capture, and rubric-aligned assessment.
                </p>
              </div>

              {/* 3-Part Structure Overview */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className={`p-3.5 border ${isStandard ? 'bg-[#F8FAFC] border-[#CBD5E1]' : `${theme.bg} ${theme.border}`}`}>
                  <div className="font-bold mb-0.5">Part 1 (4–5 minutes)</div>
                  <div className="opacity-75">Introduction and familiar topics</div>
                </div>
                <div className={`p-3.5 border ${isStandard ? 'bg-[#F8FAFC] border-[#CBD5E1]' : `${theme.bg} ${theme.border}`}`}>
                  <div className="font-bold mb-0.5">Part 2 (3–4 minutes)</div>
                  <div className="opacity-75">1-minute prep + 2-minute cue card</div>
                </div>
                <div className={`p-3.5 border ${isStandard ? 'bg-[#F8FAFC] border-[#CBD5E1]' : `${theme.bg} ${theme.border}`}`}>
                  <div className="font-bold mb-0.5">Part 3 (4–5 minutes)</div>
                  <div className="opacity-75">Two-way thematic discussion</div>
                </div>
              </div>

              {/* Examiner Persona Selector */}
              <div className={`p-4 border space-y-3 ${isStandard ? 'bg-[#F8FAFC] border-[#CBD5E1]' : `${theme.bg} ${theme.border}`}`}>
                <div className="text-xs font-bold uppercase tracking-wide opacity-80 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Select Your Speaking Examiner</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setExaminerGender('female');
                      setPreferredVoiceGender('female');
                      soundManager.playBeep(520, 0.04);
                      stopSpeech();
                      speakBritish('Good day. I am Doctor Clara Sterling, your IELTS Speaking examiner.', {
                        owner: 'examiner',
                        speakerId: 'speaker_05',
                        gender: 'female',
                        rate: 0.96,
                        onStart: () => setIsExaminerSpeaking(true),
                        onEnd: () => setIsExaminerSpeaking(false),
                        onError: () => setIsExaminerSpeaking(false)
                      });
                    }}
                    className={`p-3.5 rounded border text-left transition flex items-center gap-3 cursor-pointer ${
                      examinerGender === 'female'
                        ? isStandard
                          ? 'bg-[#1E293B] border-[#1E293B] text-white'
                          : theme.contrastBadge
                        : isStandard
                        ? 'bg-white border-[#CBD5E1] text-[#111827] hover:border-[#0066CC]'
                        : `${theme.cardBg} ${theme.border}`
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded flex items-center justify-center font-mono font-bold text-sm shrink-0 border ${
                        examinerGender === 'female'
                          ? 'bg-white text-[#1E293B] border-white'
                          : isStandard
                          ? 'bg-[#F1F5F9] text-[#1E293B] border-[#CBD5E1]'
                          : 'border-current/30'
                      }`}
                    >
                      CS
                    </div>
                    <div>
                      <div className="font-bold text-xs">Dr. Clara Sterling</div>
                      <div className="text-[11px] opacity-80">British Examiner (RP)</div>
                      <div className="text-[10px] opacity-70">Formal female assessor voice</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setExaminerGender('male');
                      setPreferredVoiceGender('male');
                      soundManager.playBeep(520, 0.04);
                      stopSpeech();
                      speakBritish('Good day. I am Professor Arthur Pendelton, your IELTS Speaking examiner.', {
                        owner: 'examiner',
                        speakerId: 'speaker_04',
                        gender: 'male',
                        rate: 0.96,
                        onStart: () => setIsExaminerSpeaking(true),
                        onEnd: () => setIsExaminerSpeaking(false),
                        onError: () => setIsExaminerSpeaking(false)
                      });
                    }}
                    className={`p-3.5 rounded border text-left transition flex items-center gap-3 cursor-pointer ${
                      examinerGender === 'male'
                        ? isStandard
                          ? 'bg-[#1E293B] border-[#1E293B] text-white'
                          : theme.contrastBadge
                        : isStandard
                        ? 'bg-white border-[#CBD5E1] text-[#111827] hover:border-[#0066CC]'
                        : `${theme.cardBg} ${theme.border}`
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded flex items-center justify-center font-mono font-bold text-sm shrink-0 border ${
                        examinerGender === 'male'
                          ? 'bg-white text-[#1E293B] border-white'
                          : isStandard
                          ? 'bg-[#F1F5F9] text-[#1E293B] border-[#CBD5E1]'
                          : 'border-current/30'
                      }`}
                    >
                      AP
                    </div>
                    <div>
                      <div className="font-bold text-xs">Prof. Arthur Pendelton</div>
                      <div className="text-[11px] opacity-80">Senior British Examiner (RP)</div>
                      <div className="text-[10px] opacity-70">Mature male assessor voice</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Practice Set Selection */}
              <div className={`p-4 border space-y-2 ${isStandard ? 'bg-[#F8FAFC] border-[#CBD5E1]' : `${theme.bg} ${theme.border}`}`}>
                <label className="block text-xs font-bold uppercase tracking-wide opacity-80" htmlFor="intro-speaking-set">
                  Practice Speaking Topic Set
                </label>
                <select
                  id="intro-speaking-set"
                  value={selectedTopicSetIdx}
                  onChange={(e) => handleSwitchTopicSet(parseInt(e.target.value, 10))}
                  className={`min-h-11 w-full min-w-0 max-w-full px-3 py-2 border rounded text-base sm:text-xs outline-none cursor-pointer ${
                    isStandard
                      ? 'bg-white text-[#111827] border-[#CBD5E1]'
                      : `${theme.inputBg} ${theme.border}`
                  }`}
                >
                  {SPEAKING_TEST_SETS.map((s, idx) => (
                    <option key={s.id} value={idx}>
                      {s.title} — {s.topicArea}
                    </option>
                  ))}
                </select>
              </div>

              {/* Honest Evidence & Pronunciation Notice */}
              <div
                className={`p-3.5 border text-xs leading-relaxed ${
                  isStandard
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : `${theme.bg} ${theme.border}`
                }`}
              >
                <div className="font-bold uppercase text-[11px] flex items-center gap-1.5 mb-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Honest Evidence &amp; Pronunciation Policy</span>
                </div>
                <p>
                  Transcript-only submissions evaluate Fluency &amp; Coherence, Lexical Resource, and Grammatical Range &amp; Accuracy. Acoustic Pronunciation requires verified audio evidence and remains marked <strong>Unassessed</strong> whenever only text transcripts are available.
                </p>
              </div>

              <div className="pt-1 flex items-center justify-between flex-wrap gap-3">
                <span className="text-xs opacity-70">
                  Strict CD Exam Mock: spoken-only Part 1 &amp; 3 questions, one examiner repeat per question, no live transcript.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setElapsedSessionSec(0);
                    setPart1QuestionIdx(0);
                    setPart3QuestionIdx(0);
                    setQuestionRepeatsUsed({});
                    lockedTurnsRef.current = {};
                    lockedTurnBlobsRef.current = {};
                    lockedCaptureMetaRef.current = {};
                    sessionIdRef.current = `spk-session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                    setAggregation(null);
                    setLockedTurns({});
                    setSpokenTranscript('');
                    speakDeadlineRef.current = null;
                    prepDeadlineRef.current = null;
                    setPart3Expired(false);
                    setStage('part1');
                    soundManager.playSuccess();
                    speakPrompt(part1Questions[0]);
                  }}
                  className={`min-h-11 px-6 py-2.5 rounded font-semibold text-xs sm:text-sm transition inline-flex items-center gap-2 cursor-pointer ${
                    isStandard
                      ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white'
                      : theme.accentBtn
                  }`}
                >
                  <span>Begin Speaking Interview</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* ================= PART 1: INTRODUCTION & INTERVIEW ================= */}
          {stage === 'part1' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left: Examiner Video-Call Frame */}
              <div
                className={`lg:col-span-5 border shadow-2xs p-4 space-y-3 ${
                  isStandard
                    ? 'bg-white border-[#CBD5E1] text-[#111827]'
                    : `${theme.cardBg} ${theme.border}`
                }`}
              >
                <div className="flex items-center justify-between text-xs pb-2 border-b border-current/10">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" />
                    <span>Examiner Video Feed</span>
                  </span>
                  <span className="text-[11px] opacity-70">{examinerDisplayName}</span>
                </div>

                <ExaminerHumanoidCanvas
                  gender={examinerGender}
                  isSpeaking={isExaminerSpeaking}
                  isListening={isRecording}
                  spokenText={activeSpokenPrompt || part1Questions[part1QuestionIdx]}
                  candidateVolumeRms={isRecording ? micLevelRms : 0}
                  activePartLabel="Part 1: Introduction"
                  studioTheme="slate"
                  compact={true}
                />

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] opacity-75">
                    {isExaminerSpeaking ? 'Examiner speaking...' : isRecording ? 'Examiner listening...' : 'Awaiting candidate response'}
                  </span>
                  <button
                    type="button"
                    data-testid="speaking-question-repeat-btn"
                    disabled={isExaminerSpeaking || isRecording || !canRepeatCurrentQuestion}
                    onClick={() => handleRepeatQuestion(part1Questions[part1QuestionIdx])}
                    className={`px-2.5 py-1 rounded border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      isStandard
                        ? 'bg-white border-[#CBD5E1] hover:bg-[#F1F5F9] text-[#1E293B]'
                        : `${theme.cardBg} ${theme.border}`
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{canRepeatCurrentQuestion ? 'Ask Examiner to Repeat (once)' : 'Question Already Repeated Once'}</span>
                  </button>
                </div>
              </div>

              {/* Right: Examiner Question Paper & Candidate Mic Console */}
              <div
                className={`lg:col-span-7 border shadow-2xs p-5 sm:p-6 space-y-5 ${
                  isStandard
                    ? 'bg-white border-[#CBD5E1] text-[#111827]'
                    : `${theme.cardBg} ${theme.border}`
                }`}
              >
                <div className={`border-b pb-3 flex items-center justify-between ${isStandard ? 'border-[#E2E8F0]' : theme.border}`}>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide opacity-65">
                      Part 1 · Question {part1QuestionIdx + 1} of {part1Questions.length}
                    </div>
                    <h2 className="text-base sm:text-lg font-bold mt-1 leading-snug">
                      {!shouldShowSpeakingQuestionText(1) && (
                        <span className="italic font-normal opacity-75">
                          Listen to the examiner’s question and answer aloud — spoken only, no
                          captions, as on test day.
                        </span>
                      )}
                    </h2>
                  </div>
                </div>

                {/* Microphone Controls & Transcript Capture */}
                <div className={`p-4 border space-y-3 ${isStandard ? 'bg-[#F8FAFC] border-[#CBD5E1]' : `${theme.bg} ${theme.border}`}`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-medium flex items-center gap-2">
                      {isRecording && <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />}
                      <span>
                        Microphone:{' '}
                        <strong>
                          {isRecording
                            ? 'Recording'
                            : micError
                            ? 'Device / Permission Issue'
                            : audioUrl && capturedAudioStage === 'part1'
                            ? `Captured (${Math.max(1, Math.round(capturedAudioBytes / 1024))} KB)`
                            : 'Ready'}
                        </strong>
                      </span>
                    </span>

                    {!isRecording ? (
                      <button
                        type="button"
                        data-testid="speaking-record-btn"
                        onClick={handleStartRecording}
                        disabled={currentTurnLocked}
                        className="min-h-11 px-4 py-1.5 rounded bg-rose-700 hover:bg-rose-800 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>{currentTurnLocked ? 'Answer Locked' : micError ? 'Retry Recording' : 'Start Recording'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="speaking-stop-btn"
                        onClick={handleStopRecording}
                        className={`min-h-11 px-4 py-1.5 rounded font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition ${
                          isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                        }`}
                      >
                        <span>Stop Recording</span>
                      </button>
                    )}
                  </div>

                  {micError && (
                    <div
                      role="alert"
                      data-testid="speaking-mic-error"
                      className="p-2.5 rounded border border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-start justify-between gap-2"
                    >
                      <span>{micError}</span>
                      <button
                        type="button"
                        onClick={() => setMicError(null)}
                        className="min-h-11 text-[11px] underline shrink-0 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {audioUrl && capturedAudioStage === 'part1' && (
                    <audio data-testid="speaking-part1-audio" src={audioUrl} controls className="w-full h-8" />
                  )}

                  <div className="space-y-1" data-testid="speaking-live-capture-status">
                    <div className="block text-[11px] font-semibold opacity-75">
                      Recording Status (No Live Transcript in CD Exam Mock · Typed Speech Disabled)
                    </div>
                    <p className="text-xs italic opacity-70">
                      {showLiveTranscript
                        ? spokenTranscript
                        : isRecording
                        ? 'Recording your spoken answer — no live transcript is shown in the exam, as on test day.'
                        : 'Your spoken answer is captured by microphone only.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= PART 2: CUE CARD PREPARATION (1 MINUTE) ================= */}
          {stage === 'part2_prep' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left: Examiner Video Feed + Prep Countdown */}
              <div
                className={`lg:col-span-5 border shadow-2xs p-4 space-y-3 ${
                  isStandard
                    ? 'bg-white border-[#CBD5E1] text-[#111827]'
                    : `${theme.cardBg} ${theme.border}`
                }`}
              >
                <div className="flex items-center justify-between text-xs pb-2 border-b border-current/10">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" />
                    <span>Examiner Video Feed</span>
                  </span>
                  <div
                    data-testid="speaking-prep-timer"
                    className={`flex items-center gap-1.5 font-semibold text-xs px-2.5 py-0.5 rounded border tabular-nums ${
                      prepSecondsLeft <= 15
                        ? 'text-rose-700 bg-rose-50 border-rose-300'
                        : isStandard
                        ? 'text-[#0F172A] bg-[#F8FAFC] border-[#CBD5E1]'
                        : `${theme.border} ${theme.bg}`
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatClock(prepSecondsLeft)}</span>
                  </div>
                </div>

                <ExaminerHumanoidCanvas
                  gender={examinerGender}
                  isSpeaking={isExaminerSpeaking}
                  isListening={false}
                  spokenText={activeSpokenPrompt || 'You have one minute to make notes on the topic shown on your screen.'}
                  activePartLabel="Part 2: 1-Min Preparation"
                  studioTheme="slate"
                  compact={true}
                />

                <div className="pt-1 flex items-center justify-between gap-2">
                  {!isPrepTimerRunning ? (
                    <button
                      type="button"
                      onClick={handleStartPrep}
                      className={`min-h-11 w-full py-2 px-4 rounded font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition ${
                        isStandard
                          ? 'bg-[#0066CC] hover:bg-[#0052A3] text-white'
                          : theme.accentBtn
                      }`}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Start 1-Minute Prep Timer</span>
                    </button>
                  ) : (
                    <div className="w-full text-center text-xs opacity-80 py-1.5 border border-current/15 bg-black/5 rounded">
                      Preparation clock running — note key points only.
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Candidate Task Card + Paper Note Sheet */}
              <div
                className={`lg:col-span-7 border shadow-2xs p-5 sm:p-6 space-y-5 ${
                  isStandard
                    ? 'bg-white border-[#CBD5E1] text-[#111827]'
                    : `${theme.cardBg} ${theme.border}`
                }`}
              >
                {/* Candidate Task Card */}
                <div
                  className={`p-5 border space-y-3 select-text ${
                    isStandard
                      ? 'bg-[#F8FAFC] border-[#94A3B8] text-[#0F172A]'
                      : `${theme.bg} ${theme.border}`
                  }`}
                >
                  <div className="text-xs font-bold uppercase tracking-wide opacity-70">
                    Candidate Task Card · Part 2
                  </div>
                  <h2 className="text-base sm:text-lg font-bold leading-snug">
                    {part2CueCard.title}
                  </h2>
                  <p className="text-xs sm:text-sm font-medium">You should say:</p>
                  <ul className="text-xs sm:text-sm space-y-1.5 list-disc pl-5 leading-relaxed">
                    {part2CueCard.cues.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                  <p className="text-xs opacity-80 pt-2 border-t border-current/15">
                    You will have to talk about the topic for one to two minutes. You have one minute to think about what you are going to say. You can make some notes to help you if you wish.
                  </p>
                </div>

                {/* Candidate Note Sheet */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 opacity-70" />
                    <span>Candidate Note Sheet (keywords &amp; bullet points — not scored)</span>
                  </label>
                  <textarea
                    value={candidateNotes}
                    onChange={(e) => setCandidateNotes(e.target.value)}
                    placeholder="Jot brief bullet points for each cue..."
                    rows={4}
                    className={`w-full p-3.5 border text-xs sm:text-sm leading-relaxed outline-none focus:border-[#0066CC] select-text ${
                      isStandard
                        ? 'bg-white text-[#111827] border-[#CBD5E1]'
                        : `${theme.inputBg} ${theme.border}`
                    }`}
                  />
                </div>
              </div>
            </div>
          )}

          {/* ================= PART 2: 2-MINUTE INDIVIDUAL LONG TURN ================= */}
          {stage === 'part2_speak' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left: Examiner Feed + Task Card Reference */}
              <div className="lg:col-span-5 space-y-4">
                <div
                  className={`border shadow-2xs p-4 space-y-3 ${
                    isStandard
                      ? 'bg-white border-[#CBD5E1] text-[#111827]'
                      : `${theme.cardBg} ${theme.border}`
                  }`}
                >
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-current/10">
                    <span className="font-semibold flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-600" />
                      <span>Examiner Video Feed</span>
                    </span>
                    <div
                      data-testid="speaking-longturn-timer"
                      className={`flex items-center gap-1.5 font-semibold text-xs px-2.5 py-0.5 rounded border tabular-nums ${
                        speakSecondsLeft < 30
                          ? 'text-rose-700 bg-rose-50 border-rose-300'
                          : isStandard
                          ? 'text-[#0F172A] bg-[#F8FAFC] border-[#CBD5E1]'
                          : `${theme.border} ${theme.bg}`
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>{formatClock(speakSecondsLeft)}</span>
                    </div>
                  </div>

                  <ExaminerHumanoidCanvas
                    gender={examinerGender}
                    isSpeaking={false}
                    isListening={isRecording}
                    candidateVolumeRms={isRecording ? micLevelRms : 0}
                    activePartLabel="Part 2: 2-Min Long Turn"
                    studioTheme="slate"
                    compact={true}
                  />
                </div>

                {/* Task Card kept visible on desk during monologue */}
                <div
                  className={`border shadow-2xs p-4 space-y-2 text-xs ${
                    isStandard
                      ? 'bg-white border-[#CBD5E1] text-[#111827]'
                      : `${theme.cardBg} ${theme.border}`
                  }`}
                >
                  <div className="font-bold uppercase tracking-wide opacity-65 text-[11px]">
                    Candidate Task Card
                  </div>
                  <div className="font-bold text-sm leading-snug">{part2CueCard.title}</div>
                  <ul className="list-disc pl-4 space-y-1 opacity-85">
                    {part2CueCard.cues.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Right: Long Turn Recording Console & Notes */}
              <div
                className={`lg:col-span-7 border shadow-2xs p-5 sm:p-6 space-y-4 ${
                  isStandard
                    ? 'bg-white border-[#CBD5E1] text-[#111827]'
                    : `${theme.cardBg} ${theme.border}`
                }`}
              >
                <div className={`border-b pb-3 flex items-center justify-between gap-2 ${isStandard ? 'border-[#E2E8F0]' : theme.border}`}>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide opacity-65">
                      Part 2 · Individual Long Turn
                    </div>
                    <h2 className="text-base sm:text-lg font-bold mt-0.5">
                      {isRecording ? 'Recording Live — Speak Continuously (1–2 minutes)' : 'Press Start Recording When Ready'}
                    </h2>
                  </div>
                </div>

                {candidateNotes.trim() && (
                  <div
                    className={`p-3.5 border text-xs space-y-1 ${
                      isStandard
                        ? 'bg-[#F8FAFC] border-[#CBD5E1] text-[#1E293B]'
                        : `${theme.bg} ${theme.border}`
                    }`}
                  >
                    <div className="font-bold uppercase text-[10px] opacity-70">Your Prep Notes</div>
                    <p className="whitespace-pre-wrap leading-relaxed">{candidateNotes}</p>
                  </div>
                )}

                <div className={`p-4 border space-y-3 ${isStandard ? 'bg-[#F8FAFC] border-[#CBD5E1]' : `${theme.bg} ${theme.border}`}`}>
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2.5 text-xs">
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center border ${
                          isRecording
                            ? 'bg-rose-50 text-rose-700 border-rose-300'
                            : isStandard
                            ? 'bg-white text-[#1E293B] border-[#CBD5E1]'
                            : 'border-current/30'
                        }`}
                      >
                        <Mic className={`w-4 h-4 ${isRecording ? 'animate-pulse' : ''}`} />
                      </span>
                      <div>
                        <div className="font-semibold">
                          {isRecording ? 'Microphone Active' : 'Microphone Standby'}
                        </div>
                        <div className="text-[11px] opacity-70">
                          Aim to speak for 1 minute 30 seconds to 2 minutes.
                        </div>
                      </div>
                    </div>

                    {!isRecording ? (
                      <button
                        type="button"
                        onClick={handleStartRecording}
                        disabled={currentTurnLocked}
                        className="min-h-11 px-5 py-2 rounded bg-rose-700 hover:bg-rose-800 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>{currentTurnLocked ? 'Answer Locked' : micError ? 'Retry Recording' : 'Start Recording'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStopRecording}
                        className={`min-h-11 px-5 py-2 rounded font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer transition ${
                          isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                        }`}
                      >
                        <span>Stop Recording</span>
                      </button>
                    )}
                  </div>

                  {micError && (
                    <div
                      role="alert"
                      data-testid="speaking-mic-error"
                      className="p-2.5 rounded border border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-start justify-between gap-2"
                    >
                      <span>{micError}</span>
                      <button
                        type="button"
                        onClick={() => setMicError(null)}
                        className="min-h-11 text-[11px] underline shrink-0 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {audioUrl && capturedAudioStage === 'part2_speak' && (
                    <audio data-testid="speaking-part2-audio" src={audioUrl} controls className="w-full h-8" />
                  )}
                </div>

                <div className="space-y-1" data-testid="speaking-live-capture-status">
                    <div className="block text-[11px] font-semibold opacity-75">
                      Recording Status (No Live Transcript in CD Exam Mock · Typed Speech Disabled)
                    </div>
                    <p className="text-xs italic opacity-70">
                      {showLiveTranscript
                        ? spokenTranscript
                        : isRecording
                        ? 'Recording your spoken answer — no live transcript is shown in the exam, as on test day.'
                        : 'Your spoken answer is captured by microphone only.'}
                    </p>
                  </div>
              </div>
            </div>
          )}

          {/* ================= PART 3: TWO-WAY THEMATIC DISCUSSION ================= */}
          {stage === 'part3' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left: Examiner Video-Call Frame */}
              <div
                className={`lg:col-span-5 border shadow-2xs p-4 space-y-3 ${
                  isStandard
                    ? 'bg-white border-[#CBD5E1] text-[#111827]'
                    : `${theme.cardBg} ${theme.border}`
                }`}
              >
                <div className="flex items-center justify-between text-xs pb-2 border-b border-current/10">
                  <span className="font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" />
                    <span>Examiner Video Feed</span>
                  </span>
                  <span className="text-[11px] opacity-70">{examinerDisplayName}</span>
                </div>

                <ExaminerHumanoidCanvas
                  gender={examinerGender}
                  isSpeaking={isExaminerSpeaking}
                  isListening={isRecording}
                  spokenText={activeSpokenPrompt || part3Questions[part3QuestionIdx]}
                  candidateVolumeRms={isRecording ? micLevelRms : 0}
                  activePartLabel="Part 3: Discussion"
                  studioTheme="slate"
                  compact={true}
                />

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] opacity-75">
                    {isExaminerSpeaking ? 'Examiner speaking...' : isRecording ? 'Examiner listening...' : 'Awaiting candidate response'}
                  </span>
                  <button
                    type="button"
                    data-testid="speaking-question-repeat-btn"
                    disabled={isExaminerSpeaking || isRecording || !canRepeatCurrentQuestion}
                    onClick={() => handleRepeatQuestion(part3Questions[part3QuestionIdx])}
                    className={`px-2.5 py-1 rounded border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      isStandard
                        ? 'bg-white border-[#CBD5E1] hover:bg-[#F1F5F9] text-[#1E293B]'
                        : `${theme.cardBg} ${theme.border}`
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{canRepeatCurrentQuestion ? 'Ask Examiner to Repeat (once)' : 'Question Already Repeated Once'}</span>
                  </button>
                </div>
              </div>

              {/* Right: Discussion Prompt & Recording Console */}
              <div
                className={`lg:col-span-7 border shadow-2xs p-5 sm:p-6 space-y-5 ${
                  isStandard
                    ? 'bg-white border-[#CBD5E1] text-[#111827]'
                    : `${theme.cardBg} ${theme.border}`
                }`}
              >
                <div className={`border-b pb-3 ${isStandard ? 'border-[#E2E8F0]' : theme.border}`}>
                  <div className="text-xs font-semibold uppercase tracking-wide opacity-65">
                    Part 3 · Discussion Question {part3QuestionIdx + 1} of {part3Questions.length}
                  </div>
                  <h2 className="text-base sm:text-lg font-bold mt-1 leading-snug">
                    {!shouldShowSpeakingQuestionText(3) && (
                      <span className="italic font-normal opacity-75">
                        Listen to the examiner’s discussion question and answer aloud — spoken
                        only, no captions, as on test day.
                      </span>
                    )}
                  </h2>
                </div>

                <div className={`p-4 border space-y-3 ${isStandard ? 'bg-[#F8FAFC] border-[#CBD5E1]' : `${theme.bg} ${theme.border}`}`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span data-testid="speaking-part3-mic-status" className="text-xs font-medium flex items-center gap-2">
                      {isRecording && <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />}
                      <span>
                        Microphone:{' '}
                        <strong>
                          {isRecording
                            ? 'Recording Live'
                            : micError
                            ? 'Permission / Device Issue'
                            : audioUrl && capturedAudioStage === 'part3'
                            ? `Audio Captured (${Math.max(1, Math.round(capturedAudioBytes / 1024))} KB)`
                            : 'Ready'}
                        </strong>
                      </span>
                    </span>

                    {!isRecording ? (
                      <button
                        type="button"
                        data-testid="speaking-part3-record-btn"
                        onClick={handleStartRecording}
                        disabled={currentTurnLocked}
                        className="min-h-11 px-4 py-1.5 rounded bg-rose-700 hover:bg-rose-800 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>{currentTurnLocked ? 'Answer Locked' : micError ? 'Retry Recording' : 'Start Recording'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="speaking-part3-stop-btn"
                        onClick={handleStopRecording}
                        className={`min-h-11 px-4 py-1.5 rounded font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition ${
                          isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                        }`}
                      >
                        <span>Stop Recording</span>
                      </button>
                    )}
                  </div>

                  {micError && (
                    <div
                      role="alert"
                      data-testid="speaking-mic-error"
                      className="p-2.5 rounded border border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-start justify-between gap-2"
                    >
                      <span>{micError}</span>
                      <button
                        type="button"
                        onClick={() => setMicError(null)}
                        className="min-h-11 text-[11px] underline shrink-0 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {audioUrl && capturedAudioStage === 'part3' && (
                    <audio data-testid="speaking-part3-audio" src={audioUrl} controls className="w-full h-8" />
                  )}

                  <div className="space-y-1" data-testid="speaking-live-capture-status">
                    <div className="block text-[11px] font-semibold opacity-75">
                      Recording Status (No Live Transcript in CD Exam Mock · Typed Speech Disabled)
                    </div>
                    <p className="text-xs italic opacity-70">
                      {showLiveTranscript
                        ? spokenTranscript
                        : isRecording
                        ? 'Recording your spoken answer — no live transcript is shown in the exam, as on test day.'
                        : 'Your spoken answer is captured by microphone only.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= RESULT STAGE: BARNABY POST-TEST HANDOFF & BAND SCORECARD ================= */}
          {stage === 'result' && (
            <div
              className={`max-w-3xl mx-auto border shadow-2xs p-6 sm:p-8 space-y-6 ${
                isStandard
                  ? 'bg-white border-[#CBD5E1] text-[#111827]'
                  : `${theme.cardBg} ${theme.border}`
              }`}
            >
                      {/* Per-part aggregation: overall only when Parts 1+2+3
                          were each assessed from recorded audio. */}
                      {aggregation && !isEvaluating && (
                        <div
                          data-testid="speaking-part-aggregation"
                          className={`p-4 rounded-xl border text-xs space-y-2 ${
                            isStandard
                              ? 'bg-[#F8FAFC] border-[#CBD5E1]'
                              : `${theme.bg} ${theme.border}`
                          }`}
                        >
                          <div className="font-bold uppercase tracking-wider">
                            {aggregation.status === 'complete'
                              ? `Overall Speaking Band ${aggregation.overallBand?.toFixed(1)}`
                              : 'Partial / Diagnostic — No Overall Speaking Band'}
                          </div>
                          <p className="leading-relaxed">{aggregation.label}</p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {aggregation.parts.map((partResult) => (
                              <div key={partResult.part} className="rounded-lg border border-current/10 p-2.5 space-y-1">
                                <div className="font-bold">Part {partResult.part}</div>
                                {partResult.status === 'assessed' &&
                                typeof partResult.partBand === 'number' ? (
                                  <div>
                                    Part band {partResult.partBand.toFixed(1)} · assessed from
                                    recorded audio ({partResult.assessedQuestionIds.length}{' '}
                                    answer{partResult.assessedQuestionIds.length === 1 ? '' : 's'})
                                    {partResult.unassessedQuestionIds.length > 0 &&
                                      ` · ${partResult.unassessedQuestionIds.length} unassessed`}
                                  </div>
                                ) : (
                                  <div className="font-semibold text-amber-700">
                                    Missing — not assessed from recorded audio
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                          {aggregation.status === 'partial' &&
                            typeof aggregation.diagnosticIndex === 'number' && (
                              <p>
                                Diagnostic index of assessed parts:{' '}
                                {aggregation.diagnosticIndex.toFixed(1)} — this is not an
                                overall Speaking band.
                              </p>
                            )}
                        </div>
                      )}

              {isEvaluating ? (
                <div className="py-10 text-center space-y-4">
                  <div className="w-14 h-14 rounded-2xl mx-auto bg-[#0F4C45]/10 flex items-center justify-center">
                    <Loader2 className="w-7 h-7 animate-spin text-[#134E41]" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#134E41]">
                      <span>Analysing Speaking Response</span>
                    </div>
                    <h3 className="text-lg font-bold">Evaluating Speaking Performance...</h3>
                    <p className="text-xs opacity-75 max-w-md mx-auto leading-relaxed">
                      The formal examiner session has ended. Reviewing your fluency, lexical resource, grammatical range, and delivery against BandSprint practice descriptors.
                    </p>
                  </div>
                </div>
              ) : evaluation &&
                (evaluation.assessmentStatus === 'evaluated' ||
                  evaluation.assessmentStatus === 'partial_transcript_only') ? (
                (() => {
                  const resolvedTarget = resolveTargetBand({
                    diagnostic: loadDiagnosticResult()?.targetBand,
                    profile: getCurrentUser()?.progress?.targetBand,
                    survey: loadOnboardingSurvey()?.targetBand
                  });
                  const targetBand = resolvedTarget.band;
                  const metTarget =
                    aggregation?.status === 'complete' &&
                    typeof aggregation.overallBand === 'number' &&
                    aggregation.overallBand >= targetBand;
                  return (
                    <>
                      {/* Barnaby Post-Test Handoff Banner (Formal Examiner Unmounted) */}
                      <div
                        data-testid="speaking-barnaby-handoff"
                        className={`p-5 rounded-2xl border ${
                          isStandard
                            ? 'bg-[#F4F7F6] border-[#134E41]/15 text-[#0E1F1E]'
                            : `${theme.bg} ${theme.border}`
                        }`}
                      >
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[#134E41]">
                              Barnaby Post-Test Coaching · {evaluation.wordCount} Words Analyzed
                            </span>
                            <span className="px-2.5 py-0.5 rounded-lg bg-[#F59E0B]/15 text-[#B45309] text-[11px] font-semibold tabular-nums">
                              {aggregation?.status === 'complete' &&
                              typeof aggregation.overallBand === 'number'
                                ? `Overall Speaking Band ${aggregation.overallBand.toFixed(1)} · Target ${targetBand.toFixed(1)}${resolvedTarget.isDefault ? ' (default — set yours in Profile)' : ''}`
                                : typeof aggregation?.diagnosticIndex === 'number'
                                ? `Partial diagnostic index ${aggregation.diagnosticIndex.toFixed(1)} (not an overall band)`
                                : 'Partial / diagnostic — no overall band'}
                            </span>
                          </div>
                          <h2 className="text-lg sm:text-xl font-bold tracking-tight">
                            {aggregation?.status === 'complete'
                              ? 'Speaking Assessment Complete (Parts 1, 2 and 3)'
                              : 'Partial Speaking Assessment — Diagnostic Only'}
                          </h2>
                          <p className="text-xs sm:text-sm leading-relaxed opacity-90">
                            {evaluation.barnabySummary || evaluation.examinerFeedback}
                          </p>
                        </div>
                      </div>

                      {evaluation.assessmentStatus === 'partial_transcript_only' && (
                        <div
                          className={`p-4 rounded-xl border text-xs space-y-1.5 ${
                            isStandard
                              ? 'bg-amber-50 border-amber-300 text-amber-950'
                              : `${theme.bg} ${theme.border}`
                          }`}
                        >
                          <div className="font-bold uppercase flex items-center gap-1.5">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>Incomplete Speaking Evidence — Pronunciation Unassessed</span>
                          </div>
                          <p className="leading-relaxed">
                            {evaluation.disclaimer ||
                              'Pronunciation cannot be scored from text transcripts alone. No complete 4-criterion Overall Speaking Band was awarded or persisted as a complete exam score.'}
                          </p>
                        </div>
                      )}

                      {/* 4-Criterion Score Cards. Complete: aggregated Parts 1-3
                          criteria. Partial: detailed turn only, labelled as such. */}
                      <div className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                        {aggregation?.status === 'complete'
                          ? 'Aggregated criterion bands (Parts 1, 2 and 3, recorded audio)'
                          : 'Detailed-turn criterion diagnostic (not an overall band)'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {[
                          {
                            title: 'Fluency and Coherence',
                            band:
                              aggregation?.status === 'complete'
                                ? aggregation.criteria.fluency
                                : evaluation.fluencyBand,
                            note: evaluation.criterionNotes?.fluency
                          },
                          {
                            title: 'Lexical Resource',
                            band:
                              aggregation?.status === 'complete'
                                ? aggregation.criteria.lexical
                                : evaluation.lexicalBand,
                            note: evaluation.criterionNotes?.lexical
                          },
                          {
                            title: 'Grammatical Range and Accuracy',
                            band:
                              aggregation?.status === 'complete'
                                ? aggregation.criteria.grammar
                                : evaluation.grammarBand,
                            note: evaluation.criterionNotes?.grammar
                          },
                          {
                            title: 'Pronunciation',
                            band:
                              aggregation?.status === 'complete'
                                ? aggregation.criteria.pronunciation
                                : evaluation.pronunciationBand,
                            note: evaluation.criterionNotes?.pronunciation
                          }
                        ].map((c) => (
                          <div
                            key={c.title}
                            className={`p-4 rounded-xl border space-y-2 ${
                              isStandard
                                ? 'bg-[#F8FAFC] border-[#CBD5E1]'
                                : `${theme.bg} ${theme.border}`
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] uppercase font-bold tracking-wider opacity-75">
                                {c.title}
                              </span>
                              {typeof c.band === 'number' ? (
                                <span className="text-base font-bold tabular-nums text-[#134E41]">
                                  Band {c.band.toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-xs font-bold text-amber-700">
                                  Unassessed
                                </span>
                              )}
                            </div>
                            {c.note && (
                              <p className="text-xs leading-relaxed opacity-85">{c.note}</p>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* 3 Concrete Band 8.5+ Topic-Specific Vocabulary & Idiom Upgrades */}
                      {Array.isArray(evaluation.topicVocabularyUpgrades) &&
                        evaluation.topicVocabularyUpgrades.length > 0 && (
                          <div
                            className={`p-5 rounded-2xl border space-y-3.5 ${
                              isStandard
                                ? 'bg-white border-[#134E41]/15'
                                : `${theme.bg} ${theme.border}`
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#134E41]/10 pb-2.5">
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#134E41]">
                                  Tailored to Your Spoken Topics
                                </span>
                                <h3 className="text-sm font-bold">
                                  Band 8.5+ Vocabulary &amp; Idiom Upgrades
                                </h3>
                              </div>
                              <span className="text-xs font-semibold tabular-nums opacity-70">
                                {evaluation.topicVocabularyUpgrades.length} upgrades
                              </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                              {evaluation.topicVocabularyUpgrades.slice(0, 3).map((item, idx) => (
                                <div
                                  key={`sp-upg-${idx}`}
                                  className={`p-3.5 rounded-xl border space-y-1.5 ${
                                    isStandard
                                      ? 'bg-[#F4F7F6] border-[#134E41]/12'
                                      : `${theme.cardBg} ${theme.border}`
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="text-xs font-bold text-[#134E41]">
                                      {item.phrase}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-[#F59E0B]/15 text-[#B45309] text-[10px] font-semibold shrink-0">
                                      {item.bandLevel}
                                    </span>
                                  </div>
                                  {item.topicContext && (
                                    <div className="text-[10px] font-semibold uppercase tracking-wide opacity-65">
                                      {item.topicContext}
                                    </div>
                                  )}
                                  <p className="text-[11px] leading-relaxed opacity-85">
                                    {item.meaning}
                                  </p>
                                  {item.exampleInContext && (
                                    <p className="text-[11px] italic leading-relaxed text-[#134E41] pt-1 border-t border-[#134E41]/10">
                                      &ldquo;{item.exampleInContext}&rdquo;
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                      {/* Speech-to-Text Transcript (may contain recognition errors), Exact Mark-Loss Moments & Sample Answer to Compare */}
                      {(() => {
                        const turnRecord = buildSpeakingAnswerRecord({
                          questionId: `cd_p2_${activeSet.id}`,
                          part: 2,
                          topic: activeSet.title,
                          questionText: part2CueCard.title,
                          transcript: spokenTranscript,
                          durationSec: Math.max(10, 120 - speakSecondsLeft)
                        });
                        const baseSession = evaluateSpeakingSession([turnRecord]);
                        const enriched = buildEnrichedSpeakingResults({
                          turns: [
                            {
                              record: turnRecord,
                              audioUrl,
                              audioBytes: capturedAudioBytes,
                              sampleAnswer: activeSet.practiceGuide.part2Model
                            }
                          ],
                          baseReport: baseSession,
                          aiOverride: {
                            fluencyBand: evaluation.fluencyBand,
                            lexicalBand: evaluation.lexicalBand,
                            grammarBand: evaluation.grammarBand,
                            pronunciationBand: evaluation.pronunciationBand,
                            criterionNotes: evaluation.criterionNotes
                          }
                        });
                        return (
                          <>
                          <p className="text-[11px] leading-relaxed opacity-80">
                            Local transcript metrics in the breakdown below are a{' '}
                            {LOCAL_HEURISTIC_ESTIMATE_LABEL.toLowerCase()}. Criterion bands
                            above come from recorded-audio assessment of each part.
                          </p>
                          <SpeakingResultsBreakdown
                            allowRetake={false}
                            title="Speech-to-Text Transcript (may contain recognition errors) & Sample Comparison"
                            subtitle={`Diagnostic breakdown across Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, and Pronunciation. Local metrics: ${LOCAL_HEURISTIC_ESTIMATE_LABEL}.`}
                            results={enriched}
                          />
                          </>
                        );
                      })()}

                      {/* Result Summary Strip (Preserving Strict Honesty Labels) */}
                      <div
                        className={`p-4 rounded-xl border text-xs space-y-2 ${
                          isStandard
                            ? 'bg-[#F8FAFC] border-[#CBD5E1]'
                            : `${theme.bg} ${theme.border}`
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1.5 uppercase">
                          <Sparkles className="w-4 h-4 text-[#134E41]" />
                          {aggregation ? (
                            <span>{aggregation.label}</span>
                          ) : (
                            <span>Overall Speaking Band: Unassessed</span>
                          )}
                        </div>
                        <p className="leading-relaxed">{evaluation.examinerFeedback}</p>
                      </div>
                    </>
                  );
                })()
              ) : evaluation && evaluation.assessmentStatus === 'unavailable' ? (
                <div className="text-center space-y-4 py-6">
                  <div
                    className={`w-12 h-12 rounded-xl mx-auto flex items-center justify-center ${
                      isStandard
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : theme.contrastBadge
                    }`}
                  >
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <h2 className="text-xl font-bold">
                    {evaluation.authRequired ? 'Sign In Required for AI Evaluation' : 'AI Speaking Evaluation Unavailable'}
                  </h2>
                  <p className="text-xs sm:text-sm max-w-md mx-auto leading-relaxed opacity-80">
                    {evaluation.examinerFeedback}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {evaluation.canRetry && (
                      <button
                        type="button"
                        onClick={handleCompleteInterview}
                        className={`min-h-11 px-5 py-2 rounded font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                          isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                        }`}
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>Retry AI Evaluation</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onShowToast('Answers are locked — one capture per question in the CD Exam Mock.')}
                      className={`min-h-11 px-5 py-2 rounded border font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                        isStandard ? 'border-[#CBD5E1] hover:bg-[#F1F5F9]' : theme.border
                      }`}
                    >
                      <span>Return to Part 2 Transcript</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-center space-y-4 py-6">
                  <div
                    className={`w-12 h-12 rounded-xl mx-auto flex items-center justify-center ${
                      isStandard
                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                        : theme.contrastBadge
                    }`}
                  >
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <h2 className="text-xl font-bold">Insufficient Spoken Response Recorded</h2>
                  <p className="text-xs sm:text-sm max-w-md mx-auto leading-relaxed opacity-80">
                    {evaluation?.examinerFeedback ||
                      'We do not assign a synthetic band score when fewer than 5 spoken words are recorded. Return to Part 2 to record your voice or enter your spoken transcript.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => onShowToast('Answers are locked — one capture per question in the CD Exam Mock.')}
                    className={`min-h-11 px-5 py-2 rounded font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                      isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                    }`}
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Retry Part 2 Recording</span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {aggregation?.status === 'complete' && typeof aggregation.overallBand === 'number' && (
                  <button
                    type="button"
                    onClick={() => setShowTRFModal(true)}
                    className="min-h-11 px-5 py-2 rounded bg-[#0066CC] hover:bg-[#0052A3] text-white font-semibold text-xs transition inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Award className="w-4 h-4" />
                    <span>Speaking Practice Summary</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onExit}
                  className={`min-h-11 px-6 py-2 rounded font-semibold text-xs transition cursor-pointer ${
                    isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                  }`}
                >
                  Return to Dashboard
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* ================= 4. AUTHENTIC INSPERA BOTTOM NAVIGATION BAR ================= */}
      {stage !== 'intro' && (
        <footer
          className={`w-full border-t px-2.5 sm:px-5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shrink-0 select-none z-10 font-sans ${
            isStandard
              ? 'bg-[#F8FAFC] text-[#111827] border-[#CBD5E1]'
              : `${theme.bg} ${theme.border}`
          }`}
        >
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
            {/* Left: 5-Step Speaking Stage Indicator */}
            <nav aria-label="Speaking interview progress" className="flex items-center gap-1.5 overflow-x-auto py-0.5 flex-1 min-w-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {stageSteps.map((step, idx) => {
                const isCurrent = step.id === stage;
                const isDone = activeStepIdx > idx;
                return (
                  <div
                    key={step.id}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-semibold whitespace-nowrap shrink-0 ${
                      isCurrent
                        ? isStandard
                          ? 'bg-[#1E293B] text-white border-[#1E293B]'
                          : theme.contrastBadge
                        : isDone
                        ? isStandard
                          ? 'bg-white text-[#1E293B] border-[#94A3B8]'
                          : `${theme.cardBg} ${theme.border} opacity-90`
                        : isStandard
                        ? 'bg-white text-[#64748B] border-[#CBD5E1]'
                        : `${theme.cardBg} ${theme.border} opacity-60`
                    }`}
                  >
                    <span className="tabular-nums">{idx + 1}.</span>
                    <span>{step.label}</span>
                    {isDone && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  </div>
                );
              })}
            </nav>

            {/* Right: Contextual Primary Exam Progression Button */}
            <div className="flex w-full flex-wrap items-center gap-2 shrink-0 sm:w-auto [&>button]:min-w-0 [&>button]:flex-1 sm:[&>button]:flex-none">
              {stage === 'part1' &&
                (part1QuestionIdx < part1Questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleStopRecording();
                      const next = part1QuestionIdx + 1;
                      setPart1QuestionIdx(next);
                      soundManager.playBeep(520, 0.03);
                      speakPrompt(part1Questions[next]);
                    }}
                    className={`min-h-11 px-4 py-1.5 rounded font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer ${
                      isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                    }`}
                  >
                    <span>Next Question</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleStopRecording();
                      clearStageAudio();
                      stopSpeech();
                      setIsExaminerSpeaking(false);
                      setPrepSecondsLeft(60);
                      setIsPrepTimerRunning(false);
                      setStage('part2_prep');
                      soundManager.playSuccess();
                    }}
                    className={`min-h-11 px-4 py-1.5 rounded font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer ${
                      isStandard ? 'bg-[#0066CC] hover:bg-[#0052A3] text-white' : theme.accentBtn
                    }`}
                  >
                    <span>Proceed to Part 2 (Cue Card)</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ))}

              {stage === 'part2_prep' && (
                <button
                  type="button"
                  onClick={() => {
                    stopSpeech();
                    setIsPrepTimerRunning(false);
                    setIsExaminerSpeaking(false);
                    clearStageAudio();
                    setSpeakSecondsLeft(120);
                    setStage('part2_speak');
                    soundManager.playBeep(520, 0.05);
                  }}
                  className={`min-h-11 px-4 py-1.5 rounded font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer ${
                    isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                  }`}
                >
                  <span>Begin 2-Minute Long Turn</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {stage === 'part2_speak' && (
                <button
                  type="button"
                  onClick={() => {
                    handleStopRecording();
                    clearStageAudio();
                    setStage('part3');
                    soundManager.playSuccess();
                    speakPrompt(part3Questions[0]);
                  }}
                  className={`min-h-11 px-4 py-1.5 rounded font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer ${
                    isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                  }`}
                >
                  <span>Proceed to Part 3 (Discussion)</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {stage === 'part3' &&
                (part3QuestionIdx < part3Questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleStopRecording();
                      const next = part3QuestionIdx + 1;
                      setPart3QuestionIdx(next);
                      soundManager.playBeep(520, 0.03);
                      speakPrompt(part3Questions[next]);
                    }}
                    className={`min-h-11 px-4 py-1.5 rounded font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer ${
                      isStandard ? 'bg-[#1E293B] hover:bg-[#0F172A] text-white' : theme.accentBtn
                    }`}
                  >
                    <span>Next Question</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCompleteInterview}
                    className={`min-h-11 px-4 py-1.5 rounded font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer ${
                      isStandard ? 'bg-[#0066CC] hover:bg-[#0052A3] text-white' : theme.accentBtn
                    }`}
                  >
                    <span>Complete Interview &amp; Evaluate</span>
                    <CheckCircle2 className="w-4 h-4" />
                  </button>
                ))}
            </div>
          </div>
        </footer>
      )}

      {/* ================= HELP & EXAM INSTRUCTIONS MODAL ================= */}
      {showHelpModal && (
        <div data-exam-dialog role="dialog" aria-modal="true" aria-label="Speaking exam help" tabIndex={-1} className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white text-[#111827] border border-[#CBD5E1] rounded-lg max-w-lg w-full p-6 space-y-4 shadow-2xl font-sans">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
              <h2 className="text-base font-bold text-[#0F172A]">
                IELTS Video-Call Speaking — Instructions
              </h2>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="min-h-11 p-1 hover:bg-slate-100 rounded cursor-pointer"
                aria-label="Close help"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs leading-relaxed space-y-2.5 text-[#334155]">
              <p>
                <strong>Part 1 (4–5 minutes):</strong> Answer familiar introductory questions about yourself, home, work, or daily life. Aim for 2–4 natural sentences per answer.
              </p>
              <p>
                <strong>Part 2 (3–4 minutes):</strong> You receive a Candidate Task Card and 1 minute to write brief keywords on your note sheet, followed by a 1–2 minute continuous long turn.
              </p>
              <p>
                <strong>Part 3 (4–5 minutes):</strong> Two-way abstract discussion linked to your Part 2 topic. Develop ideas with reasons, comparisons, and examples.
              </p>
              <p>
                <strong>Strict CD Exam Mock:</strong> Part 1 &amp; 3 questions are spoken only (the examiner repeats a question at most once), no live transcript or metrics are shown, and sample answers belong to labelled untimed Practice — as on test day.
              </p>
            </div>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="min-h-11 px-4 py-1.5 bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs font-semibold rounded cursor-pointer"
              >
                Close Instructions
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exit Session Confirmation Dialog */}
      {showExitConfirmModal && (
        <div data-exam-dialog role="dialog" aria-modal="true" aria-label="Leave speaking exam confirmation" tabIndex={-1} className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center overflow-y-auto overscroll-contain p-3 sm:p-4">
          <div className="max-w-md w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain my-auto p-5 sm:p-6 rounded-lg border border-[#CBD5E1] bg-white text-[#111827] space-y-4 shadow-2xl font-sans">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
              <div className="flex items-center gap-2 font-bold text-sm">
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                <span>Leave Speaking Interview?</span>
              </div>
              <button
                type="button"
                onClick={() => setShowExitConfirmModal(false)}
                className="min-h-11 p-1 hover:bg-slate-100 rounded cursor-pointer"
                aria-label="Close confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#475569]">
              Your active spoken transcript and Part 2 scratchpad notes have not been submitted for evaluation yet. Leaving now will discard this session.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowExitConfirmModal(false)}
                className="min-h-11 px-4 py-1.5 rounded border border-[#CBD5E1] bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
              >
                Stay in Interview
              </button>
              <button
                type="button"
                onClick={handleConfirmExit}
                className="min-h-11 px-4 py-1.5 rounded bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
              >
                Exit Room
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Practice Speaking Summary Modal — ONLY for complete 4-criterion Speaking evaluations */}
      {evaluation && aggregation?.status === 'complete' && typeof aggregation.overallBand === 'number' && (
        <SprintTRFModal
          isOpen={showTRFModal}
          onClose={() => setShowTRFModal(false)}
          data={{
            candidateName,
            testTitle: 'IELTS Academic Speaking Practice Simulation',
            examType: 'speaking_only',
            isFullMock: false,
            completedSkills: {
              listening: false,
              reading: false,
              writing: false,
              speaking: true
            },
            listeningBand: null,
            readingBand: null,
            writingBand: null,
            speakingBand: aggregation?.overallBand ?? null,
            overallBand: null,
            testType: 'Academic'
          }}
        />
      )}
    </div>
  );
};
