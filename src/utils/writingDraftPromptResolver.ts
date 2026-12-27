import { ALL_INITIAL_QUESTIONS } from '../data/comprehensiveQuestionBank';
import { IELTS_QUESTION_BANK } from '../data/ieltsQuestionBankData';
import { BAND_9_MODEL_ANSWERS } from '../data/band9ModelAnswers';
import { MOCK_EXAM_SETS } from '../data/mockExams';
import {
  ActiveLabDraftsState,
  loadActiveLabDrafts,
  saveActiveLabDrafts
} from '../services/adaptivePreferencesStore';

export const CD_WRITING_DRAFT_STORAGE_KEY = 'cdielts_writing_draft';

export const AIMOCK_DEFAULT_TASK2_PROMPT =
  'Some people believe that university education should be free for all citizens. To what extent do you agree or disagree?';

export const AIMOCK_DEFAULT_TASK1_PROMPT =
  'The chart compares the percentage of total electricity generated from renewable sources in Norway, Germany, the UK, and Japan between 2000 and 2024. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.';

export interface WritingTestSetLike {
  id: string;
  format?: 'Academic' | 'General Training';
  title: string;
  task1Title?: string;
  task1Prompt: string;
  task1SampleCandidateDraft?: string;
  task2Title?: string;
  task2Prompt: string;
  task2SampleCandidateDraft?: string;
}

export interface WritingPromptCatalogEntry {
  id: string;
  taskType: 1 | 2;
  title: string;
  prompt: string;
  format?: 'Academic' | 'General Training';
  setId?: string;
  sampleDraft?: string;
  strongPhrases?: string[];
  keywords?: string[];
}

export type PromptResolutionStatus =
  | 'matched_exam_set'
  | 'matched_catalog_prompt'
  | 'preserved_custom_prompt'
  | 'indeterminable'
  | 'clean_default';

export interface ResolvedWritingDraftResult {
  taskType: 1 | 2;
  draftText: string;
  promptText: string;
  promptId: string;
  promptTitle: string;
  matchedSetId?: string;
  sampleDraft?: string;
  status: PromptResolutionStatus;
  reattachedFromMismatch: boolean;
  note?: string;
}

export interface WritingDraftProvenance {
  mode: 'cd_exam' | 'practice';
  source: string;
  setId?: string;
  updatedAt: number;
}

export interface CDWritingDraftPayload {
  /** Origin of the draft text. Absent = legacy/unprovenanced: a strict
   *  CD room must not trust it as exam work. */
  provenance?: WritingDraftProvenance;
  examFormat?: 'Academic' | 'General Training';
  selectedSetIdx?: number;
  activeTask?: 1 | 2;
  task1Text?: string;
  task2Text?: string;
  task1Prompt?: string;
  task2Prompt?: string;
  task1PromptId?: string;
  task2PromptId?: string;
  task1PromptVerified?: boolean;
  task2PromptVerified?: boolean;
  task1ClearedAt?: number;
  task2ClearedAt?: number;
  timeRemainingSec?: number;
  /** Absolute epoch-ms deadline; refresh/exit never pauses the clock. */
  deadlineAt?: number;
  updatedAt?: number;
}

interface BuiltinExamSetPromptSeed {
  id: string;
  format: 'Academic' | 'General Training';
  title: string;
  task1Title: string;
  task1Prompt: string;
  task2Title: string;
  task2Prompt: string;
}

