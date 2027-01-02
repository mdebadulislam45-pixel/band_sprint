import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  MessageSquareQuote,
  Lightbulb,
  Sparkles,
  PenTool,
  Mic,
  Award,
  Calendar,
  Layers,
  Globe,
  Sliders,
  FileText,
  Target,
  ArrowRight,
  Flame,
  LucideIcon
} from 'lucide-react';
import { audioManager } from '../../services/AudioManager';
import { loadDiagnosticResult } from '../../services/diagnosticResultStore';
import {
  ACADEMIC_COLLOCATION_COUNT,
  GRAMMAR_RULE_COUNT,
  MODEL_ANSWER_COUNT,
  MODEL_ANSWER_FULL_LENGTH_COUNT,
  SPELLING_TRAP_COUNT,
  VOCAB_ITEM_COUNT,
  IDIOM_LAB_COUNT,
  USEFUL_PHRASE_COUNT,
  SYNONYM_GROUP_COUNT,
  SENTENCE_STRUCTURE_COUNT
} from '../../utils/contentCounts';
import { QuestionTypeBanglaGuide } from '../learn/QuestionTypeBanglaGuide';
import { BilingualTipsAndTricksPanel } from '../learn/BilingualTipsAndTricksPanel';
import { getCurrentUser } from '../../utils/userStorage';
import { buildMistakeRescueQueue } from '../../utils/mistakeRescueQueue';
import { prefetchRoute } from '../../router/useAppRouter';
import { SynonymDailyCountSelector } from '../daily/SynonymDailyCountSelector';
import { SentenceStructureDailyCountSelector } from '../daily/SentenceStructureDailyCountSelector';
import {
  DAILY_SPRINT_SYNCED_EVENT,
  loadDailySprintProgress,
  saveDailySprintProgress,
  setSentenceStructureDailyCount,
  setSynonymDailyCount,
  type SentenceStructureDailyCount,
  type SynonymDailyCount
} from '../../utils/dailySprintProgressStore';

interface LearnItem {
  id: string;
  path: string;
  title: string;
  shortName: string;
  description: string;
  icon: LucideIcon;
  meta: string;
}

interface LearnPageProps {
  onNavigate: (path: string) => void;
  onShowToast?: (msg: string) => void;
}

const LEARN_CARD_ELEVATION_CLASS =
  'rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 shadow-2xs transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] transform-gpu hover:-translate-y-1 hover:border-[#0F4C45] dark:hover:border-[#F4A62A]/75 hover:shadow-[0_14px_28px_-10px_rgba(15,76,69,0.16)] dark:hover:shadow-[0_16px_32px_-12px_rgba(0,0,0,0.5)] motion-reduce:hover:translate-y-0 active:scale-[0.99]';

