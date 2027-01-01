import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Headphones,
  Lightbulb,
  Mic,
  PenTool,
  Search,
  Sparkles,
  ChevronDown
} from 'lucide-react';
import {
  IELTS_BILINGUAL_TIPS,
  TIPS_MODULE_META,
  TipsModuleId
} from '../../data/ieltsBilingualTipsData';
import { useLearnBanglaToggle } from '../../utils/learnBanglaPreferenceStore';
import { audioManager } from '../../services/AudioManager';

export type TipsLanguageMode = 'both' | 'en' | 'bn';

interface BilingualTipsAndTricksPanelProps {
  /**
   * When 'sync', initializes & tracks the global Learn Bangla toggle so disabling
   * Bangla in the Learn section hides Bangla text cleanly when desired, while
   * allowing the user to pick 'EN + বাংলা', 'English', or 'বাংলা' explicitly.
   */
  defaultLangMode?: TipsLanguageMode | 'sync';
  titleEn?: string;
  titleBn?: string;
}

const MODULE_ORDER: Array<'all' | TipsModuleId> = [
  'all',
  'listening',
  'reading',
  'writing',
  'speaking',
  'exam_day'
];

function getModuleIcon(module: TipsModuleId | 'all') {
  switch (module) {
    case 'listening':
      return Headphones;
    case 'reading':
      return BookOpen;
    case 'writing':
      return PenTool;
    case 'speaking':
      return Mic;
    case 'exam_day':
      return Clock;
    default:
      return Sparkles;
  }
}