const BUILTIN_EXAM_SET_SEEDS: BuiltinExamSetPromptSeed[] = [
  {
    id: 'cam18_writing_set1',
    format: 'Academic',
    title: 'Practice Academic Writing Set 18',
    task1Title: 'Task 1: Renewable Electricity & Grid Modernisation',
    task1Prompt:
      'The bar chart and accompanying table below illustrate the percentage of total electricity generated from renewable sources across four nations between 2010 and 2025, alongside national grid storage investment. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.',
    task2Title: 'Task 2: Universal Free University Education',
    task2Prompt:
      'Some people believe that university education should be completely free for all citizens, regardless of their financial background. To what extent do you agree or disagree? Give reasons for your answer and include any relevant examples from your own knowledge or experience.'
  },
  {
    id: 'cam18_writing_set2',
    format: 'Academic',
    title: 'Practice Academic Writing Set 19',
    task1Title: 'Task 1: High-Speed Rail Passenger Volumes & Modal Shift',
    task1Prompt:
      'The chart and table below give information about annual high-speed rail passenger volumes (in millions) and domestic short-haul flight reductions across four corridors between 2010 and 2025. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.',
    task2Title: 'Task 2: Remote Work & Metropolitan Decentralisation',
    task2Prompt:
      'Many companies now allow employees to work from home permanently, leading some experts to predict the decline of major city centres. Do you think the advantages of remote working outweigh the disadvantages for individuals and society?'
  },
  {
    id: 'cam20_writing_set3',
    format: 'Academic',
    title: 'Practice Academic Writing Set 20',
    task1Title: 'Task 1: Desalination & Potable Water Supply in Arid Regions',
    task1Prompt:
      'The chart and table below show the daily volume of potable water produced by reverse-osmosis desalination (in million cubic meters) and energy consumption per cubic meter across four nations between 2010 and 2025. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.',
    task2Title: 'Task 2: Artificial Intelligence in Clinical Medical Diagnosis',
    task2Prompt:
      'In many modern hospitals, artificial intelligence software is now used to analyze medical scans and recommend treatments faster than human doctors. Do the advantages of relying on AI in healthcare outweigh the disadvantages?'
  },
  {
    id: 'cam21_writing_set4',
    format: 'Academic',
    title: 'Practice Academic Writing Set 21',
    task1Title: 'Task 1: Semiconductor Wafer Fabrication & R&D Expenditure',
    task1Prompt:
      'The chart and table below compare the percentage share of global semiconductor manufacturing capacity across four territories between 2010 and 2025, alongside annual R&D reinvestment rates. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.',
    task2Title: 'Task 2: Compulsory Financial Literacy & Life Skills in Secondary Schools',
    task2Prompt:
      'Many young people leave secondary school with strong theoretical knowledge in subjects like history and literature, but lack practical skills such as managing personal finances or basic nutrition. To what extent should schools replace traditional academic subjects with practical life skills?'
  },
  {
    id: 'gt_writing_set1',
    format: 'General Training',
    title: 'General Training Practice Set 1',
    task1Title: 'Task 1: Formal Letter to Local Council',
    task1Prompt:
      "You recently noticed that a local public park and children's playground in your neighborhood is in poor condition and needs maintenance. Write a letter to the local municipal council.",
    task2Title: 'Task 2: Youth Gap Year Between School and University',
    task2Prompt:
      'In many countries, young people are encouraged to take a year off to work or travel before starting university education. Do you think the advantages of this trend outweigh the disadvantages for young adults?'
  },
  {
    id: 'gt_writing_set2',
    format: 'General Training',
    title: 'General Training Practice Set 2',
    task1Title: 'Task 1: Semi-Formal Letter to Rental Landlord',
    task1Prompt:
      'You have been living in a rented apartment for the past six months. Recently, the central heating system stopped working and there is a water leak in the bathroom ceiling. Write a letter to your property landlord or letting agent.',
    task2Title: 'Task 2: Government Expenditure on Sports Facilities vs Hospitals',
    task2Prompt:
      'Some people believe that governments should invest heavily in public sports facilities and recreation centres to prevent health problems. Others argue that national funds should be prioritized for hospitals and medical care for the sick. Discuss both views and give your own opinion.'
  },
  {
    id: 'gt_writing_set3',
    format: 'General Training',
    title: 'General Training Practice Set 3',
    task1Title: 'Task 1: Informal Letter to a Friend About Relocating',
    task1Prompt:
      'You recently moved to a new city to start a new job. Write a letter to an English-speaking friend.',
    task2Title: 'Task 2: International Migration & Cultural Adaptation Challenges',
    task2Prompt:
      'An increasing number of professionals and families are choosing to live and work in foreign countries. What are the main reasons for this trend, and what challenges do these individuals typically face when adapting to a new country?'
  }
];

const TASK1_STUDIO_PROMPT_SEEDS = [
  {
    id: 'renewable_chart',
    title: 'Renewable Electricity Share Across 4 Nations (2000–2024)',
    prompt: AIMOCK_DEFAULT_TASK1_PROMPT,
    strongPhrases: ['renewable sources', 'norway', 'germany', 'japan']
  },
  {
    id: 'commute_table',
    title: 'Urban Commuter Mode Share & Average Travel Time (4 Global Cities)',
    prompt:
      'The table presents the percentage of commuters using four modes of transport alongside average one-way journey times in London, Tokyo, Melbourne, and Toronto. Summarise the main features and make relevant comparisons.',
    strongPhrases: ['london', 'tokyo', 'melbourne', 'toronto', 'commuters']
  },
  {
    id: 'waterfront_map',
    title: 'Harbourford Waterfront Redevelopment (1995 vs. 2025)',
    prompt:
      'The two maps illustrate how the Harbourford waterfront district changed between 1995 and 2025. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.',
    strongPhrases: ['harbourford', 'waterfront']
  },
  {
    id: 'geothermal_process',
    title: 'How a Geothermal Power Plant Generates Electricity',
    prompt:
      'The diagram illustrates the stages involved in generating electrical power from underground geothermal energy. Summarise the process by selecting and reporting the main stages.',
    strongPhrases: ['geothermal', 'injection well', 'turbine']
  }
];

