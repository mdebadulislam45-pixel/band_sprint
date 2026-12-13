import React from 'react';
import {
  Play,
  GraduationCap,
  Briefcase,
  Stethoscope,
  Utensils,
  Leaf,
  MapPin,
  Cpu,
  Landmark,
  Coins,
  Scale,
  Film,
  MessageSquare,
  Globe,
  Sparkles,
  BookOpen,
  Users,
  HeartPulse,
  Building2,
  FlaskConical,
  Plane,
  Lightbulb,
  Layers,
  Search,
  X
} from 'lucide-react';
import { soundManager } from '../../utils/audioEffects';

export type LexicalIconKey =
  | 'study'
  | 'work'
  | 'health'
  | 'food'
  | 'environment'
  | 'places'
  | 'tech'
  | 'government'
  | 'economy'
  | 'law'
  | 'media'
  | 'communication'
  | 'global'
  | 'opinion'
  | 'academic'
  | 'society'
  | 'lifestyle'
  | 'cities'
  | 'science'
  | 'travel'
  | 'idiom'
  | 'all';

export interface LexicalTopicPack {
  id: string;
  title: string;
  description: string;
  primaryCountLabel: string;
  secondaryCountLabel?: string;
  tertiaryCountLabel?: string;
  iconKey?: LexicalIconKey;
  actionLabel?: string;
}

interface LexicalTopicPackGridProps {
  heading?: string;
  subtitle?: string;
  packs: LexicalTopicPack[];
  onStartPack: (pack: LexicalTopicPack) => void;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  onBrowseAll?: () => void;
  browseAllLabel?: string;
  emptyText?: string;
}

const ICON_MAP: Record<LexicalIconKey, React.FC<{ className?: string }>> = {
  study: GraduationCap,
  work: Briefcase,
  health: Stethoscope,
  food: Utensils,
  environment: Leaf,
  places: MapPin,
  tech: Cpu,
  government: Landmark,
  economy: Coins,
  law: Scale,
  media: Film,
  communication: MessageSquare,
  global: Globe,
  opinion: Sparkles,
  academic: BookOpen,
  society: Users,
  lifestyle: HeartPulse,
  cities: Building2,
  science: FlaskConical,
  travel: Plane,
  idiom: Lightbulb,
  all: Layers
};

