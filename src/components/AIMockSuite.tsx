import React, { useState, useEffect, useRef } from 'react';
import { Timer, Award, CheckCircle2, AlertTriangle, Sparkles, RefreshCw, Flame, BookOpen, Layers, Save, Volume2, VolumeX, Copy, Check, Headphones, Download, Loader2 } from 'lucide-react';
import { exportScorecardPdf } from '../utils/pdfExport';
import { ExamEvaluation } from '../types';
import { soundManager } from '../utils/audioEffects';
import { addMistake } from '../utils/vaultStorage';
import { speakBritish, stopSpeech } from '../utils/britishVoice';
import { checkWritingWordThreshold } from '../services/WritingEvaluationService';
import { checkSpeakingInputGate } from '../services/SpeakingEvaluationService';
import { getStoredSessionToken } from '../services/authService';
import {
  formatNullableBand,
  validateClientWritingEvaluation
} from '../utils/scoringIntegrity';
import {
  Task1VisualPromptStudio,
  RENEWABLE_CHART_DATA,
  COMMUTE_TABLE_DATA,
  TASK1_VISUAL_PROMPTS
} from './writing/Task1VisualPromptStudio';
import {
  ACTIVE_LAB_DRAFTS_SAVED_EVENT,
  loadActiveLabDrafts
} from '../services/adaptivePreferencesStore';
import {
  AIMOCK_DEFAULT_TASK1_PROMPT,
  AIMOCK_DEFAULT_TASK2_PROMPT,
  ResolvedWritingDraftResult,
  resolveWritingTaskDraft,
  syncWritingTaskToBothStores
} from '../utils/writingDraftPromptResolver';
import { withBarnabyThinking } from '../utils/barnabyStateEngine';
import {
  normalizeLineByLineCorrections,
  serializeTask1VisualData,
  verifyModelAnswerMatchesTask
} from '../utils/writingFeedbackIntegrity';

function buildTask1StudioVisualPayload(promptId: string) {
  if (promptId === 'renewable_chart') {
    return {
      chartTitle: 'Renewable Electricity Share Across 4 Nations (2000–2024)',
      unit: '%',
      categories: RENEWABLE_CHART_DATA.map((d) => d.year),
      series: [
        { name: 'Norway', values: RENEWABLE_CHART_DATA.map((d) => d.Norway) },
        { name: 'Germany', values: RENEWABLE_CHART_DATA.map((d) => d.Germany) },
        { name: 'UK', values: RENEWABLE_CHART_DATA.map((d) => d.UK) },
        { name: 'Japan', values: RENEWABLE_CHART_DATA.map((d) => d.Japan) }
      ]
    };
  }
  if (promptId === 'commute_table') {
    return {
      chartTitle: 'Urban Commuter Mode Share & Average Travel Time (4 Global Cities)',
      tableSummary: COMMUTE_TABLE_DATA.map((row) => ({
        city: row.city,
        railPct: `${row.railPct}%`,
        busPct: `${row.busPct}%`,
        carPct: `${row.carPct}%`,
        cycleWalkPct: `${row.cycleWalkPct}%`,
        avgTravelTime: `${row.avgMins} min`
      }))
    };
  }
  if (promptId === 'waterfront_map') {
    return {
      chartTitle: 'Harbourford Waterfront Redevelopment (1995 vs. 2025)',
      mapFeatures: [
        { year: '1995', feature: 'Freight Railway Line across northern boundary' },
        { year: '1995', feature: 'Shipping Warehouse in north-west; Industrial Factory in north-east' },
        { year: '1995', feature: 'Coastal Highway with heavy traffic and Cargo Dock on southern bay' },
        { year: '2025', feature: 'Cultural Museum (converted warehouse), Public Park, and Eco-Apartments' },
        { year: '2025', feature: 'Pedestrian Promenade & Cycle Path replacing Coastal Highway; Marina & Ferry Pier replacing Cargo Dock' }
      ]
    };
  }
  if (promptId === 'geothermal_process') {
    return {
      processTitle: 'How a Geothermal Power Plant Generates Electricity',
      processSteps: [
        { step: '1', label: 'Cold Water Tank', detail: 'Surface intake holding tank' },
        { step: '2', label: 'Injection Well', detail: 'Cold water pumped 4.5 km underground' },
        { step: '3', label: 'Geothermal Zone', detail: 'Heated through fractured hot rocks' },
        { step: '4', label: 'Production Well', detail: 'Superheated water rises back to surface' },
        { step: '5', label: 'Condenser', detail: 'Converted into high-pressure steam' },
        { step: '6', label: 'Turbine & Generator', detail: 'Drives generator and transmits electricity to national power grid' }
      ]
    };
  }
  const matched = TASK1_VISUAL_PROMPTS.find((p) => p.id === promptId);
  return matched ? { chartTitle: matched.title, visualSummary: matched.instruction } : undefined;
}

/**
 * Pure parser for /api/evaluate-writing responses used by AIMockSuite.
 * Strictly enforces the Phase 3B.1/3B.4 nullable Writing contract and NEVER fabricates fallback scores.
 */
