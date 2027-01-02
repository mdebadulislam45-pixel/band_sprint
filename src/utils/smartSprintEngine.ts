import {
  DAILY_MASTERY_EXAM_QUESTIONS,
  DAILY_SPEAKING_CONFIDENCE_CARDS,
  DAILY_SPRINT_GRAMMAR_RULES,
  DAILY_SPRINT_IDIOMS,
  DAILY_SPRINT_PHRASES,
  DAILY_SPRINT_SPELLING_TARGETS,
  DAILY_SPRINT_VOCABULARY,
  DailyMasteryExamQuestion,
  DailySpeakingConfidenceCard,
  DailySprintGrammarRule,
  DailySprintIdiomItem,
  DailySprintPhraseItem,
  DailySprintSpellingItem,
  DailySprintVocabItem,
  SprintQuotaTier
} from '../data/dailyBanglaSprintData';
import { MASTER_VOCAB_DATABASE } from '../data/masterVocabDatabase';
import {
  EXPANSION_COLLOCATIONS,
  EXPANSION_IDIOMS,
  EXPANSION_PHRASES,
  EXPANSION_PHRASAL_VERBS,
  EXPANSION_VOCAB_WORDS,
  normalizeLexicalTerm
} from '../data/lexicalExpansion';
import { getAnchoredDailyRotationSlice, getDailyRotationSlice, getDhakaDateKey, RotationAnchor } from './dailySprintRotation';
import { IELTS_SYNONYM_GROUPS, SynonymGroup } from '../data/synonymBank';
import { SENTENCE_STRUCTURE_BANK, SentenceStructurePattern } from '../data/sentenceStructureBank';
export { computeSmartSprintBrief } from './smartSprintBrief';
export type { SmartSprintBrief, SmartSprintTabId } from './smartSprintBrief';
import { C1_IDIOMS_AND_PHRASES } from '../data/c1IdiomsAndPhrasesData';
import {
  IELTS_SPELLING_TRAPS,
  LISTENING_1200_CATEGORIES
} from '../data/ieltsSpellingData';
import { IELTS_GRAMMAR_DATA } from '../data/grammarData';
import { getMistakes } from './vaultStorage';
import {
  dailyQuotaCounts,
  DailySprintProgressState,
  legacySentenceStructureRotationAnchor,
  legacySynonymRotationAnchor,
  SentenceStructureDailyCount,
  SynonymDailyCount,
  getTodayDateKey,
  isReviewItemDueToday
} from './dailySprintProgressStore';
import { MistakeItem } from '../types';
import {
  AdaptiveDifficultyTier,
  AdaptivePathSummary,
  buildVaultFrequencyProfile,
  loadDifficultyPreference,
  prioritizeDailyGrammar,
  prioritizeDailyVocabulary
} from './adaptiveLearningPath';

export interface DailySprintRotatedPools {
  cycleLabel: string;
  vocabulary: DailySprintVocabItem[];
  idioms: DailySprintIdiomItem[];
  phrases: DailySprintPhraseItem[];
  spelling: DailySprintSpellingItem[];
  grammar: DailySprintGrammarRule[];
  synonyms: SynonymGroup[];
  sentenceStructures: SentenceStructurePattern[];
  speakingCards: DailySpeakingConfidenceCard[];
  adaptivePath: AdaptivePathSummary;
}

// =============================================================================
// 1. EXPANDED BANGLA-ENRICHED POOLS (ROTATED DETERMINISTICALLY BY DATE)
// =============================================================================

let cachedFullVocabPool: DailySprintVocabItem[] | null = null;
let cachedFullIdiomPool: DailySprintIdiomItem[] | null = null;
let cachedFullPhrasePool: DailySprintPhraseItem[] | null = null;
let cachedFullSpellingPool: DailySprintSpellingItem[] | null = null;
let cachedFullGrammarPool: DailySprintGrammarRule[] | null = null;

/** Bangla gloss quality gate: a gloss must actually be Bangla, not an
 * English placeholder/transliteration-only stub. Items failing this
 * never enter a daily pool (previously any non-empty string passed,
 * so "meaning" could be English text labelled as বাংলা অর্থ). */
export function isUsableBanglaGloss(gloss: unknown): gloss is string {
  if (typeof gloss !== 'string') return false;
  const g = gloss.trim();
  if (g.length < 2) return false;
  if (!/[\u0980-\u09FF]/.test(g)) return false;
  if (/^(meaning|translation|bangla|n\/a|tbd|unknown)$/i.test(g)) return false;
  // Mostly-English gloss with a token Bangla word is not a gloss.
  const banglaChars = (g.match(/[\u0980-\u09FF]/g) || []).length;
  const latinChars = (g.match(/[A-Za-z]/g) || []).length;
  return banglaChars >= latinChars;
}
function mapPos(raw?: string): DailySprintVocabItem['pos'] {
  const lower = (raw || '').toLowerCase();
  if (lower.includes('verb') && !lower.includes('adverb')) return 'Verb';
  if (lower.includes('adj')) return 'Adjective';
  if (lower.includes('adv')) return 'Adverb';
  return 'Noun';
}

