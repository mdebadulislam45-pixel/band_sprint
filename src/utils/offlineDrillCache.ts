import { IELTS_SPELLING_TRAPS } from '../data/ieltsSpellingData';
import { loadCapturedVocabCards } from './vocabAutoCapture';

export const OFFLINE_DRILL_CACHE_KEY = 'bandsprint_offline_drill_cache_v1';

export interface OfflineDrillTip {
  id: string;
  skill: 'Listening' | 'Reading' | 'Writing' | 'Speaking';
  tipEn: string;
  tipBn: string;
}

export interface OfflineDrillFlashcard {
  word: string;
  meaningBn: string;
  hint: string;
  sentence: string;
}

export interface OfflineDrillPack {
  cachedAt: number;
  tips: OfflineDrillTip[];
  flashcards: OfflineDrillFlashcard[];
  prompts: string[];
}

const DEFAULT_OFFLINE_TIPS: OfflineDrillTip[] = [
  {
    id: 'tip_l1',
    skill: 'Listening',
    tipEn: 'Watch for self-corrections after "actually", "sorry", or "wait" — the second value is usually the answer.',
    tipBn: '"actually", "sorry", বা "wait" বলার পর বক্তা আগের তথ্য পরিবর্তন করে; দ্বিতীয় তথ্যটি সাধারণত সঠিক উত্তর।',
  },
  {
    id: 'tip_r1',
    skill: 'Reading',
    tipEn: 'In True/False/Not Given, if an idea is plausible in real life but unstated in the passage, mark NOT GIVEN.',
    tipBn: 'বাস্তবে সত্য মনে হলেও প্যাসেজে স্পষ্টভাবে না থাকলে উত্তর অবশ্যই NOT GIVEN হবে।',
  },
  {
    id: 'tip_w1',
    skill: 'Writing',
    tipEn: 'In Task 1, include a clear overview paragraph summarizing the biggest trends without citing minor numbers.',
    tipBn: 'Task 1-এ ছোটখাটো সংখ্যা বাদ দিয়ে মূল প্রবণতা (overall trend) সংক্ষেপে একটি Overview প্যারাগ্রাফে লিখুন।',
  },
  {
    id: 'tip_s1',
    skill: 'Speaking',
    tipEn: 'In Part 2, group your 4 bullet points into Past → Present → Future or Reason → Example to stay fluent for 2 minutes.',
    tipBn: 'Part 2-তে টানা ২ মিনিট বলতে পয়েন্টগুলোকে অতীত → বর্তমান → ভবিষ্যৎ বা কারণ → উদাহরণ ক্রমে সাজান।',
  },
];

const DEFAULT_PRACTICE_PROMPTS: string[] = [
  'Part 1: Do you prefer studying alone or in a quiet library? Explain why.',
  'Part 2: Describe a skill you learned outside school that has proved useful.',
  'Task 2: Some argue public transport should be free in major cities. Discuss both views and give your opinion.',
];

export function buildAndCacheOfflineDrillPack(): OfflineDrillPack {
  const captured = loadCapturedVocabCards();
  const capturedCards: OfflineDrillFlashcard[] = captured.slice(0, 6).map((c) => ({
    word: c.word,
    meaningBn: c.meaningBn,
    hint: c.meaningEn,
    sentence: c.exampleSentence,
  }));

  const coreTraps = IELTS_SPELLING_TRAPS.filter((w) => w.isCoreTrap)
    .slice(0, Math.max(4, 10 - capturedCards.length))
    .map((w) => ({
      word: w.word,
      meaningBn: w.meaning_bn,
      hint: w.hint,
      sentence: w.dictationSentence,
    }));

  const pack: OfflineDrillPack = {
    cachedAt: Date.now(),
    tips: DEFAULT_OFFLINE_TIPS,
    flashcards: [...capturedCards, ...coreTraps].slice(0, 10),
    prompts: DEFAULT_PRACTICE_PROMPTS,
  };

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(OFFLINE_DRILL_CACHE_KEY, JSON.stringify(pack));
    } catch {}
  }

  return pack;
}

export function loadCachedOfflineDrillPack(): OfflineDrillPack | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OFFLINE_DRILL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.tips) || !Array.isArray(parsed.flashcards)) {
      return null;
    }
    return parsed as OfflineDrillPack;
  } catch {
    return null;
  }
}
