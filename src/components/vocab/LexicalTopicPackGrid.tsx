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
  X,
  Calendar,
  CloudSun,
  Trophy,
  Ruler,
  Car,
  Wrench,
  Palette,
  Clock,
  Volume2,
  SpellCheck,
  EyeOff,
  PawPrint,
  Shapes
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
  | 'calendar'
  | 'weather'
  | 'sports'
  | 'measurement'
  | 'vehicles'
  | 'tools'
  | 'colors'
  | 'time'
  | 'listening'
  | 'spelling'
  | 'silent'
  | 'wildlife'
  | 'shapes'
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
  calendar: Calendar,
  weather: CloudSun,
  sports: Trophy,
  measurement: Ruler,
  vehicles: Car,
  tools: Wrench,
  colors: Palette,
  time: Clock,
  listening: Volume2,
  spelling: SpellCheck,
  silent: EyeOff,
  wildlife: PawPrint,
  shapes: Shapes,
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
  calendar: 'bg-rose-500/12 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
  weather: 'bg-sky-500/12 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
  sports: 'bg-emerald-500/12 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
  measurement: 'bg-indigo-500/12 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300',
  vehicles: 'bg-cyan-500/12 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300',
  tools: 'bg-stone-500/12 text-stone-800 dark:bg-stone-500/25 dark:text-stone-200',
  colors: 'bg-fuchsia-500/12 text-fuchsia-800 dark:bg-fuchsia-500/20 dark:text-fuchsia-300',
  time: 'bg-amber-500/12 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  listening: 'bg-[#0F4C45]/10 text-[#0F4C45] dark:bg-[#0F4C45]/30 dark:text-[#7CD4C4]',
  spelling: 'bg-teal-500/12 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300',
  silent: 'bg-violet-500/12 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300',
  wildlife: 'bg-lime-500/14 text-lime-800 dark:bg-lime-500/20 dark:text-lime-300',
  shapes: 'bg-blue-500/12 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300',
  all: 'bg-[#0F4C45]/10 text-[#0F4C45] dark:bg-[#0F4C45]/30 dark:text-[#7CD4C4]'
};

/**
 * Exact descriptions for the 37 IELTS Listening spelling categories.
 * Substring matching gave unrelated packs identical text (Transportations
 * matched "sport" and got the sports description; Architecture, Homes and
 * In the City all shared one urban-planning line), so these titles are
 * matched exactly and every description is unique.
 */