export function parseAIMockWritingResponse(params: {
  httpOk: boolean;
  httpStatus: number;
  data: any;
  testType: 'task1' | 'task2' | 'speaking';
  taskPrompt?: string;
  essayText?: string;
  visualDataSummary?: string;
}): ExamEvaluation {
  const { httpOk, httpStatus, data, testType } = params;

  if (httpStatus === 401) {
    return {
      isValidAttempt: false,
      assessmentStatus: 'unavailable',
      overallBand: null,
      proficiencyTitle: 'Sign In Required for AI Evaluation',
      trScore: null,
      trComment: '',
      ccScore: null,
      ccComment: '',
      lrScore: null,
      lrComment: '',
      graScore: null,
      graComment: '',
      strengths: [],
      weaknesses: [],
      vocabUpgrades: [],
      grammaticalErrors: [],
      betterAnswerBand8: '',
      verdict: 'Please sign in to run a live AI Writing evaluation. No fallback band score was generated.',
      error: data?.error || 'Authentication required to evaluate writing. Please sign in.',
      canRetry: true
    };
  }

  if (!httpOk) {
    if (data?.assessmentStatus === 'insufficient_evidence') {
      return {
        isValidAttempt: false,
        assessmentStatus: 'insufficient_evidence',
        overallBand: null,
        proficiencyTitle: data?.proficiencyTitle || 'Submission Too Short or Unassessable',
        trScore: null,
        trComment: data?.trComment || data?.error || 'Insufficient writing evidence for IELTS evaluation.',
        ccScore: null,
        ccComment: data?.ccComment || '',
        lrScore: null,
        lrComment: '',
        graScore: null,
        graComment: '',
        strengths: [],
        weaknesses: Array.isArray(data?.weaknesses) ? data.weaknesses : [],
        vocabUpgrades: [],
        grammaticalErrors: [],
        betterAnswerBand8: '',
        verdict: data?.verdict || data?.error || 'Not assessed due to insufficient evidence.',
        error: data?.error,
        canRetry: false
      };
    }

    return {
      isValidAttempt: false,
      assessmentStatus: 'unavailable',
      overallBand: null,
      proficiencyTitle: 'AI Evaluation Temporarily Unavailable',
      trScore: null,
      trComment: '',
      ccScore: null,
      ccComment: '',
      lrScore: null,
      lrComment: '',
      graScore: null,
      graComment: '',
      strengths: [],
      weaknesses: [],
      vocabUpgrades: [],
      grammaticalErrors: [],
      betterAnswerBand8: '',
      verdict:
        data?.error ||
        `AI evaluation service responded with HTTP ${httpStatus}. No fallback IELTS band score was fabricated.`,
      error: data?.error || `AI evaluation service unavailable (HTTP ${httpStatus}).`,
      canRetry: true
    };
  }

  // Speaking transcript in AIMockSuite cannot receive an acoustic IELTS Writing/Speaking score via /api/evaluate-writing
  if (testType === 'speaking') {
    return {
      isValidAttempt: false,
      assessmentStatus: 'unavailable',
      overallBand: null,
      proficiencyTitle: 'Speaking Transcript Requires Speaking Practice',
      trScore: null,
      trComment: '',
      ccScore: null,
      ccComment: '',
      lrScore: null,
      lrComment: '',
      graScore: null,
      graComment: '',
      strengths: [],
      weaknesses: [],
      vocabUpgrades: [],
      grammaticalErrors: [],
      betterAnswerBand8: '',
      verdict:
        'Speaking transcripts cannot be scored through the Writing evaluator. Use the Speaking for dedicated Speaking diagnostics.',
      error: 'Use Speaking for Speaking assessments.',
      canRetry: false
    };
  }

  const validated = validateClientWritingEvaluation(data);
  if (!validated.valid || validated.overallBand === null) {
    const isInsufficient = validated.assessmentStatus === 'insufficient_evidence';
    return {
      isValidAttempt: false,
      assessmentStatus: isInsufficient ? 'insufficient_evidence' : 'unavailable',
      overallBand: null,
      proficiencyTitle: isInsufficient
        ? data?.proficiencyTitle || 'Submission Too Short or Unassessable'
        : 'AI Evaluation Could Not Be Verified',
      trScore: null,
      trComment: isInsufficient ? data?.trComment || validated.reason || '' : '',
      ccScore: null,
      ccComment: isInsufficient ? data?.ccComment || '' : '',
      lrScore: null,
      lrComment: '',
      graScore: null,
      graComment: '',
      strengths: [],
      weaknesses: Array.isArray(data?.weaknesses) ? data.weaknesses : [],
      vocabUpgrades: [],
      grammaticalErrors: [],
      betterAnswerBand8: '',
      verdict: validated.reason || data?.error || 'Writing evaluation unavailable. No fallback score was generated.',
      error: validated.reason || data?.error,
      canRetry: !isInsufficient
    };
  }

  const lineByLineCorrections = normalizeLineByLineCorrections({
    lineByLineCorrections: data?.lineByLineCorrections,
    sentenceUpgrades: data?.sentenceUpgrades,
    grammaticalErrors: data?.grammaticalErrors,
    vocabUpgrades: data?.vocabUpgrades,
    essayText: params.essayText,
    taskType: testType
  });

  const verifiedModelAnswerBand9 = verifyModelAnswerMatchesTask({
    modelAnswer: data?.modelAnswerBand9 || data?.betterAnswerBand8 || '',
    taskPrompt: params.taskPrompt,
    taskType: testType,
    visualDataSummary: params.visualDataSummary
  });

  return {
    isValidAttempt: true,
    assessmentStatus: 'evaluated',
    overallBand: validated.overallBand,
    proficiencyTitle:
      typeof data?.proficiencyTitle === 'string' && data.proficiencyTitle.trim()
        ? data.proficiencyTitle
        : validated.overallBand >= 8.0
        ? 'Very Good User'
        : validated.overallBand >= 7.0
        ? 'Good User'
        : validated.overallBand >= 6.0
        ? 'Competent User'
        : 'Developing User',
    trScore: validated.criteria.ta,
    trComment: typeof data?.trComment === 'string' ? data.trComment : '',
    ccScore: validated.criteria.cc,
    ccComment: typeof data?.ccComment === 'string' ? data.ccComment : '',
    lrScore: validated.criteria.lr,
    lrComment: typeof data?.lrComment === 'string' ? data.lrComment : '',
    graScore: validated.criteria.gra,
    graComment: typeof data?.graComment === 'string' ? data.graComment : '',
    strengths: Array.isArray(data?.strengths) ? data.strengths : [],
    weaknesses: Array.isArray(data?.weaknesses) ? data.weaknesses : [],
    vocabUpgrades: Array.isArray(data?.vocabUpgrades) ? data.vocabUpgrades : [],
    grammaticalErrors: Array.isArray(data?.grammaticalErrors) ? data.grammaticalErrors : [],
    lineByLineCorrections,
    modelAnswerBand9: verifiedModelAnswerBand9,
    betterAnswerBand8: verifiedModelAnswerBand9 || '',
    verdict:
      typeof data?.verdict === 'string' && data.verdict.trim()
        ? data.verdict
        : `AI diagnostic writing assessment complete: Band ${validated.overallBand.toFixed(1)}.`,
    disclaimer:
      data?.disclaimer ||
      'AI diagnostic estimate aligned with IELTS descriptors. Not an official IELTS test result.'
  };
}

interface ExternalPromptSelection {
  prompt: string;
  taskNumber: 1 | 2;
  promptId: string;
  nonce: number;
}

interface AIMockSuiteProps {
  initialPrompt?: string;
  initialText?: string;
  externalPromptSelection?: ExternalPromptSelection | null;
  userApiKey?: string;
  onShowToast: (msg: string) => void;
  // Reports the editor's actual prompt so surrounding pickers never
  // highlight a different prompt than the one above the editor (Phase B5).
  onPromptChange?: (info: {
    promptId: string;
    promptText: string;
    taskNumber: 1 | 2;
  }) => void;
}