// CEFR tier -> band tier, consistent with utils/cefr thresholds
// (C1 starts at Band 7.0, B2 at 5.5). B2 was labelled Band 8.0 and
// unknown/B1 invented Band 7.5 — both overstated the item level.
function mapBandLevel(cefr?: string): DailySprintVocabItem['bandLevel'] {
  if (cefr === 'C2') return 'Band 8.5';
  if (cefr === 'C1') return 'Band 7.5';
  if (cefr === 'B2') return 'Band 6.5';
  return 'Band 5.5';
}

export function getFullVocabPool(): DailySprintVocabItem[] {
  if (cachedFullVocabPool) return cachedFullVocabPool;
  const seenWords = new Set<string>(
    DAILY_SPRINT_VOCABULARY.map((v) => v.word.trim().toLowerCase())
  );
  const extras: DailySprintVocabItem[] = [];

  for (const card of MASTER_VOCAB_DATABASE) {
    const cleanWord = (card.item || '').trim();
    if (
      !cleanWord ||
      cleanWord.includes('(Application') ||
      cleanWord.includes(' ') ||
      seenWords.has(cleanWord.toLowerCase()) ||
      !isUsableBanglaGloss(card.banglaMeaning)
    ) {
      continue;
    }
    seenWords.add(cleanWord.toLowerCase());
    extras.push({
      id: `mv_${card.id}`,
      word: cleanWord,
      phonetic: card.banglaPronunciation ? `[${card.banglaPronunciation}]` : '',
      pos: mapPos(card.partOfSpeech),
      bandLevel: mapBandLevel(card.cefr),
      banglaMeaning: card.banglaMeaning,
      englishDefinition: card.definition || `Academic ${card.topic} term for IELTS precision.`,
      synonyms:
        Array.isArray(card.synonyms) && card.synonyms.length > 0
          ? card.synonyms.slice(0, 4)
          : ['Substantial', 'Notable'],
      exampleSentence:
        card.exampleSentence ||
        `In IELTS ${card.topic}, "${cleanWord.toLowerCase()}" conveys nuanced academic precision.`,
      banglaTip:
        card.ieltsUsage ||
        card.commonMistakes ||
        `${card.topic} বিষয়ক Task 2 ও Speaking Part 3-তে ব্যবহার উপযোগী শব্দ।`
    });
    if (extras.length >= 100) break;
  }

  // Expanded lexical pool: without it the daily rotation
  // exhausted in ~6 days and content visibly repeated.
  for (const entry of EXPANSION_VOCAB_WORDS) {
    const cleanWord = entry.word.trim();
    if (!cleanWord || seenWords.has(cleanWord.toLowerCase()) || !isUsableBanglaGloss(entry.meaning_bn)) continue;
    seenWords.add(cleanWord.toLowerCase());
    extras.push({
      id: `lx_${entry.id}`,
      word: cleanWord,
      phonetic: entry.pronunciation_bn ? `[${entry.pronunciation_bn}]` : '',
      pos: mapPos(entry.part_of_speech),
      bandLevel: mapBandLevel(entry.level),
      banglaMeaning: entry.meaning_bn,
      englishDefinition: entry.definition,
      synonyms: entry.synonyms.length > 0 ? entry.synonyms.slice(0, 4) : [entry.topic],
      exampleSentence: entry.example,
      banglaTip:
        entry.ielts_usage ||
        `${entry.topic} বিষয়ক Task 2 ও Speaking Part 3-তে ব্যবহার উপযোগী শব্দ।`
    });
  }

  cachedFullVocabPool = [...DAILY_SPRINT_VOCABULARY, ...extras];
  return cachedFullVocabPool;
}