const CURATED_PROMPT_HINTS: Record<string, { strongPhrases?: string[]; keywords?: string[] }> = {
  cam18_writing_set1: {
    strongPhrases: ['university education', 'tuition fees', 'higher education', 'free university'],
    keywords: ['university', 'tuition', 'college', 'degree', 'scholarships', 'loans', 'tertiary']
  },
  aimock_default_task2: {
    strongPhrases: ['university education', 'tuition fees', 'higher education', 'free university'],
    keywords: ['university', 'tuition', 'college', 'degree', 'scholarships', 'loans', 'tertiary']
  },
  cam21_writing_set4: {
    strongPhrases: ['practical life skills', 'personal finances', 'financial literacy', 'basic nutrition'],
    keywords: ['finances', 'financial', 'budget', 'nutrition', 'cooking', 'meals', 'history', 'literature', 'theoretical']
  },
  wri_2_gen_7: {
    strongPhrases: [
      'physical education',
      'compulsory physical',
      'physical education compulsory',
      'pe classes',
      'pe lessons',
      'physical activity',
      'physical fitness',
      'sports classes',
      'adolescent obesity',
      'childhood obesity',
      'personal freedom',
      'academic study time',
      'until age 18'
    ],
    keywords: [
      'physical',
      'compulsory',
      'mandatory',
      'require',
      'required',
      'daily',
      'intensive',
      'obesity',
      'exercise',
      'sports',
      'sport',
      'fitness',
      'athletic',
      'athletics',
      'sedentary',
      'adolescent',
      'freedom',
      'gym',
      'workout',
      'health',
      'healthy',
      'wellbeing',
      'active'
    ]
  },
  'practice-16': {
    strongPhrases: [
      'physical education classes',
      'replaced by academic subjects',
      'replacing physical education'
    ],
    keywords: [
      'physical',
      'replaced',
      'replacing',
      'exercise',
      'sports',
      'fitness'
    ]
  }
};

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one',
  'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now', 'old', 'see',
  'two', 'way', 'who', 'did', 'its', 'let', 'put', 'say', 'she', 'too', 'use', 'that', 'with',
  'have', 'this', 'will', 'your', 'from', 'they', 'know', 'want', 'been', 'good', 'much',
  'some', 'time', 'very', 'when', 'come', 'here', 'just', 'like', 'long', 'make', 'many',
  'more', 'only', 'over', 'such', 'take', 'than', 'them', 'well', 'were', 'what', 'which',
  'about', 'after', 'agree', 'also', 'although', 'among', 'argue', 'argued', 'argues',
  'around', 'because', 'become', 'becomes', 'becoming', 'before', 'being', 'believe',
  'believed', 'believes', 'between', 'both', 'cannot', 'could', 'countries', 'country',
  'debate', 'debated', 'development', 'disagree', 'discuss', 'discussion', 'does', 'doing',
  'during', 'each', 'effect', 'effects', 'either', 'ensure', 'essay', 'even', 'every',
  'example', 'examples', 'experience', 'extent', 'fact', 'factors', 'feel', 'first',
  'firstly', 'follow', 'following', 'furthermore', 'give', 'given', 'gives', 'global',
  'going', 'government', 'governments', 'great', 'greater', 'happens', 'having', 'help',
  'helps', 'however', 'important', 'improve', 'improved', 'improves', 'improving', 'include',
  'including', 'increase', 'increased', 'increases', 'increasing', 'individual',
  'individuals', 'instead', 'into', 'issue', 'issues', 'knowledge', 'large', 'larger',
  'lead', 'leading', 'leads', 'least', 'less', 'likely', 'made', 'main', 'major', 'makes',
  'making', 'matters', 'means', 'might', 'minimum', 'modern', 'moreover', 'most', 'must',
  'national', 'nations', 'need', 'needed', 'needs', 'negative', 'never', 'nonetheless',
  'nowadays', 'often', 'once', 'onto', 'opinion', 'opinions', 'order', 'other', 'others',
  'otherwise', 'ought', 'outweigh', 'overall', 'part', 'partly', 'parts', 'people', 'perhaps',
  'personal', 'place', 'play', 'point', 'points', 'policy', 'policies', 'positive',
  'possible', 'possibly', 'present', 'problem', 'problems', 'provide', 'provides', 'public',
  'quite', 'rather', 'really', 'reason', 'reasons', 'recent', 'recently', 'regarding',
  'regardless', 'relevant', 'remain', 'remains', 'report', 'reporting', 'result', 'results',
  'role', 'said', 'same', 'second', 'secondly', 'seem', 'seems', 'selecting', 'several',
  'should', 'show', 'shown', 'shows', 'since', 'societies', 'society', 'solution',
  'solutions', 'something', 'sometimes', 'state', 'still', 'strongly', 'summarise',
  'summarize', 'support', 'supports', 'take', 'taken', 'taking', 'tend', 'tends', 'their',
  'theirs', 'them', 'themselves', 'then', 'there', 'thereby', 'therefore', 'these', 'thing',
  'things', 'think', 'thinking', 'thinks', 'those', 'though', 'through', 'throughout',
  'thus', 'today', 'toward', 'towards', 'trend', 'trends', 'truly', 'under', 'until',
  'upon', 'used', 'using', 'various', 'very', 'view', 'views', 'well', 'what', 'whatever',
  'where', 'whereas', 'whether', 'while', 'whilst', 'whose', 'within', 'without', 'word',
  'words', 'world', 'worldwide', 'would', 'write', 'writing', 'written', 'years',
  'advantages', 'advantage', 'disadvantages', 'disadvantage', 'benefit', 'benefits',
  'drawback', 'drawbacks', 'challenge', 'challenges', 'impact', 'impacts', 'contrast',
  'conclusion', 'conclude', 'consequently', 'hand', 'side', 'sides', 'certainly', 'clearly',
  'undoubtedly', 'arguably', 'ultimately', 'essential', 'vital', 'necessary', 'crucial',
  'significant', 'significantly', 'consider', 'considered', 'considering', 'believe'
]);

// Generic educational setting and common IELTS essay framing words shared across many prompts.
// They must not falsely confirm an unrelated prompt (e.g. practical life skills vs physical education).
const SHARED_SETTING_WORDS = new Set([
  'school', 'schools', 'secondary', 'primary', 'academic', 'subject', 'subjects',
  'student', 'students', 'class', 'classes', 'teacher', 'teachers',
  'curriculum', 'study', 'studying', 'learning', 'education', 'educational', 'educat',
  'youth', 'young', 'teenager', 'teenagers', 'child', 'children', 'pupil', 'pupils',
  'strong', 'lack', 'basic', 'traditional', 'replace', 'replacing', 'life',
  'skill', 'skills', 'manage', 'managing', 'leave', 'leaving', 'critic', 'critics',
  'surging', 'rate', 'rates', 'age', 'citizen', 'citizens', 'society', 'general',
  'ability', 'abilities', 'future', 'world', 'modern', 'important', 'require', 'requires'
]);

function normalizeStem(word: string): string {
  if (word.length <= 4) return word;
  if (word.endsWith('ies') && word.length > 5) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 6) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 5) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 5) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 4) return word.slice(0, -1);
  return word;
}