const EXACT_PACK_META: Record<string, { description: string; iconKey: LexicalIconKey }> = {
  "Days of the Week": { description: "Monday to Sunday, weekdays and weekends — capital letters and the tricky Wednesday spelling.", iconKey: "calendar" },
  "Months of the Year": { description: "January to December, including February and September, where silent and doubled letters catch candidates.", iconKey: "calendar" },
  "Money Matters": { description: "Cash, cards, fees, deposits and refunds dictated in Section 1 form-filling.", iconKey: "economy" },
  "Academic Subjects": { description: "School and university subjects, from biology and chemistry to history and geography.", iconKey: "study" },
  "Studying at College & University": { description: "Lectures, assignments, enrolment and campus services for Sections 2 and 3.", iconKey: "study" },
  "Marketing & Business": { description: "Brands, advertising, customers and company vocabulary from business talks.", iconKey: "economy" },
  "Health & Nutrition": { description: "Food groups, diet, vitamins and healthy-eating terms dictated in health talks.", iconKey: "food" },
  "Nature & Landforms": { description: "Mountains, rivers, coasts and other physical geography from Section 4 lectures.", iconKey: "environment" },
  "The Environment & Energy": { description: "Pollution, recycling, climate and renewable-energy terms for environment topics.", iconKey: "environment" },
  "The Animal Kingdom": { description: "Wildlife species, habitats and conservation words dictated in nature talks.", iconKey: "wildlife" },
  "Plants & Botany": { description: "Trees, crops, seeds and gardening vocabulary from ecology lectures.", iconKey: "environment" },
  "Continents": { description: "The seven continents and their adjectives, with capital-letter accuracy.", iconKey: "global" },
  "Countries": { description: "Country names and nationalities that must be capitalised and spelled exactly.", iconKey: "global" },
  "Languages & Linguistics": { description: "Language names, accents and grammar terms used in academic discussions.", iconKey: "communication" },
  "Architecture & Buildings": { description: "Building types, rooms and structural features for map and plan labelling.", iconKey: "cities" },
  "Homes & Accommodation": { description: "Housing types, rent, rooms and facilities dictated in Section 1 enquiries.", iconKey: "cities" },
  "In the City": { description: "Streets, public buildings and directions vocabulary for map labelling.", iconKey: "cities" },
  "Workplaces & Careers": { description: "Offices, professions and workplace routines from career talks.", iconKey: "work" },
  "Rating & Qualities": { description: "Adjectives for judging quality, size and value in survey and feedback tasks.", iconKey: "opinion" },
  "Touring & Travel": { description: "Trips, hotels, tickets and sightseeing words from travel announcements.", iconKey: "travel" },
  "High-Frequency Verbs": { description: "Common action verbs whose past forms and endings are often misspelled.", iconKey: "academic" },
  "High-Frequency Adjectives": { description: "Everyday describing words with tricky vowel and double-letter patterns.", iconKey: "opinion" },
  "Hobbies & Crafts": { description: "Leisure activities, clubs and craft materials from Section 1 conversations.", iconKey: "lifestyle" },
  "Sports & Fitness": { description: "Sports, equipment, venues and fitness activities for Listening Parts 1–2.", iconKey: "sports" },
  "Shapes & Geometry": { description: "Geometric figures and spatial shapes tested in diagram labelling.", iconKey: "shapes" },
  "Measurement & Dimensions": { description: "Units, distances, weights and sizes dictated in form-filling tasks.", iconKey: "measurement" },
  "Transportations": { description: "Buses, trains, flights and other ways of travelling between places.", iconKey: "vehicles" },
  "Vehicles": { description: "Cars, bicycles and vehicle parts named in transport announcements.", iconKey: "vehicles" },
  "Weather & Climate": { description: "Forecasts, seasons and temperature words from Section 2 weather reports.", iconKey: "weather" },
  "Places & Venues": { description: "Public venues and landmarks you must locate and spell on a map.", iconKey: "places" },
  "Equipment & Tools": { description: "Workshop gear, lab apparatus and practical items for campus projects.", iconKey: "tools" },
  "The Arts & Media": { description: "Film, music, theatre and media vocabulary from arts talks.", iconKey: "media" },
  "Materials & Substances": { description: "Wood, metal, plastic and chemical substances named in science lectures.", iconKey: "science" },
  "Works & Jobs": { description: "Job titles and duties dictated in employment and volunteering talks.", iconKey: "work" },
  "Colors": { description: "Colour names and British spellings used in form and diagram tasks.", iconKey: "colors" },
  "Expressions & Time": { description: "Time phrases, durations and scheduling words dictated in Section 1.", iconKey: "time" },
  "Essential IELTS Exam Terms": { description: "Exam instructions, forms and academic terms tested across all four sections.", iconKey: "academic" },
};

