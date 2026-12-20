/**
 * BAND SPRINT — CLIENT-SIDE PHONEME COMPARISON & LIVE PACE ANALYZER
 *
 * Converts English words into structured IPA phoneme sequences via a curated IELTS
 * lexicon + deterministic British RP G2P ruleset, aligns target vs. spoken phoneme
 * units with Needleman-Wunsch DP, and computes real-time WPM/pace telemetry.
 *
 * Honesty note: Browser SpeechRecognition returns lexical words rather than raw
 * acoustic formants. Phoneme comparison operates over recognized words to flag
 * probable substitutions, omissions, and consonant cluster drops transparently.
 */

export interface PhonemeAlignedUnit {
  expected: string | null;
  heard: string | null;
  status: 'match' | 'substituted' | 'missing' | 'extra';
}

export type SyllableHeatLevel = 'pending' | 'perfect' | 'mild' | 'moderate' | 'critical';

export interface SyllableMismatch {
  expected: string | null;
  heard: string | null;
  kind: 'substituted' | 'missing' | 'extra';
}

export interface SyllableHeatmapCell {
  label: string;
  expectedIpa: string;
  heardIpa: string | null;
  matchPct: number;
  heatLevel: SyllableHeatLevel;
  phonemes: PhonemeAlignedUnit[];
  mismatches: SyllableMismatch[];
}

export interface WordPhonemeAnalysis {
  targetWord: string;
  spokenWord: string | null;
  alignmentStatus: 'pending' | 'matched' | 'near_match' | 'substituted' | 'missing';
  expectedIpa: string;
  spokenIpa: string | null;
  phonemeMatchPct: number;
  phonemes: PhonemeAlignedUnit[];
  syllables: SyllableHeatmapCell[];
  contrastNote?: string;
}

export interface PhonemeHotspot {
  word: string;
  heardWord: string;
  expectedIpa: string;
  spokenIpa: string;
  expectedPhoneme: string;
  heardPhoneme: string;
  tip: string;
}

export type LivePaceStatus = 'warming_up' | 'too_slow' | 'on_pace' | 'too_fast';

export interface RealtimeShadowingTelemetry {
  spokenWordCount: number;
  targetWordCount: number;
  coveredWordCount: number;
  liveWpm: number;
  targetWpm: number;
  paceRatio: number; // liveWpm / targetWpm
  paceDeltaWpm: number;
  paceStatus: LivePaceStatus;
  paceGuidance: string;
  wordMatchPct: number;
  phonemeAccuracyPct: number;
  matchedPhonemes: number;
  totalEvaluatedPhonemes: number;
  syllableRatePerSec: number;
  wordAnalyses: WordPhonemeAnalysis[];
  hotspots: PhonemeHotspot[];
}

