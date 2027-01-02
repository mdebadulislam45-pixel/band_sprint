/**
 * Pure practice helpers for the Sentence Structures lab.
 * Deterministic (seeded by pattern id / sentence) so a question never
 * reshuffles under the learner mid-answer, and unit-testable without
 * React. Scoring is honest: punctuation/typing drills only pass on an
 * exact match (capital, commas, apostrophes, full stop included);
 * partial feedback names what is wrong instead of rounding up.
 */
import type {
  SentenceCategory,
  SentenceCefr,
  SentenceSkill,
  SentenceStructurePattern
} from '../data/sentenceStructureBank';

export const SENTENCE_SKILLS: SentenceSkill[] = ['Writing', 'Speaking', 'Reading', 'Listening'];
export const SENTENCE_CEFR_LEVELS: SentenceCefr[] = ['B1', 'B2', 'C1', 'C2'];
export const SENTENCE_CATEGORY_LABELS: Record<SentenceCategory, string> = {
  complex: 'Complex sentences',
  'compound-complex': 'Compound-complex',
  'relative-clause': 'Relative clauses',
  conditional: 'Conditionals',
  passive: 'Passive voice',
  nominalisation: 'Nominalisation',
  cleft: 'Cleft sentences',
  inversion: 'Inversion',
  'participle-clause': 'Participle clauses',
  linking: 'Linking & cohesion',
  'task1-trend': 'Task 1 trends',
  'task1-comparison': 'Task 1 comparison',
  'task2-opinion': 'Task 2 opinion',
  'task2-cause-solution': 'Task 2 cause & solution',
  'speaking-natural': 'Natural speaking',
  'punctuation-capital': 'Punctuation & capitals'
};
export const SENTENCE_CATEGORY_LIST = Object.keys(SENTENCE_CATEGORY_LABELS) as SentenceCategory[];

export interface SentenceStructureFilter {
  query?: string;
  skill?: SentenceSkill | 'All';
  category?: SentenceCategory | 'All';
  cefr?: SentenceCefr | 'All';
}

/** Search matches name, formula and Bangla explanation (plus when-to-use). */
export function filterSentenceStructures(
  pool: readonly SentenceStructurePattern[],
  filter: SentenceStructureFilter
): SentenceStructurePattern[] {
  const q = (filter.query ?? '').trim().toLowerCase();
  return pool.filter((pattern) => {
    if (filter.skill && filter.skill !== 'All' && !pattern.skills.includes(filter.skill)) return false;
    if (filter.category && filter.category !== 'All' && pattern.category !== filter.category) return false;
    if (filter.cefr && filter.cefr !== 'All' && pattern.cefr !== filter.cefr) return false;
    if (!q) return true;
    return (
      pattern.name.toLowerCase().includes(q) ||
      pattern.formula.toLowerCase().includes(q) ||
      pattern.bangla.toLowerCase().includes(q) ||
      pattern.whenToUse.toLowerCase().includes(q)
    );
  });
}

function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic shuffle; never returns the original order for 3+ items. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  let state = hashSeed(seed) || 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.length >= 3 && out.every((item, i) => item === items[i])) {
    [out[0], out[1]] = [out[1], out[0]];
  }
  return out;
}

/**
 * Split an example into orderable chunks: clause boundaries first
 * (comma/semicolon/colon stay attached to their chunk), long clauses
 * split into ~3-word groups so the drill stays tappable on a phone.
 */