export function getFullIdiomPool(): DailySprintIdiomItem[] {
  if (cachedFullIdiomPool) return cachedFullIdiomPool;
  const seen = new Set<string>(DAILY_SPRINT_IDIOMS.map((i) => i.idiom.trim().toLowerCase()));
  const extras: DailySprintIdiomItem[] = [];

  for (const entry of C1_IDIOMS_AND_PHRASES) {
    const isIdiomLike =
      entry.type === 'Idiom' || entry.type === 'Phrasal idiom' || entry.type === 'Verb/Idiom';
    if (!isIdiomLike) continue;
    const label = entry.phrase.trim();
    if (!label || seen.has(label.toLowerCase()) || !isUsableBanglaGloss(entry.banglaMeaning)) continue;
    seen.add(label.toLowerCase());
    extras.push({
      id: `ci_i_${entry.id}`,
      idiom: label,
      banglaMeaning: entry.banglaMeaning,
      naturalMeaning:
        entry.category === 'Action & Problem'
          ? 'Natural idiomatic expression for describing challenges or solutions.'
          : 'Natural C1 conversational idiom for fluent IELTS Speaking.',
      usageTip: `${entry.ieltsSuitability} · ${entry.category} context`,
      exampleSentence: entry.exampleSentence,
      speakingPart: entry.ieltsSuitability.includes('Writing') ? 'Part 3' : 'Parts 2 & 3'
    });
    if (extras.length >= 50) break;
  }

  for (const entry of EXPANSION_IDIOMS) {
    const label = entry.word.trim();
    if (!label || seen.has(label.toLowerCase()) || !isUsableBanglaGloss(entry.meaning_bn)) continue;
    seen.add(label.toLowerCase());
    extras.push({
      id: `lx_${entry.id}`,
      idiom: label,
      banglaMeaning: entry.meaning_bn,
      naturalMeaning: entry.definition,
      usageTip: entry.ielts_usage || `${entry.topic} context · Speaking Parts 1–3`,
      exampleSentence: entry.example,
      speakingPart: 'Parts 2 & 3'
    });
  }

  cachedFullIdiomPool = [...DAILY_SPRINT_IDIOMS, ...extras];
  return cachedFullIdiomPool;
}

export function getFullPhrasePool(): DailySprintPhraseItem[] {
  if (cachedFullPhrasePool) return cachedFullPhrasePool;
  const seen = new Set<string>(DAILY_SPRINT_PHRASES.map((p) => p.phrase.trim().toLowerCase()));
  const extras: DailySprintPhraseItem[] = [];

  for (const entry of C1_IDIOMS_AND_PHRASES) {
    const isPhraseLike =
      entry.type === 'Phrase' || entry.type === 'Collocation' || entry.type === 'Adjective/Phrase';
    if (!isPhraseLike) continue;
    const label = entry.phrase.trim();
    if (!label || seen.has(label.toLowerCase()) || !isUsableBanglaGloss(entry.banglaMeaning)) continue;
    seen.add(label.toLowerCase());
    extras.push({
      id: `ci_p_${entry.id}`,
      phrase: label,
      category: entry.ieltsSuitability.includes('Writing') ? 'Writing Task 2' : 'Speaking Part 3',
      banglaMeaning: entry.banglaMeaning,
      englishFunction: `High-band ${entry.category.toLowerCase()} expression (${entry.ieltsSuitability}).`,
      synonyms: [entry.category, entry.cefrLevel || 'C1'],
      exampleSentence: entry.exampleSentence
    });
    if (extras.length >= 50) break;
  }

  for (const entry of [...EXPANSION_PHRASES, ...EXPANSION_PHRASAL_VERBS]) {
    const label = entry.word.trim();
    if (!label || seen.has(label.toLowerCase()) || !isUsableBanglaGloss(entry.meaning_bn)) continue;
    seen.add(label.toLowerCase());
    extras.push({
      id: `lx_${entry.id}`,
      phrase: label,
      category: 'Academic Collocation',
      banglaMeaning: entry.meaning_bn,
      englishFunction: entry.definition,
      synonyms: entry.synonyms.length > 0 ? entry.synonyms.slice(0, 3) : [entry.topic],
      exampleSentence: entry.example
    });
  }
  for (const entry of EXPANSION_COLLOCATIONS) {
    const label = entry.phrase.trim();
    if (!label || seen.has(normalizeLexicalTerm(label)) || !isUsableBanglaGloss(entry.meaning_bn)) continue;
    seen.add(label.toLowerCase());
    extras.push({
      id: `lx_${entry.id}`,
      phrase: label,
      category: 'Academic Collocation',
      banglaMeaning: entry.meaning_bn,
      englishFunction: entry.definition,
      synonyms:
        entry.synonymAlternatives.length > 0
          ? entry.synonymAlternatives.slice(0, 3)
          : [entry.topic],
      exampleSentence: entry.ieltsExample
    });
  }

  cachedFullPhrasePool = [...DAILY_SPRINT_PHRASES, ...extras];
  return cachedFullPhrasePool;
}

export const LISTENING_1200_CATEGORY_LIST: string[] = LISTENING_1200_CATEGORIES;

let cachedListening1200SpellingItems: DailySprintSpellingItem[] | null = null;