// High-frequency & IELTS shadowing core lexicon (phoneme token arrays in British RP)
const LEXICON_PHONEMES: Record<string, string[]> = {
  a: ['ə'],
  an: ['æ', 'n'],
  and: ['æ', 'n', 'd'],
  are: ['ɑː'],
  as: ['æ', 'z'],
  at: ['æ', 't'],
  be: ['b', 'iː'],
  by: ['b', 'aɪ'],
  for: ['f', 'ɔː'],
  from: ['f', 'r', 'ɒ', 'm'],
  has: ['h', 'æ', 'z'],
  have: ['h', 'æ', 'v'],
  i: ['aɪ'],
  in: ['ɪ', 'n'],
  into: ['ɪ', 'n', 't', 'uː'],
  is: ['ɪ', 'z'],
  it: ['ɪ', 't'],
  its: ['ɪ', 't', 's'],
  my: ['m', 'aɪ'],
  not: ['n', 'ɒ', 't'],
  of: ['ɒ', 'v'],
  on: ['ɒ', 'n'],
  or: ['ɔː'],
  our: ['aʊ', 'ə'],
  that: ['ð', 'æ', 't'],
  the: ['ð', 'ə'],
  their: ['ð', 'eə'],
  there: ['ð', 'eə'],
  they: ['ð', 'eɪ'],
  this: ['ð', 'ɪ', 's'],
  those: ['ð', 'əʊ', 'z'],
  these: ['ð', 'iː', 'z'],
  though: ['ð', 'əʊ'],
  although: ['ɔː', 'l', 'ð', 'əʊ'],
  thought: ['θ', 'ɔː', 't'],
  through: ['θ', 'r', 'uː'],
  thorough: ['θ', 'ʌ', 'r', 'ə'],
  thursday: ['θ', 'ɜː', 'z', 'd', 'eɪ'],
  think: ['θ', 'ɪ', 'ŋ', 'k'],
  sink: ['s', 'ɪ', 'ŋ', 'k'],
  thing: ['θ', 'ɪ', 'ŋ'],
  things: ['θ', 'ɪ', 'ŋ', 'z'],
  to: ['t', 'uː'],
  was: ['w', 'ɒ', 'z'],
  we: ['w', 'iː'],
  were: ['w', 'ɜː'],
  what: ['w', 'ɒ', 't'],
  when: ['w', 'e', 'n'],
  whenever: ['w', 'e', 'n', 'e', 'v', 'ə'],
  where: ['w', 'eə'],
  which: ['w', 'ɪ', 'tʃ'],
  while: ['w', 'aɪ', 'l'],
  who: ['h', 'uː'],
  with: ['w', 'ɪ', 'ð'],
  you: ['j', 'uː'],
  your: ['j', 'ɔː'],
  // IELTS Shadowing Core Words
  to_be: ['t', 'ə', 'b', 'iː'],
  completely: ['k', 'ə', 'm', 'p', 'l', 'iː', 't', 'l', 'i'],
  honest: ['ɒ', 'n', 'ɪ', 's', 't'],
  live: ['l', 'ɪ', 'v'],
  leave: ['l', 'iː', 'v'],
  bustling: ['b', 'ʌ', 's', 'l', 'ɪ', 'ŋ'],
  metropolitan: ['m', 'e', 't', 'r', 'ə', 'p', 'ɒ', 'l', 'ɪ', 't', 'ə', 'n'],
  area: ['eə', 'r', 'i', 'ə'],
  offers: ['ɒ', 'f', 'ə', 'z'],
  remarkable: ['r', 'ɪ', 'm', 'ɑː', 'k', 'ə', 'b', 'ə', 'l'],
  variety: ['v', 'ə', 'r', 'aɪ', 'ə', 't', 'i'],
  cultural: ['k', 'ʌ', 'l', 'tʃ', 'ə', 'r', 'ə', 'l'],
  amenities: ['ə', 'm', 'iː', 'n', 'ə', 't', 'i', 'z'],
  fascinates: ['f', 'æ', 's', 'ɪ', 'n', 'eɪ', 't', 's'],
  profession: ['p', 'r', 'ə', 'f', 'e', 'ʃ', 'ə', 'n'],
  opportunity: ['ɒ', 'p', 'ə', 'tʃ', 'uː', 'n', 'ə', 't', 'i'],
  solve: ['s', 'ɒ', 'l', 'v'],
  intricate: ['ɪ', 'n', 't', 'r', 'ɪ', 'k', 'ə', 't'],
  problems: ['p', 'r', 'ɒ', 'b', 'l', 'ə', 'm', 'z'],
  collaboratively: ['k', 'ə', 'l', 'æ', 'b', 'ə', 'r', 'ə', 't', 'ɪ', 'v', 'l', 'i'],
  overwhelmed: ['əʊ', 'v', 'ə', 'w', 'e', 'l', 'm', 'd'],
  deadlines: ['d', 'e', 'd', 'l', 'aɪ', 'n', 'z'],
  usually: ['j', 'uː', 'ʒ', 'u', 'ə', 'l', 'i'],
  recharge: ['r', 'iː', 'tʃ', 'ɑː', 'dʒ'],
  batteries: ['b', 'æ', 't', 'ə', 'r', 'i', 'z'],
  brisk: ['b', 'r', 'ɪ', 's', 'k'],
  walks: ['w', 'ɔː', 'k', 's'],
  smartphones: ['s', 'm', 'ɑː', 't', 'f', 'əʊ', 'n', 'z'],
  undeniably: ['ʌ', 'n', 'd', 'ɪ', 'n', 'aɪ', 'ə', 'b', 'l', 'i'],
  streamlined: ['s', 't', 'r', 'iː', 'm', 'l', 'aɪ', 'n', 'd'],
  everyday: ['e', 'v', 'r', 'i', 'd', 'eɪ'],
  communication: ['k', 'ə', 'm', 'j', 'uː', 'n', 'ɪ', 'k', 'eɪ', 'ʃ', 'ə', 'n'],
  occasionally: ['ə', 'k', 'eɪ', 'ʒ', 'ə', 'n', 'ə', 'l', 'i'],
  somewhat: ['s', 'ʌ', 'm', 'w', 'ɒ', 't'],
  distracting: ['d', 'ɪ', 's', 't', 'r', 'æ', 'k', 't', 'ɪ', 'ŋ'],
  public: ['p', 'ʌ', 'b', 'l', 'ɪ', 'k'],
  transit: ['t', 'r', 'æ', 'n', 's', 'ɪ', 't'],
  city: ['s', 'ɪ', 't', 'i'],
  reasonably: ['r', 'iː', 'z', 'n', 'ə', 'b', 'l', 'i'],
  punctual: ['p', 'ʌ', 'ŋ', 'k', 'tʃ', 'u', 'ə', 'l'],
  spares: ['s', 'p', 'eə', 'z'],
  frustration: ['f', 'r', 'ʌ', 's', 't', 'r', 'eɪ', 'ʃ', 'ə', 'n'],
  navigating: ['n', 'æ', 'v', 'ɪ', 'ɡ', 'eɪ', 't', 'ɪ', 'ŋ'],
  morning: ['m', 'ɔː', 'n', 'ɪ', 'ŋ'],
  gridlock: ['ɡ', 'r', 'ɪ', 'd', 'l', 'ɒ', 'k'],
  // Minimal-pair & common confusables
  vest: ['v', 'e', 's', 't'],
  west: ['w', 'e', 's', 't'],
  very: ['v', 'e', 'r', 'i'],
  visitors: ['v', 'ɪ', 'z', 'ɪ', 't', 'ə', 'z'],
  venture: ['v', 'e', 'n', 'tʃ', 'ə'],
  valley: ['v', 'æ', 'l', 'i'],
  winter: ['w', 'ɪ', 'n', 't', 'ə'],
  sheep: ['ʃ', 'iː', 'p'],
  ship: ['ʃ', 'ɪ', 'p'],
  sheet: ['ʃ', 'iː', 't'],
  pool: ['p', 'uː', 'l'],
  fool: ['f', 'uː', 'l'],
  environment: ['ɪ', 'n', 'v', 'aɪ', 'r', 'ə', 'n', 'm', 'ə', 'n', 't'],
  environmental: ['ɪ', 'n', 'v', 'aɪ', 'r', 'ə', 'n', 'm', 'e', 'n', 't', 'ə', 'l'],
  government: ['ɡ', 'ʌ', 'v', 'ə', 'n', 'm', 'ə', 'n', 't'],
  development: ['d', 'ɪ', 'v', 'e', 'l', 'ə', 'p', 'm', 'ə', 'n', 't'],
  technology: ['t', 'e', 'k', 'n', 'ɒ', 'l', 'ə', 'dʒ', 'i'],
  university: ['j', 'uː', 'n', 'ɪ', 'v', 'ɜː', 's', 'ə', 't', 'i'],
  significant: ['s', 'ɪ', 'ɡ', 'n', 'ɪ', 'f', 'ɪ', 'k', 'ə', 'n', 't'],
  significantly: ['s', 'ɪ', 'ɡ', 'n', 'ɪ', 'f', 'ɪ', 'k', 'ə', 'n', 't', 'l', 'i'],
  consequently: ['k', 'ɒ', 'n', 's', 'ɪ', 'k', 'w', 'ə', 'n', 't', 'l', 'i'],
  accommodation: ['ə', 'k', 'ɒ', 'm', 'ə', 'd', 'eɪ', 'ʃ', 'ə', 'n'],
  necessary: ['n', 'e', 's', 'ə', 's', 'ə', 'r', 'i'],
  definitely: ['d', 'e', 'f', 'ɪ', 'n', 'ɪ', 't', 'l', 'i']
};

