/**
 * Coach/trainer logic (Wave B). All scoring here is deterministic and
 * honest about its evidence:
 * - Speaking analysis reads the ASR transcript (fillers, pace, diversity).
 *   It never invents a pronunciation band.
 * - The pronunciation heatmap is a word-level ASR match against a target
 *   sentence: green = recogniser heard that word, amber = close, red =
 *   not heard. That is intelligibility evidence, not phoneme scoring.
 * - Dictation/shadowing use the same word alignment.
 * Trainers are Practice-mode only; CD Exam Mock separation is untouched.
 */

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z']+/g) || []).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
}

const FILLERS = new Set(['um', 'uh', 'erm', 'er', 'like', 'actually', 'basically', 'literally', 'you', 'know']);
const FILLER_PHRASES = ['you know', 'i mean', 'sort of', 'kind of'];

export interface SpeakingAnalysis {
  wordCount: number;
  uniqueWords: number;
  lexicalDiversity: number; // 0..1
  fillerCount: number;
  fillersPer100: number;
  sentenceCount: number;
  avgSentenceWords: number;
  longestSentenceWords: number;
  wordsPerMinute: number | null;
  repeatedWords: Array<{ word: string; count: number }>;
  tips: string[];
}

export function analyzeSpeakingTranscript(transcript: string, durationSeconds?: number): SpeakingAnalysis {
  const words = tokenize(transcript);
  const unique = new Set(words);
  const lower = ` ${transcript.toLowerCase()} `;
  let fillerCount = words.filter((w) => ['um', 'uh', 'erm', 'er'].includes(w)).length;
  for (const phrase of FILLER_PHRASES) {
    fillerCount += lower.split(phrase).length - 1;
  }
  const sentences = transcript.split(/[.!?]+/).map((s) => tokenize(s)).filter((s) => s.length > 0);
  const counts = new Map<string, number>();
  for (const w of words) if (w.length > 3) counts.set(w, (counts.get(w) || 0) + 1);
  const repeatedWords = [...counts.entries()]
    .filter(([, c]) => c >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word, count]) => ({ word, count }));

  const wpm = durationSeconds && durationSeconds > 5 && words.length > 0
    ? Math.round(words.length / (durationSeconds / 60))
    : null;
  const fillersPer100 = words.length ? Math.round((fillerCount / words.length) * 1000) / 10 : 0;
  const diversity = words.length ? Math.round((unique.size / words.length) * 100) / 100 : 0;

  const tips: string[] = [];
  if (words.length < 40) tips.push('Extend your answer: aim for 60+ words with a reason and an example (Answer → Reason → Example).');
  if (fillersPer100 > 4) tips.push(`Fillers are ${fillersPer100} per 100 words — pause silently instead of "um/you know"; examiners reward calm pauses.`);
  if (diversity > 0 && diversity < 0.45) tips.push('Vocabulary is repeating. Swap repeated words for precise synonyms (e.g. important → crucial, significant).');
  if (sentences.length && sentences.reduce((a, s) => a + s.length, 0) / sentences.length < 8) {
    tips.push('Sentences are short. Link ideas with although, whereas, which means that… to show range.');
  }
  if (wpm !== null && wpm < 90) tips.push(`Pace is ${wpm} wpm — a little slow. Practise the same answer aiming for 110–150 wpm.`);
  if (wpm !== null && wpm > 170) tips.push(`Pace is ${wpm} wpm — quite fast. Slow down so every word lands clearly.`);
  if (repeatedWords.length) tips.push(`Most repeated: ${repeatedWords.map((r) => `${r.word} ×${r.count}`).join(', ')}. Prepare alternatives before retaking.`);
  if (!tips.length && words.length >= 40) tips.push('Strong fluency signals. Next step: add one less-common collocation and one complex sentence.');

  return {
    wordCount: words.length,
    uniqueWords: unique.size,
    lexicalDiversity: diversity,
    fillerCount,
    fillersPer100,
    sentenceCount: sentences.length,
    avgSentenceWords: sentences.length ? Math.round((words.length / sentences.length) * 10) / 10 : 0,
    longestSentenceWords: sentences.length ? Math.max(...sentences.map((s) => s.length)) : 0,
    wordsPerMinute: wpm,
    repeatedWords,
    tips
  };
}

// ---------------------------------------------------------------------------
// Word alignment (heatmap / dictation / shadowing)
// ---------------------------------------------------------------------------

export type WordMatch = 'match' | 'close' | 'miss';
export interface AlignedWord { word: string; status: WordMatch }

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[a.length][b.length];
}