export function chunkSentence(sentence: string): string[] {
  const clean = sentence.trim().replace(/\s+/g, ' ');
  if (!clean) return [];
  const clauses = clean.split(/(?<=[,;:])\s+/).filter(Boolean);
  const chunks: string[] = [];
  for (const clause of clauses) {
    const words = clause.split(' ');
    if (words.length <= 5) {
      chunks.push(clause);
      continue;
    }
    const groupSize = words.length > 12 ? 4 : 3;
    for (let i = 0; i < words.length; i += groupSize) {
      chunks.push(words.slice(i, i + groupSize).join(' '));
    }
  }
  // A trailing 1-word chunk (often just the full stop's word) merges back.
  if (chunks.length > 1 && chunks[chunks.length - 1].split(' ').length === 1) {
    const last = chunks.pop() as string;
    chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${last}`;
  }
  return chunks;
}

export interface BuildSentenceQuestion {
  chunks: string[];
  shuffled: string[];
  answer: string;
}

export function buildSentenceQuestion(pattern: SentenceStructurePattern, exampleIndex = 0): BuildSentenceQuestion {
  const answer = pattern.examples[exampleIndex % pattern.examples.length];
  const chunks = chunkSentence(answer);
  return { chunks, shuffled: seededShuffle(chunks, `${pattern.id}|build|${exampleIndex}`), answer };
}

/** Joining picked chunks back; correct only in the exact original order. */
export function isBuildOrderCorrect(picked: readonly string[], chunks: readonly string[]): boolean {
  return picked.length === chunks.length && picked.every((chunk, i) => chunk === chunks[i]);
}

const LINKERS = [
  'in contrast', 'on the other hand', 'as a result', 'for example', 'for instance',
  'in addition', 'in fact', 'even though', 'as long as', 'provided that',
  'although', 'however', 'because', 'whereas', 'while', 'despite', 'therefore',
  'moreover', 'consequently', 'nevertheless', 'furthermore', 'meanwhile',
  'which', 'that', 'who', 'whom', 'whose', 'where', 'when', 'if', 'unless',
  'since', 'until', 'before', 'after', 'but', 'and', 'so', 'yet'
];
const VERB_FORMS = [
  'is', 'are', 'was', 'were', 'has', 'have', 'had', 'been', 'being', 'be',
  'can', 'could', 'will', 'would', 'should', 'may', 'might', 'must'
];

export interface FillStructureQuestion {
  prompt: string;
  answer: string;
  options: string[];
  kind: 'linker' | 'verb-form' | 'word';
}

/**
 * Blank the first linker (preferred) or verb form in the example and
 * offer same-class distractors, so the choice tests the structure,
 * not vocabulary guessing.
 */
export function buildFillStructureQuestion(
  pattern: SentenceStructurePattern,
  exampleIndex = 0
): FillStructureQuestion {
  const example = pattern.examples[exampleIndex % pattern.examples.length];
  const find = (candidates: string[]) => {
    for (const candidate of candidates) {
      const re = new RegExp(`\\b(${candidate.replace(/ /g, '\\s+')})\\b`, 'i');
      const match = re.exec(example);
      // Skip a sentence-initial "The/It"-style trivial blank: a linker at
      // position 0 is fine (it IS the structure), keep it.
      if (match) return { answer: match[1], index: match.index };
    }
    return null;
  };
  const linker = find(LINKERS);
  const verb = linker ? null : find(VERB_FORMS);
  const hit = linker ?? verb;
  const kind: FillStructureQuestion['kind'] = linker ? 'linker' : verb ? 'verb-form' : 'word';

  let answer: string;
  let prompt: string;
  if (hit) {
    answer = hit.answer;
    prompt = `${example.slice(0, hit.index)}_____${example.slice(hit.index + hit.answer.length)}`;
  } else {
    const words = example.split(' ');
    const idx = Math.min(2, words.length - 1);
    answer = words[idx].replace(/[^A-Za-z'-]/g, '');
    words[idx] = words[idx].replace(answer, '_____');
    prompt = words.join(' ');
  }

  const classPool = kind === 'linker' ? LINKERS : kind === 'verb-form' ? VERB_FORMS : LINKERS;
  const answerLower = answer.toLowerCase();
  const distractors = seededShuffle(
    classPool.filter((c) => c !== answerLower && c.split(' ').length === answerLower.split(' ').length),
    `${pattern.id}|fill|${exampleIndex}`
  ).slice(0, 3);
  const options = seededShuffle([answer, ...distractors], `${pattern.id}|fill-opts|${exampleIndex}`);
  return { prompt, answer, options, kind };
}

export interface ChooseStructureQuestion {
  promptExample: string;
  answerId: string;
  options: Array<{ id: string; name: string }>;
}

/** "Which structure is this example?" — distractors from other patterns. */
export function buildChooseStructureQuestion(
  pattern: SentenceStructurePattern,
  pool: readonly SentenceStructurePattern[],
  exampleIndex = 0
): ChooseStructureQuestion {
  const others = pool.filter((p) => p.id !== pattern.id && p.name !== pattern.name);
  const distractors = seededShuffle(others, `${pattern.id}|choose|${exampleIndex}`).slice(0, 3);
  const options = seededShuffle(
    [{ id: pattern.id, name: pattern.name }, ...distractors.map((p) => ({ id: p.id, name: p.name }))],
    `${pattern.id}|choose-opts|${exampleIndex}`
  );
  return {
    promptExample: pattern.examples[exampleIndex % pattern.examples.length],
    answerId: pattern.id,
    options
  };
}

/**
 * The broken version for the punctuation drill: sentence-initial capital
 * removed, commas/semicolons/apostrophes stripped, terminal full stop
 * removed. The learner must restore Shift+capital, commas, apostrophes
 * and the final full stop — exactly the laptop-writing slips targeted.
 */
export function breakPunctuation(sentence: string): string {
  const clean = sentence.trim().replace(/\s+/g, ' ');
  return clean
    .replace(/[.!?]+$/, '')
    .replace(/[,;]/g, '')
    .replace(/['’]/g, '')
    .replace(/^([A-Z])/, (m) => m.toLowerCase());
}

const collapse = (value: string) => value.trim().replace(/\s+/g, ' ');
const wordsOf = (value: string) => collapse(value).replace(/[.!?,;:'’"]/g, '').toLowerCase().split(' ').filter(Boolean);
const commaPositions = (value: string) => {
  const positions: number[] = [];
  collapse(value).split(' ').forEach((word, i) => {
    if (word.includes(',')) positions.push(i);
  });
  return positions;
};
const apostropheWords = (value: string) =>
  collapse(value).split(' ').filter((w) => /['’]/.test(w)).map((w) => w.toLowerCase().replace(/[^a-z'’]/g, ''));

export interface PunctuationScore {
  correct: boolean;
  /** 0-100 across the checked parts; 100 only when exact. */
  score: number;
  feedback: string[];
  checks: {
    wordsMatch: boolean;
    startsCapital: boolean;
    endsFullStop: boolean;
    commasMatch: boolean;
    apostrophesMatch: boolean;
  };
}

/**
 * Score a typed correction against the target sentence. Exact
 * (modulo repeated spaces and curly/straight apostrophes) is the only
 * pass; feedback names each missing piece.
 */
export function scorePunctuationFix(input: string, target: string): PunctuationScore {
  const typed = collapse(input).replace(/’/g, "'");
  const wanted = collapse(target).replace(/’/g, "'");
  const feedback: string[] = [];

  const wordsMatch = wordsOf(typed).join(' ') === wordsOf(wanted).join(' ');
  if (!wordsMatch) feedback.push('The words are different — copy the sentence exactly, then fix only punctuation and capitals.');

  const startsCapital = /^[A-Z]/.test(typed);
  if (!startsCapital) feedback.push('Start with a capital letter: hold Shift for the first letter.');

  const terminal = wanted.match(/[.!?]$/)?.[0] ?? '.';
  const endsFullStop = typed.endsWith(terminal);
  if (!endsFullStop) {
    feedback.push(terminal === '.' ? 'End the sentence with a full stop ( . ).' : `End the sentence with “${terminal}”.`);
  }

  const wantedCommas = commaPositions(wanted);
  const typedCommas = commaPositions(typed);
  const commasMatch = wantedCommas.join(',') === typedCommas.join(',');
  if (!commasMatch) {
    feedback.push(
      wantedCommas.length === 0
        ? 'This sentence needs no comma — remove the extra comma.'
        : `Comma check: the correct sentence has ${wantedCommas.length} comma${wantedCommas.length === 1 ? '' : 's'}; you typed ${typedCommas.length}.`
    );
  }

  const wantedApos = apostropheWords(wanted);
  const typedApos = apostropheWords(typed);
  const apostrophesMatch = wantedApos.join('|') === typedApos.join('|');
  if (!apostrophesMatch && wantedApos.length > 0) {
    feedback.push(`Apostrophe check: write ${wantedApos.join(', ')} with an apostrophe ( ' ).`);
  } else if (!apostrophesMatch) {
    feedback.push('This sentence needs no apostrophe — remove the extra one.');
  }

  const checks = { wordsMatch, startsCapital, endsFullStop, commasMatch, apostrophesMatch };
  const correct = typed === wanted;
  const passed = Object.values(checks).filter(Boolean).length;
  return {
    correct,
    score: correct ? 100 : Math.round((passed / 5) * 100),
    feedback: correct ? ['Exact — capital, punctuation and full stop all correct.'] : feedback,
    checks
  };
}

export interface TypingScore extends PunctuationScore {
  /** Character-level similarity 0-100 (exact = 100). */
  accuracy: number;
  firstDifference: number;
}

/** Typing drill: type the example exactly, punctuation and capitals included. */
export function scoreTypingDrill(input: string, target: string): TypingScore {
  const base = scorePunctuationFix(input, target);
  const typed = collapse(input).replace(/’/g, "'");
  const wanted = collapse(target).replace(/’/g, "'");
  let firstDifference = -1;
  const limit = Math.max(typed.length, wanted.length);
  for (let i = 0; i < limit; i++) {
    if (typed[i] !== wanted[i]) {
      firstDifference = i;
      break;
    }
  }
  // Levenshtein distance for an honest accuracy figure.
  const dp: number[] = Array.from({ length: wanted.length + 1 }, (_, i) => i);
  for (let i = 1; i <= typed.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= wanted.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (typed[i - 1] === wanted[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  const distance = dp[wanted.length];
  const accuracy = wanted.length === 0 ? 0 : Math.max(0, Math.round((1 - distance / Math.max(wanted.length, typed.length)) * 100));
  const feedback = [...base.feedback];
  if (!base.correct && firstDifference >= 0) {
    const expected = wanted.slice(firstDifference, firstDifference + 12);
    feedback.push(`First difference at character ${firstDifference + 1}: the sentence has “${expected}…” there.`);
  }
  return { ...base, feedback, accuracy: base.correct ? 100 : accuracy, firstDifference };
}
