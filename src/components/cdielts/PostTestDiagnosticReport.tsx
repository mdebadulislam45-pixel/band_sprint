import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  RotateCcw,
  ArrowLeft,
  BookOpen,
  Headphones,
  FileText,
  Filter,
  Target,
  TrendingUp,
  AlertTriangle,
  Lightbulb,
  Globe,
  Printer,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Zap,
  ShieldCheck,
  Brain,
  Volume2,
  BookmarkPlus
} from 'lucide-react';
import { QuestionItem } from '../../data/mockExams';
import { addMistake } from '../../utils/vaultStorage';
import { speakBritish } from '../../utils/britishVoice';
import { isAnswerCorrect } from '../../utils/listeningAnswerEvaluator';
import {
  ComprehensiveWritingEvaluation,
  evaluateCDIELTSWritingSuite,
  roundIELTSBand,
  AnnotatedTextSegment,
  WritingVocabUpgrade
} from '../../utils/cdieltsEvaluationEngine';
import {
  normalizeLineByLineCorrections,
  serializeTask1VisualData,
  Task1VisualSerializeInput,
  verifyModelAnswerMatchesTask,
  WritingLineCorrection
} from '../../utils/writingFeedbackIntegrity';
import { evaluateRawScoreDetailed } from '../../utils/ieltsBandConversion';
import { SprintTRFModal, TRFScoreData } from './SprintTRFModal';
import { PrintablePracticeReportModal } from '../reports/PrintablePracticeReportModal';

export interface SubmittedResultsPayload {
  listeningCorrect: number;
  listeningTotal: number;
  listeningBand?: number | null;
  readingCorrect: number;
  readingTotal: number;
  readingBand?: number | null;
  writingBand?: number | null;
  overallBand?: number | null;
  wordCount: number;
  task1WordCount?: number;
  task1Essay?: string;
  task2Essay?: string;
  task1Prompt?: string;
  writingPrompt?: string;
  task1Type?: string;
  task1VisualData?: Task1VisualSerializeInput | null;
  task1BulletPoints?: string[];
  task1ModelCandidate?: string;
  task2ModelCandidate?: string;
  writingEvaluation?: ComprehensiveWritingEvaluation;
  examType?: 'full_mock' | 'listening_only' | 'partial_lrw' | 'reading_only' | 'writing_only' | 'speaking_only';
  completedSkills?: {
    listening?: boolean;
    reading?: boolean;
    writing?: boolean;
    speaking?: boolean;
  };
}

interface PostTestDiagnosticReportProps {
  candidateName: string;
  testTitle: string;
  testSetId: string;
  activeSkill: 'listening' | 'reading' | 'writing';
  results: SubmittedResultsPayload;
  questions: QuestionItem[];
  userAnswers: Record<number, string>;
  listeningScript?: string;
  readingPassage?: string;
  timeElapsedSec: number;
  onRetake: () => void;
  onBackToDashboard: () => void;
  onShowToast: (msg: string) => void;
}

/**
 * Practice band estimate from a raw score (approximate IELTS-style conversion).
 * This is an estimate only — never an official IELTS score.
 */
export function calculateEstimatedPracticeBand(correct: number, total: number): { band: number | null; cefr: string } {
  if (total <= 0 || typeof correct !== 'number' || isNaN(correct) || correct < 0) {
    return { band: null, cefr: 'N/A' };
  }

  let band: number | null = null;
  if (total === 40) {
    const evalRes = evaluateRawScoreDetailed(correct, 'reading', { edition: 'Academic', isAttempted: true });
    band = evalRes.band;
  } else {
    // Benchmark scaled ratio for non-40 question practice drills
    const scaled = Math.min(40, Math.max(0, Math.round((correct / total) * 40)));
    const evalRes = evaluateRawScoreDetailed(scaled, 'reading', { edition: 'Academic', isAttempted: true });
    band = evalRes.band;
  }

  let cefr = 'C2 - Native Mastery';
  if (band === null) cefr = 'A1/A2 - Floor / Unassessed';
  else if (band >= 8.5) cefr = 'C2 - Expert Operational';
  else if (band >= 7.5) cefr = 'C1 - Advanced Operational';
  else if (band >= 6.5) cefr = 'B2 - Competent Upper-Intermediate';
  else if (band >= 5.5) cefr = 'B2 - Intermediate User';
  else if (band >= 4.5) cefr = 'B1 - Modest User';
  else if (band >= 1.0) cefr = 'A2 - Basic User';
  else cefr = 'A1/A2 - Non-user';

  return { band, cefr };
}

/**
 * Returns conversational Bengali trap explanation for any question type / prompt
 */
export function getBilingualBengaliTrapExplanation(question: QuestionItem): string {
  const typeLower = question.type.toLowerCase();
  const promptLower = question.prompt.toLowerCase();
  const exp = question.explanation || '';

  if (typeLower.includes('self-correction') || promptLower.includes('self-correction')) {
    return `স্পিকার প্রথমে একটি সংখ্যা বা তথ্য উল্লেখ করলেও পরক্ষণেই 'Wait, sorry' বা 'Actually' বলে নিজেকে শুধরে নেন। সাধারণ পরীক্ষার্থীরা প্রথম ভুল তথ্যটি শুনে তাড়াহুড়ো করে লিখে ফেলে। তাই সব সময় আত্ম-সংশোধিত (self-corrected) চূড়ান্ত উত্তরটিই সঠিক।`;
  }

  if (typeLower.includes('surname') || promptLower.includes('surname')) {
    return `অডিওতে পদবি বা Surname স্পেলিং ধরে ধরে (P-E-N-N-I-N-G-T-O-N) বলা হয়। স্পেলিং শোনার সময় দ্বৈত লেটার (যেমন NN) ভালোভাবে খেয়াল করুন এবং অবশ্যই ক্যাপিটাল লেটারে লিখুন।`;
  }

  if (typeLower.includes('map') || typeLower.includes('directional') || promptLower.includes('located')) {
    return `ম্যাপ টাইপ প্রশ্নে স্পিকার শুরুর পয়েন্ট থেকে দিকনির্দেশনা দেন (যেমন: 'head north', 'nestled directly behind'). ভুল ডিরেকশন বা বিভ্রান্তিকর ল্যান্ডমার্কের ফাঁদে না পড়ে স্পিকারের শেষ লোকেশন টার্গেট করুন।`;
  }

  if (typeLower.includes('true') || typeLower.includes('false') || typeLower.includes('not given')) {
    return `প্যাসেজের সাথে তথ্য সরাসরি মিললে TRUE, প্যাসেজের বিপরীত তথ্য দিলে FALSE, এবং প্যাসেজে আদৌ কোনো উল্লেখ না থাকলে NOT GIVEN হবে। নিজের বাইরে কোনো অনুমান বা ধারণা প্রয়োগ করা যাবে না।`;
  }

  if (typeLower.includes('multiple choice') || typeLower.includes('choice')) {
    return `অপশনগুলোর সবগুলো শব্দই প্রায় অডিও বা প্যাসেজে থাকে, কিন্তু কেবল একটি অপশন মূল প্রশ্নের শর্ত পূরণ করে। বাকি অপশনগুলো হলো 'Distractors' বা বিভ্রান্তিকর ফাঁদ।`;
  }

  if (typeLower.includes('vocabulary') || typeLower.includes('meaning')) {
    return `শব্দটির আক্ষরিক অর্থের চেয়ে প্যাসেজের বাক্যে এর সঠিক ব্যবহার ও কনটেক্সট খেয়াল করুন।Synonym (সমার্থক শব্দ) চেনার মাধ্যমে সঠিক উত্তরটি বের করা সহজ হয়।`;
  }

  return `উত্তরটি অডিও/প্যাসেজের সঠিক লাইনের অর্থ ও গ্রামার মিলিয়ে নির্ধারণ করা হয়েছে: ${exp}`;
}