export function extractDomainTokens(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const tokens = clean.split(/\s+/).filter(Boolean);
  const result = new Set<string>();
  for (const raw of tokens) {
    if (raw.length < 3 || STOPWORDS.has(raw)) continue;
    result.add(raw);
    const stem = normalizeStem(raw);
    if (stem.length >= 3 && !STOPWORDS.has(stem)) {
      result.add(stem);
    }
  }
  return result;
}

export function countDraftWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
}

export function promptsLookEquivalent(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const normA = a.toLowerCase().replace(/\s+/g, ' ').trim();
  const normB = b.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.length >= 35 && normB.includes(normA.slice(0, 35))) return true;
  if (normB.length >= 35 && normA.includes(normB.slice(0, 35))) return true;
  return false;
}

export function buildWritingPromptCatalog(
  extraExamSets?: WritingTestSetLike[]
): WritingPromptCatalogEntry[] {
  const entries: WritingPromptCatalogEntry[] = [];
  const seenPrompts = new Set<string>();

  const pushEntry = (entry: WritingPromptCatalogEntry) => {
    const promptKey = `${entry.taskType}::${entry.prompt.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 120)}`;
    if (!entry.prompt.trim() || seenPrompts.has(promptKey)) return;
    seenPrompts.add(promptKey);
    const hint = CURATED_PROMPT_HINTS[entry.setId || entry.id] || CURATED_PROMPT_HINTS[entry.id];
    entries.push({
      ...entry,
      strongPhrases: entry.strongPhrases || hint?.strongPhrases,
      keywords: entry.keywords || hint?.keywords
    });
  };

  if (Array.isArray(extraExamSets)) {
    for (const set of extraExamSets) {
      if (set.task2Prompt) {
        pushEntry({
          id: `${set.id}_task2`,
          taskType: 2,
          title: set.task2Title || set.title,
          prompt: set.task2Prompt,
          format: set.format,
          setId: set.id,
          sampleDraft: set.task2SampleCandidateDraft
        });
      }
      if (set.task1Prompt) {
        pushEntry({
          id: `${set.id}_task1`,
          taskType: 1,
          title: set.task1Title || set.title,
          prompt: set.task1Prompt,
          format: set.format,
          setId: set.id,
          sampleDraft: set.task1SampleCandidateDraft
        });
      }
    }
  }

  for (const seed of BUILTIN_EXAM_SET_SEEDS) {
    pushEntry({
      id: `${seed.id}_task2`,
      taskType: 2,
      title: seed.task2Title,
      prompt: seed.task2Prompt,
      format: seed.format,
      setId: seed.id
    });
    pushEntry({
      id: `${seed.id}_task1`,
      taskType: 1,
      title: seed.task1Title,
      prompt: seed.task1Prompt,
      format: seed.format,
      setId: seed.id
    });
  }

  for (const mock of MOCK_EXAM_SETS) {
    if (mock.writingPrompt) {
      pushEntry({
        id: mock.id,
        taskType: 2,
        title: mock.title,
        prompt: mock.writingPrompt,
        format: mock.format,
        sampleDraft: mock.modelEssay
      });
    }
    if (mock.task1Prompt) {
      pushEntry({
        id: `${mock.id}_task1`,
        taskType: 1,
        title: `${mock.title} · Task 1`,
        prompt: mock.task1Prompt,
        format: mock.format,
        sampleDraft: mock.task1Model
      });
    }
  }

  for (const q of ALL_INITIAL_QUESTIONS) {
    if (q.module !== 'writing') continue;
    const isTask1 = q.section === 1 || q.questionType.startsWith('task1');
    pushEntry({
      id: q.id,
      taskType: isTask1 ? 1 : 2,
      title: q.topic || q.id,
      prompt: q.prompt
    });
  }

  for (const item of IELTS_QUESTION_BANK) {
    if (item.module !== 'Writing Task 1' && item.module !== 'Writing Task 2') continue;
    pushEntry({
      id: item.id,
      taskType: item.module === 'Writing Task 1' ? 1 : 2,
      title: item.title,
      prompt: item.prompt,
      sampleDraft: item.modelAnswer
    });
  }

  for (const ma of BAND_9_MODEL_ANSWERS) {
    const modelText = ma.annotatedParagraphs
      .map((para) => para.map((seg) => seg.text).join(''))
      .join('\n\n');
    pushEntry({
      id: ma.id,
      taskType: ma.taskType === 'Task 1' ? 1 : 2,
      title: ma.title,
      prompt: ma.prompt,
      sampleDraft: modelText
    });
  }

  for (const t1 of TASK1_STUDIO_PROMPT_SEEDS) {
    pushEntry({
      id: t1.id,
      taskType: 1,
      title: t1.title,
      prompt: t1.prompt,
      strongPhrases: t1.strongPhrases
    });
  }

  pushEntry({
    id: 'aimock_default_task2',
    taskType: 2,
    title: 'Universal Free University Education',
    prompt: AIMOCK_DEFAULT_TASK2_PROMPT
  });

  return entries;
}

export interface PromptMatchScore {
  score: number;
  domainHits: number;
  phraseHits: number;
}