const ICON_ACCENT_MAP: Record<LexicalIconKey, string> = {
  study: 'bg-[#0F4C45]/10 text-[#0F4C45] dark:bg-[#0F4C45]/30 dark:text-[#7CD4C4]',
  work: 'bg-amber-500/12 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  health: 'bg-sky-500/12 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
  food: 'bg-orange-500/12 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300',
  environment: 'bg-emerald-500/12 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
  places: 'bg-teal-500/12 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300',
  tech: 'bg-indigo-500/12 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300',
  government: 'bg-slate-500/12 text-slate-800 dark:bg-slate-500/25 dark:text-slate-200',
  economy: 'bg-yellow-500/15 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-300',
  law: 'bg-rose-500/12 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
  media: 'bg-purple-500/12 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300',
  communication: 'bg-cyan-500/12 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300',
  global: 'bg-blue-500/12 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300',
  opinion: 'bg-amber-500/12 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  academic: 'bg-[#0F4C45]/10 text-[#0F4C45] dark:bg-[#0F4C45]/30 dark:text-[#7CD4C4]',
  society: 'bg-violet-500/12 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300',
  lifestyle: 'bg-pink-500/12 text-pink-800 dark:bg-pink-500/20 dark:text-pink-300',
  cities: 'bg-stone-500/12 text-stone-800 dark:bg-stone-500/25 dark:text-stone-200',
  science: 'bg-indigo-500/12 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300',
  travel: 'bg-sky-500/12 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
  idiom: 'bg-amber-500/14 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  all: 'bg-[#0F4C45]/10 text-[#0F4C45] dark:bg-[#0F4C45]/30 dark:text-[#7CD4C4]'
};

export function resolveLexicalTopicMeta(rawTitle: string): {
  description: string;
  iconKey: LexicalIconKey;
} {
  const lower = rawTitle.toLowerCase();

  if (lower.includes('academic')) {
    return {
      description: 'Formal verbs, analytical nouns, and high-precision Task 2 and Reading vocabulary.',
      iconKey: 'academic'
    };
  }
  if (lower.includes('education') || lower.includes('study') || lower.includes('university')) {
    return {
      description: 'Lectures, assignments, campus life, literacy, and higher-education policy.',
      iconKey: 'study'
    };
  }
  if (lower.includes('work') || lower.includes('career') || lower.includes('effort')) {
    return {
      description: 'Jobs, interviews, workplace dynamics, productivity, and career progression.',
      iconKey: 'work'
    };
  }
  if (lower.includes('health') || lower.includes('medicine') || lower.includes('psychology')) {
    return {
      description: 'Public health, medicine, mental resilience, exercise, and wellbeing.',
      iconKey: 'health'
    };
  }
  if (lower.includes('food') || lower.includes('nutrition')) {
    return {
      description: 'Diet, agriculture, culinary habits, restaurants, and sustainable nutrition.',
      iconKey: 'food'
    };
  }
  if (lower.includes('environment') || lower.includes('climate') || lower.includes('nature') || lower.includes('wildlife')) {
    return {
      description: 'Ecosystems, biodiversity, weather patterns, clean energy, and conservation.',
      iconKey: 'environment'
    };
  }
  if (lower.includes('travel') || lower.includes('tourism')) {
    return {
      description: 'Journeys, hospitality, cultural exchange, transport, and sustainable tourism.',
      iconKey: 'travel'
    };
  }
  if (lower.includes('cities') || lower.includes('urban') || lower.includes('places')) {
    return {
      description: 'Urban planning, housing, landmarks, transport networks, and infrastructure.',
      iconKey: 'cities'
    };
  }
  if (lower.includes('tech') || lower.includes('ai')) {
    return {
      description: 'Automation, digital innovation, online privacy, and modern engineering.',
      iconKey: 'tech'
    };
  }
  if (lower.includes('science') || lower.includes('research')) {
    return {
      description: 'Experiments, empirical evidence, scientific breakthroughs, and data inquiry.',
      iconKey: 'science'
    };
  }
  if (lower.includes('economy') || lower.includes('finance') || lower.includes('business') || lower.includes('trade')) {
    return {
      description: 'Markets, inflation, fiscal policy, entrepreneurship, and global commerce.',
      iconKey: 'economy'
    };
  }
  if (lower.includes('crime') || lower.includes('law') || lower.includes('justice')) {
    return {
      description: 'Legislation, courts, rehabilitation, cybercrime, and civic enforcement.',
      iconKey: 'law'
    };
  }
  if (lower.includes('government') || lower.includes('policy')) {
    return {
      description: 'Public funding, civic infrastructure, governance, and national reforms.',
      iconKey: 'government'
    };
  }
  if (lower.includes('media') || lower.includes('arts') || lower.includes('culture') || lower.includes('heritage')) {
    return {
      description: 'Journalism, cinema, museums, traditions, and creative expression.',
      iconKey: 'media'
    };
  }
  if (lower.includes('communication') || lower.includes('language') || lower.includes('clarif')) {
    return {
      description: 'Persuasion, conversation flow, linguistics, and precise expression.',
      iconKey: 'communication'
    };
  }
  if (lower.includes('global')) {
    return {
      description: 'International trade, migration, diplomacy, and cross-border trends.',
      iconKey: 'global'
    };
  }
  if (lower.includes('opinion') || lower.includes('argument') || lower.includes('agree') || lower.includes('disagree')) {
    return {
      description: 'Balanced viewpoints, hedging statements, agreement, and nuanced reasoning.',
      iconKey: 'opinion'
    };
  }
  if (lower.includes('lifestyle') || lower.includes('everyday') || lower.includes('leisure')) {
    return {
      description: 'Daily routines, hobbies, personal habits, and natural conversational fluency.',
      iconKey: 'lifestyle'
    };
  }
  if (lower.includes('society') || lower.includes('social')) {
    return {
      description: 'Demographics, communities, generational shifts, and social inequality.',
      iconKey: 'society'
    };
  }
  if (lower.includes('idiom') || lower.includes('speaking') || lower.includes('part 1') || lower.includes('part 2') || lower.includes('part 3')) {
    return {
      description: 'Natural Band 7–9 expressions calibrated for Speaking fluency and cohesion.',
      iconKey: 'idiom'
    };
  }
  if (lower.includes('comparison') || lower.includes('contrast') || lower.includes('example') || lower.includes('story')) {
    return {
      description: 'High-impact connectors to illustrate points, compare ideas, and structure stories.',
      iconKey: 'opinion'
    };
  }

  return {
    description: 'Curated Band 7–9 expressions with British pronunciation, examples, and Bangla notes.',
    iconKey: 'academic'
  };
}

export const LexicalTopicPackGrid: React.FC<LexicalTopicPackGridProps> = ({
  heading,
  subtitle,
  packs,
  onStartPack,
  searchQuery,
  onSearchChange,
  searchPlaceholder = 'Search topic packs...',
  onBrowseAll,
  browseAllLabel = 'Browse All Cards',
  emptyText = 'No topic packs matched your search.'
}) => {
  return (
    <div className="w-full space-y-5">
      {(heading || onSearchChange || onBrowseAll) && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            {heading && (
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] dark:text-[#EEF3F1] tracking-tight">
                {heading}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs sm:text-sm text-[#566664] dark:text-[#96B0AC] mt-0.5">
                {subtitle}
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {onSearchChange && (
              <div className="relative min-w-[220px] sm:w-64">
                <Search className="w-4 h-4 text-[#566664] dark:text-[#96B0AC] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery || ''}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full min-h-[44px] pl-9 pr-8 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:border-[#0F4C45]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#566664] hover:text-[#0E1F1E] dark:text-[#96B0AC] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {onBrowseAll && (
              <button
                type="button"
                onClick={() => {
                  soundManager.playBeep(620, 0.04);
                  onBrowseAll();
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] hover:border-[#0F4C45] text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] whitespace-nowrap cursor-pointer transition"
              >
                {browseAllLabel}
              </button>
            )}
          </div>
        </div>
      )}

      {packs.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] p-10 text-center space-y-2">
          <BookOpen className="w-7 h-7 text-[#566664] dark:text-[#96B0AC] mx-auto" />
          <p className="text-sm font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">{emptyText}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {packs.map((pack) => {
            const key = pack.iconKey || 'academic';
            const Icon = ICON_MAP[key] || BookOpen;
            const iconBoxClass = ICON_ACCENT_MAP[key] || ICON_ACCENT_MAP.academic;
            const metaItems = [
              pack.primaryCountLabel,
              pack.secondaryCountLabel,
              pack.tertiaryCountLabel
            ].filter(Boolean);

            return (
              <div
                key={pack.id}
                onClick={() => {
                  soundManager.playBeep(640, 0.04);
                  onStartPack(pack);
                }}
                className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] dark:hover:border-[#F4A62A]/60 p-5 flex flex-col justify-between gap-4 transition cursor-pointer group"
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border border-black/5 dark:border-white/5 ${iconBoxClass}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1] leading-snug group-hover:text-[#0F4C45] dark:group-hover:text-[#F4A62A] transition truncate">
                      {pack.title}
                    </h3>

                    <p className="text-xs text-[#566664] dark:text-[#96B0AC] leading-relaxed line-clamp-2 min-h-[2.25rem]">
                      {pack.description}
                    </p>

                    <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono font-semibold text-[#566664] dark:text-[#96B0AC] tabular-nums">
                      {metaItems.map((label, idx) => (
                        <React.Fragment key={label}>
                          {idx > 0 && <span className="opacity-40">·</span>}
                          <span>{label}</span>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    soundManager.playBeep(660, 0.05);
                    onStartPack(pack);
                  }}
                  className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-[#0E1F1E] hover:bg-[#0F4C45] dark:bg-[#0F4C45] dark:hover:bg-[#14635A] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition active:scale-[0.99] whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{pack.actionLabel || 'Start'}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