/** Aligns target words against what was heard/typed (LCS-based). */
export function alignWords(target: string, heard: string): { words: AlignedWord[]; accuracy: number; extraWords: string[] } {
  const t = tokenize(target);
  const h = tokenize(heard);
  // LCS table
  const dp: number[][] = Array.from({ length: t.length + 1 }, () => Array(h.length + 1).fill(0));
  for (let i = t.length - 1; i >= 0; i--) {
    for (let j = h.length - 1; j >= 0; j--) {
      dp[i][j] = t[i] === h[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const matchedT = new Set<number>();
  const matchedH = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < t.length && j < h.length) {
    if (t[i] === h[j]) { matchedT.add(i); matchedH.add(j); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  const extraWords = h.filter((_, idx) => !matchedH.has(idx));
  const words: AlignedWord[] = t.map((word, idx) => {
    if (matchedT.has(idx)) return { word, status: 'match' as const };
    const close = extraWords.some((e) => levenshtein(word, e) <= (word.length > 5 ? 2 : 1));
    return { word, status: close ? 'close' as const : 'miss' as const };
  });
  const score = words.reduce((acc, w) => acc + (w.status === 'match' ? 1 : w.status === 'close' ? 0.5 : 0), 0);
  return { words, accuracy: t.length ? Math.round((score / t.length) * 100) : 0, extraWords };
}

// ---------------------------------------------------------------------------
// Writing rewrite coach (local, always available; AI upgrade is separate)
// ---------------------------------------------------------------------------

const WEAK_WORDS: Record<string, string[]> = {
  good: ['beneficial', 'advantageous', 'effective'],
  bad: ['detrimental', 'harmful', 'adverse'],
  big: ['substantial', 'considerable', 'significant'],
  important: ['crucial', 'vital', 'essential'],
  many: ['numerous', 'a wide range of'],
  very: ['(delete, or use a stronger adjective)'],
  get: ['obtain', 'acquire', 'receive'],
  show: ['demonstrate', 'illustrate', 'indicate'],
  think: ['argue', 'maintain', 'contend'],
  people: ['individuals', 'citizens', 'the public']
};

const CONNECTORS = ['however', 'moreover', 'furthermore', 'consequently', 'nevertheless', 'in contrast', 'for instance', 'as a result', 'in addition', 'on the other hand'];

export interface WritingCoachReport {
  wordCount: number;
  sentenceCount: number;
  avgSentenceWords: number;
  connectorCount: number;
  weakWordHits: Array<{ word: string; count: number; alternatives: string[] }>;
  repeatedWords: Array<{ word: string; count: number }>;
  tips: string[];
}

export function analyzeWritingDraft(text: string): WritingCoachReport {
  const words = tokenize(text);
  const sentences = text.split(/[.!?]+/).map((s) => tokenize(s)).filter((s) => s.length > 0);
  const lower = text.toLowerCase();
  const connectorCount = CONNECTORS.reduce((acc, c) => acc + (lower.split(c).length - 1), 0);
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
  const weakWordHits = Object.entries(WEAK_WORDS)
    .filter(([w]) => counts.has(w))
    .map(([word, alternatives]) => ({ word, count: counts.get(word)!, alternatives }));
  const repeatedWords = [...counts.entries()]
    .filter(([w, c]) => c >= 4 && w.length > 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word, count]) => ({ word, count }));

  const tips: string[] = [];
  if (words.length > 0 && words.length < 60) tips.push('This is a short draft. For Task 2, plan 250+ words across 4 paragraphs.');
  if (sentences.length >= 3 && connectorCount === 0) tips.push('No linking words found. Add however / moreover / consequently to show cohesion.');
  if (weakWordHits.length) tips.push(`Upgrade weak words: ${weakWordHits.map((h) => `${h.word} → ${h.alternatives[0]}`).join('; ')}.`);
  if (repeatedWords.length) tips.push(`Repeated heavily: ${repeatedWords.map((r) => `${r.word} ×${r.count}`).join(', ')}. Paraphrase instead of repeating.`);
  const avg = sentences.length ? words.length / sentences.length : 0;
  if (avg > 0 && avg < 12) tips.push('Sentences average under 12 words. Combine some with relative clauses (which, who) and conditionals (if, unless).');
  if (avg > 32) tips.push('Sentences are very long on average — split some to protect accuracy.');
  if (!tips.length && words.length >= 60) tips.push('Clean draft signals. Use the AI upgrade below for a Band 8+ rewrite when signed in.');

  return {
    wordCount: words.length,
    sentenceCount: sentences.length,
    avgSentenceWords: Math.round(avg * 10) / 10,
    connectorCount,
    weakWordHits,
    repeatedWords,
    tips
  };
}

// ---------------------------------------------------------------------------
// Adaptive study plan
// ---------------------------------------------------------------------------

export type SkillKey = 'listening' | 'reading' | 'writing' | 'speaking';
export interface PlanDay { dayOffset: number; focus: SkillKey | 'mock' | 'review'; minutes: number; tasks: string[] }

const SKILL_TASKS: Record<SkillKey, string[]> = {
  listening: ['Listening practice section with transcript review', 'Dictation trainer: 3 sentences', 'Map-labelling trainer'],
  reading: ['Timed reading passage (20 min)', 'Headings trainer', 'Speed-reading drill + questions'],
  writing: ['Task 2 plan + one body paragraph', 'Rewrite coach on yesterday\'s paragraph', 'Sentence upgrade clinic'],
  speaking: ['Speaking partner: 3 Part 1 questions', 'Shadowing trainer: 2 sentences', 'Part 2 cue-card simulation (1 min prep, 2 min talk)']
};

export function buildAdaptivePlan(input: {
  skillBands: Partial<Record<SkillKey, number | null>>;
  daysUntilExam: number | null;
  minutesPerDay?: number;
  dueReviewCount?: number;
}): { weakest: SkillKey | null; days: PlanDay[]; note: string } {
  const minutes = Math.max(20, Math.min(180, input.minutesPerDay ?? 60));
  const scored = (Object.entries(input.skillBands) as Array<[SkillKey, number | null]>)
    .filter(([, v]) => typeof v === 'number') as Array<[SkillKey, number]>;
  const weakest = scored.length ? scored.sort((a, b) => a[1] - b[1])[0][0] : null;
  const horizon = input.daysUntilExam === null ? 7 : Math.max(1, Math.min(14, input.daysUntilExam));
  const rotation: Array<SkillKey | 'mock' | 'review'> = weakest
    ? [weakest, 'listening', weakest, 'reading', 'writing', 'speaking', 'review']
    : ['listening', 'reading', 'writing', 'speaking', 'listening', 'reading', 'review'];

  const days: PlanDay[] = [];
  for (let d = 0; d < horizon; d++) {
    const isLast = input.daysUntilExam !== null && d === horizon - 1 && input.daysUntilExam <= 14;
    const focus = isLast ? 'review' : (d > 0 && d % 7 === 6 ? 'mock' : rotation[d % rotation.length]);
    const tasks = focus === 'mock'
      ? ['Full CD Exam Mock Test (strict mode)', 'Review every wrong answer into the Vault']
      : focus === 'review'
        ? [`Vault SRS smart queue${input.dueReviewCount ? ` (${input.dueReviewCount} due)` : ''}`, 'Vocabulary due cards', 'Light review only — protect sleep before the exam']
        : SKILL_TASKS[focus];
    days.push({ dayOffset: d, focus, minutes: focus === 'mock' ? Math.max(minutes, 150) : minutes, tasks });
  }
  const note = weakest
    ? `Built from your real history: ${weakest} is currently your weakest scored skill, so it appears twice as often.`
    : 'No scored attempts yet, so this is a balanced starter plan. Take a diagnostic or a mock and the plan will adapt to your weakest skill.';
  return { weakest, days, note };
}

// ---------------------------------------------------------------------------
// Vault SRS smart queue ordering
// ---------------------------------------------------------------------------

export interface VaultQueueItem {
  id: string;
  module: string;
  title: string;
  prompt?: string;
  correctAnswer: string;
  explanation: string;
  nextReviewAt?: number;
  repetition?: number;
  easeFactor?: number;
}

/** Most overdue + hardest (lowest ease) first; mastered items excluded by caller. */
export function orderVaultQueue<T extends VaultQueueItem>(items: T[], now: number = Date.now()): T[] {
  return [...items].sort((a, b) => {
    const overdueA = now - (a.nextReviewAt ?? 0);
    const overdueB = now - (b.nextReviewAt ?? 0);
    if (overdueB !== overdueA) return overdueB - overdueA;
    return (a.easeFactor ?? 2.5) - (b.easeFactor ?? 2.5);
  });
}

// ---------------------------------------------------------------------------
// Authored trainer content (original, exam-style)
// ---------------------------------------------------------------------------

export const SPEAKING_PARTNER_PROMPTS = [
  'Do you prefer studying alone or with friends? Why?',
  'Describe a skill you would like to learn in the future.',
  'How has technology changed the way people communicate in your country?',
  'Do you think public transport should be free? Why or why not?',
  'Tell me about a place in Bangladesh you would recommend to a visitor.',
  'Is it better to work for a large company or a small one?'
];

export const PRONUNCIATION_TARGETS = [
  'The government should invest more in public transport.',
  'Regular exercise significantly improves concentration and memory.',
  'Many students find academic writing particularly challenging.',
  'Technology has transformed communication across the world.',
  'A healthy diet consists of vegetables, protein and whole grains.'
];

export const DICTATION_SENTENCES = [
  'The library opens at nine in the morning on weekdays.',
  'Participants must register before the twenty fourth of March.',
  'The new bridge will reduce travel time by forty minutes.',
  'Please bring your passport and two recent photographs.',
  'The course fee includes all materials and examination costs.'
];

export const SHADOWING_SENTENCES = [
  'In my opinion, learning a second language opens many doors.',
  'The main reason is that cities offer better job opportunities.',
  'As far as I am concerned, practice matters more than talent.'
];

export const SPEAKING_SIMULATOR = {
  part1: ['Where are you from?', 'What do you do — work or study?', 'What do you enjoy doing in your free time?'],
  part2: {
    cue: 'Describe a person who has influenced you.',
    bullets: ['who this person is', 'how you know them', 'what they have done', 'and explain how they influenced you']
  },
  part3: [
    'How do role models influence young people today?',
    'Should famous people be expected to set a good example?',
    'In what ways has the idea of success changed in your country?'
  ]
};

export const READING_SPEED_PASSAGE = {
  title: 'The Night Train to Sylhet',
  text: `When the railway first reached Sylhet in the late nineteenth century, it transformed a quiet tea-growing district into a connected commercial hub. Planters who once relied on slow river boats could suddenly send chests of tea to the port within days rather than weeks. The journey itself became part of local folklore: vendors boarding at small stations with baskets of oranges, students travelling to examinations in the capital, and families reuniting after months apart.

Today, the overnight train remains popular despite faster buses and domestic flights. Passengers say the rhythm of the carriage helps them sleep, and the morning arrival leaves the whole day free. Railway officials, however, warn that the ageing track limits speed, and a long-promised upgrade has been delayed several times by funding shortages. Meanwhile, a new generation of travellers books berths through mobile apps, blending a century-old route with modern habits.`,
  questions: [
    { q: 'What did the railway allow tea planters to do?', options: ['Grow tea faster', 'Send tea to the port within days', 'Avoid paying taxes'], answer: 1 },
    { q: 'Why do passengers still choose the night train?', options: ['It is the fastest option', 'They sleep well and arrive in the morning', 'Tickets are free'], answer: 1 },
    { q: 'What limits the train\'s speed today?', options: ['Ageing track', 'Too many passengers', 'Mobile apps'], answer: 0 }
  ]
};

export const LISTENING_MAP_TRAINER = {
  intro: 'Listen (or read the script after answering): a campus tour. Place each facility.',
  script:
    'Welcome to the campus. As you enter through the main gate, the library is directly in front of you. ' +
    'To the left of the library, next to the lake, you will find the student cafeteria. ' +
    'The sports centre is behind the library, opposite the science building. ' +
    'Finally, the admissions office is on your right as you enter, beside the car park.',
  places: [
    { place: 'Library', options: ['Directly in front of the main gate', 'Beside the car park', 'Next to the lake'], answer: 0 },
    { place: 'Student cafeteria', options: ['Behind the library', 'Left of the library, next to the lake', 'Opposite the science building'], answer: 1 },
    { place: 'Sports centre', options: ['Beside the car park', 'In front of the gate', 'Behind the library, opposite the science building'], answer: 2 },
    { place: 'Admissions office', options: ['On the right at the entrance, beside the car park', 'Next to the lake', 'Behind the library'], answer: 0 }
  ]
};

export const READING_HEADINGS_TRAINER = {
  headings: [
    'i. A costly solution',
    'ii. Origins of the problem',
    'iii. Unexpected benefits',
    'iv. A warning for the future'
  ],
  paragraphs: [
    {
      label: 'Paragraph A',
      text: 'Traffic congestion in the capital did not appear overnight. Decades of unplanned growth, combined with a sharp rise in private car ownership, gradually overwhelmed roads designed for far fewer vehicles.',
      answer: 1
    },
    {
      label: 'Paragraph B',
      text: 'The proposed underground railway would ease pressure on the streets, but construction estimates have doubled since the plan was first announced, raising doubts about whether the city can afford it.',
      answer: 0
    },
    {
      label: 'Paragraph C',
      text: 'Surprisingly, the new bus lanes have not only sped up journeys; local shops along the routes report more customers, as pedestrians find the streets calmer and safer.',
      answer: 2
    },
    {
      label: 'Paragraph D',
      text: 'Planners caution that without further investment, today\'s improvements will be swallowed within five years as the population continues to grow.',
      answer: 3
    }
  ]
};