export function getListening1200SpellingItems(category?: string): DailySprintSpellingItem[] {
  if (!cachedListening1200SpellingItems) {
    cachedListening1200SpellingItems = IELTS_SPELLING_TRAPS.filter((item) => item.isListening1200).map(
      (item) => ({
        id: `sp_${item.id}`,
        word: item.word,
        phonetic: item.phonetic || '', // never fabricate IPA from the answer word
        banglaMeaning: item.meaning_bn,
        trapNote: item.memoryTrick_bn || item.memoryTrick || item.hint,
        sectionContext: item.sectionTag || 'Listening Sec 1'
      })
    );
  }
  if (!category || category === 'All') {
    return cachedListening1200SpellingItems;
  }
  const matchingIds = new Set(
    IELTS_SPELLING_TRAPS.filter(
      (item) => item.isListening1200 && item.listeningCategory === category
    ).map((item) => `sp_${item.id}`)
  );
  return cachedListening1200SpellingItems.filter((item) => matchingIds.has(item.id));
}

export function getFullSpellingPool(): DailySprintSpellingItem[] {
  if (cachedFullSpellingPool) return cachedFullSpellingPool;
  const seen = new Set<string>(DAILY_SPRINT_SPELLING_TARGETS.map((s) => s.word.trim().toLowerCase()));
  const extras: DailySprintSpellingItem[] = [];

  for (const item of IELTS_SPELLING_TRAPS) {
    const w = item.word.trim();
    if (!w || seen.has(w.toLowerCase()) || !isUsableBanglaGloss(item.meaning_bn)) continue;
    seen.add(w.toLowerCase());
    const sectionContext: DailySprintSpellingItem['sectionContext'] =
      item.sectionTag ||
      (item.category === 'Listening Traps'
        ? 'Listening Sec 1'
        : item.category === 'Academic Writing'
        ? 'Writing Task 2'
        : 'Listening Sec 3');
    extras.push({
      id: `sp_${item.id}`,
      word: w,
      phonetic: item.phonetic || '', // never fabricate IPA from the answer word
      banglaMeaning: item.meaning_bn,
      trapNote: item.memoryTrick_bn || item.memoryTrick || item.hint,
      sectionContext
    });
    if (extras.length >= 420) break;
  }

  cachedFullSpellingPool = [...DAILY_SPRINT_SPELLING_TARGETS, ...extras];
  return cachedFullSpellingPool;
}

export function getFullGrammarPool(): DailySprintGrammarRule[] {
  if (cachedFullGrammarPool) return cachedFullGrammarPool;
  const seen = new Set<string>(DAILY_SPRINT_GRAMMAR_RULES.map((g) => g.title.toLowerCase()));
  const extras: DailySprintGrammarRule[] = [];

  for (const rule of IELTS_GRAMMAR_DATA) {
    if (seen.has(rule.title.toLowerCase())) continue;
    seen.add(rule.title.toLowerCase());
    extras.push({
      id: `gr_${rule.id}`,
      title: rule.title,
      bandImpact: rule.bandTarget,
      englishExplanation: rule.explanation_en,
      banglaExplanation: rule.explanation_bn,
      commonMistake: rule.weakExample,
      band8Correction: rule.bandBoostExample,
      whyItMattersBangla: rule.memoryTrick_bn || rule.commonTrap,
      quickCheck: {
        question: rule.practiceQuestion.question,
        options: rule.practiceQuestion.options,
        correctIndex: rule.practiceQuestion.correctIndex,
        explanationBangla: rule.practiceQuestion.explanation
      }
    });
  }

  cachedFullGrammarPool = [...DAILY_SPRINT_GRAMMAR_RULES, ...extras];
  return cachedFullGrammarPool;
}

// =============================================================================
// 2. DETERMINISTIC DAILY ROTATION + SMART PERSONALIZED ORDERING
// =============================================================================

export function getDayNumberFromDateKey(dateKey: string = getTodayDateKey()): number {
  const parsed = Date.parse(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(parsed)) return 0;
  return Math.floor(parsed / (1000 * 60 * 60 * 24));
}

/**
 * Daily pools: seeded permutation-cycle rotation (see dailySprintRotation).
 * Fresh set every Asia/Dhaka day, disjoint from yesterday, no item repeats
 * until its whole pool is exhausted, deterministic per date + user.
 * `manualCycleOffset` ("Fresh Set") advances into upcoming days' sets.
 */