export function scoreDraftAgainstPrompt(
  draftText: string,
  promptText: string,
  entry?: Pick<WritingPromptCatalogEntry, 'title' | 'strongPhrases' | 'keywords'>,
  tokenDocumentFrequency?: Map<string, number>
): PromptMatchScore {
  const lowerDraft = draftText.toLowerCase();
  const draftTokens = extractDomainTokens(draftText);
  if (draftTokens.size === 0) {
    return { score: 0, domainHits: 0, phraseHits: 0 };
  }

  // Score only the prompt itself (plus curated keywords/phrases) so synthetic UI titles like
  // "Compulsory Financial Literacy & Life Skills" never inject unrelated words ("compulsory").
  const promptSource = promptText.trim() ? promptText : entry?.title || '';
  const promptTokens = extractDomainTokens(promptSource);
  if (entry?.keywords) {
    for (const kw of entry.keywords) {
      const kLower = kw.toLowerCase();
      promptTokens.add(kLower);
      promptTokens.add(normalizeStem(kLower));
    }
  }

  let score = 0;
  let domainHits = 0;
  const countedStems = new Set<string>();

  for (const pTok of promptTokens) {
    const base = normalizeStem(pTok);
    if (countedStems.has(base)) continue;
    if (SHARED_SETTING_WORDS.has(pTok) || SHARED_SETTING_WORDS.has(base)) continue;
    if (draftTokens.has(pTok) || draftTokens.has(base)) {
      countedStems.add(base);
      domainHits += 1;
      const df = tokenDocumentFrequency?.get(base) ?? 2;
      const weight = df <= 3 ? 3 : df <= 7 ? 2 : 1;
      score += weight;
    }
  }

  let phraseHits = 0;
  const phrases = new Set<string>(entry?.strongPhrases || []);
  // Automatically generate 2-word topic phrases from prompt text (requiring at least one non-setting word)
  const cleanWords = promptText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  for (let i = 0; i < cleanWords.length - 1; i++) {
    const w1 = cleanWords[i];
    const w2 = cleanWords[i + 1];
    if (SHARED_SETTING_WORDS.has(w1) && SHARED_SETTING_WORDS.has(w2)) continue;
    phrases.add(`${w1} ${w2}`);
  }

  for (const phrase of phrases) {
    if (phrase.length >= 6 && lowerDraft.includes(phrase.toLowerCase())) {
      phraseHits += 1;
      score += 5;
    }
  }

  return { score, domainHits, phraseHits };
}

function buildTokenDocFrequency(catalog: WritingPromptCatalogEntry[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const entry of catalog) {
    const uniqueStems = new Set<string>();
    for (const tok of extractDomainTokens(`${entry.prompt} ${entry.title}`)) {
      uniqueStems.add(normalizeStem(tok));
    }
    for (const stem of uniqueStems) {
      df.set(stem, (df.get(stem) || 0) + 1);
    }
  }
  return df;
}

export function findBestCatalogPromptMatch(
  draftText: string,
  taskType: 1 | 2,
  catalog: WritingPromptCatalogEntry[]
): { entry: WritingPromptCatalogEntry; metrics: PromptMatchScore } | null {
  const candidates = catalog.filter((c) => c.taskType === taskType);
  if (candidates.length === 0) return null;

  const df = buildTokenDocFrequency(candidates);
  let best: { entry: WritingPromptCatalogEntry; metrics: PromptMatchScore } | null = null;

  for (const entry of candidates) {
    const metrics = scoreDraftAgainstPrompt(draftText, entry.prompt, entry, df);
    if (
      !best ||
      metrics.score > best.metrics.score ||
      (metrics.score === best.metrics.score && metrics.phraseHits > best.metrics.phraseHits)
    ) {
      best = { entry, metrics };
    }
  }

  return best;
}

export function readCDWritingDraftStorage(): CDWritingDraftPayload | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CD_WRITING_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as CDWritingDraftPayload) : null;
  } catch {
    return null;
  }
}

/** A CD draft is trusted as exam work only when stamped cd_exam.
 *  Legacy/unprovenanced and Practice-stamped drafts are not. */
export function isTrustedCdWritingDraft(
  draft: CDWritingDraftPayload | null | undefined
): draft is CDWritingDraftPayload {
  return Boolean(draft && draft.provenance?.mode === 'cd_exam');
}

export function writeCDWritingDraftStorage(payload: CDWritingDraftPayload): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CD_WRITING_DRAFT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

function isKnownDefaultOrSetPrompt(promptText: string, examSets?: WritingTestSetLike[]): boolean {
  if (!promptText.trim()) return false;
  if (promptsLookEquivalent(promptText, AIMOCK_DEFAULT_TASK2_PROMPT)) return true;
  if (promptsLookEquivalent(promptText, AIMOCK_DEFAULT_TASK1_PROMPT)) return true;
  for (const seed of BUILTIN_EXAM_SET_SEEDS) {
    if (
      promptsLookEquivalent(promptText, seed.task1Prompt) ||
      promptsLookEquivalent(promptText, seed.task2Prompt)
    ) {
      return true;
    }
  }
  if (examSets) {
    for (const s of examSets) {
      if (
        promptsLookEquivalent(promptText, s.task1Prompt) ||
        promptsLookEquivalent(promptText, s.task2Prompt)
      ) {
        return true;
      }
    }
  }
  return false;
}

