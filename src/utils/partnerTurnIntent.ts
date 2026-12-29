/**
 * Speaking-partner turn intent — pure helpers (unit-tested).
 *
 * A learner turn is not always an answer. Two cases must never be
 * treated as one (user report 2026-12-29, Clara guessing his answer):
 *  - "I didn't get the question" → repeat the exact last question,
 *    no correction, no new question.
 *  - An incomplete / trailing-off sentence ("…while listening music,
 *    so I think") → wait for the learner to finish. Never complete,
 *    correct or advance past a sentence they have not finished.
 */

export type PartnerUserTurnIntent = 'answer' | 'repeat-question' | 'incomplete';

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .split(/[^a-z0-9'\u0980-\u09FF]+/)
    .filter(Boolean);
}

const REPEAT_PATTERNS: RegExp[] = [
  /\b(?:didn'?t|did not|don'?t|do not|can'?t|cannot|couldn'?t|could not)\s+(?:get|understand|hear|catch|follow)\b/,
  /\b(?:please\s+)?repeat\s+(?:the\s+|that\s+|your\s+)?question\b/,
  /\b(?:say|ask)\s+(?:that|it|the question)\s+again\b/,
  /\bwhat\s+(?:was|is)\s+(?:the|your)\s+question\b/,
  /\bquestion\s+again\b/,
  /^\s*(?:sorry|pardon|come again|excuse me)[\s,!.?]*$/,
  /^\s*(?:sorry|pardon),?\s+what(?:\s+was\s+(?:that|the question))?[\s!.?]*$/,
  /\bbujhi\s*nai\b/,
  /\bbujhte\s+(?:parini|parchi\s*na|pari\s*nai)\b/,
  /\babar\s+(?:bolen|bolo|bolun)\b/,
  /বুঝি\s*নাই|বুঝতে\s*পারিনি|আবার\s*বল/,
];

/** "I didn't get the question" and friends — a request, not an answer. */
export function isRepeatQuestionRequest(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  const words = wordsOf(clean);
  if (!REPEAT_PATTERNS.some((re) => re.test(clean.toLowerCase()))) return false;
  // A long turn that mentions not understanding and then answers anyway
  // ("I didn't understand the question at first, but I think…") is an
  // answer, not a repeat request.
  if (words.length > 14 && /\b(but|because|however|i think|in my view)\b/i.test(clean)) {
    return false;
  }
  return words.length <= 20;
}

const STRONG_TRAILING = new Set([
  'and', 'but', 'or', 'because', 'although', 'if', 'when', 'while',
  'to', 'with', 'for', 'from', 'of', 'in', 'on', 'at', 'by', 'about',
  'as', 'than', 'then', 'that', 'which', 'who', 'the', 'a', 'an',
]);

const SOFT_TRAILING = new Set([
  ...STRONG_TRAILING,
  'so', 'like', 'um', 'uh', 'er', 'erm', 'well',
  'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being',
  'do', 'does', 'did', 'can', 'could', 'will', 'would', 'should',
  'may', 'might', 'must', 'very', 'really', 'more', 'most',
  'my', 'your', 'his', 'her', 'their', 'our',
]);

const TRAILING_PHRASES = [
  'so i think', 'i think', 'i mean', 'you know', 'going to',
  'want to', 'need to', 'have to', 'has to', 'used to',
  'because i', 'and i', 'but i', 'so that', 'in order to',
];

/** Trailing-off / unfinished sentence — the partner must wait. */
export function isIncompleteUserTurn(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (/(?:\.\.\.|…|—|–|-)\s*$/.test(clean)) return true;
  const words = wordsOf(clean);
  if (!words.length) return false;
  const last = words[words.length - 1];
  const hasTerminalPunctuation = /[.!?]\s*$/.test(clean);
  if (hasTerminalPunctuation) {
    // ASR punctuation is itself a guess, but a full stop after a
    // complete-looking ending is respected; only a sentence that
    // grammatically cannot end there counts as unfinished.
    return STRONG_TRAILING.has(last);
  }
  if (SOFT_TRAILING.has(last)) return true;
  const tail = words.slice(-3).join(' ');
  return TRAILING_PHRASES.some((phrase) => tail === phrase || tail.endsWith(` ${phrase}`));
}

export function classifyPartnerUserTurn(text: string): PartnerUserTurnIntent {
  if (isRepeatQuestionRequest(text)) return 'repeat-question';
  if (isIncompleteUserTurn(text)) return 'incomplete';
  return 'answer';
}

/**
 * Word-sequence similarity (LCS Dice coefficient, 0–1). Used to spot a
 * transcription chunk that rewrites/completes an earlier user turn
 * instead of transcribing new speech — e.g. the wrong, unfinished
 * "I find myself with enjoying to disconnect … so I think" coming
 * back as the polished "I find myself enjoying disconnecting … it's
 * a great way to unwind", which the learner never said.
 */
export function transcriptSimilarity(a: string, b: string): number {
  const aw = wordsOf(a);
  const bw = wordsOf(b);
  if (!aw.length || !bw.length) return 0;
  const dp = new Array(bw.length + 1).fill(0);
  for (let i = 1; i <= aw.length; i++) {
    let prev = 0;
    for (let j = 1; j <= bw.length; j++) {
      const tmp = dp[j];
      dp[j] = aw[i - 1] === bw[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return (2 * dp[bw.length]) / (aw.length + bw.length);
}

/** True when `delta` looks like a corrected/completed rewrite of `original`. */
export function isTranscriptRewrite(original: string, delta: string): boolean {
  if (!original.trim() || !delta.trim()) return false;
  if (delta.startsWith(original)) return false; // exact extension, not a rewrite
  const deltaWords = wordsOf(delta).length;
  if (deltaWords < 6) return false;
  return transcriptSimilarity(original, delta) >= 0.6;
}