export function getRotatedDailySprintPools(
  quotaTier: SprintQuotaTier,
  dateKey: string = getDhakaDateKey(),
  manualCycleOffset: number = 0,
  adaptiveOptions?: {
    difficultyTier?: AdaptiveDifficultyTier;
    mistakes?: MistakeItem[];
    reviewSchedule?: DailySprintProgressState['reviewSchedule'];
    userId?: string | null;
    /** Learner-chosen synonyms/day (default 10) + its stream anchor. */
    synonymDailyCount?: SynonymDailyCount;
    synonymRotationAnchor?: RotationAnchor;
    /** Learner-chosen sentence structures/day (default 10) + its stream anchor. */
    sentenceStructureDailyCount?: SentenceStructureDailyCount;
    sentenceStructureRotationAnchor?: RotationAnchor;
  }
): DailySprintRotatedPools {
  const quota = dailyQuotaCounts(quotaTier, adaptiveOptions?.synonymDailyCount, adaptiveOptions?.sentenceStructureDailyCount);
  const vocabCount = quota.vocabulary;
  const idiomCount = quota.idioms;
  const phraseCount = quota.phrases;
  const spellingCount = quota.spelling;
  const grammarCount = quota.grammar;
  const synonymCount = quota.synonyms;
  const sentenceStructureCount = quota.sentenceStructures;

  const userId = adaptiveOptions?.userId ?? null;
  const dayOffset = Math.max(0, Math.trunc(manualCycleOffset));
  const slice = <T,>(pool: readonly T[], count: number, poolId: string): T[] =>
    getDailyRotationSlice(pool, count, { dateKey, userId, poolId, dayOffset });

  const vocabPool = getFullVocabPool();
  const idiomPool = getFullIdiomPool();
  const phrasePool = getFullPhrasePool();
  const spellingPool = getFullSpellingPool();
  const grammarPool = getFullGrammarPool();

  const pref = loadDifficultyPreference();
  const activeDifficulty: AdaptiveDifficultyTier =
    adaptiveOptions?.difficultyTier ?? (pref === 'auto' ? 'balanced' : pref);

  // Adaptive layer only reorders today's slice (vault/difficulty priority);
  // it must not pull items in from outside the slice or they repeat daily.
  const baselineVocab = slice(vocabPool, vocabCount, 'vocabulary');
  const baselineGrammar = slice(grammarPool, grammarCount, 'grammar');

  const prioritizedVocab = prioritizeDailyVocabulary(
    vocabPool,
    baselineVocab,
    baselineVocab.length,
    activeDifficulty,
    adaptiveOptions?.mistakes,
    adaptiveOptions?.reviewSchedule
  );

  const prioritizedGrammar = prioritizeDailyGrammar(
    grammarPool,
    baselineGrammar,
    baselineGrammar.length,
    activeDifficulty,
    adaptiveOptions?.mistakes,
    adaptiveOptions?.reviewSchedule
  );

  const vaultProfile = buildVaultFrequencyProfile(
    adaptiveOptions?.mistakes,
    adaptiveOptions?.reviewSchedule
  );

  const adaptivePath: AdaptivePathSummary = {
    difficultyTier: activeDifficulty,
    prioritizedVocabIds: prioritizedVocab.prioritizedIds,
    prioritizedGrammarIds: prioritizedGrammar.prioritizedIds,
    priorityByItemId: {
      ...prioritizedVocab.priorityReasons,
      ...prioritizedGrammar.priorityReasons
    },
    topErrorClusters: vaultProfile.clusters.slice(0, 5),
    totalVaultMistakesAnalyzed: vaultProfile.totalAnalyzed
  };

  return {
    cycleLabel:
      manualCycleOffset > 0
        ? `Bonus Rotation #${manualCycleOffset + 1}`
        : prioritizedVocab.prioritizedIds.length > 0 || prioritizedGrammar.prioritizedIds.length > 0
        ? `Adaptive Vault Path · ${dateKey}`
        : `Daily Adaptive Set · ${dateKey}`,
    vocabulary: prioritizedVocab.items,
    idioms: slice(idiomPool, idiomCount, 'idioms'),
    phrases: slice(phrasePool, phraseCount, 'phrases'),
    spelling: slice(spellingPool, spellingCount, 'spelling'),
    grammar: prioritizedGrammar.items,
    synonyms: getAnchoredDailyRotationSlice(IELTS_SYNONYM_GROUPS, synonymCount, {
      dateKey,
      userId,
      poolId: 'synonyms',
      dayOffset,
      // Max choice is the repair window, so a boundary-crossing slice
      // of any selectable size never duplicates an item.
      repairWindow: 30,
      anchor: adaptiveOptions?.synonymRotationAnchor ?? legacySynonymRotationAnchor(dateKey)
    }),
    sentenceStructures: getAnchoredDailyRotationSlice(SENTENCE_STRUCTURE_BANK, sentenceStructureCount, {
      dateKey,
      userId,
      poolId: 'sentence-structures',
      dayOffset,
      repairWindow: 30,
      anchor: adaptiveOptions?.sentenceStructureRotationAnchor ?? legacySentenceStructureRotationAnchor(dateKey)
    }),
    // One fresh cue card per day (pool of 4): showing all four daily was
    // the most visible repeat in the Speaking tab.
    speakingCards: slice(DAILY_SPEAKING_CONFIDENCE_CARDS, 1, 'speakingCards'),
    adaptivePath
  };
}