export function resolveWritingTaskDraft(params: {
  taskType: 1 | 2;
  initialText?: string;
  initialPrompt?: string;
  examSets?: WritingTestSetLike[];
  preferExamFormat?: 'Academic' | 'General Training';
  cdDraftOverride?: CDWritingDraftPayload | null;
  labDraftsOverride?: ActiveLabDraftsState | null;
}): ResolvedWritingDraftResult {
  const { taskType, initialText, initialPrompt, examSets, preferExamFormat } = params;
  const cdDraft = params.cdDraftOverride !== undefined ? params.cdDraftOverride : readCDWritingDraftStorage();
  const labDrafts = params.labDraftsOverride !== undefined ? params.labDraftsOverride : loadActiveLabDrafts();

  const catalog = buildWritingPromptCatalog(examSets);
  const taskCatalog = catalog.filter((c) => c.taskType === taskType);
  const df = buildTokenDocFrequency(taskCatalog);

  const cdText = taskType === 2 ? cdDraft?.task2Text || '' : cdDraft?.task1Text || '';
  const labText = taskType === 2 ? labDrafts?.writingTask2Draft || '' : labDrafts?.writingTask1Draft || '';

  const cdPrompt = taskType === 2 ? cdDraft?.task2Prompt || '' : cdDraft?.task1Prompt || '';
  const labPrompt = taskType === 2 ? labDrafts?.writingTask2Prompt || '' : labDrafts?.writingTask1Prompt || '';

  const cdPromptId = taskType === 2 ? cdDraft?.task2PromptId || '' : cdDraft?.task1PromptId || '';
  const labPromptId = taskType === 2 ? labDrafts?.writingTask2PromptId || '' : labDrafts?.writingTask1PromptId || '';

  const cdVerified = taskType === 2 ? Boolean(cdDraft?.task2PromptVerified) : Boolean(cdDraft?.task1PromptVerified);
  const labVerified =
    taskType === 2 ? Boolean(labDrafts?.writingTask2PromptVerified) : Boolean(labDrafts?.writingTask1PromptVerified);

  const cdUpdatedAt = typeof cdDraft?.updatedAt === 'number' ? cdDraft.updatedAt : 0;
  const labUpdatedAt = typeof labDrafts?.updatedAt === 'number' ? labDrafts.updatedAt : 0;
  const taskClearedAt =
    taskType === 2
      ? typeof cdDraft?.task2ClearedAt === 'number'
        ? cdDraft.task2ClearedAt
        : 0
      : typeof cdDraft?.task1ClearedAt === 'number'
      ? cdDraft.task1ClearedAt
      : 0;
  const effectiveLabText = taskClearedAt > labUpdatedAt ? '' : labText;

  let draftText = '';
  let savedPromptText = '';
  let savedPromptId = '';
  let promptVerified = false;

  if (initialText && initialText.trim()) {
    draftText = initialText;
    savedPromptText = initialPrompt || '';
    promptVerified = Boolean(initialPrompt);
  } else if (cdText.trim() && effectiveLabText.trim()) {
    // Both stores have text; prefer newer timestamp, or verified prompt when texts are identical
    if (cdText.trim() === effectiveLabText.trim()) {
      draftText = effectiveLabText;
      if (labVerified || !cdVerified) {
        savedPromptText = labPrompt || cdPrompt;
        savedPromptId = labPromptId || cdPromptId;
        promptVerified = labVerified || cdVerified;
      } else {
        savedPromptText = cdPrompt || labPrompt;
        savedPromptId = cdPromptId || labPromptId;
        promptVerified = cdVerified;
      }
    } else if (labUpdatedAt > cdUpdatedAt) {
      draftText = effectiveLabText;
      savedPromptText = labPrompt;
      savedPromptId = labPromptId;
      promptVerified = labVerified;
    } else {
      draftText = cdText;
      savedPromptText = cdPrompt;
      savedPromptId = cdPromptId;
      promptVerified = cdVerified;
    }
  } else if (cdText.trim()) {
    draftText = cdText;
    savedPromptText = cdPrompt;
    savedPromptId = cdPromptId;
    promptVerified = cdVerified;
  } else if (effectiveLabText.trim()) {
    draftText = effectiveLabText;
    savedPromptText = labPrompt;
    savedPromptId = labPromptId;
    promptVerified = labVerified;
  }

  // Fallback default prompt if no saved draft exists
  if (!draftText.trim()) {
    const defaultEntry =
      taskType === 2
        ? taskCatalog.find((c) => c.id === 'aimock_default_task2') || taskCatalog[0]
        : taskCatalog.find((c) => c.id === (labPromptId || 'renewable_chart')) || taskCatalog[0];

    const fallbackPrompt = initialPrompt || savedPromptText || defaultEntry?.prompt || AIMOCK_DEFAULT_TASK2_PROMPT;
    const matchedExamEntry = taskCatalog.find(
      (c) => c.setId && promptsLookEquivalent(c.prompt, fallbackPrompt)
    );

    return {
      taskType,
      draftText: '',
      promptText: fallbackPrompt,
      promptId: matchedExamEntry?.id || savedPromptId || defaultEntry?.id || '',
      promptTitle: matchedExamEntry?.title || defaultEntry?.title || `Task ${taskType}`,
      matchedSetId: matchedExamEntry?.setId,
      sampleDraft: matchedExamEntry?.sampleDraft || defaultEntry?.sampleDraft,
      status: 'clean_default',
      reattachedFromMismatch: false
    };
  }

  const wordCount = countDraftWords(draftText);

  // If caller explicitly passed initialPrompt alongside initialText, honour it unless blank
  if (initialPrompt && initialPrompt.trim() && initialText && initialText.trim()) {
    const matchedExamEntry = taskCatalog.find((c) => promptsLookEquivalent(c.prompt, initialPrompt));
    return {
      taskType,
      draftText,
      promptText: initialPrompt,
      promptId: matchedExamEntry?.id || savedPromptId || `custom_t${taskType}`,
      promptTitle: matchedExamEntry?.title || `Task ${taskType} Prompt`,
      matchedSetId: matchedExamEntry?.setId,
      sampleDraft: matchedExamEntry?.sampleDraft,
      status: matchedExamEntry?.setId ? 'matched_exam_set' : 'preserved_custom_prompt',
      reattachedFromMismatch: false
    };
  }

  // Try resolving savedPromptId if we didn't have savedPromptText
  if (!savedPromptText.trim() && savedPromptId) {
    const byId = taskCatalog.find((c) => c.id === savedPromptId || c.setId === savedPromptId);
    if (byId) {
      savedPromptText = byId.prompt;
    }
  }

  // Check alignment between draft text and prompt across both verified and legacy drafts
  const bestCatalog = findBestCatalogPromptMatch(draftText, taskType, catalog);
  const savedIsDefaultOrSet = isKnownDefaultOrSetPrompt(savedPromptText, examSets);
  const savedEntry = savedPromptText
    ? taskCatalog.find((c) => promptsLookEquivalent(c.prompt, savedPromptText))
    : undefined;
  const savedMetrics = savedPromptText
    ? scoreDraftAgainstPrompt(draftText, savedPromptText, savedEntry, df)
    : { score: 0, domainHits: 0, phraseHits: 0 };

  const overshadowedByDifferentMatch =
    Boolean(bestCatalog) &&
    !promptsLookEquivalent(bestCatalog!.entry.prompt, savedPromptText) &&
    bestCatalog!.metrics.score >= 8 &&
    savedMetrics.phraseHits === 0 &&
    (bestCatalog!.metrics.phraseHits >= 1 || bestCatalog!.metrics.score >= savedMetrics.score * 1.8);

  const verifiedMatchesCustomOrConsistentPrompt =
    promptVerified &&
    Boolean(savedPromptText.trim()) &&
    (!savedIsDefaultOrSet ||
      wordCount < 25 ||
      (!overshadowedByDifferentMatch &&
        (savedMetrics.domainHits >= 1 || savedMetrics.phraseHits >= 1)));

  // If saved prompt was verified at write-time and is NOT contradicted by a mismatched built-in prompt, keep it
  if (verifiedMatchesCustomOrConsistentPrompt) {
    const exactCatalogMatch = taskCatalog.find((c) => promptsLookEquivalent(c.prompt, savedPromptText));
    const belongsToSelectedFormatSet =
      exactCatalogMatch?.setId &&
      (!preferExamFormat || !exactCatalogMatch.format || exactCatalogMatch.format === preferExamFormat);

    return {
      taskType,
      draftText,
      promptText: exactCatalogMatch?.prompt || savedPromptText,
      promptId: exactCatalogMatch?.id || savedPromptId || `custom_t${taskType}`,
      promptTitle: exactCatalogMatch?.title || `Saved Draft Prompt`,
      matchedSetId: belongsToSelectedFormatSet ? exactCatalogMatch?.setId : undefined,
      sampleDraft: exactCatalogMatch?.sampleDraft,
      status: belongsToSelectedFormatSet
        ? 'matched_exam_set'
        : exactCatalogMatch
        ? 'matched_catalog_prompt'
        : 'preserved_custom_prompt',
      reattachedFromMismatch: false,
      note: belongsToSelectedFormatSet
        ? undefined
        : `Restored saved draft (${wordCount} words) under its original prompt.`
    };
  }

  // 1. If the draft carried its own custom prompt (NOT one of the auto-stamped built-in set prompts)
  if (savedPromptText.trim() && !savedIsDefaultOrSet) {
    const severelyContradicts =
      wordCount >= 30 &&
      savedMetrics.domainHits === 0 &&
      savedMetrics.phraseHits === 0 &&
      bestCatalog &&
      bestCatalog.metrics.score >= 8;

    if (!severelyContradicts) {
      return {
        taskType,
        draftText,
        promptText: savedPromptText,
        promptId: savedEntry?.id || savedPromptId || `custom_t${taskType}`,
        promptTitle: savedEntry?.title || 'Saved Draft Original Prompt',
        matchedSetId: savedEntry?.setId,
        sampleDraft: savedEntry?.sampleDraft,
        status: savedEntry ? 'matched_catalog_prompt' : 'preserved_custom_prompt',
        reattachedFromMismatch: false,
        note: `Restored saved draft (${wordCount} words) under its original prompt.`
      };
    }
  }

  // 2. Check if stored built-in prompt genuinely aligns with the draft text
  const savedPromptStronglyMatches =
    Boolean(savedPromptText.trim()) &&
    (wordCount < 25 ||
      ((savedMetrics.domainHits >= 2 || savedMetrics.phraseHits >= 1) &&
        !overshadowedByDifferentMatch));

  if (savedPromptStronglyMatches && savedEntry) {
    const belongsToExamSet =
      Boolean(savedEntry.setId) &&
      (!preferExamFormat || !savedEntry.format || savedEntry.format === preferExamFormat);
    return {
      taskType,
      draftText,
      promptText: savedEntry.prompt,
      promptId: savedEntry.id,
      promptTitle: savedEntry.title,
      matchedSetId: belongsToExamSet ? savedEntry.setId : undefined,
      sampleDraft: savedEntry.sampleDraft,
      status: belongsToExamSet ? 'matched_exam_set' : 'matched_catalog_prompt',
      reattachedFromMismatch: false
    };
  }

  // 3. Stored prompt was missing or mismatched — try confident catalog recovery
  const hasConfidentCatalogMatch =
    bestCatalog !== null &&
    ((bestCatalog.metrics.phraseHits >= 1 && bestCatalog.metrics.score >= 6) ||
      (bestCatalog.metrics.domainHits >= 3 && bestCatalog.metrics.score >= 7));

  if (hasConfidentCatalogMatch && bestCatalog) {
    const { entry } = bestCatalog;
    const belongsToExamSet =
      Boolean(entry.setId) &&
      (!preferExamFormat || !entry.format || entry.format === preferExamFormat);
    const wasReattached =
      !savedPromptText.trim() || !promptsLookEquivalent(savedPromptText, entry.prompt);

    return {
      taskType,
      draftText,
      promptText: entry.prompt,
      promptId: entry.id,
      promptTitle: entry.title,
      matchedSetId: belongsToExamSet ? entry.setId : undefined,
      sampleDraft: entry.sampleDraft,
      status: belongsToExamSet ? 'matched_exam_set' : 'matched_catalog_prompt',
      reattachedFromMismatch: wasReattached,
      note: wasReattached
        ? `Restored saved draft (${wordCount} words) and re-attached it to its matching prompt: ${entry.title}.`
        : undefined
    };
  }

  // 4. Original prompt truly cannot be determined — NEVER silently attach to an unrelated prompt!
  const preservedOwnPrompt = !savedIsDefaultOrSet ? savedPromptText.trim() : '';
  return {
    taskType,
    draftText,
    promptText: preservedOwnPrompt,
    promptId: preservedOwnPrompt ? savedPromptId || `unknown_t${taskType}` : `indeterminable_t${taskType}`,
    promptTitle: 'Original Prompt Unverified',
    matchedSetId: undefined,
    sampleDraft: '',
    status: 'indeterminable',
    reattachedFromMismatch: Boolean(savedPromptText.trim()),
    note: preservedOwnPrompt
      ? `Original test set for this ${wordCount}-word draft could not be determined. Showing the draft with its own preserved prompt text instead of attaching it to a different prompt.`
      : `The original prompt for this ${wordCount}-word saved draft could not be determined, so it is shown without an unrelated test prompt.`
  };
}