export const AIMockSuite: React.FC<AIMockSuiteProps> = ({
  initialPrompt,
  initialText = '',
  externalPromptSelection = null,
  onShowToast,
  onPromptChange
}) => {
  const [testType, setTestType] = useState<'task2' | 'task1' | 'speaking'>('task2');
  const initialTask2Resolved = useRef<ResolvedWritingDraftResult>(
    resolveWritingTaskDraft({
      taskType: 2,
      initialText,
      initialPrompt
    })
  );
  const [selectedTask1PromptId, setSelectedTask1PromptId] = useState<string>(() => {
    const persisted = loadActiveLabDrafts().writingTask1PromptId;
    return persisted || 'renewable_chart';
  });
  const [prompt, setPrompt] = useState<string>(() => {
    if (initialPrompt) return initialPrompt;
    return initialTask2Resolved.current.promptText;
  });
  const [activePromptId, setActivePromptId] = useState<string>(() => initialTask2Resolved.current.promptId);
  const [promptResolution, setPromptResolution] = useState<ResolvedWritingDraftResult | null>(
    () => (initialTask2Resolved.current.status !== 'clean_default' ? initialTask2Resolved.current : null)
  );
  const [essayText, setEssayText] = useState(() => {
    if (initialText) return initialText;
    return initialTask2Resolved.current.draftText || '';
  });
  const hasUserEditedRef = useRef<boolean>(false);
  const promptRef = useRef<string>('');
  useEffect(() => {
    promptRef.current = prompt;
    if (testType !== 'speaking') {
      onPromptChange?.({
        promptId: testType === 'task1' ? selectedTask1PromptId : activePromptId,
        promptText: prompt,
        taskNumber: testType === 'task1' ? 1 : 2
      });
    }
  }, [prompt, activePromptId, selectedTask1PromptId, testType, onPromptChange]);
  const [timeLeft, setTimeLeft] = useState(40 * 60); // 40 mins
  const [timerActive, setTimerActive] = useState(false);
  const [activeTab, setActiveTab] = useState<'editor' | 'heatmap' | 'evaluation'>('editor');
  const [isEvaluating, setIsEvaluating] = useState(false);
  // Keep attempt submission state strictly separate from verified AI evaluation completion state
  const [hasSubmittedAttempt, setHasSubmittedAttempt] = useState(false);
  const [evaluation, setEvaluation] = useState<ExamEvaluation | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const isWritingEvaluationComplete =
    evaluation?.assessmentStatus === 'evaluated' &&
    evaluation.isValidAttempt !== false &&
    typeof evaluation.overallBand === 'number' &&
    Number.isFinite(evaluation.overallBand);

  const handleDownloadScorecardPdf = async () => {
    if (!evaluation || !isWritingEvaluationComplete || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const taskLabel = testType === 'task1' ? 'Academic Writing Task 1' : 'Academic Writing Task 2';
      await exportScorecardPdf({
        fileName: `BandSprint-Writing-${testType.toUpperCase()}-Scorecard.pdf`,
        reportTitle: 'IELTS WRITING PRACTICE SCORECARD',
        subtitle: `${taskLabel} · AI Diagnostic Assessment`,
        generatedDate: new Date().toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        }),
        candidateName: 'Candidate',
        examMode: taskLabel,
        overallBand: evaluation.overallBand,
        cefrLabel: evaluation.proficiencyTitle,
        summaryText: evaluation.verdict,
        skills: [
          {
            label: 'Writing',
            band: evaluation.overallBand,
            note: taskLabel
          }
        ],
        criteriaTitle: 'Official IELTS Writing Assessment Criteria',
        criteria: [
          {
            code: testType === 'task1' ? 'TA' : 'TR',
            title: testType === 'task1' ? 'Task Achievement' : 'Task Response',
            band: evaluation.trScore,
            comment: evaluation.trComment
          },
          {
            code: 'CC',
            title: 'Coherence & Cohesion',
            band: evaluation.ccScore,
            comment: evaluation.ccComment
          },
          {
            code: 'LR',
            title: 'Lexical Resource',
            band: evaluation.lrScore,
            comment: evaluation.lrComment
          },
          {
            code: 'GRA',
            title: 'Grammatical Range & Accuracy',
            band: evaluation.graScore,
            comment: evaluation.graComment
          }
        ],
        strengths: evaluation.strengths,
        weaknesses: evaluation.weaknesses
      });
      onShowToast('Writing Scorecard PDF downloaded!');
    } catch (err) {
      console.error('Writing PDF export failed:', err);
      onShowToast('Unable to export PDF right now. Please try again.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Sync initialText if passed from VoiceExaminer or ArgumentMatrix
  useEffect(() => {
    if (initialText) {
      setEssayText(initialText);
    }
  }, [initialText]);

  // Load curated Volumes 10-21 Writing prompt when selected from library cards
  const lastAppliedNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!externalPromptSelection || externalPromptSelection.nonce === lastAppliedNonceRef.current) {
      return;
    }
    lastAppliedNonceRef.current = externalPromptSelection.nonce;
    // Phase B5 draft protection: a draft with real text keeps its prompt.
    // Loading a different prompt must never silently rebind or orphan it.
    if (essayText.trim() && externalPromptSelection.prompt !== promptRef.current) {
      onShowToast(
        'You have a saved draft for the current prompt. Finish or clear it before switching prompts — your draft is untouched.'
      );
      return;
    }
    const nextMode = externalPromptSelection.taskNumber === 1 ? 'task1' : 'task2';
    setTestType(nextMode);
    setTimeLeft(nextMode === 'task1' ? 20 * 60 : 40 * 60);
    setTimerActive(false);
    setPrompt(externalPromptSelection.prompt);
    setActivePromptId(externalPromptSelection.promptId);
    setPromptResolution(null);
    setActiveTab('editor');
    hasUserEditedRef.current = true;
    syncWritingTaskToBothStores({
      taskType: externalPromptSelection.taskNumber,
      draftText: essayText,
      promptText: externalPromptSelection.prompt,
      promptId: externalPromptSelection.promptId,
      promptVerified: true
    });
  }, [externalPromptSelection, essayText, onShowToast]);

  // Re-resolve draft/prompt if Firestore cloud sync hydrates drafts after mount before the user edits
  useEffect(() => {
    if (typeof window === 'undefined' || testType === 'speaking') return;
    const handleSyncHydrate = () => {
      if (hasUserEditedRef.current || essayText.trim() || initialText) return;
      const targetTaskType: 1 | 2 = testType === 'task1' ? 1 : 2;
      const resolved = resolveWritingTaskDraft({
        taskType: targetTaskType,
        initialText,
        initialPrompt
      });
      if (resolved.draftText.trim()) {
        if (targetTaskType === 1) {
          const matchingStudioPrompt = TASK1_VISUAL_PROMPTS.find(
            (p) => p.id === resolved.promptId || p.instruction === resolved.promptText
          );
          if (matchingStudioPrompt) {
            setSelectedTask1PromptId(matchingStudioPrompt.id);
          }
        }
        setPrompt(initialPrompt || resolved.promptText);
        setActivePromptId(resolved.promptId);
        setPromptResolution(resolved.status !== 'clean_default' ? resolved : null);
        setEssayText(resolved.draftText);
      }
    };
    window.addEventListener('bandsprint_cloud_sync_updated', handleSyncHydrate);
    window.addEventListener(ACTIVE_LAB_DRAFTS_SAVED_EVENT, handleSyncHydrate);
    return () => {
      window.removeEventListener('bandsprint_cloud_sync_updated', handleSyncHydrate);
      window.removeEventListener(ACTIVE_LAB_DRAFTS_SAVED_EVENT, handleSyncHydrate);
    };
  }, [testType, essayText, initialText, initialPrompt]);

  // Cross-mode debounced draft persistence for Task 1 and Task 2 (only after explicit user edits)
  useEffect(() => {
    if (testType === 'speaking' || !hasUserEditedRef.current) return;
    const isIndeterminableEmptyPrompt =
      promptResolution?.status === 'indeterminable' && !prompt.trim();
    const timer = window.setTimeout(() => {
      syncWritingTaskToBothStores({
        taskType: testType === 'task1' ? 1 : 2,
        draftText: essayText,
        promptText: prompt,
        promptId: testType === 'task1' ? selectedTask1PromptId : activePromptId,
        promptVerified: !isIndeterminableEmptyPrompt && Boolean(prompt.trim())
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [essayText, prompt, testType, selectedTask1PromptId, activePromptId, promptResolution]);

  // Timer logic
  useEffect(() => {
    if (timerActive) {
      timerRef.current = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            setTimerActive(false);
            if (timerRef.current) clearInterval(timerRef.current);
            soundManager.playChimeTimeUp();
            onShowToast('Time is up for this mock session!');
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [timerActive]);

  const setTestMode = (mode: 'task2' | 'task1' | 'speaking') => {
    // Flush any pending edit before switching modes so Task 1 / Task 2 never leak into each other
    if (hasUserEditedRef.current && testType !== 'speaking') {
      const isIndeterminableEmptyPrompt =
        promptResolution?.status === 'indeterminable' && !prompt.trim();
      syncWritingTaskToBothStores({
        taskType: testType === 'task1' ? 1 : 2,
        draftText: essayText,
        promptText: prompt,
        promptId: testType === 'task1' ? selectedTask1PromptId : activePromptId,
        promptVerified: !isIndeterminableEmptyPrompt && Boolean(prompt.trim())
      });
    }
    hasUserEditedRef.current = false;
    setTestType(mode);
    setTimerActive(false);
    if (mode === 'task2') {
      setTimeLeft(40 * 60);
      const resolvedT2 = resolveWritingTaskDraft({
        taskType: 2,
        initialText,
        initialPrompt
      });
      setPrompt(initialPrompt || resolvedT2.promptText || AIMOCK_DEFAULT_TASK2_PROMPT);
      setActivePromptId(resolvedT2.promptId);
      setPromptResolution(resolvedT2.status !== 'clean_default' ? resolvedT2 : null);
      setEssayText(initialText || resolvedT2.draftText || '');
    } else if (mode === 'task1') {
      setTimeLeft(20 * 60);
      const resolvedT1 = resolveWritingTaskDraft({ taskType: 1 });
      const matchingStudioPrompt = TASK1_VISUAL_PROMPTS.find(
        (p) => p.id === resolvedT1.promptId || p.instruction === resolvedT1.promptText
      );
      if (matchingStudioPrompt) {
        setSelectedTask1PromptId(matchingStudioPrompt.id);
      }
      setPrompt(resolvedT1.promptText || AIMOCK_DEFAULT_TASK1_PROMPT);
      setActivePromptId(resolvedT1.promptId);
      setPromptResolution(resolvedT1.status !== 'clean_default' ? resolvedT1 : null);
      setEssayText(!initialText ? resolvedT1.draftText || '' : initialText);
    } else {
      setTimeLeft(15 * 60);
      setPromptResolution(null);
      setPrompt('Describe an ambitious project or goal you successfully achieved. Talk about what the goal was, what obstacles you overcame, and why it was memorable.');
    }
  };

  const wordCount = essayText.trim() ? essayText.trim().split(/\s+/).length : 0;
  const targetWords = testType === 'task2' ? 250 : testType === 'task1' ? 150 : 180;
  const isWordTargetMet = wordCount >= targetWords;

  // Syntax & Cohesion Heatmap Parser
  const parseHeatmap = () => {
    if (!essayText.trim()) return [];
    // Split into sentences
    const rawSentences = essayText.match(/[^.!?]+[.!?]+|\s*[^.!?]+/g) || [essayText];

    const linkers = ['furthermore', 'moreover', 'consequently', 'however', 'nevertheless', 'in contrast', 'on the other hand', 'hence', 'therefore', 'overall', 'specifically', 'in addition', 'subsequently'];
    const complexWords = ['although', 'while', 'whereas', 'because', 'since', 'despite', 'in spite of', 'provided that', 'unless', 'which', 'who', 'whose', 'whereby'];
    const compoundWords = [' and ', ' but ', ' or ', ' so ', ' yet '];

    return rawSentences.map((sent, idx) => {
      const lower = sent.toLowerCase();
      let type: 'simple' | 'compound' | 'complex' = 'simple';
      const hasComplex = complexWords.some(w => lower.includes(w));
      const hasCompound = compoundWords.some(w => lower.includes(w));

      if (hasComplex) {
        type = 'complex';
      } else if (hasCompound) {
        type = 'compound';
      }

      const foundLinkers = linkers.filter(l => lower.includes(l));

      return {
        id: idx,
        text: sent.trim(),
        type,
        foundLinkers
      };
    });
  };

  // Repeated words check
  const getRepetitions = () => {
    const words = essayText.toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/);
    const stopWords = new Set(['the', 'a', 'an', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'that', 'this', 'it', 'as', 'by']);
    const counts: { [key: string]: number } = {};
    for (const w of words) {
      if (w.length > 3 && !stopWords.has(w)) {
        counts[w] = (counts[w] || 0) + 1;
      }
    }
    return Object.entries(counts).filter(([_, count]) => count >= 3).sort((a, b) => b[1] - a[1]);
  };

  // Live Server-Side AI Examiner Evaluation (Strictly fail-closed — ZERO local fallback IELTS scoring)
  const handleEvaluate = async () => {
    setHasSubmittedAttempt(true);

    if (testType === 'speaking') {
      const spkGate = checkSpeakingInputGate(essayText);
      const spkResult = !spkGate.isValidAttempt
        ? {
            isValidAttempt: false,
            assessmentStatus: 'insufficient_evidence' as const,
            overallBand: null,
            proficiencyTitle: spkGate.feedbackTitle,
            trScore: null,
            trComment: spkGate.feedbackEn,
            ccScore: null,
            ccComment: spkGate.feedbackBn,
            lrScore: null,
            lrComment: '',
            graScore: null,
            graComment: '',
            strengths: [],
            weaknesses: [spkGate.feedbackEn, spkGate.feedbackBn],
            vocabUpgrades: [],
            grammaticalErrors: [],
            betterAnswerBand8: '',
            verdict: `${spkGate.feedbackEn} ${spkGate.feedbackBn}`,
            canRetry: false
          }
        : parseAIMockWritingResponse({ httpOk: true, httpStatus: 200, data: {}, testType: 'speaking' });
      setEvaluation(spkResult);
      setActiveTab('evaluation');
      soundManager.playBeep(360, 0.1);
      return;
    }

    const wrtGate = checkWritingWordThreshold(essayText, testType === 'task1' ? 'task1' : 'task2');
    if (!wrtGate.isValidAttempt) {
      setEvaluation({
        isValidAttempt: false,
        assessmentStatus: 'insufficient_evidence',
        overallBand: null,
        proficiencyTitle: wrtGate.feedbackTitle,
        trScore: null,
        trComment: wrtGate.feedbackEn,
        ccScore: null,
        ccComment: wrtGate.feedbackBn,
        lrScore: null,
        lrComment: '',
        graScore: null,
        graComment: '',
        strengths: [],
        weaknesses: [wrtGate.feedbackEn, wrtGate.feedbackBn],
        vocabUpgrades: [],
        grammaticalErrors: [],
        betterAnswerBand8: '',
        verdict: `${wrtGate.feedbackEn} ${wrtGate.feedbackBn}`,
        canRetry: false
      });
      setActiveTab('evaluation');
      soundManager.playBeep(360, 0.1);
      return;
    }

    setIsEvaluating(true);
    soundManager.playBeep(580, 0.1);

    let result: ExamEvaluation;

    try {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const task1VisualData =
        testType === 'task1' ? buildTask1StudioVisualPayload(selectedTask1PromptId) : undefined;
      const visualDataSummary = task1VisualData ? serializeTask1VisualData(task1VisualData) : '';

      const resp = await withBarnabyThinking(
        () =>
          fetch('/api/evaluate-writing', {
            method: 'POST',
            headers,
            signal: AbortSignal.timeout(25_000),
            body: JSON.stringify({
              essayText,
              prompt,
              testType,
              task1VisualData
            })
          }),
        'ai_mock_writing'
      );

      const data = await resp.json().catch((): null => null);
      result = parseAIMockWritingResponse({
        httpOk: resp.ok,
        httpStatus: resp.status,
        data,
        testType,
        taskPrompt: prompt,
        essayText,
        visualDataSummary
      });
    } catch {
      result = {
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        overallBand: null,
        proficiencyTitle: 'AI Evaluation Service Unreachable',
        trScore: null,
        trComment: '',
        ccScore: null,
        ccComment: '',
        lrScore: null,
        lrComment: '',
        graScore: null,
        graComment: '',
        strengths: [],
        weaknesses: [],
        vocabUpgrades: [],
        grammaticalErrors: [],
        betterAnswerBand8: '',
        verdict:
          'Unable to reach the AI Writing evaluation server. No fallback IELTS band score was fabricated. Your draft is preserved — please retry.',
        error: 'Network error reaching /api/evaluate-writing.',
        canRetry: true
      };
    }

    setEvaluation(result);
    setIsEvaluating(false);
    setActiveTab('evaluation');

    if (result.assessmentStatus === 'evaluated' && typeof result.overallBand === 'number') {
      soundManager.playSuccess();
      onShowToast(`AI Diagnostic Evaluation complete: Band ${result.overallBand.toFixed(1)}.`);
    } else {
      soundManager.playBeep(340, 0.09);
      onShowToast(result.error || 'Writing evaluation unavailable — no band score was generated.');
    }
  };

  const [isPlayingModelAudio, setIsPlayingModelAudio] = useState(false);
  const [copiedModelAnswer, setCopiedModelAnswer] = useState(false);
  const [savedVocabMap, setSavedVocabMap] = useState<Record<string, boolean>>({});
  const [savedGrammarErrorMap, setSavedGrammarErrorMap] = useState<Record<string, boolean>>({});

  const handleSaveUpgradeToVault = (item: { original: string; upgraded: string; explanation: string }, idx?: number) => {
    const key = typeof idx === 'number' ? `vocab_${idx}` : `vocab_${item.original}`;
    if (savedVocabMap[key]) return;
    addMistake({
      module: 'vocab',
      title: `Vocab Upgrade: "${item.original}" ➔ "${item.upgraded}"`,
      userAnswer: item.original,
      correctAnswer: item.upgraded,
      explanation: item.explanation,
      trapExplanationBn: `সাধারণ শব্দ "${item.original}" এর বদলে Band 8.5+ একাডেমিক শব্দ "${item.upgraded}" ব্যবহার করলে Lexical Resource স্কোর বাড়ে। (${item.explanation})`
    });
    setSavedVocabMap((prev) => ({ ...prev, [key]: true }));
    soundManager.playSuccess();
    onShowToast(`Queued "${item.upgraded}" into Daily Sprint & Mistake Vault!`);
  };

  const handlePlayModelAudio = (text: string) => {
    if (isPlayingModelAudio) {
      stopSpeech();
      setIsPlayingModelAudio(false);
      return;
    }
    stopSpeech();
    setIsPlayingModelAudio(true);
    soundManager.playBeep(620, 0.05);
    speakBritish(text, {
      speakerId: 'speaker_04',
      rate: 0.96,
      onEnd: () => setIsPlayingModelAudio(false),
      onError: () => setIsPlayingModelAudio(false)
    });
  };

  const handleCopyModelAnswer = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedModelAnswer(true);
    soundManager.playSuccess();
    onShowToast('Band 8.5+ Model Answer copied to clipboard!');
    setTimeout(() => setCopiedModelAnswer(false), 2000);
  };

  const handleSaveGrammarError = (err: { observed: string; corrected: string; explanation: string; ruleCategory?: string }, idx: number) => {
    if (savedGrammarErrorMap[`err_${idx}`]) return;
    addMistake({
      module: testType === 'speaking' ? 'speaking' : 'writing',
      title: `Grammar Correction: ${err.ruleCategory || 'Grammar Rule'}`,
      userAnswer: err.observed,
      correctAnswer: err.corrected,
      explanation: err.explanation,
      trapExplanationBn: `${err.ruleCategory || 'গ্রামার নিয়ম'}: "${err.observed}" এর সঠিক একাডেমিক রূপ হলো "${err.corrected}"। (${err.explanation})`
    });
    setSavedGrammarErrorMap(prev => ({ ...prev, [`err_${idx}`]: true }));
    soundManager.playSuccess();
    onShowToast(`Queued "${err.corrected}" into Daily Sprint & Mistake Vault!`);
  };

  const handlePushAllEvaluationFixesToSprint = () => {
    if (!evaluation) return;
    let added = 0;
    const nextVocab = { ...savedVocabMap };
    const nextGrammar = { ...savedGrammarErrorMap };

    (evaluation.vocabUpgrades || []).forEach((item, idx) => {
      const key = `vocab_${idx}`;
      if (!nextVocab[key]) {
        addMistake({
          module: 'vocab',
          title: `Vocab Upgrade: "${item.original}" ➔ "${item.upgraded}"`,
          userAnswer: item.original,
          correctAnswer: item.upgraded,
          explanation: item.explanation,
          trapExplanationBn: `সাধারণ শব্দ "${item.original}" এর বদলে Band 8.5+ একাডেমিক শব্দ "${item.upgraded}" ব্যবহার করলে Lexical Resource স্কোর বাড়ে। (${item.explanation})`
        });
        nextVocab[key] = true;
        added++;
      }
    });

    (evaluation.grammaticalErrors || []).forEach((err, idx) => {
      const key = `err_${idx}`;
      if (!nextGrammar[key]) {
        addMistake({
          module: testType === 'speaking' ? 'speaking' : 'writing',
          title: `Grammar Correction: ${err.ruleCategory || 'Grammar Rule'}`,
          userAnswer: err.observed,
          correctAnswer: err.corrected,
          explanation: err.explanation,
          trapExplanationBn: `${err.ruleCategory || 'গ্রামার নিয়ম'}: "${err.observed}" এর সঠিক একাডেমিক রূপ হলো "${err.corrected}"। (${err.explanation})`
        });
        nextGrammar[key] = true;
        added++;
      }
    });

    setSavedVocabMap(nextVocab);
    setSavedGrammarErrorMap(nextGrammar);

    if (added > 0) {
      soundManager.playSuccess();
      onShowToast(`Pushed ${added} upgrade${added > 1 ? 's' : ''} into your Daily Sprint & Mistake Vault.`);
    } else {
      onShowToast('All vocabulary upgrades & grammar fixes are already queued in your Daily Sprint.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header (Unified Deep Forest Teal + Dark Mode) */}
      <div className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-wider font-bold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Practice Rubric Diagnostic &amp; Gemini AI Examiner</span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            AI Writing Practice Suite &amp; Syntax Heatmap
          </h2>
          <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-400">
            Timed test station, interactive Task 1 visuals, live sentence complexity heatmap, and instant Band 1.0–9.0 rubric scoring.
          </p>
        </div>

        {/* Test Mode Selector */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTestMode('task2')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
              testType === 'task2'
                ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-slate-200'
            }`}
          >
            Task 2 Essay (40m)
          </button>
          <button
            onClick={() => setTestMode('task1')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
              testType === 'task1'
                ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-slate-200'
            }`}
          >
            Task 1 Report (20m)
          </button>
          <button
            onClick={() => setTestMode('speaking')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
              testType === 'speaking'
                ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-slate-200'
            }`}
          >
            Speaking Transcript
          </button>
        </div>
      </div>

      {/* Timer & Word Count Bar */}
      <div className="bg-[#0F4C45] text-white rounded-2xl border border-[#1F8A70]/45 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          {/* Timer */}
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#0B3833] border border-white/10">
              <Timer className="w-5 h-5 text-[#F4A62A]" />
            </div>
            <div>
              <div className="text-[10px] text-[#EEF3F1]/75 uppercase font-semibold">Test Clock</div>
              <div className="font-mono text-xl font-bold text-white tabular-nums">
                {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
              </div>
            </div>
            <button
              onClick={() => setTimerActive(!timerActive)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition ml-1 cursor-pointer ${
                timerActive
                  ? 'bg-[#F4A62A] text-[#0E1F1E]'
                  : 'bg-white/15 hover:bg-white/25 text-white border border-white/20'
              }`}
            >
              {timerActive ? 'Pause' : 'Start Timer'}
            </button>
          </div>

          {/* Word Count */}
          <div className="flex items-center gap-3 border-l border-white/15 pl-6">
            <div>
              <div className="text-[10px] text-[#EEF3F1]/75 uppercase font-semibold">Word Volume</div>
              <div className="font-mono text-xl font-bold text-white tabular-nums flex items-center gap-2">
                <span>{wordCount}</span>
                <span className="text-xs text-[#EEF3F1]/70 font-normal">/ {targetWords} min</span>
              </div>
            </div>
            <span
              className={`text-[11px] font-mono font-bold ${
                isWordTargetMet ? 'text-[#6EE7B7]' : 'text-[#F4A62A]'
              }`}
            >
              {isWordTargetMet ? 'Threshold Met' : 'Underlength'}
            </span>
          </div>
        </div>

        {/* Tab switchers */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActiveTab('editor')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'editor'
                ? 'bg-white text-[#0E1F1E]'
                : 'bg-[#0B3833] text-[#EEF3F1]/85 hover:text-white'
            }`}
          >
            Essay Editor
          </button>
          <button
            onClick={() => setActiveTab('heatmap')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'heatmap'
                ? 'bg-white text-[#0E1F1E]'
                : 'bg-[#0B3833] text-[#EEF3F1]/85 hover:text-white'
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Syntax Heatmap</span>
          </button>
          {evaluation && (
            <button
              onClick={() => setActiveTab('evaluation')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'evaluation'
                  ? 'bg-[#F4A62A] text-[#0E1F1E]'
                  : 'bg-[#0B3833] text-[#EEF3F1]/85 hover:text-white'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>
                {isWritingEvaluationComplete
                  ? `Scorecard (Band ${formatNullableBand(evaluation.overallBand)})`
                  : evaluation.assessmentStatus === 'unavailable'
                  ? 'Evaluation Unavailable'
                  : 'Unassessed Draft'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive Academic Task 1 Visual Data + Live Key-Trend Checklist */}
      {activeTab === 'editor' && testType === 'task1' && (
        <Task1VisualPromptStudio
          compact
          externalDraft={essayText}
          onExternalDraftChange={(val) => {
            hasUserEditedRef.current = true;
            setEssayText(val);
          }}
          onPromptSelect={(text, promptId) => {
            hasUserEditedRef.current = true;
            setPrompt(text);
            setSelectedTask1PromptId(promptId);
            setActivePromptId(promptId);
            setPromptResolution(null);
          }}
          onShowToast={onShowToast}
        />
      )}

      {/* Editor Tab */}
      {activeTab === 'editor' && (
        <div className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-7 space-y-4">
          <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-2">
            <span className="text-[11px] font-mono font-bold text-[#0F4C45] dark:text-[#6EE7B7] uppercase tracking-wider block">
              Assigned Exam Task Prompt
            </span>
            {promptResolution?.note && (
              <div
                data-testid="writing-practice-prompt-note"
                className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200"
              >
                {promptResolution.note}
              </div>
            )}
            {promptResolution?.status === 'indeterminable' && !prompt.trim() ? (
              <div className="space-y-2">
                <p className="text-sm font-serif font-semibold text-amber-900 dark:text-amber-200 leading-relaxed">
                  Original prompt text is unavailable for this saved draft.
                </p>
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => {
                    hasUserEditedRef.current = true;
                    setPrompt(e.target.value);
                  }}
                  placeholder="Optional: paste the original prompt this draft was written for..."
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:ring-2 focus:ring-[#0F4C45]"
                />
              </div>
            ) : (
              <p className="text-sm font-serif font-bold text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed">
                &ldquo;{prompt}&rdquo;
              </p>
            )}
          </div>

          <textarea
            value={essayText}
            onChange={(e) => {
              hasUserEditedRef.current = true;
              setEssayText(e.target.value);
            }}
            placeholder="Compose your response here. Your draft auto-syncs across devices when signed in..."
            rows={14}
            className="w-full p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 font-serif text-sm text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:ring-2 focus:ring-[#0F4C45] leading-relaxed"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
            <div className="text-xs text-[#566664] dark:text-slate-400">
              <span className="text-[#0F4C45] dark:text-[#6EE7B7] font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
                4 writing criteria: Task Response/Achievement · Coherence & Cohesion · Lexical Resource (vocabulary) · Grammatical Range & Accuracy
              </span>
            </div>

            <button
              onClick={handleEvaluate}
              disabled={isEvaluating}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs transition disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {isEvaluating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-[#F4A62A]" />
                  <span>Evaluating Rubric...</span>
                </>
              ) : (
                <>
                  <Award className="w-4 h-4 text-[#F4A62A]" />
                  <span>Grade Essay &amp; Generate Scorecard</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Syntax Heatmap Tab */}
      {activeTab === 'heatmap' && (
        <div className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-7 space-y-6">
          <div>
            <h3 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              Grammar Complexity &amp; Cohesion Visual Heatmap
            </h3>
            <p className="text-xs text-[#566664] dark:text-slate-400 mt-0.5">
              Examiners look for a balanced distribution of simple, compound, and complex sentence structures.
            </p>
          </div>

          <div className="flex flex-wrap gap-4 text-xs font-semibold p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-[#0E1F1E] dark:text-slate-200">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-500 inline-block"></span> Simple Clauses</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-teal-100 border border-teal-500 inline-block"></span> Compound (and, but, so)</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-100 border border-amber-500 inline-block"></span> Complex (although, because, which)</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#F4A62A] text-[#0E1F1E] inline-block text-[9px] text-center font-bold">L</span> Cohesive Linkers</span>
          </div>

          {/* Parsed Sentences List */}
          <div className="space-y-2">
            {parseHeatmap().map((s) => (
              <div
                key={s.id}
                className={`p-3 rounded-xl border text-xs sm:text-sm leading-relaxed transition ${
                  s.type === 'complex'
                    ? 'bg-purple-50/70 border-purple-200 text-purple-950'
                    : s.type === 'compound'
                    ? 'bg-blue-50/70 border-blue-200 text-blue-950'
                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono font-bold mb-1 opacity-70">
                  <span className="uppercase">{s.type} sentence</span>
                  {s.foundLinkers.length > 0 && (
                    <span className="bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded">
                      Linkers: {s.foundLinkers.join(', ')}
                    </span>
                  )}
                </div>
                <span>{s.text}</span>
              </div>
            ))}
          </div>

          {/* Lexical Repetition Box */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">Lexical Repetition Detector</h4>
            <div className="flex flex-wrap gap-2">
              {getRepetitions().length > 0 ? (
                getRepetitions().map(([word, count]) => (
                  <span key={word} className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-800 text-xs font-mono font-bold">
                    "{word}": {count}x
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-500">No repetitive words (3+ occurrences) detected. Good lexical variety!</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Evaluation Scorecard Tab */}
      {activeTab === 'evaluation' && evaluation && (
        <div className="space-y-6">
          {/* Overall Band Banner or Explicit Unassessed / Unavailable Card */}
          {!isWritingEvaluationComplete ? (
            <div
              className={`${
                evaluation.assessmentStatus === 'unavailable'
                  ? 'bg-amber-950 border-amber-500/40'
                  : 'bg-rose-950 border-rose-500/40'
              } text-white rounded-3xl p-6 sm:p-8 shadow-xl border-2 space-y-4`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center ${
                    evaluation.assessmentStatus === 'unavailable'
                      ? 'bg-amber-500/20 border border-amber-500/40 text-amber-300'
                      : 'bg-rose-500/20 border border-rose-500/40 text-rose-300'
                  }`}
                >
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <span
                    className={`text-xs font-bold uppercase tracking-widest font-mono ${
                      evaluation.assessmentStatus === 'unavailable' ? 'text-amber-300' : 'text-rose-300'
                    }`}
                  >
                    {evaluation.assessmentStatus === 'unavailable'
                      ? 'AI Evaluation Unavailable · No Band Assigned'
                      : 'Insufficient Evidence · Not Assessed (No Band Assigned)'}
                  </span>
                  <h3 className="text-xl sm:text-2xl font-extrabold mt-0.5">{evaluation.proficiencyTitle}</h3>
                </div>
              </div>
              <p className="text-sm text-slate-100 leading-relaxed">
                {evaluation.trComment || evaluation.verdict}
              </p>
              {evaluation.ccComment && (
                <p className="text-xs text-slate-200 leading-relaxed pt-2 border-t border-white/15">
                  {evaluation.ccComment}
                </p>
              )}
              {hasSubmittedAttempt && (
                <p className="text-[11px] text-slate-300 font-mono">
                  Draft submitted ({wordCount} words) — evaluation status: Incomplete (not counted toward Full Mock scoring).
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                {evaluation.canRetry && (
                  <button
                    onClick={handleEvaluate}
                    disabled={isEvaluating}
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow-md transition inline-flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${isEvaluating ? 'animate-spin' : ''}`} />
                    <span>Retry AI Evaluation</span>
                  </button>
                )}
                <button
                  onClick={() => setActiveTab('editor')}
                  className="px-5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold shadow-md transition inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>Return to Editor</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                <div>
                  <span className="text-xs font-bold uppercase tracking-widest text-amber-400 font-mono">
                    AI Diagnostic Practice Scorecard
                  </span>
                  <h3 className="text-2xl sm:text-3xl font-extrabold mt-1">{evaluation.proficiencyTitle}</h3>
                  <p className="text-xs sm:text-sm text-blue-200 mt-2 max-w-xl leading-relaxed">{evaluation.verdict}</p>
                </div>

                <div className="flex flex-col items-stretch sm:items-end gap-3 shrink-0">
                  <div className="bg-white/10 backdrop-blur-md border border-white/20 p-5 rounded-3xl text-center w-full sm:w-36">
                    <span className="text-[11px] uppercase tracking-wider text-blue-200 font-bold block">Overall Band</span>
                    <span className="font-mono text-5xl font-black text-amber-300 my-1 block tabular-nums">
                      {formatNullableBand(evaluation.overallBand)}
                    </span>
                    <span className="text-[10px] text-emerald-300 font-semibold">Scale: 1.0 - 9.0</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadScorecardPdf}
                    disabled={isExportingPdf}
                    data-testid="download-writing-scorecard-pdf-btn"
                    className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-xs font-bold shadow-md transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {isExportingPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>{isExportingPdf ? 'Generating...' : 'Download PDF'}</span>
                  </button>
                </div>
              </div>

              {/* 4 Criteria Sub-scores */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-500">Task Response / Achievement (TR/TA)</span>
                    <span className="font-mono text-lg font-black text-blue-700">{formatNullableBand(evaluation.trScore)}</span>
                  </div>
                  <h5 className="font-bold text-slate-900 text-sm">Task Response</h5>
                  <p className="text-xs text-slate-600 leading-relaxed">{evaluation.trComment}</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-500">Coherence &amp; Cohesion (CC)</span>
                    <span className="font-mono text-lg font-black text-blue-700">{formatNullableBand(evaluation.ccScore)}</span>
                  </div>
                  <h5 className="font-bold text-slate-900 text-sm">Coherence &amp; Cohesion</h5>
                  <p className="text-xs text-slate-600 leading-relaxed">{evaluation.ccComment}</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-500">Lexical Resource — vocabulary (LR)</span>
                    <span className="font-mono text-lg font-black text-blue-700">{formatNullableBand(evaluation.lrScore)}</span>
                  </div>
                  <h5 className="font-bold text-slate-900 text-sm">Lexical Resource</h5>
                  <p className="text-xs text-slate-600 leading-relaxed">{evaluation.lrComment}</p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-500">Grammar range &amp; accuracy (GRA)</span>
                    <span className="font-mono text-lg font-black text-blue-700">{formatNullableBand(evaluation.graScore)}</span>
                  </div>
                  <h5 className="font-bold text-slate-900 text-sm">Grammatical Accuracy</h5>
                  <p className="text-xs text-slate-600 leading-relaxed">{evaluation.graComment}</p>
                </div>
              </div>
            </>
          )}

          {/* Strengths & Weaknesses */}
          {isWritingEvaluationComplete && (evaluation.strengths.length > 0 || evaluation.weaknesses.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white rounded-3xl border border-emerald-200 p-6 shadow-sm space-y-3">
                <h4 className="font-bold text-emerald-900 text-sm flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Examiner Commendations (Strengths)
                </h4>
                <ul className="space-y-2 text-xs text-slate-700">
                  {evaluation.strengths.map((str, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 mt-1.5"></span>
                      <span>{str}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="bg-white rounded-3xl border border-rose-200 p-6 shadow-sm space-y-3">
                <h4 className="font-bold text-rose-900 text-sm flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  Priority Weaknesses to Fix for Next Band
                </h4>
                <ul className="space-y-2 text-xs text-slate-700">
                  {evaluation.weaknesses.map((w, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0 mt-1.5"></span>
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Side-by-side Vocabulary Upgrades */}
          {isWritingEvaluationComplete && evaluation.vocabUpgrades.length > 0 && (
            <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-slate-900 text-base">Examiner Vocabulary Upgrades</h4>
                  <p className="text-xs text-slate-500">Transform everyday phrases into Band 8.5+ academic collocations.</p>
                </div>
                <button
                  type="button"
                  onClick={handlePushAllEvaluationFixesToSprint}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Push All to Daily Sprint</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {evaluation.vocabUpgrades.map((item, idx) => {
                  const isSaved = !!savedVocabMap[`vocab_${idx}`];
                  return (
                    <div key={idx} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 flex flex-col justify-between">
                      <div>
                        <div className="text-xs text-slate-500 line-through">"{item.original}"</div>
                        <div className="font-bold text-indigo-900 text-sm mt-0.5">➔ "{item.upgraded}"</div>
                        <p className="text-[11px] text-slate-600 mt-2 leading-relaxed">{item.explanation}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSaveUpgradeToVault(item, idx)}
                        disabled={isSaved}
                        className={`mt-3 text-xs font-bold flex items-center gap-1.5 pt-2 border-t border-slate-200 transition ${
                          isSaved
                            ? 'text-emerald-700 cursor-default'
                            : 'text-indigo-700 hover:text-indigo-900 cursor-pointer'
                        }`}
                      >
                        {isSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                        <span>{isSaved ? 'Queued in Daily Sprint' : 'Save to Vault & Sprint'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Examiner Grammatical Errors & Sentence Corrections */}
          {evaluation.grammaticalErrors && evaluation.grammaticalErrors.length > 0 && (
            <div className="bg-white rounded-3xl border border-rose-200 p-6 sm:p-8 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-slate-900 text-base">
                    Examiner Grammatical Errors &amp; Corrections
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {evaluation.grammaticalErrors.length} issue{evaluation.grammaticalErrors.length > 1 ? 's' : ''} identified · Save directly to your Mistake Vault &amp; Daily Sprint queue.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePushAllEvaluationFixesToSprint}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Push All to Daily Sprint</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {evaluation.grammaticalErrors.map((err, idx) => {
                  const isSaved = !!savedGrammarErrorMap[`err_${idx}`];
                  return (
                    <div key={idx} className="p-4 rounded-2xl bg-rose-50/50 border border-rose-200 space-y-2 flex flex-col justify-between">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-rose-200 text-rose-900">
                            {err.ruleCategory || 'Grammar Rule'}
                          </span>
                        </div>
                        <div className="text-xs text-rose-700 line-through font-mono">
                          "{err.observed}"
                        </div>
                        <div className="text-sm font-bold text-emerald-800 font-mono flex items-center gap-1.5">
                          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>"{err.corrected}"</span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed pt-1">
                          {err.explanation}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSaveGrammarError(err, idx)}
                        disabled={isSaved}
                        className={`mt-3 text-xs font-bold flex items-center gap-1.5 pt-2 border-t border-rose-200 transition ${
                          isSaved
                            ? 'text-emerald-700 cursor-default'
                            : 'text-rose-700 hover:text-rose-900 cursor-pointer'
                        }`}
                      >
                        {isSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                        <span>{isSaved ? 'Queued in Daily Sprint' : 'Save to Vault & Sprint'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Line-by-Line Corrections */}
          {isWritingEvaluationComplete &&
            Array.isArray(evaluation.lineByLineCorrections) &&
            evaluation.lineByLineCorrections.length > 0 && (
              <div
                data-testid="aimock-line-by-line-corrections"
                className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h4 className="font-bold text-slate-900 text-base">Line-by-Line Corrections</h4>
                    <p className="text-xs text-slate-500">
                      Every sentence losing marks — original sentence, corrected Band 8.5+ version, and one-line reason.
                    </p>
                  </div>
                  <span className="text-xs font-mono font-bold text-slate-500">
                    {evaluation.lineByLineCorrections.length} sentence{evaluation.lineByLineCorrections.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="space-y-3">
                  {evaluation.lineByLineCorrections.map((item, idx) => (
                    <div
                      key={item.id || `aimock-lbl-${idx}`}
                      className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono font-bold text-slate-500">Line #{idx + 1}</span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-[10px] font-bold uppercase">
                          {item.criterion}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 space-y-1">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
                            Your Sentence
                          </div>
                          <p className="text-xs text-slate-800 leading-relaxed">{item.studentSentence}</p>
                        </div>
                        <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                            Corrected Version
                          </div>
                          <p className="text-xs font-semibold text-slate-900 leading-relaxed">
                            {item.correctedSentence}
                          </p>
                        </div>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        <span className="font-bold text-emerald-900 mr-1.5">Reason:</span>
                        {item.oneLineReason}
                      </p>
                      {Array.isArray(item.changes) && item.changes.length > 1 && (
                        <ul className="pt-2 border-t border-slate-200 space-y-1 text-[11px] text-slate-600">
                          {item.changes.map((ch, cIdx) => (
                            <li key={`aimock-ch-${idx}-${cIdx}`}>
                              <span className="font-mono font-bold text-emerald-800 mr-1">[{ch.criterion}]</span>
                              <span className="line-through text-rose-700">"{ch.original}"</span>
                              <span className="mx-1 text-emerald-800 font-semibold">→ "{ch.corrected}"</span>
                              <span>— {ch.oneLineReason}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* Task-Matched AI Model Answer (Band 9 target, not examiner-verified) (Hidden if unavailable or mismatched) */}
          {(evaluation.modelAnswerBand9 || evaluation.betterAnswerBand8) && (
            <div
              data-testid="aimock-band9-model-section"
              className="bg-gradient-to-br from-slate-900 via-indigo-950 to-blue-950 text-white rounded-3xl p-6 sm:p-8 shadow-xl space-y-5 border border-indigo-800/40"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-xs font-extrabold font-mono uppercase">
                      Band 9 target
                    </span>
                    <span className="text-xs text-blue-200 font-mono">Task-Matched Senior Examiner Model</span>
                  </div>
                  <h4 className="text-lg sm:text-xl font-extrabold text-white mt-1">
                    AI Model Response (Band 9 target, not examiner-verified)
                  </h4>
                  <p className="text-xs text-slate-300">
                    Written by AI for this exact task prompt to a Band 9 target; it has not been marked or verified by an IELTS examiner.
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                  <button
                    onClick={() => handlePlayModelAudio((evaluation.modelAnswerBand9 || evaluation.betterAnswerBand8)!)}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-sm active:scale-95"
                  >
                    {isPlayingModelAudio ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        <span>Stop Audio</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Listen (British Voice)</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => handleCopyModelAnswer((evaluation.modelAnswerBand9 || evaluation.betterAnswerBand8)!)}
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/20 transition flex items-center gap-1.5 active:scale-95"
                  >
                    {copiedModelAnswer ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedModelAnswer ? 'Copied!' : 'Copy Model'}</span>
                  </button>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white/5 border border-white/10 text-xs sm:text-sm text-slate-200 leading-relaxed font-serif whitespace-pre-wrap">
                {evaluation.modelAnswerBand9 || evaluation.betterAnswerBand8}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