// =============================================================================
// 4. DYNAMIC MASTERY EXAM BUILDER & ID RESOLVER (SMART SPACED-REPETITION LOOP)
// =============================================================================

function createSpellingMisspellingDistractors(word: string): string[] {
  const lower = word.toLowerCase();
  const candidates = new Set<string>();
  // Common IELTS mistakes: drop a double letter, swap ie/ei, swap e/a
  const collapsed = lower.replace(/([a-z])\1/, '$1');
  if (collapsed !== lower) candidates.add(collapsed);
  if (lower.includes('ie')) candidates.add(lower.replace('ie', 'ei'));
  if (lower.includes('ei')) candidates.add(lower.replace('ei', 'ie'));
  if (lower.includes('ence')) candidates.add(lower.replace('ence', 'ance'));
  if (lower.includes('ance')) candidates.add(lower.replace('ance', 'ence'));
  if (lower.includes('able')) candidates.add(lower.replace('able', 'ible'));
  if (lower.includes('ible')) candidates.add(lower.replace('ible', 'able'));
  if (lower.includes('n')) candidates.add(lower.replace(/n([aeiou])/i, '$1'));
  if (lower.length > 5) candidates.add(lower.slice(0, -1));
  candidates.add(`${lower}e`);

  const list = Array.from(candidates).filter((c) => c !== lower && c.length >= 4);
  while (list.length < 3) {
    list.push(`${lower.slice(0, Math.max(3, lower.length - 2))}et`);
  }
  return list.slice(0, 3);
}

function buildQuestionFromVocab(item: DailySprintVocabItem, allPool: DailySprintVocabItem[]): DailyMasteryExamQuestion {
  const distractors = allPool
    .filter((v) => v.id !== item.id && v.word !== item.word)
    .slice(0, 3)
    .map((v) => v.word);
  const options = [item.word, ...distractors];
  const shift = item.word.length % options.length;
  const rotated = [...options.slice(shift), ...options.slice(0, shift)];
  const correctIndex = rotated.indexOf(item.word);

  return {
    id: `dyn_v_${item.id}`,
    section: 'vocabulary',
    sectionLabel: 'Vocabulary & Synonyms',
    prompt: `Choose the Band 8+ academic word matching "${item.englishDefinition}" (Synonyms: ${item.synonyms.slice(0, 2).join(', ')}):`,
    options: rotated,
    correctIndex,
    targetTerm: item.word,
    banglaMeaning: item.banglaMeaning,
    explanationEnglish: `"${item.word}" means: ${item.englishDefinition}`,
    explanationBangla: `"${item.word}" অর্থ: ${item.banglaMeaning}। ${item.banglaTip}`
  };
}

function buildQuestionFromIdiom(item: DailySprintIdiomItem, allPool: DailySprintIdiomItem[]): DailyMasteryExamQuestion {
  const distractors = allPool
    .filter((i) => i.id !== item.id && i.idiom !== item.idiom)
    .slice(0, 3)
    .map((i) => i.idiom);
  const options = [item.idiom, ...distractors];
  const shift = item.idiom.length % options.length;
  const rotated = [...options.slice(shift), ...options.slice(0, shift)];
  const correctIndex = rotated.indexOf(item.idiom);

  return {
    id: `dyn_i_${item.id}`,
    section: 'idioms_phrases',
    sectionLabel: 'Idioms & Collocations',
    prompt: `Which natural ${item.speakingPart} idiom means "${item.naturalMeaning}"?`,
    options: rotated,
    correctIndex,
    targetTerm: item.idiom,
    banglaMeaning: item.banglaMeaning,
    explanationEnglish: `"${item.idiom}" (${item.speakingPart}): ${item.usageTip}`,
    explanationBangla: `"${item.idiom}" অর্থ: ${item.banglaMeaning}। উদাহরণ: "${item.exampleSentence}"`
  };
}

function buildQuestionFromSpelling(item: DailySprintSpellingItem): DailyMasteryExamQuestion {
  const distractors = createSpellingMisspellingDistractors(item.word);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const target = cap(item.word);
  const options = [target, ...distractors.map(cap)];
  const shift = item.word.length % options.length;
  const rotated = [...options.slice(shift), ...options.slice(0, shift)];
  const correctIndex = rotated.indexOf(target);

  return {
    id: `dyn_s_${item.id}`,
    section: 'spelling',
    sectionLabel: 'IELTS Spelling Accuracy',
    prompt: `Select the 100% accurate ${item.sectionContext} spelling for "${item.banglaMeaning}" (${item.phonetic}):`,
    options: rotated,
    correctIndex,
    targetTerm: item.word,
    banglaMeaning: item.banglaMeaning,
    explanationEnglish: `Accurate spelling: "${item.word}".`,
    explanationBangla: `${item.word} — ${item.trapNote}`
  };
}

