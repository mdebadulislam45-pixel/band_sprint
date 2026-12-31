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

export type PartnerUserTurnIntent =
  | 'answer'
  | 'repeat-question'
  | 'incomplete'
  | 'model-complaint'
  | 'tip-request';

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

const MODEL_COMPLAINT_PATTERNS: RegExp[] = [
  /\b(?:instead of|rather than)\s+(?:giving|saying)\s+(?:me\s+)?(?:an?\s+)?(?:answer|model)\b.*\b(?:repeat|repeated|repeating)\b/i,
  /\byou\s+(?:just\s+)?(?:repeated|are repeating)\s+(?:your|the same)\s+(?:own\s+)?sentence\b/i,
  /\bthat(?:'s| is)\s+not\s+(?:my|the)\s+(?:answer|model answer)\b/i,
  /\bthat(?:'s| is)\s+(?:your|a)\s+(?:praise|comment|sentence),?\s+not\s+(?:my|an?)\s+answer\b/i,
  /\byou\s+(?:guessed|invented|made up)\b.*\b(?:answer|words|sentence)\b/i,
  /\b(?:wrong|bad)\s+model(?: answer)?\b/i,
  /\bgive\s+me\s+(?:a\s+)?(?:proper|real|better|band\s*[789](?:\.5)?)\s+(?:model\s+)?answer\b/i,
];

/**
 * The learner is objecting to the partner's model ("instead of giving
 * an answer, you repeat your sentence") — not giving a new answer.
 * The partner must acknowledge the exact mistake and repair the model
 * from the learner's previous idea, never correct the complaint or
 * move to the next question.
 */
export function isModelComplaint(text: string): boolean {
  const clean = text.trim();
  if (!clean || wordsOf(clean).length > 32) return false;
  return MODEL_COMPLAINT_PATTERNS.some((re) => re.test(clean));
}

/** Explicit spoken target: "make it Band 8", "Band 7.5 answer please". */
export function parseRequestedModelBand(text: string): number | null {
  const match = text.match(/\bband\s*([4-9](?:\.[05])?)\b/i);
  if (!match) return null;
  const band = Number(match[1]);
  return band >= 4 && band <= 9 ? Math.round(band * 2) / 2 : null;
}

const TIP_PATTERNS: RegExp[] = [
  // "Give me some tips", "any tips for Part 2?", "what tips do you have?"
  /\b(?:give|share|tell|got|have|any|some|your|best|good|useful|quick)\b[^.!?]{0,24}\b(?:tips?|advice|suggestions?)\b/i,
  /^\s*(?:tips?|advice|suggestions?)\b[^.!?]{0,30}\??\s*$/i,
  /\bwhat\s+(?:tips?|advice|suggestions?)\b/i,
  // "How can I improve / speak more fluently / get Band 8?"
  /\bhow\s+(?:can|could|do|should)\s+i\s+(?:improve|get better|become better|speak|talk|stop|avoid|remember|learn|practise|practice|get|reach|score|sound)\b/i,
  /\bhow\s+to\s+(?:improve|get better|speak|stop|avoid|get|reach|score)\b/i,
  /\b(?:ways?|how)\b[^.!?]{0,30}\bto\s+improve\b/i,
  /\bwhat\s+should\s+i\s+do\s+to\s+(?:improve|get|reach|score|speak)\b/i,
  /\bhelp\s+me\s+(?:improve|with|practise|practice)\b/i,
  /\bcan\s+you\s+(?:explain|teach|help)\b/i,
  // Banglish / Bangla: "tips dao", "kivabe improve korbo", টিপস দাও
  /\b(?:tips?|poramorsho)\s+(?:dao|den|din|bolen|bolo)\b/i,
  /\b(?:kivabe|kibhabe|kemne)\b[^.!?]{0,40}\b(?:improve|bhalo|valo|better)\b/i,
  /টিপস|পরামর্শ|কীভাবে\s*(?:উন্নতি|ভালো)/,
];

/**
 * The learner is asking for help — "give me some tips", "how can I
 * speak more fluently?" — not answering the question and not
 * attempting the drill. Correcting that as an answer (or judging it
 * as a failed drill repeat) is exactly the robotic behaviour the
 * learner reported: they ask for tips and get none. The partner
 * answers with real tips, then resumes where the conversation left
 * off. A long answer that merely mentions advice ("my teacher gave
 * me advice, so I think…") stays an answer.
 */
export function isTipRequest(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (!TIP_PATTERNS.some((re) => re.test(clean))) return false;
  const words = wordsOf(clean);
  if (words.length > 26 && /\b(because|i think|in my view|for example|yesterday)\b/i.test(clean)) {
    return false;
  }
  return words.length <= 32;
}

export type PartnerTipTopic =
  | 'pronunciation' | 'vocabulary' | 'grammar' | 'fluency'
  | 'ideas' | 'confidence' | 'band' | 'part1' | 'part2' | 'part3'
  | 'general';

/** What the tip request is about, so tips are specific, not generic. */
export function parseTipTopic(text: string): PartnerTipTopic {
  const t = text.toLowerCase();
  if (/\bpart\s*2\b|cue card|long turn/.test(t)) return 'part2';
  if (/\bpart\s*3\b|discussion/.test(t)) return 'part3';
  if (/\bpart\s*1\b/.test(t)) return 'part1';
  if (/pronunciation|pronounce|accent|sound|sounds|stress/.test(t)) return 'pronunciation';
  if (/vocab|word|words|collocation|phrase/.test(t)) return 'vocabulary';
  if (/grammar|tense|article|sentence structure|mistakes?/.test(t)) return 'grammar';
  if (/fluent|fluency|hesitat|stuck|pause|speed|fast|slow/.test(t)) return 'fluency';
  if (/idea|ideas|think of|nothing to say|topic/.test(t)) return 'ideas';
  if (/nervous|shy|scared|afraid|confidence|confident|fear/.test(t)) return 'confidence';
  if (/band|score|7|8/.test(t)) return 'band';
  return 'general';
}

export function classifyPartnerUserTurn(text: string): PartnerUserTurnIntent {
  if (isModelComplaint(text)) return 'model-complaint';
  if (isRepeatQuestionRequest(text)) return 'repeat-question';
  if (isTipRequest(text)) return 'tip-request';
  if (isIncompleteUserTurn(text)) return 'incomplete';
  return 'answer';
}

/**
 * Extract the model answer from a partner turn. The spoken contract is
 * "Say it like this: <first-person model>. Now you try — repeat only
 * this key sentence: <chunk>." Older turns used the same marker, so
 * this also repairs sessions already in progress.
 */
export function extractPartnerModelAnswer(partnerText: string): string | null {
  const marker = partnerText.match(
    /(?:say it like this|band\s*[789](?:\.5)?\s+(?:target\s+)?model(?: answer)?)\s*:\s*/i
  );
  if (!marker || marker.index === undefined) return null;
  let rest = partnerText.slice(marker.index + marker[0].length).trim();
  rest = rest.replace(/^[“"]/, '');
  const stop = rest.search(
    /\s+(?:now you try|repeat only|your turn to repeat|try repeating)\b/i
  );
  if (stop >= 0) rest = rest.slice(0, stop);
  rest = rest.replace(/[”"]\s*$/, '').trim();
  return rest || null;
}

function drillWords(text: string): string[] {
  const contractions: Record<string, string> = {
    "can't": 'cannot', "won't": 'will not', "don't": 'do not',
    "doesn't": 'does not', "didn't": 'did not', "isn't": 'is not',
    "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not',
    "haven't": 'have not', "hasn't": 'has not', "couldn't": 'could not',
    "shouldn't": 'should not', "wouldn't": 'would not', "i'm": 'i am',
    "it's": 'it is', "that's": 'that is', "there's": 'there is',
  };
  return wordsOf(text)
    .flatMap((word) => (contractions[word] || word).split(/\s+/))
    .filter((word) => !['uh', 'um', 'er', 'erm'].includes(word));
}

/**
 * One repeatable key sentence from a full Band 7–8 model. Asking a
 * learner to repeat a whole four-sentence model invites dropped tails
 * and guessed praise; the drill is one 10–24 word sentence, preferably
 * the complex sentence carrying the fix.
 */
export function partnerDrillSentence(modelAnswer: string): string {
  const sentences = modelAnswer
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const scored = sentences.map((sentence, index) => {
    const words = drillWords(sentence).length;
    const complex = /\b(although|because|whereas|while|which|that|if|when|despite|however)\b/i.test(sentence);
    const lengthScore = words >= 10 && words <= 24 ? 4 : words >= 7 && words <= 28 ? 2 : 0;
    return { sentence, score: lengthScore + (complex ? 2 : 0) - index * 0.01 };
  });
  const best = scored.sort((a, b) => b.score - a.score)[0]?.sentence || modelAnswer.trim();
  const words = best.split(/\s+/).filter(Boolean);
  if (words.length <= 26) return best;
  const clause = best.slice(0, 180);
  const cut = Math.max(clause.lastIndexOf(';'), clause.lastIndexOf(','));
  return `${(cut > 70 ? clause.slice(0, cut) : words.slice(0, 24).join(' ')).replace(/[,;:]$/, '')}.`;
}

export interface PartnerDrillComparison {
  status: 'exact' | 'incomplete' | 'wrong';
  expected: string;
  attempt: string;
  missingWords: string[];
  extraWords: string[];
}

/**
 * Judge a drill repeat word by word. A missing tail ("…neglect" for
 * "…neglect speaking practice") is incomplete, never "spot on"; the
 * exact missing/changed words are returned so the partner repairs
 * only that chunk instead of guessing what was said.
 */
export function comparePartnerDrillAttempt(
  expected: string,
  attempt: string
): PartnerDrillComparison {
  const expectedWords = drillWords(expected);
  const attemptWords = drillWords(attempt);
  const dp: number[][] = Array.from(
    { length: expectedWords.length + 1 },
    () => new Array(attemptWords.length + 1).fill(0)
  );
  for (let i = 1; i <= expectedWords.length; i++) {
    for (let j = 1; j <= attemptWords.length; j++) {
      dp[i][j] = expectedWords[i - 1] === attemptWords[j - 1]
        ? dp[i - 1][j - 1] + 1
        : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const missingWords: string[] = [];
  const extraWords: string[] = [];
  let i = expectedWords.length;
  let j = attemptWords.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && expectedWords[i - 1] === attemptWords[j - 1]) {
      i--; j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      extraWords.unshift(attemptWords[j - 1]); j--;
    } else {
      missingWords.unshift(expectedWords[i - 1]); i--;
    }
  }
  const exact = missingWords.length === 0 && extraWords.length === 0;
  const isPrefix = attemptWords.length > 0 &&
    attemptWords.every((word, index) => expectedWords[index] === word);
  return {
    status: exact ? 'exact' : isPrefix ? 'incomplete' : 'wrong',
    expected,
    attempt,
    missingWords,
    extraWords,
  };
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
