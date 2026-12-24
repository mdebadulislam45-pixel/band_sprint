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
import { IELTS_SPELLING_TRAPS } from '../../data/ieltsSpellingData';
import { QuestionTypeBanglaGuide } from '../learn/QuestionTypeBanglaGuide';
import { BilingualTipsAndTricksPanel } from '../learn/BilingualTipsAndTricksPanel';
import { getCurrentUser } from '../../utils/userStorage';
import { buildMistakeRescueQueue } from '../../utils/mistakeRescueQueue';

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
  // Derived from the actual combined deck, lazy-loaded so Learn stays lean.
  const [vocabItemCount, setVocabItemCount] = useState<number | null>(null);
  const [collocationCount, setCollocationCount] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    import('../../data/collocationsData')
      .then((m) => {
        if (!cancelled) setCollocationCount(m.ACADEMIC_COLLOCATIONS.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    import('../VocabDeck')
      .then((m) => {
        if (!cancelled) setVocabItemCount(m.ALL_COMBINED_VOCAB.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const diagnostic = loadDiagnosticResult();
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
      title: 'Pomodoro & Daily Sprint',
      shortName: 'Daily Sprint',
      description: 'Timed Pomodoro sprints across 5 daily targets (Vocab, Idioms, Phrases, 30–50 Spelling, Grammar) with Bangla meanings + Mastery Exam.',
      icon: Target,
      meta: 'বাংলা + Exam'
    },
    {
      id: 'coaches',
      path: '/learn/coaches',
      title: 'Coaches & Trainers',
      shortName: 'Coaches',
      description: 'Speaking partner + pronunciation heatmap, writing rewrite coach, reading speed, dictation/shadowing, Vault SRS queue, adaptive plan, speaking simulator, map & headings trainers.',
      icon: Target,
      meta: 'Free · Practice'
    },
    {
      id: 'vocabulary',
      path: '/learn/vocabulary',
      title: 'Vocabulary',
      shortName: 'Vocabulary',
      description: 'High-yield B2–C2 academic word lists with Bangla meanings and spaced review.',
      icon: BookOpen,
      meta: vocabItemCount !== null ? `${vocabItemCount.toLocaleString()} items` : 'Words · phrases · idioms'
    },
    {
      id: 'phrases',
      path: '/learn/phrases',
      title: 'Useful phrase packs',
      shortName: 'Phrase packs',
      description: 'Useful phrase packs for essays & speaking — a separate set from the larger Vocabulary phrase bank.',
      icon: MessageSquareQuote,
      meta: 'Discourse'
    },
    {
      id: 'idioms',
      path: '/learn/idioms',
      title: 'Idioms (B1–C2)',
      shortName: 'Idioms',
      description: 'Natural English idiomatic expressions for Speaking Parts 2 & 3. Some also appear in the Vocabulary deck — counts overlap.',
      icon: Lightbulb,
      meta: 'B1–C2 Idioms'
    },
    {
      id: 'collocations',
      path: '/learn/collocations',
      title: 'Academic Collocations',
      shortName: 'Collocations',
      description: 'Natural verb-noun and adjective-noun pairings to lift your vocabulary score.',
      icon: Sparkles,
      meta: collocationCount !== null ? `${collocationCount} pairings` : 'Word pairs'
    },
    {
      id: 'grammar',
      path: '/learn/grammar',
      title: 'Grammar',
      shortName: 'Grammar',
      description: 'Complex clauses, passive voice, conditionals, and common error drills.',
      icon: PenTool,
      meta: 'Grammar rules'
    },
    {
      id: 'spelling',
      path: '/learn/spelling',
      title: 'Spelling & Dictation',
      shortName: 'Spelling',
      description: 'British voice dictation across top examiner traps and the full academic word bank.',
      icon: Layers,
      meta: `${IELTS_SPELLING_TRAPS.length.toLocaleString()} Words`
    }
  ];

  const strategyItems: LearnItem[] = [
    {
      id: 'shadowing',
      path: '/learn/shadowing',
      title: 'Shadowing & Pronunciation',
      shortName: 'Shadowing',
      description: 'British cadence shadowing, word stress drills, and connected speech practice.',
      icon: Mic,
      meta: 'Pronunciation'
    },
    {
      id: 'model-answers',
      path: '/learn/model-answers',
      title: 'Model Answers (Band 9 target)',
      shortName: 'Model Answers',
      description: 'Annotated high-band sample responses for Writing Task 1, Task 2, and Speaking.',
      icon: Award,
      meta: 'Band 8–9'
    },
    {
      id: 'band-descriptors',
      path: '/learn/band-descriptors',
      title: 'Band Descriptors',
      shortName: 'Descriptors',
      description: 'Clear breakdown of Task Response, Coherence, Vocabulary, Grammar, Fluency, and Pronunciation criteria.',
      icon: FileText,
      meta: 'Rubrics'
    },
    {
      id: 'bangla-guide',
      path: '/learn/bangla-guide',
      title: 'Bangla IELTS Guide',
      shortName: 'Bangla Guide',
      description: 'Bilingual strategies and clear exam explanations written for Bangladeshi learners.',
      icon: Globe,
      meta: 'বাংলা গাইড'
    },
    {
      id: 'beginner-101',
      path: '/learn/beginner-101',
      title: 'Beginner 101 Guide',
      shortName: 'Beginner 101',
      description: 'First-time test orientation: paper format, timing rules, and band scaling.',
      icon: Sliders,
      meta: 'Orientation'
    }
  ];

  const renderCard = (item: LearnItem) => {
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          audioManager.playUiClick('soft');
          onNavigate(item.path);
        }}
        className={`p-5 ${LEARN_CARD_ELEVATION_CLASS} text-left flex flex-col justify-between space-y-4 group cursor-pointer min-h-[146px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]`}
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
    <div className="w-full space-y-7 animate-fade-in pb-16">
      {/* Unified BandSprint Pine Header */}
      <section className="rounded-2xl bg-[#0F4C45] text-white p-5 sm:p-7 border border-[#0B3833] space-y-2">
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
          Learn · Bilingual EN / বাংলা
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Build the vocabulary, grammar, and habits behind Band 8+
        </h1>
        <p className="text-xs sm:text-sm text-[#EEF3F1]/80 leading-relaxed max-w-2xl">
          Every deck, grammar rule, spelling drill, and bilingual guide is free to study at your own pace. Start with the 10-minute diagnostic if you have not mapped your weakest skill yet.
        </p>
      </section>

      {/* Labs first: language foundations */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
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
        <div className="flex items-baseline justify-between gap-2">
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
          className={`p-5 ${LEARN_CARD_ELEVATION_CLASS} border-[#0F4C45]/40 dark:border-[#F4A62A]/40 text-left flex flex-col justify-between gap-4 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]`}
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
            <span>{diagnostic ? 'Review or Retake Diagnostic' : 'Take 10-Minute Diagnostic'}</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform duration-200" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            audioManager.playUiClick('soft');
            onNavigate('/learn/study-plan');
          }}
          className={`p-5 ${LEARN_CARD_ELEVATION_CLASS} text-left flex flex-col justify-between gap-4 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]`}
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
          className={`p-5 ${LEARN_CARD_ELEVATION_CLASS} text-left flex flex-col justify-between gap-4 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]`}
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