export const BilingualTipsAndTricksPanel: React.FC<BilingualTipsAndTricksPanelProps> = ({
  defaultLangMode = 'both',
  titleEn = 'High-Impact IELTS Tips & Tricks (English & বাংলা)',
  titleBn = 'আইইএলটিএস পরীক্ষায় দ্রুত ব্যান্ড বাড়ানোর কার্যকর টিপস ও ট্রিকস (ইংরেজি ও বাংলায়)'
}) => {
  const [globalBanglaEnabled] = useLearnBanglaToggle();
  const [activeModule, setActiveModule] = useState<'all' | TipsModuleId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [manualLangMode, setManualLangMode] = useState<TipsLanguageMode | null>(
    defaultLangMode === 'sync' ? null : defaultLangMode
  );

  const effectiveLangMode: TipsLanguageMode =
    manualLangMode ?? (globalBanglaEnabled ? 'both' : 'en');

  const showEn = effectiveLangMode === 'both' || effectiveLangMode === 'en';
  const showBn = effectiveLangMode === 'both' || effectiveLangMode === 'bn';

  const filteredTips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return IELTS_BILINGUAL_TIPS.filter((item) => {
      if (activeModule !== 'all' && item.module !== activeModule) return false;
      if (!q) return true;
      const haystack = [
        item.categoryEn,
        item.categoryBn,
        item.titleEn,
        item.titleBn,
        item.tipEn,
        item.tipBn,
        item.trapEn,
        item.trapBn,
        item.exampleEn,
        item.exampleBn
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [activeModule, searchQuery]);

  return (
    <section
      data-testid="bilingual-tips-and-tricks-panel"
      className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] p-4 sm:p-6 space-y-5"
    >
      {/* Header + Language Switch */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 border-b border-[#D3DDDA] dark:border-[#1E3330] pb-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#7CD4C4]">
            <Lightbulb className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Bilingual Strategy Library · {IELTS_BILINGUAL_TIPS.length} Proven Rules</span>
          </div>
          {showEn && (
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              {titleEn}
            </h2>
          )}
          {showBn && (
            <p lang="bn" className="text-xs sm:text-sm font-semibold text-[#0F4C45] dark:text-[#7CD4C4]">
              {titleBn}
            </p>
          )}
        </div>

        {/* Clean Segmented Language Switcher */}
        <div
          className="inline-flex max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden items-center p-1 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1716] border border-[#D3DDDA] dark:border-[#1E3330] self-start shrink-0"
          role="group"
          aria-label="Tips language view"
        >
          {(
            [
              { id: 'both', label: 'EN + বাংলা' },
              { id: 'en', label: 'English' },
              { id: 'bn', label: 'বাংলা' }
            ] as const
          ).map((opt) => {
            const active = effectiveLangMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  setManualLangMode(opt.id);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                  active
                    ? 'bg-[#0F4C45] text-white'
                    : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-[#EEF3F1]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Module Tabs + Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 max-w-full min-w-0 overflow-x-auto snap-x pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {MODULE_ORDER.map((mod) => {
            const Icon = getModuleIcon(mod);
            const active = activeModule === mod;
            const count =
              mod === 'all'
                ? IELTS_BILINGUAL_TIPS.length
                : IELTS_BILINGUAL_TIPS.filter((t) => t.module === mod).length;

            const label =
              mod === 'all'
                ? showBn && !showEn
                  ? 'সব মডিউল'
                  : 'All'
                : showBn && !showEn
                  ? TIPS_MODULE_META[mod].labelBn
                  : TIPS_MODULE_META[mod].labelEn;

            return (
              <button
                key={mod}
                type="button"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  setActiveModule(mod);
                }}
                className={`snap-start px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition inline-flex items-center gap-1.5 border cursor-pointer ${
                  active
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1716] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#F4A62A]' : 'text-[#566664] dark:text-[#96B0AC]'}`} />
                <span>{label}</span>
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    active ? 'text-[#F4A62A]' : 'text-[#566664] dark:text-[#96B0AC]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-[#566664] dark:text-[#96B0AC] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              showBn && !showEn ? 'টিপস বা বিষয় খুঁজুন...' : 'Search tips (TFNG, OSR, overview...)'
            }
            aria-label="Search IELTS tips and tricks"
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1716] border border-[#D3DDDA] dark:border-[#1E3330] text-xs text-[#0E1F1E] dark:text-[#EEF3F1] placeholder:text-[#566664] focus:outline-none focus:border-[#0F4C45]"
          />
        </div>
      </div>

      {/* Tips Cards Grid */}
      {filteredTips.length === 0 ? (
        <div className="p-4 sm:p-6 rounded-xl break-words bg-[#F7F9F8] dark:bg-[#0B1716] border border-dashed border-[#D3DDDA] dark:border-[#1E3330] text-center text-xs text-[#566664] dark:text-[#96B0AC]">
          No tips match "{searchQuery}". Clear the search box or switch module tabs.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
          {filteredTips.map((item) => {
            const modMeta = TIPS_MODULE_META[item.module];
            return (
              <details
                key={item.id}
                open={searchQuery.trim() !== ''}
                className="group rounded-xl bg-[#F7F9F8] dark:bg-[#0B1716] border border-[#D3DDDA] dark:border-[#1E3330]"
              >
                <summary className="flex items-center gap-3 min-h-[44px] p-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="font-bold text-[#0F4C45] dark:text-[#7CD4C4]">
                        {showEn ? modMeta.labelEn : modMeta.labelBn} ·{' '}
                        {showEn && showBn
                          ? `${item.categoryEn} / ${item.categoryBn}`
                          : showEn
                            ? item.categoryEn
                            : item.categoryBn}
                      </span>
                      <span className="font-bold text-[#9A5B00] dark:text-[#F4A62A] tabular-nums whitespace-nowrap shrink-0">
                        {item.bandImpact}
                      </span>
                    </span>
                    {showEn && (
                      <span className="block text-sm sm:text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1] leading-snug">
                        {item.titleEn}
                      </span>
                    )}
                    {showBn && (
                      <span lang="bn" className="block text-xs sm:text-sm font-bold text-[#0F4C45] dark:text-[#4DB6A4] leading-snug">
                        {item.titleBn}
                      </span>
                    )}
                  </span>
                  <ChevronDown className="w-4 h-4 shrink-0 text-[#566664] dark:text-[#96B0AC] transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-4 pb-4 sm:px-5 sm:pb-5 space-y-3.5">
                <div className="space-y-3">

                  {/* Core Tip */}
                  <div className="space-y-2 text-xs leading-relaxed">
                    {showEn && (
                      <p className="text-[#0E1F1E] dark:text-[#EEF3F1] flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#4DB6A4] shrink-0 mt-0.5" />
                        <span>{item.tipEn}</span>
                      </p>
                    )}
                    {showBn && (
                      <p className="text-[#2C3E3C] dark:text-[#C8D8D5] flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#4DB6A4] shrink-0 mt-0.5" />
                        <span lang="bn">{item.tipBn}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Common Trap + Practical Example */}
                <div className="pt-3 border-t border-[#D3DDDA] dark:border-[#1E3330] space-y-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-[#FDF6E7] dark:bg-[#241C0F] border border-[#F4A62A]/35 space-y-1">
                    <div className="font-mono text-[10px] font-bold uppercase text-[#9A5B00] dark:text-[#F4A62A] flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span>
                        {showEn && showBn
                          ? <>{"Common Trap · "}<span lang="bn">সাধারণ ভুল</span></>
                          : showEn
                            ? 'Common Trap'
                            : <span lang="bn">সাধারণ ভুল</span>}
                      </span>
                    </div>
                    {showEn && (
                      <p className="text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed">{item.trapEn}</p>
                    )}
                    {showBn && (
                      <p lang="bn" className="text-[#564018] dark:text-[#FDE68A] leading-relaxed">{item.trapBn}</p>
                    )}
                  </div>

                  <div className="text-[11px] text-[#566664] dark:text-[#96B0AC] space-y-0.5 leading-relaxed">
                    {showEn && (
                      <p>
                        <strong className="text-[#0E1F1E] dark:text-[#EEF3F1]">Example: </strong>
                        {item.exampleEn}
                      </p>
                    )}
                    {showBn && (
                      <p>
                        <strong lang="bn" className="text-[#0F4C45] dark:text-[#7CD4C4]">উদাহরণ: </strong>
                        <span lang="bn">{item.exampleBn}</span>
                      </p>
                    )}
                  </div>
                </div>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
};