/**
 * Deterministic rule-based English-to-IPA phoneme sequence generator.
 * Uses the curated IELTS lexicon first, then applies multi-letter grapheme rules.
 */
export function textToPhonemes(rawWord: string): string[] {
  const clean = (rawWord || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return [];
  if (LEXICON_PHONEMES[clean]) {
    return LEXICON_PHONEMES[clean];
  }

  const out: string[] = [];
  let i = 0;
  const len = clean.length;

  while (i < len) {
    const rest = clean.slice(i);

    // Common suffix patterns
    if (rest === 'tion' || rest === 'sion') {
      out.push('ʃ', 'ə', 'n');
      break;
    }
    if (rest === 'tions' || rest === 'sions') {
      out.push('ʃ', 'ə', 'n', 'z');
      break;
    }
    if (rest === 'ture') {
      out.push('tʃ', 'ə');
      break;
    }
    if (rest === 'ous' && i > 1) {
      out.push('ə', 's');
      break;
    }
    if (rest === 'ment' && i > 1) {
      out.push('m', 'ə', 'n', 't');
      break;
    }
    if (rest === 'ing' && i > 1) {
      out.push('ɪ', 'ŋ');
      break;
    }
    if (rest === 'ly' && i > 1) {
      out.push('l', 'i');
      break;
    }
    if (rest === 'le' && i > 1) {
      out.push('ə', 'l');
      break;
    }
    if (rest === 'e' && i > 1 && /[aeiou]/.test(clean.slice(0, i))) {
      // Silent trailing e
      i += 1;
      continue;
    }

    // Consonant digraphs & clusters
    if (rest.startsWith('tch')) {
      out.push('tʃ');
      i += 3;
      continue;
    }
    if (rest.startsWith('dge')) {
      out.push('dʒ');
      i += 3;
      continue;
    }
    if (rest.startsWith('igh')) {
      out.push('aɪ');
      i += 3;
      continue;
    }
    if (rest.startsWith('sh')) {
      out.push('ʃ');
      i += 2;
      continue;
    }
    if (rest.startsWith('ch')) {
      out.push('tʃ');
      i += 2;
      continue;
    }
    if (rest.startsWith('th')) {
      out.push(i === 0 && /^(this|that|these|those|them|they|their|there|than|then|the)$/.test(clean) ? 'ð' : 'θ');
      i += 2;
      continue;
    }
    if (rest.startsWith('ng')) {
      out.push('ŋ');
      i += 2;
      continue;
    }
    if (rest.startsWith('ph')) {
      out.push('f');
      i += 2;
      continue;
    }
    if (rest.startsWith('wh')) {
      out.push('w');
      i += 2;
      continue;
    }
    if (rest.startsWith('qu')) {
      out.push('k', 'w');
      i += 2;
      continue;
    }
    if (rest.startsWith('ck')) {
      out.push('k');
      i += 2;
      continue;
    }
    if (rest.startsWith('kn') && i === 0) {
      out.push('n');
      i += 2;
      continue;
    }
    if (rest.startsWith('wr') && i === 0) {
      out.push('r');
      i += 2;
      continue;
    }

    // Vowel digraphs & r-controlled vowels
    if (rest.startsWith('ee') || rest.startsWith('ea')) {
      out.push('iː');
      i += 2;
      continue;
    }
    if (rest.startsWith('oo')) {
      out.push('uː');
      i += 2;
      continue;
    }
    if (rest.startsWith('ai') || rest.startsWith('ay')) {
      out.push('eɪ');
      i += 2;
      continue;
    }
    if (rest.startsWith('oi') || rest.startsWith('oy')) {
      out.push('ɔɪ');
      i += 2;
      continue;
    }
    if (rest.startsWith('ou') || rest.startsWith('ow')) {
      out.push('aʊ');
      i += 2;
      continue;
    }
    if (rest.startsWith('au') || rest.startsWith('aw')) {
      out.push('ɔː');
      i += 2;
      continue;
    }
    if (rest.startsWith('ar')) {
      out.push('ɑː');
      i += 2;
      continue;
    }
    if (rest.startsWith('or')) {
      out.push('ɔː');
      i += 2;
      continue;
    }
    if (rest.startsWith('er') || rest.startsWith('ir') || rest.startsWith('ur')) {
      out.push(i > 0 && i + 2 === len ? 'ə' : 'ɜː');
      i += 2;
      continue;
    }

    // Doubled consonants collapse to single phoneme
    if (i + 1 < len && clean[i] === clean[i + 1] && !'aeiou'.includes(clean[i])) {
      i += 1;
      continue;
    }

    const ch = clean[i];
    const next = clean[i + 1] || '';

    switch (ch) {
      case 'a':
        out.push(next && i + 2 < len && clean[i + 2] === 'e' && !'aeiou'.includes(next) ? 'eɪ' : 'æ');
        break;
      case 'e':
        out.push(next && i + 2 < len && clean[i + 2] === 'e' && !'aeiou'.includes(next) ? 'iː' : 'e');
        break;
      case 'i':
        out.push(next && i + 2 < len && clean[i + 2] === 'e' && !'aeiou'.includes(next) ? 'aɪ' : 'ɪ');
        break;
      case 'o':
        out.push(next && i + 2 < len && clean[i + 2] === 'e' && !'aeiou'.includes(next) ? 'əʊ' : 'ɒ');
        break;
      case 'u':
        out.push(next && i + 2 < len && clean[i + 2] === 'e' && !'aeiou'.includes(next) ? 'juː' : 'ʌ');
        break;
      case 'y':
        out.push(i === 0 ? 'j' : 'i');
        break;
      case 'c':
        out.push('eiy'.includes(next) ? 's' : 'k');
        break;
      case 'g':
        out.push('eiy'.includes(next) ? 'dʒ' : 'ɡ');
        break;
      case 'j':
        out.push('dʒ');
        break;
      case 'x':
        out.push('k', 's');
        break;
      default:
        out.push(ch);
        break;
    }

    i += 1;
  }

  return out;
}

export function wordToIpa(rawWord: string): string {
  const phones = textToPhonemes(rawWord);
  if (phones.length === 0) return '';
  return `/${phones.join('')}/`;
}

// Articulatory closeness helper so near phonemes (e.g. /ɪ/ vs /iː/, /t/ vs /d/) cost less than distant ones
const PHONEME_SIMILAR_GROUPS: string[][] = [
  ['θ', 'ð', 's', 'z', 't', 'd'],
  ['v', 'w', 'f', 'b'],
  ['p', 'b', 'f'],
  ['ʃ', 'ʒ', 'tʃ', 'dʒ', 's'],
  ['iː', 'ɪ', 'i', 'e'],
  ['uː', 'ʊ', 'juː'],
  ['ɔː', 'ɒ', 'ʌ', 'ə'],
  ['ɑː', 'æ', 'ʌ', 'ə'],
  ['eɪ', 'e', 'æ'],
  ['aɪ', 'ɑː', 'æ'],
  ['əʊ', 'ɒ', 'ɔː'],
  ['n', 'ŋ', 'm'],
  ['k', 'ɡ']
];

function phonemeSubstitutionCost(a: string, b: string): number {
  if (a === b) return 0;
  for (const group of PHONEME_SIMILAR_GROUPS) {
    if (group.includes(a) && group.includes(b)) {
      return 0.75;
    }
  }
  return 1.25;
}

function getPhonemePairTip(expectedPhoneme: string, heardPhoneme: string | null): string {
  const pair = `${expectedPhoneme}->${heardPhoneme || 'drop'}`;
  if (expectedPhoneme === 'θ' || expectedPhoneme === 'ð') {
    if (heardPhoneme === 's' || heardPhoneme === 'z' || heardPhoneme === 't' || heardPhoneme === 'd') {
      return `Articulate /${expectedPhoneme}/ softly with the tongue tip lightly between your front teeth rather than /${heardPhoneme}/.`;
    }
  }
  if (expectedPhoneme === 'v' && (heardPhoneme === 'w' || heardPhoneme === 'b')) {
    return 'Touch upper teeth gently onto lower lip for /v/ instead of rounding lips like /w/.';
  }
  if (expectedPhoneme === 'w' && heardPhoneme === 'v') {
    return 'Round both lips without touching your teeth for /w/.';
  }
  if (expectedPhoneme === 'iː' && (heardPhoneme === 'ɪ' || heardPhoneme === 'i')) {
    return 'Hold /iː/ slightly longer with a wide smile so it does not clip into short /ɪ/.';
  }
  if ((expectedPhoneme === 'p' && heardPhoneme === 'f') || (expectedPhoneme === 'f' && heardPhoneme === 'p')) {
    return `Keep crisp contrast between plosive /p/ (lip burst) and fricative /f/ (teeth on lower lip).`;
  }
  if ((expectedPhoneme === 't' || expectedPhoneme === 'd' || expectedPhoneme === 'z' || expectedPhoneme === 's') && !heardPhoneme) {
    return `Release the final consonant /${expectedPhoneme}/ clearly instead of clipping the word ending.`;
  }
  if (pair.endsWith('drop')) {
    return `Pronounce /${expectedPhoneme}/ cleanly without swallowing the sound at natural pace.`;
  }
  return `Contrast /${expectedPhoneme}/ clearly from /${heardPhoneme}/ by slowing to 0.75× on this word.`;
}

/**
 * Needleman-Wunsch phoneme-level sequence alignment between an expected English word
 * and what SpeechRecognition heard.
 */
export function alignPhonemes(
  expectedWord: string,
  spokenWord: string | null
): {
  expectedIpa: string;
  spokenIpa: string | null;
  phonemeMatchPct: number;
  phonemes: PhonemeAlignedUnit[];
  contrastNote?: string;
} {
  const targetPhones = textToPhonemes(expectedWord);
  const expectedIpa = targetPhones.length ? `/${targetPhones.join('')}/` : '';

  if (!spokenWord || !spokenWord.trim()) {
    return {
      expectedIpa,
      spokenIpa: null,
      phonemeMatchPct: 0,
      phonemes: targetPhones.map((p): PhonemeAlignedUnit => ({
        expected: p,
        heard: null as string | null,
        status: 'missing'
      }))
    };
  }

  const spokenPhones = textToPhonemes(spokenWord);
  const spokenIpa = spokenPhones.length ? `/${spokenPhones.join('')}/` : null;

  const m = targetPhones.length;
  const n = spokenPhones.length;
  if (m === 0) {
    return {
      expectedIpa,
      spokenIpa,
      phonemeMatchPct: 100,
      phonemes: []
    };
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  const op: Array<Array<'match' | 'sub' | 'del' | 'ins'>> = Array.from(
    { length: m + 1 },
    () => Array(n + 1).fill('match')
  );

  for (let i = 1; i <= m; i++) {
    dp[i][0] = i;
    op[i][0] = 'del';
  }
  for (let j = 1; j <= n; j++) {
    dp[0][j] = j;
    op[0][j] = 'ins';
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const subCost = phonemeSubstitutionCost(targetPhones[i - 1], spokenPhones[j - 1]);
      const diag = dp[i - 1][j - 1] + subCost;
      const del = dp[i - 1][j] + 1;
      const ins = dp[i][j - 1] + 1;

      if (diag <= del && diag <= ins) {
        dp[i][j] = diag;
        op[i][j] = targetPhones[i - 1] === spokenPhones[j - 1] ? 'match' : 'sub';
      } else if (del <= ins) {
        dp[i][j] = del;
        op[i][j] = 'del';
      } else {
        dp[i][j] = ins;
        op[i][j] = 'ins';
      }
    }
  }

  const phonemes: PhonemeAlignedUnit[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const step = op[i][j];
    if (i > 0 && j > 0 && (step === 'match' || step === 'sub')) {
      phonemes.push({
        expected: targetPhones[i - 1],
        heard: spokenPhones[j - 1],
        status: step === 'match' ? 'match' : 'substituted'
      });
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || step === 'del')) {
      phonemes.push({
        expected: targetPhones[i - 1],
        heard: null,
        status: 'missing'
      });
      i -= 1;
    } else {
      phonemes.push({
        expected: null,
        heard: spokenPhones[j - 1],
        status: 'extra'
      });
      j -= 1;
    }
  }
  phonemes.reverse();

  let matched = 0;
  let firstDivergence: PhonemeAlignedUnit | undefined;
  for (const unit of phonemes) {
    if (unit.status === 'match') {
      matched += 1;
    } else if (!firstDivergence && unit.expected) {
      firstDivergence = unit;
    }
  }

  const denom = Math.max(1, targetPhones.length + phonemes.filter((u) => u.status === 'extra').length);
  const phonemeMatchPct = Math.max(0, Math.min(100, Math.round((matched / denom) * 100)));
  const contrastNote = firstDivergence?.expected
    ? getPhonemePairTip(firstDivergence.expected, firstDivergence.heard)
    : undefined;

  return {
    expectedIpa,
    spokenIpa,
    phonemeMatchPct,
    phonemes,
    contrastNote
  };
}

