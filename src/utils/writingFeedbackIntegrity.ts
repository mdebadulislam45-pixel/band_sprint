export type WritingCriterionCode = 'TA' | 'TR' | 'CC' | 'LR' | 'GRA';
export type WritingCorrectionCategory = 'grammar' | 'lexical' | 'cohesion' | 'task';

export interface WritingSentenceChange {
  original: string;
  corrected: string;
  oneLineReason: string;
  criterion: WritingCriterionCode;
  category: WritingCorrectionCategory;
}

export interface WritingLineCorrection {
  id: string;
  studentSentence: string;
  correctedSentence: string;
  oneLineReason: string;
  criterion: WritingCriterionCode;
  category: WritingCorrectionCategory;
  changes?: WritingSentenceChange[];
}

export interface SentenceAuditOptions {
  taskType?: 'task1' | 'task2' | 1 | 2;
  includeLexical?: boolean;
  includeMechanicalCohesion?: boolean;
  includeTerminalPunctuation?: boolean;
  /** When repairing an AI-generated rewrite, only apply lexical/cohesion upgrades that already appeared in studentSentence. */
  studentSentenceForLexicalCheck?: string;
}

export interface SentenceAuditResult {
  correctedSentence: string;
  changes: WritingSentenceChange[];
  matchedVocabUpgrades: Array<{ original: string; upgraded: string; explanation: string }>;
}

const GENERIC_IELTS_PROMPT_WORDS = new Set([
  'about', 'above', 'academic', 'according', 'account', 'across', 'advantages',
  'agree', 'among', 'amount', 'answer', 'argument', 'arguments', 'around', 'asked',
  'band', 'based', 'because', 'become', 'before', 'begin', 'being', 'believe',
  'below', 'benefit', 'benefits', 'between', 'both', 'candidates', 'causes',
  'changes', 'chart', 'charts', 'clear', 'compare', 'compares', 'comparing',
  'comparison', 'comparisons', 'complete', 'consider', 'could', 'countries',
  'country', 'data', 'debate', 'describe', 'details', 'development', 'diagram',
  'disagree', 'disadvantages', 'discuss', 'discussion', 'does', 'doing', 'done',
  'drawback', 'drawbacks', 'during', 'each', 'effect', 'effects', 'either',
  'essay', 'evaluate', 'every', 'example', 'examples', 'experience', 'explain',
  'extent', 'factor', 'factors', 'features', 'figures', 'first', 'following',
  'for', 'form', 'formal', 'from', 'further', 'general', 'give', 'given',
  'gives', 'good', 'graph', 'great', 'greater', 'have', 'having', 'help',
  'here', 'however', 'idea', 'ideas', 'illustrate', 'illustrates', 'impact',
  'impacts', 'important', 'include', 'including', 'increase', 'increased',
  'increasing', 'individuals', 'information', 'issue', 'issues', 'just', 'keep',
  'know', 'knowledge',
  'large', 'larger', 'least', 'less', 'letter', 'like', 'likely', 'line',
  'local', 'long', 'made', 'main', 'major', 'make', 'making', 'many', 'maps',
  'matter', 'mean', 'measures', 'modern', 'more', 'most', 'much', 'must',
  'need', 'negative', 'neither', 'next', 'note', 'number', 'numbers', 'often',
  'only', 'opinion', 'opinions', 'order', 'other', 'others', 'outweigh',
  'over', 'overall', 'own', 'part', 'particular', 'people', 'percent',
  'percentage', 'period', 'personal', 'place', 'point', 'points', 'positive',
  'possible', 'prefer', 'present', 'presents', 'problem', 'problems',
  'process', 'prompt', 'proportion', 'proportions', 'provide', 'provided',
  'question', 'quite', 'rather', 'reason', 'reasons', 'recent', 'recently',
  'regarding', 'related', 'relevant', 'report', 'reporting', 'response',
  'result', 'results', 'role', 'said', 'same', 'several', 'should', 'show',
  'showing', 'shown', 'shows', 'side', 'sides', 'significant', 'since',
  'situation', 'small', 'society', 'solution', 'solutions', 'some', 'someone',
  'something', 'state', 'statement', 'still', 'study', 'such', 'suggest',
  'summarise', 'summarize', 'summary', 'support', 'supports', 'table', 'take',
  'task', 'tend', 'than', 'that', 'their', 'them', 'themselves', 'then',
  'there', 'these', 'they', 'thing', 'things', 'think', 'this', 'those',
  'though', 'three', 'through', 'time', 'times', 'today', 'together', 'topic',
  'total', 'training', 'trend', 'trends', 'true', 'two', 'under', 'until',
  'used', 'using', 'various', 'very', 'view', 'views', 'want', 'ways', 'well',
  'were', 'what', 'when', 'where', 'whereas', 'whether', 'which', 'while',
  'whole', 'whom', 'whose', 'will', 'with', 'within', 'without', 'word',
  'words', 'world', 'would', 'write', 'writing', 'written', 'year', 'years',
  'your', 'yours'
]);

const PLACEHOLDER_MODEL_PATTERNS = [
  /^no model (essay|answer)/i,
  /^sample band \d/i,
  /^model essay unavailable/i,
  /^unavailable/i,
  /^n\/a$/i,
  /^not available/i,
  /^placeholder/i
];

