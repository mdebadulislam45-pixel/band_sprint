import { addMistake, getMistakes } from './vaultStorage';
import { loadVocabProgress, saveVocabProgress } from './vocabProgressStore';

export const AUTO_CAPTURED_VOCAB_KEY = 'bandsprint_auto_captured_vocab_v1';
export const AUTO_CAPTURED_VOCAB_EVENT = 'bandsprint_auto_captured_vocab_updated';

export interface CapturedVocabCard {
  id: string;
  word: string;
  meaningEn: string;
  meaningBn: string;
  exampleSentence: string;
  source: 'spelling' | 'mistake_vault' | 'writing' | 'listening' | 'reading';
  capturedAt: number;
  phonetic?: string;
  commonError?: string;
}

const COMMON_BANGLA_GLOSSARY: Record<string, { meaningEn: string; meaningBn: string }> = {
  accommodation: { meaningEn: 'A place to stay or live', meaningBn: 'থাকার ব্যবস্থা / আবাসন' },
  necessary: { meaningEn: 'Required to be done; essential', meaningBn: 'প্রয়োজনীয় / অপরিহার্য' },
  environment: { meaningEn: 'The natural world and surroundings', meaningBn: 'পরিবেশ' },
  government: { meaningEn: 'The governing authority of a nation', meaningBn: 'সরকার' },
  separate: { meaningEn: 'Forming a unit apart; distinct', meaningBn: 'আলাদা / পৃথক' },
  definitely: { meaningEn: 'Without doubt; certainly', meaningBn: 'অবশ্যই / নিশ্চিতভাবে' },
  curriculum: { meaningEn: 'Subjects comprising a course of study', meaningBn: 'পাঠ্যক্রম' },
  questionnaire: { meaningEn: 'A set of written survey questions', meaningBn: 'প্রশ্নাবলি' },
  phenomenon: { meaningEn: 'A remarkable observable event', meaningBn: 'ঘটনা / প্রাকৃতিক বিস্ময়' },
  maintenance: { meaningEn: 'The process of preserving condition', meaningBn: 'রক্ষণাবেক্ষণ' },
  entrepreneur: { meaningEn: 'A person who starts a business', meaningBn: 'উদ্যোক্তা' },
  sustainable: { meaningEn: 'Able to be maintained long-term', meaningBn: 'টেকসই' },
  significant: { meaningEn: 'Important or notably large', meaningBn: 'উল্লেখযোগ্য / তাৎপর্যপূর্ণ' },
  consequently: { meaningEn: 'As a result; therefore', meaningBn: 'ফলস্বরূপ' },
  mitigate: { meaningEn: 'Make less severe or painful', meaningBn: 'উপশম করা / কমানো' },
  stringent: { meaningEn: 'Strict, precise, and exacting', meaningBn: 'কঠোর' },
  biodiversity: { meaningEn: 'Variety of plant and animal life', meaningBn: 'জীববৈচিত্র্য' },
  degradation: { meaningEn: 'Decline in quality or condition', meaningBn: 'অবনতি / ক্ষয়' },
};

function sanitizeWordKey(word: string): string {
  return String(word ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, ' ');
}

export function loadCapturedVocabCards(): CapturedVocabCard[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(AUTO_CAPTURED_VOCAB_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCapturedVocabCards(cards: CapturedVocabCard[]): CapturedVocabCard[] {
  const deduped: CapturedVocabCard[] = [];
  const seen = new Set<string>();
  for (const card of cards) {
    const key = sanitizeWordKey(card.word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(card);
    if (deduped.length >= 250) break;
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(AUTO_CAPTURED_VOCAB_KEY, JSON.stringify(deduped));
    } catch {}
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTO_CAPTURED_VOCAB_EVENT, { detail: deduped }));
  }

  return deduped;
}