const VOWEL_PHONEMES = new Set([
  'ə', 'æ', 'ɑː', 'iː', 'ɪ', 'i', 'e', 'uː', 'ʊ', 'juː',
  'ʌ', 'ɒ', 'ɔː', 'ɜː', 'eɪ', 'aɪ', 'ɔɪ', 'aʊ', 'əʊ', 'eə', 'ɪə', 'ʊə'
]);

const SYLLABLE_SPLIT_OVERRIDES: Record<string, string[]> = {
  completely: ['com', 'plete', 'ly'],
  bustling: ['bust', 'ling'],
  metropolitan: ['met', 'ro', 'pol', 'i', 'tan'],
  area: ['ar', 'e', 'a'],
  offers: ['of', 'fers'],
  remarkable: ['re', 'mark', 'a', 'ble'],
  variety: ['va', 'ri', 'e', 'ty'],
  cultural: ['cul', 'tur', 'al'],
  amenities: ['a', 'men', 'i', 'ties'],
  fascinates: ['fas', 'ci', 'nates'],
  profession: ['pro', 'fes', 'sion'],
  opportunity: ['op', 'por', 'tu', 'ni', 'ty'],
  intricate: ['in', 'tri', 'cate'],
  problems: ['prob', 'lems'],
  collaboratively: ['col', 'lab', 'o', 'ra', 'tive', 'ly'],
  whenever: ['when', 'ev', 'er'],
  overwhelmed: ['o', 'ver', 'whelmed'],
  deadlines: ['dead', 'lines'],
  usually: ['u', 'su', 'al', 'ly'],
  recharge: ['re', 'charge'],
  batteries: ['bat', 'ter', 'ies'],
  smartphones: ['smart', 'phones'],
  undeniably: ['un', 'de', 'ni', 'a', 'bly'],
  streamlined: ['stream', 'lined'],
  everyday: ['ev', 'ery', 'day'],
  communication: ['com', 'mu', 'ni', 'ca', 'tion'],
  occasionally: ['oc', 'ca', 'sion', 'al', 'ly'],
  somewhat: ['some', 'what'],
  distracting: ['dis', 'tract', 'ing'],
  public: ['pub', 'lic'],
  transit: ['tran', 'sit'],
  city: ['cit', 'y'],
  reasonably: ['rea', 'son', 'a', 'bly'],
  punctual: ['punc', 'tu', 'al'],
  frustration: ['frus', 'tra', 'tion'],
  navigating: ['nav', 'i', 'gat', 'ing'],
  morning: ['morn', 'ing'],
  gridlock: ['grid', 'lock'],
  environment: ['en', 'vi', 'ron', 'ment'],
  environmental: ['en', 'vi', 'ron', 'men', 'tal'],
  government: ['gov', 'ern', 'ment'],
  development: ['de', 'vel', 'op', 'ment'],
  technology: ['tech', 'nol', 'o', 'gy'],
  university: ['u', 'ni', 'ver', 'si', 'ty'],
  significant: ['sig', 'nif', 'i', 'cant'],
  significantly: ['sig', 'nif', 'i', 'cant', 'ly'],
  consequently: ['con', 'se', 'quent', 'ly'],
  accommodation: ['ac', 'com', 'mo', 'da', 'tion'],
  necessary: ['nec', 'es', 'sar', 'y'],
  definitely: ['def', 'i', 'nite', 'ly'],
  thorough: ['thor', 'ough'],
  thursday: ['thurs', 'day'],
  visitors: ['vis', 'i', 'tors'],
  venture: ['ven', 'ture'],
  valley: ['val', 'ley'],
  winter: ['win', 'ter'],
  although: ['al', 'though']
};