export const LearnPage: React.FC<LearnPageProps> = ({ onNavigate }) => {
  // Vocabulary is the heaviest Learn chunk and its first load timed
  // out to the loader's manual Retry (audit 6.6). Opening the Learn
  // hub is the intent signal: warm it at idle (prefetchRoute still
  // honours save-data/2G) so the tap lands on a cached chunk.
  useEffect(() => {
    const timer = window.setTimeout(() => prefetchRoute('/learn/vocabulary'), 600);
    return () => window.clearTimeout(timer);
  }, []);
  const diagnostic = loadDiagnosticResult();
  const [synonymDailyCount, setSynonymDailyCountState] = useState<SynonymDailyCount>(
    () => loadDailySprintProgress().synonymDailyCount
  );
  const [sentenceDailyCount, setSentenceDailyCountState] = useState<SentenceStructureDailyCount>(
    () => loadDailySprintProgress().sentenceStructureDailyCount
  );
  useEffect(() => {
    const sync = () => {
      const progress = loadDailySprintProgress();
      setSynonymDailyCountState(progress.synonymDailyCount);
      setSentenceDailyCountState(progress.sentenceStructureDailyCount);
    };
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, sync);
    window.addEventListener('bandsprint_cloud_sync_updated', sync);
    return () => {
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, sync);
      window.removeEventListener('bandsprint_cloud_sync_updated', sync);
    };
  }, []);
  const user = getCurrentUser();
  const rescueSummary = (() => {
    try {
      return buildMistakeRescueQueue();
    } catch {
      return {
        dueItems: [],
        allItems: [],
        countsBySource: { spelling: 0, reading_listening: 0, writing_grammar: 0 }
      };
    }
  })();

  const lexicalItems: LearnItem[] = [
    {
      id: 'daily-sprint',
      path: '/learn/daily-sprint',
      title: 'Daily Sprint',
      shortName: 'Daily Sprint',
      description: 'Timed Pomodoro sprints: daily quota pools (Vocab 20 · Idioms 10 · Phrases 10 · Spelling 40 · Grammar 6 · Synonyms 10 · Sentence structures 10 standard) with Bangla meanings + Mastery Exam.',
      icon: Target,
      meta: 'বাংলা + Exam'
    },
    {
      id: 'coaches',
      path: '/learn/coaches',
      title: 'Speaking Coaches',
      shortName: 'Speaking Coaches',
      description: 'AI speaking partners you can call, plus pronunciation heatmap, writing rewrite coach, reading speed, dictation/shadowing, Vault SRS queue, adaptive plan, speaking simulator, map & headings trainers.',
      icon: Target,
      meta: 'Speaking partners · Free'
    },
    {
      id: 'vocabulary',
      path: '/learn/vocabulary',
      title: 'Vocabulary (Word Meanings)',
      shortName: 'Vocabulary',
      description: 'Mostly B2–C1 words, phrases and idioms with Bangla meanings and spaced review.',
      icon: BookOpen,
      meta: `${VOCAB_ITEM_COUNT.toLocaleString()} items`
    },
    {
      id: 'phrases',
      path: '/learn/phrases',
      title: 'Useful Phrases',
      shortName: 'Useful Phrases',
      description: 'Useful phrases for essays & speaking — a separate set from the larger Vocabulary phrase bank.',
      icon: MessageSquareQuote,
      meta: `${USEFUL_PHRASE_COUNT} phrases`
    },
    {
      id: 'idioms',
      path: '/learn/idioms',
      title: 'Idioms (B1–C2)',
      shortName: 'Idioms',
      description: 'Natural English idiomatic expressions for Speaking Parts 2 & 3. Some also appear in the Vocabulary deck — counts overlap.',
      icon: Lightbulb,
      meta: `${IDIOM_LAB_COUNT} idioms · B1–C2`
    },
    {
      id: 'synonyms',
      path: '/learn/synonyms',
      title: 'Synonyms (Same-Meaning Words)',
      shortName: 'Synonyms',
      description: 'IELTS paraphrase groups with nuance, register, Bangla meanings and false-synonym traps. Daily Sprint: you choose 5–30 every day.',
      icon: Sparkles,
      meta: `${SYNONYM_GROUP_COUNT} groups · ${synonymDailyCount}/day`
    },
    {
      id: 'sentence-structures',
      path: '/learn/sentence-structures',
      title: 'Sentence Structures',
      shortName: 'Sentence Structures',
      description: 'Complex, conditional, passive, cleft and Task 1/2 patterns with Bangla explanations, punctuation/capital drills and typing practice. Daily Sprint: you choose 5–30 every day.',
      icon: PenTool,
      meta: `${SENTENCE_STRUCTURE_COUNT} patterns · ${sentenceDailyCount}/day`
    },
    {
      id: 'collocations',
      path: '/learn/collocations',
      title: 'Word Pairs (Collocations)',
      shortName: 'Word Pairs',
      description: 'Natural verb, adjective and noun pairings for academic writing and speaking.',
      icon: Sparkles,
      meta: `${ACADEMIC_COLLOCATION_COUNT} pairings`
    },
    {
      id: 'grammar',
      path: '/learn/grammar',
      title: 'Grammar Rules',
      shortName: 'Grammar',
      description: 'Complex clauses, passive voice, conditionals, and common error drills.',
      icon: PenTool,
      meta: `${GRAMMAR_RULE_COUNT} rules`
    },
    {
      id: 'spelling',
      path: '/learn/spelling',
      title: 'Spelling & Dictation',
      shortName: 'Spelling',
      description: 'Generated British-style voice dictation across core spelling traps, listening words and the academic word bank.',
      icon: Layers,
      meta: `${SPELLING_TRAP_COUNT.toLocaleString()} Words`
    }
  ];

  const strategyItems: LearnItem[] = [
    {
      id: 'shadowing',
      path: '/learn/shadowing',
      title: 'Pronunciation & Shadowing',
      shortName: 'Pronunciation',
      description: 'British cadence shadowing, word stress drills, and connected speech practice.',
      icon: Mic,
      meta: 'Pronunciation'
    },
    {
      id: 'model-answers',
      path: '/learn/model-answers',
      title: 'Model Answers',
      shortName: 'Model Answers',
      description: `Annotated Writing Task 1 & Task 2 samples (${MODEL_ANSWER_FULL_LENGTH_COUNT} full-length, ${MODEL_ANSWER_COUNT - MODEL_ANSWER_FULL_LENGTH_COUNT} shortened) — no Speaking samples in this set.`,
      icon: Award,
      meta: `${MODEL_ANSWER_COUNT} samples`
    },
    {
      id: 'band-descriptors',
      path: '/learn/band-descriptors',
      title: 'How Bands Are Marked',
      shortName: 'Band Marking',
      description: 'Clear breakdown of Task Response, Coherence, Vocabulary, Grammar, Fluency, and Pronunciation criteria.',
      icon: FileText,
      meta: 'Rubrics'
    },
    {
      id: 'bangla-guide',
      path: '/learn/bangla-guide',
      title: 'IELTS Guide in Bangla',
      shortName: 'Bangla Guide',
      description: 'Bilingual strategies and clear exam explanations written for Bangladeshi learners.',
      icon: Globe,
      meta: 'বাংলা গাইড'
    },
    {
      id: 'beginner-101',
      path: '/learn/beginner-101',
      title: 'IELTS for Beginners',
      shortName: 'Beginners',
      description: 'First-time test orientation: paper format, timing rules, and band scaling.',
      icon: Sliders,
      meta: 'Orientation'
    },
    {
      id: 'speaking-partners',
      path: '/learn/coaches/partners',
      title: 'Speaking Partners',
      shortName: 'Speaking Partners',
      description: 'Choose a partner and practise a real speaking call.',
      icon: Mic,
      meta: 'Call practice'
    },
    {
      id: 'slide-guide',
      path: '/learn/slide-guide',
      title: 'Visual Lessons',
      shortName: 'Visual Lessons',
      description: 'Short visual lessons on key IELTS skills.',
      icon: Layers,
      meta: 'Slides'
    },
    {
      id: 'task1-visualizer',
      path: '/learn/task1-visualizer',
      title: 'Task 1 Chart Practice',
      shortName: 'Task 1 Charts',
      description: 'Understand graphs, tables, maps and processes.',
      icon: FileText,
      meta: 'Writing Task 1'
    },
    {
      id: 'argument-matrix',
      path: '/learn/argument-matrix',
      title: 'Task 2 Idea Planner',
      shortName: 'Task 2 Ideas',
      description: 'Plan essay ideas and arguments before you write.',
      icon: PenTool,
      meta: 'Writing Task 2'
    }
  ];

  const renderCard = (item: LearnItem) => {
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        onMouseEnter={() => prefetchRoute(item.path)}
        onFocus={() => prefetchRoute(item.path)}
        onTouchStart={() => prefetchRoute(item.path)}
        onClick={() => {
          audioManager.playUiClick('soft');
          onNavigate(item.path);
        }}
        className={`p-4 sm:p-5 min-w-0 ${LEARN_CARD_ELEVATION_CLASS} text-left flex flex-col justify-between space-y-4 group cursor-pointer min-h-[146px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]`}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] group-hover:scale-105 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]">
              <Icon className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400 tabular-nums">
              {item.meta}
            </span>
          </div>

          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white group-hover:text-[#0F4C45] dark:group-hover:text-[#F4A62A] transition-colors">
              {item.title}
            </h3>
            <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed line-clamp-2">
              {item.description}
            </p>
          </div>
        </div>

        <div className="text-xs font-semibold text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1">
          <span>Open {item.shortName}</span>
          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform duration-200" />
        </div>
      </button>
    );
  };

  return (
    <div className="w-full min-w-0 space-y-7 animate-fade-in pb-16">
      {/* Unified BandSprint Pine Header */}
      <section className="rounded-2xl bg-[#0F4C45] text-white p-4 sm:p-7 border border-[#0B3833] space-y-2">
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
          Learn · Bilingual EN / <span lang="bn">বাংলা</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Build the vocabulary, grammar, and habits behind Band 8+
        </h1>
        <p className="text-xs sm:text-sm text-[#EEF3F1]/80 leading-relaxed max-w-2xl">
          Every deck, grammar rule, spelling drill, and bilingual guide is free to study at your own pace. Start with the ~10-minute diagnostic (estimate) if you have not mapped your weakest skill yet.
        </p>
      </section>

      {/* Daily amounts, visible where students look for the tools */}
      <section
        aria-label="Daily Sprint amounts"
        className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 space-y-3"
      >
        <div>
          <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
            How many every day?
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Choose your Daily Sprint amount. <span lang="bn">প্রতিদিন কতগুলো অনুশীলন করবেন, বেছে নিন।</span>
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <SynonymDailyCountSelector
            value={synonymDailyCount}
            onChange={(count) => {
              const next = saveDailySprintProgress(setSynonymDailyCount(loadDailySprintProgress(), count));
              setSynonymDailyCountState(next.synonymDailyCount);
            }}
          />
          <SentenceStructureDailyCountSelector
            value={sentenceDailyCount}
            onChange={(count) => {
              const next = saveDailySprintProgress(setSentenceStructureDailyCount(loadDailySprintProgress(), count));
              setSentenceDailyCountState(next.sentenceStructureDailyCount);
            }}
          />
        </div>
      </section>

      {/* Labs first: language foundations */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 min-w-0">
          <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white">
            Vocabulary, Grammar &amp; Spelling
          </h2>
          <span className="text-xs text-[#566664] dark:text-slate-400">
            {lexicalItems.length} core language labs
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {lexicalItems.map(renderCard)}
        </div>
      </section>


      {/* Labs: speaking, marking criteria & guides */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 min-w-0">
          <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white">
            Model Answers, Speaking &amp; Guides
          </h2>
          <span className="text-xs text-[#566664] dark:text-slate-400">
            Examiner criteria and bilingual orientation
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {strategyItems.map(renderCard)}
        </div>
      </section>

      {/* Featured Start Strip: Diagnostic + Study Plan + 5-Min Mistake Rescue */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => {
            audioManager.playUiClick('check');
            onNavigate('/learn/diagnostic');
          }}
          className={`p-4 sm:p-5 min-w-0 ${LEARN_CARD_ELEVATION_CLASS} border-[#0F4C45]/40 dark:border-[#F4A62A]/40 text-left flex flex-col justify-between gap-4 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]`}
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                <Target className="w-4 h-4 group-hover:scale-110 transition-transform duration-200" />
                <span>{diagnostic ? 'Diagnostic Completed' : 'Start Here · 10 Minutes'}</span>
              </div>
              {diagnostic && (
                <span className="font-mono text-xs font-bold text-[#0E1F1E] dark:text-white tabular-nums">
                  Est. Band {diagnostic.scores.overall.toFixed(1)}
                </span>
              )}
            </div>
            <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white group-hover:text-[#0F4C45] dark:group-hover:text-[#F4A62A] transition-colors">
              4-Skill Diagnostic Test
            </h2>
            <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
              {diagnostic
                ? `Your current priority skill is ${diagnostic.weakest.charAt(0).toUpperCase() + diagnostic.weakest.slice(1)}. Retake any time to re-benchmark your progress.`
                : 'A short real test across Listening, Reading, Writing, and Speaking to pinpoint your starting band and weakest skill.'}
            </p>
          </div>
          <div className="text-xs font-bold text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1">
            <span>{diagnostic ? 'Review or Retake Diagnostic' : 'Take Diagnostic (~10 min est.)'}</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform duration-200" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            audioManager.playUiClick('soft');
            onNavigate('/learn/study-plan');
          }}
          className={`p-4 sm:p-5 min-w-0 ${LEARN_CARD_ELEVATION_CLASS} text-left flex flex-col justify-between gap-4 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]`}
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400">
              <Calendar className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A] group-hover:scale-110 transition-transform duration-200" />
              <span>Daily Roadmap</span>
            </div>
            <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white group-hover:text-[#0F4C45] dark:group-hover:text-[#F4A62A] transition-colors">
              30-Day Personal Study Plan
            </h2>
            <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
              Day-by-day checklist calibrated to your target band, daily study minutes, and exam countdown.
            </p>
          </div>
          <div className="text-xs font-bold text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1">
            <span>Open Study Plan</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform duration-200" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            audioManager.playUiClick('check');
            try {
              sessionStorage.setItem('bandsprint_daily_sprint_tab', 'review');
            } catch {}
            onNavigate('/learn/daily-sprint');
          }}
          className={`p-4 sm:p-5 min-w-0 ${LEARN_CARD_ELEVATION_CLASS} text-left flex flex-col justify-between gap-4 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]`}
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#9B6314] dark:text-[#F4A62A]">
                <Flame className="w-4 h-4 group-hover:scale-110 transition-transform duration-200" />
                <span>5-Min Sprint · 1→3→7d</span>
              </div>
              <span className="font-mono text-xs font-bold text-[#0E1F1E] dark:text-white tabular-nums">
                {rescueSummary.dueItems.length} due in Rescue queue
              </span>
            </div>
            <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white group-hover:text-[#0F4C45] dark:group-hover:text-[#F4A62A] transition-colors">
              Mistake Rescue Queue
            </h2>
            <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
              {rescueSummary.dueItems.length > 0
                ? `${rescueSummary.countsBySource.spelling} spelling traps · ${rescueSummary.countsBySource.reading_listening} Reading/Listening · ${rescueSummary.countsBySource.writing_grammar} Writing fixes due today. This Rescue queue count is separate from your Mistake Vault count.`
                : 'Drill your missed Spelling traps, Reading/Listening misses, and Writing grammar fixes on a 1→3→7 day schedule.'}
            </p>
          </div>
          <div className="text-xs font-bold text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1">
            <span>Start 5-Min Rescue</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform duration-200" />
          </div>
        </button>
      </section>

      {/* 4-Skill Question Type Breakdown with Toggleable Bangla Layer */}
      <QuestionTypeBanglaGuide onNavigate={onNavigate} />

      {/* Bilingual IELTS Tips & Tricks Library (English & বাংলা) */}
      <BilingualTipsAndTricksPanel defaultLangMode="sync" />

    </div>
  );
};