function stemWord(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (w.length <= 4) return w;
  if (w.endsWith('ations') && w.length > 7) return w.slice(0, -6);
  if (w.endsWith('ation') && w.length > 6) return w.slice(0, -5);
  if (w.endsWith('ments') && w.length > 6) return w.slice(0, -5);
  if (w.endsWith('ment') && w.length > 5) return w.slice(0, -4);
  if (w.endsWith('ings') && w.length > 6) return w.slice(0, -4);
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ies') && w.length > 5) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ers') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 5) return w.slice(0, -2);
  if (w.endsWith('es') && w.length > 5) return w.slice(0, -2);
  if (w.endsWith('s') && w.length > 4 && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

function extractDistinctiveTopicStems(text: string): Set<string> {
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const stems = new Set<string>();
  for (const token of tokens) {
    for (const part of token.split('-')) {
      const clean = part.trim();
      if (clean.length < 4) continue;
      if (/^\d+$/.test(clean)) continue;
      if (GENERIC_IELTS_PROMPT_WORDS.has(clean)) continue;
      const stemmed = stemWord(clean);
      if (stemmed.length >= 3 && !GENERIC_IELTS_PROMPT_WORDS.has(stemmed)) {
        stems.add(stemmed);
      }
    }
  }
  return stems;
}

function normalizeComparisonText(text: string): string {
  return (text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function stripTrailingPunctuationForCompare(text: string): string {
  return normalizeComparisonText(text).replace(/[.!?,;:]+$/, '');
}

export function toOneLineReason(raw?: string, fallback?: string): string {
  const source = (raw && raw.trim() ? raw : fallback || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!source) {
    return 'Tightens grammar, spelling, punctuation, and lexical precision for higher IELTS band control.';
  }
  const firstSentenceMatch = source.match(/^[^.!?]+[.!?]/);
  let concise = firstSentenceMatch && firstSentenceMatch[0].length >= 24 ? firstSentenceMatch[0].trim() : source;
  if (concise.length > 220) {
    concise = `${concise.slice(0, 217).replace(/[,;:\s]+$/, '')}...`;
  }
  if (!/[.!?]$/.test(concise)) {
    concise = `${concise}.`;
  }
  return concise;
}

export interface Task1VisualSerializeInput {
  chartTitle?: string;
  chartSubtitle?: string;
  unit?: string;
  units?: string;
  categories?: string[];
  series?: Array<{ name?: string; label?: string; values?: Array<number | string>; data?: Array<number | string> }>;
  tableSummary?: Array<Record<string, any> | string>;
  tableHeaders?: string[];
  tableRows?: Array<Array<string | number>>;
  mapFeatures?: Array<Record<string, any> | string>;
  processTitle?: string;
  processSteps?: Array<string | { step?: string; label?: string; detail?: string }>;
  bulletPoints?: string[];
  letterType?: string;
  visualSummary?: string;
  visualData?: any;
}

export function serializeTask1VisualData(input?: Task1VisualSerializeInput | null): string {
  if (!input || typeof input !== 'object') return '';

  const nested = input.visualData && typeof input.visualData === 'object' ? input.visualData : null;
  const merged: Task1VisualSerializeInput = nested ? { ...nested, ...input, visualData: undefined } : input;

  const lines: string[] = [];
  if (merged.chartTitle) lines.push(`Visual Title: ${merged.chartTitle}`);
  if (merged.chartSubtitle) lines.push(`Subtitle: ${merged.chartSubtitle}`);
  if (merged.processTitle) lines.push(`Process Title: ${merged.processTitle}`);
  const unitLabel = merged.unit || merged.units;
  if (unitLabel) lines.push(`Unit: ${unitLabel}`);
  if (merged.letterType) lines.push(`Letter Type: ${merged.letterType}`);
  if (merged.visualSummary) lines.push(`Visual Summary: ${merged.visualSummary}`);

  if (Array.isArray(merged.categories) && merged.categories.length > 0) {
    lines.push(`Categories / Timepoints: ${merged.categories.join(', ')}`);
  }

  if (Array.isArray(merged.series) && merged.series.length > 0) {
    for (const s of merged.series) {
      const name = s?.name || s?.label || 'Series';
      const vals = Array.isArray(s?.values) ? s.values : Array.isArray(s?.data) ? s.data : [];
      if (vals.length > 0) {
        const pairs = Array.isArray(merged.categories) && merged.categories.length === vals.length
          ? vals.map((v, idx) => `${merged.categories![idx]}: ${v}${unitLabel && !String(v).includes(unitLabel) && unitLabel.length <= 4 ? unitLabel : ''}`).join('; ')
          : vals.join(', ');
        lines.push(`- ${name}: ${pairs}`);
      }
    }
  }

  if (Array.isArray(merged.tableHeaders) && merged.tableHeaders.length > 0) {
    lines.push(`Table Columns: ${merged.tableHeaders.join(' | ')}`);
  }
  if (Array.isArray(merged.tableRows) && merged.tableRows.length > 0) {
    for (const row of merged.tableRows.slice(0, 12)) {
      if (Array.isArray(row)) {
        lines.push(`- Row: ${row.join(' | ')}`);
      }
    }
  }

  if (Array.isArray(merged.tableSummary) && merged.tableSummary.length > 0) {
    for (const item of merged.tableSummary.slice(0, 12)) {
      if (typeof item === 'string') {
        lines.push(`- ${item}`);
      } else if (item && typeof item === 'object') {
        const parts = Object.entries(item)
          .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
          .map(([k, v]) => `${k}: ${v}`);
        if (parts.length > 0) lines.push(`- ${parts.join(', ')}`);
      }
    }
  }

  if (Array.isArray(merged.mapFeatures) && merged.mapFeatures.length > 0) {
    lines.push('Map Features:');
    for (const f of merged.mapFeatures.slice(0, 14)) {
      if (typeof f === 'string') lines.push(`- ${f}`);
      else if (f && typeof f === 'object') {
        lines.push(`- ${Object.entries(f).map(([k, v]) => `${k}: ${v}`).join(', ')}`);
      }
    }
  }

  if (Array.isArray(merged.processSteps) && merged.processSteps.length > 0) {
    lines.push('Process Stages:');
    merged.processSteps.slice(0, 14).forEach((step, idx) => {
      if (typeof step === 'string') lines.push(`${idx + 1}. ${step}`);
      else if (step && typeof step === 'object') {
        const text = [step.step || step.label, step.detail].filter(Boolean).join(' — ');
        if (text) lines.push(`${idx + 1}. ${text}`);
      }
    });
  }

  if (Array.isArray(merged.bulletPoints) && merged.bulletPoints.length > 0) {
    lines.push('Required Bullet Points:');
    merged.bulletPoints.forEach((bp, idx) => {
      if (typeof bp === 'string' && bp.trim()) lines.push(`${idx + 1}. ${bp.trim()}`);
    });
  }

  return lines.join('\n').trim();
}

export function verifyModelAnswerMatchesTask(params: {
  modelAnswer?: string | null;
  taskPrompt?: string | null;
  taskType?: 'task1' | 'task2' | 1 | 2;
  visualDataSummary?: string | null;
  bulletPoints?: string[] | null;
}): string | null {
  const raw = typeof params.modelAnswer === 'string' ? params.modelAnswer.trim() : '';
  if (!raw) return null;

  if (PLACEHOLDER_MODEL_PATTERNS.some((pattern) => pattern.test(raw))) {
    return null;
  }

  const modelWords = raw.split(/\s+/).filter(Boolean);
  if (raw.length < 50 || modelWords.length < 15) {
    return null;
  }

  const combinedTaskContext = [
    params.taskPrompt || '',
    params.visualDataSummary || '',
    ...(Array.isArray(params.bulletPoints) ? params.bulletPoints : [])
  ]
    .join(' ')
    .trim();

  if (!combinedTaskContext) {
    return raw;
  }

  const taskStems = extractDistinctiveTopicStems(combinedTaskContext);
  if (taskStems.size < 2) {
    return raw;
  }

  const modelStems = extractDistinctiveTopicStems(raw);
  let overlapCount = 0;
  for (const stem of taskStems) {
    if (modelStems.has(stem)) {
      overlapCount += 1;
    }
  }

  const minRequiredOverlap = taskStems.size >= 8 ? 2 : 1;
  if (overlapCount < minRequiredOverlap) {
    return null;
  }

  return raw;
}

export function splitEssayIntoSentences(essayText?: string): string[] {
  if (!essayText || !essayText.trim()) return [];
  return essayText
    .replace(/\r\n/g, '\n')
    .split(/(?<=[.!?])\s+|(?<=[a-z0-9][.!?])(?=[A-Z])|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function findEnclosingSentence(fragment: string, sentences: string[]): string | null {
  const cleanFrag = (fragment || '').trim();
  if (!cleanFrag || sentences.length === 0) return null;
  const lowerFrag = cleanFrag.toLowerCase();
  const exact = sentences.find((s) => s.toLowerCase().includes(lowerFrag));
  return exact || null;
}

function mapCategoryAndCriterion(params: {
  rawCategory?: string;
  rawCriterion?: string;
  taskType?: 'task1' | 'task2' | 1 | 2;
}): { criterion: WritingCriterionCode; category: WritingCorrectionCategory } {
  const isTask1 = params.taskType === 'task1' || params.taskType === 1;
  const critUpper = (params.rawCriterion || '').toUpperCase().trim();
  const catLower = (params.rawCategory || '').toLowerCase().trim();

  if (critUpper === 'GRA' || catLower === 'grammar' || catLower.includes('tense') || catLower.includes('agreement') || catLower.includes('punctuation') || catLower.includes('apostrophe') || catLower.includes('article') || catLower.includes('sentence') || catLower.includes('spelling')) {
    return { criterion: 'GRA', category: 'grammar' };
  }
  if (critUpper === 'LR' || catLower === 'lexical' || catLower.includes('vocab') || catLower.includes('register') || catLower.includes('word')) {
    return { criterion: 'LR', category: 'lexical' };
  }
  if (critUpper === 'CC' || catLower === 'cohesion' || catLower.includes('coher') || catLower.includes('linker') || catLower.includes('pronoun')) {
    return { criterion: 'CC', category: 'cohesion' };
  }
  if (critUpper === 'TA' || critUpper === 'TR' || catLower === 'task' || catLower.includes('task') || catLower.includes('overview') || catLower.includes('focus')) {
    return { criterion: isTask1 ? 'TA' : 'TR', category: 'task' };
  }
  return { criterion: 'GRA', category: 'grammar' };
}

function preserveCaseMatch(matched: string, replacement: string): string {
  if (!matched || !replacement) return replacement;
  const first = matched.charAt(0);
  if (first >= 'A' && first <= 'Z') {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

const PLURAL_SUBJECT_VERB_BASE_MAP: Record<string, string> = {
  argues: 'argue',
  believes: 'believe',
  thinks: 'think',
  says: 'say',
  claims: 'claim',
  suggests: 'suggest',
  shows: 'show',
  needs: 'need',
  wants: 'want',
  faces: 'face',
  causes: 'cause',
  helps: 'help',
  makes: 'make',
  has: 'have',
  is: 'are',
  was: 'were',
  goes: 'go',
  does: 'do',
  reduces: 'reduce',
  increases: 'increase',
  improves: 'improve',
  affects: 'affect',
  creates: 'create',
  uses: 'use',
  pays: 'pay',
  lives: 'live',
  works: 'work',
  requires: 'require',
  provides: 'provide',
  suffers: 'suffer',
  teaches: 'teach',
  learns: 'learn',
  builds: 'build',
  develops: 'develop',
  offers: 'offer',
  keeps: 'keep',
  brings: 'bring',
  gives: 'give',
  promotes: 'promote',
  boosts: 'boost',
  harms: 'harm',
  damages: 'damage',
  wastes: 'waste',
  takes: 'take',
  becomes: 'become',
  remains: 'remain',
  contains: 'contain',
  includes: 'include',
  exists: 'exist',
  occurs: 'occur',
  leads: 'lead',
  relies: 'rely',
  stays: 'stay',
  depends: 'depend',
  appears: 'appear',
  seems: 'seem',
  plays: 'play',
  studies: 'study',
  encourages: 'encourage',
  enables: 'enable',
  allows: 'allow',
  prevents: 'prevent',
  protects: 'protect',
  supports: 'support',
  benefits: 'benefit',
  broadens: 'broaden',
  strengthens: 'strengthen',
  weakens: 'weaken',
  shapes: 'shape',
  fosters: 'foster',
  prepares: 'prepare',
  spends: 'spend',
  saves: 'save',
  costs: 'cost',
  feels: 'feel',
  prefers: 'prefer',
  runs: 'run',
  raises: 'raise',
  lowers: 'lower',
  cuts: 'cut',
  solves: 'solve',
  worsens: 'worsen',
  deepens: 'deepen',
  widens: 'widen',
  narrows: 'narrow',
  limits: 'limit',
  restricts: 'restrict',
  expands: 'expand',
  extends: 'extend',
  drives: 'drive',
  sparks: 'spark',
  triggers: 'trigger',
  generates: 'generate',
  produces: 'produce',
  delivers: 'deliver',
  ensures: 'ensure',
  guarantees: 'guarantee',
  maintains: 'maintain',
  preserves: 'preserve',
  cultivates: 'cultivate',
  instills: 'instill',
  instils: 'instil',
  equips: 'equip',
  trains: 'train',
  forces: 'force',
  pushes: 'push',
  motivates: 'motivate',
  inspires: 'inspire',
  hurts: 'hurt',
  ruins: 'ruin',
  destroys: 'destroy',
  undermines: 'undermine',
  threatens: 'threaten',
  pollutes: 'pollute',
  consumes: 'consume',
  exhausts: 'exhaust',
  drains: 'drain',
  strains: 'strain',
  burdens: 'burden',
  impacts: 'impact',
  reflects: 'reflect',
  indicates: 'indicate',
  proves: 'prove',
  demonstrates: 'demonstrate',
  illustrates: 'illustrate',
  highlights: 'highlight',
  reveals: 'reveal',
  confirms: 'confirm',
  focuses: 'focus',
  concentrates: 'concentrate',
  contributes: 'contribute',
  results: 'result',
  poses: 'pose',
  represents: 'represent',
  serves: 'serve',
  acts: 'act',
  functions: 'function',
  happens: 'happen',
  changes: 'change',
  shifts: 'shift',
  varies: 'vary',
  differs: 'differ',
  grows: 'grow',
  falls: 'fall',
  drops: 'drop',
  rises: 'rise',
  climbs: 'climb',
  fails: 'fail',
  succeeds: 'succeed',
  tends: 'tend',
  involves: 'involve',
  lacks: 'lack',
  misses: 'miss',
  deserves: 'deserve',
  demands: 'demand',
  carries: 'carry',
  holds: 'hold',
  earns: 'earn',
  struggles: 'struggle',
  means: 'mean',
  enhances: 'enhance',
  influences: 'influence',
  experiences: 'experience',
  neglects: 'neglect',
  achieves: 'achieve',
  gains: 'gain',
  ignores: 'ignore',
  forgets: 'forget',
  remembers: 'remember',
  notices: 'notice',
  distracts: 'distract',
  exceeds: 'exceed',
  transforms: 'transform',
  deters: 'deter',
  outweighs: 'outweigh',
  discourages: 'discourage',
  disrupts: 'disrupt',
  hinders: 'hinder',
  impedes: 'impede',
  accelerates: 'accelerate'
};

const SINGULAR_TO_3SG_VERB_MAP: Record<string, string> = {
  have: 'has',
  are: 'is',
  were: 'was',
  do: 'does',
  dont: 'does not',
  "don't": 'does not',
  'do not': 'does not',
  make: 'makes',
  cause: 'causes',
  create: 'creates',
  reduce: 'reduces',
  increase: 'increases',
  lead: 'leads',
  show: 'shows',
  need: 'needs',
  want: 'wants',
  affect: 'affects',
  help: 'helps',
  depend: 'depends',
  belong: 'belongs',
  require: 'requires',
  play: 'plays',
  teach: 'teaches',
  learn: 'learns',
  build: 'builds',
  develop: 'develops',
  offer: 'offers',
  provide: 'provides',
  keep: 'keeps',
  bring: 'brings',
  give: 'gives',
  promote: 'promotes',
  boost: 'boosts',
  harm: 'harms',
  damage: 'damages',
  waste: 'wastes',
  take: 'takes',
  become: 'becomes',
  remain: 'remains',
  contain: 'contains',
  include: 'includes',
  exist: 'exists',
  occur: 'occurs',
  stay: 'stays',
  appear: 'appears',
  seem: 'seems',
  study: 'studies',
  encourage: 'encourages',
  enable: 'enables',
  allow: 'allows',
  prevent: 'prevents',
  protect: 'protects',
  support: 'supports',
  benefit: 'benefits',
  broaden: 'broadens',
  strengthen: 'strengthens',
  weaken: 'weakens',
  shape: 'shapes',
  foster: 'fosters',
  prepare: 'prepares',
  mean: 'means',
  enhance: 'enhances',
  spend: 'spends',
  save: 'saves',
  cost: 'costs',
  improve: 'improves',
  feel: 'feels',
  prefer: 'prefers',
  rely: 'relies',
  influence: 'influences',
  raise: 'raises',
  lower: 'lowers',
  cut: 'cuts',
  solve: 'solves',
  worsen: 'worsens',
  deepen: 'deepens',
  widen: 'widens',
  narrow: 'narrows',
  limit: 'limits',
  restrict: 'restricts',
  expand: 'expands',
  extend: 'extends',
  drive: 'drives',
  spark: 'sparks',
  trigger: 'triggers',
  generate: 'generates',
  produce: 'produces',
  deliver: 'delivers',
  ensure: 'ensures',
  guarantee: 'guarantees',
  maintain: 'maintains',
  preserve: 'preserves',
  cultivate: 'cultivates',
  instill: 'instills',
  instil: 'instils',
  equip: 'equips',
  train: 'trains',
  force: 'forces',
  push: 'pushes',
  motivate: 'motivates',
  inspire: 'inspires',
  hurt: 'hurts',
  ruin: 'ruins',
  destroy: 'destroys',
  undermine: 'undermines',
  threaten: 'threatens',
  pollute: 'pollutes',
  consume: 'consumes',
  exhaust: 'exhausts',
  drain: 'drains',
  strain: 'strains',
  burden: 'burdens',
  impact: 'impacts',
  reflect: 'reflects',
  indicate: 'indicates',
  suggest: 'suggests',
  prove: 'proves',
  demonstrate: 'demonstrates',
  illustrate: 'illustrates',
  highlight: 'highlights',
  reveal: 'reveals',
  confirm: 'confirms',
  focus: 'focuses',
  concentrate: 'concentrates',
  contribute: 'contributes',
  result: 'results',
  pose: 'poses',
  represent: 'represents',
  serve: 'serves',
  act: 'acts',
  work: 'works',
  function: 'functions',
  happen: 'happens',
  change: 'changes',
  shift: 'shifts',
  vary: 'varies',
  differ: 'differs',
  grow: 'grows',
  fall: 'falls',
  drop: 'drops',
  rise: 'rises',
  climb: 'climbs',
  fail: 'fails',
  succeed: 'succeeds',
  tend: 'tends',
  involve: 'involves',
  lack: 'lacks',
  miss: 'misses',
  deserve: 'deserves',
  demand: 'demands',
  carry: 'carries',
  hold: 'holds',
  earn: 'earns',
  struggle: 'struggles',
  argue: 'argues',
  believe: 'believes',
  think: 'thinks',
  claim: 'claims',
  say: 'says',
  use: 'uses',
  face: 'faces',
  suffer: 'suffers',
  experience: 'experiences',
  neglect: 'neglects',
  achieve: 'achieves',
  gain: 'gains',
  run: 'runs',
  ignore: 'ignores',
  forget: 'forgets',
  remember: 'remembers',
  notice: 'notices',
  distract: 'distracts',
  exceed: 'exceeds',
  transform: 'transforms',
  deter: 'deters',
  outweigh: 'outweighs',
  discourage: 'discourages',
  disrupt: 'disrupts',
  hinder: 'hinders',
  impede: 'impedes',
  accelerate: 'accelerates'
};

const PRECEDING_PREP_OR_GERUND = /\b(of|for|among|between|with|without|to|from|by|about|regarding|concerning|including|teaching|educating|helping|supporting|funding|protecting|encouraging|managing|evaluating)\s+(?:(?:the|this|that|these|those|many|some|all|team|young|local|public|modern|school|social)\s+){0,2}$/i;
const PRECEDING_AUX_OR_MODAL = /\b(do|does|did|can|could|will|would|should|may|might|must|to|let|lets|make|makes|help|helps|not)\s+$/i;
const CONSONANT_SOUND_ARTICLE_EXCEPTIONS = /^(university|universities|unit|units|union|unions|unique|useful|user|users|universal|uniform|uniforms|european|one-way|one|once)$/i;
const SILENT_H_ARTICLE_WORDS = /^(hour|hours|hourly|honest|honestly|honesty|honour|honor|honourable|honorable|heir|heirs|herb|herbs)$/i;
const U_VOWEL_SOUND_PREFIX = /^(umbrella|unemploy|understand|unfair|unhealth|unhap|unable|urban|urgent|upward|ultimat|undergrad|unexpect|unintend|unnecess|unwanted)/i;

function isAnWord(nextWord: string): boolean {
  const clean = (nextWord || '').replace(/[^a-zA-Z-]/g, '');
  if (!clean) return false;
  if (SILENT_H_ARTICLE_WORDS.test(clean)) return true;
  if (CONSONANT_SOUND_ARTICLE_EXCEPTIONS.test(clean)) return false;
  if (/^eu/i.test(clean)) return false;
  if (/^u/i.test(clean)) return U_VOWEL_SOUND_PREFIX.test(clean);
  return /^[aeio]/i.test(clean);
}

function pluralizeBasicNoun(noun: string): string {
  const lower = noun.toLowerCase();
  if (lower === 'person') return preserveCaseMatch(noun, 'people');
  if (lower === 'child') return preserveCaseMatch(noun, 'children');
  if (lower === 'man') return preserveCaseMatch(noun, 'men');
  if (lower === 'woman') return preserveCaseMatch(noun, 'women');
  if (/[bcdfghjklmnpqrstvwxyz]y$/i.test(noun)) return `${noun.slice(0, -1)}ies`;
  if (/(s|sh|ch|x|z)$/i.test(noun)) return `${noun}es`;
  return `${noun}s`;
}

interface ErrorRuleDef {
  id: string;
  tier: 'spelling' | 'grammar' | 'punctuation' | 'cohesion' | 'lexical';
  pattern: RegExp;
  replace: string | ((match: string, ...args: any[]) => string);
  reason: string | ((orig: string, fixed: string) => string);
  criterion: WritingCriterionCode;
  category: WritingCorrectionCategory;
  vocabUpgrade?: { original: string; upgraded: string; explanation: string };
}

const SPELLING_REPLACEMENTS: Array<[RegExp, string, string]> = [
  [/\bgoverment\b/gi, 'government', 'government'],
  [/\bgoverments\b/gi, 'governments', 'governments'],
  [/\bgovernemnt\b/gi, 'government', 'government'],
  [/\bgovernemnts\b/gi, 'governments', 'governments'],
  [/\benviroment\b/gi, 'environment', 'environment'],
  [/\benvironement\b/gi, 'environment', 'environment'],
  [/\benviromental\b/gi, 'environmental', 'environmental'],
  [/\bdefinately\b/gi, 'definitely', 'definitely'],
  [/\bdefinatly\b/gi, 'definitely', 'definitely'],
  [/\boccured\b/gi, 'occurred', 'occurred'],
  [/\boccuring\b/gi, 'occurring', 'occurring'],
  [/\brecieve\b/gi, 'receive', 'receive'],
  [/\brecieved\b/gi, 'received', 'received'],
  [/\bbeleive\b/gi, 'believe', 'believe'],
  [/\bbeleived\b/gi, 'believed', 'believed'],
  [/\bacheive\b/gi, 'achieve', 'achieve'],
  [/\bacheived\b/gi, 'achieved', 'achieved'],
  [/\bacheivement\b/gi, 'achievement', 'achievement'],
  [/\bseperate\b/gi, 'separate', 'separate'],
  [/\bseperated\b/gi, 'separated', 'separated'],
  [/\baccomodate\b/gi, 'accommodate', 'accommodate'],
  [/\bneccessary\b/gi, 'necessary', 'necessary'],
  [/\bnecesary\b/gi, 'necessary', 'necessary'],
  [/\bimmediatly\b/gi, 'immediately', 'immediately'],
  [/\buntill\b/gi, 'until', 'until'],
  [/\bbenifit\b/gi, 'benefit', 'benefit'],
  [/\bbenifits\b/gi, 'benefits', 'benefits'],
  [/\bbenefitial\b/gi, 'beneficial', 'beneficial'],
  [/\bdiffrent\b/gi, 'different', 'different'],
  [/\bdiferent\b/gi, 'different', 'different'],
  [/\bimportent\b/gi, 'important', 'important'],
  [/\bimprotant\b/gi, 'important', 'important'],
  [/\bdevlopment\b/gi, 'development', 'development'],
  [/\bdevelopement\b/gi, 'development', 'development'],
  [/\btechnolgy\b/gi, 'technology', 'technology'],
  [/\btechonology\b/gi, 'technology', 'technology'],
  [/\bedcuation\b/gi, 'education', 'education'],
  [/\beducaton\b/gi, 'education', 'education'],
  [/\bhelth\b/gi, 'health', 'health'],
  [/\bsociaty\b/gi, 'society', 'society'],
  [/\bsoceity\b/gi, 'society', 'society'],
  [/\bsuccesful\b/gi, 'successful', 'successful'],
  [/\bsuccessfull\b/gi, 'successful', 'successful'],
  [/\beffecient\b/gi, 'efficient', 'efficient'],
  [/\befficent\b/gi, 'efficient', 'efficient'],
  [/\bpolluton\b/gi, 'pollution', 'pollution'],
  [/\bpoluttion\b/gi, 'pollution', 'pollution'],
  [/\bknowlege\b/gi, 'knowledge', 'knowledge'],
  [/\barguement\b/gi, 'argument', 'argument'],
  [/\barguements\b/gi, 'arguments', 'arguments'],
  [/\bexistance\b/gi, 'existence', 'existence'],
  [/\bmaintainance\b/gi, 'maintenance', 'maintenance'],
  [/\boppurtunity\b/gi, 'opportunity', 'opportunity'],
  [/\bunfortunatly\b/gi, 'unfortunately', 'unfortunately'],
  [/\brecomend\b/gi, 'recommend', 'recommend'],
  [/\bteh\b/gi, 'the', 'the'],
  [/\bbecouse\b/gi, 'because', 'because'],
  [/\bstudnets\b/gi, 'students', 'students'],
  [/\bstudens\b/gi, 'students', 'students'],
  [/\bchildern\b/gi, 'children', 'children'],
  [/\bthier\b/gi, 'their', 'their']
];

const ERROR_RULES: ErrorRuleDef[] = [
  // 1. Spelling
  ...SPELLING_REPLACEMENTS.map(([pattern, replacement, label], idx): ErrorRuleDef => ({
    id: `spell_${idx}`,
    tier: 'spelling',
    pattern,
    replace: (m: string) => preserveCaseMatch(m, replacement),
    reason: (orig, fixed) => `Corrects spelling mistake ("${orig}" -> "${fixed}").`,
    criterion: 'LR',
    category: 'lexical'
  })),

  // 2. Apostrophes & Possessive Punctuation
  {
    id: 'poss_students',
    tier: 'punctuation',
    pattern: /\b(students)\s+(health|wellbeing|well-being|performance|grades|scores|education|learning|mental|motivation|habits|lives|future|futures|diet|diets|concentration|attendance|stress|rights|needs|voices)\b/gi,
    replace: "$1' $2",
    reason: (orig, fixed) => `Adds missing plural possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_parents',
    tier: 'punctuation',
    pattern: /\b(parents)\s+(involvement|support|responsibility|responsibilities|guidance|role|roles|decision|decisions|income|consent|attention)\b/gi,
    replace: "$1' $2",
    reason: (orig, fixed) => `Adds missing plural possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_teachers',
    tier: 'punctuation',
    pattern: /\b(teachers)\s+(guidance|support|role|roles|workload|salaries|training|feedback|authority|morale)\b/gi,
    replace: "$1' $2",
    reason: (orig, fixed) => `Adds missing plural possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_workers',
    tier: 'punctuation',
    pattern: /\b(workers|employees)\s+(productivity|rights|health|safety|morale|salaries|wages|wellbeing|well-being|satisfaction|efficiency)\b/gi,
    replace: "$1' $2",
    reason: (orig, fixed) => `Adds missing plural possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_citizens',
    tier: 'punctuation',
    pattern: /\b(citizens)\s+(health|rights|privacy|trust|welfare|safety|taxes|opinions)\b/gi,
    replace: "$1' $2",
    reason: (orig, fixed) => `Adds missing plural possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_childrens',
    tier: 'punctuation',
    pattern: /\bchildrens\b/gi,
    replace: (m: string) => preserveCaseMatch(m, "children's"),
    reason: (orig, fixed) => `Adds irregular possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_children_noun',
    tier: 'punctuation',
    pattern: /\b(children)\s+(education|health|development|behaviour|behavior|future|futures|wellbeing|well-being|upbringing|safety|learning|rights|tertiary education)\b/gi,
    replace: "$1's $2",
    reason: (orig, fixed) => `Adds missing possessive apostrophe before noun ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_peoples_noun',
    tier: 'punctuation',
    pattern: /\b(peoples)\s+(lives|health|minds|opinions|rights|privacy|habits|attitudes|trust)\b/gi,
    replace: (_m: string, p1: string, p2: string) => `${preserveCaseMatch(p1, "people's")} ${p2}`,
    reason: (orig, fixed) => `Corrects irregular plural possessive form ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_misc_singular',
    tier: 'punctuation',
    pattern: /\b(countrys|societys|companys|citys|worlds|todays|everyones|someones|everybodys|anyones|nations|governments|schools|universities)\s+(economy|policies|policy|budget|budgets|future|futures|role|roles|responsibility|responsibilities|growth|development|employees|workers|problems|issues|population|curriculum|reputation|funding|tuition|fees|graduates|citizens|youth|health|infrastructure|world|society|era|generation|culture|leaders|security)\b/gi,
    replace: (_m: string, p1: string, p2: string) => {
      const lower = p1.toLowerCase();
      if (['governments', 'schools', 'universities'].includes(lower)) {
        return `${preserveCaseMatch(p1, `${lower}'`)} ${p2}`;
      }
      if (lower === 'citys') return `${preserveCaseMatch(p1, "city's")} ${p2}`;
      if (lower === 'countrys') return `${preserveCaseMatch(p1, "country's")} ${p2}`;
      if (lower === 'societys') return `${preserveCaseMatch(p1, "society's")} ${p2}`;
      if (lower === 'companys') return `${preserveCaseMatch(p1, "company's")} ${p2}`;
      if (lower === 'nations') return `${preserveCaseMatch(p1, "nation's")} ${p2}`;
      if (lower === 'worlds') return `${preserveCaseMatch(p1, "world's")} ${p2}`;
      if (lower === 'todays') return `${preserveCaseMatch(p1, "today's")} ${p2}`;
      const fixedOwner = preserveCaseMatch(p1, `${p1.slice(0, -1)}'s`);
      return `${fixedOwner} ${p2}`;
    },
    reason: (orig, fixed) => `Adds missing possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_extended_plural',
    tier: 'punctuation',
    pattern: /\b(patients|doctors|nurses|drivers|consumers|users|visitors|tourists|teenagers|adults|youngsters|athletes|players)\s+(health|safety|privacy|rights|care|habits|choices|experience|satisfaction|wellbeing|well-being|lives|future|futures|behaviour|behavior|salaries|skills|needs|performance|trust|opinions)\b/gi,
    replace: "$1' $2",
    reason: (orig, fixed) => `Adds missing plural possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_womens_mens',
    tier: 'punctuation',
    pattern: /\b(womens|mens)\s+(rights|roles|health|safety|education|career|careers|participation|sports|lives|mentality|mental)\b/gi,
    replace: (_m: string, p1: string, p2: string) => {
      const base = p1.toLowerCase() === 'womens' ? "women's" : "men's";
      return `${preserveCaseMatch(p1, base)} ${p2}`;
    },
    reason: (orig, fixed) => `Adds irregular plural possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'poss_person_child_singular',
    tier: 'punctuation',
    pattern: /\b(persons|childs|todays)\s+(opinion|opinions|life|lives|future|futures|health|mind|ability|world|society|era|generation|fast-paced)\b/gi,
    replace: (_m: string, p1: string, p2: string) => `${preserveCaseMatch(p1, `${p1.slice(0, -1)}'s`)} ${p2}`,
    reason: (orig, fixed) => `Adds missing singular possessive apostrophe ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },

  // 2b. Homophones & Frequently Confused Words
  {
    id: 'homo_their_there_existential',
    tier: 'grammar',
    pattern: /\btheir\s+(is|are|was|were|has been|have been|will be|would be|can be|could be|should be|may be|might be|must be|seems?\s+to\s+be|appear(?:s)?\s+to\s+be)\b/gi,
    replace: (m: string, verb: string) => `${preserveCaseMatch(m, 'there')} ${verb}`,
    reason: (orig, fixed) => `Fixes homophone confusion ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'homo_then_than',
    tier: 'grammar',
    pattern: /\b(more|less|better|worse|higher|lower|greater|smaller|larger|faster|slower|older|younger|easier|harder|cheaper|stronger|weaker|rather|other)\s+then\b|\bmore\s+([a-z]{3,})\s+then\b/gi,
    replace: (_m: string, comp?: string, adj?: string) => (adj ? `more ${adj} than` : `${comp} than`),
    reason: (orig, fixed) => `Replaces temporal adverb "then" with comparative conjunction "than" ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'homo_noun_affect_to_effect',
    tier: 'grammar',
    pattern: /\b(a|an|the|positive|negative|harmful|beneficial|long-term|short-term|significant|profound|major|serious|adverse|direct|indirect|bad|good|side)\s+affect(?=\s+(?:on|of|upon|to|is|are|was|were)\b|[.,;!?]|$)/gi,
    replace: '$1 effect',
    reason: (orig, fixed) => `Uses noun "effect" instead of verb "affect" ("${orig}" -> "${fixed}").`,
    criterion: 'LR',
    category: 'lexical'
  },
  {
    id: 'homo_verb_effect_to_affect',
    tier: 'grammar',
    pattern: /\b(negatively|positively|adversely|seriously|directly|badly|strongly|greatly)\s+effect\b|\b(will|would|can|could|may|might|must|does|do|did|to)\s+effect\s+(the|our|their|students|children|people|health|environment|economy|society|it|them|academic|mental|physical)\b/gi,
    replace: (_m: string, adv?: string, aux?: string, obj?: string) =>
      adv ? `${adv} affect` : `${aux} affect ${obj}`,
    reason: (orig, fixed) => `Uses verb "affect" instead of noun "effect" ("${orig}" -> "${fixed}").`,
    criterion: 'LR',
    category: 'lexical'
  },
  {
    id: 'homo_loose_to_lose',
    tier: 'grammar',
    pattern: /\b(will|would|can|could|may|might|must|do|does|did|to|often|easily|quickly|gradually|they|people|students|children|workers|employees|companies|countries)\s+loose(?=\s+(?:their|his|her|its|our|my|your|the|a|an|weight|money|time|focus|concentration|interest|sleep|motivation|confidence|hope|touch|lives|control|momentum|marks|grades|points|sight|respect|ground|trust|support|balance|efficiency|productivity|jobs?|opportunities)\b)/gi,
    replace: '$1 lose',
    reason: (orig, fixed) => `Fixes homophone confusion between adjective "loose" and verb "lose" ("${orig}" -> "${fixed}").`,
    criterion: 'LR',
    category: 'lexical'
  },
  {
    id: 'homo_its_contraction',
    tier: 'punctuation',
    pattern: /\bit's\s+(own|impact|effect|role|benefits|importance|purpose|advantages|disadvantages|popularity|success|cost|value|growth|decline|use|usage|ability|citizens|residents|members)\b/gi,
    replace: (m: string, noun: string) => `${preserveCaseMatch(m, 'its')} ${noun}`,
    reason: (orig, fixed) => `Uses possessive determiner "its" rather than contraction "it's" ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'homo_its_predicative',
    tier: 'punctuation',
    pattern: /\bits\s+(important|clear|obvious|evident|true|essential|vital|crucial|possible|impossible|necessary|difficult|easy|hard|beneficial|harmful|worth|a pity|no wonder)\b(?!\s+(?:role|impact|effect|function|purpose|part|factor|contribution|feature|benefit|value|nature|aspect|use))/gi,
    replace: (m: string, adj: string) => `${preserveCaseMatch(m, 'it is')} ${adj}`,
    reason: (orig, fixed) => `Fixes missing verb contraction ("its" -> "it is") in predicative clause.`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'homo_to_too_adj',
    tier: 'grammar',
    pattern: /\b(is|are|was|were|become|becomes|became|seem|seems|feel|feels|grow|grows|far|way)\s+to\s+(much|many|expensive|difficult|hard|crowded|busy|tired|late|fast|slow|high|low|hot|cold|noisy|polluted|stressful|heavy|small|large)\b/gi,
    replace: '$1 too $2',
    reason: (orig, fixed) => `Uses degree adverb "too" instead of preposition "to" ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'homo_weather_whether',
    tier: 'grammar',
    pattern: /\bweather\s+(or not|people|students|children|governments|it|they|this|that|to|he|she)\b/gi,
    replace: (m: string, rest: string) => `${preserveCaseMatch(m, 'whether')} ${rest}`,
    reason: (orig, fixed) => `Fixes homophone confusion ("weather" -> conjunction "whether").`,
    criterion: 'LR',
    category: 'lexical'
  },
  {
    id: 'homo_advice_verb',
    tier: 'grammar',
    pattern: /\b(will|would|should|can|could|to|parents|teachers|doctors|experts)\s+advice\s+(students|children|people|youngsters|them|us|individuals|patients|employees)\b/gi,
    replace: '$1 advise $2',
    reason: (orig, fixed) => `Uses verb "advise" instead of uncountable noun "advice" ("${orig}" -> "${fixed}").`,
    criterion: 'LR',
    category: 'lexical'
  },

  // 2c. Article Errors (a / an / the / omitted / spurious)
  {
    id: 'art_an_before_consonant',
    tier: 'grammar',
    pattern: /\ban\s+([a-z][a-z-]*)\b/g,
    replace: (m: string, nextWord: string) => {
      if (isAnWord(nextWord) || /^[A-Z]{2,}$/.test(nextWord)) return m;
      // Only trigger when lowercase "an" or title-case "An" precedes consonant-sound word (exclude silent-h & vowel sounds)
      if (/^[aeio]/i.test(nextWord) && !/^eu/i.test(nextWord) && !CONSONANT_SOUND_ARTICLE_EXCEPTIONS.test(nextWord)) {
        return m;
      }
      return `${preserveCaseMatch(m, 'a')} ${nextWord}`;
    },
    reason: (orig, fixed) => `Uses indefinite article "a" before a consonant sound ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'art_a_before_vowel',
    tier: 'grammar',
    pattern: /\ba\s+(hour|hours|honest|honour|honor|heir|umbrella\w*|unemploy\w*|understand\w*|unfair\w*|unhealth\w*|urban\w*|urgent\w*|upward\w*|ultimate\w*|undergraduate\w*|[aeio][a-z]{2,})\b/gi,
    replace: (m: string, nextWord: string) => {
      if (!isAnWord(nextWord)) return m;
      return `${preserveCaseMatch(m, 'an')} ${nextWord}`;
    },
    reason: (orig, fixed) => `Uses indefinite article "an" before a vowel sound ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'art_missing_the_unique',
    tier: 'grammar',
    pattern: /\b(around|across|throughout|in)\s+world\b|\b(on|via|from|using|use)\s+internet\b(?!\s+(?:access|usage|users|connectivity|connection|penetration|speed|service|services|addiction))|\b(protect|protecting|preserve|preserving|harm|harming|damage|damaging|pollute|polluting|save|saving|destroy|destroying|in)\s+environment\b/gi,
    replace: (_m: string, pWorld?: string, pNet?: string, pEnv?: string) => {
      if (pWorld) return `${pWorld} the world`;
      if (pNet) return `${pNet} the internet`;
      return `${pEnv} the environment`;
    },
    reason: (orig, fixed) => `Adds required definite article "the" ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'art_missing_the_superlative',
    tier: 'grammar',
    pattern: /\b(is|are|was|were|became|becomes|plays|has)\s+(best|worst|highest|lowest|largest|smallest|biggest|fastest|slowest|most important|most effective|most serious|most common|most popular)\s+(way|solution|method|approach|factor|reason|problem|issue|challenge|country|nation|share|proportion|rate|level|option|choice)\b/gi,
    replace: '$1 the $2 $3',
    reason: (orig, fixed) => `Adds required definite article "the" before superlative phrase ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'art_missing_indefinite_role',
    tier: 'grammar',
    pattern: /\b(play|plays|played|playing)\s+(important|crucial|vital|key|major|significant|central|essential|critical|positive|negative|huge|beneficial|minor|active)\s+role\b/gi,
    replace: (_m: string, verb: string, adj: string) => `${verb} ${isAnWord(adj) ? 'an' : 'a'} ${adj} role`,
    reason: (orig, fixed) => `Adds missing indefinite article before singular countable "role" ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'art_missing_indefinite_singular',
    tier: 'grammar',
    pattern: /\b(is|was|becomes|became|remains|poses|creates|causes|faces|presents|represents)\s+(important|essential|crucial|vital|effective|urgent|serious|major|minor|common|growing|positive|negative|good|bad|big|small|huge|key|useful|valuable)\s+(issue|problem|challenge|solution|factor|benefit|advantage|disadvantage|drawback|threat|risk|skill|habit|tool|resource|reason|cause|example|step|way|method|trend|concern|opportunity)\b/gi,
    replace: (_m: string, verb: string, adj: string, noun: string) => `${verb} ${isAnWord(adj) ? 'an' : 'a'} ${adj} ${noun}`,
    reason: (orig, fixed) => `Inserts missing indefinite article before singular countable noun ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'art_missing_indefinite_impact',
    tier: 'grammar',
    pattern: /\b(have|has|had)\s+(positive|negative|harmful|beneficial|profound|significant|major|direct|huge|serious|lasting|adverse)\s+(impact|effect|influence)\b/gi,
    replace: (_m: string, verb: string, adj: string, noun: string) => `${verb} ${isAnWord(adj) ? 'an' : 'a'} ${adj} ${noun}`,
    reason: (orig, fixed) => `Adds missing indefinite article before singular countable noun ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'art_spurious_a_plural',
    tier: 'grammar',
    pattern: /\b(a|an)\s+(people|children|students|benefits|advantages|disadvantages|problems|issues|reasons|informations|researches|advices|equipments|evidences|knowledges)\b(?=\s+(?:in|on|at|for|with|from|by|to|of|that|who|which|are|were|have|can|will|should)\b|[.,;!?]|$)/gi,
    replace: '$2',
    reason: (orig, fixed) => `Removes indefinite article before plural/uncountable noun ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },

  // 3. Uncountable nouns & Double comparatives
  {
    id: 'uncount_info',
    tier: 'grammar',
    pattern: /\b(informations|researches|equipments|advices|evidences|knowledges|datas|homeworks)\b/gi,
    replace: (m: string) => {
      const base = m.toLowerCase() === 'datas' ? 'data' : m.slice(0, -1);
      return preserveCaseMatch(m, base);
    },
    reason: (orig, fixed) => `Uses uncountable singular form ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'double_comp',
    tier: 'grammar',
    pattern: /\bmore (better|easier|faster|cheaper|harder|worse)\b|\bmost (highest|best)\b/gi,
    replace: (m: string, c1?: string, c2?: string) => preserveCaseMatch(m, (c1 || c2 || '').toLowerCase()),
    reason: (orig, fixed) => `Removes redundant double comparative/superlative ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },

  // 4. Contractions & Singular/Plural Agreement
  {
    id: 'missing_gov_article',
    tier: 'grammar',
    pattern: /\b(because|since|while|when|if|that)\s+government\s+(is|are|has|have|was|were|should|must|can|could|will|would|may|might|does|do|dont|don't|did|needs|fails|invests|spends|provides|plays)\b/gi,
    replace: (_m: string, conj: string, verb: string) => `${conj} the government ${verb}`,
    reason: 'Adds missing definite article "the" before singular countable noun "government".',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'contract_singular_neg',
    tier: 'grammar',
    pattern: /\b(the government|government|society|education|technology|it|he|she|this)\s+(dont|don't|do not)\b/gi,
    replace: (_m: string, subj: string) => `${subj} does not`,
    reason: (orig, fixed) => `Fixes third-person singular agreement and expands informal contraction ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'missing_apostrophe_contractions',
    tier: 'punctuation',
    pattern: /\b(dont|cant|wont|doesnt|didnt|isnt|arent|wasnt|werent|hasnt|havent|shouldnt|couldnt|wouldnt|theyre|youre|shouldve|couldve|wouldve|mustve|whos|heres|theres|whats|thats)\b/gi,
    replace: (m: string) => {
      const map: Record<string, string> = {
        dont: 'do not',
        cant: 'cannot',
        wont: 'will not',
        doesnt: 'does not',
        didnt: 'did not',
        isnt: 'is not',
        arent: 'are not',
        wasnt: 'was not',
        werent: 'were not',
        hasnt: 'has not',
        havent: 'have not',
        shouldnt: 'should not',
        couldnt: 'could not',
        wouldnt: 'would not',
        theyre: 'they are',
        youre: 'you are',
        shouldve: 'should have',
        couldve: 'could have',
        wouldve: 'would have',
        mustve: 'must have',
        whos: 'who is',
        heres: 'here is',
        theres: 'there is',
        whats: 'what is',
        thats: 'that is'
      };
      return preserveCaseMatch(m, map[m.toLowerCase()] || m);
    },
    reason: (orig, fixed) => `Fixes missing apostrophe and expands informal contraction to formal academic register ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'peoples_are',
    tier: 'grammar',
    pattern: /\bpeoples\s+(is|are|was|were|have|has|do|does|need|want|think|believe|argue)\b/gi,
    replace: (m: string, v: string) => {
      const vLow = v.toLowerCase();
      const fixedVerb = PLURAL_SUBJECT_VERB_BASE_MAP[vLow] || vLow;
      return `${preserveCaseMatch(m, 'people')} ${fixedVerb}`;
    },
    reason: (orig, fixed) => `Corrects collective plural noun and verb concord ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'there_many',
    tier: 'grammar',
    pattern: /\bthere\s+(have|has|is)\s+(many|several|numerous|a lot of)\b/gi,
    replace: (_m: string, _v: string, q: string) => `there are ${q}`,
    reason: (orig, fixed) => `Uses plural existential verb before plural noun phrase ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'is_depend_on',
    tier: 'grammar',
    pattern: /\bis depend on\b/gi,
    replace: 'depends on',
    reason: '"Depend" is an active verb and does not take auxiliary "is" ("is depend on" -> "depends on").',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'are_depend_on',
    tier: 'grammar',
    pattern: /\bare depend on\b/gi,
    replace: 'depend on',
    reason: '"Depend" is an active verb and does not take auxiliary "are" ("are depend on" -> "depend on").',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'depend_of',
    tier: 'grammar',
    pattern: /\b(depend|depends|depended|depending)\s+of\b/gi,
    replace: '$1 on',
    reason: (orig, fixed) => `Corrects dependent preposition ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'are_consist_of',
    tier: 'grammar',
    pattern: /\b(are|is)\s+consist of\b/gi,
    replace: (_m: string, be: string) => (be.toLowerCase() === 'is' ? 'consists of' : 'consist of'),
    reason: (orig, fixed) => `Removes erroneous passive auxiliary with "consist of" ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'can_able_to',
    tier: 'grammar',
    pattern: /\bcan able to\b/gi,
    replace: 'are able to',
    reason: 'Avoids modal stacking ("can able to" -> "are able to").',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'could_able_to',
    tier: 'grammar',
    pattern: /\bcould able to\b/gi,
    replace: 'were able to',
    reason: 'Avoids modal stacking ("could able to" -> "were able to").',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'they_afraid',
    tier: 'grammar',
    pattern: /\bthey afraid\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'they are afraid'),
    reason: 'Adds missing linking verb "are" ("they afraid" -> "they are afraid").',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'every_plural',
    tier: 'grammar',
    pattern: /\bevery\s+(students|people|children|countries|companies|schools|individuals)\b/gi,
    replace: (m: string, noun: string) => `${preserveCaseMatch(m, 'all')} ${noun.toLowerCase()}`,
    reason: (orig, fixed) => `Fixes quantifier-noun agreement ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'plural_fees_prices_is',
    tier: 'grammar',
    pattern: /\b(tuition fees|fees|prices|problems|issues|reasons|benefits|effects|causes)\s+is\b/gi,
    replace: '$1 are',
    reason: (orig, fixed) => `Fixes plural subject-verb agreement ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'everybody_agree',
    tier: 'grammar',
    pattern: /\b(everyone|everybody|someone|somebody|no one|nobody)\s+(are|were|have)\b/gi,
    replace: (_m: string, subj: string, verb: string) => {
      const fixMap: Record<string, string> = { are: 'is', were: 'was', have: 'has' };
      return `${subj} ${fixMap[verb.toLowerCase()] || verb}`;
    },
    reason: (orig, fixed) => `Indefinite singular pronoun requires singular verb ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'discuss_about',
    tier: 'grammar',
    pattern: /\b(discuss|discussed|discussing|discusses)\s+about\b/gi,
    replace: '$1',
    reason: '"Discuss" is transitive and takes a direct object without "about".',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'emphasize_on',
    tier: 'grammar',
    pattern: /\b(emphasize|emphasise|emphasized|emphasised)\s+on\b/gi,
    replace: '$1',
    reason: '"Emphasize" takes a direct object without the preposition "on".',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'despite_of',
    tier: 'grammar',
    pattern: /\bdespite\s+of\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'despite'),
    reason: '"Despite" is never followed by "of" ("despite of" -> "despite").',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'although_but',
    tier: 'grammar',
    pattern: /\b(Although|Even though|Though)\b([^.!?]{3,110}?)\s*,?\s*\bbut\b\s+/gi,
    replace: '$1$2, ',
    reason: 'Removes redundant "but" after subordinate conjunction "Although/Though".',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'because_so',
    tier: 'grammar',
    pattern: /\b(Because|Since)\b([^.!?]{3,110}?)\s*,?\s*\bso\b\s+/gi,
    replace: '$1$2, ',
    reason: 'Removes redundant "so" in a complex sentence starting with "Because/Since".',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'reason_is_because',
    tier: 'grammar',
    pattern: /\breason why([^.!?]{1,70})\bis because\b/gi,
    replace: 'reason why$1is that',
    reason: 'Replaces redundant "reason why ... is because" with "reason why ... is that".',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'compare_to_participle',
    tier: 'grammar',
    pattern: /(^|,\s*|\bare\s+|\bis\s+)compare to\b/gi,
    replace: (_m: string, prefix: string) => `${prefix}${prefix === '' ? 'Compared with' : 'compared with'}`,
    reason: 'Uses formal passive comparative participle ("compare to" -> "compared with").',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'according_to_me',
    tier: 'lexical',
    pattern: /\baccording to me\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'in my view'),
    reason: 'Replaces unidiomatic "according to me" with natural academic hedging ("in my view").',
    criterion: 'LR',
    category: 'lexical'
  },
  {
    id: 'chart_table_shows',
    tier: 'grammar',
    pattern: /\bchart and table shows\b/gi,
    replace: 'chart and table illustrate',
    reason: 'Compound subject ("chart and table") takes plural verb "illustrate".',
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'usage_increase_t1',
    tier: 'grammar',
    pattern: /\busage increase\b/gi,
    replace: 'usage increased substantially',
    reason: 'Historical Task 1 data requires past-tense verb inflection.',
    criterion: 'GRA',
    category: 'grammar'
  },

  // 5. Lexical Register & Word Choice
  {
    id: 'lex_in_big_problem',
    tier: 'lexical',
    pattern: /\bis in (?:a\s+)?big problem\b/gi,
    replace: 'faces a pressing challenge',
    reason: 'Fixes missing article/prepositional collocation ("is in big problem" -> "faces a pressing challenge").',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'big problem', upgraded: 'pressing challenge', explanation: 'Upgrades colloquial phrasing with natural academic collocation.' }
  },
  {
    id: 'lex_big_problem',
    tier: 'lexical',
    pattern: /\bbig problem\b/gi,
    replace: 'pressing challenge',
    reason: 'Replaces conversational "big problem" with precise academic collocation "pressing challenge".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'big problem', upgraded: 'pressing challenge', explanation: 'Upgrades colloquial adjective-noun pairing.' }
  },
  {
    id: 'lex_big_impact',
    tier: 'lexical',
    pattern: /\bbig impact\b/gi,
    replace: 'profound impact',
    reason: 'Pairs "impact" with stronger academic collocate "profound".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'big impact', upgraded: 'profound impact', explanation: 'Natural C1 academic collocation.' }
  },
  {
    id: 'lex_nowadays',
    tier: 'lexical',
    pattern: /\b(in )?now\s*a\s*days\b|\bnowadays\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'in the contemporary era'),
    reason: 'Replaces informal adverb "nowadays" with formal academic temporal framing.',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'nowadays', upgraded: 'in the contemporary era', explanation: 'Elevates opening register above Band 6.' }
  },
  {
    id: 'lex_a_lot_of',
    tier: 'lexical',
    pattern: /\ba lot of\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'a substantial proportion of'),
    reason: 'Replaces conversational quantifier "a lot of" with formal academic phrasing.',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'a lot of', upgraded: 'a substantial proportion of', explanation: 'Replaces informal quantifier with formal C1 academic lexis.' }
  },
  {
    id: 'lex_lots_of',
    tier: 'lexical',
    pattern: /\blots of\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'numerous'),
    reason: 'Replaces informal quantifier "lots of" with academic quantifier "numerous".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'lots of', upgraded: 'numerous', explanation: 'Eliminates conversational register from Academic writing.' }
  },
  {
    id: 'lex_kids',
    tier: 'lexical',
    pattern: /\bkids\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'children'),
    reason: 'Replaces colloquial noun "kids" with formal academic noun "children".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'kids', upgraded: 'children', explanation: 'Maintains formal academic register.' }
  },
  {
    id: 'lex_stuff',
    tier: 'lexical',
    pattern: /\bstuff\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'materials'),
    reason: 'Replaces vague informal noun "stuff" with precise academic lexis ("materials").',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'stuff', upgraded: 'materials / resources', explanation: 'Avoids vague colloquial nouns.' }
  },
  {
    id: 'lex_things',
    tier: 'lexical',
    pattern: /(?<!among other |all )\bthings\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'factors'),
    reason: 'Replaces vague noun "things" with specific academic noun "factors".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'things', upgraded: 'factors / considerations', explanation: 'Increases lexical specificity.' }
  },
  {
    id: 'lex_very_important',
    tier: 'lexical',
    pattern: /\bvery important\b/gi,
    replace: 'of paramount importance',
    reason: 'Upgrades weak intensifier "very important" to natural Band 8+ collocation.',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'very important', upgraded: 'of paramount importance', explanation: 'Replaces "very + adjective" with C1 academic phrasing.' }
  },
  {
    id: 'lex_very_big',
    tier: 'lexical',
    pattern: /\bvery big\b/gi,
    replace: 'pronounced',
    reason: 'Replaces informal modifier "very big" with precise academic adjective "pronounced".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'very big', upgraded: 'pronounced / substantial', explanation: 'Upgrades vague modifier for academic register.' }
  },
  {
    id: 'lex_very_good',
    tier: 'lexical',
    pattern: /\bvery good\b/gi,
    replace: 'highly beneficial',
    reason: 'Replaces vague phrase "very good" with precise academic collocation "highly beneficial".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'very good', upgraded: 'highly beneficial', explanation: 'Avoids weak "very + good" phrasing.' }
  },
  {
    id: 'lex_very_bad',
    tier: 'lexical',
    pattern: /\bvery bad\b/gi,
    replace: 'severely detrimental',
    reason: 'Replaces informal phrase "very bad" with precise academic collocation "severely detrimental".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'very bad', upgraded: 'severely detrimental', explanation: 'Increases formal register and precision.' }
  },
  {
    id: 'lex_goes_up',
    tier: 'lexical',
    pattern: /\bgoes up\b/gi,
    replace: 'increased',
    reason: 'Replaces informal phrasal verb "goes up" with formal reporting verb "increased".',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'goes up', upgraded: 'increased substantially', explanation: 'Replaces informal phrasal verb with academic reporting register.' }
  },
  {
    id: 'lex_jumped_to',
    tier: 'lexical',
    pattern: /\bjumped to\b/gi,
    replace: 'rose sharply to',
    reason: 'Replaces conversational "jumped to" with precise academic data reporting.',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'jumped to', upgraded: 'rose sharply to', explanation: 'Improves Task 1 academic precision.' }
  },
  {
    id: 'lex_good_job',
    tier: 'lexical',
    pattern: /\bget a good job\b/gi,
    replace: 'secure fulfilling employment',
    reason: 'Replaces everyday phrasing "get a good job" with formal academic collocation.',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'get a good job', upgraded: 'secure fulfilling employment', explanation: 'Natural formal collocation.' }
  },
  {
    id: 'lex_make_money',
    tier: 'lexical',
    pattern: /\bmake money\b/gi,
    replace: 'generate income',
    reason: 'Replaces conversational "make money" with formal academic register ("generate income").',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'make money', upgraded: 'generate income', explanation: 'Avoids informal phrasing.' }
  },
  {
    id: 'lex_more_and_more',
    tier: 'lexical',
    pattern: /\bmore and more people\b/gi,
    replace: (m: string) => preserveCaseMatch(m, 'an increasing number of individuals'),
    reason: 'Replaces conversational quantifier "more and more people" with formal academic noun phrase.',
    criterion: 'LR',
    category: 'lexical',
    vocabUpgrade: { original: 'more and more people', upgraded: 'an increasing number of individuals', explanation: 'Replaces cliché spoken quantifier.' }
  },
  {
    id: 'gra_modal_s_verb',
    tier: 'grammar',
    pattern: /\b(can|could|will|would|should|may|might|must)\s+(helps|makes|causes|creates|leads|improves|increases|reduces|affects|needs|wants|shows|gives|takes|plays|uses|teaches|learns|works|pays|has|is|are|was|were)\b/gi,
    replace: (_m: string, modal: string, verb: string) => {
      const base = verb.toLowerCase() === 'is' || verb.toLowerCase() === 'are' || verb.toLowerCase() === 'was' || verb.toLowerCase() === 'were'
        ? 'be'
        : PLURAL_SUBJECT_VERB_BASE_MAP[verb.toLowerCase()] || verb;
      return `${modal} ${base}`;
    },
    reason: (orig, fixed) => `Modal verbs require a bare infinitive verb ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'gra_do_aux_verb_form',
    tier: 'grammar',
    pattern: /\b(do not|does not|did not|don't|doesn't|didn't)\s+(has|makes|causes|helps|needs|wants|teaches|improves|reduces|shows|gives|takes|plays|went|came|saw)\b/gi,
    replace: (_m: string, aux: string, verb: string) => {
      const irreg: Record<string, string> = { went: 'go', came: 'come', saw: 'see' };
      const base = irreg[verb.toLowerCase()] || PLURAL_SUBJECT_VERB_BASE_MAP[verb.toLowerCase()] || verb;
      return `${aux} ${base}`;
    },
    reason: (orig, fixed) => `Uses bare infinitive after auxiliary "do/does/did" ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'gra_one_of_the_singular',
    tier: 'grammar',
    pattern: /\b(one of the)\s+((?:[a-z]+\s+){0,2}?)(reason|problem|issue|factor|benefit|advantage|disadvantage|challenge|solution|country|nation|way|method|cause|sport|activity|skill)\b/gi,
    replace: (_m: string, prefix: string, mid: string, noun: string) => `${prefix} ${mid}${pluralizeBasicNoun(noun)}`.replace(/\s+/g, ' '),
    reason: (orig, fixed) => `"One of the" requires a plural noun ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'gra_plural_quantifier_singular',
    tier: 'grammar',
    pattern: /\b(many|several|both|few|numerous|various|multiple|two|three|four|five|six|seven|eight|nine|ten)\s+(student|child|person|teacher|parent|worker|employee|citizen|problem|issue|reason|factor|benefit|advantage|disadvantage|challenge|solution|country|nation|company|school|university|skill|habit|activity|job|opportunity|mistake|year|hour|minute|day|week|month)\b(?!\s+(?:life|health|care|support|education|performance|safety|service|level|rate|system|policy|program|centre|center|group|team|member|population|growth|sector|industry|market|economy|environment|development|role|experience|quality|standard|outcome|result|skill|time|work|old|period|plan))/gi,
    replace: (_m: string, quant: string, noun: string) => `${quant} ${pluralizeBasicNoun(noun)}`,
    reason: (orig, fixed) => `Plural quantifier/number requires plural noun form ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'gra_kind_of_plural',
    tier: 'grammar',
    pattern: /\b(different|all|many|several|various|these|those)\s+kind\s+of\b/gi,
    replace: '$1 kinds of',
    reason: (orig, fixed) => `Matches plural quantifier with "kinds of" ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'gra_prep_fixes',
    tier: 'grammar',
    pattern: /\b(prevent|stop)\s+(students|children|people|youngsters|them|employees|workers|users)\s+to\s+([a-z]+)\b|\b(focus|concentrate)\s+in\b|\binterested\s+on\b|\bcapable\s+to\b|\bafraid\s+from\b/gi,
    replace: (m: string, vStop?: string, obj?: string, verbInf?: string, vFocus?: string) => {
      if (vStop && obj && verbInf) {
        const gerund = verbInf.endsWith('e') && !verbInf.endsWith('ee') ? `${verbInf.slice(0, -1)}ing` : `${verbInf}ing`;
        return `${vStop} ${obj} from ${gerund}`;
      }
      if (vFocus) return `${vFocus} on`;
      if (/interested\s+on/i.test(m)) return preserveCaseMatch(m, 'interested in');
      if (/capable\s+to/i.test(m)) return preserveCaseMatch(m, 'capable of');
      return preserveCaseMatch(m, 'afraid of');
    },
    reason: (orig, fixed) => `Corrects preposition/verb complement pattern ("${orig}" -> "${fixed}").`,
    criterion: 'GRA',
    category: 'grammar'
  },
  {
    id: 'lex_awkward_collocations',
    tier: 'lexical',
    pattern: /\b(cope up with|return back|repeat again|bad effect|bad impact|good effect|good impact|give benefits|make crime|do crime|make pollution|do pollution|do a mistake|make mistake|take advantages|really important|really good|really bad|really big|good things|bad things|help a lot|suffer a lot|improve a lot|(?:rise|rose|increase|increased|grow|grew)\s+up\s+to)\b/gi,
    replace: (m: string) => {
      const low = m.toLowerCase().replace(/\s+/g, ' ').trim();
      const map: Record<string, string> = {
        'cope up with': 'cope with',
        'return back': 'return',
        'repeat again': 'repeat',
        'bad effect': 'adverse effect',
        'bad impact': 'detrimental impact',
        'good effect': 'positive effect',
        'good impact': 'beneficial impact',
        'give benefits': 'yield benefits',
        'make crime': 'commit crime',
        'do crime': 'commit crime',
        'make pollution': 'generate pollution',
        'do pollution': 'generate pollution',
        'do a mistake': 'make a mistake',
        'make mistake': 'make mistakes',
        'take advantages': 'take advantage',
        'really important': 'extremely important',
        'really good': 'highly beneficial',
        'really bad': 'severely detrimental',
        'really big': 'substantial',
        'good things': 'positive aspects',
        'bad things': 'adverse consequences',
        'help a lot': 'help substantially',
        'suffer a lot': 'suffer considerably',
        'improve a lot': 'improve markedly',
        'rise up to': 'rise to',
        'rose up to': 'rose to',
        'increase up to': 'increase to',
        'increased up to': 'increased to',
        'grow up to': 'grow to',
        'grew up to': 'grew to'
      };
      return preserveCaseMatch(m, map[low] || m);
    },
    reason: (orig, fixed) => `Replaces awkward or unidiomatic wording with natural academic phrasing ("${orig}" -> "${fixed}").`,
    criterion: 'LR',
    category: 'lexical'
  },

  // 6. Mechanical Cohesion & Clichés
  {
    id: 'coh_contradict',
    tier: 'cohesion',
    pattern: /\bFurthermore,\s*on the other hand,/gi,
    replace: 'Conversely, critics contend that',
    reason: 'Resolves contradictory linker stacking ("Furthermore, on the other hand").',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_furthermore',
    tier: 'cohesion',
    pattern: /^Furthermore,\s*/i,
    replace: 'Compounding this trend, ',
    reason: 'Replaces repetitive sentence-initial "Furthermore" with organic referential cohesion.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_moreover',
    tier: 'cohesion',
    pattern: /^Moreover,\s*/i,
    replace: 'Equally significant, ',
    reason: 'Replaces mechanical sentence-initial "Moreover" with stronger conceptual linking.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_in_addition',
    tier: 'cohesion',
    pattern: /^In addition to this,\s*/i,
    replace: 'Beyond this consideration, ',
    reason: 'Replaces wordy stock linker with concise referential cohesion.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_additionally',
    tier: 'cohesion',
    pattern: /^Additionally,\s*/i,
    replace: 'Closely related to this, ',
    reason: 'Connects explicitly to the preceding idea instead of a generic additive adverb.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_one_hand',
    tier: 'cohesion',
    pattern: /\bOn the one hand,\s*/i,
    replace: 'Proponents observe that ',
    reason: 'Replaces formulaic signpost with direct attribution to strengthen Coherence & Cohesion.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_other_hand',
    tier: 'cohesion',
    pattern: /\bOn the other hand,\s*/i,
    replace: 'Conversely, critics point out that ',
    reason: 'Replaces mechanical signpost with crisp contrastive framing.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_first_foremost',
    tier: 'cohesion',
    pattern: /\bFirst and foremost,\s*/i,
    replace: 'Primarily, ',
    reason: 'Replaces clichéd multi-word linker with concise academic adverb.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_last_not_least',
    tier: 'cohesion',
    pattern: /\bLast but not least,\s*/i,
    replace: 'Finally, ',
    reason: 'Removes conversational cliché in favour of formal academic signposting.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'coh_nutshell',
    tier: 'cohesion',
    pattern: /\bIn a nutshell,\s*/i,
    replace: 'In summary, ',
    reason: 'Replaces colloquial idiom "in a nutshell" with formal summarizing phrase.',
    criterion: 'LR',
    category: 'lexical'
  },
  {
    id: 'coh_long_story',
    tier: 'cohesion',
    pattern: /\bTo cut a long story short,\s*/i,
    replace: 'Overall, ',
    reason: 'Removes conversational idiom from academic conclusion.',
    criterion: 'LR',
    category: 'lexical'
  },
  {
    id: 'coh_strongly_agree',
    tier: 'cohesion',
    pattern: /\bIn conclusion, I strongly agree\b/i,
    replace: 'In conclusion, the balance of evidence confirms',
    reason: 'Replaces stock template phrasing with evaluative academic synthesis.',
    criterion: 'CC',
    category: 'cohesion'
  },
  {
    id: 'task_cliche_coin',
    tier: 'cohesion',
    pattern: /\bevery coin has two sides\b/gi,
    replace: 'this issue presents competing economic and social trade-offs',
    reason: 'Eliminates penalized memorized cliché idiom.',
    criterion: 'TR',
    category: 'task'
  },
  {
    id: 'task_cliche_rapid_dev',
    tier: 'cohesion',
    pattern: /\bwith the rapid development of science and technology,?\s*/gi,
    replace: 'as technological innovation accelerates, ',
    reason: 'Replaces overused memorized opening clause with concise framing.',
    criterion: 'TR',
    category: 'task'
  },
  {
    id: 'task_cliche_dawn',
    tier: 'cohesion',
    pattern: /\bSince the dawn of human civilization,?\s*/gi,
    replace: 'Throughout modern history, ',
    reason: 'Replaces grandiose memorized stock phrase with realistic academic scope.',
    criterion: 'TR',
    category: 'task'
  }
];

const NON_POSSESSABLE_AFTER_THERE = new Set([
  'is', 'are', 'was', 'were', 'be', 'being', 'been', 'has', 'have', 'had',
  'can', 'could', 'will', 'would', 'should', 'may', 'might', 'must', 'shall',
  'do', 'does', 'did', 'exist', 'exists', 'existed', 'remain', 'remains',
  'remained', 'seem', 'seems', 'seemed', 'appear', 'appears', 'appeared',
  'come', 'comes', 'came', 'go', 'goes', 'went', 'gone', 'stand', 'stands',
  'stood', 'lie', 'lies', 'lay', 'arise', 'arises', 'arose', 'occur', 'occurs',
  'occurred', 'happen', 'happens', 'happened', 'sit', 'sits', 'sat',
  'i', 'me', 'my', 'we', 'us', 'our', 'ours', 'you', 'your', 'yours', 'he',
  'him', 'his', 'she', 'her', 'hers', 'it', 'its', 'they', 'them', 'their',
  'theirs', 'who', 'whom', 'whose', 'which', 'that', 'this', 'these', 'those',
  'someone', 'somebody', 'something', 'anyone', 'anybody', 'anything',
  'everyone', 'everybody', 'everything', 'noone', 'nobody', 'nothing',
  'one', 'each', 'either', 'neither', 'none', 'both', 'all', 'any', 'some',
  'no', 'not', 'many', 'much', 'more', 'most', 'few', 'fewer', 'less',
  'several', 'every', 'such', 'other', 'another', 'enough', 'plenty',
  'a', 'an', 'the', 'in', 'on', 'at', 'to', 'for', 'from', 'with', 'by',
  'of', 'as', 'about', 'into', 'onto', 'upon', 'under', 'over', 'above',
  'below', 'between', 'among', 'around', 'through', 'across', 'against',
  'during', 'without', 'within', 'before', 'after', 'since', 'until', 'till',
  'near', 'beside', 'besides', 'beyond', 'despite', 'unlike', 'via',
  'and', 'or', 'but', 'nor', 'yet', 'so', 'if', 'when', 'whenever', 'where',
  'wherever', 'while', 'whereas', 'although', 'though', 'because', 'unless',
  'once', 'than', 'whether', 'now', 'then', 'today', 'tomorrow', 'yesterday',
  'tonight', 'here', 'there', 'everywhere', 'anywhere', 'somewhere', 'nowhere',
  'always', 'never', 'often', 'sometimes', 'usually', 'rarely', 'seldom',
  'already', 'still', 'also', 'too', 'even', 'just', 'only', 'soon', 'later',
  'earlier', 'recently', 'currently', 'presently', 'instead', 'however',
  'therefore', 'consequently', 'moreover', 'furthermore', 'meanwhile',
  'otherwise', 'well', 'far', 'away', 'back', 'up', 'down', 'out', 'off',
  'inside', 'outside', 'alone', 'together', 'forever', 'very', 'quite',
  'rather', 'almost', 'nearly', 'hardly', 'mostly', 'mainly', 'especially',
  'particularly', 'increasingly', 'extremely', 'highly', 'home', 'abroad',
  'overseas', 'safe', 'safely', 'quiet', 'quietly', 'calm', 'calmly',
  'quickly', 'slowly', 'easily', 'hard', 'directly', 'long', 'longer',
  'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'first', 'second', 'third', 'able', 'unable', 'likely', 'willing', 'ready',
  'supposed', 'going', 'trying', 'planning', 'hoping'
]);

const AMBIGUOUS_VERB_OR_ADJ_AFTER_THERE = new Set([
  'work', 'study', 'play', 'sleep', 'focus', 'care', 'support', 'help', 'live',
  'stay', 'need', 'want', 'spend', 'earn', 'face', 'suffer', 'use', 'feel',
  'prefer', 'grow', 'rise', 'fall', 'pay', 'buy', 'drive', 'walk', 'read',
  'write', 'learn', 'teach', 'argue', 'believe', 'think', 'know', 'see',
  'make', 'take', 'give', 'find', 'keep', 'hold', 'love', 'hate', 'fear',
  'hope', 'plan', 'dream', 'experience', 'travel', 'move', 'change',
  'increase', 'decrease', 'cost', 'value', 'mean', 'act', 'run', 'wait',
  'watch', 'talk', 'speak', 'benefit', 'harm', 'damage', 'waste', 'better',
  'worse', 'higher', 'lower', 'shorter', 'faster', 'slower', 'easier',
  'harder', 'cheaper', 'closer', 'further', 'farther'
]);

const GOVERNING_PREP_OR_VERB_BEFORE_THERE =
  /\b(?:of|in|on|at|for|with|from|by|to|into|about|during|despite|through|throughout|within|among|between|under|over|without|against|towards|toward|spend|spends|spent|waste|wastes|wasted|lose|loses|lost|save|saves|saved|improve|improves|improved|protect|protects|protected|neglect|neglects|neglected|balance|balances|balanced|manage|manages|managed|prioritize|prioritizes|prioritise|prioritised|finish|finishes|finished|complete|completes|completed|do|does|doing|did|done|harm|harms|harmed|damage|damages|damaged|affect|affects|affected|shape|shapes|shaped|build|builds|built|boost|boosts|boosted|ruin|ruins|ruined|destroy|destroys|destroyed|enjoy|enjoys|enjoyed|share|shares|shared|express|expresses|expressed|follow|follows|followed|pursue|pursues|pursued|achieve|achieves|achieved|fulfill|fulfil|sacrifice|sacrifices|sacrificed|devote|invest|forget|forgets|forgot|remember|remembers|remembered|ignore|ignores|ignored|reduce|reduces|reduced|increase|increases|increased|limit|limits|limited|maintain|maintains|maintained|find|found|keep|keeps|kept|give|gives|gave|given)\s+$/i;

function applyContextualHomophoneFixes(
  text: string,
  changes: WritingSentenceChange[]
): string {
  let updated = text;

  // 1. Check EVERY occurrence of "there" misused as possessive "their" (e.g. "spend most of there time", "in there future careers")
  const existentialOrLocativeBefore =
    /\b(is|are|was|were|be|being|been|seem|seems|seemed|appear|appears|appeared|remain|remains|remained|exist|exists|existed|go|goes|went|gone|come|comes|came|live|lives|lived|stay|stays|stayed|arrive|arrives|arrived|sit|sat|stand|stood|stop|stopped|wait|waited|study|studied|work|worked|move|moved|travel|travelled|traveled|eat|ate|sleep|slept|right|over|up|down|out)\s+$/i;

  updated = updated.replace(
    /\bthere\b(?=\s+([a-z][a-z'-]*)(?:\s+([a-z][a-z'-]*))?)/gi,
    (thereMatch, w1: string, w2: string | undefined, offset: number, fullStr: string) => {
      const before = fullStr.slice(Math.max(0, offset - 38), offset);
      if (existentialOrLocativeBefore.test(before)) {
        return thereMatch;
      }
      const w1Low = w1.toLowerCase();
      if (NON_POSSESSABLE_AFTER_THERE.has(w1Low)) {
        return thereMatch;
      }
      if (/\b(?:get|gets|got)\s+$/i.test(before) && !GOVERNING_PREP_OR_VERB_BEFORE_THERE.test(before)) {
        return thereMatch;
      }
      if (AMBIGUOUS_VERB_OR_ADJ_AFTER_THERE.has(w1Low)) {
        const hasGoverningPrefix = GOVERNING_PREP_OR_VERB_BEFORE_THERE.test(before);
        const w2Low = (w2 || '').toLowerCase();
        const followedByClearNoun = Boolean(w2Low && !NON_POSSESSABLE_AFTER_THERE.has(w2Low) && !AMBIGUOUS_VERB_OR_ADJ_AFTER_THERE.has(w2Low));
        if (!hasGoverningPrefix && !followedByClearNoun) {
          return thereMatch;
        }
      }
      const fixed = preserveCaseMatch(thereMatch, 'their');
      const snippet = w2 ? `${thereMatch} ${w1}` : `${thereMatch} ${w1}`;
      const fixedSnippet = `${fixed} ${w1}`;
      changes.push({
        original: snippet,
        corrected: fixedSnippet,
        oneLineReason: `Replaces locative/existential "there" with possessive determiner "their" ("${snippet}" -> "${fixedSnippet}").`,
        criterion: 'LR',
        category: 'lexical'
      });
      return fixed;
    }
  );

  // 2. Check "there" misused for "they are" ("there going to", "there able to", "there trying to")
  updated = updated.replace(
    /\bthere\s+(going to|trying to|able to|unable to|likely to|willing to|ready to|happy to|supposed to|planning to|hoping to|striving to)\b/gi,
    (fullMatch, pred: string, offset: number, fullStr: string) => {
      const before = fullStr.slice(Math.max(0, offset - 20), offset);
      if (/\b(is|was|are|were|been|be)\s+$/i.test(before)) return fullMatch;
      const fixed = `${preserveCaseMatch(fullMatch, 'they are')} ${pred}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Fixes homophone confusion between "there" and "they are" ("${fullMatch}" -> "${fixed}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  // 3. Check "their" misused for "there" before existential/modal/linking verbs or at clause end / locative frame
  updated = updated.replace(
    /\btheir\s+(is|are|was|were|has been|have been|had been|has|have|had|can|could|will|would|should|may|might|must|do|does|did|seems|seem|appears|appear|exists|exist|remains|remain)\b/gi,
    (fullMatch, verb: string) => {
      const fixed = `${preserveCaseMatch(fullMatch, 'there')} ${verb}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Fixes homophone confusion between possessive "their" and existential "there" ("${fullMatch}" -> "${fixed}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  updated = updated.replace(
    /\b(go|goes|went|gone|come|comes|came|live|lives|lived|stay|stays|stayed|arrive|arrives|arrived|work|worked|study|studied|sit|sat|stand|stood|wait|waited|move|moved|travel|travelled|traveled|over|up|down|out|from)\s+their(?=[.,;!?]|$|\s+(?:in|on|at|to|for|with|by|from|because|since|while|when|if|and|or|but|today|now|soon|longer|alone|together|every)\b)/gi,
    (fullMatch, locBefore: string) => {
      const fixed = `${locBefore} there`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Uses locative adverb "there" instead of possessive "their" ("${fullMatch}" -> "${fixed}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  updated = updated.replace(
    /\btheir\s+(going to|trying to|able to|unable to|likely to|willing to|ready to|happy to|supposed to|planning to|hoping to|striving to|working hard|studying hard|suffering from|struggling to)\b/gi,
    (fullMatch, pred: string) => {
      const fixed = `${preserveCaseMatch(fullMatch, 'they are')} ${pred}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Replaces possessive "their" with "they are" ("${fullMatch}" -> "${fixed}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  // 4. Check "they're" misused as possessive "their" before possessed noun phrases
  updated = updated.replace(
    /\bthey're\s+(own|time|health|lives|life|education|studies|study|work|jobs?|careers?|futures?|families|family|children|kids|parents|friends|teachers|skills?|grades?|scores?|performance|habits?|minds?|views?|opinions?|ideas?|goals?|homes?|houses?|country|countries|needs?|rights?|duties|responsibilities|income|salaries|diet|bodies|wellbeing|well-being|books|homework|assignments|lessons|classes|exams|tests|phones|devices|computers|money|daily|academic|mental|physical)\b/gi,
    (fullMatch, nounWord: string) => {
      const fixed = `${preserveCaseMatch(fullMatch, 'their')} ${nounWord}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Uses possessive determiner "their" instead of contraction "they're" ("${fullMatch}" -> "${fixed}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  // Guarded "to" misused for "too" before quantifier/noun phrase
  const toTooNounRegex = /\bto\s+(much|many)\s+(homework|stress|pressure|time|money|pollution|traffic|noise|work|effort|screen time|hours|tasks|assignments|problems|people|students|cars)\b/gi;
  const validToBeforeQuant = /\b(lead|leads|led|contribute|contributes|contributed|due|owing|according|related|similar|close|equal|added|comparing|compared)\s+$/i;
  updated = updated.replace(toTooNounRegex, (fullMatch, quant: string, noun: string, offset: number, fullStr: string) => {
    const before = fullStr.slice(Math.max(0, offset - 24), offset);
    if (validToBeforeQuant.test(before)) return fullMatch;
    const fixed = `too ${quant} ${noun}`;
    changes.push({
      original: fullMatch,
      corrected: fixed,
      oneLineReason: `Uses degree adverb "too" instead of preposition "to" ("${fullMatch}" -> "${fixed}").`,
      criterion: 'GRA',
      category: 'grammar'
    });
    return fixed;
  });

  return updated;
}

const GERUND_CLAUSE_SKIP = /^(during|among|including|excluding|regarding|concerning|according|assuming|considering|following|depending|notwithstanding|pending|barring)$/i;
const ADJECTIVAL_PARTICIPLE_SET = new Set([
  'developing', 'working', 'living', 'growing', 'rising', 'falling', 'existing',
  'emerging', 'remaining', 'changing', 'competing', 'increasing', 'decreasing',
  'declining', 'leading', 'challenging', 'demanding', 'struggling', 'aging', 'ageing'
]);
const PLURAL_MODIFIED_NOUN_START = /^(countries|nations|cities|areas|communities|parents|people|workers|students|children|families|populations|costs|prices|rates|numbers|standards|conditions|trends|issues|problems|economies|industries|technologies|policies)\b/i;

const NOUN_AMBIGUOUS_BASE_VERBS = new Set([
  'help', 'cause', 'lead', 'show', 'need', 'offer', 'play', 'damage', 'harm',
  'waste', 'cost', 'take', 'support', 'benefit', 'shape', 'work', 'focus',
  'change', 'rise', 'fall', 'drop', 'cut', 'limit', 'drive', 'force', 'train',
  'lack', 'miss', 'demand', 'carry', 'hold', 'use', 'study', 'impact', 'result',
  'burden', 'strain', 'act', 'function', 'push', 'shift', 'experience', 'gain', 'run'
]);

const GERUND_SINGULAR_VERB_KEYS = new Set(
  Object.keys(SINGULAR_TO_3SG_VERB_MAP).filter((k) => !k.includes(' ') && k !== 'dont' && k !== "don't")
);

const LATER_CLAUSE_FINITE_VERB_RE = /\b(is|are|was|were|has|have|had|can|could|will|would|should|may|might|must|do|does|did|helps|makes|causes|creates|leads|shows|needs|requires|improves|reduces|increases|remains|continues|becomes|grew|rose|fell)\b/i;

const SINGULAR_S_ENDING_NOUNS = new Set([
  'news', 'mathematics', 'physics', 'economics', 'politics', 'genetics',
  'linguistics', 'ethics', 'athletics', 'gymnastics', 'statistics', 'diabetes',
  'measles', 'series', 'species', 'means', 'corps', 'business', 'process',
  'progress', 'stress', 'success', 'access', 'class', 'glass', 'grass', 'mass',
  'pass', 'loss', 'cross', 'campus', 'status', 'focus', 'bonus', 'virus',
  'census', 'consensus', 'crisis', 'basis', 'analysis', 'thesis', 'hypothesis',
  'diagnosis', 'emphasis', 'oasis', 'synthesis', 'netherlands', 'philippines',
  'always', 'nowadays', 'sometimes', 'perhaps', 'besides', 'across', 'whereas',
  'despite', 'less', 'more', 'this', 'his', 'its', 'ours', 'theirs', 'yours'
]);

const PREPOSITION_IN_SAME_CLAUSE_RE =
  /\b(of|for|with|in|on|at|to|from|by|about|into|through|across|between|among|under|over|during|despite|without|within)\b/i;

const MANDATIVE_SUBJUNCTIVE_BEFORE_THAT_RE =
  /\b(suggest|suggests|suggested|recommend|recommends|recommended|insist|insists|insisted|demand|demands|demanded|propose|proposes|proposed|require|requires|required|vital|essential|important|necessary|imperative|crucial)\s+that\s+[^.!?]*$/i;

function applyContextualSubjectVerbFixes(
  text: string,
  changes: WritingSentenceChange[]
): string {
  let updated = text;

  // Common verb patterns for SVA
  const singularBaseRelAlt = Array.from(GERUND_SINGULAR_VERB_KEYS).join('|');
  const gerundVerbAlt = singularBaseRelAlt;
  const plural3sgAlt = Object.keys(PLURAL_SUBJECT_VERB_BASE_MAP).join('|');

  // 1. Gerund-phrase subject + base/plural verb (e.g. "playing team sports teach students" -> "teaches")
  const gerundRegex = new RegExp(
    `(^|[.;:]\\s+|,\\s*(?:and|but|so|or|yet)\\s+|,\\s+|\\b(?:because|since|although|though|while|whereas|if|when|once|that)\\s+)([A-Z]?[a-z]{3,}ing)((?:\\s+[a-z'-]+){0,8}?)\\s+(${gerundVerbAlt})\\b`,
    'gi'
  );
  updated = updated.replace(
    gerundRegex,
    (fullMatch, anchor: string, gerund: string, middle: string, verb: string, offset: number, fullStr: string) => {
      const gerundLow = gerund.toLowerCase();
      const verbLow = verb.toLowerCase();
      if (GERUND_CLAUSE_SKIP.test(gerundLow)) return fullMatch;
      if (!GERUND_SINGULAR_VERB_KEYS.has(verbLow)) return fullMatch;
      if (/\b(and|or|but|so|yet|that|which|who|whom|whose|because|since|although|though|while|whereas|if|when|once|unless|until|can|could|will|would|should|may|might|must|to|do|does|did|not|is|are|was|were|has|have|had)\b/i.test(middle)) {
        return fullMatch;
      }
      if (middle.trim().split(/\s+/).some((tok) => Boolean(PLURAL_SUBJECT_VERB_BASE_MAP[tok.toLowerCase()]))) {
        return fullMatch;
      }
      if (ADJECTIVAL_PARTICIPLE_SET.has(gerundLow) && PLURAL_MODIFIED_NOUN_START.test(middle.trim())) {
        return fullMatch;
      }
      if (NOUN_AMBIGUOUS_BASE_VERBS.has(verbLow)) {
        const afterEnd = fullStr.slice(offset + fullMatch.length);
        const sameClauseRest = afterEnd.split(/[.;,!?]|\b(?:and|but|or|while|whereas|because|since|although)\b/i)[0] || '';
        if (LATER_CLAUSE_FINITE_VERB_RE.test(sameClauseRest)) {
          return fullMatch;
        }
      }
      const fixedVerb = SINGULAR_TO_3SG_VERB_MAP[verbLow];
      if (!fixedVerb) return fullMatch;
      const origPhrase = `${gerund}${middle} ${verb}`;
      const fixedPhrase = `${gerund}${middle} ${fixedVerb}`;
      changes.push({
        original: origPhrase,
        corrected: fixedPhrase,
        oneLineReason: `Gerund-phrase subject "${gerund}${middle}" denotes a singular activity and takes "${fixedVerb}" ("${origPhrase}" -> "${fixedPhrase}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return `${anchor}${fixedPhrase}`;
    }
  );

  // 1b. Activity noun phrase subject + base/plural verb (e.g. "physical activity teach" -> "teaches", "sports participation help" -> "helps")
  const activityNounSubjectRegex = new RegExp(
    `(^|[.;:]\\s+|,\\s*(?:and|but|so|or|yet)\\s+|,\\s+|\\b(?:because|since|although|though|while|whereas|if|when|once|that)\\s+)((?:(?:regular|daily|routine|frequent|consistent|active)\\s+)?(?:(?:aerobic|moderate|vigorous)\\s+exercise|exercise|(?:physical|sports?|outdoor|indoor|extracurricular|after-school)\\s+activity|(?:sports?|athletic|community|civic|volunteer|extracurricular)\\s+participation|(?:team|individual)\\s+sports?\\s+participation|(?:online|distance|digital|remote|classroom|blended|formal|vocational|higher)\\s+(?:learning|education|instruction|training)|volunteer\\s+work|community\\s+service|teamwork|collaborative\\s+learning))(\\s+(?:often|also|still|usually|always|frequently|rarely|never|already|generally|typically|significantly|greatly|directly|strongly)\\s+|\\s+)(${gerundVerbAlt})\\b`,
    'gi'
  );
  updated = updated.replace(
    activityNounSubjectRegex,
    (fullMatch, anchor: string, activitySubj: string, midSpace: string, verb: string) => {
      const verbLow = verb.toLowerCase();
      if (!GERUND_SINGULAR_VERB_KEYS.has(verbLow)) return fullMatch;
      const fixedVerb = SINGULAR_TO_3SG_VERB_MAP[verbLow];
      if (!fixedVerb) return fullMatch;
      const origPhrase = `${activitySubj}${midSpace}${verb}`;
      const fixedPhrase = `${activitySubj}${midSpace}${fixedVerb}`;
      changes.push({
        original: origPhrase,
        corrected: fixedPhrase,
        oneLineReason: `Activity noun phrase subject "${activitySubj}" denotes a singular activity and takes "${fixedVerb}" ("${origPhrase}" -> "${fixedPhrase}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return `${anchor}${fixedPhrase}`;
    }
  );

  // 2. Partitive / "the number of" / "a number of" / "both ... and ..." SVA
  updated = updated.replace(
    /\b(one|each|neither|either)\s+of\s+((?:the|these|those|my|their|our|his|her)\s+[a-z]+\s+(?:[a-z]+\s+)?)(are|were|have|do|make|cause|show|need|suggest|indicate|remain|seem|help|lead|teach|improve)\b/gi,
    (fullMatch, quant: string, mid: string, verb: string) => {
      const fixedVerb = SINGULAR_TO_3SG_VERB_MAP[verb.toLowerCase()];
      if (!fixedVerb) return fullMatch;
      const fixed = `${quant} of ${mid}${fixedVerb}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Singular head pronoun "${quant}" requires singular verb "${fixedVerb}".`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  updated = updated.replace(
    /\b(the number of)\s+([a-z]+\s+)(are|were|have|do|show|indicate|remain|seem|suggest)\b/gi,
    (fullMatch, prefix: string, mid: string, verb: string) => {
      const fixedVerb = SINGULAR_TO_3SG_VERB_MAP[verb.toLowerCase()];
      if (!fixedVerb) return fullMatch;
      const fixed = `${prefix} ${mid}${fixedVerb}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `"The number of" takes a singular verb ("${fixedVerb}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  updated = updated.replace(
    /\b(a number of)\s+([a-z]+\s+)(is|was|has|does|needs|requires|shows|suggests)\b/gi,
    (fullMatch, prefix: string, mid: string, verb: string) => {
      const base = PLURAL_SUBJECT_VERB_BASE_MAP[verb.toLowerCase()];
      if (!base) return fullMatch;
      const fixed = `${prefix} ${mid}${base}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `"A number of" takes a plural verb ("${base}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  updated = updated.replace(
    /\b(both\s+[a-z]+\s+and\s+[a-z]+)\s+(is|was|has|does|makes|shows|needs|helps|causes|creates|improves|teaches|builds|provides|requires)\b/gi,
    (fullMatch, subj: string, verb: string) => {
      const base = PLURAL_SUBJECT_VERB_BASE_MAP[verb.toLowerCase()];
      if (!base) return fullMatch;
      const fixed = `${subj} ${base}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Compound "both ... and ..." subject requires plural verb "${base}".`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  // 2b. Singular subject with intervening prepositional phrase + plural noun inside + base/plural verb
  // e.g. "The use of smartphones distract students" -> "The use of smartphones distracts students"
  // "Participation in team sports build confidence" -> "builds confidence"
  const prepSvaRegex = new RegExp(
    `\\b((?:(?:a|an|the|this|that|each|every)\\s+)?(?:[a-z-]+\\s+)?[a-z]{3,})\\s+(of|in|to|for|with|about|on|at|between|among|across|throughout)\\s+((?:[a-z'-]+\\s+){0,3}?(?:people|children|men|women|[a-z]{3,}s))\\s+(${singularBaseRelAlt})\\b`,
    'gi'
  );
  updated = updated.replace(
    prepSvaRegex,
    (fullMatch, head: string, prep: string, prepObj: string, verb: string, offset: number, fullStr: string) => {
      const headWords = head.trim().split(/\s+/);
      const headNoun = headWords[headWords.length - 1].toLowerCase();
      if (headNoun === 'people' || headNoun === 'children' || headNoun === 'men' || headNoun === 'women' || headNoun === 'role' || headNoun === 'part' || headNoun === 'help') {
        return fullMatch;
      }
      if (/helping/i.test(head)) {
        return fullMatch;
      }
      if (headNoun.endsWith('s') && !SINGULAR_S_ENDING_NOUNS.has(headNoun) && !/(?:ss|us|is)$/i.test(headNoun)) {
        return fullMatch;
      }
      if (/^a\s+number$/i.test(head.trim())) {
        return fullMatch;
      }
      if (/\b(?:can|could|will|would|should|may|might|must|to|do|does|did|not)\s*$/i.test(prepObj)) {
        return fullMatch;
      }
      const verbLow = verb.toLowerCase();
      if (NOUN_AMBIGUOUS_BASE_VERBS.has(verbLow)) {
        const afterEnd = fullStr.slice(offset + fullMatch.length);
        const sameClauseRest = afterEnd.split(/[.;,!?]|\b(?:and|but|or|while|whereas|because|since|although)\b/i)[0] || '';
        if (LATER_CLAUSE_FINITE_VERB_RE.test(sameClauseRest)) {
          return fullMatch;
        }
      }
      const fixedVerb = SINGULAR_TO_3SG_VERB_MAP[verbLow];
      if (!fixedVerb) return fullMatch;
      const origPhrase = `${head} ${prep} ${prepObj} ${verb}`;
      const fixedPhrase = `${head} ${prep} ${prepObj} ${fixedVerb}`;
      changes.push({
        original: origPhrase,
        corrected: fixedPhrase,
        oneLineReason: `Singular subject "${head}" requires singular verb "${fixedVerb}" ("${verb}" -> "${fixedVerb}"); plural noun "${prepObj.trim()}" inside prepositional phrase does not govern the verb.`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixedPhrase;
    }
  );

  // 2c. Plural subject with intervening prepositional phrase + singular noun inside + 3sg verb
  // e.g. "The benefits of regular exercise improves health" -> "improve health"
  const pluralPrepSvaRegex = new RegExp(
    `\\b((?:(?:the|these|those|many|most|some|several|both|few|numerous|various|all)\\s+)?(?:people|children|men|women|[a-z]{3,}s))\\s+(of|in|to|for|with|about|on|at|between|among|across|throughout)\\s+((?:[a-z'-]+\\s+){0,3}?[a-z]{2,})\\s+(${plural3sgAlt})\\b`,
    'gi'
  );
  updated = updated.replace(
    pluralPrepSvaRegex,
    (fullMatch, head: string, prep: string, prepObj: string, verb: string) => {
      const headWords = head.trim().split(/\s+/);
      const headNoun = headWords[headWords.length - 1].toLowerCase();
      if (SINGULAR_S_ENDING_NOUNS.has(headNoun) || /(?:ss|us|is|ics|ness|less)$/i.test(headNoun)) {
        return fullMatch;
      }
      if (/\b(?:can|could|will|would|should|may|might|must|to|do|does|did|not)\s*$/i.test(prepObj)) {
        return fullMatch;
      }
      const base = PLURAL_SUBJECT_VERB_BASE_MAP[verb.toLowerCase()];
      if (!base) return fullMatch;
      const origPhrase = `${head} ${prep} ${prepObj} ${verb}`;
      const fixedPhrase = `${head} ${prep} ${prepObj} ${base}`;
      changes.push({
        original: origPhrase,
        corrected: fixedPhrase,
        oneLineReason: `Plural subject "${head}" requires plural verb "${base}" ("${verb}" -> "${base}"); singular noun "${prepObj.trim()}" inside prepositional phrase does not govern the verb.`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixedPhrase;
    }
  );

  // 3. Relative clause SVA (generalized plural and singular antecedents + who/that/which + finite verb)
  const pluralRelRegex = new RegExp(
    `\\b(people|children|men|women|[a-z]{3,}s)\\s+(who|that|which)\\s+(${plural3sgAlt})\\b`,
    'gi'
  );
  updated = updated.replace(
    pluralRelRegex,
    (fullMatch, subj: string, rel: string, verb: string, offset: number, fullStr: string) => {
      const subjLow = subj.toLowerCase();
      if (SINGULAR_S_ENDING_NOUNS.has(subjLow) || /(?:ss|us|is|ics|ness|less)$/i.test(subjLow)) {
        return fullMatch;
      }
      const before = fullStr.slice(Math.max(0, offset - 28), offset);
      if (/\b(one|each|neither|either)\s+of\s+(?:the|these|those)\s*$/i.test(before)) {
        return fullMatch;
      }
      if (/\b(?:a|an|this|that|every|each)\s+(?:[a-z]+\s+)?$/i.test(before)) {
        return fullMatch;
      }
      const base = PLURAL_SUBJECT_VERB_BASE_MAP[verb.toLowerCase()];
      if (!base) return fullMatch;
      const fixed = `${subj} ${rel} ${base}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Fixes relative clause agreement with plural antecedent "${subj}" ("${verb}" -> "${base}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  const singularRelRegex = new RegExp(
    `\\b(a|an|the|this|that|any|every|each)\\s+(?!people\\b|children\\b|men\\b|women\\b)([a-z]{2,})\\s+(who|that|which)\\s+(${singularBaseRelAlt})\\b`,
    'gi'
  );
  updated = updated.replace(
    singularRelRegex,
    (fullMatch, det: string, subj: string, rel: string, verb: string, offset: number, fullStr: string) => {
      const subjLow = subj.toLowerCase();
      if (subjLow.endsWith('s') && !SINGULAR_S_ENDING_NOUNS.has(subjLow) && !/(?:ss|us|is)$/i.test(subjLow)) {
        return fullMatch;
      }
      const verbLow = verb.toLowerCase();
      if (NOUN_AMBIGUOUS_BASE_VERBS.has(verbLow)) {
        const afterEnd = fullStr.slice(offset + fullMatch.length);
        const sameClauseRest = afterEnd.split(/[.;,!?]|\b(?:and|but|or|while|whereas|because|since|although)\b/i)[0] || '';
        if (LATER_CLAUSE_FINITE_VERB_RE.test(sameClauseRest)) {
          return fullMatch;
        }
      }
      const fixedVerb = SINGULAR_TO_3SG_VERB_MAP[verbLow];
      if (!fixedVerb) return fullMatch;
      const fixed = `${det} ${subj} ${rel} ${fixedVerb}`;
      changes.push({
        original: fullMatch,
        corrected: fixed,
        oneLineReason: `Fixes relative clause agreement with singular antecedent "${subj}" ("${verb}" -> "${fixedVerb}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  // 3b. Singular subject with intervening relative clause + base/plural main verb
  // e.g. "A student who ignores daily reading fall behind" -> "falls behind"
  const singularRelInterveningRegex = new RegExp(
    `\\b(a|an|the|this|that|every|each)\\s+([a-z-]+)\\s+(who|that|which)\\s+((?:(?!\\b(?:who|that|which|and|but|or|while|whereas|because|since|although)\\b)[^,.;!?]){3,60}?)\\s+(${singularBaseRelAlt})\\b`,
    'gi'
  );
  updated = updated.replace(
    singularRelInterveningRegex,
    (fullMatch, det: string, subjNoun: string, rel: string, relBody: string, verb: string, offset: number, fullStr: string) => {
      const subjLow = subjNoun.toLowerCase();
      if (subjLow === 'people' || subjLow === 'children' || subjLow === 'men' || subjLow === 'women') {
        return fullMatch;
      }
      if (subjLow.endsWith('s') && !SINGULAR_S_ENDING_NOUNS.has(subjLow) && !/(?:ss|us|is)$/i.test(subjLow)) {
        return fullMatch;
      }
      if (/\b(?:can|could|will|would|should|may|might|must|to|do|does|did|not)\s*$/i.test(relBody)) {
        return fullMatch;
      }
      const verbLow = verb.toLowerCase();
      if (NOUN_AMBIGUOUS_BASE_VERBS.has(verbLow)) {
        const afterEnd = fullStr.slice(offset + fullMatch.length);
        const sameClauseRest = afterEnd.split(/[.;,!?]|\b(?:and|but|or|while|whereas|because|since|although)\b/i)[0] || '';
        if (LATER_CLAUSE_FINITE_VERB_RE.test(sameClauseRest)) {
          return fullMatch;
        }
      }
      const fixedVerb = SINGULAR_TO_3SG_VERB_MAP[verbLow];
      if (!fixedVerb) return fullMatch;
      const fixed = `${det} ${subjNoun} ${rel} ${relBody} ${fixedVerb}`;
      changes.push({
        original: `${subjNoun} ... ${verb}`,
        corrected: `${subjNoun} ... ${fixedVerb}`,
        oneLineReason: `Singular subject "${det} ${subjNoun}" requires singular main verb "${fixedVerb}" ("${verb}" -> "${fixedVerb}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return fixed;
    }
  );

  // 4. General plural subject + 3rd-person singular verb (handles all plural nouns cleanly with prepositional/gerund guards)
  const pluralClauseRegex = new RegExp(
    `(^|[.;:]\\s+|,\\s+|\\b(?:that|because|since|although|though|while|whereas|when|if|and|but|or)\\s+)((?:(?:the|these|those|many|most|some|several|both|few|numerous|various|all|other|young|elderly|local|public|modern|new|physical|academic|social|team|urban|rural|private|online|digital|rising|school|high|low|two|three|four|five)\\s+){0,2}(?:people|children|men|women|[a-z]{3,}s))(\\s+(?:often|also|still|usually|always|frequently|rarely|never|already|generally|typically|significantly|consistently|directly|strongly)\\s+|\\s+)(${plural3sgAlt})\\b`,
    'gi'
  );

  updated = updated.replace(
    pluralClauseRegex,
    (fullMatch, anchor: string, subj: string, midSpace: string, verb: string, offset: number, fullStr: string) => {
      const subjWords = subj.trim().split(/\s+/);
      const headNoun = subjWords[subjWords.length - 1].toLowerCase();
      if (SINGULAR_S_ENDING_NOUNS.has(headNoun) || /(?:ss|us|is|ics|ness|less)$/i.test(headNoun)) {
        return fullMatch;
      }
      if (subjWords.length === 1 && /^(students|children|people|parents|teachers|workers|employees|citizens|companies|countries|nations|universities|schools|hospitals|cities|sports|activities|policies|families|adults|youngsters|teenagers|learners|researchers|experts|residents|consumers|users|drivers|patients|doctors|governments|authorities|individuals|governments)$/i.test(headNoun) === false && /^(does|has|is|was)$/i.test(subjWords[0])) {
        return fullMatch;
      }
      const beforeClause = fullStr.slice(Math.max(0, offset - 60), offset + anchor.length);
      const lastBoundarySlice = beforeClause.split(/[.;:!?]/).pop() || beforeClause;
      if (!/^(the|these|those|many|most|some|several|both|few|numerous|various|all)\s+/i.test(subj.trim()) && PRECEDING_PREP_OR_GERUND.test(beforeClause)) {
        return fullMatch;
      }
      if (anchor === ', ' || /^\s*(?:and|but|or)\s+$/i.test(anchor)) {
        const lastCommaPart = (lastBoundarySlice.split(',').pop() || '').trim();
        if (PREPOSITION_IN_SAME_CLAUSE_RE.test(lastCommaPart)) {
          return fullMatch;
        }
      }
      if (anchor.trim().length > 0 && /\b(?:a|an|this|that|every|each|one)\s+$/i.test(beforeClause.slice(0, -anchor.length))) {
        return fullMatch;
      }
      const gerundHeadMatch = beforeClause.match(/(?:^|[.;:]\s+|,\s*(?:and|but|so|or|yet)\s+|\b(?:because|since|although|though|while|whereas|if|when|once|that)\s+)([A-Za-z]{3,}ing)\s+(?:[A-Za-z'-]+\s+){0,6}$/i);
      if (gerundHeadMatch && !GERUND_CLAUSE_SKIP.test(gerundHeadMatch[1].toLowerCase()) && !ADJECTIVAL_PARTICIPLE_SET.has(gerundHeadMatch[1].toLowerCase())) {
        return fullMatch;
      }
      const base = PLURAL_SUBJECT_VERB_BASE_MAP[verb.toLowerCase()];
      if (!base) return fullMatch;
      const origPhrase = `${subj}${midSpace}${verb}`;
      const fixedPhrase = `${subj}${midSpace}${base}`;
      changes.push({
        original: origPhrase,
        corrected: fixedPhrase,
        oneLineReason: `Fixes plural subject-verb agreement ("${origPhrase}" -> "${fixedPhrase}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return `${anchor}${fixedPhrase}`;
    }
  );

  // 5. General singular subject + base/plural finite verb (e.g. "the government have", "this policy help", "technology make")
  const singularClauseRegex = new RegExp(
    `(^|[.;:]\\s+|,\\s+|\\b(?:that|because|since|although|though|while|whereas|when|if)\\s+)((?:(?:the|this|that|a|an|every|each)\\s+(?:[a-z-]+\\s+)?[a-z]{2,})|(?:society|technology|pollution|education|homework|exercise|healthcare|reading|writing|poverty|crime|unemployment|obesity|inflation|traffic|teamwork|cooperation|discipline|concentration|communication|transportation|urbanization|globalization|research|evidence|information|knowledge|funding|investment|money|time|water|energy|food|sleep|stress|health|sport|tourism|internet|advertising|public transport|online learning|remote work|climate change|fast food|screen time|mental health|physical health|junk food|air pollution|traffic congestion|it|he|she))(\\s+(?:often|also|still|usually|always|frequently|rarely|never|already|generally|typically|significantly|greatly|directly|strongly)\\s+|\\s+)(${singularBaseRelAlt})\\b`,
    'gi'
  );

  updated = updated.replace(
    singularClauseRegex,
    (fullMatch, anchor: string, subj: string, midSpace: string, verb: string, offset: number, fullStr: string) => {
      const subjWords = subj.trim().split(/\s+/);
      const headNoun = subjWords[subjWords.length - 1].toLowerCase();
      if (headNoun === 'people' || headNoun === 'children' || headNoun === 'men' || headNoun === 'women' || headNoun === 'data') {
        return fullMatch;
      }
      if (subjWords.length > 1 && headNoun.endsWith('s') && !SINGULAR_S_ENDING_NOUNS.has(headNoun) && !/(?:ss|us|is)$/i.test(headNoun)) {
        return fullMatch;
      }
      const before = fullStr.slice(Math.max(0, offset - 32), offset + anchor.length);
      if (PRECEDING_AUX_OR_MODAL.test(before)) {
        return fullMatch;
      }
      if (/\b(?:can|could|will|would|should|may|might|must|do|does|did)\s+(?:not\s+)?[^.!?]{0,18}$/i.test(before)) {
        return fullMatch;
      }
      if (/\b(?:and|or)\s*$/i.test(before.slice(0, -anchor.length))) {
        return fullMatch;
      }
      if (MANDATIVE_SUBJUNCTIVE_BEFORE_THAT_RE.test(fullStr.slice(Math.max(0, offset - 65), offset + anchor.length))) {
        return fullMatch;
      }
      if (anchor === ', ' || /^,\s+$/.test(anchor)) {
        const beforeAnchor = fullStr.slice(0, offset);
        const prevSeg = (beforeAnchor.split(/[.;:]/).pop() || '').trim();
        if (FINITE_VERB_CHECK.test(prevSeg) && !COMMA_SPLICE_SUBORD_OR_INTRO.test(prevSeg)) {
          return fullMatch;
        }
      }
      const verbLow = verb.toLowerCase();
      if (NOUN_AMBIGUOUS_BASE_VERBS.has(verbLow)) {
        const afterEnd = fullStr.slice(offset + fullMatch.length);
        const sameClauseRest = afterEnd.split(/[.;,!?]|\b(?:and|but|or|while|whereas|because|since|although)\b/i)[0] || '';
        if (LATER_CLAUSE_FINITE_VERB_RE.test(sameClauseRest)) {
          return fullMatch;
        }
      }
      const fixedVerb = SINGULAR_TO_3SG_VERB_MAP[verbLow];
      if (!fixedVerb) return fullMatch;
      const origPhrase = `${subj}${midSpace}${verb}`;
      const fixedPhrase = `${subj}${midSpace}${fixedVerb}`;
      changes.push({
        original: origPhrase,
        corrected: fixedPhrase,
        oneLineReason: `Fixes third-person singular subject-verb agreement ("${origPhrase}" -> "${fixedPhrase}").`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return `${anchor}${fixedPhrase}`;
    }
  );

  return updated;
}

const COMMA_SPLICE_SUBORD_OR_INTRO = /^(?:although|though|even though|because|since|while|whereas|if|unless|when|whenever|once|until|before|after|as|given that|despite|in spite of|to|in order to|overall|however|therefore|consequently|moreover|furthermore|additionally|also|in addition|similarly|likewise|in fact|indeed|to begin with|as a result|first|second|third|firstly|secondly|thirdly|finally|in conclusion|in summary|for example|for instance|in my view|in my opinion|on the one hand|on the other hand|in contrast|by contrast|meanwhile|today|nowadays|in the contemporary era|in \d{4}|between \d{4}|from \d{4}|during|according to|unlike|similar to|compared with|compared to|besides|unfortunately|fortunately|clearly|importantly|crucially|specifically|notably|having|being|facing|considering|assuming|following|playing|reading|using|learning|eating|working|watching|spending|studying)\b/i;
const COMMA_SPLICE_RIGHT_NON_CLAUSE = /^(?:and|but|or|nor|for|so|yet|because|although|though|even though|since|while|whereas|unless|until|when|whenever|where|if|whether|as|which|who|whom|whose|that|whereby|making|creating|leading|causing|resulting|including|such as|especially|particularly|notably|respectively|compared|compared with|for example|for instance|in addition|on the other hand|too|either|far higher|far lower|notably)\b/i;
const FINITE_VERB_CHECK = /\b(?:is|are|was|were|has|have|had|can|could|will|would|should|may|might|must|do|does|did|make|makes|made|cause|causes|caused|build|builds|built|improve|improves|improved|increase|increases|increased|reduce|reduces|reduced|decrease|decreases|decreased|rose|fell|climbed|dropped|show|shows|showed|need|needs|needed|feel|feels|felt|skip|skips|skipped|forget|forgets|forgot|remember|remembers|learn|learns|study|studies|read|reads|write|writes|watch|watches|eat|eats|drink|drinks|sleep|sleeps|wait|waits|try|tries|fail|fails|pass|passes|lack|lacks|miss|misses|lose|loses|find|finds|get|gets|want|wants|achieve|achieves|gain|gains|rely|relies|depend|depends|affect|affects|help|helps|teach|teaches|create|creates|provide|provides|offer|offers|take|takes|took|remain|remains|remained|stay|stays|work|works|play|plays|become|becomes|became|prefer|prefers|believe|believes|argue|argues|think|thinks|say|says|spend|spends|save|saves|invest|invests|suffer|suffers|face|faces|use|uses|produce|produces|generate|generates|expand|expanded|declined|accumulate|restrict|favour|favor|live|lives|drive|drives|harm|harms|damage|damages|boost|boosts|hurt|hurts|cost|costs|keep|keeps|encourage|encourages|allow|allows|prevent|prevents|support|supports|promote|promotes|require|requires|enjoy|enjoys|neglect|neglects|notice|notices|ignore|ignores|ignored)\b/i;
const RIGHT_CLAUSE_SUBJECT_START = /^(?:i|we|you|he|she|it|they|this|that|these|those|there|many|most|some|several|others|authorities|employers|governments|schools|parents|teachers|doctors|citizens|youngsters|consumers|people|students|children|workers|employees|companies|cities|countries|individuals|cars|technology|society|education|pollution|research|the\s+[a-z'-]+|a\s+[a-z'-]+|an\s+[a-z'-]+|[a-z]+\s+sports|[a-z]+\s+people)\s+(?:(?:also|often|still|usually|frequently|increasingly|rarely|never|already|always|almost)\s+)?(?:is|are|was|were|has|have|had|can|could|will|would|should|may|might|must|do|does|did|don't|doesn't|didn't|cannot|make|makes|made|cause|causes|build|builds|improve|improves|increase|increases|reduce|reduces|decrease|decreases|rose|fell|climbed|dropped|show|shows|need|needs|feel|feels|forget|forgets|forgot|remember|remembers|learn|learns|study|studies|read|reads|write|writes|watch|watches|eat|eats|drink|drinks|sleep|sleeps|wait|waits|try|tries|fail|fails|pass|passes|lack|lacks|miss|misses|lose|loses|find|finds|get|gets|want|wants|achieve|achieves|gain|gains|rely|relies|depend|depends|affect|affects|help|helps|teach|teaches|create|creates|provide|provides|offer|offers|take|takes|remain|remains|remained|stay|stays|work|works|play|plays|become|becomes|prefer|prefers|believe|believes|argue|argues|think|thinks|say|says|spend|spends|save|saves|invest|invests|suffer|suffers|face|faces|use|uses|produce|produces|generate|generates|accumulate|restrict|favour|favor|live|lives|drive|drives|harm|harms|damage|damages|boost|boosts|hurt|hurts|cost|costs|keep|keeps|encourage|encourages|allow|allows|prevent|prevents|support|supports|promote|promotes|require|requires|enjoy|enjoys|neglect|neglects|notice|notices|ignore|ignores|ignored)\b/i;

function applyPunctuationAndCapitalizationFixes(
  text: string,
  changes: WritingSentenceChange[],
  includeTerminalPunctuation: boolean
): string {
  let updated = text;

  // Standalone lowercase pronoun "i"
  updated = updated.replace(/(^|\s)i(?=\s|['’.,!?]|$)/g, (m, prefix: string) => {
    const fixed = `${prefix}I`;
    if (m !== fixed) {
      changes.push({
        original: 'i',
        corrected: 'I',
        oneLineReason: 'Capitalizes the first-person pronoun "I".',
        criterion: 'GRA',
        category: 'grammar'
      });
    }
    return fixed;
  });

  // Space before punctuation (e.g. "health ,") and collapse accidental repeated commas
  updated = updated.replace(/,(\s*,)+/g, ',');
  updated = updated.replace(/\s+([,;:.!?])(?=\s|$)/g, (m, punct: string) => {
    changes.push({
      original: m,
      corrected: punct,
      oneLineReason: `Removes extraneous space before "${punct}".`,
      criterion: 'GRA',
      category: 'grammar'
    });
    return punct;
  });

  // Missing space after comma or semicolon (outside numbers like 1,000)
  updated = updated.replace(/,([A-Za-z])/g, (m, ch: string) => {
    const fixed = `, ${ch}`;
    changes.push({
      original: m,
      corrected: fixed,
      oneLineReason: 'Inserts a space after the comma.',
      criterion: 'GRA',
      category: 'grammar'
    });
    return fixed;
  });

  // Comma splice before conjunctive adverbs between two full clauses (", however," or ", however " -> "; however,")
  updated = updated.replace(
    /((?:\S+\s+){3,}\S+),\s+(however|therefore|consequently|nevertheless)(?:,\s*|\s+)([A-Za-z])/gi,
    (full, left: string, adv: string, nextCh: string) => {
      if (!FINITE_VERB_CHECK.test(left)) {
        return full;
      }
      changes.push({
        original: `, ${adv}`,
        corrected: `; ${adv.toLowerCase()},`,
        oneLineReason: `Fixes comma splice before "${adv.toLowerCase()}" with a semicolon and comma.`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return `${left}; ${adv.toLowerCase()}, ${nextCh}`;
    }
  );

  // General comma splice: two independent clauses joined only by a comma (no conjunction)
  const commaParts = updated.split(', ');
  if (commaParts.length >= 2) {
    let rebuilt = commaParts[0];
    for (let i = 1; i < commaParts.length; i++) {
      const prevSeg = rebuilt.trim();
      const lastSubSeg = (prevSeg.split(/,\s+|;\s+/).pop() || prevSeg).trim();
      const currSeg = commaParts[i].trim();
      const prevWords = lastSubSeg.split(/\s+/).filter(Boolean).length;
      const isLeftClause =
        prevWords >= 3 &&
        !COMMA_SPLICE_SUBORD_OR_INTRO.test(lastSubSeg) &&
        FINITE_VERB_CHECK.test(lastSubSeg);
      const isRightClause =
        !COMMA_SPLICE_RIGHT_NON_CLAUSE.test(currSeg) &&
        RIGHT_CLAUSE_SUBJECT_START.test(currSeg);

      if (isLeftClause && isRightClause) {
        const snippetLeft = lastSubSeg.split(/\s+/).slice(-2).join(' ');
        const snippetRight = currSeg.split(/\s+/).slice(0, 2).join(' ');
        changes.push({
          original: `${snippetLeft}, ${snippetRight}`,
          corrected: `${snippetLeft}; ${snippetRight}`,
          oneLineReason: `Fixes comma splice joining two independent clauses ("${snippetLeft}, ${snippetRight}" -> semicolon).`,
          criterion: 'GRA',
          category: 'grammar'
        });
        rebuilt = `${prevSeg}; ${currSeg}`;
      } else {
        rebuilt = `${prevSeg}, ${currSeg}`;
      }
    }
    updated = rebuilt;
  }

  // Missing comma after sentence-initial transitional adverb
  updated = updated.replace(
    /^(However|Therefore|Consequently|Nevertheless|Overall|Meanwhile|Importantly|Crucially|In the contemporary era)\s+(?=[A-Za-z])/i,
    (m, adv: string) => {
      const fixedAdv = adv.charAt(0).toUpperCase() + adv.slice(1);
      changes.push({
        original: adv,
        corrected: `${fixedAdv},`,
        oneLineReason: `Adds comma after introductory adverbial "${fixedAdv}".`,
        criterion: 'GRA',
        category: 'grammar'
      });
      return `${fixedAdv}, `;
    }
  );

  updated = updated.replace(/\s+/g, ' ').trim();

  // Capitalize first character of sentence
  if (updated.length > 0 && /^[a-z]/.test(updated)) {
    const origFirst = updated.split(/\s+/)[0];
    updated = updated.charAt(0).toUpperCase() + updated.slice(1);
    const fixedFirst = updated.split(/\s+/)[0];
    changes.push({
      original: origFirst,
      corrected: fixedFirst,
      oneLineReason: 'Capitalizes the first word of the sentence.',
      criterion: 'GRA',
      category: 'grammar'
    });
  }

  // Missing terminal punctuation on multi-word sentences
  if (includeTerminalPunctuation && updated.split(/\s+/).filter(Boolean).length >= 2 && !/[.!?]$/.test(updated)) {
    updated = `${updated}.`;
    changes.push({
      original: '(missing period)',
      corrected: '.',
      oneLineReason: 'Adds missing terminal period at the end of the sentence.',
      criterion: 'GRA',
      category: 'grammar'
    });
  }

  return updated;
}

/**
 * Audits a single sentence across spelling, apostrophes/punctuation, grammar/agreement,
 * lexical register, and mechanical cohesion WITHOUT stopping after the first error.
 * Fixes ALL errors found in sequence and returns every change with its one-line reason.
 */
export function auditAndFixSentenceAllErrors(
  sentence: string,
  options?: SentenceAuditOptions
): SentenceAuditResult {
  const cleanOriginal = typeof sentence === 'string' ? sentence.replace(/\s+/g, ' ').trim() : '';
  if (!cleanOriginal) {
    return { correctedSentence: '', changes: [], matchedVocabUpgrades: [] };
  }

  const isTask1 = options?.taskType === 'task1' || options?.taskType === 1;
  const includeLexical = options?.includeLexical !== false;
  const includeMechanicalCohesion = options?.includeMechanicalCohesion === true;
  const includeTerminalPunctuation = options?.includeTerminalPunctuation !== false;
  const studentLower = (options?.studentSentenceForLexicalCheck || '').toLowerCase();

  let updated = cleanOriginal;
  const changes: WritingSentenceChange[] = [];
  const matchedVocabUpgrades: Array<{ original: string; upgraded: string; explanation: string }> = [];

  for (const rule of ERROR_RULES) {
    if (rule.tier === 'lexical') {
      if (!includeLexical) continue;
      if (options?.studentSentenceForLexicalCheck) {
        const testSrc = new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', ''));
        if (!testSrc.test(studentLower)) continue;
      }
    }
    if (rule.tier === 'cohesion') {
      // Contradictory linkers and memorized clichés always trigger; repetitive linkers require includeMechanicalCohesion
      const alwaysTriggerCohesion =
        rule.id === 'coh_contradict' ||
        rule.id.startsWith('task_cliche_') ||
        rule.id === 'coh_nutshell' ||
        rule.id === 'coh_long_story';
      if (!alwaysTriggerCohesion && !includeMechanicalCohesion) continue;
      if (options?.studentSentenceForLexicalCheck && !alwaysTriggerCohesion) {
        const testSrc = new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', ''));
        if (!testSrc.test(studentLower)) continue;
      }
    }

    const flags = rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`;
    const regex = new RegExp(rule.pattern.source, flags);
    let ruleAppliedOnThisSentence = false;

    updated = updated.replace(regex, (...args: any[]) => {
      const matched = args[0] as string;
      let replacement: string;
      if (typeof rule.replace === 'function') {
        replacement = rule.replace(matched, ...args.slice(1));
      } else {
        const captures = args.slice(1, Math.max(1, args.length - 2));
        replacement = rule.replace.replace(/\$(\d+)/g, (_m, idxStr: string) => {
          const cap = captures[Number(idxStr) - 1];
          return typeof cap === 'string' ? cap : '';
        });
      }

      if (replacement !== matched) {
        ruleAppliedOnThisSentence = true;
        const criterion: WritingCriterionCode =
          rule.criterion === 'TR' && isTask1 ? 'TA' : rule.criterion;
        const reasonStr =
          typeof rule.reason === 'function' ? rule.reason(matched.trim(), replacement.trim()) : rule.reason;
        changes.push({
          original: matched.trim(),
          corrected: replacement.trim(),
          oneLineReason: toOneLineReason(reasonStr),
          criterion,
          category: rule.category
        });
        if (rule.vocabUpgrade) {
          matchedVocabUpgrades.push(rule.vocabUpgrade);
        }
      }
      return replacement;
    });

    if (ruleAppliedOnThisSentence) {
      updated = updated.replace(/\s+/g, ' ').trim();
    }
  }

  updated = applyContextualHomophoneFixes(updated, changes);
  updated = applyContextualSubjectVerbFixes(updated, changes);
  updated = applyPunctuationAndCapitalizationFixes(updated, changes, includeTerminalPunctuation);

  return {
    correctedSentence: updated,
    changes,
    matchedVocabUpgrades
  };
}

/**
 * Safety repair pass run on any AI-generated or merged correctedSentence so it
 * NEVER retains an obvious grammar, spelling, apostrophe, punctuation, or
 * untouched original word-choice error.
 */
export function repairCorrectedSentence(params: {
  candidateCorrected: string;
  studentSentence?: string;
  taskType?: 'task1' | 'task2' | 1 | 2;
}): { repairedSentence: string; additionalChanges: WritingSentenceChange[] } {
  const cleanCandidate = typeof params.candidateCorrected === 'string'
    ? params.candidateCorrected.replace(/\s+/g, ' ').trim()
    : '';
  if (!cleanCandidate) {
    return { repairedSentence: '', additionalChanges: [] };
  }

  const audit = auditAndFixSentenceAllErrors(cleanCandidate, {
    taskType: params.taskType,
    includeLexical: Boolean(params.studentSentence),
    includeMechanicalCohesion: false,
    includeTerminalPunctuation: true,
    studentSentenceForLexicalCheck: params.studentSentence
  });

  return {
    repairedSentence: audit.correctedSentence || cleanCandidate,
    additionalChanges: audit.changes
  };
}

function deduplicateChanges(changes: WritingSentenceChange[]): WritingSentenceChange[] {
  const dedup = new Map<string, WritingSentenceChange>();
  for (const ch of changes) {
    if (!ch || !ch.original?.trim() || !ch.corrected?.trim()) continue;
    const origNorm = normalizeComparisonText(ch.original);
    const corrNorm = normalizeComparisonText(ch.corrected);
    if (!origNorm || origNorm === corrNorm) continue;
    if (!dedup.has(origNorm)) {
      dedup.set(origNorm, {
        original: ch.original.trim(),
        corrected: ch.corrected.trim(),
        oneLineReason: toOneLineReason(ch.oneLineReason),
        criterion: ch.criterion || 'GRA',
        category: ch.category || 'grammar'
      });
    }
  }
  return Array.from(dedup.values());
}

function isSameEssaySentence(a: string, b: string): boolean {
  const na = stripTrailingPunctuationForCompare(a);
  const nb = stripTrailingPunctuationForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  // Require substantial shared phrase (>= 35 chars and >= 6 words) to merge partial/clipped verbatim sentences
  if (shorter.length >= 35 && shorter.split(/\s+/).length >= 6 && longer.includes(shorter)) {
    return true;
  }
  return false;
}

export function normalizeLineByLineCorrections(params: {
  lineByLineCorrections?: any[];
  annotations?: any[];
  sentenceUpgrades?: any[];
  grammaticalErrors?: any[];
  vocabUpgrades?: any[];
  essayText?: string;
  taskType?: 'task1' | 'task2' | 1 | 2;
}): WritingLineCorrection[] {
  const sentences = splitEssayIntoSentences(params.essayText);
  const fullEssayLower = (params.essayText || '').toLowerCase();
  const mechLinkerCount =
    (fullEssayLower.match(/\bfurthermore\b/g) || []).length +
    (fullEssayLower.match(/\bmoreover\b/g) || []).length;
  const includeMechanicalCohesion = mechLinkerCount >= 2;

  interface MergedEntry {
    id: string;
    studentSentence: string;
    correctedSentence: string;
    primaryReason?: string;
    hasAiRewrite: boolean;
    criterion: WritingCriterionCode;
    category: WritingCorrectionCategory;
    changes: WritingSentenceChange[];
    essayIndex: number;
  }

  const entries: MergedEntry[] = [];

  const findEssayPosition = (student: string): { matchedSentence: string; essayIndex: number } => {
    for (let idx = 0; idx < sentences.length; idx++) {
      if (isSameEssaySentence(student, sentences[idx])) {
        return { matchedSentence: sentences[idx], essayIndex: idx };
      }
    }
    return { matchedSentence: student, essayIndex: Number.MAX_SAFE_INTEGER };
  };

  const upsertEntry = (candidate: {
    id?: string;
    studentSentence?: string;
    correctedSentence?: string;
    oneLineReason?: string;
    fallbackReason?: string;
    rawCategory?: string;
    rawCriterion?: string;
    incomingChanges?: any[];
    isFragmentSource?: boolean;
    fragmentOriginal?: string;
    fragmentCorrected?: string;
    fromDeterministicSweep?: boolean;
  }) => {
    const rawStudent = typeof candidate.studentSentence === 'string'
      ? candidate.studentSentence.replace(/\s+/g, ' ').trim()
      : '';
    const rawCorrected = typeof candidate.correctedSentence === 'string'
      ? candidate.correctedSentence.replace(/\s+/g, ' ').trim()
      : '';
    if (!rawStudent || !rawCorrected) return;
    if (rawStudent === rawCorrected) return;

    const mapped = mapCategoryAndCriterion({
      rawCategory: candidate.rawCategory,
      rawCriterion: candidate.rawCriterion,
      taskType: params.taskType
    });

    const parsedIncomingChanges: WritingSentenceChange[] = Array.isArray(candidate.incomingChanges)
      ? candidate.incomingChanges
          .filter((c: any) => c && typeof c.original === 'string' && typeof c.corrected === 'string' && c.original.trim() && c.corrected.trim())
          .map((c: any) => {
            const cMap = mapCategoryAndCriterion({
              rawCategory: c.category || candidate.rawCategory,
              rawCriterion: c.criterion || candidate.rawCriterion,
              taskType: params.taskType
            });
            return {
              original: c.original.trim(),
              corrected: c.corrected.trim(),
              oneLineReason: toOneLineReason(c.oneLineReason || c.reason || c.explanation),
              criterion: cMap.criterion,
              category: cMap.category
            };
          })
      : [];

    if (candidate.isFragmentSource && candidate.fragmentOriginal && candidate.fragmentCorrected) {
      parsedIncomingChanges.push({
        original: candidate.fragmentOriginal.trim(),
        corrected: candidate.fragmentCorrected.trim(),
        oneLineReason: toOneLineReason(candidate.oneLineReason, candidate.fallbackReason),
        criterion: mapped.criterion,
        category: mapped.category
      });
    }

    const pos = findEssayPosition(rawStudent);
    const existing = entries.find((e) => isSameEssaySentence(e.studentSentence, rawStudent));

    if (existing) {
      // Merge changes & apply any missed fixes on top of existing correctedSentence
      if (parsedIncomingChanges.length > 0) {
        existing.changes.push(...parsedIncomingChanges);
      }
      if (!existing.primaryReason && candidate.oneLineReason) {
        existing.primaryReason = candidate.oneLineReason;
      }

      if (candidate.isFragmentSource && candidate.fragmentOriginal && candidate.fragmentCorrected) {
        // Apply fragment replacement onto existing.correctedSentence if that flaw phrase is still there
        const fragOrig = candidate.fragmentOriginal.trim();
        const fragCorr = candidate.fragmentCorrected.trim();
        if (existing.correctedSentence.toLowerCase().includes(fragOrig.toLowerCase())) {
          const escaped = fragOrig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          existing.correctedSentence = existing.correctedSentence.replace(new RegExp(escaped, 'i'), fragCorr);
        }
      } else if (!candidate.fromDeterministicSweep && !existing.hasAiRewrite && parsedIncomingChanges.length > 0) {
        existing.correctedSentence = rawCorrected;
        existing.hasAiRewrite = true;
      }

      // Run repair pass to ensure existing.correctedSentence never retains original errors
      const repaired = repairCorrectedSentence({
        candidateCorrected: existing.correctedSentence,
        studentSentence: existing.studentSentence,
        taskType: params.taskType
      });
      existing.correctedSentence = repaired.repairedSentence;
      if (repaired.additionalChanges.length > 0) {
        existing.changes.push(...repaired.additionalChanges);
      }
      return;
    }

    // New entry: audit full studentSentence + repair candidate correctedSentence so ZERO errors survive
    const studentBaselineAudit = auditAndFixSentenceAllErrors(pos.matchedSentence, {
      taskType: params.taskType,
      includeLexical: true,
      includeMechanicalCohesion,
      includeTerminalPunctuation: true
    });

    const repaired = repairCorrectedSentence({
      candidateCorrected: rawCorrected,
      studentSentence: rawStudent,
      taskType: params.taskType
    });

    // Collect every change affecting this sentence
    const combinedChanges = [...parsedIncomingChanges];

    // Add baseline errors from studentSentence that are NOT false-duplicated in combinedChanges,
    // and ensure repaired.repairedSentence also reflects any baseline fix if AI left an error behind
    const finalChanges = deduplicateChanges([
      ...combinedChanges,
      ...repaired.additionalChanges,
      ...(combinedChanges.length === 0 ? studentBaselineAudit.changes : [])
    ]);

    entries.push({
      id: candidate.id || `lbl_${entries.length + 1}`,
      studentSentence: rawStudent,
      correctedSentence: repaired.repairedSentence,
      primaryReason: candidate.oneLineReason || candidate.fallbackReason,
      hasAiRewrite: !candidate.fromDeterministicSweep,
      criterion: mapped.criterion,
      category: mapped.category,
      changes: finalChanges,
      essayIndex: pos.essayIndex
    });
  };

  if (Array.isArray(params.lineByLineCorrections)) {
    params.lineByLineCorrections.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      upsertEntry({
        id: typeof item.id === 'string' ? item.id : `lbl_ai_${idx + 1}`,
        studentSentence: item.studentSentence || item.originalSentence || item.sentence || item.observed,
        correctedSentence: item.correctedSentence || item.corrected || item.suggestedCorrection || item.band85Rewrite,
        oneLineReason: item.oneLineReason || item.reason || item.explanation || item.rationaleEn,
        fallbackReason: item.identifiedIssue || item.errorTitle,
        rawCategory: item.category,
        rawCriterion: item.criterion,
        incomingChanges: item.changes
      });
    });
  }

  if (Array.isArray(params.annotations)) {
    params.annotations.forEach((ann, idx) => {
      if (!ann || typeof ann !== 'object' || ann.category === 'clean') return;
      upsertEntry({
        id: `lbl_ann_${idx + 1}`,
        studentSentence: ann.sentence,
        correctedSentence: ann.suggestedCorrection,
        oneLineReason: ann.rationaleEn || ann.identifiedIssue,
        fallbackReason: ann.errorTitle ? `${ann.errorTitle} limits clarity and accuracy.` : undefined,
        rawCategory: ann.category
      });
    });
  }

  if (Array.isArray(params.sentenceUpgrades)) {
    params.sentenceUpgrades.forEach((upg, idx) => {
      if (!upg || typeof upg !== 'object') return;
      upsertEntry({
        id: `lbl_upg_${idx + 1}`,
        studentSentence: upg.originalSentence,
        correctedSentence: upg.band85Rewrite,
        oneLineReason: upg.explanation,
        fallbackReason: upg.flawTag ? `${upg.flawTag} reduces band precision.` : undefined,
        rawCategory: upg.flawTag
      });
    });
  }

  if (Array.isArray(params.grammaticalErrors)) {
    params.grammaticalErrors.forEach((err, idx) => {
      if (!err || typeof err !== 'object') return;
      const observed = typeof err.observed === 'string' ? err.observed.trim() : '';
      const corrected = typeof err.corrected === 'string' ? err.corrected.trim() : '';
      if (!observed || !corrected) return;

      const enclosing = findEnclosingSentence(observed, sentences);
      const studentSentence = enclosing || observed;
      const correctedSentence = enclosing
        ? enclosing.replace(observed, corrected)
        : corrected;

      upsertEntry({
        id: `lbl_gra_${idx + 1}`,
        studentSentence,
        correctedSentence,
        oneLineReason: err.explanation,
        fallbackReason: err.ruleCategory ? `Fixes ${err.ruleCategory.toLowerCase()} error.` : undefined,
        rawCategory: err.ruleCategory || 'grammar',
        rawCriterion: 'GRA',
        isFragmentSource: true,
        fragmentOriginal: observed,
        fragmentCorrected: corrected
      });
    });
  }

  if (Array.isArray(params.vocabUpgrades)) {
    params.vocabUpgrades.forEach((vu, idx) => {
      if (!vu || typeof vu !== 'object') return;
      const orig = typeof vu.original === 'string' ? vu.original.trim() : '';
      const upg = typeof vu.upgraded === 'string' ? vu.upgraded.trim() : '';
      if (!orig || !upg) return;

      const enclosing = findEnclosingSentence(orig, sentences);
      if (!enclosing && sentences.length > 0) {
        return;
      }

      upsertEntry({
        id: `lbl_lex_${idx + 1}`,
        studentSentence: enclosing || orig,
        correctedSentence: enclosing ? enclosing.replace(orig, upg) : upg,
        oneLineReason: vu.explanation,
        fallbackReason: 'Upgrades informal or imprecise phrasing to natural academic register.',
        rawCategory: 'lexical',
        rawCriterion: 'LR',
        isFragmentSource: true,
        fragmentOriginal: orig,
        fragmentCorrected: upg
      });
    });
  }

  // Deterministic full-essay sweep: inspect EVERY sentence in essayText so no error sentence is missed
  sentences.forEach((sentence, idx) => {
    if (sentence.split(/\s+/).filter(Boolean).length < 2) return;
    const audit = auditAndFixSentenceAllErrors(sentence, {
      taskType: params.taskType,
      includeLexical: true,
      includeMechanicalCohesion,
      includeTerminalPunctuation: true
    });
    if (audit.changes.length === 0) return;
    if (audit.correctedSentence === sentence.replace(/\s+/g, ' ').trim()) return;

    const alreadyCovered = entries.some((e) => isSameEssaySentence(e.studentSentence, sentence));
    if (alreadyCovered) {
      // Ensure any deterministic errors still lingering in the existing correctedSentence are repaired
      const existing = entries.find((e) => isSameEssaySentence(e.studentSentence, sentence));
      if (existing) {
        const repaired = repairCorrectedSentence({
          candidateCorrected: existing.correctedSentence,
          studentSentence: sentence,
          taskType: params.taskType
        });
        existing.correctedSentence = repaired.repairedSentence;
        if (repaired.additionalChanges.length > 0) {
          existing.changes = deduplicateChanges([...existing.changes, ...repaired.additionalChanges]);
        }
      }
      return;
    }

    const primaryChange = audit.changes[0];
    const synthesizedReason =
      audit.changes.length === 1
        ? primaryChange.oneLineReason
        : `Fixes ${audit.changes.length} issues (${audit.changes.map((c) => `"${c.original}" -> "${c.corrected}"`).join('; ')}).`;

    upsertEntry({
      id: `lbl_det_${idx + 1}`,
      studentSentence: sentence,
      correctedSentence: audit.correctedSentence,
      oneLineReason: synthesizedReason,
      rawCategory: primaryChange.category,
      rawCriterion: primaryChange.criterion,
      incomingChanges: audit.changes,
      fromDeterministicSweep: true
    });
  });

  // Post-generation re-scan: walk every sentence again and confirm NO error sentence is missing
  // and every existing entry's correctedSentence has zero leftover errors.
  sentences.forEach((sentence, idx) => {
    if (sentence.split(/\s+/).filter(Boolean).length < 2) return;
    const cleanOrig = sentence.replace(/\s+/g, ' ').trim();
    const audit = auditAndFixSentenceAllErrors(cleanOrig, {
      taskType: params.taskType,
      includeLexical: true,
      includeMechanicalCohesion,
      includeTerminalPunctuation: true
    });
    const hasDeterministicErrors = audit.changes.length > 0 && audit.correctedSentence !== cleanOrig;
    const existing = entries.find((e) => isSameEssaySentence(e.studentSentence, cleanOrig));

    if (!existing && hasDeterministicErrors) {
      const primaryChange = audit.changes[0];
      upsertEntry({
        id: `lbl_rescan_${idx + 1}`,
        studentSentence: cleanOrig,
        correctedSentence: audit.correctedSentence,
        oneLineReason:
          audit.changes.length === 1
            ? primaryChange.oneLineReason
            : `Fixes ${audit.changes.length} issues (${audit.changes.map((c) => `"${c.original}" -> "${c.corrected}"`).join('; ')}).`,
        rawCategory: primaryChange.category,
        rawCriterion: primaryChange.criterion,
        incomingChanges: audit.changes,
        fromDeterministicSweep: true
      });
    } else if (existing) {
      const recheck = repairCorrectedSentence({
        candidateCorrected: existing.correctedSentence,
        studentSentence: cleanOrig,
        taskType: params.taskType
      });
      existing.correctedSentence = recheck.repairedSentence;
      if (recheck.additionalChanges.length > 0) {
        existing.changes = deduplicateChanges([...existing.changes, ...recheck.additionalChanges]);
      }
    }
  });

  // Remove any accidental no-op entries so heading count strictly equals the number of error sentences found
  const finalEntries = entries
    .filter((entry) => entry.studentSentence.trim() !== entry.correctedSentence.trim())
    .sort((a, b) => a.essayIndex - b.essayIndex);

  return finalEntries.map((entry, idx) => {
    const cleanChanges = deduplicateChanges(entry.changes);
    // Final pass: if multiple changes were merged (e.g. AI gave reason for 1 error, deterministic repair fixed 2 more),
    // make sure oneLineReason isn't misleadingly silent about repaired errors
    let finalReason = toOneLineReason(entry.primaryReason);
    if (cleanChanges.length > 1) {
      const missedInPrimary = cleanChanges.filter(
        (ch) => !finalReason.toLowerCase().includes(ch.corrected.toLowerCase())
      );
      if (!entry.primaryReason || missedInPrimary.length >= 2) {
        finalReason = toOneLineReason(
          `Fixes ${cleanChanges.length} issues: ${cleanChanges.map((c) => `"${c.original}" -> "${c.corrected}"`).join('; ')}.`
        );
      }
    } else if (!entry.primaryReason && cleanChanges.length === 1) {
      finalReason = cleanChanges[0].oneLineReason;
    }

    return {
      id: entry.id || `lbl_${idx + 1}`,
      studentSentence: entry.studentSentence,
      correctedSentence: entry.correctedSentence,
      oneLineReason: finalReason,
      criterion: entry.criterion,
      category: entry.category,
      ...(cleanChanges.length > 0 ? { changes: cleanChanges } : {})
    };
  });
}