export function resolveLexicalTopicMeta(rawTitle: string): {
  description: string;
  iconKey: LexicalIconKey;
} {
  const exact = EXACT_PACK_META[rawTitle.trim()];
  if (exact) return exact;
  const lower = rawTitle.toLowerCase();
  // Exact pack titles first — substring traps made Media match "ai" in
  // Entertainment and Food match Health via "nutrition".
  if (lower.includes('media')) return { description: 'Journalism, cinema, museums, traditions, and creative expression.', iconKey: 'media' };
  if (lower.includes('food')) return { description: 'Diet, agriculture, culinary habits, restaurants, and sustainable nutrition.', iconKey: 'food' };
  if (lower.includes('everyday')) return { description: 'Daily routines, shopping, home life, and natural conversational fluency.', iconKey: 'lifestyle' };
  if (lower.includes('lifestyle')) return { description: 'Well-being, leisure, hobbies, crafts, and balanced living.', iconKey: 'lifestyle' };
  if (lower.includes('c2') || lower.includes('band-9') || lower.includes('band 9')) return { description: 'Rare, precise C2 expressions for Band 9 lexical range.', iconKey: 'academic' };

  if (lower.includes('listening traps')) {
    return {
      description: 'Phonetic surprises, homophones, and British Listening Section 1–4 traps.',
      iconKey: 'listening'
    };
  }
  if (lower.includes('double letters')) {
    return {
      description: 'Double-consonant traps like accommodation, necessary, and questionnaire.',
      iconKey: 'spelling'
    };
  }
  if (lower.includes('silent letters')) {
    return {
      description: 'Easily dropped silent letters like environment, government, and psychology.',
      iconKey: 'silent'
    };
  }
  if (lower.includes('tricky vowels')) {
    return {
      description: 'Confusing vowel pairs (ei/ie, a/e, u/a) such as definitely, hierarchy, and gauge.',
      iconKey: 'opinion'
    };
  }
  if (lower.includes('academic writing')) {
    return {
      description: 'High-value formal nouns and adjectives tested in Task 1 & Task 2 essays.',
      iconKey: 'academic'
    };
  }
  if (lower.includes('days of the week') || lower.includes('months of the year')) {
    return {
      description: 'Days, months, and calendar words where capital and silent letters catch candidates.',
      iconKey: 'calendar'
    };
  }
  if (lower.includes('expressions & time') || lower.includes('time')) {
    return {
      description: 'Time phrases, durations, and scheduling words commonly dictated in Section 1.',
      iconKey: 'time'
    };
  }
  if (lower.includes('weather')) {
    return {
      description: 'Forecasts, seasons, temperatures, and climate terms tested in Section 2 & 4.',
      iconKey: 'weather'
    };
  }
  if (/\bsports?\b/.test(lower) || lower.includes('fitness')) {
    return {
      description: 'Sports clubs, equipment, venues, and fitness activities for Listening Part 1–2.',
      iconKey: 'sports'
    };
  }
  if (lower.includes('shape') || lower.includes('geometry')) {
    return {
      description: 'Geometric figures, layouts, and spatial shapes tested in map & diagram labelling.',
      iconKey: 'shapes'
    };
  }
  if (lower.includes('measurement') || lower.includes('dimension')) {
    return {
      description: 'Units, distances, weights, and dimensions frequently dictated in form-filling.',
      iconKey: 'measurement'
    };
  }
  if (lower.includes('vehicle') || lower.includes('transport')) {
    return {
      description: 'Commuting, vehicles, routes, and travel bookings tested across Sections 1 & 2.',
      iconKey: 'vehicles'
    };
  }
  if (lower.includes('equipment') || lower.includes('tool')) {
    return {
      description: 'Workshop gear, lab apparatus, and practical items for campus and field projects.',
      iconKey: 'tools'
    };
  }
  if (lower.includes('color') || lower.includes('colour')) {
    return {
      description: 'Shades, British spellings, and visual descriptors used in diagram & form tasks.',
      iconKey: 'colors'
    };
  }
  if (lower.includes('animal')) {
    return {
      description: 'Wildlife species, habitats, and conservation terms dictated in Section 4 talks.',
      iconKey: 'wildlife'
    };
  }
  if (lower.includes('plant') || lower.includes('botany')) {
    return {
      description: 'Flora, agriculture, forestry, and botanical terms from ecology lectures.',
      iconKey: 'environment'
    };
  }
  if (lower.includes('continent') || lower.includes('countr')) {
    return {
      description: 'Proper-noun geography, nationalities, and world regions requiring accurate caps.',
      iconKey: 'global'
    };
  }
  if (lower.includes('essential ielts exam')) {
    return {
      description: 'High-frequency exam instructions, forms, and academic terms tested across all parts.',
      iconKey: 'academic'
    };
  }
  if (lower.includes('academic') || lower.includes('verbs')) {
    return {
      description: 'Formal verbs, analytical nouns, and high-precision Task 2 and Reading vocabulary.',
      iconKey: 'academic'
    };
  }
  if (lower.includes('education') || lower.includes('study') || lower.includes('university') || lower.includes('college')) {
    return {
      description: 'Lectures, assignments, campus life, literacy, and higher-education policy.',
      iconKey: 'study'
    };
  }
  if (lower.includes('work') || lower.includes('career') || lower.includes('effort') || lower.includes('job')) {
    return {
      description: 'Jobs, interviews, workplace dynamics, productivity, and career progression.',
      iconKey: 'work'
    };
  }
  if (lower.includes('health') || lower.includes('medicine') || lower.includes('psychology') || lower.includes('nutrition')) {
    return {
      description: 'Public health, medicine, mental resilience, exercise, and wellbeing.',
      iconKey: 'health'
    };
  }
  if (lower.includes('food')) {
    return {
      description: 'Diet, agriculture, culinary habits, restaurants, and sustainable nutrition.',
      iconKey: 'food'
    };
  }
  if (lower.includes('environment') || lower.includes('climate') || lower.includes('nature') || lower.includes('wildlife') || lower.includes('landform')) {
    return {
      description: 'Ecosystems, biodiversity, weather patterns, clean energy, and conservation.',
      iconKey: 'environment'
    };
  }
  if (lower.includes('travel') || lower.includes('tour')) {
    return {
      description: 'Journeys, hospitality, cultural exchange, transport, and sustainable tourism.',
      iconKey: 'travel'
    };
  }
  if (lower.includes('cities') || lower.includes('urban') || lower.includes('city') || lower.includes('architecture') || lower.includes('home') || lower.includes('accommodation')) {
    return {
      description: 'Urban planning, housing, landmarks, transport networks, and infrastructure.',
      iconKey: 'cities'
    };
  }
  if (lower.includes('places') || lower.includes('venue')) {
    return {
      description: 'Buildings, public venues, landmarks, and finding your way on a map.',
      iconKey: 'places'
    };
  }
  if (lower.includes('tech') || /\bai\b/.test(lower)) {
    return {
      description: 'Automation, digital innovation, online privacy, and modern engineering.',
      iconKey: 'tech'
    };
  }
  if (lower.includes('science') || lower.includes('research') || lower.includes('material') || lower.includes('substance')) {
    return {
      description: 'Experiments, materials, empirical evidence, and scientific breakthroughs.',
      iconKey: 'science'
    };
  }
  if (lower.includes('economy') || lower.includes('finance') || lower.includes('business') || lower.includes('trade') || lower.includes('money') || lower.includes('marketing')) {
    return {
      description: 'Payments, banking, marketing, fiscal policy, and global commerce.',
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
  if (lower.includes('communication') || lower.includes('language') || lower.includes('clarif') || lower.includes('linguistic')) {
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
  if (lower.includes('opinion') || lower.includes('argument') || lower.includes('agree') || lower.includes('disagree') || lower.includes('rating') || lower.includes('qualities') || lower.includes('adjective')) {
    return {
      description: 'Descriptive adjectives, ratings, balanced viewpoints, and nuanced reasoning.',
      iconKey: 'opinion'
    };
  }
  if (lower.includes('lifestyle') || lower.includes('everyday') || lower.includes('leisure') || lower.includes('hobbies')) {
    return {
      description: 'Daily routines, hobbies, crafts, and natural conversational fluency.',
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
    description: `Curated Band 7–9 ${rawTitle.trim()} words with British dictation, memory tricks, and Bangla notes.`,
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
                className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] dark:hover:border-[#F4A62A]/60 p-4 sm:p-5 flex flex-col justify-between min-w-0 gap-4 transition cursor-pointer group"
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