function buildQuestionFromGrammar(rule: DailySprintGrammarRule): DailyMasteryExamQuestion {
  return {
    id: `dyn_g_${rule.id}`,
    section: 'grammar',
    sectionLabel: 'IELTS Grammar Mastery',
    prompt: `${rule.title}: ${rule.quickCheck.question}`,
    options: rule.quickCheck.options,
    correctIndex: rule.quickCheck.correctIndex,
    targetTerm: rule.title,
    banglaMeaning: rule.whyItMattersBangla,
    explanationEnglish: rule.englishExplanation,
    explanationBangla: rule.quickCheck.explanationBangla || rule.banglaExplanation
  };
}

function buildQuestionFromVaultMistake(questionId: string, m: ReturnType<typeof getMistakes>[number]): DailyMasteryExamQuestion {
  const section: DailyMasteryExamQuestion['section'] =
    m.module === 'writing'
      ? 'grammar'
      : m.module === 'speaking'
      ? 'idioms_phrases'
      : m.module === 'listening'
      ? 'spelling'
      : 'vocabulary';

  const correctAns = (m.correctAnswer || 'Apply Band 8+ precision').trim();
  const wrongCandidate = (m.userWrongAnswer || m.userAnswer || '').trim();

  const optionSet = new Set<string>([correctAns]);
  if (
    wrongCandidate &&
    wrongCandidate !== '—' &&
    wrongCandidate !== '(Unanswered)' &&
    wrongCandidate.toLowerCase() !== correctAns.toLowerCase() &&
    wrongCandidate.length <= 120
  ) {
    optionSet.add(wrongCandidate);
  }

  if (m.module === 'reading' && ['TRUE', 'FALSE', 'NOT GIVEN'].includes(correctAns.toUpperCase())) {
    for (const tf of ['TRUE', 'FALSE', 'NOT GIVEN']) {
      optionSet.add(tf);
    }
    optionSet.add('CANNOT BE INFERRED');
  } else if (section === 'spelling' && !correctAns.includes(' ') && correctAns.length >= 4) {
    for (const d of createSpellingMisspellingDistractors(correctAns)) {
      optionSet.add(d);
    }
  } else {
    const fallbackDistractors =
      m.module === 'writing'
        ? [
            'Keep repetitive conversational phrases and basic linkers.',
            'Combine contrasting linkers like "Furthermore, on the other hand".',
            'Use informal abbreviations and vague quantifiers like "a lot of things".'
          ]
        : m.module === 'speaking'
        ? [
            'Use hesitation fillers ("um", "you know") while searching for vocabulary.',
            'Repeat simple adjectives like "good" and "big" throughout Part 3.',
            'Memorize rigid scripted openings unrelated to the cue card.'
          ]
        : [
            'Accept the speaker’s initial statement before any self-correction cue.',
            'Match isolated keywords even if the passage meaning contradicts them.',
            'Assume extra background knowledge not explicitly written in the text.'
          ];
    for (const fd of fallbackDistractors) {
      if (optionSet.size >= 4) break;
      optionSet.add(fd);
    }
  }

  const rawOptions = Array.from(optionSet).slice(0, 4);
  const shift = correctAns.length % Math.max(1, rawOptions.length);
  const rotated = [...rawOptions.slice(shift), ...rawOptions.slice(0, shift)];
  const correctIndex = Math.max(0, rotated.indexOf(correctAns));

  const shortTitle = m.title.length > 68 ? `${m.title.slice(0, 68)}…` : m.title;
  const banglaNote =
    m.trapExplanationBn ||
    (m.module === 'writing'
      ? `Writing ভুল সংশোধন: "${correctAns}" ফর্মটি নিয়মিত চর্চা করলে GRA ও LR ব্যান্ড বাড়বে।`
      : m.module === 'speaking'
      ? `Speaking টিপস: জড়তা কাটিয়ে "${correctAns}"-এর মতো স্বাভাবিক C1 এক্সপ্রেশন ব্যবহার করুন।`
      : `সঠিক উত্তর "${correctAns}"। প্রশ্নের মূল ফাঁদ ও প্যারাফ্রেজ ভালোভাবে লক্ষ্য করুন।`);

  return {
    id: questionId,
    section,
    sectionLabel: `${m.module.toUpperCase()} Vault · ${m.questionType || 'Smart Review'}`,
    prompt: m.prompt ? `${shortTitle} — ${m.prompt}` : shortTitle,
    options: rotated,
    correctIndex,
    targetTerm: shortTitle,
    banglaMeaning: banglaNote,
    explanationEnglish: m.trapExplanationEn || m.explanation || `Correct target: "${correctAns}".`,
    explanationBangla: banglaNote
  };
}