export function syncWritingTaskToBothStores(params: {
  taskType: 1 | 2;
  draftText: string;
  promptText: string;
  promptId?: string;
  promptVerified?: boolean;
  examFormat?: 'Academic' | 'General Training';
  selectedSetIdx?: number;
  activeTask?: 1 | 2;
  timeRemainingSec?: number;
  /** Origin of this draft. Default 'practice': Practice text is written
   *  to the lab store ONLY and must never seed a strict CD exam. Only a
   *  genuine CD-exam caller may write the CD draft store. */
  provenanceMode?: 'cd_exam' | 'practice';
  provenanceSource?: string;
}): void {
  const now = Date.now();
  const provenanceMode = params.provenanceMode ?? 'practice';

  if (provenanceMode === 'cd_exam') {
    const existingCd = readCDWritingDraftStorage() || {};
    const nextCd: CDWritingDraftPayload = {
      ...existingCd,
      provenance: {
        mode: 'cd_exam',
        source: params.provenanceSource || 'cd_writing_room',
        updatedAt: now
      },
      examFormat: params.examFormat ?? existingCd.examFormat ?? 'Academic',
      selectedSetIdx: params.selectedSetIdx ?? existingCd.selectedSetIdx ?? 0,
      activeTask: params.activeTask ?? existingCd.activeTask ?? params.taskType,
      timeRemainingSec: params.timeRemainingSec ?? existingCd.timeRemainingSec ?? 3600,
      updatedAt: now
    };

    if (params.taskType === 2) {
      nextCd.task2Text = params.draftText;
      nextCd.task2Prompt = params.promptText;
      nextCd.task2PromptId = params.promptId || existingCd.task2PromptId || '';
      nextCd.task2PromptVerified = Boolean(params.promptVerified);
    } else {
      nextCd.task1Text = params.draftText;
      nextCd.task1Prompt = params.promptText;
      nextCd.task1PromptId = params.promptId || existingCd.task1PromptId || '';
      nextCd.task1PromptVerified = Boolean(params.promptVerified);
    }

    writeCDWritingDraftStorage(nextCd);
  }

  const labUpdate: Partial<ActiveLabDraftsState> = {
    activeModule: 'writing',
    updatedAt: now
  };
  if (params.taskType === 2) {
    labUpdate.writingTask2Draft = params.draftText;
    labUpdate.writingTask2Prompt = params.promptText;
    labUpdate.writingTask2PromptId = params.promptId || '';
    labUpdate.writingTask2PromptVerified = Boolean(params.promptVerified);
  } else {
    labUpdate.writingTask1Draft = params.draftText;
    labUpdate.writingTask1Prompt = params.promptText;
    if (params.promptId) {
      labUpdate.writingTask1PromptId = params.promptId;
    }
    labUpdate.writingTask1PromptVerified = Boolean(params.promptVerified);
  }
  saveActiveLabDrafts(labUpdate);
}

export function clearWritingTaskFromBothStores(taskType: 1 | 2): void {
  const now = Date.now();
  const existingCd = readCDWritingDraftStorage() || {};
  const nextCd: CDWritingDraftPayload = {
    ...existingCd,
    updatedAt: now
  };
  if (taskType === 2) {
    nextCd.task2Text = '';
    nextCd.task2Prompt = '';
    nextCd.task2PromptId = '';
    nextCd.task2PromptVerified = false;
    nextCd.task2ClearedAt = now;
  } else {
    nextCd.task1Text = '';
    nextCd.task1Prompt = '';
    nextCd.task1PromptId = '';
    nextCd.task1PromptVerified = false;
    nextCd.task1ClearedAt = now;
  }
  writeCDWritingDraftStorage(nextCd);

  if (taskType === 2) {
    saveActiveLabDrafts({
      activeModule: 'writing',
      writingTask2Draft: '',
      writingTask2Prompt: '',
      writingTask2PromptId: '',
      writingTask2PromptVerified: false,
      updatedAt: now
    });
  } else {
    saveActiveLabDrafts({
      activeModule: 'writing',
      writingTask1Draft: '',
      writingTask1Prompt: '',
      writingTask1PromptVerified: false,
      updatedAt: now
    });
  }
}