/**
 * Splits a single English word into readable orthographic syllables for heatmap cells.
 */
function splitWordOrthographicSyllables(rawWord: string, targetCount?: number): string[] {
  const display = (rawWord || '').replace(/[^a-zA-Z'-]/g, '');
  const lower = display.toLowerCase();
  if (!lower) return [rawWord || ''];
  if (SYLLABLE_SPLIT_OVERRIDES[lower]) {
    return SYLLABLE_SPLIT_OVERRIDES[lower];
  }
  if (lower.length <= 4) return [display];

  const regexChunks = lower.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy]*(?=[^aeiouy][aeiouy])|[^aeiouy]*$)?/gi);
  if (!regexChunks || regexChunks.length <= 1) {
    return [display];
  }

  // Merge tiny trailing silent-e fragments like "e" or "es" back into previous syllable
  const merged: string[] = [];
  for (const chunk of regexChunks) {
    if (merged.length > 0 && /^e[sd]?$/i.test(chunk)) {
      merged[merged.length - 1] += chunk;
    } else {
      merged.push(chunk);
    }
  }

  if (targetCount && merged.length > targetCount && merged.length > 1) {
    while (merged.length > targetCount && merged.length > 1) {
      const tail = merged.pop()!;
      merged[merged.length - 1] += tail;
    }
  }

  return merged.length > 0 ? merged : [display];
}