export function captureWordToVocabDeck(input: {
  word: string;
  meaningEn?: string;
  meaningBn?: string;
  exampleSentence?: string;
  source: CapturedVocabCard['source'];
  phonetic?: string;
  commonError?: string;
  alsoLogMistake?: boolean;
}): { added: boolean; card: CapturedVocabCard } {
  const cleanWord = String(input.word ?? '').trim();
  const key = sanitizeWordKey(cleanWord);
  const existing = loadCapturedVocabCards();
  const match = existing.find((c) => sanitizeWordKey(c.word) === key);
  if (match) {
    return { added: false, card: match };
  }

  const glossary = COMMON_BANGLA_GLOSSARY[key];
  const card: CapturedVocabCard = {
    id: `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    word: cleanWord,
    meaningEn:
      input.meaningEn?.trim() ||
      glossary?.meaningEn ||
      `High-yield IELTS term captured from ${input.source.replace('_', ' ')}`,
    meaningBn:
      input.meaningBn?.trim() ||
      glossary?.meaningBn ||
      'বাংলা অর্থ দেখতে প্র্যাকটিস কার্ডে রিভিউ করুন',
    exampleSentence:
      input.exampleSentence?.trim() ||
      `Candidates aiming for Band 7.5+ should use "${cleanWord}" accurately in context.`,
    source: input.source,
    capturedAt: Date.now(),
    phonetic: input.phonetic,
    commonError: input.commonError,
  };

  saveCapturedVocabCards([card, ...existing]);

  // Also register the word id inside the unified saved vocab list
  try {
    const prog = loadVocabProgress();
    if (!prog.savedVocabIds.includes(card.id)) {
      saveVocabProgress({
        savedVocabIds: Array.from(new Set([card.id, ...prog.savedVocabIds])),
      });
    }
  } catch {}

  if (input.alsoLogMistake) {
    try {
      addMistake({
        module: 'vocab',
        title: `Spelling & Vocab: ${cleanWord}`,
        userAnswer: input.commonError || '(Missed word)',
        correctAnswer: cleanWord,
        explanation: `${card.meaningEn} (${card.meaningBn}). Example: ${card.exampleSentence}`,
        sourceContext: 'Smart Vocabulary Auto-Capture',
      });
    } catch {}
  }

  return { added: true, card };
}

/**
 * Scans Mistake Vault entries and extracts high-yield weak words into
 * bilingual English + বাংলা flashcards without creating duplicates.
 */
export function autoCaptureFromMistakeVault(maxItems = 8): {
  addedCount: number;
  cards: CapturedVocabCard[];
} {
  const mistakes = getMistakes();
  const stopWords = new Set([
    'because', 'through', 'between', 'however', 'without', 'another',
    'against', 'nothing', 'question', 'answer', 'section', 'reading',
    'listening', 'writing', 'speaking', 'practice', 'example', 'mistake',
    'correct', 'incorrect', 'should', 'would', 'could', 'people', 'things',
  ]);

  const candidates: Array<{
    word: string;
    example: string;
    source: CapturedVocabCard['source'];
    wrong?: string;
  }> = [];

  for (const m of mistakes) {
    if (m?.mastered) continue;
    const rawCorrect = String(m?.correctAnswer || '').trim();
    const tokens = rawCorrect
      .split(/[^A-Za-z-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 6 && !stopWords.has(t.toLowerCase()));

    const picked = tokens[0];
    if (!picked) continue;

    const src: CapturedVocabCard['source'] =
      m?.module === 'listening'
        ? 'listening'
        : m?.module === 'reading'
        ? 'reading'
        : m?.module === 'writing'
        ? 'writing'
        : 'mistake_vault';

    candidates.push({
      word: picked,
      example: String(m?.explanation || m?.prompt || '').slice(0, 180),
      source: src,
      wrong: String(m?.userAnswer || '').slice(0, 40) || undefined,
    });
    if (candidates.length >= maxItems * 2) break;
  }

  let addedCount = 0;
  const addedCards: CapturedVocabCard[] = [];
  for (const c of candidates) {
    if (addedCount >= maxItems) break;
    const res = captureWordToVocabDeck({
      word: c.word,
      exampleSentence: c.example || undefined,
      source: c.source,
      commonError: c.wrong,
    });
    if (res.added) {
      addedCount += 1;
      addedCards.push(res.card);
    }
  }

  return { addedCount, cards: addedCards };
}

/**
 * Extracts weak or high-value vocabulary directly from a Writing evaluation text/essay.
 */
export function extractWeakVocabFromText(
  text: string,
  source: CapturedVocabCard['source'] = 'writing',
  maxItems = 6
): string[] {
  const words = String(text ?? '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 6);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const w of words) {
    if (seen.has(w)) continue;
    if (COMMON_BANGLA_GLOSSARY[w] || w.length >= 8) {
      seen.add(w);
      unique.push(w);
    }
  }

  // Prefer glossary-matched words first so Bangla glosses are rich
  unique.sort((a, b) => {
    const aHas = COMMON_BANGLA_GLOSSARY[a] ? 1 : 0;
    const bHas = COMMON_BANGLA_GLOSSARY[b] ? 1 : 0;
    return bHas - aHas;
  });

  return unique.slice(0, maxItems);
}