export function resolveSmartExamQuestionById(questionId: string): DailyMasteryExamQuestion | null {
  const staticFound = DAILY_MASTERY_EXAM_QUESTIONS.find((q) => q.id === questionId);
  if (staticFound) return staticFound;

  if (questionId.startsWith('vault_')) {
    const rawVaultId = questionId.slice(6);
    try {
      const m = getMistakes().find((item) => item.id === rawVaultId);
      if (m) return buildQuestionFromVaultMistake(questionId, m);
    } catch {}
  }

  if (questionId.startsWith('dyn_v_')) {
    const rawId = questionId.slice(6);
    const pool = getFullVocabPool();
    const item = pool.find((v) => v.id === rawId);
    if (item) return buildQuestionFromVocab(item, pool);
  }
  if (questionId.startsWith('dyn_i_')) {
    const rawId = questionId.slice(6);
    const pool = getFullIdiomPool();
    const item = pool.find((i) => i.id === rawId);
    if (item) return buildQuestionFromIdiom(item, pool);
  }
  if (questionId.startsWith('dyn_s_')) {
    const rawId = questionId.slice(6);
    const pool = getFullSpellingPool();
    const item = pool.find((s) => s.id === rawId);
    if (item) return buildQuestionFromSpelling(item);
  }
  if (questionId.startsWith('dyn_g_')) {
    const rawId = questionId.slice(6);
    const pool = getFullGrammarPool();
    const item = pool.find((g) => g.id === rawId);
    if (item) return buildQuestionFromGrammar(item);
  }
  return null;
}

export function buildSmartMasteryExamQuestions(
  pools: DailySprintRotatedPools,
  sprintState: DailySprintProgressState
): DailyMasteryExamQuestion[] {
  const fullVocab = getFullVocabPool();
  const fullIdioms = getFullIdiomPool();

  const dueRecallQuestions = sprintState.reviewQueueIds
    .filter((id) => isReviewItemDueToday(sprintState.reviewSchedule[id]))
    .map((id) => resolveSmartExamQuestionById(id))
    .filter((q): q is DailyMasteryExamQuestion => Boolean(q));

  const pickedVocab: DailyMasteryExamQuestion[] = [];
  const pickedIdioms: DailyMasteryExamQuestion[] = [];
  const pickedSpelling: DailyMasteryExamQuestion[] = [];
  const pickedGrammar: DailyMasteryExamQuestion[] = [];

  for (const dq of dueRecallQuestions) {
    if (dq.section === 'vocabulary' && pickedVocab.length < 2) pickedVocab.push(dq);
    if (dq.section === 'idioms_phrases' && pickedIdioms.length < 2) pickedIdioms.push(dq);
    if (dq.section === 'spelling' && pickedSpelling.length < 2) pickedSpelling.push(dq);
    if (dq.section === 'grammar' && pickedGrammar.length < 2) pickedGrammar.push(dq);
  }

  const pushUnique = (list: DailyMasteryExamQuestion[], q: DailyMasteryExamQuestion, max: number) => {
    if (list.length >= max) return;
    if (!list.some((existing) => existing.id === q.id || existing.targetTerm === q.targetTerm)) {
      list.push(q);
    }
  };

  for (const v of pools.vocabulary) {
    pushUnique(pickedVocab, buildQuestionFromVocab(v, fullVocab), 4);
  }
  for (const i of pools.idioms) {
    pushUnique(pickedIdioms, buildQuestionFromIdiom(i, fullIdioms), 4);
  }
  for (const s of pools.spelling) {
    pushUnique(pickedSpelling, buildQuestionFromSpelling(s), 4);
  }
  for (const g of pools.grammar) {
    pushUnique(pickedGrammar, buildQuestionFromGrammar(g), 4);
  }

  // Fallback fill from curated bank if any bucket < 4
  for (const q of DAILY_MASTERY_EXAM_QUESTIONS) {
    if (q.section === 'vocabulary') pushUnique(pickedVocab, q, 4);
    if (q.section === 'idioms_phrases') pushUnique(pickedIdioms, q, 4);
    if (q.section === 'spelling') pushUnique(pickedSpelling, q, 4);
    if (q.section === 'grammar') pushUnique(pickedGrammar, q, 4);
  }

  return [...pickedVocab, ...pickedIdioms, ...pickedSpelling, ...pickedGrammar];
}