function resolveSyllableHeatLevel(matchPct: number, isPending: boolean): SyllableHeatLevel {
  if (isPending) return 'pending';
  if (matchPct >= 100) return 'perfect';
  if (matchPct >= 70) return 'mild';
  if (matchPct >= 40) return 'moderate';
  return 'critical';
}

/**
 * Groups aligned phoneme units into syllable chunks (one vowel nucleus per syllable)
 * and computes per-syllable accuracy, heat level, and exact mismatch tokens.
 */
function buildWordSyllableHeatmap(
  targetWord: string,
  phonemes: PhonemeAlignedUnit[],
  isPending: boolean
): SyllableHeatmapCell[] {
  const cleanWord = targetWord.replace(/[.,!?;:"]/g, '') || targetWord;
  if (phonemes.length === 0) {
    return [
      {
        label: cleanWord,
        expectedIpa: '',
        heardIpa: null,
        matchPct: isPending ? 0 : 100,
        heatLevel: isPending ? 'pending' : 'perfect',
        phonemes: [],
        mismatches: []
      }
    ];
  }

  // Locate vowel nucleus indices in aligned stream
  const nucleusIndices: number[] = [];
  phonemes.forEach((unit, idx) => {
    const sym = unit.expected || unit.heard || '';
    if (VOWEL_PHONEMES.has(sym)) {
      nucleusIndices.push(idx);
    }
  });

  // Group phonemes around vowel nuclei using consonant onset split
  let phonemeGroups: PhonemeAlignedUnit[][] = [];
  if (nucleusIndices.length <= 1) {
    phonemeGroups = [phonemes];
  } else {
    let cursor = 0;
    for (let s = 0; s < nucleusIndices.length; s++) {
      const nucIdx = nucleusIndices[s];
      if (s === nucleusIndices.length - 1) {
        phonemeGroups.push(phonemes.slice(cursor));
        cursor = phonemes.length;
      } else {
        const nextNucIdx = nucleusIndices[s + 1];
        const gap = nextNucIdx - nucIdx - 1;
        // Keep 1 consonant as onset of next syllable when gap >= 1 (VCV -> V.CV, VCCV -> VC.CV)
        const cutAt = gap >= 1 ? nextNucIdx - 1 : nextNucIdx;
        phonemeGroups.push(phonemes.slice(cursor, cutAt));
        cursor = cutAt;
      }
    }
  }

  const orthSyllables = splitWordOrthographicSyllables(cleanWord, phonemeGroups.length);

  // Harmonize orthSyllables count vs phonemeGroups count cleanly
  while (orthSyllables.length < phonemeGroups.length && phonemeGroups.length > 1) {
    const last = phonemeGroups.pop()!;
    phonemeGroups[phonemeGroups.length - 1] = [
      ...phonemeGroups[phonemeGroups.length - 1],
      ...last
    ];
  }
  while (orthSyllables.length > phonemeGroups.length && orthSyllables.length > 1) {
    const tail = orthSyllables.pop()!;
    orthSyllables[orthSyllables.length - 1] += tail;
  }

  return phonemeGroups.map((group, idx) => {
    const expectedSyms = group.map((u) => u.expected).filter(Boolean) as string[];
    const heardSyms = group.map((u) => u.heard).filter(Boolean) as string[];
    const expectedIpa = expectedSyms.length ? `/${expectedSyms.join('')}/` : '';
    const heardIpa = !isPending && heardSyms.length ? `/${heardSyms.join('')}/` : null;

    const totalUnits = Math.max(1, group.length);
    const matchedUnits = group.filter((u) => u.status === 'match').length;
    const matchPct = isPending ? 0 : Math.round((matchedUnits / totalUnits) * 100);

    const mismatches: SyllableMismatch[] = isPending
      ? []
      : group
          .filter((u) => u.status !== 'match')
          .map((u) => ({
            expected: u.expected,
            heard: u.heard,
            kind: u.status === 'substituted' ? 'substituted' : u.status === 'missing' ? 'missing' : 'extra'
          }));

    return {
      label: orthSyllables[idx] || cleanWord,
      expectedIpa,
      heardIpa,
      matchPct,
      heatLevel: resolveSyllableHeatLevel(matchPct, isPending),
      phonemes: group,
      mismatches
    };
  });
}

function normWord(w: string): string {
  return (w || '').toLowerCase().replace(/[^a-z0-9']/g, '');
}

function charDist(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: n + 1 }, (_, idx) => idx);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[n];
}

function isNearMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length < 3 || b.length < 3) return false;
  const d = charDist(a, b);
  return d <= 1 || (a.length >= 6 && d <= 2 && a.slice(0, 2) === b.slice(0, 2));
}