export const PostTestDiagnosticReport: React.FC<PostTestDiagnosticReportProps> = ({
  candidateName,
  testTitle,
  testSetId,
  activeSkill,
  results,
  questions,
  userAnswers,
  listeningScript,
  readingPassage,
  timeElapsedSec,
  onRetake,
  onBackToDashboard,
  onShowToast
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'incorrect' | 'correct'>('all');
  const [langPreference, setLangPreference] = useState<Record<number, 'en' | 'bn'>>({});
  const [globalLang, setGlobalLang] = useState<'en' | 'bn'>('en');
  const [locatedQuestion, setLocatedQuestion] = useState<QuestionItem | null>(null);
  const [expandedQuestionId, setExpandedQuestionId] = useState<number | null>(null);
  const [savedToVaultIds, setSavedToVaultIds] = useState<Set<number>>(new Set());
  const [selectedAuditTask, setSelectedAuditTask] = useState<1 | 2>(2);
  const [activeSegmentTooltip, setActiveSegmentTooltip] = useState<AnnotatedTextSegment | null>(null);
  const [showTRFModal, setShowTRFModal] = useState<boolean>(false);
  const [showPrintableReport, setShowPrintableReport] = useState<boolean>(false);
  const [liveTaskFeedback, setLiveTaskFeedback] = useState<
    Partial<
      Record<
        1 | 2,
        {
          modelAnswerBand9: string | null;
          lineByLineCorrections: WritingLineCorrection[];
          vocabUpgrades: WritingVocabUpgrade[];
        }
      >
    >
  >({});

  const task1VisualSummary = React.useMemo(
    () => serializeTask1VisualData(results.task1VisualData || null),
    [results.task1VisualData]
  );

  // Compute or retrieve full 4-criterion Writing & Speaking evaluation (preserves criterion band scoring)
  const writingEval: ComprehensiveWritingEvaluation = React.useMemo(() => {
    if (results.writingEvaluation) return results.writingEvaluation;
    return evaluateCDIELTSWritingSuite(
      results.task1Essay || '',
      results.task2Essay || '',
      results.task1Prompt || 'Summarise the main features of the chart and make comparisons where relevant.',
      results.writingPrompt || 'Discuss both views and give your own opinion.',
      {
        task1ModelCandidate: results.task1ModelCandidate,
        task2ModelCandidate: results.task2ModelCandidate,
        task1VisualData: results.task1VisualData,
        task1VisualSummary,
        task1BulletPoints: results.task1BulletPoints
      }
    );
  }, [results, task1VisualSummary]);

  // Fetch live task-matched Band 9.0 exemplar & sentence-level line-by-line corrections without altering criterion scores
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let token: string | null = null;
    try {
      token = window.localStorage?.getItem('ielts_session_token_v2') || null;
    } catch {
      token = null;
    }
    if (!token) return;

    let cancelled = false;

    const enrichTask = async (taskNum: 1 | 2) => {
      const essayText = (taskNum === 1 ? results.task1Essay : results.task2Essay) || '';
      const taskPrompt = (taskNum === 1 ? results.task1Prompt : results.writingPrompt) || '';
      const minWords = taskNum === 1 ? 30 : 50;
      const wc = essayText.trim() ? essayText.trim().split(/\s+/).filter(Boolean).length : 0;
      if (!taskPrompt.trim() || wc < minWords) return;

      try {
        const res = await fetch('/api/evaluate-writing', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            essayText,
            prompt: taskPrompt,
            testType: taskNum === 1 ? 'task1' : 'task2',
            task1VisualData: taskNum === 1 ? results.task1VisualData || undefined : undefined,
            visualSummary: taskNum === 1 && task1VisualSummary ? task1VisualSummary : undefined,
            task1BulletPoints:
              taskNum === 1
                ? results.task1BulletPoints || results.task1VisualData?.bulletPoints || undefined
                : undefined,
            task1LetterType: taskNum === 1 ? results.task1VisualData?.letterType || undefined : undefined
          })
        });
        if (!res.ok || cancelled) return;

        const data = await res.json();
        if (cancelled || !data || data.assessmentStatus === 'insufficient_evidence') return;

        const verifiedModel = verifyModelAnswerMatchesTask({
          modelAnswer: data.modelAnswerBand9 || data.betterAnswerBand8 || null,
          taskPrompt,
          taskType: taskNum === 1 ? 'task1' : 'task2',
          visualDataSummary: taskNum === 1 ? task1VisualSummary : undefined,
          bulletPoints:
            taskNum === 1
              ? results.task1BulletPoints || results.task1VisualData?.bulletPoints || undefined
              : undefined
        });

        const normalizedLineCorrections = normalizeLineByLineCorrections({
          lineByLineCorrections: data.lineByLineCorrections,
          sentenceUpgrades: data.sentenceUpgrades,
          grammaticalErrors: data.grammaticalErrors,
          vocabUpgrades: data.vocabUpgrades,
          essayText,
          taskType: taskNum === 1 ? 'task1' : 'task2'
        });

        const cleanVocab: WritingVocabUpgrade[] = Array.isArray(data.vocabUpgrades)
          ? data.vocabUpgrades
              .filter(
                (v: any) =>
                  v &&
                  typeof v.original === 'string' &&
                  typeof v.upgraded === 'string' &&
                  v.original.trim() &&
                  v.upgraded.trim()
              )
              .map((v: any) => ({
                original: v.original.trim(),
                upgraded: v.upgraded.trim(),
                explanation:
                  typeof v.explanation === 'string' && v.explanation.trim()
                    ? v.explanation.trim()
                    : 'Upgrades conversational phrasing to formal Band 8.5+ academic lexis.'
              }))
          : [];

        if (!cancelled) {
          setLiveTaskFeedback((prev) => ({
            ...prev,
            [taskNum]: {
              modelAnswerBand9: verifiedModel,
              lineByLineCorrections: normalizedLineCorrections,
              vocabUpgrades: cleanVocab
            }
          }));
        }
      } catch {
        // Silent fallback: keep deterministic line-by-line corrections and verified candidate model (or hide exemplar)
      }
    };

    void enrichTask(1);
    void enrichTask(2);

    return () => {
      cancelled = true;
    };
  }, [
    results.task1Essay,
    results.task2Essay,
    results.task1Prompt,
    results.writingPrompt,
    results.task1VisualData,
    results.task1BulletPoints,
    task1VisualSummary
  ]);

  const activeTaskAudit = selectedAuditTask === 1 ? writingEval.task1Audit : writingEval.task2Audit;
  const activeTaskPrompt =
    (selectedAuditTask === 1 ? results.task1Prompt : results.writingPrompt) || '';
  const activeEssayText =
    (selectedAuditTask === 1 ? results.task1Essay : results.task2Essay) || '';
  const activeLiveFeedback = liveTaskFeedback[selectedAuditTask];

  const verifiedFallbackExemplarText = React.useMemo(() => {
    const candidate =
      activeTaskAudit.exemplarModelAnswer?.essay ||
      (selectedAuditTask === 1 ? results.task1ModelCandidate : results.task2ModelCandidate) ||
      null;
    return verifyModelAnswerMatchesTask({
      modelAnswer: candidate,
      taskPrompt: activeTaskPrompt,
      taskType: selectedAuditTask === 1 ? 'task1' : 'task2',
      visualDataSummary: selectedAuditTask === 1 ? task1VisualSummary : undefined,
      bulletPoints:
        selectedAuditTask === 1
          ? results.task1BulletPoints || results.task1VisualData?.bulletPoints || undefined
          : undefined
    });
  }, [
    activeTaskAudit.exemplarModelAnswer,
    selectedAuditTask,
    results.task1ModelCandidate,
    results.task2ModelCandidate,
    activeTaskPrompt,
    task1VisualSummary,
    results.task1BulletPoints,
    results.task1VisualData
  ]);

  const resolvedExemplarEssay =
    activeLiveFeedback?.modelAnswerBand9 || verifiedFallbackExemplarText || null;

  const resolvedExemplarHighlights = React.useMemo(() => {
    if (!resolvedExemplarEssay) return [];
    const highlights = activeTaskAudit.exemplarModelAnswer?.highlights || [];
    // Only display highlights whose phrases appear inside the active verified exemplar
    return highlights.filter((hl) =>
      resolvedExemplarEssay.toLowerCase().includes(hl.phrase.toLowerCase())
    );
  }, [resolvedExemplarEssay, activeTaskAudit.exemplarModelAnswer]);

  const mergedLineCorrections = React.useMemo(() => {
    return normalizeLineByLineCorrections({
      lineByLineCorrections: [
        ...(activeLiveFeedback?.lineByLineCorrections || []),
        ...(activeTaskAudit.lineByLineCorrections || [])
      ],
      essayText: activeEssayText,
      taskType: selectedAuditTask === 1 ? 'task1' : 'task2'
    });
  }, [activeLiveFeedback, activeTaskAudit.lineByLineCorrections, activeEssayText, selectedAuditTask]);

  const mergedVocabUpgrades = React.useMemo(() => {
    const dedup = new Map<string, WritingVocabUpgrade>();
    const combined = [
      ...(activeLiveFeedback?.vocabUpgrades || []),
      ...(activeTaskAudit.vocabUpgrades || [])
    ];
    for (const item of combined) {
      if (!item?.original || !item?.upgraded) continue;
      const key = item.original.trim().toLowerCase();
      if (!dedup.has(key)) {
        dedup.set(key, item);
      }
    }
    return Array.from(dedup.values()).slice(0, 8);
  }, [activeLiveFeedback, activeTaskAudit.vocabUpgrades]);

  const totalQuestions = questions.length;
  let correctCount = 0;

  const checkQuestionCorrect = (q: QuestionItem) => {
    const raw = (userAnswers[q.id] || '').trim();
    if (!raw) return false;
    return isAnswerCorrect(q as any, raw);
  };

  questions.forEach((q) => {
    if (checkQuestionCorrect(q)) {
      correctCount++;
    }
  });

  const accuracyPercent = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
  // Per-skill bands averaged (never scale 80 L+R questions to /40).
  const skillBands = (['listening','reading'] as const).map((sk) => {
    const qs = questions.filter((q:any)=>q.section===sk);
    return qs.length ? calculateEstimatedPracticeBand(qs.filter(checkQuestionCorrect).length, qs.length).band : null;
  }).filter((b): b is number => b !== null);
  const objectiveBand = skillBands.length ? Math.round((skillBands.reduce((a,b)=>a+b,0)/skillBands.length)*2)/2 : null;
  const { cefr } = calculateEstimatedPracticeBand(correctCount, totalQuestions);
  const estimatedBand =
    results.overallBand && results.overallBand > 0
      ? roundIELTSBand(results.overallBand)
      : null;

  // Question Categories Grouping for Weakness Radar
  const categoryStats: Record<string, { total: number; correct: number; questions: QuestionItem[] }> = {};

  questions.forEach((q) => {
    const cat = q.type || 'General Format';
    if (!categoryStats[cat]) {
      categoryStats[cat] = { total: 0, correct: 0, questions: [] };
    }
    categoryStats[cat].total++;
    categoryStats[cat].questions.push(q);

    if (checkQuestionCorrect(q)) {
      categoryStats[cat].correct++;
    }
  });

  // Identify Weakest Category
  let weakestCategory = '';
  let lowestAccuracy = 101;

  Object.entries(categoryStats).forEach(([catName, stat]) => {
    const acc = (stat.correct / stat.total) * 100;
    if (acc < lowestAccuracy) {
      lowestAccuracy = acc;
      weakestCategory = catName;
    }
  });

  // Filter questions for the review list
  const filteredQuestions = questions.filter((q) => {
    const isCorrect = checkQuestionCorrect(q);

    if (filterMode === 'correct') return isCorrect;
    if (filterMode === 'incorrect') return !isCorrect;
    return true;
  });

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s.toString().padStart(2, '0')}s`;
  };

  const handleToggleLang = (qId: number) => {
    setLangPreference((prev) => {
      const current = prev[qId] || globalLang;
      return { ...prev, [qId]: current === 'en' ? 'bn' : 'en' };
    });
  };

  const handleGlobalLangToggle = (lang: 'en' | 'bn') => {
    setGlobalLang(lang);
    const updated: Record<number, 'en' | 'bn'> = {};
    questions.forEach((q) => {
      updated[q.id] = lang;
    });
    setLangPreference(updated);
  };

  const handleSaveQuestionToVault = (q: QuestionItem) => {
    const userVal = (userAnswers[q.id] || '').trim() || '(Unanswered)';
    addMistake({
      module: activeSkill === 'listening' ? 'listening' : activeSkill === 'reading' ? 'reading' : 'writing',
      questionType: q.type || 'CD-IELTS Item',
      title: `Q${q.id}: ${q.prompt}`,
      userAnswer: userVal,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation || 'Review the practice distractor cue.',
      trapExplanationBn: getBilingualBengaliTrapExplanation(q),
      sourceContext: testTitle
    });
    setSavedToVaultIds((prev) => new Set(prev).add(q.id));
    onShowToast(`Queued Q${q.id} into Daily Sprint & Mistake Vault`);
  };

  const handleSaveAllIncorrectToVault = () => {
    let added = 0;
    questions.forEach((q) => {
      const isCorrect = checkQuestionCorrect(q);
      if (!isCorrect && !savedToVaultIds.has(q.id)) {
        addMistake({
          module: activeSkill === 'listening' ? 'listening' : activeSkill === 'reading' ? 'reading' : 'writing',
          questionType: q.type || 'CD-IELTS Item',
          title: `Q${q.id}: ${q.prompt}`,
          userAnswer: (userAnswers[q.id] || '').trim() || '(Unanswered)',
          correctAnswer: q.correctAnswer,
          explanation: q.explanation || 'Review the practice distractor cue.',
          trapExplanationBn: getBilingualBengaliTrapExplanation(q),
          sourceContext: testTitle
        });
        added++;
      }
    });
    if (added > 0) {
      const nextSet = new Set(savedToVaultIds);
      questions.forEach((q) => nextSet.add(q.id));
      setSavedToVaultIds(nextSet);
      onShowToast(`Sent ${added} missed item${added > 1 ? 's' : ''} to Daily Sprint & Vault`);
    } else {
      onShowToast('All missed items are already queued in your Daily Sprint & Vault');
    }
  };

  return (
    <div className="min-h-dvh w-full bg-slate-950 text-slate-100 p-4 sm:p-6 lg:p-8 space-y-8 font-sans">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-blue-400 uppercase tracking-widest">
            <Sparkles className="w-4 h-4 text-blue-400" />
            BandSprint · PSYCHOMETRIC PERFORMANCE REPORT
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white">
            Exam Performance & Diagnostic Report
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Candidate: <span className="text-white font-bold">{candidateName}</span> · {testTitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {totalQuestions - correctCount > 0 && (
            <button
              onClick={handleSaveAllIncorrectToVault}
              className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Brain className="w-4 h-4 text-amber-400" />
              <span>Send {totalQuestions - correctCount} Missed Items to Daily Sprint</span>
            </button>
          )}
          <button
            onClick={() => setShowTRFModal(true)}
            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs transition flex items-center gap-1.5 cursor-pointer shadow-md"
            title="View & Download Practice Test Report Form (TRF)"
          >
            <Award className="w-4 h-4 text-slate-950" />
            <span>Practice TRF Report</span>
          </button>
          <button
            onClick={() => setShowPrintableReport(true)}
            className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
            title="Open printable BandSprint Practice Score Report (PDF)"
          >
            <Printer className="w-4 h-4 text-emerald-400" />
            <span>Practice Score Report (PDF)</span>
          </button>
          <button
            onClick={onRetake}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition flex items-center gap-2 cursor-pointer shadow-sm"
          >
            <RotateCcw className="w-4 h-4 text-blue-400" />
            <span>Retake Test</span>
          </button>
          <button
            onClick={onBackToDashboard}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition flex items-center gap-2 cursor-pointer shadow-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Dashboard</span>
          </button>
        </div>
      </div>

      {/* SECTION 1: ESTIMATED PRACTICE BAND SCORE CARD */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900/90 to-blue-950/80 border-2 border-blue-500/30 p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Background Decorative Seals */}
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -ml-16 -mb-16 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-wrap items-center justify-between gap-6 relative z-10">
          {/* Certificate Title & Candidate info */}
          <div className="space-y-3 max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
              IELTS-style rounding (.25 → .5, .75 → next whole) · Practice estimate
            </div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white font-serif">
              Statement of Results
            </h2>
            <p className="text-[11px] text-slate-400">Practice estimate only — not an official IELTS score.</p>
            <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-xs text-slate-300 font-mono min-[420px]:grid-cols-2 [&>*]:min-w-0">
              <div>
                <span className="text-slate-500 block">Candidate:</span>
                <span className="font-bold text-white text-sm">{candidateName}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Test Module:</span>
                <span className="font-bold text-white text-sm truncate block max-w-xs">{testTitle}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Practice Reference:</span>
                <span className="font-bold text-blue-400">{testSetId}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Time Taken:</span>
                <span className="font-bold text-white">{formatTime(timeElapsedSec)}</span>
              </div>
            </div>
          </div>

          {/* Estimated Band Badge */}
          <div className="flex flex-col items-center justify-center p-6 rounded-2xl bg-slate-950/80 border border-blue-500/40 text-center space-y-2 w-full min-w-0 shadow-inner sm:w-auto sm:min-w-[200px]">
            <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-widest">
              {estimatedBand !== null ? 'Overall Estimated Band' : 'Objective Practice Score'}
            </span>
            <div className="text-5xl sm:text-6xl font-black text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-indigo-300 to-amber-300 font-mono">
              {(estimatedBand ?? objectiveBand) !== null
                ? `Band ${(estimatedBand ?? objectiveBand)!.toFixed(1)}`
                : 'Band N/A'}
            </div>
            <span className="px-3 py-1 rounded-lg bg-blue-500/20 text-blue-300 border border-blue-500/30 text-xs font-bold font-mono">
              {cefr}
            </span>
          </div>
        </div>

        {/* Stats Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-800/80 relative z-10 text-center">
          <div className="p-3.5 rounded-2xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono text-slate-400 uppercase block mb-1">Listening / Reading Marks</span>
            <span className="text-xl font-black text-white font-mono">{correctCount} / {totalQuestions}</span>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono text-slate-400 uppercase block mb-1">Objective Accuracy</span>
            <span className={`text-xl font-black font-mono ${accuracyPercent >= 80 ? 'text-emerald-400' : accuracyPercent >= 60 ? 'text-blue-400' : 'text-amber-400'}`}>
              {accuracyPercent}%
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono text-slate-400 uppercase block mb-1">Writing Band (Weighted)</span>
            <span className="text-xl font-black text-amber-300 font-mono">
              {(writingEval.overallWritingBand || results.writingBand) ? `Band ${(writingEval.overallWritingBand || results.writingBand)!.toFixed(1)}` : 'Unassessed'}
            </span>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono text-slate-400 uppercase block mb-1">Speaking Profile</span>
            <span className="text-xl font-black text-emerald-400 font-mono">
              {writingEval.speakingAudit.isAssessed ? `Band ${writingEval.speakingAudit.overallSpeakingBand.toFixed(1)}` : 'Unassessed'}
            </span>
          </div>
        </div>
      </div>

      {/* SECTION 1B: CRITERION-BASED STRUCTURAL ESTIMATE (not AI examiner) & SIDE-BY-SIDE EXAMINER AUDIT */}
      <div className="p-6 sm:p-8 rounded-3xl bg-slate-900 border border-slate-800 space-y-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-400 uppercase tracking-wider">
              <Award className="w-4 h-4" />
              Practice Set 4-Criterion Assessment Engine
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-white">
              Writing & Speaking Criterion-Based Examiner Audit
            </h3>
            <p className="text-xs text-slate-400">
              Evaluated on the 0.0–9.0 scale in 0.5 increments with statutory word-count & memorized-template penalty enforcement.
            </p>
          </div>

          <div className="flex items-center gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800 text-xs font-mono">
            <button
              onClick={() => setSelectedAuditTask(1)}
              className={`px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                selectedAuditTask === 1 ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Writing Task 1 ({writingEval.task1Audit.wordCount}/150w)
            </button>
            <button
              onClick={() => setSelectedAuditTask(2)}
              className={`px-3.5 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                selectedAuditTask === 2 ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Writing Task 2 ({writingEval.task2Audit.wordCount}/250w)
            </button>
          </div>
        </div>

        {/* 4 Criterion Sub-Score Cards for Active Writing Task */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {activeTaskAudit.criteria.map((crit) => (
            <div
              key={crit.code}
              className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 flex flex-col justify-between space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-slate-300">{crit.label}</span>
                <span className="px-2.5 py-1 rounded-lg bg-blue-500/20 border border-blue-500/40 text-blue-300 font-mono font-black text-sm">
                  {crit.band.toFixed(1)}
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">{crit.justification}</p>
            </div>
          ))}
        </div>

        {/* Strict Penalty Alerts (Under-length or Memorized Content) */}
        {(activeTaskAudit.isUnderLength || activeTaskAudit.isMemorizedOrOffTopic) && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <span className="font-bold text-rose-200 uppercase font-mono block">
                  Statutory Examiner Penalty Triggered (Task {activeTaskAudit.taskNumber})
                </span>
                {activeTaskAudit.isUnderLength && (
                  <p className="text-rose-300">
                    • <strong>Under-Length Script Penalty (-{activeTaskAudit.underLengthPenalty.toFixed(1)} Band on {activeTaskAudit.taskNumber === 1 ? 'TA' : 'TR'}):</strong> Submitted {activeTaskAudit.wordCount} words against the mandatory {activeTaskAudit.minWordsRequired}-word threshold.
                  </p>
                )}
                {activeTaskAudit.isMemorizedOrOffTopic && activeTaskAudit.memorizedReason && (
                  <p className="text-rose-300">
                    • <strong>Memorized Template / Tangential Content Flag:</strong> {activeTaskAudit.memorizedReason}
                  </p>
                )}
              </div>
            </div>
            <span className="px-3 py-1 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 font-mono font-bold text-xs">
              Task {activeTaskAudit.taskNumber} Final: Band {activeTaskAudit.finalBand.toFixed(1)}
            </span>
          </div>
        )}

        {/* Side-by-Side Examiner Audit Card */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* LEFT: Candidate's Submitted Response with Interactive Highlight Tags */}
          <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col justify-between space-y-4">
            <div className="space-y-2 border-b border-slate-800 pb-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold uppercase text-blue-400">
                  Candidate Submitted Script · Task {selectedAuditTask}
                </span>
                <span className="text-xs font-mono text-slate-400">
                  Word Count: <strong className="text-white">{activeTaskAudit.wordCount}</strong> / {activeTaskAudit.minWordsRequired} min
                </span>
              </div>
              {/* Legend for Interactive Highlights */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
                  ■ Green: Sophisticated Lexis / Collocation
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300">
                  ■ Red: Grammar / Spelling / Register Slip
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300">
                  ■ Amber: Mechanical Connector / Cliché
                </span>
              </div>
            </div>

            <div className="text-sm leading-relaxed font-serif text-slate-200 whitespace-pre-wrap min-h-[220px] max-h-[380px] overflow-y-auto pr-1">
              {activeTaskAudit.annotatedSegments.map((seg, idx) => {
                if (seg.type === 'normal') {
                  return <span key={idx}>{seg.text}</span>;
                }
                const badgeStyle =
                  seg.type === 'lexis_sophisticated'
                    ? 'bg-emerald-500/25 text-emerald-200 border-b-2 border-emerald-400'
                    : seg.type === 'grammar_error'
                    ? 'bg-rose-500/25 text-rose-200 border-b-2 border-rose-400'
                    : 'bg-amber-500/25 text-amber-200 border-b-2 border-amber-400';

                return (
                  <mark
                    key={idx}
                    onClick={() => setActiveSegmentTooltip(seg)}
                    className={`${badgeStyle} px-1 py-0.5 rounded-xs cursor-pointer transition hover:opacity-90`}
                    title={`${seg.tooltip || ''}${seg.correction ? ` → Suggestion: ${seg.correction}` : ''}`}
                  >
                    {seg.text}
                  </mark>
                );
              })}
            </div>

            {activeSegmentTooltip && (
              <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 text-xs space-y-1">
                <div className="flex items-center justify-between font-mono font-bold">
                  <span className="text-amber-300">Examiner Annotation: "{activeSegmentTooltip.text}"</span>
                  <button
                    onClick={() => setActiveSegmentTooltip(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
                <p className="text-slate-300">{activeSegmentTooltip.tooltip}</p>
                {activeSegmentTooltip.correction && (
                  <p className="text-emerald-400 font-mono">
                    Recommended Revision: {activeSegmentTooltip.correction}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* RIGHT: Criterion-by-Criterion Examiner Justification & Speaking Matrix */}
          <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <span className="text-xs font-mono font-bold uppercase text-amber-400">
                Examiner Criterion-by-Criterion Justification
              </span>
              <span className="text-xs font-mono font-bold text-white">
                Task {selectedAuditTask} Score: Band {activeTaskAudit.finalBand.toFixed(1)}
              </span>
            </div>

            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {activeTaskAudit.criteria.map((crit) => (
                <div key={crit.code} className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-mono font-bold">
                    <span className="text-white">{crit.label}</span>
                    <span className="text-blue-400">Band {crit.band.toFixed(1)}</span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">{crit.justification}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <div className="space-y-1">
                      <span className="text-[10px] font-mono uppercase text-emerald-400 block">Strengths:</span>
                      {crit.strengths.map((s, i) => (
                        <div key={i} className="text-slate-300 flex items-start gap-1">
                          <span className="text-emerald-400">+</span>
                          <span>{s}</span>
                        </div>
                      ))}
                    </div>
                    {crit.weaknesses.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-mono uppercase text-rose-400 block">Target Fixes:</span>
                        {crit.weaknesses.map((w, i) => (
                          <div key={i} className="text-slate-300 flex items-start gap-1">
                            <span className="text-rose-400">!</span>
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Speaking 4-Criterion Breakdown Summary */}
              <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/30 space-y-2 text-xs">
                <div className="flex items-center justify-between font-mono font-bold text-indigo-300">
                  <span>Speaking 4-Criterion Rubric Profile</span>
                  <span>
                    {writingEval.speakingAudit.isAssessed && writingEval.speakingAudit.overallSpeakingBand > 0
                      ? `Band ${writingEval.speakingAudit.overallSpeakingBand.toFixed(1)}`
                      : 'Unassessed'}
                  </span>
                </div>
                {writingEval.speakingAudit.isAssessed && writingEval.speakingAudit.overallSpeakingBand > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center font-mono pt-1">
                    <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                      <span className="text-[10px] text-slate-400 block">Fluency (FC)</span>
                      <span className="font-bold text-white">{writingEval.speakingAudit.fcBand.toFixed(1)}</span>
                    </div>
                    <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                      <span className="text-[10px] text-slate-400 block">Lexical (LR)</span>
                      <span className="font-bold text-white">{writingEval.speakingAudit.lrBand.toFixed(1)}</span>
                    </div>
                    <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                      <span className="text-[10px] text-slate-400 block">Grammar (GRA)</span>
                      <span className="font-bold text-white">{writingEval.speakingAudit.graBand.toFixed(1)}</span>
                    </div>
                    <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                      <span className="text-[10px] text-slate-400 block">Pronun. (P)</span>
                      <span className="font-bold text-white">{writingEval.speakingAudit.pBand.toFixed(1)}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-400 text-[11px] leading-relaxed">
                    Speaking is not assessed from Writing responses. Complete the Speaking module with recorded audio for an authentic Speaking band score.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Vocabulary Upgrades Section (Maintains LR Upgrade Visibility) */}
        {mergedVocabUpgrades.length > 0 && (
          <div
            data-testid="mock-writing-vocab-upgrades"
            className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-400 block">
                  Lexical Resource Upgrades · Task {selectedAuditTask}
                </span>
                <h4 className="text-base font-black text-white">
                  Vocabulary Upgrades (Original → Band 8.5+ Academic Register)
                </h4>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {mergedVocabUpgrades.length} upgrade{mergedVocabUpgrades.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {mergedVocabUpgrades.map((upg, idx) => (
                <div
                  key={`vocab-upg-${idx}`}
                  className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1.5 text-xs"
                >
                  <div className="text-rose-300 line-through font-mono text-[11px]">
                    "{upg.original}"
                  </div>
                  <div className="text-emerald-300 font-bold">
                    → "{upg.upgraded}"
                  </div>
                  <p className="text-slate-400 leading-relaxed text-[11px]">{upg.explanation}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Line-by-Line Corrections (Every Sentence Losing Marks: Student Sentence -> Corrected Version + One-Line Reason) */}
        {mergedLineCorrections.length > 0 && (
          <div
            data-testid="mock-writing-line-by-line-corrections"
            className="p-5 sm:p-6 rounded-2xl bg-slate-950 border border-slate-800 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-400 block">
                  Line-by-Line Corrections · Task {selectedAuditTask}
                </span>
                <h4 className="text-base font-black text-white">
                  Every Sentence Losing Marks — Original, Correction &amp; Reason
                </h4>
              </div>
              <span className="text-xs font-mono font-semibold tabular-nums text-slate-400">
                {mergedLineCorrections.length} sentence{mergedLineCorrections.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="space-y-3">
              {mergedLineCorrections.map((item, idx) => (
                <div
                  key={item.id || `mock-lbl-${idx}`}
                  className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold text-slate-400">
                      Line #{idx + 1}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-blue-500/20 border border-blue-500/30 text-blue-300 text-[10px] font-mono font-bold uppercase tracking-wider">
                      {item.criterion}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3 rounded-lg bg-rose-950/35 border border-rose-500/30 space-y-1">
                      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-rose-300">
                        Your Sentence
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {item.studentSentence}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/30 space-y-1">
                      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-300">
                        Corrected Version
                      </div>
                      <p className="text-xs text-white font-medium leading-relaxed">
                        {item.correctedSentence}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    <span className="font-bold text-emerald-300 mr-1.5">Reason:</span>
                    {item.oneLineReason}
                  </p>
                  {Array.isArray(item.changes) && item.changes.length > 1 && (
                    <div className="pt-2 border-t border-slate-800 space-y-1.5">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 block">
                        Itemized Fixes ({item.changes.length}):
                      </span>
                      <ul className="space-y-1">
                        {item.changes.map((ch, cIdx) => (
                          <li key={`mock-lbl-ch-${idx}-${cIdx}`} className="text-[11px] text-slate-300 flex flex-wrap items-baseline gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-mono text-[9px] font-bold">
                              {ch.criterion}
                            </span>
                            <span className="line-through text-rose-300">"{ch.original}"</span>
                            <span className="text-emerald-300 font-semibold">→ "{ch.corrected}"</span>
                            <span className="text-slate-400">— {ch.oneLineReason}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AI Model Answer (Band 9 target, not examiner-verified) Card (Task-Matched Only — Hidden If Unavailable or Off-Topic) */}
        {resolvedExemplarEssay && (
          <div
            data-testid="mock-writing-band9-model-section"
            className="p-6 rounded-2xl bg-gradient-to-br from-slate-950 to-blue-950/40 border border-blue-500/30 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <h4 className="text-base font-black text-white">
                  AI Model Response (Band 9 target, not examiner-verified) · Task {selectedAuditTask}
                </h4>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-xs font-mono font-bold">
                Task-Matched Exemplar ({resolvedExemplarEssay.trim().split(/\s+/).filter(Boolean).length} words)
              </span>
            </div>

            <p className="text-sm font-serif leading-relaxed text-slate-200 whitespace-pre-line">
              {resolvedExemplarEssay}
            </p>

            {resolvedExemplarHighlights.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                {resolvedExemplarHighlights.map((hl, i) => (
                  <div key={i} className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1 text-xs">
                    <span className="text-[10px] font-mono font-bold uppercase text-emerald-400 block">
                      {hl.category === 'structure'
                        ? 'Structural Feature'
                        : hl.category === 'collocation'
                        ? 'C2 Academic Collocation'
                        : 'Syntactic Range'}
                    </span>
                    <p className="font-serif italic text-white">"{hl.phrase}"</p>
                    <p className="text-slate-400 text-[11px]">{hl.note}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECTION 2: DIAGNOSTIC WEAKNESS RADAR & SPRINT RECOMMENDATIONS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Category Accuracy Breakdown (2 cols) */}
        <div className="lg:col-span-2 p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-5 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Target className="w-5 h-5 text-blue-400" />
              <h3 className="text-lg font-bold text-white">Diagnostic Category Performance</h3>
            </div>
            <span className="text-xs font-mono text-slate-400">
              {Object.keys(categoryStats).length} Formats Analyzed
            </span>
          </div>

          <div className="space-y-4">
            {Object.entries(categoryStats).map(([catName, stat]) => {
              const acc = Math.round((stat.correct / stat.total) * 100);
              const isStrong = acc >= 80;
              const isModerate = acc >= 60 && acc < 80;

              return (
                <div key={catName} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="font-bold text-slate-200">{catName}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-400">
                        {stat.correct} / {stat.total} Correct
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          isStrong
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : isModerate
                            ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        }`}
                      >
                        {acc}%
                      </span>
                    </div>
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-1000 ${
                        isStrong ? 'bg-emerald-500' : isModerate ? 'bg-blue-500' : 'bg-rose-500'
                      }`}
                      style={{ width: `${acc}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Sprint Action Recommendation Card (1 col) */}
        <div className="p-6 rounded-3xl bg-gradient-to-br from-slate-900 to-indigo-950/80 border border-indigo-500/30 space-y-4 shadow-xl flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-mono font-bold uppercase tracking-wider">
              <Lightbulb className="w-4 h-4 fill-current" />
              Sprint Action Recommendation
            </div>
            <h3 className="text-xl font-black text-white">Targeted Weakness Focus</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Based on your psychometric response profile, your primary growth area is{' '}
              <span className="text-amber-300 font-bold underline">{weakestCategory || 'General Accuracy'}</span>.
            </p>

            <div className="p-4 rounded-2xl bg-slate-950/80 border border-indigo-500/30 space-y-2 text-xs">
              <span className="font-bold text-indigo-300 flex items-center gap-1.5 font-mono">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                Actionable Focus Tip:
              </span>
              <p className="text-slate-300 leading-relaxed font-serif italic">
                {weakestCategory.toLowerCase().includes('map') || weakestCategory.toLowerCase().includes('directional')
                  ? 'Focus on spatial prepositions and directional cues (e.g., "adjoining", "nestled behind", "opposite"). Track the speaker\'s starting anchor point continuously.'
                  : weakestCategory.toLowerCase().includes('self-correction') || weakestCategory.toLowerCase().includes('trap')
                  ? 'Watch out for distractor turn-around phrases like "actually", "Wait, no", or "please forgive me". Always record the final corrected answer.'
                  : weakestCategory.toLowerCase().includes('true') || weakestCategory.toLowerCase().includes('false')
                  ? 'Remember: FALSE means the text explicitly contradicts the statement. NOT GIVEN means zero evidence exists—do not assume outside facts.'
                  : 'Review distractor keywords carefully before submitting. Ensure your written answers strictly comply with word count limits.'}
              </p>
            </div>
          </div>

          <button
            onClick={onRetake}
            className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition cursor-pointer shadow-md inline-flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Launch Targeted Sprint Drill</span>
          </button>
        </div>
      </div>

      {/* SECTION 3: INTERACTIVE ANSWER REVIEW & BILINGUAL TRAP ANALYSIS */}
      <div className="p-6 sm:p-8 rounded-3xl bg-slate-900 border border-slate-800 space-y-6 shadow-xl">
        {/* Review Toolbar & Language Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1">
            <h3 className="text-xl font-black text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-blue-400" />
              Interactive Answer Key & Bilingual Trap Analysis
            </h3>
            <p className="text-xs text-slate-400">
              Review every item, locate answers in transcript, and toggle Bengali distractor explanations.
            </p>
          </div>

          {/* Filters & Global Bilingual Toggle */}
          <div className="flex items-center gap-3 flex-wrap">
            {/* Filter Mode */}
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-mono">
              <button
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer font-bold ${
                  filterMode === 'all' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                All ({totalQuestions})
              </button>
              <button
                onClick={() => setFilterMode('incorrect')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer font-bold ${
                  filterMode === 'incorrect' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Incorrect ({totalQuestions - correctCount})
              </button>
              <button
                onClick={() => setFilterMode('correct')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer font-bold ${
                  filterMode === 'correct' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Correct ({correctCount})
              </button>
            </div>

            {/* Global Language Toggle */}
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-mono">
              <span className="text-[10px] text-slate-500 px-2 flex items-center gap-1">
                <Globe className="w-3 h-3 text-blue-400" /> Explanations:
              </span>
              <button
                onClick={() => handleGlobalLangToggle('en')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  globalLang === 'en' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                🇬🇧 English
              </button>
              <button
                onClick={() => handleGlobalLangToggle('bn')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  globalLang === 'bn' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                🇧🇩 বাংলা
              </button>
            </div>
          </div>
        </div>

        {/* Question Items Review Grid */}
        <div className="space-y-4">
          {filteredQuestions.map((q) => {
            const userVal = (userAnswers[q.id] || '').trim();
            const isCorrect = checkQuestionCorrect(q);
            const lang = langPreference[q.id] || globalLang;
            const isExpanded = expandedQuestionId === q.id;

            return (
              <div
                key={q.id}
                className={`p-5 rounded-2xl border transition-all duration-200 space-y-4 ${
                  isCorrect
                    ? 'bg-slate-950/60 border-slate-800 hover:border-emerald-500/40'
                    : 'bg-slate-950/80 border-rose-500/30 hover:border-rose-500/50'
                }`}
              >
                {/* Item Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono font-black text-xs text-white ${
                        isCorrect ? 'bg-emerald-600' : 'bg-rose-600'
                      }`}
                    >
                      {q.id}
                    </span>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      {q.type}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Save to Vault Button */}
                    {!isCorrect && (
                      <button
                        onClick={() => handleSaveQuestionToVault(q)}
                        disabled={savedToVaultIds.has(q.id)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold transition flex items-center gap-1 cursor-pointer ${
                          savedToVaultIds.has(q.id)
                            ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-300'
                            : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/30 text-amber-300'
                        }`}
                      >
                        <BookmarkPlus className="w-3 h-3" />
                        <span>{savedToVaultIds.has(q.id) ? 'Queued in Sprint & Vault' : '+ Daily Sprint & Vault'}</span>
                      </button>
                    )}

                    {/* Bilingual Toggle Button */}
                    <button
                      onClick={() => handleToggleLang(q.id)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-mono font-bold text-slate-300 transition flex items-center gap-1 cursor-pointer"
                    >
                      <Globe className="w-3 h-3 text-blue-400" />
                      <span>{lang === 'en' ? 'Switch to 🇧🇩 বাংলা' : 'Switch to 🇬🇧 English'}</span>
                    </button>

                    {/* Locate in Transcript Button */}
                    {(listeningScript || readingPassage) && (
                      <button
                        onClick={() => {
                          setLocatedQuestion(q);
                          onShowToast(`Highlighting answer location for Question ${q.id}`);
                        }}
                        className="px-3 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-300 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Locate in {activeSkill === 'listening' ? 'Transcript' : 'Passage'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Question Prompt */}
                <p className="text-sm sm:text-base font-semibold text-slate-100 font-serif">
                  {q.prompt}
                </p>

                {/* Candidate Input vs Correct Answer */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                  {/* Candidate Input */}
                  <div
                    className={`p-3 rounded-xl border flex items-center justify-between ${
                      isCorrect
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                    }`}
                  >
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase">Your Answer:</span>
                      <span className="font-bold text-sm">{userVal || '(Unanswered)'}</span>
                    </div>
                    {isCorrect ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
                    )}
                  </div>

                  {/* Correct Answer */}
                  <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-200 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase">Correct Answer:</span>
                      <span className="font-bold text-sm text-emerald-300">{q.correctAnswer}</span>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  </div>
                </div>

                {/* Explanation Block (Bilingual English / Bengali) */}
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between font-mono font-bold text-slate-400">
                    <span className="flex items-center gap-1.5 text-amber-400">
                      <Sparkles className="w-3.5 h-3.5" />
                      {lang === 'bn' ? '🇧🇩 বাংলা ট্র্যাপ বিশ্লেষণ (Distractor Note)' : '🇬🇧 English Explanation'}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                      {lang === 'bn' ? 'Bengali Notes' : 'Practice Calibrated'}
                    </span>
                  </div>

                  <p className={`leading-relaxed ${lang === 'bn' ? 'text-emerald-300 font-sans text-sm' : 'text-slate-300 font-serif'}`}>
                    {lang === 'bn' ? getBilingualBengaliTrapExplanation(q) : q.explanation}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* LOCATE IN TRANSCRIPT / PASSAGE DRAWER MODAL */}
      {locatedQuestion && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-3xl w-full max-h-[85vh] flex flex-col space-y-4 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-blue-400" />
                <h3 className="text-lg font-bold text-white">
                  Answer Location · Question {locatedQuestion.id}
                </h3>
              </div>
              <button
                onClick={() => setLocatedQuestion(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs sm:text-sm text-slate-300 font-serif leading-relaxed">
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-200 font-mono text-xs">
                <span className="font-bold text-white block mb-0.5">Question Prompt:</span>
                "{locatedQuestion.prompt}" — <span className="text-emerald-400 font-bold">Answer: {locatedQuestion.correctAnswer}</span>
              </div>

              {activeSkill === 'listening' && listeningScript ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 font-serif text-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono text-slate-400 uppercase font-bold">
                      Full Audio Transcript Excerpt (Click any line for British RP Audio):
                    </span>
                    <button
                      onClick={() => speakBritish(locatedQuestion.correctAnswer, { rate: 0.92 })}
                      className="px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-300 text-[11px] font-mono font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>Pronounce "{locatedQuestion.correctAnswer}"</span>
                    </button>
                  </div>
                  <div className="whitespace-pre-line leading-relaxed space-y-1">
                    {listeningScript.split('\n').map((line, idx) => {
                      const isTarget = line.toLowerCase().includes(locatedQuestion.correctAnswer.toLowerCase()) ||
                        line.toLowerCase().includes(locatedQuestion.prompt.toLowerCase().slice(0, 15));
                      return (
                        <div
                          key={idx}
                          onClick={() => {
                            if (line.trim()) {
                              speakBritish(line.replace(/^[A-Za-z\s]+:\s*/, ''), { rate: 0.94 });
                            }
                          }}
                          className={`p-2 rounded-lg transition cursor-pointer flex items-start justify-between gap-2 ${
                            isTarget
                              ? 'bg-amber-500/20 text-amber-200 border-l-4 border-amber-400 font-bold'
                              : 'hover:bg-slate-900'
                          }`}
                        >
                          <span>{line}</span>
                          {line.trim() && (
                            <Volume2 className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-1 opacity-75 hover:opacity-100" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : activeSkill === 'reading' && readingPassage ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 font-serif text-slate-200">
                  <span className="text-xs font-mono text-slate-400 block uppercase font-bold">Reading Passage Excerpt:</span>
                  <div className="whitespace-pre-line leading-relaxed">
                    {readingPassage.split('\n\n').map((para, idx) => {
                      const isTarget = para.toLowerCase().includes(locatedQuestion.correctAnswer.toLowerCase()) ||
                        para.toLowerCase().includes(locatedQuestion.prompt.toLowerCase().slice(0, 15));
                      return (
                        <p
                          key={idx}
                          className={`p-2 rounded transition mb-2 ${
                            isTarget ? 'bg-amber-500/20 text-amber-200 border-l-4 border-amber-400 font-bold' : ''
                          }`}
                        >
                          {para}
                        </p>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-slate-400 italic">No transcript or passage excerpt available for this item.</p>
              )}
            </div>

            <div className="pt-2 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => setLocatedQuestion(null)}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer"
              >
                Close Location View
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Practice Test Report Form (TRF) Modal */}
      <SprintTRFModal
        isOpen={showTRFModal}
        onClose={() => setShowTRFModal(false)}
        data={{
          candidateName,
          testTitle,
          listeningBand: results.listeningBand ?? null,
          readingBand: results.readingBand ?? null,
          writingBand: results.writingBand ?? null,
          speakingBand: writingEval.speakingAudit?.overallSpeakingBand ?? null,
          overallBand: estimatedBand,
          examType: results.examType || 'partial_lrw',
          completedSkills: results.completedSkills || {
            listening: results.listeningTotal > 0,
            reading: results.readingTotal > 0,
            writing: true,
            speaking: false
          }
        }}
        onLaunchOSR={(mod) => {
          onShowToast(`One Skill Retake (OSR) unlocked for IELTS ${mod.toUpperCase()}. Restarting module session...`);
          onRetake();
        }}
      />

      {/* Editorial Printable Practice Score & Readiness Report (PDF) */}
      <PrintablePracticeReportModal
        isOpen={showPrintableReport}
        onClose={() => setShowPrintableReport(false)}
        latestMockOverride={{
          testTitle,
          overallBand: estimatedBand,
          listeningBand: results.listeningBand ?? null,
          readingBand: results.readingBand ?? null,
          writingBand: results.writingBand ?? null,
          speakingBand: writingEval.speakingAudit?.overallSpeakingBand ?? null
        }}
        onShowToast={onShowToast}
      />
    </div>
  );
};
