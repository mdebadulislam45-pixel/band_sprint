import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Headphones,
  Lightbulb,
  Mic,
  PenTool,
  Search,
  ChevronDown
} from 'lucide-react';
import {
  LEARN_SKILL_META,
  LearnSkillModule,
  QUESTION_TYPE_BANGLA_EXPLANATIONS
} from '../../data/questionTypeBanglaData';
import { useLearnBanglaToggle } from '../../utils/learnBanglaPreferenceStore';
import { LearnBanglaToggleBar } from './LearnBanglaToggleBar';
import { audioManager } from '../../services/AudioManager';

interface QuestionTypeBanglaGuideProps {
  onNavigate: (path: string) => void;
}

const MODULE_ICONS: Record<LearnSkillModule, typeof Headphones> = {
  listening: Headphones,
  reading: BookOpen,
  writing: PenTool,
  speaking: Mic
};

export const QuestionTypeBanglaGuide: React.FC<QuestionTypeBanglaGuideProps> = ({
  onNavigate
}) => {
  const [selectedModule, setSelectedModule] = useState<'all' | LearnSkillModule>('listening');
  const [searchQuery, setSearchQuery] = useState('');
  const [showBangla, , toggleBangla] = useLearnBanglaToggle();

  const moduleCounts = useMemo(() => {
    const counts: Record<'all' | LearnSkillModule, number> = {
      all: QUESTION_TYPE_BANGLA_EXPLANATIONS.length,
      listening: 0,
      reading: 0,
      writing: 0,
      speaking: 0
    };
    for (const item of QUESTION_TYPE_BANGLA_EXPLANATIONS) {
      counts[item.module] += 1;
    }
    return counts;
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return QUESTION_TYPE_BANGLA_EXPLANATIONS.filter((item) => {
      const matchesMod = selectedModule === 'all' || item.module === selectedModule;
      if (!matchesMod) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.partLabel.toLowerCase().includes(q) ||
        item.whatItAsksEn.toLowerCase().includes(q) ||
        item.exampleEn.toLowerCase().includes(q) ||
        item.bangla.whatItAsks.toLowerCase().includes(q) ||
        item.bangla.bdMistake.toLowerCase().includes(q)
      );
    });
  }, [selectedModule, searchQuery]);

  const moduleTabs: Array<{ id: 'all' | LearnSkillModule; label: string }> = [
    { id: 'listening', label: `Listening (${moduleCounts.listening})` },
    { id: 'reading', label: `Reading (${moduleCounts.reading})` },
    { id: 'writing', label: `Writing (${moduleCounts.writing})` },
    { id: 'speaking', label: `Speaking (${moduleCounts.speaking})` },
    { id: 'all', label: `All (${moduleCounts.all})` }
  ];

  return (
    <section
      data-testid="learn-question-type-guide"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-4 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="text-[11px] font-mono uppercase tracking-wider font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
            IELTS Question Type Breakdown · L · R · W · S
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] dark:text-white">
            Every Question Type Explained (English + Optional <span lang="bn">বাংলা</span> Layer)
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
            Review what each official question type asks, worked examples, and an optional Bangla explanation layer highlighting common mistakes made by Bangladeshi candidates.
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="w-4 h-4 text-[#566664] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter types (e.g. TFNG, Map, Outweigh)..."
            aria-label="Search IELTS question types"
            className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/35 bg-[#F7F9F8] dark:bg-[#0B1514] text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1] placeholder:text-[#566664]/75 focus:outline-none focus:border-[#0F4C45]"
          />
        </div>
      </div>

      {/* Bangla Explanation Layer Toggle Bar */}
      <LearnBanglaToggleBar showBangla={showBangla} onToggle={toggleBangla} />

      {/* 4-Skill Module Filter Tabs */}
      <div className="flex flex-nowrap sm:flex-wrap items-center gap-2 max-w-full overflow-x-auto sm:overflow-visible snap-x pb-1 sm:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {moduleTabs.map((tab) => {
          const isActive = selectedModule === tab.id;
          const Icon = tab.id === 'all' ? null : MODULE_ICONS[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`learn-qtype-tab-${tab.id}`}
              onClick={() => {
                audioManager.playUiClick('soft');
                setSelectedModule(tab.id);
              }}
              className={`shrink-0 snap-start min-h-[44px] px-3 sm:px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border transition whitespace-nowrap ${
                isActive
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]'
              }`}
            >
              {Icon && (
                <Icon
                  className={`w-3.5 h-3.5 ${
                    isActive ? 'text-[#F4A62A]' : 'text-[#0F4C45] dark:text-[#6EE7B7]'
                  }`}
                />
              )}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Question Type Cards */}
      {filteredItems.length === 0 ? (
        <div className="p-4 sm:p-6 rounded-xl break-words bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-center text-xs text-[#566664] dark:text-slate-400">
          No question types match &ldquo;{searchQuery}&rdquo;. Try clearing your filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
          {filteredItems.map((item) => {
            const Icon = MODULE_ICONS[item.module];
            const modLabel = LEARN_SKILL_META[item.module].label;
            return (
              <details
                key={item.id}
                data-testid={`qtype-card-${item.id}`}
                open={searchQuery.trim() !== ''}
                className="group rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-[#F7F9F8] dark:bg-[#0B1514]"
              >
                <summary className="flex items-center gap-2.5 min-h-[44px] p-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span className="w-8 h-8 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#6EE7B7] shrink-0">
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
                      {modLabel} · {item.partLabel}
                    </span>
                    <span className="block font-display text-sm sm:text-base font-bold text-[#0E1F1E] dark:text-white leading-snug">
                      {item.title}
                    </span>
                  </span>
                  <ChevronDown className="w-4 h-4 shrink-0 text-[#566664] dark:text-slate-400 transition-transform group-open:rotate-180" />
                </summary>
                {/* Unchanged English Primary Content */}
                <div className="px-4 pb-4 sm:px-5 sm:pb-5 space-y-3">

                  <p className="text-xs sm:text-[13px] text-[#0E1F1E]/90 dark:text-slate-200 leading-relaxed">
                    {item.whatItAsksEn}
                  </p>

                  <div className="p-3 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA]/80 dark:border-[#1F8A70]/25 text-xs text-[#566664] dark:text-slate-300 leading-relaxed">
                    <span className="font-mono font-bold text-[11px] text-[#0F4C45] dark:text-[#6EE7B7] uppercase mr-1.5">
                      Example:
                    </span>
                    <span>{item.exampleEn}</span>
                  </div>

                  {/* Additive Toggleable Bangla Explanation Layer */}
                  {showBangla && (
                    <div
                      lang="bn"
                      data-testid={`bangla-explanation-layer-${item.id}`}
                      className="rounded-xl bg-[#FEF6E8]/70 dark:bg-[#132925] border border-[#F4A62A]/45 dark:border-[#1F8A70]/45 p-3.5 space-y-2.5 text-xs leading-relaxed"
                    >
                      <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7]">
                        বাংলা ব্যাখ্যা (Bangla Guide)
                      </div>

                      <div className="text-[#0E1F1E] dark:text-[#EEF3F1]">
                        <span className="font-bold text-[#0F4C45] dark:text-[#6EE7B7] mr-1">
                          প্রশ্নে কী চাওয়া হয়:
                        </span>
                        <span>{item.bangla.whatItAsks}</span>
                      </div>

                      <div className="flex items-start gap-2 text-[#0E1F1E] dark:text-[#FEF3C7]">
                        <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold text-[#9B6314] dark:text-[#F4A62A] mr-1">
                            বাংলাদেশী শিক্ষার্থীদের সাধারণ ভুল:
                          </span>
                          <span>{item.bangla.bdMistake}</span>
                        </div>
                      </div>

                      <div className="flex items-start gap-2 text-[#0E1F1E] dark:text-slate-200 pt-1 border-t border-[#F4A62A]/25 dark:border-[#1F8A70]/25">
                        <Lightbulb className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold text-[#0F4C45] dark:text-[#6EE7B7] mr-1">
                            উদাহরণ:
                          </span>
                          <span>{item.bangla.example}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Practice Route Link (untimed practice / lab) */}
                <div className="mx-4 sm:mx-5 mb-4 pt-2 border-t border-[#D3DDDA]/60 dark:border-[#1F8A70]/20 flex items-center justify-between">
                  <span className="text-[11px] font-mono text-[#566664] dark:text-slate-400">
                    Untimed Practice Available
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      audioManager.playUiClick('soft');
                      onNavigate(item.practiceRoute);
                    }}
                    className="text-xs font-bold text-[#0F4C45] dark:text-[#F4A62A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Practice {modLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
};