function estimateSyllableCount(text: string): number {
  const words = text
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z]/g, ''))
    .filter(Boolean);
  let total = 0;
  for (const w of words) {
    const groups = w.replace(/e$/, '').match(/[aeiouy]+/g);
    total += Math.max(1, groups ? groups.length : 1);
  }
  return total;
}

/**
 * Computes real-time WPM/pace telemetry AND word-by-word phoneme alignment
 * for both live streaming speech recognition and post-recording deep review.
 */
export function analyzeRealtimeShadowing(input: {
  targetSentence: string;
  liveTranscript: string;
  elapsedSec: number;
  playbackSpeed: number;
  isFinal?: boolean;
}): RealtimeShadowingTelemetry {
  const targetTokens = (input.targetSentence || '').trim().split(/\s+/).filter(Boolean);
  const spokenTokens = (input.liveTranscript || '').trim().split(/\s+/).filter(Boolean);

  const targetNorm = targetTokens.map(normWord);
  const spokenNorm = spokenTokens.map(normWord);

  const baseModelWpm = 142;
  const targetWpm = Math.round(baseModelWpm * Math.max(0.65, Math.min(1.25, input.playbackSpeed || 1)));
  const safeElapsed = Math.max(0.8, input.elapsedSec || 0.8);
  const liveWpm =
    spokenTokens.length >= 2 && safeElapsed >= 1.0
      ? Math.round((spokenTokens.length / safeElapsed) * 60)
      : 0;

  const paceRatio = liveWpm > 0 ? Number((liveWpm / Math.max(1, targetWpm)).toFixed(2)) : 0;
  const paceDeltaWpm = liveWpm > 0 ? liveWpm - targetWpm : 0;

  let paceStatus: LivePaceStatus = 'warming_up';
  let paceGuidance = `Aim for ~${targetWpm} WPM to match the ${input.playbackSpeed}× model cadence.`;

  if (spokenTokens.length >= 2 && safeElapsed >= 1.2) {
    if (paceRatio < 0.72) {
      paceStatus = 'too_slow';
      paceGuidance = `Pace is slow (${liveWpm} vs ${targetWpm} WPM target). Link 3–4 words per breath.`;
    } else if (paceRatio > 1.24) {
      paceStatus = 'too_fast';
      paceGuidance = `Slightly rushed (${liveWpm} vs ${targetWpm} WPM target). Give stressed syllables full length.`;
    } else {
      paceStatus = 'on_pace';
      paceGuidance = `Locked on cadence (${liveWpm} WPM · target ${targetWpm} WPM). Keep rhythm steady.`;
    }
  }

  // Align prefix of target sentence when live streaming, or full sentence when final
  const m = targetTokens.length;
  const n = spokenTokens.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  const op: Array<Array<'match' | 'near' | 'sub' | 'del' | 'ins'>> = Array.from(
    { length: m + 1 },
    () => Array(n + 1).fill('match')
  );

  for (let i = 1; i <= m; i++) {
    dp[i][0] = i;
    op[i][0] = 'del';
  }
  for (let j = 1; j <= n; j++) {
    dp[0][j] = j;
    op[0][j] = 'ins';
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const exact = targetNorm[i - 1] === spokenNorm[j - 1];
      const near = !exact && isNearMatch(targetNorm[i - 1], spokenNorm[j - 1]);
      const diag = dp[i - 1][j - 1] + (exact ? 0 : near ? 0.35 : 1.3);
      const del = dp[i - 1][j] + 1.0;
      const ins = dp[i][j - 1] + 1.0;

      if (diag <= del && diag <= ins) {
        dp[i][j] = diag;
        op[i][j] = exact ? 'match' : near ? 'near' : 'sub';
      } else if (del <= ins) {
        dp[i][j] = del;
        op[i][j] = 'del';
      } else {
        dp[i][j] = ins;
        op[i][j] = 'ins';
      }
    }
  }

  // Map each target index -> matched/near/sub/del spoken token
  const alignedByTargetIdx: Array<{
    spokenWord: string | null;
    status: 'matched' | 'near_match' | 'substituted' | 'missing';
  }> = Array.from({ length: m }, () => ({ spokenWord: null as string | null, status: 'missing' as const }));

  let ti = m;
  let sj = n;
  let lastCoveredTargetIdx = -1;
  while (ti > 0 || sj > 0) {
    const step = op[ti][sj];
    if (ti > 0 && sj > 0 && (step === 'match' || step === 'near' || step === 'sub')) {
      const mappedStatus =
        step === 'match' ? 'matched' : step === 'near' ? 'near_match' : 'substituted';
      alignedByTargetIdx[ti - 1] = {
        spokenWord: spokenTokens[sj - 1],
        status: mappedStatus
      };
      if (lastCoveredTargetIdx === -1) {
        lastCoveredTargetIdx = ti - 1;
      }
      ti -= 1;
      sj -= 1;
    } else if (ti > 0 && (sj === 0 || step === 'del')) {
      alignedByTargetIdx[ti - 1] = { spokenWord: null, status: 'missing' };
      ti -= 1;
    } else {
      sj -= 1;
    }
  }

  // Words beyond the speaker's live frontier stay 'pending' while recording
  const frontierIdx = input.isFinal
    ? m - 1
    : Math.max(lastCoveredTargetIdx, Math.min(m - 1, spokenTokens.length - 1));

  let matchedWords = 0;
  let nearWords = 0;
  let matchedPhonemes = 0;
  let totalEvaluatedPhonemes = 0;
  const hotspots: PhonemeHotspot[] = [];

  const wordAnalyses: WordPhonemeAnalysis[] = targetTokens.map((targetWord, idx) => {
    const entry = alignedByTargetIdx[idx];
    const isPending = !input.isFinal && (spokenTokens.length === 0 || idx > frontierIdx);

    if (isPending) {
      const targetPhones = textToPhonemes(targetWord);
      const pendingPhonemes: PhonemeAlignedUnit[] = targetPhones.map((p): PhonemeAlignedUnit => ({
        expected: p,
        heard: null as string | null,
        status: 'missing'
      }));
      return {
        targetWord,
        spokenWord: null as string | null,
        alignmentStatus: 'pending' as const,
        expectedIpa: targetPhones.length ? `/${targetPhones.join('')}/` : '',
        spokenIpa: null as string | null,
        phonemeMatchPct: 0,
        phonemes: pendingPhonemes,
        syllables: buildWordSyllableHeatmap(targetWord, pendingPhonemes, true)
      };
    }

    const phoneResult = alignPhonemes(targetWord, entry.spokenWord);
    const wordPhoneTotal = Math.max(
      1,
      phoneResult.phonemes.filter((p) => p.expected !== null).length
    );
    const wordPhoneMatched = phoneResult.phonemes.filter((p) => p.status === 'match').length;

    totalEvaluatedPhonemes += wordPhoneTotal;
    matchedPhonemes += wordPhoneMatched;

    if (entry.status === 'matched') matchedWords += 1;
    else if (entry.status === 'near_match') nearWords += 1;

    if (entry.spokenWord && phoneResult.phonemeMatchPct < 90 && hotspots.length < 4) {
      const firstSub = phoneResult.phonemes.find((u) => u.status === 'substituted' || u.status === 'missing');
      if (firstSub?.expected) {
        hotspots.push({
          word: targetWord.replace(/[.,!?;:"]/g, ''),
          heardWord: entry.spokenWord.replace(/[.,!?;:"]/g, ''),
          expectedIpa: phoneResult.expectedIpa,
          spokenIpa: phoneResult.spokenIpa || '—',
          expectedPhoneme: firstSub.expected,
          heardPhoneme: firstSub.heard || '∅',
          tip: phoneResult.contrastNote || ''
        });
      }
    }

    return {
      targetWord,
      spokenWord: entry.spokenWord,
      alignmentStatus: entry.status,
      expectedIpa: phoneResult.expectedIpa,
      spokenIpa: phoneResult.spokenIpa,
      phonemeMatchPct: phoneResult.phonemeMatchPct,
      phonemes: phoneResult.phonemes,
      syllables: buildWordSyllableHeatmap(targetWord, phoneResult.phonemes, false),
      contrastNote: phoneResult.contrastNote
    };
  });

  const coveredCount = wordAnalyses.filter((w) => w.alignmentStatus !== 'pending').length;
  const wordDenom = Math.max(1, input.isFinal ? m : Math.max(1, coveredCount));
  const wordMatchPct =
    spokenTokens.length === 0
      ? 0
      : Math.max(0, Math.min(100, Math.round(((matchedWords + nearWords * 0.7) / wordDenom) * 100)));

  const phonemeAccuracyPct =
    totalEvaluatedPhonemes > 0
      ? Math.max(0, Math.min(100, Math.round((matchedPhonemes / totalEvaluatedPhonemes) * 100)))
      : 0;

  const syllableCount = estimateSyllableCount(input.liveTranscript);
  const syllableRatePerSec =
    spokenTokens.length >= 2 && safeElapsed >= 1.0
      ? Number((syllableCount / safeElapsed).toFixed(1))
      : 0;

  return {
    spokenWordCount: spokenTokens.length,
    targetWordCount: targetTokens.length,
    coveredWordCount: coveredCount,
    liveWpm,
    targetWpm,
    paceRatio,
    paceDeltaWpm,
    paceStatus,
    paceGuidance,
    wordMatchPct,
    phonemeAccuracyPct,
    matchedPhonemes,
    totalEvaluatedPhonemes,
    syllableRatePerSec,
    wordAnalyses,
    hotspots
  };
}
